import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification, verificationDecision, verificationSelection, validateVerificationPolicy, assertVerifiedCompletion } from "../src/verification.mjs";
import { applyRecoveryAction } from "../src/recovery.mjs";
import { controlEvents } from "../src/managed-control.mjs";
import { analyzeArchitecturePulse } from "../src/pulse.mjs";
import { createPulseBaseline, verifyPulseBaseline } from "../src/pulse-baseline.mjs";
import { evaluatePulsePolicy } from "../src/pulse-policy.mjs";

function write(root, file, content) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), content); }
function git(root, ...args) { return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim(); }
const check = (id, tier, extra = {}) => ({ id, tier, command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", timeout_ms: 2000, tool_version: process.version, kind: "test", required: true, commit: tier === "fast", ...extra });
function fixture(checks) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-quality-"));
  git(root, "init", "-q"); git(root, "config", "user.name", "Quality fixture"); git(root, "config", "user.email", "quality@example.invalid");
  write(root, ".gitignore", ".ai-agent-kit/\n"); write(root, "src/entry.mjs", "export const amount = 1;\n");
  write(root, "docs/guide.md", "Original guide\n");
  write(root, ".ai/verification.json", JSON.stringify({ schema_version: 1, review_required: false, checks }));
  git(root, "add", "."); git(root, "commit", "-qm", "fixture baseline");
  createTask({ target: root, id: "QUALITY", goal: "Improve existing behavior", acceptanceCriteria: ["Required checks executed"], orchestrate: false });
  installVerificationPolicy({ target: root }); return root;
}

test("fast is partial; actual handoff execution is necessary and emits selected events", () => {
  const root = fixture([check("unit", "fast"), check("contract", "handoff"), check("soak", "release")]);
  write(root, "docs/guide.md", "A small documentation correction\n");
  assert.equal(runVerification({ target: root, id: "QUALITY", tier: "fast" }).status, "PARTIAL");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
  const handoff = runVerification({ target: root, id: "QUALITY" });
  assert.equal(handoff.status, "PASSED", JSON.stringify(handoff.blockers));
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "PASSED");
  assert.equal(handoff.checks.find(c => c.id === "soak").status, "DEFERRED");
  assert.equal(verificationDecision({ target: root, id: "QUALITY", tier: "release" }).status, "BLOCKED");
  assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY", tier: "release" }), /Completion blocked/);
  assert.equal(runVerification({ target: root, id: "QUALITY", tier: "release" }).status, "PASSED");
  assert.equal(verificationDecision({ target: root, id: "QUALITY", tier: "release" }).status, "PASSED");
  const starts = controlEvents(root, "verification.started"); assert.deepEqual(starts[0].selected_checks, ["unit"]);
  assert.equal(controlEvents(root, "verification.check").filter(e => e.status === "RUNNING").length, 6);
  assert.equal(controlEvents(root, "verification.finished").length, 3);
  assert.equal(runVerification({ target: root, id: "QUALITY", tier: "fast" }).status, "PARTIAL");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED", "A later partial run cannot inherit final readiness from an older handoff run");
  assert.equal(runVerification({ target: root, id: "QUALITY", deadline: Date.now() - 1 }).status, "BLOCKED");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED", "Expired empty execution cannot inherit old green receipts");
});
test("irrelevant heavy risk is excluded with evidence; applicable missing tool remains blocking", () => {
  const root = fixture([check("unit", "fast"), check("postgres", "runtime", { command: "missing-reference-postgres-unique", args: [], triggers: { paths: ["db/**"], risks: ["sql"] } })]);
  write(root, "docs/guide.md", "Corrected wording\n");
  const selected = verificationSelection({ target: root });
  assert.equal(selected.excluded.find(c => c.id === "postgres").status, "NOT_APPLICABLE");
  assert.match(selected.excluded[0].reason, /No configured/);
  assert.equal(runVerification({ target: root, id: "QUALITY" }).status, "PASSED");
  write(root, "db/new.sql", "select count(*) from orders;\n");
  const result = runVerification({ target: root, id: "QUALITY" });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.checks.find(c => c.id === "postgres").status, "UNAVAILABLE");
});
test("unknown impact widens and dependency callers trigger runtime checks", () => {
  const root = fixture([check("unit", "fast"), check("sql", "runtime", { triggers: { paths: ["src/caller.mjs"] } })]);
  assert.ok(verificationSelection({ target: root }).selected.some(c => c.id === "sql"));
  write(root, "src/caller.mjs", "import { amount } from './entry.mjs'; export const read = () => amount;\n");
  git(root, "add", "src/caller.mjs"); git(root, "commit", "-qm", "caller fixture");
  write(root, "src/entry.mjs", "export const amount = 2;\n");
  const selection = verificationSelection({ target: root });
  assert.ok(selection.impact.affected_paths.includes("src/caller.mjs"));
  assert.ok(selection.selected.some(c => c.id === "sql"));
});
test("freshness is enforced and long jobs require a pinned release tier", async () => {
  const root = fixture([check("unit", "fast", { max_age_ms: 50 }), check("contract", "handoff")]);
  runVerification({ target: root, id: "QUALITY" });
  await new Promise(resolve => setTimeout(resolve, 65));
  const result = verificationDecision({ target: root, id: "QUALITY" });
  assert.equal(result.checks.find(c => c.id === "unit").status, "STALE");
  const policy = JSON.parse(fs.readFileSync(path.join(root, ".ai/verification.json")));
  policy.checks[1].timeout_ms = 1800000;
  assert.throws(() => validateVerificationPolicy(policy), /timeout/);
  policy.checks[1].tier = "release"; assert.equal(validateVerificationPolicy(policy), policy);
});
test("Pulse ratchets new clones and architecture boundaries while preserving reviewed debt", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-ratchet-")); git(root, "init", "-q"); git(root, "config", "user.name", "Quality"); git(root, "config", "user.email", "quality@example.invalid");
  const original = Array.from({ length: 14 }, (_, n) => `export function operation${n}(value) { return value * ${n + 1} + ${n}; }`).join("\n");
  write(root, "src/a.mjs", original); write(root, "src/debt.mjs", original); write(root, "data/db.mjs", "export const db = true;\n");
  git(root, "add", "."); git(root, "commit", "-qm", "reviewed fixture debt");
  const configObject = { duplication: { min_lines: 10 }, boundaries: [{ name: "domain-boundary", from: "src", deny: ["data"] }], rules: [{ id: "clone-ratchet", type: "new-duplication", threshold: 0, severity: "block" }, { id: "boundaries", type: "boundary-violations", threshold: 0, severity: "block" }] };
  const first = analyzeArchitecturePulse({ target: root, configObject }); const baseline = createPulseBaseline(first);
  const compare = () => { const current = analyzeArchitecturePulse({ target: root, configObject }); return evaluatePulsePolicy({ baseline, current, verification: verifyPulseBaseline(baseline, current), rules: configObject.rules }); };
  assert.equal(compare().status, "STABLE");
  write(root, "src/copied.mjs", original); write(root, "migrations/old.mjs", original);
  assert.equal(compare().status, "REGRESSED");
  fs.rmSync(path.join(root, "src/copied.mjs")); assert.equal(compare().status, "STABLE");
  write(root, "src/illegal.mjs", "import { db } from '../data/db.mjs'; export const read = () => db;\n");
  assert.equal(compare().status, "REGRESSED");
});
test("shared final gate cannot certify unresolved or foreign task routing", () => {
  const root = fixture([check("unit", "fast"), check("contract", "handoff")]);
  const taskFile = path.join(root, ".ai-agent-kit/runtime/tasks/QUALITY.json");
  const task = JSON.parse(fs.readFileSync(taskFile));
  task.workflow_routing = { status: "BLOCKED", workflow: "clarify", target: root };
  fs.writeFileSync(taskFile, JSON.stringify(task));
  const ambiguous = runVerification({ target: root, id: "QUALITY" });
  assert.equal(ambiguous.status, "BLOCKED"); assert.match(ambiguous.blockers.join(), /routing is unresolved/);
  task.workflow_routing = { status: "READY", workflow: "developer", target: path.dirname(root) };
  fs.writeFileSync(taskFile, JSON.stringify(task));
  const foreign = runVerification({ target: root, id: "QUALITY" });
  assert.equal(foreign.status, "BLOCKED"); assert.match(foreign.blockers.join(), /differs from/);
});
test("Maven detection requires real tests and NPM detection distinguishes semantic types", async () => {
  const { detectProjectPipeline, detectNpmPipeline } = await import("../src/pipeline-policy.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-native-policy-"));
  write(root, "pom.xml", "<project><modelVersion>4.0.0</modelVersion></project>");
  assert.throws(() => detectProjectPipeline(root), /no readable src\/test/);
  write(root, "src/test/java/BehaviorTest.java", "class BehaviorTest { @Test void behavior() {} }\n");
  const maven = detectProjectPipeline(root); assert.equal(maven.checks[0].command, "mvn"); assert.deepEqual(maven.checks[0].args, ["-B", "-ntp", "test"]);
  assert.equal(maven.review_required, true); assert.equal(maven.checks[1].tier, "handoff");
  write(root, "package.json", JSON.stringify({ scripts: { test: "node --test", typecheck: "tsc --noEmit" } })); write(root, "package-lock.json", "{}");
  assert.equal(detectNpmPipeline(root).checks.find(c => c.id === "typecheck").kind, "typecheck");
  write(root, "package.json", JSON.stringify({ scripts: { test: "node --test", typecheck: "node scripts/typecheck.mjs", "check:release": "npm run soak" } }));
  const npm = detectNpmPipeline(root); assert.equal(npm.checks.find(c => c.id === "typecheck").kind, "static");
  assert.equal(npm.checks.find(c => c.id === "check-release").tier, "release");
});
test("nested adapter unavailability remains UNAVAILABLE, never a pass or not-applicable", async () => {
  const { parseVerificationResult } = await import("../src/verification.mjs");
  const parsed = parseVerificationResult("/tmp", { parser: "json", kind: "test" }, { status: 1, stdout: JSON.stringify({ schema_version: 1, status: "UNAVAILABLE", reason: "Browser is missing" }) }, "candidate");
  assert.equal(parsed.status, "UNAVAILABLE"); assert.match(parsed.reason, /Browser/);
});

test("public check CLI exposes fast partial evidence and final CLI remains blocked", () => {
  const root = fixture([check("unit", "fast"), check("contract", "handoff")]);
  const cli = path.resolve("bin/ai-agent-kit.mjs");
  const fast = spawnSync(process.execPath, [cli, "runtime", "check", "run", "--id", "QUALITY", "--target", root, "--tier", "fast"], { encoding: "utf8", timeout: 30000 });
  const fastReport = JSON.parse(fast.stdout); assert.equal(fastReport.status, "PARTIAL"); assert.equal(fastReport.selection.selected.length, 1);
  const final = spawnSync(process.execPath, [cli, "runtime", "task", "verify", "--id", "QUALITY", "--target", root], { encoding: "utf8", timeout: 30000 });
  assert.equal(final.status, 1); assert.equal(JSON.parse(final.stdout).status, "BLOCKED");
});

test("legacy untagged policy cannot use a fast run to inherit earlier handoff readiness", () => {
  const fast = check("unit", "fast"); const contract = check("contract", "handoff"); delete fast.tier; delete contract.tier;
  const root = fixture([fast, contract]);
  assert.equal(runVerification({ target: root, id: "QUALITY" }).status, "PASSED");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "PASSED");
  assert.equal(runVerification({ target: root, id: "QUALITY", tier: "fast" }).status, "PARTIAL");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});

test("pending risk attempts widen execution and reconcile using actual receipts", () => {
  const sql = check("sql", "runtime", { args: ["-e", "process.stdout.write('query checked')"], triggers: { paths: ["db/**"] } });
  const root = fixture([check("unit", "fast"), sql]);
  write(root, "db/new.sql", "select 1;\n");
  applyRecoveryAction({ target: root, id: "QUALITY", action: "open" }, { issue_id: "sql-recovery", expected: "SQL contract remains valid", reproduction: JSON.stringify({ command: sql.command, args: sql.args }) });
  applyRecoveryAction({ target: root, id: "QUALITY", action: "begin" }, { issue_id: "sql-recovery", attempt_id: "patch-one", hypothesis: "Apply bounded data change", approach: "Run selected SQL command" });
  fs.rmSync(path.join(root, "db/new.sql")); write(root, "docs/guide.md", "Only documentation remains.\n");
  assert.ok(verificationSelection({ target: root }).excluded.some(c => c.id === "sql"));
  const run = runVerification({ target: root, id: "QUALITY" });
  assert.equal(run.status, "BLOCKED", "Pending attempt is not auto-approved"); assert.equal(run.execution_status, "PASSED");
  assert.match(run.selection.selected.find(c => c.id === "sql").reason, /pending recovery/);
  const receipt = run.checks.find(c => c.id === "sql"); assert.equal(receipt.status, "PASSED");
  applyRecoveryAction({ target: root, id: "QUALITY", action: "finish" }, { issue_id: "sql-recovery", attempt_id: "patch-one", receipt_hash: receipt.receipt_hash, observation: "Pinned SQL check executed and passed" });
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "PASSED");
});
