import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification, completeVerifiedTask } from "../src/verification.mjs";
import { controlMutation, controlEvents } from "../src/managed-control.mjs";
import { buildTaskStatus, formatTaskStatus, watchTaskStatus } from "../src/operator-view.mjs";
import { summarizeRuntimeMetrics } from "../src/outcome-analytics.mjs";
import { planDeliveryUnits, provisionDeliveryUnit, authorizeDelivery, deliverUnit, inspectDeliveryUnits } from "../src/delivery-units.mjs";
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
function fixture({ review = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-v200-delivery-")); git(root, "init", "-q", "-b", "main"); git(root, "config", "user.email", "fixture@example.invalid"); git(root, "config", "user.name", "Fixture");
  fs.mkdirSync(path.join(root, ".ai")); fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n"); fs.writeFileSync(path.join(root, "app.txt"), "original");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs';process.exit(fs.readFileSync('app.txt','utf8').includes('broken')?1:0)");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: review, checks: [{ id: "test", command: process.execPath, args: ["check.mjs"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 5000, tool_version: process.version }] }));
  git(root, "add", "."); git(root, "commit", "-qm", "test: fixture");
  createTask({ target: root, id: "TASK", goal: "Implement outcome", acceptanceCriteria: ["Expected behavior preserved"], orchestrate: false }); installVerificationPolicy({ target: root }); return root;
}
const unit = (id, files = ["app.txt"], dependencies = []) => ({ id, purpose: `Outcome ${id}`, scope: "Scoped behavior", files, dependencies, acceptance: ["Outcome works"], verification: ["Pinned regression"], risk: "Local file change", recovery: "Revert the isolated unit" });
function prepared(root, id = "one") {
  planDeliveryUnits({ target: root, taskId: "TASK", units: [unit(id)] });
  const result = provisionDeliveryUnit({ target: root, taskId: "TASK", unitId: id });
  const directory = result.unit.worktree; fs.writeFileSync(path.join(directory, "app.txt"), "changed"); git(directory, "add", "app.txt"); git(directory, "commit", "-qm", "feat: outcome");
  runVerification({ target: directory, id: result.unit.verification_task_id }); return result.unit;
}
test("status derives exact selected counts, pending review, completion and candidate invalidation", async () => {
  const root = fixture({ review: true });
  let status = buildTaskStatus({ target: root, id: "TASK" }); assert.equal(status.status, "QUEUED"); assert.equal(status.counts.selected, 1);
  runVerification({ target: root, id: "TASK" }); status = buildTaskStatus({ target: root, id: "TASK" }); assert.equal(status.status, "WAITING"); assert.equal(status.pending_decision, "INDEPENDENT_REVIEW"); assert.equal(status.counts.completed, 1); assert.match(formatTaskStatus(status), /1\/1/); assert.ok(status.checks[0].evidence.includes("executions/TASK"));
  fs.writeFileSync(path.join(root, "app.txt"), "changed"); status = buildTaskStatus({ target: root, id: "TASK" }); assert.equal(status.status, "FAILED"); assert.notEqual(status.verification_status, "PASSED");
  const updates = []; const abort = new AbortController(); await watchTaskStatus({ target: root, id: "TASK", signal: abort.signal, onUpdate(value) { updates.push(value); abort.abort(); } }); assert.equal(updates.length, 1);
});
test("live status detects interrupted check, cancellation and RCA without inventing progress", () => {
  const root = fixture(); controlMutation(root, (_, append) => { append("verification.started", { task_id: "TASK", run_id: "RUN", selected_checks: ["test"], input_hash: "candidate", pid: 99999999 }); append("verification.check", { task_id: "TASK", run_id: "RUN", check_id: "test", status: "RUNNING" }); });
  const status = buildTaskStatus({ target: root, id: "TASK" }); assert.equal(status.status, "INTERRUPTED"); assert.equal(status.running_check, "test"); assert.equal(status.counts.completed, 0);
  controlMutation(root, (_, append) => { append("verification.finished", { task_id: "TASK", run_id: "RUN", status: "CANCELLED" }); append("runner.state", { task_id: "TASK", status: "BLOCKED", reason: "CANCELLED" }); });
  assert.equal(buildTaskStatus({ target: root, id: "TASK" }).status, "CANCELLED");
});
test("metrics retain failed/blocked/queued tasks and never convert absent usage into zero", () => {
  const root = fixture(); createTask({ target: root, id: "QUEUED", goal: "Waiting task", orchestrate: false }); createTask({ target: root, id: "BLOCKED", goal: "Blocked task", orchestrate: false });
  runVerification({ target: root, id: "TASK" }); completeVerifiedTask({ target: root, id: "TASK" });
  controlMutation(root, (_, append) => append("runner.state", { task_id: "BLOCKED", status: "BLOCKED", reason: "Tool unavailable" }));
  const result = summarizeRuntimeMetrics({ target: root }); assert.equal(result.sample_size, 3); assert.equal(result.metrics.verified_handoff_rate.denominator, 3); assert.equal(result.metrics.verified_handoff_rate.numerator, 1); assert.equal(result.metrics.cost_per_verified_unit_usd.value, null); assert.equal(result.tasks.find((row) => row.status === "COMPLETE").usage.tokens, null); assert.equal(result.metrics.blocked_rate.numerator, 1); assert.equal(result.experiment.claims_allowed, false); assert.equal(result.cohort.states.QUEUED, 1);
});
test("dependency plan rejects cycles and overlapping independent owners before mutations", () => {
  const root = fixture(); assert.throws(() => planDeliveryUnits({ target: root, taskId: "TASK", units: [unit("a"), unit("b")] }), /Overlapping/);
  assert.throws(() => planDeliveryUnits({ target: root, taskId: "TASK", units: [unit("a", ["a"], ["b"]), unit("b", ["b"], ["a"])] }), /cycle/);
  assert.equal(controlEvents(root, "delivery.unit").length, 0);
});
test("isolated worktree preserves unrelated staged, unstaged and untracked changes", () => {
  const root = fixture(); fs.writeFileSync(path.join(root, "app.txt"), "dirty"); fs.writeFileSync(path.join(root, "untracked.txt"), "preserve"); fs.writeFileSync(path.join(root, "staged.txt"), "staged"); git(root, "add", "staged.txt");
  const before = git(root, "status", "--porcelain"); const staged = git(root, "diff", "--cached");
  const preparedUnit = prepared(root); assert.equal(git(root, "status", "--porcelain"), before); assert.equal(git(root, "diff", "--cached"), staged); assert.equal(fs.readFileSync(path.join(root, "app.txt"), "utf8"), "dirty"); assert.equal(fs.readFileSync(path.join(preparedUnit.worktree, "app.txt"), "utf8"), "changed");
});
test("delivery without authority returns local metadata and never calls provider", async () => {
  const root = fixture(); prepared(root); let called = false;
  const result = await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider: { reconcile() { called = true; } } }); assert.equal(result.status, "LOCAL_READY"); assert.equal(called, false); assert.match(result.pr_body, /aak-unit:TASK\/one/); assert.equal(result.unit.pr, null);
});
test("timed-out draft creation reconciles stable identity and never creates a duplicate", async () => {
  const root = fixture(); prepared(root); authorizeDelivery({ target: root, taskId: "TASK", repository: "example/repo", confirm: true }); let remote = null; let pr = null; let creations = 0;
  const provider = { async reconcile() { return pr; }, async remoteHead() { return remote; }, async push(unitValue) { remote = unitValue.head_commit; }, async createDraft(unitValue, body) { creations++; pr = { number: 7, url: "https://github.com/example/repo/pull/7", state: "OPEN", isDraft: true, body, baseRefName: unitValue.base_ref, headRefOid: unitValue.head_commit }; throw new Error("timeout after provider accepted creation"); }, async ci(unitValue) { return { status: "PENDING", head_commit: unitValue.head_commit }; } };
  assert.equal((await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider })).status, "REMOTE_UNCERTAIN");
  let result = await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider }); assert.equal(result.status, "CI_PENDING"); assert.equal(result.unit.pr.number, 7); assert.equal(creations, 1); assert.equal(result.merge_authorized, false);
  pr.isDraft = false; provider.ci = async (unitValue) => ({ status: "PASSED", head_commit: unitValue.head_commit }); result = await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider }); assert.equal(result.status, "MERGE_READY"); assert.equal(creations, 1);
  assert.throws(() => authorizeDelivery({ target: root, taskId: "TASK", repository: "example/repo", confirm: true, operations: ["merge"] }), /only push/);
});
test("changed parent invalidates dependent evidence and base changes cannot be silently adopted", () => {
  const root = fixture(); planDeliveryUnits({ target: root, taskId: "TASK", units: [unit("parent"), unit("child", ["child.txt"], ["parent"])] });
  const parent = provisionDeliveryUnit({ target: root, taskId: "TASK", unitId: "parent" }).unit;
  fs.writeFileSync(path.join(parent.worktree, "app.txt"), "parent change"); git(parent.worktree, "add", "app.txt"); git(parent.worktree, "commit", "-qm", "feat: parent"); runVerification({ target: parent.worktree, id: parent.verification_task_id });
  const child = provisionDeliveryUnit({ target: root, taskId: "TASK", unitId: "child" }).unit; assert.equal(child.base_commit, git(parent.worktree, "rev-parse", "HEAD"));
  fs.writeFileSync(path.join(parent.worktree, "app.txt"), "parent changed again"); git(parent.worktree, "add", "app.txt"); git(parent.worktree, "commit", "-qm", "fix: parent"); runVerification({ target: parent.worktree, id: parent.verification_task_id });
  const status = inspectDeliveryUnits({ target: root, taskId: "TASK" }); assert.equal(status.units.find((entry) => entry.id === "child").status, "BLOCKED"); assert.match(status.units.find((entry) => entry.id === "child").blocker, /Dependency changed/);
});

test("unconfirmed remote creation remains an actionable blocker rather than duplicate create", async () => {
  const root = fixture(); prepared(root); authorizeDelivery({ target: root, taskId: "TASK", repository: "example/repo", confirm: true }); let creates = 0; let remote;
  const provider = { reconcile() { return null; }, remoteHead() { return remote; }, push(value) { remote = value.head_commit; }, createDraft() { creates++; throw new Error("provider timeout"); } };
  assert.equal((await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider })).status, "REMOTE_UNCERTAIN"); assert.equal((await deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider })).status, "REMOTE_UNCERTAIN"); assert.equal(creates, 1);
});
test("unit branch outside declared scope blocks before any remote provider call", async () => {
  const root = fixture(); const preparedUnit = prepared(root); fs.writeFileSync(path.join(preparedUnit.worktree, "unrelated.txt"), "not part of unit"); git(preparedUnit.worktree, "add", "unrelated.txt"); git(preparedUnit.worktree, "commit", "-qm", "test: unrelated");
  await assert.rejects(deliverUnit({ target: root, taskId: "TASK", unitId: "one", provider: { reconcile() { throw new Error("should not call"); } } }), /outside its declared/);
});
test("combined validation requires every unit head and current integrated verification", async () => {
  const { verifyDeliveryIntegration } = await import("../src/delivery-units.mjs");
  const root = fixture(); planDeliveryUnits({ target: root, taskId: "TASK", units: [unit("a"), unit("b", ["other.txt"])] });
  const units = ["a", "b"].map((unitId) => provisionDeliveryUnit({ target: root, taskId: "TASK", unitId }).unit);
  for (const entry of units) { fs.writeFileSync(path.join(entry.worktree, entry.files[0]), `change ${entry.id}`); git(entry.worktree, "add", entry.files[0]); git(entry.worktree, "commit", "-qm", `feat: ${entry.id}`); runVerification({ target: entry.worktree, id: entry.verification_task_id }); }
  assert.throws(() => verifyDeliveryIntegration({ target: root, taskId: "TASK", integrationTarget: units[0].worktree, verificationTaskId: units[0].verification_task_id }), /git failed/);
  const combined = fs.mkdtempSync(path.join(os.tmpdir(), "aak-combined-")); fs.rmdirSync(combined); git(root, "worktree", "add", "-qb", "hunpeolabs/combined", combined, "main");
  for (const entry of units) git(combined, "merge", "--no-ff", "-m", `test: integrate ${entry.id}`, entry.branch);
  createTask({ target: combined, id: "COMBINED", goal: "Combined outcomes", acceptanceCriteria: ["Both outcomes work together"], orchestrate: false });
  assert.equal(verifyDeliveryIntegration({ target: root, taskId: "TASK", integrationTarget: combined, verificationTaskId: "COMBINED" }).status, "BLOCKED");
  runVerification({ target: combined, id: "COMBINED" }); assert.equal(verifyDeliveryIntegration({ target: root, taskId: "TASK", integrationTarget: combined, verificationTaskId: "COMBINED" }).status, "PASSED"); assert.equal(inspectDeliveryUnits({ target: root, taskId: "TASK" }).combined_validation.status, "PASSED");
  fs.writeFileSync(path.join(combined, "app.txt"), "changed later"); assert.equal(inspectDeliveryUnits({ target: root, taskId: "TASK" }).combined_validation.status, "STALE");
});

test("observed setup timing is measured while manual outcomes cannot hide unsuccessful tasks", async () => {
  const { recordOutcome, summarizeOutcomes, compareOutcomes } = await import("../src/outcome-analytics.mjs");
  const root = fixture(); fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ setup_observation: { source: "OBSERVED_LOCAL_SETUP", started_at: new Date(Date.now() - 10000).toISOString(), finished_at: new Date().toISOString(), elapsed_ms: 10000, command_count: 1 } }));
  runVerification({ target: root, id: "TASK" }); completeVerifiedTask({ target: root, id: "TASK" });
  const report = summarizeRuntimeMetrics({ target: root }); assert.equal(report.metrics.installation_steps.value, 1); assert.ok(report.metrics.time_to_first_verified_task_ms.value >= 10000);
  recordOutcome({ target: root, taskId: "good", event: { completed: true, verified: true } }); recordOutcome({ target: root, taskId: "blocked", event: { completed: false } });
  const manual = summarizeOutcomes({ target: root }); assert.equal(manual.metrics.verified_task_success_rate.value, 0.5); assert.equal(manual.provenance, "MANUAL_ANNOTATION"); assert.equal(compareOutcomes({ baseline: manual, current: manual, minimumSample: 1 }).claims_allowed, false);
});

test("routed delivery rebases child target without losing scope and invalidates semantic corrections", async () => {
  const { routeTask } = await import("../src/workflow-routing.mjs");
  const root = fixture(); routeTask({ target: root, id: "TASK", hint: "Extend the application with a scoped outcome", scope: "existing" });
  const parentTask = JSON.parse(fs.readFileSync(path.join(root, ".ai-agent-kit/runtime/tasks/TASK.json")));
  assert.equal(parentTask.workflow_routing.status, "READY");
  const entry = prepared(root); const child = JSON.parse(fs.readFileSync(path.join(entry.worktree, `.ai-agent-kit/runtime/tasks/${entry.verification_task_id}.json`)));
  assert.equal(child.workflow_routing.target, entry.worktree); assert.equal(child.workflow_routing.workspace_root, entry.worktree); assert.equal(child.workflow_routing.scope, parentTask.workflow_routing.scope); assert.deepEqual(child.workflow_routing.confirmation, parentTask.workflow_routing.confirmation);
  const report = await deliverUnit({ target: root, taskId: "TASK", unitId: "one" }); assert.equal(report.unit.verification_report.status, "PASSED");
  const taskFile = path.join(root, ".ai-agent-kit/runtime/tasks/TASK.json"); parentTask.workflow_routing.scope = "new_project"; fs.writeFileSync(taskFile, JSON.stringify(parentTask));
  await assert.rejects(deliverUnit({ target: root, taskId: "TASK", unitId: "one" }), /requirements changed/);
});
test("registered but removed delivery worktrees stay in the metrics denominator as unavailable", () => {
  const root = fixture(); const entry = prepared(root); git(root, "worktree", "remove", entry.worktree);
  const report = summarizeRuntimeMetrics({ target: root }); assert.equal(report.sample_size, 2); assert.equal(report.cohort.states.UNAVAILABLE, 1); assert.equal(report.metrics.verified_handoff_rate.denominator, 2);
});

test("status reports unresolved routing as blocked before a runner starts", () => {
  const root = fixture(); const file = path.join(root, ".ai-agent-kit/runtime/tasks/TASK.json"); const task = JSON.parse(fs.readFileSync(file));
  task.workflow_routing = { status: "BLOCKED", workflow: "clarify", target: root, blocker: "Choose the billing package or the mobile package for this task." }; fs.writeFileSync(file, JSON.stringify(task));
  const status = buildTaskStatus({ target: root, id: "TASK" }); assert.equal(status.status, "BLOCKED"); assert.equal(status.next_action, task.workflow_routing.blocker); assert.equal(status.retry.turns, 0);
});

test("status tier counts reflect executed release and fast stages, never old receipts after expiry", () => {
  const root = fixture(); const policyFile = path.join(root, ".ai/verification.json");
  // A separate repository receives this policy before its initial pin.
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "aak-status-tiers-")); git(root, "clone", "-q", root, copy);
  const policy = JSON.parse(fs.readFileSync(policyFile)); const base = policy.checks[0]; policy.checks = [{ ...base, tier: "fast" }, { ...base, id: "handoff", tier: "handoff", commit: false }, { ...base, id: "release", tier: "release", commit: false }]; fs.writeFileSync(path.join(copy, ".ai/verification.json"), JSON.stringify(policy));
  createTask({ target: copy, id: "TASK", goal: "Tier reporting", orchestrate: false }); installVerificationPolicy({ target: copy });
  runVerification({ target: copy, id: "TASK", tier: "release" }); let result = buildTaskStatus({ target: copy, id: "TASK" }); assert.equal(result.verification_tier, "release"); assert.equal(result.counts.selected, 3); assert.equal(result.counts.passed, 3);
  runVerification({ target: copy, id: "TASK", tier: "fast" }); result = buildTaskStatus({ target: copy, id: "TASK" }); assert.equal(result.counts.selected, 1); assert.equal(result.counts.passed, 1); assert.equal(result.status, "WAITING"); assert.match(result.next_action, /partial/);
  runVerification({ target: copy, id: "TASK", deadline: Date.now() - 1 }); result = buildTaskStatus({ target: copy, id: "TASK" }); assert.equal(result.status, "BLOCKED"); assert.equal(result.counts.selected, 2); assert.equal(result.counts.completed, 0); assert.equal(result.counts.remaining, 2);
  createTask({ target: copy, id: "EXPIRED", goal: "Observe failed first full attempt", orchestrate: false });
  runVerification({ target: copy, id: "EXPIRED", tier: "fast" });
  assert.equal(summarizeRuntimeMetrics({ target: copy }).metrics.first_pass_verification_rate.denominator, 1);
  runVerification({ target: copy, id: "EXPIRED", deadline: Date.now() - 1 });
  const metrics = summarizeRuntimeMetrics({ target: copy }); assert.equal(metrics.metrics.first_pass_verification_rate.denominator, 2); assert.equal(metrics.metrics.first_pass_verification_rate.numerator, 1);
});

test("first-pass metrics distinguish passing execution from pending recovery governance", () => {
  const root = fixture();
  controlMutation(root, (_, append) => {
    append("verification.run", { task_id: "TASK", run_id: "pending-recovery", tier: "handoff", checks: [{ id: "test", required: true, status: "PASSED" }] });
    append("verification.finished", { task_id: "TASK", run_id: "pending-recovery", tier: "handoff", status: "BLOCKED", execution_status: "PASSED" });
  });
  const report = summarizeRuntimeMetrics({ target: root });
  assert.equal(report.metrics.first_pass_verification_rate.numerator, 1);
  assert.equal(report.metrics.first_pass_verification_rate.denominator, 1);
  assert.equal(report.metrics.verified_handoff_rate.numerator, 0);
});
