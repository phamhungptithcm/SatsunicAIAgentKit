import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hasSymlinkComponent } from "./paths.mjs";
import { inspectDecisionChronicle, inspectRun } from "./traceability.mjs";
import { withTeamControlStore, resolveTeamControlStoreLocation } from "./team-control-store.mjs";
import { deliveryId, evidencePath } from "./delivery-evidence.mjs";
import { inspectTask } from "./governed-runtime.mjs";
import { verificationDecision } from "./verification.mjs";
import { inspectRecovery } from "./recovery.mjs";
import { redactSensitive } from "./action-gateway.mjs";
import { pluginTrustCenter } from "./plugin-runtime.mjs";

function hash(value) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function escape(value) { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"); }

export function buildOperatorSnapshot(options = {}) {
  const target = path.resolve(options.target ?? process.cwd());
  const decisions = inspectDecisionChronicle({ target });
  const plugins = pluginTrustCenter({ target });
  const file = path.join(target, ".ai-agent-kit/trace/runs.jsonl");
  if (hasSymlinkComponent(target, ".ai-agent-kit/trace/runs.jsonl")) throw new Error("operator view refuses a symbolic-link run ledger");
  if (fs.existsSync(file)) { const stat = fs.lstatSync(file); if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw new Error("run ledger must be a bounded regular file"); }
  const runs = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse) : [];
  const runIds = [...new Set(runs.map((record) => record.data.run_id))];
  const latestRuns = runIds.map((runId) => { const run = inspectRun({ target, runId }); const latest = run.events.at(-1); return { run_id_hash: hash(runId), phase: latest.data.phase, offset: latest.offset, head_hash: latest.record_hash, blocker_count: latest.data.blockers?.length ?? 0, repository_status: run.status }; });
  const runAttention = latestRuns.some((run) => run.repository_status !== "CURRENT" || run.blocker_count > 0);
  const taskDirectory = path.join(target, ".ai-agent-kit/runtime/tasks");
  if (hasSymlinkComponent(target, ".ai-agent-kit/runtime/tasks")) throw new Error("operator view refuses a symbolic-link task directory");
  const pipelineTasks = fs.existsSync(taskDirectory) ? fs.readdirSync(taskDirectory).filter((name) => /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(name)).map((name) => buildTaskStatus({ target, id: name.slice(0, -5) })).map((task) => ({ task_hash: hash(task.task_id), status: task.status, phase: task.phase, counts: task.counts, running_check: task.running_check, last_activity: task.last_activity, interrupted: task.interrupted, stale: task.stale, candidate: task.candidate, blocker_count: task.blockers.length })) : [];
  const base = { schema_version: 1, privacy: { contains_run_ids: false, contains_source: false, contains_prompts: false, contains_secrets: false }, health: decisions.status === "VERIFIED" && plugins.status === "HEALTHY" && !runAttention && !pipelineTasks.some((task) => ["FAILED", "BLOCKED", "INTERRUPTED", "STALE"].includes(task.status)) ? "HEALTHY" : "ATTENTION", decisions: { integrity: decisions.integrity, counts: decisions.counts, total: decisions.decisions.length }, runs: latestRuns, pipelines: pipelineTasks, plugins: { status: plugins.status, counts: plugins.counts, items: plugins.plugins.map(({ id, ...plugin }) => ({ id_hash: hash(id), ...plugin })) } };
  return { ...base, snapshot_hash: hash(base) };
}

export function renderOperatorHtml(snapshot) {
  const runs = snapshot.runs.map((run) => `<tr><td>${escape(run.run_id_hash.slice(0, 12))}</td><td>${escape(run.phase)}</td><td>${run.offset}</td><td>${run.blocker_count}</td></tr>`).join("") || '<tr><td colspan="4">No recorded runs.</td></tr>';
  const pipelines = (snapshot.pipelines ?? []).map((task) => `<tr><td>${escape(task.task_hash.slice(0, 12))}</td><td>${escape(task.status)}</td><td>${escape(task.phase)}</td><td>${task.counts.completed}/${task.counts.selected}</td></tr>`).join("") || '<tr><td colspan="4">No managed tasks.</td></tr>';
  const plugins = snapshot.plugins.items.map((plugin) => `<tr><td>${escape(plugin.id_hash.slice(0, 12))}</td><td>${escape(plugin.state)}</td><td>${escape(plugin.trust)}</td><td>${plugin.risks.length}</td></tr>`).join("") || '<tr><td colspan="4">No installed plugins.</td></tr>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>AI Agent Kit Control View</title><style>:root{color-scheme:dark;--bg:#07111d;--panel:#101d2b;--line:#263a50;--text:#f4f7fb;--muted:#98aabd;--green:#45d39a}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,sans-serif}.shell{width:min(1100px,calc(100% - 28px));margin:auto;padding:40px 0}.hero{display:flex;justify-content:space-between;gap:20px;align-items:end}.hero h1{font-size:clamp(36px,7vw,70px);line-height:.95;letter-spacing:-.06em;margin:0}.status{color:var(--green);font-weight:800}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:28px 0}.card{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:20px}.card strong{display:block;font-size:34px}.card span{color:var(--muted)}section{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:20px;margin-top:14px;overflow:auto}table{border-collapse:collapse;width:100%;min-width:540px}th,td{text-align:left;padding:10px;border-bottom:1px solid var(--line)}th{color:var(--muted);font-size:12px;text-transform:uppercase}.proof{margin-top:18px;color:var(--muted);font:12px ui-monospace,monospace;word-break:break-all}@media(max-width:700px){.hero{display:block}.grid{grid-template-columns:1fr}}</style></head><body><main class="shell"><div class="hero"><h1>Traceability<br>control view</h1><div><div class="status">${escape(snapshot.health)}</div><p>Local · redacted · rebuildable</p></div></div><div class="grid"><div class="card"><strong>${snapshot.decisions.total}</strong><span>decisions</span></div><div class="card"><strong>${snapshot.runs.length}</strong><span>runs</span></div><div class="card"><strong>${snapshot.plugins.counts.total}</strong><span>plugins</span></div></div><section><h2>Verification pipeline</h2><table><thead><tr><th>Task hash</th><th>Status</th><th>Phase</th><th>Checks completed/selected</th></tr></thead><tbody>${pipelines}</tbody></table></section><section><h2>Runs</h2><table><thead><tr><th>Run hash</th><th>Phase</th><th>Offset</th><th>Blockers</th></tr></thead><tbody>${runs}</tbody></table></section><section><h2>Plugin trust</h2><table><thead><tr><th>Plugin hash</th><th>State</th><th>Trust</th><th>Risks</th></tr></thead><tbody>${plugins}</tbody></table></section><div class="proof">${escape(snapshot.snapshot_hash)} · Derived view, never the source of truth</div></main></body></html>`;
}

export function writeOperatorView(options = {}) {
  const target = path.resolve(options.target ?? process.cwd());
  const relative = options.output ?? ".ai-agent-kit/control";
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes("..") || hasSymlinkComponent(target, relative)) throw new Error("control output must remain inside the repository");
  const output = path.join(target, relative);
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const snapshot = buildOperatorSnapshot({ target });
  const files = { json: path.join(output, "snapshot.json"), html: path.join(output, "index.html") };
  fs.writeFileSync(files.json, `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600 });
  fs.writeFileSync(files.html, renderOperatorHtml(snapshot), { mode: 0o600 });
  return { status: snapshot.health, snapshot_hash: snapshot.snapshot_hash, files };
}

// All pipeline surfaces use this projection of the existing durable control events.
// It is deliberately separate from the historical anonymized trace export above.
export function buildTaskStatus(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const task = inspectTask({ target, id });
  const all = withTeamControlStore({ target }, (store) => store.inspect().events);
  const events = all.filter((event) => event.task_id === id);
  const now = options.now == null ? Date.now() : Date.parse(options.now);
  if (!Number.isFinite(now)) throw new Error("status now must be a valid timestamp");
  const latest = (type) => events.filter((event) => event.type === type).at(-1);
  const runner = latest("runner.state"); const started = latest("verification.started");
  const finished = latest("verification.finished") ?? latest("verification.run");
  const currentRun = started && (!finished || started.sequence > finished.sequence) ? started : null;
  const displayRun = currentRun ?? latest("verification.run");
  const progress = displayRun?.run_id ? events.filter((event) => event.type === "verification.check" && event.run_id === displayRun.run_id) : [];
  const currentCheck = currentRun && progress.at(-1)?.status === "RUNNING" ? progress.at(-1).check_id : null;
  const decision = verificationDecision({ target, id });
  const displayedDecision = displayRun?.tier ? verificationDecision({ target, id, checksOnly: true, tier: displayRun.tier }) : decision;
  const selected = currentRun?.selected_checks ?? displayRun?.selection?.selected?.map((check) => check.id) ?? displayRun?.checks?.map((check) => check.id) ?? decision.selection?.selected?.map((check) => check.id);
  const checks = displayedDecision.checks.filter((check) => !selected || selected.includes(check.id)).map((check) => {
    const observed = progress.filter((event) => event.check_id === check.id).at(-1);
    const status = displayRun?.run_id ? !observed ? (currentRun ? "QUEUED" : "NOT_RUN") : observed.status === "RUNNING" ? "RUNNING" : ["STALE", "REJECTED"].includes(check.status) ? check.status : observed.status : check.status;
    const receiptHash = observed?.receipt_hash ?? (!displayRun?.run_id ? check.receipt_hash : null);
    return { id: check.id, required: check.required, kind: check.kind, status, receipt_hash: receiptHash, diagnostics: redactSensitive(check.result?.diagnostics ?? check.reason ?? "").slice(0, 4000), evidence: receiptHash ? evidencePath(id, receiptHash) : null };
  });
  const completed = checks.filter((check) => !["NOT_RUN", "QUEUED", "RUNNING"].includes(check.status)).length;
  const recovery = inspectRecovery({ target, id });
  const last = events.at(-1); const lastActivity = last?.timestamp ?? task.updated_at;
  const active = Boolean(currentRun) || ["RUNNING", "VERIFYING"].includes(runner?.status);
  let live = false;
  try {
    const lock = path.join(resolveTeamControlStoreLocation({ target }).state_directory, "verification-runner.lock");
    if (fs.existsSync(lock) && fs.lstatSync(lock).isFile() && !fs.lstatSync(lock).isSymbolicLink() && fs.statSync(lock).size < 4096) {
      const lease = JSON.parse(fs.readFileSync(lock)); if (lease.task_id === id) live = processAlive(lease.owner_pid) || processAlive(lease.child_pid);
    }
  } catch { /* inability to prove liveness is never proof of active execution */ }
  if (currentRun?.pid) live ||= processAlive(currentRun.pid);
  const interrupted = active && !live;
  const stale = active && now - Date.parse(lastActivity) > (options.staleAfterMs ?? 15 * 60 * 1000);
  const completion = latest("verification.completed");
  const qualityBlocked = decision.quality_gates?.required_profiles?.length && (decision.quality_gates.evidence?.status !== "PASSED" || decision.quality_gates.configuration_blockers?.length);
  const resourceMissing = decision.resource_gates?.profiles?.filter(profile => profile.status === "MISSING") ?? [];
  const pendingReview = !qualityBlocked && !resourceMissing.length && decision.checks.length > 0 && decision.checks.filter((check) => check.required && !["DEFERRED", "NOT_APPLICABLE"].includes(check.status)).every((check) => check.status === "PASSED") && decision.review.status !== "PASSED" && decision.blockers.some((blocker) => blocker.startsWith("Independent review:"));
  const unresolvedRouting = task.workflow_routing && (task.workflow_routing.status !== "READY" || task.workflow_routing.workflow === "clarify");
  const setupBlocker = !decision.policy_hash && decision.blockers.length ? decision.blockers[0] : null;
  const partialRun = !currentRun && displayRun?.tier === "fast";
  const cancelled = runner?.reason === "CANCELLED" || runner?.status === "CANCELLED";
  let status = "QUEUED";
  if (active) status = interrupted ? "INTERRUPTED" : stale ? "STALE" : "ACTIVE";
  else if (completion && completion.input_hash === decision.input_hash && decision.status === "PASSED") status = "COMPLETE";
  else if (cancelled) status = "CANCELLED";
  else if (recovery.some((issue) => issue.status === "RCA_REQUIRED")) status = "WAITING";
  else if (resourceMissing.length || qualityBlocked) status = "BLOCKED";
  else if (pendingReview || decision.approvals.some((approval) => !approval.resolution)) status = "WAITING";
  else if (checks.some((check) => ["FAILED", "REJECTED", "TOOL_ERROR", "STALE"].includes(check.status))) status = "FAILED";
  else if (runner?.status === "BLOCKED" || unresolvedRouting || setupBlocker || finished?.status === "BLOCKED") status = "BLOCKED";
  else if (partialRun) status = "WAITING";
  const units = latestDeliveryStates(all).filter((unit) => unit.task_id === id).map((unit) => { if (!unit.worktree || !unit.evidence_input_hash) return unit; const current = verificationDecision({ target: unit.worktree, id: unit.verification_task_id }); return current.input_hash === unit.evidence_input_hash && current.status === "PASSED" ? unit : { ...unit, status: unit.status === "MERGED" ? "MERGED_EVIDENCE_STALE" : "EVIDENCE_STALE" }; });
  const currentUnit = units.find((unit) => !["MERGED", "MERGE_READY"].includes(unit.status)) ?? units.at(-1) ?? null;
  const phase = currentCheck ? "verification" : active ? "implementation" : qualityBlocked ? "quality-check-setup" : resourceMissing.length ? "resource-check-setup" : partialRun ? "handoff-verification" : pendingReview ? "independent-review" : recovery.some((issue) => issue.status === "RCA_REQUIRED") ? "root-cause-analysis" : status.toLowerCase();
  const nextAction = unresolvedRouting ? task.workflow_routing.blocker ?? "Resolve the saved target/scope clarification before execution." : setupBlocker ? `Configure/pin the required verification policy before running this task: ${setupBlocker}` : status === "COMPLETE" ? "Verified local handoff; remote operations require their own authority." : qualityBlocked ? "Prepare current reuse/configuration evidence and execute missing configuration scenarios; inspect the quality gate blockers before independent review." : resourceMissing.length ? `Prepare required resource checks for ${resourceMissing.map(profile => profile.profile).join(", ")} with project budgets and observed scenarios; use the existing reviewed policy migration when pinned.` : pendingReview ? "Obtain authenticated independent review for this exact candidate." : ["INTERRUPTED", "CANCELLED", "STALE"].includes(status) ? `Resume runtime task run --id ${id}; revalidate pending work.` : phase === "root-cause-analysis" ? "Record RCA and revised approach before another implementation attempt." : active ? "Wait for the running operation." : partialRun ? `Fast checks are partial; run runtime check run --id ${id} --tier handoff before completion.` : `Run runtime task run --id ${id}.`;
  return { schema_version: 2, task_id: id, routing: task.workflow_routing ?? null, issue: currentUnit?.issue ?? null, status, phase, verification_tier: displayRun?.tier ?? "handoff", role: task.skill_routing?.role ?? null, skill: task.skill_routing?.skill ?? null, current_unit: currentUnit?.id ?? null, running_check: currentCheck, checks, counts: { selected: checks.length, completed, remaining: checks.length - completed, passed: checks.filter((check) => check.status === "PASSED").length }, elapsed_ms: Math.max(0, now - Date.parse(task.created_at)), last_activity: lastActivity, stale, interrupted, candidate: decision.candidate ?? null, input_hash: decision.input_hash ?? null, verification_status: decision.status, resource_gates: decision.resource_gates, quality_gates: decision.quality_gates, blockers: decision.blockers, pending_decision: pendingReview ? "INDEPENDENT_REVIEW" : decision.approvals.filter((approval) => !approval.resolution), retry: { turns: events.filter((event) => event.type === "runner.turn").length, substantive_failures: recovery.reduce((sum, issue) => sum + issue.attempts.filter((attempt) => attempt.status === "FAILED").length, 0), rca_required: recovery.filter((issue) => issue.status === "RCA_REQUIRED").map((issue) => issue.issue_id) }, units: units.map(({ id: unitId, branch, pr, status: unitStatus, dependencies }) => ({ id: unitId, branch, pr, status: unitStatus, dependencies })), next_action: nextAction };
}

function processAlive(pid) { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (error) { return error.code !== "ESRCH"; } }
function latestDeliveryStates(events) { return [...new Map(events.filter((event) => event.type === "delivery.unit").map((event) => [`${event.unit.task_id}/${event.unit.id}`, event.unit])).values()]; }
export function formatTaskStatus(snapshot) {
  return `${snapshot.task_id}: ${snapshot.status} · ${snapshot.phase} · ${snapshot.counts.completed}/${snapshot.counts.selected} checks${snapshot.running_check ? ` · ${snapshot.running_check}` : ""}\n${snapshot.next_action}`;
}
export async function watchTaskStatus(options = {}) {
  const interval = options.intervalMs ?? 1000;
  if (!Number.isInteger(interval) || interval < 100 || interval > 60000) throw new Error("watch interval must be 100–60000ms");
  let previous; let snapshot;
  while (!options.signal?.aborted) {
    snapshot = buildTaskStatus(options);
    const key = JSON.stringify({ ...snapshot, elapsed_ms: undefined });
    if (key !== previous) { options.onUpdate?.(snapshot); previous = key; }
    if (options.once || snapshot.status === "COMPLETE") return snapshot;
    await new Promise((resolve) => { const finish = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", finish); resolve(); }; const timer = setTimeout(finish, interval); options.signal?.addEventListener("abort", finish, { once: true }); });
  }
  return snapshot;
}
