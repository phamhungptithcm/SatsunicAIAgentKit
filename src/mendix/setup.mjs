import { findNonGitWorkingCopy, assertMendixRepositoryVersion, ignoreSvnRuntime } from "./repository.mjs";
import { createRunner } from "../runner.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { discoverProject, inside, readState, parseStatus, projectFiles, revision, STATE } from "./project.mjs";
import { provisionMxcli, provisionValidator, runTool, requireSuccess, RUNTIME_DIRECTORY, TOOLCHAIN, acquireLock, isWriteQualified } from "./tools.mjs";
import { selectedSkillRoots } from "../adapters.mjs";
import { mergeHostJson, mergeHostToml } from "../config-merge.mjs";
import { mergeThreeWay } from "../content-merge.mjs";

import { persistRuntimeBundle, verifyRuntimeBundle } from "./runtime-bundle.mjs";
import { beginSetup, recoverSetup } from "./setup-transaction.mjs";

const ID = "ai-agent-kit-mendix";
const ASSET_ROOT = [new URL("../../assets/mendix/", import.meta.url), new URL("../../../assets/mendix/", import.meta.url)].map(fileURLToPath).find(fs.existsSync);
const entry = { command: "node", args: [".ai-agent-kit/mendix/runtime/bridge.mjs"] };
export function planMendix({ target, mendixProject }) {
  const root = fs.realpathSync(target), project = discoverProject(root, mendixProject);
  return { status: "PLANNED", project, mxcli: TOOLCHAIN.mxcliVersion, changes: ["verified tool cache", "project MCP configuration", "Mendix skill and rule", "project-bound runtime"], modified: false };
}
export async function setupMendix(options, deps = {}) {
  if (options.dryRun) return planMendix(options);
  const root = fs.realpathSync(options.target), directory = inside(root, ".ai-agent-kit/mendix");
  const repository = findNonGitWorkingCopy(root, deps.runner);
  if (repository && repository.root !== root) throw new Error("Run Mendix setup from the detected working-copy root.");
  options = { ...options, repository };
  let ignoreStatus = repository ? "NOT_CONFIGURED" : "GIT_IGNORE";
  if (repository?.type === "svn") {
    const runner = deps.runner ?? createRunner();
    const available = runner.run("svn", ["--version", "--quiet"], { cwd: root, timeout: 5000 });
    if (available.code === 0) { ignoreSvnRuntime(root, runner); ignoreStatus = "SVN_IGNORE"; }
    else (deps.io ?? console).log("SVN client unavailable; model inspection uses content hashes. Keep .ai-agent-kit/ local when committing.");
  }
  options.ignoreStatus = ignoreStatus;
  fs.mkdirSync(directory, { recursive: true });
  const release = acquireLock(inside(root, ".ai-agent-kit/mendix/setup.lock"));
  try {
    const recovery = recoverSetup(root);
    if (recovery.status === "ROLLED_BACK") (deps.io ?? console).log("Recovered an interrupted Mendix setup; resuming installation.");
    return await setupUnlocked(options, deps);
  } finally { release(); }
}
async function setupUnlocked(options, deps) {
  const root = fs.realpathSync(options.target), io = deps.io ?? console;
  const progress = (step, text) => io.log(`[Mendix ${step}/7] ${text}`);
  progress(1, "Finding the project...");
  const project = discoverProject(root, options.mendixProject), file = inside(root, project), previous = readState(root);
  const adapters = options.adapters ?? ["codex", "claude"];
  if (!adapters.some(id => ["codex", "claude"].includes(id))) throw new Error("Mendix MCP currently requires the Codex or Claude adapter.");
  if (options.dryRun) return planMendix({ ...options, target: root });
  const execute = deps.execute ?? runTool;
  const before = revision(projectFiles(root, project));
  progress(2, `Preparing verified mxcli ${TOOLCHAIN.mxcliVersion}...`);
  const mxcli = await (deps.provisionMxcli ?? provisionMxcli)({ ...deps, execute });
  progress(3, "Reading the model version and checking the matching validator...");
  const identity = parseStatus(requireSuccess(await execute(mxcli.path, ["-q", "-p", file, "-c", "STATUS"], { cwd: path.dirname(file) }), "Project detection failed"), file);
  if (identity.format === 2 && !fs.existsSync(path.join(path.dirname(file), "mprcontents"))) throw new Error("MPRv2 project is missing mprcontents; restore the complete project before setup.");
  assertMendixRepositoryVersion(options.repository, identity);
  const validator = await (deps.provisionValidator ?? provisionValidator)(mxcli, file, execute);
  const modules = requireSuccess(await execute(mxcli.path, ["-q", "-p", file, "show", "modules", "--json"], { cwd: path.dirname(file) }), "Module read failed");
  const parsed = JSON.parse(modules);
  if (!Array.isArray(parsed)) throw new Error("Unexpected mxcli module response.");
  if (parsed.length) {
    const name = parsed[0].Module;
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Unsupported module identifier returned by mxcli.");
    requireSuccess(await execute(mxcli.path, ["-q", "-p", file, "describe", "module", name], { cwd: path.dirname(file) }), "Model description probe failed");
  }
  if (before !== revision(projectFiles(root, project))) throw new Error("Project changed during setup; configuration was not activated. Recheck the editor state.");
  progress(4, "Merging MCP configuration without replacing existing servers...");
  const files = new Map(), baselines = previous?.baselines ?? {};
  const current = rel => { const f = inside(root, rel); if (!fs.existsSync(f)) return null; if (fs.statSync(f).size > 4 * 1024 * 1024) throw new Error(`Configuration too large: ${rel}`); return fs.readFileSync(f, "utf8"); };
  if (adapters.includes("claude")) {
    const text = current(".mcp.json") ?? '{"mcpServers":{}}';
    const local = JSON.parse(text), existing = local.mcpServers?.[ID];
    if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) throw new Error(`Existing ${ID} configuration differs. Preserve and review it before retrying.`);
    files.set(".mcp.json", existing ? text : mergeHostJson(text, JSON.stringify({ mcpServers: { [ID]: entry } })));
  }
  if (adapters.includes("codex")) {
    const text = current(".codex/config.toml") ?? "";
    const block = `[mcp_servers.${ID}]\ncommand = "node"\nargs = [".ai-agent-kit/mendix/runtime/bridge.mjs"]\n`;
    if (text.includes(ID) && !text.includes(block.trim())) throw new Error(`Existing Codex ${ID} configuration differs. Preserve and review it before retrying.`);
    files.set(".codex/config.toml", text.includes(block.trim()) ? text : mergeHostToml(text, block));
  }
  const ignore = current(".gitignore") ?? "";
  if (!options.repository && !ignore.split(/\r?\n/).includes(".ai-agent-kit/mendix/")) files.set(".gitignore", `${ignore.trimEnd()}\n\n# AI Agent Kit Mendix: machine-local runtime and recovery copies\n.ai-agent-kit/mendix/\n`);
  progress(5, "Installing scoped Mendix guidance and a persistent local runtime...");
  const owned = new Map();
  for (const name of ["project.mjs", "tools.mjs", "bridge.mjs", "changes.mjs", "toolchain.json"]) owned.set(`.ai-agent-kit/mendix/runtime/${name}`, fs.readFileSync(path.join(RUNTIME_DIRECTORY, name), "utf8"));
  for (const rel of ["SKILL.md", "references/safe-changes.md", "references/verification.md"]) {
    const text = fs.readFileSync(path.join(ASSET_ROOT, "mendix-development", rel), "utf8");
    for (const dir of [".ai/skills-src", ...selectedSkillRoots(adapters)]) owned.set(`${dir}/mendix-development/${rel}`, text);
  }
  owned.set(".ai/rules/mendix-model-safety.md", fs.readFileSync(path.join(ASSET_ROOT, "mendix-model-safety.md"), "utf8"));
  const runtimeBundle = persistRuntimeBundle(root);
  verifyRuntimeBundle(root, runtimeBundle);
  const runtimeImport = `../runtimes/${runtimeBundle.id}/src/`;
  const binding = fs.readFileSync(path.join(RUNTIME_DIRECTORY, "binding-template.mjs"), "utf8")
    .replace("__CHAT_SESSION__", `${runtimeImport}chat-session.mjs`)
    .replace("__GOVERNED_RUNTIME__", `${runtimeImport}governed-runtime.mjs`)
    .replace("__MANAGED_CONTROL__", `${runtimeImport}managed-control.mjs`);
  owned.set(".ai-agent-kit/mendix/runtime/binding.mjs", binding);
  const incomingBaselines = {};
  for (const [rel, text] of owned) {
    const local = current(rel); incomingBaselines[rel] = text;
    if (local === null || local === text || local === baselines[rel]) files.set(rel, text);
    else if (baselines[rel] !== undefined && !rel.startsWith(".ai-agent-kit/")) {
      const merged = mergeThreeWay(baselines[rel], local, text);
      if (merged.conflict) throw new Error(`Mendix configuration conflict: ${rel}. Existing files were preserved.`);
      files.set(rel, merged.content);
    } else throw new Error(`Mendix file has unverified local changes: ${rel}. Existing files were preserved.`);
  }
  const state = { schema: 1, status: "READ_READY", project, identity, mxcli, validator, adapters, backend: "file", repository: options.repository ?? { type: "git" }, ignoreStatus: options.ignoreStatus, governance: options.repository ? "UNAVAILABLE_NON_GIT" : "HOST_TASK_REQUIRED", runtimeBundle, readReady: true, writeReady: !options.repository && validator.writeReady && isWriteQualified({ identity, mxcli }), baselines: incomingBaselines, hostActivation: "PENDING", modelRevision: before };
  files.set(STATE, JSON.stringify(state, null, 2) + "\n");
  const transaction = beginSetup(root, files);
  try {
    transaction.apply();
    progress(6, "Verifying the installed bridge and preserving model files...");
    // Load the actual task-authority dependencies, including native SQLite,
    // from the persistent bundle before declaring the installation usable.
    requireSuccess(await runTool(process.execPath, ["--input-type=module", "-e", "const {createRequire}=await import('node:module'); const r=createRequire(process.argv[1]); const Database=r('better-sqlite3'); const db=new Database(':memory:'); db.close(); await import(process.argv[2]);", path.join(root, runtimeBundle.relativePath, "package.json"), pathToFileURL(inside(root, ".ai-agent-kit/mendix/runtime/binding.mjs")).href], { cwd: root }), "Installed governance runtime probe failed");
    const probe = await (deps.probeBridge ?? (async () => {
      const result = await runTool(process.execPath, [inside(root, ".ai-agent-kit/mendix/runtime/bridge.mjs"), "--probe"], { cwd: root });
      return JSON.parse(requireSuccess(result, "Installed MCP bridge probe failed"));
    }))();
    if (probe.status !== "PASSED") throw new Error("Installed MCP bridge probe did not pass.");
    if (before !== revision(projectFiles(root, project))) throw new Error("Model changed during the bridge probe; installation was not confirmed.");
    transaction.commit();
    progress(7, "Saving the report...");
    io.log(`Mendix model access configured — ${identity.name} (${project}), Mendix ${identity.version}.\nModel reading: ready; model writes: ${state.writeReady ? "ready after editor/task checks" : "unavailable until validator and version qualification pass"}.\nSource control: ${state.repository.type}; runtime exclusion: ${state.ignoreStatus}.\nAgent connection: configured; reload the selected host and accept its project trust if required.\nValidator: ${validator.status}${validator.reason ? " — see the report for the detected prerequisite" : ""}\nPreserved: model files, existing MCP servers, local guidance.\nReport: ${inside(root, STATE)}`);
    return state;
  } catch (error) {
    try { transaction.rollback(); } catch (recovery) { throw new Error(`MENDIX_SETUP_FAILED: ${error.message}. ${recovery.message}`); }
    throw new Error(`MENDIX_SETUP_FAILED: ${error.message}. Existing project files were preserved.`);
  }
}
