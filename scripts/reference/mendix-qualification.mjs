// A self-contained, disposable Linux qualification journey. No user app is needed.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { provisionMxcli, runTool, requireSuccess } from "../../src/mendix/tools.mjs";
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2), get = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const output = path.resolve(get("--output", path.join(os.tmpdir(), "mendix-qualification-results")));
fs.mkdirSync(output, { recursive: true });
const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-mendix-qualification-"));
const report = { schema: 1, status: "FAILED", platform: process.platform, arch: process.arch, node: process.version, version: "11.13.0", steps: [], nativeStudioPro: "NOT_RUN", windows: "NOT_RUN", productionWritesEnabled: false };
async function step(name, command, values, timeout = 300000) {
  console.error(`[Mendix qualification] ${name}`);
  const result = await runTool(command, values, { cwd: work, timeout, maxBytes: 8 * 1024 * 1024 });
  fs.writeFileSync(path.join(output, `${name}.log`), result.stdout + result.stderr);
  return result;
}
function junit(file, failures) {
  const text = fs.readFileSync(file, "utf8");
  assert.equal((text.match(/<testcase\b/g) ?? []).length, 2, "The regression must execute exactly two tests.");
  assert.equal((text.match(/<failure\b/g) ?? []).length, failures);
  assert.equal((text.match(/<error\b/g) ?? []).length, 0, "Infrastructure errors are not a reproduced bug.");
  assert.equal((text.match(/<skipped\b/g) ?? []).length, 0);
}
try {
  assert.equal(process.platform, "linux", "This harness qualifies Linux only; it cannot certify native Studio Pro.");
  const cacheRoot = path.resolve(get("--cache", path.join(work, "tool-cache")));
  const mxcli = await provisionMxcli({ cacheRoot }); report.mxcli = mxcli;
  const fixture = path.join(work, "app"), project = path.join(fixture, "KitQualification.mpr");
  requireSuccess(await step("create-clean-app", mxcli.path, ["new", "KitQualification", "--version", report.version, "--output-dir", fixture, "--theme", "none", "--layout", "none", "--skip-init", "--skip-build"], 600000), "Clean app creation failed");
  requireSuccess(await step("clean-baseline", mxcli.path, ["docker", "check", "-p", project]), "Clean baseline failed");
  report.steps.push("official blank app passes baseline validation");
  requireSuccess(await step("seed-bug", mxcli.path, ["exec", path.join(base, "test/fixtures/mendix/seed.mdl"), "-p", project]), "Bug setup failed");
  requireSuccess(await step("buggy-model-validation", mxcli.path, ["docker", "check", "-p", project]), "Buggy model is not a valid baseline");
  const regression = path.join(base, "test/fixtures/mendix/total.test.mdl");
  const testArgs = model => ["test", regression, "-p", model, "--local", "--db-type", "hsqldb", "--skip-app-startup", "--require-assertions"];
  const red = await step("red", mxcli.path, [...testArgs(project), "--junit", path.join(output, "red.xml")], 600000);
  assert.notEqual(red.code, 0); junit(path.join(output, "red.xml"), 2); report.steps.push("two behavior assertions reproduce the bug");
  const written = await step("guarded-write", process.execPath, [path.join(base, "scripts/reference/mendix-write.mjs"), "--fixture", fixture, "--cache", cacheRoot, "--change", path.join(base, "test/fixtures/mendix/fix.mdl")], 600000);
  const applied = JSON.parse(requireSuccess(written, "Guarded model change failed"));
  fs.writeFileSync(path.join(output, "guarded-write.json"), JSON.stringify(applied, null, 2));
  assert.equal(applied.status, "PASSED"); report.steps.push(...applied.steps); report.target = applied.target;
  const fixed = path.join(applied.root, applied.project);
  requireSuccess(await step("green", mxcli.path, [...testArgs(fixed), "--junit", path.join(output, "green.xml")], 600000), "Fixed behavior regression failed");
  junit(path.join(output, "green.xml"), 0); report.steps.push("same two behavior assertions pass after the guarded fix");
  requireSuccess(await step("reopen-with-official-validator", mxcli.path, ["docker", "check", "-p", fixed]), "Post-regression model validation failed");
  report.steps.push("official CLI reloads and validates the changed model; this is not Studio Pro GUI reopening");
  report.status = "PASSED";
} catch (error) { report.error = error.stack; process.exitCode = 1; }
fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
