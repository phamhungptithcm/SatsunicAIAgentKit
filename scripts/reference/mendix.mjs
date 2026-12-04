// Real-model qualification. The caller supplies a complete, redistributable
// fixture and a tool cache; this script never edits the supplied fixture.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { bootstrap } from "../../src/bootstrap.mjs";
import { createBridge } from "../../src/mendix/bridge.mjs";
import { discoverProject, projectFiles, revision, readState } from "../../src/mendix/project.mjs";
const args = process.argv.slice(2), option = name => args[args.indexOf(name) + 1];
if (!args.includes("--fixture") || !args.includes("--cache")) throw new Error("Supply --fixture <complete-model-directory> --cache <verified-tool-cache>.");
const fixture = fs.realpathSync(option("--fixture")), root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-mendix-live-"));
const started = Date.now();
const selected = discoverProject(fixture), original = revision(projectFiles(fixture, selected));
fs.cpSync(fixture, root, { recursive: true });
execFileSync("git", ["init", "-q"], { cwd: root });
const steps = [], report = { status: "FAILED", scope: "REAL_MODEL_READ_SETUP", root, fixture, project: selected, steps, writes: "NOT_QUALIFIED", behavior: "NOT_RUN" };
try {
  await bootstrap({ target: root, agents: "codex,claude", mendix: true }, { mendix: { cacheRoot: path.resolve(option("--cache")) }, io: { log() {} } });
  const call = createBridge(root), state = readState(root);
  const status = await call("mendix_status"); steps.push({ tool: "mendix_status", status: "PASSED", identity: status });
  const modules = await call("mendix_list", { type: "modules", limit: 1 }); assert.ok(modules.items.length);
  steps.push({ tool: "mendix_list", status: "PASSED" });
  const description = await call("mendix_describe", { type: "module", name: modules.items[0].Module }); assert.ok(description.mdl.trim());
  steps.push({ tool: "mendix_describe", status: "PASSED" });
  assert.equal(revision(projectFiles(root, selected)), original);
  assert.equal(revision(projectFiles(fixture, selected)), original);
  report.modelPreserved = true; report.validator = state.validator.status; report.status = "PASSED";
} catch (error) { report.error = error.message; process.exitCode = 1; }
report.elapsedMs = Date.now() - started;
console.log(JSON.stringify(report, null, 2));
