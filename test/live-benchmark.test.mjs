import test from "node:test";
import assert from "node:assert/strict";
import { usageFromEvents, summarize } from "../scripts/benchmarks/live-model.mjs";
import { summarizeOutcomes } from "../scripts/benchmarks/outcomes.mjs";

test("outcome comparison includes setup, failures and rework; unknown cost stays unknown", () => {
  const record = { arm: "candidate", candidate_hash: "fixture", evidence_ref: "fixture-result", grader_id: "reviewer", writer_id: "writer", setup_ms: 100, work_ms: 200, review_ms: 50, rework_ms: 50, human_interventions: 1 };
  const rows = [{ ...record, trial_id: "1", outcome: "ACCEPTED", cost_usd: 1 }, { ...record, trial_id: "2", outcome: "BLOCKED", cost_usd: null }];
  const result = summarizeOutcomes(rows).find(item => item.arm === "candidate");
  assert.equal(result.attempted, 2); assert.equal(result.acceptance_rate, 0.5);
  assert.equal(result.ms_per_accepted, 800); assert.equal(result.usd_per_accepted, null);
  assert.equal(result.human_interventions, 2);
  assert.throws(() => summarizeOutcomes([{ ...rows[0], grader_id: "writer" }]), /different grader/);
  assert.equal(summarizeOutcomes([{ ...rows[0], outcome: "REJECTED" }])[2].usd_per_accepted, null);
});

test("live benchmark reports absent or incomplete usage as unavailable", () => {
  assert.equal(usageFromEvents([]), null);
  assert.equal(usageFromEvents([{ type: "turn.failed" }]), null);
  assert.equal(usageFromEvents([{ type: "turn.completed", usage: { input_tokens: 100 } }]), null);
});
test("live benchmark sums real turns without double-counting cached input", () => {
  assert.deepEqual(usageFromEvents([
    { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 60, output_tokens: 20 } },
    { type: "item.completed", usage: { input_tokens: 999 } },
    { type: "turn.completed", usage: { input_tokens: 30, cached_input_tokens: 10, output_tokens: 5 } }
  ]), { input_tokens: 130, cached_input_tokens: 70, output_tokens: 25 });
});
test("live benchmark keeps failures and missing telemetry in the denominator", () => {
  const report = summarize([
    { arm: "candidate", task: "p-limit", solved: true, elapsed_ms: 100, total_tokens: 1000, usage: {} },
    { arm: "candidate", task: "p-limit", solved: false, elapsed_ms: 300000, total_tokens: null, usage: null },
    { arm: "candidate", task: "p-limit", solved: false, elapsed_ms: 200, total_tokens: 2000, usage: {} }
  ]).find(row => row.arm === "candidate" && row.task === "p-limit");
  assert.equal(report.attempted, 3);
  assert.equal(report.solved, 1);
  assert.equal(report.missing_usage, 1);
  assert.equal(report.median_elapsed_ms, 200);
  assert.equal(report.median_total_tokens, 1500);
});
