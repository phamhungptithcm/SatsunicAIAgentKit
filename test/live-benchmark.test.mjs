import test from "node:test";
import assert from "node:assert/strict";
import { usageFromEvents, summarize } from "../scripts/benchmarks/live-model.mjs";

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
