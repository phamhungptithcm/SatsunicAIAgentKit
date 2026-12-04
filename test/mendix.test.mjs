import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { spawnSync } from "node:child_process";
import { discoverProject, inside, parseStatus, readState, projectFiles, revision, STATE, hash } from "../src/mendix/project.mjs";
import { setupMendix, planMendix } from "../src/mendix/setup.mjs";
import { provisionMxcli, TOOLCHAIN, runTool, writeQualificationTarget, isWriteQualified } from "../src/mendix/tools.mjs";
import { createBridge, serveBridge } from "../src/mendix/bridge.mjs";
import { checkScript, assertEditorClosed, previewChange, applyChange, recoverChange } from "../src/mendix/changes.mjs";
import { parseBootstrapArgs, parseUpdateArgs, main } from "../src/cli.mjs";
import { bootstrap } from "../src/bootstrap.mjs";
import { persistRuntimeBundle, verifyRuntimeBundle } from "../src/mendix/runtime-bundle.mjs";
import { beginSetup, recoverSetup } from "../src/mendix/setup-transaction.mjs";
import { pathToFileURL } from "node:url";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-mendix-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, "App.mpr"), "fixture model");
  return root;
}
function write(root, rel, value) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === "string" ? value : JSON.stringify(value)); }
function mockTools(root, overrides = {}) {
  const executable = path.join(root, "fake-mxcli"); fs.writeFileSync(executable, "fixture executable");
  const calls = [];
  return { calls, io: { log() {} },
    provisionMxcli: async () => ({ path: executable, version: "v0.35.0", sha256: hash("fixture executable"), platform: process.platform, arch: process.arch }),
    provisionValidator: async () => ({ status: "UNAVAILABLE", reason: "fixture", writeReady: false }),
    probeBridge: async () => ({ status: "PASSED" }), verifyTool() {},
    execute: async (command, args) => { calls.push([command, args]); if (args.includes("STATUS")) return { code: 0, stdout: "Mendix Version: 9.24.30.51827\nMPR Format: v1\n", stderr: "" }; if (args.includes("show")) return { code: 0, stdout: '[{"Module":"App"}]', stderr: "" }; return { code: 0, stdout: "module App", stderr: "" }; }, ...overrides
  };
}
async function installed(t, overrides) { const root = fixture(t), deps = mockTools(root, overrides); await setupMendix({ target: root, adapters: ["codex", "claude"] }, deps); return { root, deps, state: readState(root) }; }

test("MX opt-in parsers keep the normal default and reject missing project flags", () => {
  assert.equal(parseBootstrapArgs([]).mendix, undefined);
  assert.equal(parseUpdateArgs(["--apply"]).mendix, undefined);
  for (const parse of [args => parseBootstrapArgs(args), args => parseUpdateArgs(["--apply", ...args])]) {
    assert.equal(parse(["--mendix"]).mendix, true);
    assert.equal(parse(["--mendix", "--mendix-project", "App.mpr"]).mendixProject, "App.mpr");
    assert.throws(() => parse(["--mendix-project", "App.mpr"]), /requires --mendix/);
    assert.throws(() => parse(["--mendix-project"]), /requires/);
  }
});
test("MX uninstall cannot acquire Mendix tools", async () => { await assert.rejects(main(["uninstall", "--apply", "--mendix"], { log() {} }), /uninstall/); });
test("MX discovery selects one nested project and ignores dependencies/backups", t => {
  const root = fixture(t); fs.renameSync(path.join(root, "App.mpr"), path.join(root, "Name with spaces.mpr"));
  write(root, "node_modules/fake.mpr", "x"); write(root, "backups/old.mpr", "x");
  assert.equal(discoverProject(root), "Name with spaces.mpr");
});
test("MX ambiguous projects require an explicit choice", t => { const root = fixture(t); write(root, "Other.mpr", "x"); assert.throws(() => discoverProject(root), /Choose/); assert.equal(discoverProject(root, "Other.mpr"), "Other.mpr"); });
test("MX missing app does not create one", t => { const root = fixture(t); fs.rmSync(path.join(root, "App.mpr")); assert.throws(() => discoverProject(root), /No Mendix/); assert.deepEqual(fs.readdirSync(root), [".git"]); });
test("MX traversal and symlink binding are rejected", t => { const root = fixture(t); for (const name of ["../x.mpr", "/tmp/x.mpr", "C:/x.mpr"]) assert.throws(() => inside(root, name)); fs.symlinkSync(path.join(root, "App.mpr"), path.join(root, "Alias.mpr")); assert.throws(() => discoverProject(root, "Alias.mpr"), /symbolic/); });
test("MX status uses exact model version and labels filename-derived names", () => { assert.deepEqual(parseStatus("Mendix Version: 11.13.0\nMPR Format: v2", "Orders.mpr"), { version: "11.13.0", format: 2, name: "Orders", nameSource: "mpr-filename" }); assert.throws(() => parseStatus("Version unknown", "11.13.mpr"), /no version was guessed/); });
test("MX unknown extension schema cannot silently migrate", t => { const root = fixture(t); write(root, STATE, { schema: 99 }); assert.throws(() => readState(root), /Unsupported/); });
test("MX dry run has no filesystem or tool side effects", t => { const root = fixture(t), before = fs.readdirSync(root); assert.equal(planMendix({ target: root }).modified, false); assert.deepEqual(fs.readdirSync(root), before); });
test("MX setup merges selected hosts and preserves model content", async t => {
  const root = fixture(t); write(root, ".mcp.json", { mcpServers: { custom: { command: "custom" } } }); write(root, ".codex/config.toml", '# user comment\nmodel = "custom"\n');
  const before = revision(projectFiles(root, "App.mpr")); const state = await setupMendix({ target: root, adapters: ["codex", "claude"] }, mockTools(root));
  assert.equal(state.identity.version, "9.24.30.51827"); assert.equal(state.writeReady, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".mcp.json"))).mcpServers.custom.command, "custom");
  assert.match(fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8"), /# user comment/);
  assert.equal(revision(projectFiles(root, "App.mpr")), before);
});
test("MX Codex-only setup does not add Claude config", async t => { const root = fixture(t); await setupMendix({ target: root, adapters: ["codex"] }, mockTools(root)); assert.equal(fs.existsSync(path.join(root, ".mcp.json")), false); });
test("MX repeated setup is idempotent and preserves customized guidance", async t => {
  const { root, deps } = await installed(t); const first = fs.readFileSync(path.join(root, STATE), "utf8");
  await setupMendix({ target: root, adapters: ["codex", "claude"] }, deps); assert.equal(fs.readFileSync(path.join(root, STATE), "utf8"), first);
  const skill = ".ai/skills-src/mendix-development/SKILL.md"; fs.appendFileSync(path.join(root, skill), "\nLocal convention.\n");
  await setupMendix({ target: root, adapters: ["codex", "claude"] }, deps); assert.match(fs.readFileSync(path.join(root, skill), "utf8"), /Local convention/);
});
test("MX MCP namespace collisions fail without overwriting", async t => { const root = fixture(t), text = '{"mcpServers":{"ai-agent-kit-mendix":{"command":"custom"}}}'; write(root, ".mcp.json", text); await assert.rejects(setupMendix({ target: root, adapters: ["claude"] }, mockTools(root)), /differs/); assert.equal(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"), text); assert.equal(readState(root), null); });
test("MX malformed host config is preserved", async t => { const root = fixture(t); write(root, ".mcp.json", "{broken"); await assert.rejects(setupMendix({ target: root, adapters: ["claude"] }, mockTools(root))); assert.equal(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"), "{broken"); });
test("MX failed bridge probe rolls back new owned files", async t => { const root = fixture(t), deps = mockTools(root, { probeBridge: async () => { throw new Error("injected"); } }); await assert.rejects(setupMendix({ target: root, adapters: ["codex"] }, deps), /MENDIX_SETUP_FAILED/); assert.equal(readState(root), null); assert.equal(fs.existsSync(path.join(root, ".codex/config.toml")), false); assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model"); });
test("MX missing v2 contents fails before configuration", async t => { const root = fixture(t); const deps = mockTools(root, { execute: async () => ({ code: 0, stdout: "Mendix Version: 11.13.0\nMPR Format: v2", stderr: "" }) }); await assert.rejects(setupMendix({ target: root, adapters: ["codex"] }, deps), /missing mprcontents/); assert.equal(readState(root), null); });
test("MX model changes during setup prevent activation", async t => { const root = fixture(t), deps = mockTools(root); const execute = deps.execute; deps.execute = async (...args) => { const r = await execute(...args); fs.appendFileSync(path.join(root, "App.mpr"), "changed"); return r; }; await assert.rejects(setupMendix({ target: root, adapters: ["codex"] }, deps), /changed during setup/); assert.equal(readState(root), null); });
test("MX unknown architecture does not download", async t => { const root = fixture(t); await assert.rejects(provisionMxcli({ cacheRoot: root, arch: "unknown", fetcher() { assert.fail(); } }), /No qualified/); });
test("MX corrupt cached binary is rejected before execution", async t => { const root = fixture(t); write(root, `${TOOLCHAIN.mxcliVersion}/darwin-arm64/mxcli`, "corrupt"); await assert.rejects(provisionMxcli({ cacheRoot: root, platform: "darwin", arch: "arm64", execute() { assert.fail(); } }), /checksum/); });
test("MX download checksum mismatch never activates the binary", async t => { const root = fixture(t); await assert.rejects(provisionMxcli({ cacheRoot: root, platform: "darwin", arch: "arm64", fetcher: async () => new Response("wrong"), execute() { assert.fail(); } }), /checksum/); assert.equal(fs.existsSync(path.join(root, TOOLCHAIN.mxcliVersion, "darwin-arm64/mxcli")), false); });
test("MX HTTP failure releases owned download lock", async t => { const root = fixture(t); await assert.rejects(provisionMxcli({ cacheRoot: root, platform: "darwin", arch: "arm64", fetcher: async () => new Response("", { status: 503 }) }), /HTTP 503/); assert.equal(fs.existsSync(path.join(root, TOOLCHAIN.mxcliVersion, "darwin-arm64/mxcli.lock")), false); });
test("MX bridge binds identity and paginates typed reads", async t => { const { root, deps } = await installed(t); const call = createBridge(root, deps); assert.equal((await call("mendix_status")).project, "App.mpr"); assert.equal((await call("mendix_list", { type: "modules", limit: 1 })).items.length, 1); await assert.rejects(call("mendix_list", { type: "modules; DROP MODULE App" }), /Unsupported/); await assert.rejects(call("mendix_describe", { type: "entity", name: "--help" }), /identifier/); await assert.rejects(call("mendix_describe", { type: "entity", name: "App.Entity", project: "elsewhere.mpr" }), /Unknown tool argument/); });
test("MX bridge rejects a changed project version", async t => { const { root, deps } = await installed(t); const old = deps.execute; deps.execute = async (c, a) => a.includes("STATUS") ? { code: 0, stdout: "Version: 11.13.0\nFormat: v2", stderr: "" } : old(c, a); await assert.rejects(createBridge(root, deps)("mendix_status"), /version\/format changed/); });
test("MX unqualified writes do not execute even with forged state readiness", async t => { const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true; await assert.rejects(previewChange(root, state, { script: "CREATE MODULE Example;" }), /qualification/); });
test("MX read-only tools reject arbitrary MDL and shell arguments", async t => { const { root, deps } = await installed(t); await assert.rejects(createBridge(root, deps)("mendix_status", { command: "rm -rf /" }), /Unknown tool argument/); });
test("MX MDL preflight rejects project switches and external operations", () => { for (const script of ["OPEN PROJECT '/tmp/other.mpr'; CREATE MODULE X;", "CREATE MODULE X; EXECUTE SQL 'bad';", "IMPORT MODULE 'other';", "CREATE MODULE 'unterminated"]) assert.throws(() => checkScript(script)); assert.equal(checkScript("CREATE MODULE Example;"), "CREATE MODULE Example;"); });
test("MX editor process detection fails closed", async () => { await assert.rejects(assertEditorClosed(async () => ({ code: 0, stdout: "StudioPro.exe" })), /Close/); await assert.rejects(assertEditorClosed(async () => ({ code: 1, stdout: "" })), /Cannot establish/); await assertEditorClosed(async () => ({ code: 0, stdout: "node\nlaunchd" })); });
test("MX subprocess timeout and output limits are bounded", async () => { await assert.rejects(runTool(process.execPath, ["-e", "setInterval(()=>{},1000)"], { timeout: 40 }), /timed out/); await assert.rejects(runTool(process.execPath, ["-e", "process.stdout.write('x'.repeat(10000))"], { maxBytes: 50 }), /output limit/); });
test("MX stdio MCP handshake and typed error response", async t => {
  const { root, deps } = await installed(t); const input = new PassThrough(), output = new PassThrough(); let text = ""; output.on("data", b => text += b);
  serveBridge(root, { ...deps, input, output });
  input.write('{bad}\n'); input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }) + "\n");
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "mendix_status" } }) + "\n");
  await new Promise(resolve => setTimeout(resolve, 100)); input.destroy(); output.destroy();
  const rows = text.trim().split("\n").map(JSON.parse); assert.equal(rows[0].error.code, -32700); assert.equal(rows.find(r => r.id === 1).result.protocolVersion, "2025-03-26"); assert.ok(rows.find(r => r.id === 2).result.tools.some(t => t.name === "mendix_describe")); assert.match(rows.find(r => r.id === 3).result.content[0].text, /App.mpr/);
});
test("MX normal bootstrap never invokes optional provisioners", async t => {
  const root = fixture(t); spawnSync("git", ["init", "-q"], { cwd: root });
  const deps = { io: { log() {} }, mendix: { provisionMxcli() { assert.fail("Mendix was invoked without opt-in"); } } };
  await bootstrap({ target: root, agents: "codex" }, deps);
  assert.equal(readState(root), null); assert.equal(fs.existsSync(path.join(root, ".ai/skills-src/mendix-development")), false);
});
test("MX ordinary bootstrap preserves an enabled extension without provisioning", async t => {
  const root = fixture(t); spawnSync("git", ["init", "-q"], { cwd: root }); const quiet = { log() {} };
  await bootstrap({ target: root, agents: "codex" }, { io: quiet });
  await setupMendix({ target: root, adapters: ["codex"] }, mockTools(root));
  const paths = [STATE, ".codex/config.toml", ".agents/skills/mendix-development/SKILL.md", ".ai-agent-kit/mendix/runtime/bridge.mjs"];
  const before = paths.map(p => fs.readFileSync(path.join(root, p), "utf8"));
  await bootstrap({ target: root, agents: "codex" }, { io: quiet, mendix: { provisionMxcli() { assert.fail(); } } });
  assert.deepEqual(paths.map(p => fs.readFileSync(path.join(root, p), "utf8")), before);
});
test("MX installed runtime customization is preserved by refusing replacement", async t => { const { root, deps } = await installed(t); fs.appendFileSync(path.join(root, ".ai-agent-kit/mendix/runtime/bridge.mjs"), "\n// local runtime change\n"); await assert.rejects(setupMendix({ target: root, adapters: ["codex"] }, deps), /unverified local changes/); assert.match(fs.readFileSync(path.join(root, ".ai-agent-kit/mendix/runtime/bridge.mjs"), "utf8"), /local runtime change/); });
test("MX qualified synthetic preview checks binding, applies exact candidate and rejects replay", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const context = { adapter: "codex", taskId: "TASK-1", sessionId: "SESSION-1" }, trusted = new Map();
  const deps = { authorize(r, c) { assert.equal(r, root); assert.deepEqual(c, context); }, assertEditorClosed: async () => {}, recordReceipt(r, receipt) { trusted.set(receipt.id, JSON.stringify(receipt)); }, claimReceipt() {}, verifyReceipt(r, receipt) { assert.equal(JSON.stringify({ ...receipt, status: "PREVIEWED" }), trusted.get(receipt.id)); }, perform(r, c, p, operation) { operation(); }, execute: async (command, args) => { if (args[0] === "exec") fs.writeFileSync(args[args.indexOf("-p") + 1], "fixed model"); return { code: 0, stdout: "validation passed", stderr: "" }; } };
  const preview = await previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model");
  const result = await applyChange(root, state, { receipt: preview.receipt, context }, deps);
  assert.equal(result.status, "APPLIED"); assert.equal(result.behaviorTest, "NOT_RUN"); assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixed model");
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context }, deps), /stale/);
});
test("MX stale preview cannot overwrite a concurrent model edit", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const context = { adapter: "claude", taskId: "TASK-2", sessionId: "SESSION-2" };
  const deps = { authorize() {}, assertEditorClosed: async () => {}, recordReceipt() {}, execute: async () => ({ code: 0, stdout: "pass", stderr: "" }) };
  const preview = await previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps);
  fs.appendFileSync(path.join(root, "App.mpr"), "user edit");
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context }, deps), /inputs changed/);
  assert.match(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), /user edit/);
});
test("MX failed multi-file application recovers without overwriting later edits", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  write(root, "javasource/example.java", "before java");
  const context = { adapter: "codex", taskId: "TASK-3", sessionId: "SESSION-3" };
  const deps = { authorize() {}, assertEditorClosed: async () => {}, recordReceipt() {}, verifyReceipt() {}, claimReceipt() {}, execute: async (command, args, options) => { if (args[0] === "exec") { fs.writeFileSync(args[args.indexOf("-p") + 1], "candidate"); write(options.cwd, "javasource/example.java", "candidate java"); } return { code: 0, stdout: "pass", stderr: "" }; }, perform(r, c, p, op) { if (p.endsWith(".java")) throw new Error("injected failure"); op(); } };
  const preview = await previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps);
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context }, deps), /needs recovery/);
  fs.writeFileSync(path.join(root, "App.mpr"), "later user edit");
  const recovered = await recoverChange(root, state, { receipt: preview.receipt, context }, deps);
  assert.equal(recovered.status, "NEEDS_RECOVERY"); assert.deepEqual(recovered.conflicts, ["App.mpr"]); assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "later user edit");
  fs.writeFileSync(path.join(root, "App.mpr"), "candidate");
  assert.equal((await recoverChange(root, state, { receipt: preview.receipt, context }, deps)).status, "ROLLED_BACK");
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model");
});
test("MX changing the candidate or session invalidates preview application", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const context = { adapter: "codex", taskId: "TASK-4", sessionId: "SESSION-4" };
  const deps = { authorize() {}, assertEditorClosed: async () => {}, recordReceipt() {}, execute: async () => ({ code: 0, stdout: "pass", stderr: "" }) };
  const preview = await previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps);
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context: { ...context, sessionId: "different" } }, deps), /another task\/session/);
  write(root, `.ai-agent-kit/mendix/changes/${preview.receipt}/candidate/App.mpr`, "tampered");
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context }, deps), /inputs changed/);
});
test("MX native read classification requires the installed bridge and never classifies apply as read-only", async t => {
  const { readOnlyTool } = await import("../src/hook-guards.mjs"); const { root } = await installed(t);
  assert.equal(readOnlyTool({ cwd: root, tool_name: "mcp__ai-agent-kit-mendix__mendix_status" }).readOnly, true);
  assert.equal(readOnlyTool({ cwd: root, tool_name: "mcp__ai-agent-kit-mendix__mendix_apply" }).readOnly, false);
  assert.equal(readOnlyTool({ cwd: root, tool_name: "mcp__ai_agent_kit_mendix.mendix_status" }).readOnly, true);
  fs.appendFileSync(path.join(root, ".ai-agent-kit/mendix/runtime/bridge.mjs"), "\n// changed");
  assert.equal(readOnlyTool({ cwd: root, tool_name: "mcp__ai-agent-kit-mendix__mendix_status" }).readOnly, false);
});

test("MX dangling links cannot redirect model paths or downloads", async t => {
  const root = fixture(t);
  fs.symlinkSync(path.join(root, "missing"), path.join(root, "dangling"));
  assert.throws(() => inside(root, "dangling/App.mpr"), /symbolic/);
  await assert.rejects(provisionMxcli({ cacheRoot: path.join(root, "dangling") }), /symbolic/);
});
test("MX interrupted setup locks are recovered, live owners are retained", async t => {
  const { acquireLock } = await import("../src/mendix/tools.mjs"); const root = fixture(t), file = path.join(root, "setup.lock");
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  fs.writeFileSync(file, JSON.stringify({ pid: Number(dead), token: "stale" }));
  const release = acquireLock(file);
  assert.throws(() => acquireLock(file), /already running/);
  release(); assert.equal(fs.existsSync(file), false);
});
test("MX abort cancels a tool before starting and while running", async () => {
  await assert.rejects(runTool(process.execPath, ["-e", "process.exit(0)"], { signal: AbortSignal.abort() }), /cancelled/);
  const controller = new AbortController(); const result = runTool(process.execPath, ["-e", "setInterval(()=>{},1000)"], { signal: controller.signal });
  setTimeout(() => controller.abort(), 40); await assert.rejects(result, /cancelled/);
});
test("MX MCP queue is bounded and cancelled queued calls do not execute", async t => {
  const { root, deps } = await installed(t); const input = new PassThrough(), output = new PassThrough(); let text = ""; output.on("data", data => text += data);
  serveBridge(root, { ...deps, input, output });
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) + "\n");
  input.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "mendix_status" } }) + "\n");
  input.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 2 } }) + "\n");
  for (let id = 3; id < 50; id++) input.write(JSON.stringify({ jsonrpc: "2.0", id, method: "ping" }) + "\n");
  await new Promise(resolve => setTimeout(resolve, 100)); input.destroy(); output.destroy();
  assert.match(text, /cancelled/); assert.match(text, /queue is full/);
});
test("MX update planning never provisions and resolves the repository root", async t => {
  const root = fixture(t); spawnSync("git", ["init", "-q"], { cwd: root });
  await bootstrap({ target: root, agents: "codex" }, { io: { log() {} } }); fs.mkdirSync(path.join(root, "nested"));
  let output = "";
  assert.equal(await main(["update", "--dry-run", "--target", path.join(root, "nested"), "--mendix"], { log(value) { output += value; } }, { mendix: { provisionMxcli() { assert.fail(); } } }), 0);
  assert.match(output, /PLANNED/); assert.equal(readState(root), null);
});


test("MX persistent governance runtime works after checkout relocation without npm cache", async t => {
  const { root, state } = await installed(t);
  const relocated = `${root}-relocated`; t.after(() => fs.rmSync(relocated, { recursive: true, force: true }));
  fs.renameSync(root, relocated);
  const directory = verifyRuntimeBundle(relocated, state.runtimeBundle);
  const binding = path.join(relocated, ".ai-agent-kit/mendix/runtime/binding.mjs");
  const source = fs.readFileSync(binding, "utf8");
  assert.ok(!source.includes("file://")); assert.ok(!source.includes(root));
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", "const {createRequire}=await import('node:module');const r=createRequire(process.argv[1]);const Database=r('better-sqlite3');const db=new Database(':memory:');db.prepare('SELECT 1').get();db.close();const m=await import(process.argv[2]);if(typeof m.authorize!=='function')process.exit(2);", path.join(directory, "package.json"), pathToFileURL(binding).href], { cwd: relocated, encoding: "utf8", env: { PATH: path.dirname(process.execPath), HOME: relocated } });
  assert.equal(result.status, 0, result.stderr);
});
test("MX persistent runtime refuses tampering and incompatible Node ABI", t => {
  const root = fixture(t), metadata = persistRuntimeBundle(root);
  verifyRuntimeBundle(root, metadata);
  const file = path.join(root, metadata.relativePath, "src/chat-session.mjs");
  fs.appendFileSync(file, "\n// tampered");
  assert.throws(() => verifyRuntimeBundle(root, metadata), /runtime changed/);
  assert.throws(() => persistRuntimeBundle(root), /runtime changed/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, metadata.relativePath, "bundle.json"), "utf8"));
  manifest.nodeAbi = "incompatible"; const text = JSON.stringify(manifest), id = hash(text);
  const moved = `.ai-agent-kit/mendix/runtimes/${id}`;
  fs.renameSync(path.join(root, metadata.relativePath), path.join(root, moved));
  fs.writeFileSync(path.join(root, moved, "bundle.json"), text);
  assert.throws(() => verifyRuntimeBundle(root, { ...metadata, id, relativePath: moved }), /different Node version/);
});
test("MX interrupted setup automatically restores owned files and can retry", t => {
  const root = fixture(t); write(root, ".mcp.json", "before");
  const files = new Map([[".mcp.json", "after"], [".codex/config.toml", "new"]]);
  beginSetup(root, files).apply();
  assert.equal(recoverSetup(root).status, "ROLLED_BACK");
  assert.equal(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"), "before");
  assert.equal(fs.existsSync(path.join(root, ".codex/config.toml")), false);
  const retry = beginSetup(root, files); retry.apply(); retry.commit();
  assert.equal(recoverSetup(root).status, "CLEAN");
  assert.equal(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"), "after");
});
test("MX interrupted setup preserves concurrent edits without partial rollback", t => {
  const root = fixture(t); write(root, ".mcp.json", "before");
  beginSetup(root, new Map([[".mcp.json", "after"], [".codex/config.toml", "new"]])).apply();
  write(root, ".codex/config.toml", "user edit");
  assert.throws(() => recoverSetup(root), /preserved concurrent edits/);
  assert.equal(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"), "after");
  assert.equal(fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8"), "user edit");
});
test("MX setup journal cannot redirect recovery into model files", t => {
  const root = fixture(t);
  write(root, ".ai-agent-kit/mendix/setup-journal.json", { schema: 1, status: "APPLYING", files: [{ path: "App.mpr", before: "malicious", after: "fixture model" }] });
  assert.throws(() => recoverSetup(root), /unsupported entry/);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model");
});

test("MX candidate snapshots include module and machine-learning source dependencies", t => {
  const root = fixture(t);
  for (const rel of ["modules/library/module.bin", "mlsource/model.bin", "mdlsource/flow.mdl"]) write(root, rel, "required source");
  const files = projectFiles(root, "App.mpr");
  for (const rel of ["modules/library/module.bin", "mlsource/model.bin", "mdlsource/flow.mdl"]) assert.ok(files.has(rel));
});
test("MX preview cancellation reaches subprocesses and removes the incomplete candidate", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const abort = new AbortController(), context = { adapter: "codex", sessionId: "cancel-session", taskId: "cancel-task" };
  const deps = { signal: abort.signal, authorize() {}, assertEditorClosed: async () => {}, recordReceipt() { assert.fail("cancelled preview must not receive a receipt"); }, execute: async (command, args, options) => {
    assert.equal(options.signal, abort.signal); abort.abort(); throw new Error("Mendix operation cancelled.");
  } };
  await assert.rejects(previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps), /cancelled/);
  assert.deepEqual(fs.readdirSync(path.join(root, ".ai-agent-kit/mendix/changes")), []);
  await assert.rejects(applyChange(root, state, { receipt: "unused", context }, deps), /cancelled/);
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model");
});


test("MX write qualification does not transfer between platforms, formats or tool builds", () => {
  const state = { identity: { version: "11.13.0", format: 2 }, mxcli: { platform: process.platform, arch: process.arch, sha256: hash("qualified tool") } };
  const target = writeQualificationTarget(state); TOOLCHAIN.qualifiedWriteTargets.push(target);
  try {
    assert.equal(isWriteQualified(state), true);
    for (const [group, field, value] of [["identity", "version", "11.14.0"], ["identity", "format", 1], ["mxcli", "platform", "another-platform"], ["mxcli", "arch", "another-arch"], ["mxcli", "sha256", hash("different build")]]) {
      const changed = structuredClone(state); changed[group][field] = value;
      assert.equal(isWriteQualified(changed), false, field);
    }
  } finally { TOOLCHAIN.qualifiedWriteTargets.pop(); }
});

test("MX application cannot follow a pre-existing staging symlink", async t => {
  const { root, state } = await installed(t); state.writeReady = true; state.validator.writeReady = true;
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state)); t.after(() => TOOLCHAIN.qualifiedWriteTargets.pop());
  const outside = fixture(t), external = path.join(outside, "App.mpr");
  const context = { adapter: "codex", sessionId: "safe-stage", taskId: "safe-stage" };
  const deps = { authorize() {}, assertEditorClosed: async () => {}, recordReceipt() {}, verifyReceipt() {}, claimReceipt() {}, perform(r, c, p, operation) { operation(); }, execute: async (command, values) => {
    if (values[0] === "exec") fs.writeFileSync(values[values.indexOf("-p") + 1], "candidate");
    return { code: 0, stdout: "passed", stderr: "" };
  } };
  const preview = await previewChange(root, state, { script: "CREATE MODULE Example;", context }, deps);
  fs.symlinkSync(external, path.join(root, `App.mpr.aak-${preview.receipt}`));
  await assert.rejects(applyChange(root, state, { receipt: preview.receipt, context }, deps), /symbolic links/);
  assert.equal(fs.readFileSync(external, "utf8"), "fixture model");
  assert.equal(fs.readFileSync(path.join(root, "App.mpr"), "utf8"), "fixture model");
  assert.equal((await recoverChange(root, state, { receipt: preview.receipt, context }, deps)).status, "ROLLED_BACK");
});
test("MX non-Git model inspection preserves SVN metadata without requiring its CLI", async t => {
  const root = fixture(t); fs.rmSync(path.join(root, ".git"), { recursive: true });
  write(root, ".svn/sentinel", "preserve metadata");
  const deps = mockTools(root, { runner: { run(command) { assert.equal(command, "svn"); return { code: 127, stdout: "", stderr: "not installed" }; } } });
  await setupMendix({ target: root, adapters: ["codex"] }, deps);
  const state = readState(root);
  assert.equal(state.repository.type, "svn"); assert.equal(state.readReady, true); assert.equal(state.writeReady, false);
  assert.equal(state.ignoreStatus, "NOT_CONFIGURED");
  assert.equal((await createBridge(root, deps)("mendix_status")).governance, "UNAVAILABLE_NON_GIT");
  assert.equal(fs.existsSync(path.join(root, ".gitignore")), false);
  assert.equal(fs.readFileSync(path.join(root, ".svn/sentinel"), "utf8"), "preserve metadata");
});
