// Aggregate recorded outcomes without launching a model or inventing prices.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export function summarizeOutcomes(records) {
  const arms = ["bare-host", "v2.1.0", "candidate"];
  const ids = new Set();
  for (const row of records) {
    if (!arms.includes(row.arm) || !row.trial_id || ids.has(row.trial_id) || !["ACCEPTED", "REJECTED", "BLOCKED"].includes(row.outcome)) throw new Error("Each recorded trial needs a unique ID, known arm and observed outcome");
    ids.add(row.trial_id);
    if (row.outcome === "ACCEPTED" && (!row.evidence_ref || !row.candidate_hash || !row.grader_id || row.grader_id === row.writer_id)) throw new Error("Accepted outcomes need candidate-bound evidence and a different grader identity");
    for (const field of ["setup_ms", "work_ms", "review_ms", "rework_ms", "human_interventions", "cost_usd"]) if (row[field] != null && (!Number.isFinite(row[field]) || row[field] < 0)) throw new Error(`Invalid nonnegative measurement: ${field}`);
  }
  return arms.map(arm => {
    const rows = records.filter(row => row.arm === arm), accepted = rows.filter(row => row.outcome === "ACCEPTED").length;
    const total = field => rows.length && rows.every(row => Number.isFinite(row[field])) ? rows.reduce((sum, row) => sum + row[field], 0) : null;
    const times = ["setup_ms", "work_ms", "review_ms", "rework_ms"].map(total);
    const elapsed = times.every(Number.isFinite) ? times.reduce((sum, value) => sum + value, 0) : null;
    const cost = total("cost_usd");
    return { arm, attempted: rows.length, accepted, blocked: rows.filter(row => row.outcome === "BLOCKED").length,
      acceptance_rate: rows.length ? accepted / rows.length : null,
      total_observed_ms: elapsed, ms_per_accepted: accepted && elapsed != null ? elapsed / accepted : null,
      total_cost_usd: cost, usd_per_accepted: accepted && cost != null ? cost / accepted : null,
      human_interventions: total("human_interventions"), missing_cost_trials: rows.filter(row => row.cost_usd == null).length,
      evidence_status: "RECORDED_MEASUREMENTS_NOT_INDEPENDENT_ATTESTATION" };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error("Provide a recorded trial JSON file; this command makes no provider calls.");
  console.log(JSON.stringify(summarizeOutcomes(JSON.parse(fs.readFileSync(process.argv[2], "utf8"))), null, 2));
}
