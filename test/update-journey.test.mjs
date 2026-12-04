import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { applyUpdate, mergeThreeWay, planUpdate } from "../src/update.mjs";
import { updateLatest } from "../src/update-latest.mjs";
import { bootstrap } from "../src/bootstrap.mjs";
import { managedSection } from "../src/templates.mjs";
import { main } from "../src/cli.mjs";
import { createTransaction, writeConfigFile } from "../src/file-ops.mjs";
import { mergeHostToml } from "../src/config-merge.mjs";

test("Windows TOML line endings preserve table ownership and repeated setup", () => {
  const incoming = 'approval_policy = "on-request"\r\n\r\n[features]\r\nhooks = true\r\n\r\n[agents]\r\nmax_threads = 5\r\n';
  assert.equal(mergeHostToml(incoming, incoming), incoming);
  const local = incoming.replace('"on-request"', '"never"');
  const merged = mergeHostToml(local, incoming.replace('max_threads = 5', 'max_threads = 5\r\nmax_depth = 1'));
  assert.equal(merged.split('[features]')[0], local.split('[features]')[0]);
  assert.match(merged, /\[agents\]\r\nmax_depth = 1\r\nmax_threads = 5/);
  assert.equal(mergeHostToml(merged, incoming), merged);
});

test("three-way merge preserves CRLF bytes despite Git autocrlf settings", t => {
  const keys = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => { for (const key of keys) if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key]; });
  Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'true' });
  const base = 'alpha\r\nbeta\r\ngamma\r\nomega\r\n';
  const result = mergeThreeWay(base, base.replace('alpha', 'user alpha'), base.replace('omega', 'kit omega'));
  assert.equal(result.content, 'user alpha\r\nbeta\r\ngamma\r\nkit omega\r\n');
  assert.ok(mergeThreeWay(base, base.replace('alpha', 'user alpha'), base.replace('alpha', 'kit alpha')).conflict);
});

const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const runner = { run(command, args, options) {
  if (command !== "git") return { code: 127, stdout: "", stderr: "optional tool unavailable" };
  const result = spawnSync(command, args, { cwd: options.cwd, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
} };
function fixture(t, files = { ".ai/core/mission.md": "alpha\nbeta\ngamma\nomega\n" }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-upgrade-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  put(root, "app.mjs", "user application\n");
  const managedFiles = Object.entries(files).map(([file, content]) => {
    put(root, file, content);
    const baseSnapshot = `.ai-agent-kit/baselines/1.0.0/${file}`;
    put(root, baseSnapshot, content);
    return { path: file, baseKind: "upstream", mode: file === "AGENTS.md" ? "managed-section" : "generated-file", installedSha256: hash(content), baseSha256: hash(content), baseSnapshot };
  });
  put(root, ".ai-agent-kit/installation.json", JSON.stringify({ version: "1.0.0", adapters: { codex: true, claude: true }, managedFiles }));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const deps = (files, version = "2.0.0") => ({ runner, scaffoldFiles: new Map(Object.entries(files)), packageVersion: version });

test("U01: line insertions, deletions, adjacent edits and final newlines merge without positional conflicts", () => {
  const base = "alpha\nbeta\ngamma\nomega\n";
  assert.deepEqual(mergeThreeWay(base, "local\n" + base, base.replace("gamma", "GAMMA")).content, "local\nalpha\nbeta\nGAMMA\nomega\n");
  assert.equal(mergeThreeWay(base, base.replace("beta\n", ""), base.replace("gamma", "GAMMA")).content, "alpha\nGAMMA\nomega\n");
  assert.equal(mergeThreeWay(base, base.replace("alpha", "ALPHA"), base.replace("beta", "BETA")).content, "ALPHA\nBETA\ngamma\nomega\n");
  assert.equal(mergeThreeWay("a\nb", "A\nb", "a\nB").content, "A\nB");
  assert.equal(mergeThreeWay(base, "left\n" + base, "right\n" + base).conflict, true);
  assert.equal(mergeThreeWay(base, base.replace("beta", "left"), base.replace("beta", "right")).conflict, true);
});

test("U02: consecutive upgrades retain customization once and store incoming baselines", t => {
  const root = fixture(t), rel = ".ai/core/mission.md", base = read(root, rel);
  put(root, rel, "Local rule.\n" + base);
  const v2 = base.replace("beta", "BETA"), v3 = v2.replace("gamma", "GAMMA");
  assert.equal(applyUpdate({ target: root }, deps({ [rel]: v2 })).status, "APPLIED");
  assert.equal(read(root, rel), "Local rule.\n" + v2);
  assert.equal(read(root, `.ai-agent-kit/baselines/2.0.0/${rel}`), v2);
  assert.equal(applyUpdate({ target: root }, deps({ [rel]: v3 }, "3.0.0")).status, "APPLIED");
  assert.equal(read(root, rel), "Local rule.\n" + v3);
  assert.equal(applyUpdate({ target: root }, deps({ [rel]: v3 }, "3.0.0")).status, "APPLIED");
  assert.equal(read(root, rel), "Local rule.\n" + v3);
  assert.equal(read(root, "app.mjs"), "user application\n");
});

test("U03: a true conflict changes no installed file or version; reviewed exact-input resolution resumes", t => {
  const root = fixture(t), rel = ".ai/core/mission.md", base = read(root, rel);
  const local = base.replace("beta", "local"), incoming = base.replace("beta", "upstream");
  put(root, rel, local);
  const metadata = read(root, ".ai-agent-kit/installation.json");
  const source = deps({ [rel]: incoming, ".ai/core/new.md": "new file" });
  const report = applyUpdate({ target: root }, source);
  assert.equal(report.status, "NEEDS_REVIEW");
  assert.equal(read(root, ".ai-agent-kit/installation.json"), metadata);
  assert.equal(read(root, rel), local);
  assert.equal(fs.existsSync(path.join(root, ".ai/core/new.md")), false);
  const resolutions = JSON.parse(read(root, report.resolutionFile));
  resolutions[0].content = base.replace("beta", "reviewed combination");
  put(root, report.resolutionFile, JSON.stringify(resolutions));
  put(root, rel, local + "changed after review\n");
  assert.throws(() => applyUpdate({ target: root, resolutions: report.resolutionFile }, source), /Stale update resolution/);
  put(root, rel, local);
  assert.equal(applyUpdate({ target: root, resolutions: report.resolutionFile }, source).status, "APPLIED");
  assert.equal(read(root, rel), resolutions[0].content);
  assert.equal(read(root, `.ai-agent-kit/baselines/2.0.0/${rel}`), incoming);
});

test("U04: missing owned files repair automatically and dangling symlinks are never followed", t => {
  const root = fixture(t), rel = ".ai/core/mission.md";
  fs.unlinkSync(path.join(root, rel));
  assert.equal(applyUpdate({ target: root }, deps({ [rel]: "repaired\n" })).status, "APPLIED");
  assert.equal(read(root, rel), "repaired\n");
  if (process.platform !== "win32") {
    const outside = path.join(os.tmpdir(), `never-write-${crypto.randomUUID()}`);
    fs.unlinkSync(path.join(root, rel)); fs.symlinkSync(outside, path.join(root, rel));
    assert.throws(() => planUpdate({ target: root }, deps({ [rel]: "bad" })), /Unsafe managed update path/);
    assert.equal(fs.existsSync(outside), false);
  }
});

test("U05: structured host settings and custom root instructions survive upgrade", t => {
  const base = managedSection("kit old\n").trimEnd();
  const root = fixture(t, { "AGENTS.md": base, ".claude/settings.json": '{"permissions":{"deny":["Bash(git push*)"]},"disableAllHooks":true}\n' });
  put(root, "AGENTS.md", "User introduction\n\n" + base + "\n\nUser conclusion\n");
  const source = deps({ "AGENTS.md": "kit new\n", ".claude/settings.json": '{"permissions":{"allow":["Read"]}}\n' });
  assert.equal(applyUpdate({ target: root }, source).status, "APPLIED");
  assert.match(read(root, "AGENTS.md"), /^User introduction/); assert.match(read(root, "AGENTS.md"), /kit new/); assert.match(read(root, "AGENTS.md"), /User conclusion/);
  const settings = JSON.parse(read(root, ".claude/settings.json"));
  assert.equal(settings.disableAllHooks, true); assert.deepEqual(settings.permissions.deny, ["Bash(git push*)"]);
  assert.deepEqual(settings.permissions.allow, ["Read"]);
});

test("U06: latest acquisition pins registry version and preserves npm dependency kind and host selection", t => {
  for (const field of [null, "devDependencies", "dependencies", "optionalDependencies"]) {
    const root = fixture(t);
    if (field) put(root, "package.json", JSON.stringify({ [field]: { "@hunpeolabs/ai-agent-kit": "1.0.0" } }));
    const calls = [], logs = [];
    const result = updateLatest({ target: root, apply: true }, { runner, io: { log: message => logs.push(message) }, execute(args) {
      calls.push(args);
      if (args[0] === "view") return { code: 0, stdout: '"2.0.0"', stderr: "" };
      const metadata = JSON.parse(read(root, ".ai-agent-kit/installation.json")); metadata.version = "2.0.0";
      put(root, ".ai-agent-kit/installation.json", JSON.stringify(metadata));
      if (field) put(root, "node_modules/@hunpeolabs/ai-agent-kit/package.json", JSON.stringify({ version: "2.0.0" }));
      return { code: 0, stdout: "installation complete", stderr: "" };
    } });
    assert.equal(result.status, "UPDATED");
    assert.ok(calls[1].includes("@hunpeolabs/ai-agent-kit@2.0.0"));
    if (field) assert.ok(calls[1].includes({ devDependencies: "--save-dev", dependencies: "--save-prod", optionalDependencies: "--save-optional" }[field]));
    else {
      assert.ok(calls[1].includes("codex,claude"));
      const targetIndex = calls[1].indexOf("--target");
      assert.ok(targetIndex >= 0);
      // Windows Git may return different drive casing or an expanded short path.
      const target = calls[1][targetIndex + 1];
      assert.equal(path.relative(fs.realpathSync.native(root), fs.realpathSync.native(target)), "", JSON.stringify({ root, target }));
    }
    for (const step of ["[1/3]", "[2/3]", "[3/3]", "DONE"]) assert.ok(logs.some(line => line.includes(step)));
  }
});

test("U07: registry outage, malformed versions and package failures never claim a completed upgrade", t => {
  for (const result of [{ code: 1, stdout: "", stderr: "offline" }, { code: 0, stdout: '"2.0.0; rm"', stderr: "" }, { code: 0, stdout: "invalid", stderr: "" }]) {
    const root = fixture(t), before = read(root, ".ai-agent-kit/installation.json"); let calls = 0;
    assert.throws(() => updateLatest({ target: root, apply: true }, { runner, io: { log() {} }, execute() { calls++; return result; } }));
    assert.equal(calls, 1); assert.equal(read(root, ".ai-agent-kit/installation.json"), before);
  }
  const root = fixture(t), logs = [];
  assert.throws(() => updateLatest({ target: root, apply: true }, { runner, io: { log: x => logs.push(x) }, execute: args => args[0] === "view" ? { code: 0, stdout: '"2.0.0"' } : { code: 1, stdout: "", stderr: "network failure" } }), /did not complete/);
  assert.ok(!logs.some(line => line.startsWith("DONE")));
});

test("U08: npm with scripts disabled automatically activates the downloaded package offline", t => {
  const root = fixture(t); put(root, "package.json", JSON.stringify({ devDependencies: { "@hunpeolabs/ai-agent-kit": "1.0.0" } }));
  const calls = [];
  const result = updateLatest({ target: root, apply: true }, { runner, io: { log() {} }, execute(args) {
    calls.push(args);
    if (args[0] === "view") return { code: 0, stdout: '"2.0.0"' };
    if (args[0] === "install") put(root, "node_modules/@hunpeolabs/ai-agent-kit/package.json", JSON.stringify({ version: "2.0.0" }));
    if (args[0] === "exec") { const meta = JSON.parse(read(root, ".ai-agent-kit/installation.json")); meta.version = "2.0.0"; put(root, ".ai-agent-kit/installation.json", JSON.stringify(meta)); }
    return { code: 0, stdout: "", stderr: "" };
  } });
  assert.equal(result.status, "UPDATED"); assert.equal(calls.length, 3); assert.ok(calls[2].includes("--offline"));
});

test("U09: latest preview, equal version and older registry tag perform no package mutation", t => {
  for (const latest of ["0.9.0", "1.0.0", "2.0.0"]) {
    const root = fixture(t); let calls = 0;
    const result = updateLatest({ target: root, dryRun: true }, { runner, io: { log() {} }, execute: () => { calls++; return { code: 0, stdout: JSON.stringify(latest) }; } });
    assert.equal(result.status, latest === "2.0.0" ? "AVAILABLE" : "ALREADY_CURRENT"); assert.equal(calls, 1);
  }
});

test("U10: bootstrap upgrades preserve managed-section edits, adapters and package baselines across reruns", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-bootstrap-upgrade-")); t.after(() => fs.rmSync(root, { recursive: true, force: true })); execFileSync("git", ["init", "-q"], { cwd: root });
  const install = (options = {}) => bootstrap({ target: root, ...options }, { runner, io: { log() {} } });
  await install({ agents: "codex" });
  const entry = read(root, "AGENTS.md");
  put(root, "AGENTS.md", entry.replace("<!-- END @hunpeolabs/ai-agent-kit managed -->", "Local user convention.\n<!-- END @hunpeolabs/ai-agent-kit managed -->"));
  await install(); await install();
  assert.equal(read(root, "AGENTS.md").split("Local user convention.").length - 1, 1);
  const metadata = JSON.parse(read(root, ".ai-agent-kit/installation.json"));
  assert.equal(metadata.adapters.codex, true); assert.equal(metadata.adapters.claude, false);
  const baseline = metadata.managedFiles.find(item => item.path === "AGENTS.md").baseSnapshot;
  assert.doesNotMatch(read(root, baseline), /Local user convention/);
});

test("U11: CLI returns failure when an update needs review", async t => {
  const root = fixture(t), rel = ".ai/core/mission.md", base = read(root, rel);
  put(root, rel, base.replace("beta", "local"));
  assert.equal(await main(["update", "--apply", "--target", root], { log() {} }, deps({ [rel]: base.replace("beta", "incoming") })), 1);
});


test("U12: legacy merged baselines recover upstream text from matching transaction evidence", t => {
  const rel = ".ai/core/mission.md", original = "alpha\nbeta\nomega\n", local = "custom\n" + original;
  const root = fixture(t, { [rel]: local });
  const installation = JSON.parse(read(root, ".ai-agent-kit/installation.json")); delete installation.managedFiles[0].baseKind;
  put(root, ".ai-agent-kit/installation.json", JSON.stringify(installation));
  put(root, ".ai-agent-kit/transactions/legacy/report.json", JSON.stringify({ status: "APPLIED", decisions: [{ path: rel, action: "MERGE", incoming: original, next: local, evidence: { incomingSha256: hash(original) } }] }));
  const result = applyUpdate({ target: root }, deps({ [rel]: original.replace("omega", "new omega") }));
  assert.equal(result.status, "APPLIED"); assert.equal(read(root, rel), "custom\nalpha\nbeta\nnew omega\n");
  assert.equal(result.decisions.find(item => item.path === rel).evidence.baseSource, "recovered-upstream-transaction");
});

test("U13: canonical skill customization survives generated mirrors and later upgrades", async t => {
  const root = fixture(t); fs.rmSync(path.join(root, ".ai-agent-kit"), { recursive: true }); fs.rmSync(path.join(root, ".ai"), { recursive: true });
  const install = () => bootstrap({ target: root, agents: "codex", nonInteractive: true, yes: true }, { runner, io: { log() {} } });
  await install();
  const canonical = ".ai/skills-src/fix-bug/SKILL.md", mirror = ".agents/skills/fix-bug/SKILL.md";
  put(root, canonical, read(root, canonical) + "\nLocal regression convention.\n");
  await install(); await install();
  for (const rel of [canonical, mirror]) {
    assert.equal(read(root, rel).split("Local regression convention.").length - 1, 1);
    const entry = JSON.parse(read(root, ".ai-agent-kit/installation.json")).managedFiles.find(item => item.path === rel);
    assert.doesNotMatch(read(root, entry.baseSnapshot), /Local regression convention/);
  }
});

test("U14: bootstrap conflict saves review inputs and rolls back installation files", async t => {
  const root = fixture(t); fs.rmSync(path.join(root, ".ai-agent-kit"), { recursive: true });
  const rel = ".ai/core/mission.md", local = "Unowned custom instructions\n"; put(root, rel, local);
  await assert.rejects(() => bootstrap({ target: root, agents: "codex", nonInteractive: true, yes: true }, { runner, io: { log() {} } }), /conflict|overlapping|validation/i);
  assert.equal(read(root, rel), local); assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/installation.json")), false);
  const dirs = fs.readdirSync(path.join(root, ".ai-agent-kit/conflicts"));
  const resolutions = JSON.parse(read(root, `.ai-agent-kit/conflicts/${dirs[0]}/resolutions.json`));
  assert.equal(resolutions.find(item => item.path === rel).localSha256, hash(local));
});

test("U15: uninstall rejects update acquisition and resolution flags", async t => {
  const root = fixture(t);
  await assert.rejects(() => main(["uninstall", "--apply", "--latest", "--target", root], { log() {} }), /update options/);
});

test("U16: an existing managed section without a trustworthy baseline is preserved for review", async t => {
  const root = fixture(t); fs.rmSync(path.join(root, ".ai-agent-kit"), { recursive: true }); fs.rmSync(path.join(root, ".ai"), { recursive: true });
  const local = "Human preface\n" + managedSection("Custom team instructions\n") + "\nHuman afterword\n";
  put(root, "AGENTS.md", local);
  await assert.rejects(() => bootstrap({ target: root, agents: "codex", nonInteractive: true, yes: true }, { runner, io: { log() {} } }), /conflict|overlapping|validation/i);
  assert.equal(read(root, "AGENTS.md"), local);
});


test("U17: missing legacy provenance never turns a customized baseline into permission to overwrite", t => {
  const rel = ".ai/core/mission.md", local = "Custom team rule\nOld kit rule\n";
  const root = fixture(t, { [rel]: local });
  const metadata = JSON.parse(read(root, ".ai-agent-kit/installation.json")); delete metadata.managedFiles[0].baseKind;
  put(root, ".ai-agent-kit/installation.json", JSON.stringify(metadata));
  const result = applyUpdate({ target: root }, deps({ [rel]: "New kit rule\n" }));
  assert.equal(result.status, "NEEDS_REVIEW"); assert.equal(read(root, rel), local);
  assert.equal(JSON.parse(read(root, ".ai-agent-kit/installation.json")).version, "1.0.0");
  assert.ok(result.resolutionFile);
});


test("U18: bootstrap never reads a baseline path that escapes its baseline directory", t => {
  const root = fixture(t), rel = ".ai/core/mission.md", local = read(root, rel);
  put(root, "private.txt", "Private project data\n");
  const tx = createTransaction(root, "baseline-path", "2.0.0", [], {}, {});
  tx.priorManaged = new Map([[rel, { baseKind: "upstream", baseSnapshot: ".ai-agent-kit/baselines/../../private.txt", installedSha256: "unknown" }]]);
  assert.equal(writeConfigFile(root, tx, rel, "Incoming text\n", { generatedOnly: true }).action, "conflict");
  assert.equal(tx.mergeConflicts[0].base, null); assert.equal(read(root, rel), local);
});
