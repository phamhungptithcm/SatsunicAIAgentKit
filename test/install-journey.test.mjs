import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { bootstrap } from "../src/bootstrap.mjs";
import { mergeHostJson, mergeHostToml } from "../src/config-merge.mjs";
import { detectProjectPipeline } from "../src/pipeline-policy.mjs";

const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-user-journey-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  put(root, "app.mjs", "export const add = (a,b) => a+b;\n");
  put(root, "package.json", JSON.stringify({ name: "user-project", private: true, scripts: { test: "node --test" } }));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  return root;
}
const runner = { run(command, args, opts) {
  if (command !== "git") return { code: 127, stdout: "", stderr: "not installed" };
  const p = spawnSync(command, args, { cwd: opts.cwd, encoding: "utf8" });
  return { code: p.status, stdout: p.stdout, stderr: p.stderr };
} };
const install = (root, logs = []) => bootstrap({ target: root, agents: "codex,claude" }, { runner, io: { log: value => logs.push(value) } });

test("J01: fresh install does not start optional MCP executables that are absent", async t => {
  const root = fixture(t); await install(root);
  const mcp = JSON.parse(fs.readFileSync(path.join(root, ".mcp.json")));
  assert.equal(mcp.mcpServers.codegraph, undefined);
  assert.equal(mcp.mcpServers["cocoindex-code"], undefined);
  const codex = fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8");
  assert.doesNotMatch(codex, /\[mcp_servers\.(?:codegraph|cocoindex-code)\]/);
});

test("J02: first npm lifecycle can propose real checks before npm writes the lockfile", async t => {
  const root = fixture(t); const result = await install(root);
  const policy = JSON.parse(fs.readFileSync(path.join(root, ".ai/verification.json")));
  assert.deepEqual(policy.checks.map(check => check.command), ["npm"]);
  assert.equal(policy.review_required, true);
  assert.equal(result.transaction.pipelineDetection.status, "DETECTED_NOT_PINNED");
  assert.throws(() => detectProjectPipeline(root), /lock/);
});

test("J03: ordinary quoted Codex tables merge without making the user edit configuration", () => {
  const local = '[projects."/tmp/my project"]\ntrust_level = "trusted"\n["features"]\nhooks = false\n';
  const merged = mergeHostToml(local, 'approval_policy = "on-request"\n[features]\nhooks = true\n[agents]\nmax_threads = 5\n');
  assert.match(merged, /trust_level = "trusted"/);
  assert.match(merged, /hooks = false/); assert.doesNotMatch(merged, /hooks = true/);
  assert.equal(mergeHostToml(merged, 'approval_policy = "on-request"\n[features]\nhooks = true\n[agents]\nmax_threads = 5\n'), merged);
});

test("J04: malformed user settings name the broken file and roll back without losing it", async t => {
  const root = fixture(t), logs = []; put(root, ".claude/settings.json", "{broken");
  await assert.rejects(install(root, logs), /\.claude\/settings\.json/);
  assert.equal(fs.readFileSync(path.join(root, ".claude/settings.json"), "utf8"), "{broken");
  assert.match(logs.join("\n"), /FAILED.*settings\.json/s);
  assert.equal(fs.existsSync(path.join(root, "CLAUDE.md")), false);
});

test("J05: one reinstall restores a missing launcher and keeps customized skills", async t => {
  const root = fixture(t); await install(root);
  fs.unlinkSync(path.join(root, ".ai/scripts/kit.mjs"));
  fs.appendFileSync(path.join(root, ".claude/skills/fix-bug/SKILL.md"), "\nLocal rule: retain user data.\n");
  await install(root);
  const version = spawnSync(process.execPath, [".ai/scripts/kit.mjs", "--version"], { cwd: root, encoding: "utf8" });
  assert.equal(version.status, 0, version.stderr);
  assert.match(fs.readFileSync(path.join(root, ".claude/skills/fix-bug/SKILL.md"), "utf8"), /Local rule/);
});

test("J06: an invalid task command does not tell the user to reinstall a healthy runtime", async t => {
  const root = fixture(t); await install(root);
  const result = spawnSync(process.execPath, [".ai/scripts/kit.mjs", "not-a-command"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /cache was removed|repair the binding/);
});

test("J07: damaged installation metadata stops early with a specific recovery path", async t => {
  const root = fixture(t); put(root, ".ai-agent-kit/installation.json", "{broken");
  await assert.rejects(install(root), /installation\.json.*restore|restore.*installation\.json/is);
  assert.equal(fs.readFileSync(path.join(root, ".ai-agent-kit/installation.json"), "utf8"), "{broken");
  assert.equal(fs.existsSync(path.join(root, "AGENTS.md")), false);
});

test("J08: existing custom MCP and disabled hooks survive optional-tool fallback", async t => {
  const root = fixture(t);
  put(root, ".mcp.json", JSON.stringify({ mcpServers: { codegraph: { command: "my-wrapper", args: ["--custom"] } } }));
  put(root, ".codex/config.toml", '[features]\nhooks = false\n[mcp_servers.codegraph]\ncommand = "my-wrapper"\n');
  await install(root);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, ".mcp.json"))).mcpServers.codegraph.command, "my-wrapper");
  assert.match(fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8"), /hooks = false/);
});

test("J09: missing optional tools retire only unchanged kit-owned MCP registrations", () => {
  const prior = JSON.stringify({ mcpServers: { codegraph: { command: "codegraph", args: ["serve", "--mcp"] } } });
  assert.deepEqual(JSON.parse(mergeHostJson(prior, '{"mcpServers":{}}', prior)).mcpServers, {});
  assert.equal(JSON.parse(mergeHostJson(prior, '{"mcpServers":{}}')).mcpServers.codegraph.command, "codegraph", "unowned server is preserved");
  const toml = '[mcp_servers.codegraph]\nenabled = true\ncommand = "codegraph"\nargs = ["serve", "--mcp"]\nstartup_timeout_sec = 20\ntool_timeout_sec = 120\n';
  assert.doesNotMatch(mergeHostToml(toml, '[features]\nhooks = true\n', toml), /mcp_servers/);
  assert.match(mergeHostToml(toml.replace('"codegraph"', '"user-wrapper"'), '[features]\nhooks = true\n', toml), /user-wrapper/);
});

test("J10: protected host-work bridge accepts only intake and binds results to exact session and arguments", async t => {
  const { parseHostWorkCommand, saveHostWorkResult, readHostWorkResult } = await import("../src/host-work-bridge.mjs");
  const root = fixture(t), other = fixture(t);
  const argv = parseHostWorkCommand('node .ai/scripts/kit.mjs work --id TASK --goal "Fix app.mjs"');
  assert.ok(parseHostWorkCommand('node .ai/scripts/kit.mjs work --id TASK --goal "Fix foo() and A&B"'));
  assert.deepEqual(argv, ["work", "--id", "TASK", "--goal", "Fix app.mjs"]);
  for (const command of [
    'node .ai/scripts/kit.mjs work --id TASK --run',
    'node .ai/scripts/kit.mjs runtime policy install --id TASK',
    'node .ai/scripts/kit.mjs work --id TASK --target /another/repo',
    'node .ai/scripts/kit.mjs work --id TASK --goal "$(touch bad)"',
    'node .ai/scripts/kit.mjs work --id TASK; touch bad',
    'node .ai/scripts/kit.mjs work --id TASK\nnode bad.js'
  ]) assert.equal(parseHostWorkCommand(command), null, command);
  saveHostWorkResult(root, "session-1", argv, { code: 0, lines: ["TASK: READY"] });
  assert.equal(readHostWorkResult(root, "session-1", argv).code, 0);
  assert.equal(readHostWorkResult(root, "session-2", argv), null);
  assert.equal(readHostWorkResult(other, "session-1", argv), null);
  assert.equal(readHostWorkResult(root, "session-1", [...argv.slice(0, -1), "Different request"]), null);
  assert.equal(readHostWorkResult(root, "session-1", argv, Date.now() + 31000), null);
  const directory = path.join(root, ".git/ai-agent-kit/chat-work");
  const file = path.join(directory, fs.readdirSync(directory)[0]);
  fs.unlinkSync(file); fs.symlinkSync(path.join(root, "package.json"), file);
  assert.throws(() => readHostWorkResult(root, "session-1", argv));
});
