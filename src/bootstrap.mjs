import { resolveRepository, adaptFilesToRepository } from "./repository.mjs";
import { recoverLegacyBaselines } from "./baselines.mjs";
import { filterOptionalIntegrations } from "./optional-integrations.mjs";
import { detectProjectPipeline } from "./pipeline-policy.mjs";
import { probeInstalledHooks, setupSummary } from "./setup-report.mjs";
import { inspectReadiness } from "./inspection.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  ALL_SKILL_ROOTS,
  adapterFlags,
  adapterLabels,
  resolveAdapterIds,
  selectedSkillRoots,
  shouldIncludeScaffoldPath
} from "./adapters.mjs";
import { loadInstallationFiles } from "./assets.mjs";
import { detectProjectContext, detectProfile } from "./detect.mjs";
import { createTransaction, rollback, saveMergeConflicts, writeConfigFile, writeTransactionReport } from "./file-ops.mjs";
import { getBranch, getCommit, getManagedDiff, getStatus, requireRepositoryRoot, statusToObject } from "./repository.mjs";
import { hasSymlinkComponent, isApprovedConfigPath, isProtectedApplicationPath } from "./paths.mjs";
import { createOwnershipPlan, finalizeOwnership, ownedContent } from "./ownership.mjs";
import { createRunner } from "./runner.mjs";
import {
  gitignoreSection,
  managedSection,
  renderJiraTemplate,
  renderMergeRequestTemplate,
  renderProjectYaml
} from "./templates.mjs";
import { checkCodeGraph, checkCocoIndex, refreshIndexes } from "./tools.mjs";
import { getPackageVersion } from "./version.mjs";
import { generatedSkillContent } from "./skill-resource.mjs";

const MAX_SKILL_RESOURCE_FILES = 512;
const MAX_SKILL_RESOURCE_BYTES = 2 * 1024 * 1024;
const MAX_SKILL_TOTAL_BYTES = 16 * 1024 * 1024;

function transactionId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "Z");
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

function canonicalSkillFiles(root, skillRoot) {
  const skillRootRel = path.relative(root, skillRoot).replaceAll("\\", "/");
  if (hasSymlinkComponent(root, skillRootRel)) {
    throw new Error(`Bootstrap refuses to read a symbolic link in canonical skill resources: ${skillRootRel}`);
  }
  const resolvedSkillRoot = fs.realpathSync(skillRoot);
  const files = [];
  let totalBytes = 0;

  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const source = path.join(directory, entry.name);
      const sourceRel = path.relative(root, source).replaceAll("\\", "/");
      if (entry.isSymbolicLink() || hasSymlinkComponent(root, sourceRel)) {
        throw new Error(`Bootstrap refuses to read a symbolic link in canonical skill resources: ${sourceRel}`);
      }
      if (entry.isDirectory()) {
        visit(source);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`Bootstrap refuses unsupported canonical skill resource type: ${sourceRel}`);
      }
      const resolvedSource = fs.realpathSync(source);
      const resolvedRel = path.relative(resolvedSkillRoot, resolvedSource);
      if (resolvedRel === ".." || resolvedRel.startsWith(`..${path.sep}`) || path.isAbsolute(resolvedRel)) {
        throw new Error(`Bootstrap refuses canonical skill resource outside its skill root: ${sourceRel}`);
      }
      const bytes = fs.lstatSync(source).size;
      if (bytes > MAX_SKILL_RESOURCE_BYTES) {
        throw new Error(`Canonical skill resource exceeds ${MAX_SKILL_RESOURCE_BYTES} byte limit: ${sourceRel}`);
      }
      files.push(source);
      totalBytes += bytes;
      if (files.length > MAX_SKILL_RESOURCE_FILES) {
        throw new Error(`Canonical skill exceeds ${MAX_SKILL_RESOURCE_FILES} resource limit: ${skillRootRel}`);
      }
      if (totalBytes > MAX_SKILL_TOTAL_BYTES) {
        throw new Error(`Canonical skill exceeds ${MAX_SKILL_TOTAL_BYTES} total byte limit: ${skillRootRel}`);
      }
    }
  };

  visit(skillRoot);
  return files;
}

function syncSkills(root, transaction, dryRun, selectedAdapters) {
  const srcRoot = path.join(root, ".ai", "skills-src");
  if (!fs.existsSync(srcRoot) || dryRun) return;
  const destinations = selectedSkillRoots(selectedAdapters);
  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink()) {
      const sourceRel = path.relative(root, path.join(srcRoot, entry.name)).replaceAll("\\", "/");
      throw new Error(`Bootstrap refuses to read a symbolic link in canonical skill resources: ${sourceRel}`);
    }
    if (!entry.isDirectory() || entry.name === "mendix-development") continue;
    const skillRoot = path.join(srcRoot, entry.name);
    if (!fs.existsSync(path.join(skillRoot, "SKILL.md"))) continue;
    for (const source of canonicalSkillFiles(root, skillRoot)) {
      const text = fs.readFileSync(source, "utf8");
      const sourceRel = path.relative(root, source).replaceAll("\\", "/");
      const resourceRel = path.relative(skillRoot, source).replaceAll("\\", "/");
      const generated = generatedSkillContent(sourceRel, text);
      for (const destination of destinations) {
        writeConfigFile(root, transaction, `${destination}/${entry.name}/${resourceRel}`, generated, { generatedOnly: true, upstreamContent: generatedSkillContent(sourceRel, transaction.incomingContents.get(sourceRel) ?? text) });
      }
    }
  }
}

function installationFiles(selectedAdapters) {
  const files = loadInstallationFiles();
  for (const rel of [...files.keys()]) {
    if (ALL_SKILL_ROOTS.some((root) => rel.startsWith(`${root}/`))) {
      files.delete(rel);
      continue;
    }
    if (!shouldIncludeScaffoldPath(rel, selectedAdapters)) files.delete(rel);
  }
  return files;
}

function validateNoApplicationChanges(root, initialStatus, finalStatus, transaction, detection) {
  const errors = [];
  for (const rel of transaction.touched) {
    if (!isApprovedConfigPath(rel)) errors.push(`Non-approved path touched: ${rel}`);
    if (isProtectedApplicationPath(rel, detection.protectedPaths)) errors.push(`Protected application path touched: ${rel}`);
  }
  for (const [rel] of finalStatus) {
    const existedBefore = initialStatus.has(rel);
    if (!existedBefore && !isApprovedConfigPath(rel)) {
      errors.push(`Unexpected new non-AI path: ${rel}`);
    }
  }
  if (transaction.sourceControl?.type !== "git") {
    for (const [rel, before] of initialStatus) if (!isApprovedConfigPath(rel) && finalStatus.get(rel) !== before) errors.push(`Application file changed during installation: ${rel}`);
  }
  return errors;
}

function reviewCommands() {
  return `Developer review commands:

git status
git diff -- AGENTS.md CLAUDE.md GEMINI.md CONVENTIONS.md .aider.conf.yml AI_AGENT_TEAM_GUIDE.md .ai .agents .claude .codex .github .cursor .windsurf .amazonq .junie .cline .clinerules .continue .ai-agent-kit .mcp.json .gitignore

Recommended staging command:

git add AGENTS.md CLAUDE.md GEMINI.md CONVENTIONS.md .aider.conf.yml AI_AGENT_TEAM_GUIDE.md .ai .agents .claude .codex .github .cursor .windsurf .amazonq .junie .cline .clinerules .continue .ai-agent-kit .mcp.json .gitignore

Recommended commit message:

chore(ai): add AI agent operating system

Suggested MR title:

chore(ai): add AI agent operating system`;
}

export async function bootstrap(options, deps = {}) {
  const startedAt = new Date().toISOString();
  const io = deps.io ?? console;
  const runner = deps.runner ?? createRunner();
  const packageVersion = deps.packageVersion ?? getPackageVersion();
  const preset = options.preset ?? "governed";
  let step = 1;
  const progress = (number, message) => { step = number; if (!options.dryRun) io.log(`[${number}/7] ${message}`); };
  progress(1, "Checking Node and the target working copy...");
  if (Number(process.versions.node.split(".")[0]) < 20) throw new Error("Node 20+ is required. Install a supported Node LTS version, then rerun this command.");
  let root;
  try { root = requireRepositoryRoot(runner, path.resolve(options.target)); }
  catch (error) { io.log("[1/7] FAILED — Working copy unavailable. Open an existing project folder, then rerun the same install command. No installation files were written."); throw error; }
  const repository = resolveRepository(runner, root);
  const gitInfo = { branch: getBranch(runner, root), commit: getCommit(runner, root) };
  const initialStatus = getStatus(runner, root);
  const detection = detectProfile(root, options.profile);
  detection.context = detectProjectContext(root);
  let selectedAdapters = resolveAdapterIds(options);
  const metadataPath = path.join(root, ".ai-agent-kit/installation.json");
  if (hasSymlinkComponent(root, ".ai-agent-kit/installation.json")) throw new Error("Unsafe installation metadata path");
  let priorInstallation = null;
  if (fs.existsSync(metadataPath)) {
    try { priorInstallation = JSON.parse(fs.readFileSync(metadataPath, "utf8")); if (!priorInstallation || typeof priorInstallation !== "object" || Array.isArray(priorInstallation)) throw new Error("Invalid metadata object"); }
    catch { throw new Error(`Invalid .ai-agent-kit/installation.json. Restore this file from a known-good backup, then rerun installation. Existing files were preserved.`); }
  }
  if (priorInstallation && options.agents == null && !options.claudeOnly && !options.codexOnly) {
    const previousAdapters = Object.entries(priorInstallation.adapters ?? {}).filter(([, enabled]) => enabled).map(([id]) => id);
    if (previousAdapters.length) selectedAdapters = resolveAdapterIds({ agents: previousAdapters });
  }
  const priorSetup = priorInstallation?.setup_observation ?? null;
  const txId = deps.transactionId ?? transactionId(deps.now ?? new Date());
  const transaction = createTransaction(
    root,
    txId,
    packageVersion,
    statusToObject(initialStatus),
    detection,
    gitInfo,
    { createDirectories: !options.dryRun }
  );
  transaction.sourceControl = repository;
  transaction.legacyBaselines = recoverLegacyBaselines(root, priorInstallation?.managedFiles ?? []);
  transaction.priorManaged = new Map((priorInstallation?.managedFiles ?? []).map(entry => [entry.path, entry]));
  let finalToolStatus = { codegraph: "BLOCKED", cocoindex: "BLOCKED" };

  try {
    if (options.dryRun) {
      if (options.mendix) { const { planMendix } = await import("./mendix/setup.mjs"); io.log(JSON.stringify(planMendix({ ...options, target: root }), null, 2)); }
      const planned = adaptFilesToRepository(installationFiles(selectedAdapters), repository);
      io.log(`AI Agent Kit Bootstrap: DRY RUN

Repository: ${root}
Preset: ${preset}
Detected profile: ${detection.profile}
Project context: ${detection.context?.project_state ?? "unknown"} (${detection.context?.evidence?.length ?? 0} evidence items)
Selected adapters: ${adapterLabels(selectedAdapters).join(", ")}
Planned file operations:
${[...planned.keys()].map((file) => `- ${file}`).join("\n")}
- Selected root instruction files use managed sections
- AI_AGENT_TEAM_GUIDE.md
${repository.type === "git" ? "- .gitignore managed section" : "- Guidance mode; no Git-dependent hook activation"}

No files were modified.
No tools were installed.
No indexes were built.
No source-control history or branches were changed.`);
      return { status: "dry-run", root, detection, transaction };
    }

    progress(2, `Preparing ${adapterLabels(selectedAdapters).join(", ")} configuration and checking optional integrations...`);
    const optionalRunner = { run: (command, args, runOptions) => runner.run(command, args, { ...runOptions, timeout: Math.min(runOptions?.timeout ?? 5000, 5000) }) };
    const toolStatus = { codegraph: checkCodeGraph(optionalRunner, root), cocoindex: checkCocoIndex(optionalRunner, root) };
    const scaffoldFiles = adaptFilesToRepository(installationFiles(selectedAdapters), repository);
    // Do not configure hosts to spawn executables that do not exist. A later
    // reinstall discovers newly installed tools; user-supplied servers are merged.
    filterOptionalIntegrations(scaffoldFiles, toolStatus);
    const ownershipPlan = createOwnershipPlan(scaffoldFiles, { selectedAdapters }).filter(entry => repository.type === "git" || entry.path !== ".gitignore");
    for (const [rel, content] of scaffoldFiles) {
      if (["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md"].includes(rel)) continue;
      if (rel === ".ai/verification.json" && fs.existsSync(path.join(root, rel))) {
        if (hasSymlinkComponent(root, rel)) throw new Error(`Bootstrap refuses symbolic-link configuration: ${rel}`);
        transaction.filesPreserved.push(rel);
        continue;
      }
      let incoming = content;
      if (rel === ".ai/verification.json") {
        try {
          const detected = detectProjectPipeline(root, { allowUnpinnedDetection: true });
          delete detected.runner; // active chat is the executor; no recursive worker.
          incoming = `${JSON.stringify(detected, null, 2)}\n`;
          transaction.pipelineDetection = { status: "DETECTED_NOT_PINNED", checks: detected.checks.map(check => check.id) };
        } catch (error) { transaction.pipelineDetection = { status: "MANUAL_CONFIGURATION", reason: error.message }; }
      }
      writeConfigFile(root, transaction, rel, incoming, { generatedOnly: true });
    }
    for (const rel of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md"]) {
      if (scaffoldFiles.has(rel)) {
        writeConfigFile(root, transaction, rel, managedSection(scaffoldFiles.get(rel)), { mode: "managed-section" });
      }
    }
    if (repository.type === "git") writeConfigFile(root, transaction, ".gitignore", gitignoreSection(), { mode: "managed-section" });
    progress(3, "Installing skills, rules and the version-bound agent runtime...");
    syncSkills(root, transaction, options.dryRun, selectedAdapters);

    writeConfigFile(root, transaction, ".ai-agent-kit/project.yaml", renderProjectYaml({ detection }));

    progress(4, "Checking optional repository search tools (native search is available as fallback)...");
    io.log(`      CodeGraph: ${toolStatus.codegraph.status}`);
    io.log(`      CocoIndex: ${toolStatus.cocoindex.status}`);
    transaction.toolInstallationResults.push(`CodeGraph initial: ${toolStatus.codegraph.status}`);
    transaction.toolInstallationResults.push(`CocoIndex initial: ${toolStatus.cocoindex.status}`);
    transaction.toolInstallationResults.push("Bootstrap never installs global tools. Use tools plan and tools install --apply.");
    transaction.indexResults.push(...refreshIndexes(runner, root, toolStatus, options.refreshIndexes));
    finalToolStatus = { codegraph: toolStatus.codegraph.status, cocoindex: toolStatus.cocoindex.status };

    const resultForTemplates = {
      filesCreated: transaction.filesCreated,
      filesUpdated: transaction.filesUpdated,
      filesPreserved: transaction.filesPreserved,
      conflicts: transaction.conflicts,
      toolStatus: finalToolStatus,
      validationResults: transaction.validationResults,
      backupLocation: path.relative(root, transaction.backupRoot).replaceAll("\\", "/")
    };
    writeConfigFile(root, transaction, ".ai-agent-kit/output/merge-request-description.md", renderMergeRequestTemplate({
      packageVersion,
      detection,
      result: resultForTemplates
    }));
    writeConfigFile(root, transaction, ".ai-agent-kit/output/jira-update.md", renderJiraTemplate({ result: resultForTemplates }));

    progress(5, "Checking installed hook commands and offline runtime resolution...");
    transaction.hookPreflight = probeInstalledHooks(root, selectedAdapters, repository);
    if (transaction.hookPreflight.status === "FAILED") throw new Error(`Installed hook preflight failed: ${transaction.hookPreflight.checks.filter(check => check.status === "FAILED").map(check => `${check.label}: ${check.detail}`).join("; ")}`);
    const managedFiles = finalizeOwnership(root, ownershipPlan, packageVersion).map((entry) => {
      const baseSnapshot = `.ai-agent-kit/baselines/${packageVersion}/${entry.path}`;
      const content = transaction.incomingContents.get(entry.path) ?? ownedContent(root, entry);
      writeConfigFile(root, transaction, baseSnapshot, content);
      return { ...entry, baseKind: "upstream", installedSha256: crypto.createHash("sha256").update(content, "utf8").digest("hex"), baseSnapshot, baseSha256: crypto.createHash("sha256").update(content, "utf8").digest("hex") };
    });
    const installation = {
      package: "@hunpeolabs/ai-agent-kit",
      version: packageVersion,
      contractVersion: 3,
      sourceControl: repository,
      runtimeMode: repository.type === "git" ? "governed" : "guidance",
      preset,
      repositoryRoot: root,
      repositoryCommit: gitInfo.commit,
      profile: detection.profile,
      technologies: detection.technologies,
      detectedVersions: detection.versions,
      detectedManifests: detection.manifests,
      adapters: adapterFlags(selectedAdapters),
      localOnly: true,
      setup_observation: priorSetup ?? { started_at: startedAt, finished_at: new Date().toISOString(), elapsed_ms: Date.now() - Date.parse(startedAt), command_count: 1, source: "OBSERVED_LOCAL_SETUP" },
      managedFiles
    };
    writeConfigFile(root, transaction, ".ai-agent-kit/installation.json", `${JSON.stringify(installation, null, 2)}\n`);

    if (deps.failStep === "after-write") {
      throw new Error("Injected bootstrap failure after write");
    }

    progress(6, "Validating the installation, preserved files and verification setup...");
    const finalStatus = getStatus(runner, root);
    const validationErrors = validateNoApplicationChanges(root, initialStatus, finalStatus, transaction, detection);
    if (transaction.conflicts.length) validationErrors.push(...transaction.conflicts);
    if (validationErrors.length) {
      throw new Error(`Bootstrap validation failed:\n${validationErrors.join("\n")}`);
    }
    transaction.validationResults.push("AI-agent setup validation passed.");
    transaction.validationResults.push("No application source code was modified.");
    transaction.validationResults.push("No forbidden Git operations were performed.");
    writeTransactionReport(transaction);

    const diff = getManagedDiff(runner, root);
    const alreadyCurrent = transaction.filesCreated.length === 0 && transaction.filesUpdated.length === 0;
    const readiness = inspectReadiness(root);
    progress(7, "Saving the installation report and next steps...");
    if (options.mendix) {
      const { setupMendix } = await import("./mendix/setup.mjs");
      transaction.mendix = await setupMendix({ ...options, target: root, adapters: selectedAdapters }, { ...deps.mendix, io });
    }
    const summary = setupSummary({ root, transaction, selectedAdapters, packageVersion, toolStatus: finalToolStatus, readiness });
    writeTransactionReport(transaction);
    io.log(summary);
    if (options.verbose && diff.stdout.trim()) {
      io.log("\nLocal Git diff:\n");
      io.log(diff.stdout);
    }

    if (options.verbose && repository.type === "git") io.log(`\n${reviewCommands()}`);
    return { status: alreadyCurrent ? "already-current" : "success", root, detection, transaction, toolStatus: finalToolStatus };
  } catch (error) {
    if (!options.dryRun) {
      transaction.failure = { step, message: error.message };
      rollback(root, transaction);
      saveMergeConflicts(root, transaction);
      writeTransactionReport(transaction);
    }
    io.log(`[${step}/7] FAILED — ${error.message}\nInstallation file changes rolled back. Keep the existing kit; do not delete it. Ask your agent to resolve the saved conflict evidence and retry the upgrade.${transaction.resolutionFile ? `\nResolution file: ${transaction.resolutionFile}` : ""}\nReport: ${path.join(transaction.txRoot, "report.json")}`);
    throw error;
  }
}
