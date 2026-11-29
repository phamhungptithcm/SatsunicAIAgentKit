import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { withTeamControlStore } from "./team-control-store.mjs";
import { buildTaskStatus } from "./operator-view.mjs";
import { readDeliveryJson } from "./delivery-evidence.mjs";
import { summarizeUsage } from "./usage-ledger.mjs";
import { hasSymlinkComponent } from "./paths.mjs";

export const METRIC_DEFINITIONS = Object.freeze({
  verified_task_success_rate: { unit: "ratio", numerator: "latest manually annotated completed and verified tasks", denominator: "all distinct manually annotated tasks, including unfinished and failed", exclusions: [] },
  scope_violation_rate: { unit: "ratio", numerator: "tasks with a scope violation", denominator: "tasks with a scope decision", exclusions: ["tasks without scope evidence"] },
  median_review_time_ms: { unit: "milliseconds", calculation: "median review duration", denominator: "tasks with review duration", exclusions: ["missing or negative durations"] },
  rework_rate: { unit: "ratio", numerator: "tasks requiring rework", denominator: "completed tasks reporting rework", exclusions: ["tasks without rework status"] },
  rollback_rate: { unit: "ratio", numerator: "tasks rolled back", denominator: "released tasks reporting rollback status", exclusions: ["unreleased tasks", "missing rollback status"] },
  action_allow_rate: { unit: "ratio", numerator: "allowed action decisions", denominator: "all recorded action decisions", exclusions: [] },
  average_eval_score: { unit: "score", calculation: "arithmetic mean", denominator: "tasks with eval score", exclusions: ["missing eval scores"] },
  average_cost_usd: { unit: "USD", calculation: "arithmetic mean", denominator: "tasks with evidence-backed cost", exclusions: ["unavailable cost"] },
  average_action_count: { unit: "actions", calculation: "arithmetic mean", denominator: "tasks with action count", exclusions: ["missing action counts"] }
});

const ALLOWED = new Set(["task_hash", "completed", "verified", "scope_violation", "review_time_ms", "rework", "released", "rollback", "action_decisions", "eval_score", "cost_usd", "action_count", "recorded_at"]);

function analyticsFile(root) {
  const resolved = path.resolve(root);
  const rel = ".ai-agent-kit/runtime/analytics/outcomes.jsonl";
  if (hasSymlinkComponent(resolved, rel)) throw new Error(`refusing analytics access through a symbolic link: ${rel}`);
  return path.join(resolved, rel);
}

function hashId(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 24);
}

function append(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(value)}\n`, { mode: 0o600 });
}

export function recordOutcome(options) {
  if (!options.taskId) throw new Error("outcome record requires taskId");
  const input = options.event ?? {};
  const denied = Object.keys(input).filter((key) => !ALLOWED.has(key));
  if (denied.length) throw new Error(`privacy boundary rejects outcome fields: ${denied.join(", ")}`);
  for (const key of ["completed", "verified", "scope_violation", "rework", "released", "rollback"]) {
    if (input[key] !== undefined && typeof input[key] !== "boolean") throw new Error(`${key} must be boolean`);
  }
  for (const key of ["review_time_ms", "cost_usd", "action_count"]) {
    if (input[key] !== undefined && (!Number.isFinite(input[key]) || input[key] < 0)) throw new Error(`${key} must be a non-negative number`);
  }
  if (input.eval_score !== undefined && (!Number.isFinite(input.eval_score) || input.eval_score < 0 || input.eval_score > 1)) throw new Error("eval_score must be between 0 and 1");
  if (input.action_decisions !== undefined && (!Array.isArray(input.action_decisions) || input.action_decisions.some((value) => !["allow", "ask", "deny"].includes(value)))) throw new Error("action_decisions must contain allow, ask, or deny");
  const event = { schema_version: 1, provenance: "MANUAL_ANNOTATION", task_hash: hashId(options.taskId), recorded_at: new Date().toISOString() };
  for (const key of ALLOWED) if (key !== "task_hash" && key !== "recorded_at" && input[key] !== undefined) event[key] = input[key];
  if (JSON.stringify(event).match(/(prompt|source|secret|email|name|token|content|path)/i)) throw new Error("outcome event contains a prohibited field");
  append(analyticsFile(options.target ?? process.cwd()), event);
  return event;
}

function events(root) {
  const file = analyticsFile(root);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error(`invalid outcome analytics JSON at line ${index + 1}`); }
  });
}

function ratio(items, numerator) {
  return { value: items.length ? items.filter(numerator).length / items.length : null, numerator: items.filter(numerator).length, denominator: items.length, missing: items.length === 0 };
}

function average(values) {
  return { value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null, denominator: values.length, missing: values.length === 0 };
}

export function summarizeOutcomes(options = {}) {
  const records = events(options.target ?? process.cwd());
  const rows = [...new Map(records.map((row) => [row.task_hash, row])).values()];
  const completed = rows;
  const scope = rows.filter((row) => typeof row.scope_violation === "boolean");
  const review = rows.map((row) => row.review_time_ms).filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const rework = rows.filter((row) => row.completed === true && typeof row.rework === "boolean");
  const rollback = rows.filter((row) => row.released === true && typeof row.rollback === "boolean");
  const actions = rows.flatMap((row) => Array.isArray(row.action_decisions) ? row.action_decisions : []);
  const numeric = (key) => rows.map((row) => row[key]).filter((value) => Number.isFinite(value));
  return {
    schema_version: 1,
    metric_definition_version: "1.0.0",
    privacy: { mode: "local-only", export: "disabled-by-default", prohibited: ["source", "prompts", "secrets", "direct-personal-identifiers"] },
    sample_size: rows.length,
    observation_count: records.length,
    provenance: "MANUAL_ANNOTATION",
    definitions: METRIC_DEFINITIONS,
    metrics: {
      verified_task_success_rate: ratio(completed, (row) => row.completed === true && row.verified === true),
      scope_violation_rate: ratio(scope, (row) => row.scope_violation),
      median_review_time_ms: { value: review.length ? (review[Math.floor((review.length - 1) / 2)] + review[Math.floor(review.length / 2)]) / 2 : null, denominator: review.length, missing: review.length === 0 },
      rework_rate: ratio(rework, (row) => row.rework),
      rollback_rate: ratio(rollback, (row) => row.rollback),
      action_allow_rate: ratio(actions, (decision) => decision === "allow"),
      average_eval_score: average(numeric("eval_score")),
      average_cost_usd: average(numeric("cost_usd")),
      average_action_count: average(numeric("action_count"))
    }
  };
}

export function compareOutcomes({ baseline, current, minimumSample = 10 }) {
  const result = { schema_version: 1, baseline_sample_size: baseline.sample_size, current_sample_size: current.sample_size, claims_allowed: baseline.sample_size >= minimumSample && current.sample_size >= minimumSample, metrics: {} };
  for (const key of Object.keys(METRIC_DEFINITIONS)) {
    const before = baseline.metrics[key]?.value ?? null;
    const after = current.metrics[key]?.value ?? null;
    result.metrics[key] = { baseline: before, current: after, delta: before == null || after == null ? null : after - before };
  }
  result.claim_blockers = result.claims_allowed ? [] : [`at least ${minimumSample} baseline and current observations are required`];
  const keys = ["repository_snapshot", "model_configuration", "budget", "task_cohort"];
  const equivalent = keys.every((key) => baseline.experiment_metadata?.[key] != null && JSON.stringify(baseline.experiment_metadata[key]) === JSON.stringify(current.experiment_metadata?.[key]));
  if (!equivalent) result.claim_blockers.push("Equivalent repository, model configuration, budgets and task cohort must be recorded");
  if (!(baseline.experiment_metadata?.repetitions >= 2 && current.experiment_metadata?.repetitions >= 2)) result.claim_blockers.push("Repeated model-dependent trials are required; deterministic harness counts are not model-quality evidence");
  result.claims_allowed = result.claim_blockers.length === 0;
  return result;
}

export const RUNTIME_METRIC_DEFINITIONS = Object.freeze({
  verified_handoff_rate: { numerator: "tasks with current authenticated verification completion", denominator: "all tasks created in window, including queued, failed, cancelled and blocked", exclusions: [] },
  first_pass_verification_rate: { numerator: "tasks whose first finished non-fast pipeline passed all selected required checks", denominator: "cohort tasks with at least one finished non-fast pipeline", exclusions: ["not yet verified"] },
  repair_attempts: { numerator: "runner turns after the first per task", denominator: "all cohort tasks", exclusions: [] },
  rca_rate: { numerator: "tasks with an RCA-required event", denominator: "all cohort tasks", exclusions: [] },
  cancellation_rate: { numerator: "tasks with a cancellation event", denominator: "all cohort tasks", exclusions: [] },
  blocked_rate: { numerator: "currently blocked, failed, stale, interrupted or waiting tasks", denominator: "all cohort tasks", exclusions: [] },
  handoff_time_ms: { numerator: "sum of task creation-to-first-current-verified-completion milliseconds", denominator: "currently verified completed tasks", exclusions: ["unfinished tasks are retained in cohort and reported separately"] },
  active_work_ms: { numerator: "sum of closed RUNNING runner state intervals", denominator: "tasks with observed closed RUNNING intervals", exclusions: ["unknown pre-instrumentation and open intervals"] },
  check_execution_ms: { numerator: "sum of observed verification started-to-finished intervals", denominator: "tasks with closed pipeline intervals", exclusions: ["open/interrupted intervals"] },
  waiting_ms: { numerator: "sum of closed READY or BLOCKED runner intervals", denominator: "tasks with observed closed waiting intervals", exclusions: ["unknown pre-instrumentation and open intervals"] },
  installation_steps: { numerator: "observed installation events", denominator: "observed installations", exclusions: ["unobserved shell commands; unknown is not zero"] },
  time_to_first_verified_task_ms: { numerator: "first verified completion timestamp minus observed installation timestamp", denominator: "installations with a verified task", exclusions: ["missing installation evidence"] },
  unnecessary_interruptions: { numerator: "interruptions independently annotated unnecessary on sufficiently specified work", denominator: "annotated sufficiently specified routine tasks", exclusions: ["unannotated intent is unknown"] },
  rework_rate: { numerator: "accepted units with observed rework within 30 days", denominator: "accepted units with complete 30-day observation", exclusions: ["unmerged and incomplete observation windows"] },
  regression_rollback_rate: { numerator: "accepted units with observed regression or rollback within 30 days", denominator: "accepted units with complete 30-day observation", exclusions: ["incomplete observation windows"] },
  review_time_ms: { numerator: "sum of observed review request-to-decision milliseconds", denominator: "reviews with both timestamps", exclusions: ["missing review lifecycle"] },
  false_positive_findings_rate: { numerator: "findings independently adjudicated false-positive", denominator: "adjudicated findings", exclusions: ["unadjudicated findings"] },
  tokens_per_verified_unit: { numerator: "recorded provider tokens for currently verified completed tasks", denominator: "currently verified tasks with provider usage", exclusions: ["manual usage; missing usage"] },
  cost_per_verified_unit_usd: { numerator: "sum of actual billed cost for currently verified accepted units", denominator: "verified accepted units with actual billing", exclusions: ["estimates; missing acceptance/billing"] },
  context_footprint_bytes: { numerator: "bytes in default host instruction files", denominator: "existing default host instruction files", exclusions: ["files absent from this installation"] },
  pipeline_overhead_ms: { numerator: "sum of pipeline wall time minus closed check intervals", denominator: "fully instrumented completed pipelines", exclusions: ["missing timing; cancelled pipelines"] }
});

export function summarizeRuntimeMetrics(options = {}) {
  const root = path.resolve(options.target ?? process.cwd());
  const end = options.to ? Date.parse(options.to) : Date.now(); const start = options.from ? Date.parse(options.from) : 0;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) throw new Error("metrics window must be valid ordered timestamps");
  const directory = path.join(root, ".ai-agent-kit/runtime/tasks");
  if (hasSymlinkComponent(root, ".ai-agent-kit/runtime/tasks")) throw new Error("refusing linked task directory");
  const tasks = fs.existsSync(directory) ? fs.readdirSync(directory).filter((name) => /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(name)).map((name) => ({ ...readDeliveryJson(root, `.ai-agent-kit/runtime/tasks/${name}`), metrics_target: root })).filter((task) => Date.parse(task.created_at) >= start && Date.parse(task.created_at) <= end) : [];
  const all = withTeamControlStore({ target: root }, (store) => store.inspect().events).filter((event) => Date.parse(event.timestamp) <= end);
  const ownedUnits = [...new Map(all.filter((event) => event.type === "delivery.unit").map((event) => [`${event.unit.task_id}/${event.unit.id}`, event.unit])).values()];
  for (const unit of ownedUnits.filter((unit) => unit.worktree && unit.verification_task_id)) {
    if (tasks.some((task) => task.id === unit.verification_task_id)) continue;
    try { const task = readDeliveryJson(unit.worktree, `.ai-agent-kit/runtime/tasks/${unit.verification_task_id}.json`); if (Date.parse(task.created_at) >= start && Date.parse(task.created_at) <= end) tasks.push({ ...task, metrics_target: unit.worktree }); } catch { if (Date.parse(unit.created_at) >= start && Date.parse(unit.created_at) <= end) tasks.push({ id: unit.verification_task_id, created_at: unit.created_at, metrics_target: unit.worktree, metrics_unavailable: true }); }
  }
  const rows = tasks.map((task) => {
    const observed = all.filter((event) => event.task_id === task.id); const status = task.metrics_unavailable ? { status: "UNAVAILABLE", input_hash: null } : buildTaskStatus({ target: task.metrics_target, id: task.id });
    const runs = observed.filter((event) => event.type === "verification.run");
    const firstRun = runs.find((run) => run.tier !== "fast");
    const firstFinish = firstRun?.run_id ? observed.find((event) => event.type === "verification.finished" && event.run_id === firstRun.run_id) : null;
    const completions = observed.filter((event) => event.type === "verification.completed" && event.input_hash === status.input_hash);
    const intervals = { active: [], check: [], waiting: [] };
    const states = observed.filter((event) => event.type === "runner.state");
    for (let i = 0; i < states.length - 1; i++) {
      const duration = Date.parse(states[i + 1].timestamp) - Date.parse(states[i].timestamp);
      if (states[i].status === "RUNNING") { const exit = observed.find((event) => event.type === "runner.agent" && event.attempt_id === states[i].attempt_id && event.sequence > states[i].sequence); if (exit) intervals.active.push(Date.parse(exit.timestamp) - Date.parse(states[i].timestamp)); }
      else if (["READY", "BLOCKED", "WAITING"].includes(states[i].status)) intervals.waiting.push(duration);
    }
    const overhead = [];
    for (const begin of observed.filter((event) => event.type === "verification.started")) {
      const finish = observed.find((event) => event.type === "verification.finished" && event.run_id === begin.run_id);
      if (!finish) continue;
      const wall = Date.parse(finish.timestamp) - Date.parse(begin.timestamp); intervals.check.push(wall);
      const progress = observed.filter((event) => event.type === "verification.check" && event.run_id === begin.run_id); let checkMs = 0; let closed = 0;
      for (const running of progress.filter((event) => event.status === "RUNNING")) { const done = progress.find((event) => event.check_id === running.check_id && event.sequence > running.sequence && event.status !== "RUNNING"); if (done) { checkMs += Date.parse(done.timestamp) - Date.parse(running.timestamp); closed++; } }
      if (closed === (begin.selected_checks?.length ?? -1)) overhead.push(Math.max(0, wall - checkMs));
    }
    let usage = null; try { usage = summarizeUsage({ target: task.metrics_target, id: task.id }); } catch { /* unavailable stays null */ }
    const verified = status.status === "COMPLETE" && completions.length > 0;
    return { task_hash: hashId(task.id), status: status.status, verified, first_pass: firstFinish ? (firstFinish.execution_status ?? firstFinish.status) === "PASSED" : null, repair_attempts: Math.max(0, observed.filter((event) => event.type === "runner.turn").length - 1), rca: observed.some((event) => event.type === "recovery.issue" && event.issue.status === "RCA_REQUIRED"), cancelled: observed.some((event) => event.reason === "CANCELLED" || event.status === "CANCELLED"), completion_at: verified ? completions[0].timestamp : null, handoff_ms: verified ? Date.parse(completions[0].timestamp) - Date.parse(task.created_at) : null, active_ms: intervals.active.length ? intervals.active.reduce((a, b) => a + b, 0) : null, check_ms: intervals.check.length ? intervals.check.reduce((a, b) => a + b, 0) : null, waiting_ms: intervals.waiting.length ? intervals.waiting.reduce((a, b) => a + b, 0) : null, overhead_ms: overhead.length ? overhead.reduce((a, b) => a + b, 0) : null, usage: { status: usage?.status ?? "UNAVAILABLE", tokens: usage?.usage?.total_tokens ?? null, sources: usage?.sources ?? [], estimated_usd_micros: usage?.cost?.estimated_cost_usd_micros ?? null, estimate_status: usage?.cost?.status ?? "UNAVAILABLE", actual_usd: null } };
  });
  const values = (key) => rows.map((row) => row[key]).filter(Number.isFinite);
  const mean = (key) => { const list = values(key); return { ...average(list), numerator: list.length ? list.reduce((a, b) => a + b, 0) : null, unknown_tasks: rows.length - list.length }; };
  const unknown = (reason) => ({ value: null, numerator: null, denominator: 0, missing: true, reason });
  let setup = null;
  try { const metadata = readDeliveryJson(root, ".ai-agent-kit/installation.json"); if (metadata.setup_observation?.source === "OBSERVED_LOCAL_SETUP") setup = metadata.setup_observation; } catch { /* no observed setup */ }
  const firstCompletion = rows.map((row) => Date.parse(row.completion_at)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  const setupStart = Date.parse(setup?.started_at); const firstVerified = Number.isFinite(firstCompletion) && Number.isFinite(setupStart) && firstCompletion >= setupStart ? firstCompletion - setupStart : null;
  const footprint = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md"].filter((name) => fs.existsSync(path.join(root, name)) && !hasSymlinkComponent(root, name)).map((name) => fs.statSync(path.join(root, name)).size);
  const tokenRows = rows.filter((row) => row.verified && row.usage.tokens != null && row.usage.sources.length && !row.usage.sources.includes("manual"));
  return { schema_version: 2, source: "durable-runtime-events", privacy: { mode: "local-only", export: "explicit-only" }, cohort: { selection: "task created within inclusive observation window, including accessible registered unit worktrees", from: new Date(start).toISOString(), to: new Date(end).toISOString(), size: rows.length, unavailable_unit_tasks: rows.filter((row) => row.status === "UNAVAILABLE").map((row) => ({ task_hash: row.task_hash, reason: "owned worktree unavailable; task retained in denominator" })), states: Object.fromEntries([...new Set(rows.map((row) => row.status))].map((status) => [status, rows.filter((row) => row.status === status).length])), historical_limit: "Candidate verification is evaluated now; this is not a reconstruction of historical worktree contents." }, sample_size: rows.length, definitions: RUNTIME_METRIC_DEFINITIONS, tasks: rows, metrics: { verified_handoff_rate: ratio(rows, (row) => row.verified), first_pass_verification_rate: ratio(rows.filter((row) => row.first_pass != null), (row) => row.first_pass), repair_attempts: mean("repair_attempts"), rca_rate: ratio(rows, (row) => row.rca), cancellation_rate: ratio(rows, (row) => row.cancelled), blocked_rate: ratio(rows, (row) => ["BLOCKED", "FAILED", "INTERRUPTED", "STALE", "WAITING"].includes(row.status)), handoff_time_ms: mean("handoff_ms"), active_work_ms: mean("active_ms"), check_execution_ms: mean("check_ms"), waiting_ms: mean("waiting_ms"), installation_steps: Number.isInteger(setup?.command_count) ? { value: setup.command_count, numerator: setup.command_count, denominator: 1, scope: "Observed kit setup command only; prior shell/environment steps excluded", source: setup.source } : unknown("No observed installation step ledger"), time_to_first_verified_task_ms: firstVerified == null ? unknown("No observed installation timestamp and verified task pair") : { value: firstVerified, numerator: firstVerified, denominator: 1, source: "setup receipt and current authenticated completion" }, unnecessary_interruptions: unknown("Requires independent unnecessary-interruption annotations"), rework_rate: unknown("No complete post-merge 30-day observation"), regression_rollback_rate: unknown("No complete post-merge 30-day observation"), review_time_ms: unknown("No matched authenticated review lifecycle observations"), false_positive_findings_rate: unknown("No independent finding adjudication"), tokens_per_verified_unit: average(tokenRows.map((row) => row.usage.tokens)), cost_per_verified_unit_usd: unknown("Actual billing and acceptance unobserved; estimates remain separate in task rows"), context_footprint_bytes: { ...average(footprint), numerator: footprint.reduce((a, b) => a + b, 0) }, pipeline_overhead_ms: mean("overhead_ms") }, experiment: { model_trials: 0, claims_allowed: false, limitation: "Deterministic harness tests do not establish model-quality or productivity improvements." } };
}
