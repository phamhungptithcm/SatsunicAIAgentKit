import { inspectVerificationImpact } from "../src/verification-selection.mjs";
import { buildTaskStatus } from "../src/operator-view.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { RESOURCE_PROFILES, evaluateResourceResult, validateResourcePolicy, assessResourceRequirements, renderResourceEvidence } from "../src/resource-gates.mjs";
import { validateVerificationPolicy, installVerificationPolicy, runVerification, verificationDecision, assertVerifiedCompletion } from "../src/verification.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { detectNpmPipeline } from "../src/pipeline-policy.mjs";

const contract = (profile = "connections") => ({
  version: 1, profile, rationale: "Bounded synthetic test contract; not a production budget.",
  workload: { min_duration_ms: 1, min_operations: 2, min_repetitions: 2 },
  metrics: RESOURCE_PROFILES[profile].metrics.map(id => ({ id, unit: "fixture-unit", aggregate: "max", min_samples: 2, min: 0, max: 1 })),
  scenarios: RESOURCE_PROFILES[profile].categories.map(category => ({ id: category, category, description: `Observe ${category} behavior`, expect: { outstanding: 0 } }))
});
const output = definition => ({ schema_version: 1, profile: definition.profile,
  workload: { environment: "isolated synthetic harness", dataset: "two operations", description: "Resource parser and completion test", duration_ms: 2, operations: 2, repetitions: 2, concurrency: 1 },
  metrics: definition.metrics.map(metric => ({ id: metric.id, unit: metric.unit, samples: [0, 0] })),
  scenarios: definition.scenarios.map(scenario => ({ id: scenario.id, observed: { outstanding: 0 } }))
});
const unit = { id: "unit", kind: "test", tier: "fast", required: true, commit: true, command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", timeout_ms: 5000, tool_version: process.version };
const resource = (definition = contract(), extra = {}) => ({ ...unit, id: "resource", tier: "runtime", commit: false, parser: "resource", resource_contract: definition, ...extra });
const policy = (checks = [unit, resource()], extra = {}) => ({ schema_version: 1, review_required: false, resource_gates: { version: 1, require_profiles: ["connections"] }, checks, ...extra });
function write(root, file, data) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), data); }
function git(root, ...args) { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
function fixture(t, { checks, data, setting, reviewRequired = false, program } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-resource-gates-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q"); git(root, "config", "user.name", "Resource fixture"); git(root, "config", "user.email", "fixture@example.invalid");
  write(root, ".gitignore", ".ai-agent-kit/\n"); write(root, "app.mjs", "export const amount = 1;\n"); write(root, "docs/readme.md", "Original\n");
  write(root, "checks/resource.mjs", program ?? `console.log(JSON.stringify(${JSON.stringify(data ?? output(contract()))}));\n`);
  const configured = policy(checks ?? [unit, resource(contract(), { args: ["checks/resource.mjs"] })], setting === undefined ? {} : { resource_gates: setting });
  configured.review_required = reviewRequired;
  write(root, ".ai/verification.json", JSON.stringify(configured));
  git(root, "add", "."); git(root, "commit", "-qm", "fixture baseline");
  createTask({ target: root, id: "RESOURCE", goal: "Exercise resource evidence", acceptanceCriteria: ["Required resource evidence is current"], orchestrate: false });
  installVerificationPolicy({ target: root }); write(root, "docs/readme.md", "Corrected wording\n"); return root;
}

for (const profile of Object.keys(RESOURCE_PROFILES)) test(`resource contract validates and evaluates ${profile}`, () => {
  const definition = contract(profile);
  assert.doesNotThrow(() => validateResourcePolicy(policy([unit, resource(definition)])));
  const result = evaluateResourceResult(definition, output(definition));
  assert.equal(result.status, "PASSED");
  assert.equal(result.resource.metrics.length, definition.metrics.length);
  const broken = output(definition); broken.scenarios[0].observed.outstanding = 1;
  assert.equal(evaluateResourceResult(definition, broken).status, "FAILED");
});

test("resource schema rejects missing budgets, coverage and optional or downgraded checks", () => {
  const mutations = [
    p => { p.resource_gates = false; },
    p => { p.resource_gates.extra = true; },
    p => { p.checks[1].required = false; },
    p => { p.checks[1].tier = "fast"; },
    p => { p.checks[1].parser = "exit"; },
    p => { p.checks[1].resource_contract.metrics.pop(); },
    p => { p.checks[1].resource_contract.scenarios.pop(); },
    p => { delete p.checks[1].resource_contract.metrics[0].min; delete p.checks[1].resource_contract.metrics[0].max; },
    p => { p.checks[1].resource_contract.metrics[0].min = 5; },
    p => { p.checks[1].resource_contract.metrics.push(p.checks[1].resource_contract.metrics[0]); },
    p => { p.checks[1].resource_contract.workload.min_duration_ms = 0; }
  ];
  for (const mutate of mutations) { const value = policy(); mutate(value); assert.throws(() => validateVerificationPolicy(value), /Resource gate/); }
});

test("structured measurements reject fabricated success, bad units, duplicates and insufficient evidence", () => {
  const definition = contract();
  for (const mutate of [
    value => { value.metrics[0].samples = []; },
    value => { value.metrics[0].samples = [0, NaN]; },
    value => { value.metrics[0].unit = "wrong"; },
    value => { value.metrics[1] = value.metrics[0]; },
    value => { value.scenarios.pop(); },
    value => { value.scenarios[0].observed.outstanding = {}; },
    value => { value.workload.duration_ms = "2"; },
    value => { value.profile = "memory"; }
  ]) { const value = output(definition); mutate(value); assert.throws(() => evaluateResourceResult(definition, value), /Resource gate/); }
  assert.throws(() => evaluateResourceResult(definition, { schema_version: 1, status: "PASSED" }), /mismatch/);
  const short = output(definition); short.workload.operations = 1;
  assert.equal(evaluateResourceResult(definition, short).status, "FAILED");
  const failing = output(definition); failing.status = "PASSED"; failing.metrics[0].samples = [3, 4];
  assert.equal(evaluateResourceResult(definition, failing).status, "FAILED");
});

test("percentiles and baseline regression are computed by the gate", () => {
  const definition = contract("performance");
  Object.assign(definition.metrics[0], { aggregate: "p95", min_samples: 20, max: 200, baseline_required: true, max_regression_pct: 10, better: "lower" });
  const result = output(definition);
  result.baseline_workload = { ...result.workload };
  result.metrics[0].samples = Array.from({ length: 20 }, (_, i) => i + 1);
  result.metrics[0].baseline_samples = Array(20).fill(10);
  assert.equal(evaluateResourceResult(definition, result).resource.metrics[0].value, 19);
  assert.equal(evaluateResourceResult(definition, result).status, "FAILED");
  result.metrics[0].baseline_samples = Array(20).fill(20);
  assert.equal(evaluateResourceResult(definition, result).status, "PASSED");
  result.metrics[0].baseline_samples = Array(20).fill(0);
  assert.throws(() => evaluateResourceResult(definition, result), /positive baseline/);
});

test("real runner receipts allow completion, while changed candidates invalidate resource proof", t => {
  const root = fixture(t);
  assert.equal(verificationDecision({ target: root, id: "RESOURCE" }).status, "BLOCKED");
  const result = runVerification({ target: root, id: "RESOURCE" });
  assert.equal(result.status, "PASSED", JSON.stringify(result.blockers));
  assert.equal(result.resource_gates.profiles[0].status, "PASSED");
  assert.equal(result.checks.find(check => check.id === "resource").result.resource.metrics[0].value, 0);
  assert.equal(assertVerifiedCompletion({ target: root, id: "RESOURCE" }).status, "PASSED");
  write(root, "app.mjs", "export const amount = 2;\n");
  assert.throws(() => assertVerifiedCompletion({ target: root, id: "RESOURCE" }), /Completion blocked/);
});

test("missing resource checks cannot be replaced by ordinary green tests or release-only evidence", t => {
  for (const checks of [[unit], [unit, resource(contract(), { tier: "release", args: ["checks/resource.mjs"] })]]) {
    const root = fixture(t, { checks });
    const result = runVerification({ target: root, id: "RESOURCE" });
    assert.equal(result.status, "BLOCKED"); assert.equal(result.execution_status, "BLOCKED");
    assert.equal(result.resource_gates.profiles[0].status, "MISSING");
    assert.throws(() => assertVerifiedCompletion({ target: root, id: "RESOURCE" }), /Required resource check missing/);
    if (checks.length === 2) assert.equal(runVerification({ target: root, id: "RESOURCE", tier: "release" }).status, "PASSED");
  }
});

test("failed measurements, malformed output and missing executable block the pipeline", t => {
  const failing = output(contract()); failing.metrics[0].samples = [2, 2];
  for (const options of [{ data: failing }, { data: { status: "PASSED" } }, { checks: [unit, resource(contract(), { command: "aak-missing-resource-tool", args: [] })] }]) {
    const root = fixture(t, options); const result = runVerification({ target: root, id: "RESOURCE" });
    assert.equal(result.status, "BLOCKED"); assert.equal(result.resource_gates.profiles[0].status, "BLOCKED");
    assert.throws(() => assertVerifiedCompletion({ target: root, id: "RESOURCE" }), /Completion blocked/);
  }
});

test("resource obligations override a narrowed trigger and budgets cannot drift", t => {
  const root = fixture(t, { checks: [unit, resource(contract(), { args: ["checks/resource.mjs"], triggers: { paths: ["unrelated/**"] } })] });
  assert.equal(runVerification({ target: root, id: "RESOURCE" }).status, "PASSED");
  const file = path.join(root, ".ai/verification.json"); const current = JSON.parse(fs.readFileSync(file)); current.checks[1].resource_contract.metrics[0].max = 1000; fs.writeFileSync(file, JSON.stringify(current));
  assert.equal(verificationDecision({ target: root, id: "RESOURCE" }).status, "BLOCKED");
});

test("risk selection covers ORM and deleted behavior, skips docs, and widens unknown production scope", t => {
  const root = fixture(t, { checks: [unit], setting: { version: 1 } });
  const known = paths => ({ affected_paths: paths, changed_paths: paths, unknown: false });
  write(root, "src/db.mjs", "export const execute = db => db.prisma.user.findMany();\n");
  let result = assessResourceRequirements(root, policy([unit], { resource_gates: { version: 1 } }), known(["src/db.mjs"]));
  assert.ok(result.required_profiles.includes("database-access")); assert.ok(result.required_profiles.includes("database-contention"));
  result = assessResourceRequirements(root, policy([unit], { resource_gates: { version: 1 } }), known(["docs/readme.md"]));
  assert.deepEqual(result.required_profiles, []);
  const unknown = { ...known(["src/db.mjs"]), unknown: true };
  assert.equal(assessResourceRequirements(root, policy(), unknown).required_profiles.length, 9);
  git(root, "add", "src/db.mjs"); git(root, "commit", "-qm", "resource baseline");
  write(root, "src/db.mjs", "export const execute = () => [];\n");
  assert.ok(assessResourceRequirements(root, policy(), known(["src/db.mjs"])).required_profiles.includes("database-access"));
});

test("new pipeline detection enables resource gates and pins the impact baseline; legacy status is explicit", t => {
  const root = fixture(t);
  write(root, "package.json", JSON.stringify({ scripts: { test: "node --test" } })); write(root, "package-lock.json", "{}\n");
  const detected = detectNpmPipeline(root);
  assert.deepEqual(detected.resource_gates, { version: 1 }); assert.equal(detected.impact_base, git(root, "rev-parse", "HEAD"));
  assert.equal(assessResourceRequirements(root, { checks: [unit] }, {}).status, "LEGACY_UNENFORCED");
});


test("reviewed unknown scope narrows uncertainty but cannot remove a detected DB obligation", t => {
  const root = fixture(t); write(root, "src/db.mjs", "export const read = client => client.prisma.findMany();");
  const configured = policy([unit], { resource_gates: { version: 1, unknown_scope: { profiles: ["performance"], rationale: "Reviewed backend scope" } } });
  validateResourcePolicy(configured);
  const impact = { changed_paths: ["src/db.mjs"], affected_paths: ["src/db.mjs"], unknown: true };
  const result = assessResourceRequirements(root, configured, impact);
  assert.ok(result.required_profiles.includes("performance")); assert.ok(result.required_profiles.includes("database-access"));
  assert.ok(!result.required_profiles.includes("migration-safety"));
  assert.ok(assessResourceRequirements(root, configured, { ...impact, unknown: false }, "Fix memory leak in the worker").required_profiles.includes("memory"));
});

test("missing checks get an actionable setup state before independent review", t => {
  const root = fixture(t, { checks: [unit], reviewRequired: true });
  runVerification({ target: root, id: "RESOURCE" });
  const status = buildTaskStatus({ target: root, id: "RESOURCE" });
  assert.equal(status.status, "BLOCKED"); assert.equal(status.phase, "resource-check-setup");
  assert.match(status.next_action, /Prepare required resource checks for connections/);
  assert.match(renderResourceEvidence(verificationDecision({ target: root, id: "RESOURCE" })), /connections: MISSING/);
});

test("executed lifecycle probe distinguishes cleanup from retained ownership", t => {
  // A controlled resource-owner implementation, not a live DB-driver qualification.
  for (const leak of [false, true]) {
    const data = output(contract());
    const program = `const result = ${JSON.stringify(data)};
      const started = performance.now(); const held = new Set(); let next = 0;
      for (const scenario of result.scenarios) {
        const lease = ++next; held.add(lease);
        try { if (scenario.id !== 'positive' && scenario.id !== 'recovery') throw new Error('injected failure'); }
        catch { /* expected failure paths still must release ownership */ }
        finally { if (!${JSON.stringify(leak)}) held.delete(lease); }
        scenario.observed.outstanding = held.size;
      }
      await new Promise(resolve => setTimeout(resolve, 5));
      result.workload.duration_ms = performance.now() - started;
      result.workload.operations = next; result.workload.repetitions = next;
      result.metrics[0].samples = [held.size, held.size];
      console.log(JSON.stringify(result));`;
    const root = fixture(t, { program });
    const result = runVerification({ target: root, id: "RESOURCE" });
    assert.equal(result.status, leak ? "BLOCKED" : "PASSED", JSON.stringify(result.blockers));
    const evidence = result.checks.find(check => check.id === "resource").result.resource;
    assert.equal(evidence.metrics[0].value, leak ? 5 : 0);
    const rendered = renderResourceEvidence(result);
    assert.match(rendered, /unreleased_checkouts:/); assert.match(rendered, /Receipt:/);
    if (leak) assert.match(rendered, /FAILED/);
  }
});


test("fresh repositories retain observable impact before their first commit", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-resource-unborn-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q"); write(root, "app.mjs", "export const value = 1;\n");
  const configured = policy([unit], { resource_gates: { version: 1 } });
  const impact = inspectVerificationImpact(root, configured);
  assert.equal(impact.unknown, false, JSON.stringify(impact));
  assert.deepEqual(impact.changed_paths, ["app.mjs"]);
  assert.deepEqual(assessResourceRequirements(root, configured, impact).required_profiles, []);
  git(root, "add", "app.mjs");
  assert.ok(inspectVerificationImpact(root, configured).changed_paths.includes("app.mjs"));
});
