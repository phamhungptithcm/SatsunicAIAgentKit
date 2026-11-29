import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { sameFilesystemPath } from "./paths.mjs";
import { controlMutation, controlEvents } from "./managed-control.mjs";
import { deliveryId, deliveryText, deliveryDigest, readDeliveryJson, writeDeliveryJson, deliveryFile } from "./delivery-evidence.mjs";
import { planTeamWorkspace, verifyTeamWorkspacePlan, inspectTeamWorkspace } from "./team-workspace.mjs";
import { verificationDecision } from "./verification.mjs";
import { redactSensitive } from "./action-gateway.mjs";

function command(root, executable, args) {
  const result = spawnSync(executable, args, { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024, shell: false });
  if (result.error || result.status !== 0) throw new Error(redactSensitive(`${executable} failed: ${result.error?.message ?? result.stderr ?? result.status}`).slice(0, 2000));
  return result.stdout.trim();
}
const git = (root, args) => command(root, "git", args);
function repository(value) { if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value ?? "")) throw new Error("repository must be owner/name"); return value; }
function relative(value) { if (typeof value !== "string" || !value || path.isAbsolute(value) || value.includes("\\") || value.split("/").some((part) => !part || part === "." || part === "..") || value.includes("\0") || [".git", ".ai-agent-kit"].some((reserved) => value === reserved || value.startsWith(`${reserved}/`))) throw new Error("unit paths must be canonical repository-relative files or directories"); return value; }
function overlap(a, b) { return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`); }
function states(events, taskId) { return [...new Map(events.filter((event) => event.type === "delivery.unit" && (!taskId || event.unit.task_id === taskId)).map((event) => [`${event.unit.task_id}/${event.unit.id}`, event.unit])).values()]; }
function latest(target, taskId) { return states(controlEvents(target, "delivery.unit"), taskId); }
function requirementSnapshot(task) { const route = task.workflow_routing; return { goal: task.goal, acceptance: task.acceptance_criteria, plan: task.plan, context: task.context, capability_hash: task.capability_hash, workflow_scope: route ? { target: route.target, scope: route.scope, task_intent: route.task_intent, workflow: route.workflow } : null }; }
function canonicalExistingAncestor(value) { const resolved = path.resolve(value); let ancestor = resolved; while (!fs.existsSync(ancestor) && path.dirname(ancestor) !== ancestor) ancestor = path.dirname(ancestor); return path.resolve(fs.realpathSync.native(ancestor), path.relative(ancestor, resolved)); }
function relocateRouting(route, repositoryRoot, worktreeRoot) {
  if (!route) return undefined;
  const moved = structuredClone(route);
  for (const key of ["target", "workspace_root"]) {
    if (route[key] == null) continue;
    const rel = path.relative(canonicalExistingAncestor(repositoryRoot), canonicalExistingAncestor(route[key]));
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Saved routing target/workspace is outside the delivery repository; resolve scope before preparing a unit");
    moved[key] = path.resolve(worktreeRoot, rel);
  }
  return moved;
}
function unitAt(target, taskId, unitId) { const unit = latest(target, taskId).find((entry) => entry.id === unitId); if (!unit) throw new Error("Unknown delivery unit"); return unit; }
function unitState(target, taskId, unitId, update) { return controlMutation(target, (events, append) => { const unit = states(events, taskId).find((entry) => entry.id === unitId); if (!unit) throw new Error("Unknown delivery unit"); const next = { ...unit, ...update }; append("delivery.unit", { task_id: taskId, unit: next }); return next; }); }
function ref(root, value) { if (typeof value !== "string" || !value || value.startsWith("-") || value.includes("\0")) throw new Error("Invalid base ref"); return git(root, ["rev-parse", "--verify", `${value}^{commit}`]); }

export function planDeliveryUnits(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id);
  const task = readDeliveryJson(target, `.ai-agent-kit/runtime/tasks/${taskId}.json`);
  if (!Array.isArray(options.units) || !options.units.length || options.units.length > 40) throw new Error("delivery needs 1–40 coherent units");
  const baseRef = options.base ?? git(target, ["branch", "--show-current"]); const baseCommit = ref(target, baseRef);
  const units = options.units.map((input) => {
    const id = deliveryId(input.id); const files = (input.files ?? []).map(relative);
    if (!files.length) throw new Error("unit must declare expected files/contracts");
    const dependencies = (input.dependencies ?? []).map(deliveryId);
    if (!Array.isArray(input.acceptance) || !input.acceptance.length || !Array.isArray(input.verification) || !input.verification.length) throw new Error("unit requires acceptance and verification plan");
    const unit = { id, task_id: taskId, verification_task_id: deliveryId(`${taskId}-${id}`), issue: input.issue ?? null, purpose: deliveryText(input.purpose, "unit purpose"), scope: deliveryText(input.scope, "unit scope"), files, contracts: (input.contracts ?? []).map((value) => deliveryText(value, "contract")), dependencies, acceptance: input.acceptance.map((value) => deliveryText(value, "acceptance")), verification: input.verification.map((value) => deliveryText(value, "verification")), risk: deliveryText(input.risk, "unit risk"), recovery: deliveryText(input.recovery, "unit recovery"), size_budget: { changed_lines: input.size_budget?.changed_lines ?? 400, changed_files: input.size_budget?.changed_files ?? 12 }, size_exception: input.size_exception ?? null, base_ref: input.base ?? baseRef, base_commit: ref(target, input.base ?? baseRef), branch: input.branch ?? `hunpeolabs/${taskId}-${id}`, status: "PLANNED", worktree: null, pr: null, created_at: new Date().toISOString(), requirement_hash: deliveryDigest(requirementSnapshot(task)) };
    if (git(target, ["check-ref-format", "--branch", unit.branch]) !== unit.branch || unit.branch.startsWith("-")) throw new Error("Invalid unit branch");
    if (dependencies.length > 1) throw new Error("Use a sequential integration unit for multiple parents; a unit has one explicit stacked base");
    return unit;
  });
  if (new Set(units.map((unit) => unit.id)).size !== units.length) throw new Error("Duplicate unit id");
  const visiting = new Set(); const visited = new Set();
  function visit(unit) { if (visiting.has(unit.id)) throw new Error("Dependency cycle"); if (visited.has(unit.id)) return; visiting.add(unit.id); for (const dep of unit.dependencies) { const parent = units.find((entry) => entry.id === dep); if (!parent) throw new Error(`Missing dependency ${dep}`); visit(parent); } visiting.delete(unit.id); visited.add(unit.id); }
  units.forEach(visit);
  const depends = (unit, id) => unit.dependencies.some((dep) => dep === id || depends(units.find((entry) => entry.id === dep), id));
  for (const unit of units) for (const other of units) if (unit.id !== other.id && unit.files.some((file) => other.files.some((entry) => overlap(file, entry))) && !depends(unit, other.id) && !depends(other, unit.id)) throw new Error(`Overlapping independent write owners: ${unit.id}, ${other.id}`);
  return controlMutation(target, (events, append) => {
    const existing = states(events, taskId);
    if (existing.length) { if (deliveryDigest(existing.map(({ status, worktree, pr, created_at, ...unit }) => unit)) === deliveryDigest(units.map(({ status, worktree, pr, created_at, ...unit }) => unit))) return { status: "PLANNED", task_id: taskId, units: existing }; throw new Error("Task already has a delivery plan; preserve stable unit IDs and inspect before changing scope"); }
    for (const unit of units) append("delivery.unit", { task_id: taskId, unit });
    return { schema_version: 1, status: "PLANNED", task_id: taskId, base_commit: baseCommit, units };
  });
}

function baseState(target, unit) {
  if (unit.dependencies.length) {
    const parent = unitAt(target, unit.task_id, unit.dependencies[0]);
    if (!parent.worktree) throw new Error("Prepare and verify the parent unit before its dependent unit");
    const report = verificationDecision({ target: parent.worktree, id: parent.verification_task_id });
    if (report.status !== "PASSED" || git(parent.worktree, ["status", "--porcelain"])) throw new Error("Parent unit needs a clean verified candidate before dependent work");
    return { base_ref: parent.branch, base_commit: ref(parent.worktree, "HEAD") };
  }
  if (ref(target, unit.base_ref) !== unit.base_commit) throw new Error("Declared base changed; unit evidence is stale. Replan/rebase explicitly.");
  return { base_ref: unit.base_ref, base_commit: unit.base_commit };
}
export function provisionDeliveryUnit(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id); const unitId = deliveryId(options.unitId);
  // The same SQLite write transaction arbitrates ownership across processes/worktrees.
  return controlMutation(target, (events, append) => {
    const unit = states(events, taskId).find((entry) => entry.id === unitId); if (!unit) throw new Error("Unknown delivery unit");
    if (unit.worktree) return { status: "BRANCH_CREATED", unit, applied: false };
    const all = states(events);
    for (const active of all.filter((entry) => entry.worktree && !["MERGED", "CLOSED"].includes(entry.status))) {
      if (active.task_id === taskId && unit.dependencies.includes(active.id)) continue;
      if (unit.files.some((file) => active.files.some((entry) => overlap(file, entry)))) throw new Error(`Write owner conflict with ${active.task_id}/${active.id}`);
    }
    const base = baseState(target, unit);
    const repositoryRoot = inspectTeamWorkspace({ target }).root;
    const parentTask = readDeliveryJson(target, `.ai-agent-kit/runtime/tasks/${taskId}.json`);
    relocateRouting(parentTask.workflow_routing, repositoryRoot, repositoryRoot);
    const plan = verifyTeamWorkspacePlan(planTeamWorkspace({ target, taskId, assignmentId: unitId, branch: unit.branch, parentCommit: base.base_commit, worktreeRoot: options.worktreeRoot }));
    // Only an existing worktree with our exact branch/base can reconcile an interrupted creation.
    if (fs.existsSync(plan.worktree_path)) {
      const workspace = inspectTeamWorkspace({ target: plan.worktree_path });
      if (workspace.common_git_dir !== plan.common_git_dir || workspace.branch !== unit.branch || workspace.commit !== base.base_commit || !workspace.clean) throw new Error("Existing worktree is not a safe interrupted creation");
    } else { fs.mkdirSync(path.dirname(plan.worktree_path), { recursive: true }); git(target, ["worktree", "add", "-b", unit.branch, plan.worktree_path, base.base_commit]); }
    const task = readDeliveryJson(target, `.ai-agent-kit/runtime/tasks/${taskId}.json`);
    const childTaskPath = `.ai-agent-kit/runtime/tasks/${unit.verification_task_id}.json`;
    const childTask = { ...task, ...(task.workflow_routing ? { workflow_routing: relocateRouting(task.workflow_routing, repositoryRoot, plan.worktree_path) } : {}), id: unit.verification_task_id, goal: `${task.goal}: ${unit.purpose}`, acceptance_criteria: [...task.acceptance_criteria, ...unit.acceptance], delivery_unit: { task_id: taskId, unit_id: unitId, base_commit: base.base_commit } };
    if (fs.existsSync(path.join(plan.worktree_path, childTaskPath)) && deliveryDigest(readDeliveryJson(plan.worktree_path, childTaskPath)) !== deliveryDigest(childTask)) throw new Error("Existing worktree task is user-owned or has progressed; refusing to overwrite it");
    writeDeliveryJson(plan.worktree_path, childTaskPath, childTask);
    const next = { ...unit, ...base, worktree: plan.worktree_path, workspace_plan_hash: plan.plan_hash, status: "BRANCH_CREATED" };
    append("delivery.unit", { task_id: taskId, unit: next });
    return { schema_version: 1, status: "BRANCH_CREATED", unit: next, applied: true };
  });
}

export function authorizeDelivery(options = {}) {
  if (options.confirm !== true) throw new Error("Scoped delivery authorization requires explicit operator confirmation");
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id);
  const repo = repository(options.repository); const unitIds = (options.unitIds ?? latest(target, taskId).map((unit) => unit.id)).map(deliveryId);
  if (!unitIds.length || unitIds.some((id) => !latest(target, taskId).some((unit) => unit.id === id))) throw new Error("Authorization requires known delivery units");
  const operations = options.operations ?? ["push", "draft-pr"];
  if (!operations.length || operations.some((operation) => !["push", "draft-pr"].includes(operation))) throw new Error("Delivery authority permits only push and draft-pr");
  const authorization = { task_id: taskId, repository: repo, unit_ids: unitIds, operations, expires_at: options.expiresAt ?? new Date(Date.now() + 24 * 3600 * 1000).toISOString(), source: "explicit-operator-scope" };
  if (!(Date.parse(authorization.expires_at) > Date.now()) || Date.parse(authorization.expires_at) > Date.now() + 7 * 24 * 3600 * 1000) throw new Error("Authorization expiry must be within seven days");
  authorization.scope_hash = deliveryDigest(authorization);
  return controlMutation(target, (_, append) => { append("delivery.authorization", authorization); return authorization; });
}
function authority(target, taskId, unitId) { return controlEvents(target, "delivery.authorization").filter((event) => event.task_id === taskId && event.unit_ids.includes(unitId) && Date.parse(event.expires_at) > Date.now()).at(-1); }
function actualRemote(root, expected) {
  const remote = git(root, ["remote", "get-url", "origin"]); const push = git(root, ["remote", "get-url", "--push", "origin"]);
  const parse = (value) => value.match(/^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/)?.[1];
  if (parse(remote) !== expected || parse(push) !== expected) throw new Error("Origin fetch/push repository does not match scoped authorization");
}
export function githubDeliveryProvider({ target, repository: repo }) {
  repository(repo);
  const gh = (args) => command(target, "gh", args);
  return {
    identity: "github-cli",
    reconcile(unit) { actualRemote(target, repo); const values = JSON.parse(gh(["pr", "list", "--repo", repo, "--state", "all", "--head", unit.branch, "--json", "number,url,state,isDraft,body,headRefOid,baseRefName"])); const matching = values.filter((pr) => pr.body?.includes(`<!-- aak-unit:${unit.task_id}/${unit.id} -->`)); if (matching.length > 1) throw new Error("Multiple PRs for stable unit identity; reconcile manually"); return matching[0] ?? null; },
    remoteHead(unit) { actualRemote(target, repo); return git(target, ["ls-remote", "--heads", "origin", `refs/heads/${unit.branch}`]).split(/\s/)[0] || null; },
    push(unit) { actualRemote(target, repo); git(target, ["push", "origin", `refs/heads/${unit.branch}:refs/heads/${unit.branch}`]); },
    createDraft(unit, body) {
      actualRemote(target, repo);
      const relativeFile = `.ai-agent-kit/runtime/delivery/${unit.task_id}-${unit.id}-${crypto.randomUUID()}.md`; const file = deliveryFile(target, relativeFile);
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body, { flag: "wx", mode: 0o600 });
      try { gh(["pr", "create", "--repo", repo, "--draft", "--head", unit.branch, "--base", unit.base_ref, "--title", `feat: ${unit.purpose.slice(0, 60)}`, "--body-file", file]); } finally { fs.unlinkSync(file); }
      return this.reconcile(unit);
    },
    ci(unit, pr) { const result = JSON.parse(gh(["pr", "view", String(pr.number), "--repo", repo, "--json", "statusCheckRollup,headRefOid"])); const checks = result.statusCheckRollup ?? []; const passing = checks.length > 0 && checks.every((check) => check.status === "COMPLETED" ? check.conclusion === "SUCCESS" : check.state === "SUCCESS"); return { status: result.headRefOid === unit.head_commit && passing ? "PASSED" : "PENDING", head_commit: result.headRefOid, checks }; }
  };
}
export function deliveryPrBody(unit, report) {
  return `<!-- aak-unit:${unit.task_id}/${unit.id} -->\n## Summary\n${unit.purpose}\n\n## Behavior and scope\n${unit.scope}\n\n## Acceptance\n${unit.acceptance.map((item) => `- ${item}`).join("\n")}\n\n## Testing\n${unit.verification.map((item) => `- ${item}`).join("\n")}\nCurrent local verification: ${report.status}; input ${report.input_hash ?? "unavailable"}.\n\n## Dependencies\n${unit.dependencies.join(", ") || "Independent unit"}; declared base ${unit.base_ref} (${unit.base_commit}).\n${unit.issue ? `Related to ${unit.issue}. This unit does not close the parent story.` : "No linked issue supplied."}\n\n## Risk and recovery\n${unit.risk}\n${unit.recovery}\n`;
}
function unitFacts(target, unit) {
  if (!unit.worktree) throw new Error("Prepare the unit worktree first");
  const base = baseState(target, unit);
  if (base.base_commit !== unit.base_commit) throw new Error("Dependency changed; rebase and reverify this unit and combined result");
  const parentTask = readDeliveryJson(target, `.ai-agent-kit/runtime/tasks/${unit.task_id}.json`);
  if (deliveryDigest(requirementSnapshot(parentTask)) !== unit.requirement_hash) throw new Error("Parent task requirements changed; reconcile the delivery plan and authorization explicitly");
  const current = inspectTeamWorkspace({ target: unit.worktree });
  if (current.branch !== unit.branch || !current.clean) throw new Error("Unit must be on its own clean branch; unrelated or uncommitted work is never pushed");
  const changed = git(unit.worktree, ["diff", "--name-only", `${unit.base_commit}..HEAD`]).split("\n").filter(Boolean);
  if (changed.some((file) => !unit.files.some((scope) => file === scope || file.startsWith(`${scope}/`)))) throw new Error("Unit contains changes outside its declared ownership scope");
  if (!changed.length) throw new Error("Unit has no committed outcome against its declared base");
  const stat = git(unit.worktree, ["diff", "--numstat", `${unit.base_commit}..HEAD`]).split("\n").filter(Boolean);
  const lines = stat.reduce((sum, line) => { const [a, b] = line.split("\t"); return sum + (Number(a) || 0) + (Number(b) || 0); }, 0);
  return { ...unit, head_commit: current.commit, review_size: { changed_files: changed.length, changed_lines: lines, warning: changed.length > unit.size_budget.changed_files || lines > unit.size_budget.changed_lines, exception: unit.size_exception }, verification_report: verificationDecision({ target: unit.worktree, id: unit.verification_task_id }) };
}
export function inspectDeliveryUnits(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id);
  const integration = controlEvents(target, "delivery.integration").filter((event) => event.task_id === taskId).at(-1);
  let combined = { status: "REQUIRED", next_action: "Verify the integrated/stack-tip candidate after all units; unit checks do not substitute for combined validation." };
  if (integration) { try { const report = verificationDecision({ target: integration.integration_target, id: integration.verification_task_id }); const current = latest(target, taskId).every((unit) => integration.units.some((head) => head.id === unit.id && ref(unit.worktree, "HEAD") === head.head_commit)); combined = { status: current && report.status === "PASSED" && report.input_hash === integration.input_hash ? "PASSED" : "STALE", head_commit: integration.head_commit, input_hash: integration.input_hash }; } catch { combined = { status: "STALE" }; } }
  return { schema_version: 1, task_id: taskId, units: latest(target, taskId).map((unit) => {
    if (!unit.worktree) return unit;
    try { const facts = unitFacts(target, unit); const valid = !unit.evidence_input_hash || facts.verification_report.input_hash === unit.evidence_input_hash; return { ...unit, candidate: facts.head_commit, verification_status: facts.verification_report.status, evidence_current: valid, status: valid ? unit.status : "EVIDENCE_STALE" }; }
    catch (error) { return { ...unit, status: "BLOCKED", blocker: error.message, evidence_current: false }; }
  }), combined_validation: combined };
}
export async function deliverUnit(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id); const unitId = deliveryId(options.unitId);
  const unit = unitFacts(target, unitAt(target, taskId, unitId));
  const authorization = authority(target, taskId, unitId);
  const body = deliveryPrBody(unit, unit.verification_report);
  if (!authorization) return { status: "LOCAL_READY", unit, pr_body: body, remaining_action: "Authorize push/draft-pr for this task, repository and unit before remote delivery.", remote_mutated: false };
  const provider = options.provider ?? githubDeliveryProvider({ target: unit.worktree, repository: authorization.repository });
  // Reserve under the existing cross-process transaction before any network call.
  const lease = crypto.randomUUID();
  controlMutation(target, (events, append) => {
    const claims = events.filter((event) => event.type === "delivery.lease" && event.task_id === taskId && event.unit_id === unitId);
    const last = claims.at(-1); if (last && last.status === "ACTIVE") { try { process.kill(last.pid, 0); throw new Error("Delivery unit has an active write owner"); } catch (error) { if (error.code !== "ESRCH") throw error; } }
    append("delivery.lease", { task_id: taskId, unit_id: unitId, lease, pid: process.pid, status: "ACTIVE" });
  });
  try {
    let pr = await provider.reconcile(unit);
    const current = unitAt(target, taskId, unitId);
    if (!pr && (current.status === "PR_CREATING" || (current.status === "REMOTE_UNCERTAIN" && current.uncertain_operation === "draft-pr"))) return { status: "REMOTE_UNCERTAIN", next_action: "Provider has not confirmed the earlier creation; reconcile again or investigate before creating another PR." };
    let remoteHead = await provider.remoteHead(unit);
    if (remoteHead !== unit.head_commit) {
      if (!authorization.operations.includes("push")) return { status: "AUTHORITY_REQUIRED", operation: "push" };
      unitState(target, taskId, unitId, { status: "PUSHING", head_commit: unit.head_commit });
      await provider.push(unit); remoteHead = await provider.remoteHead(unit);
      if (remoteHead !== unit.head_commit) throw new Error("Provider has not confirmed the pushed commit");
    }
    unitState(target, taskId, unitId, { status: "PUSH_CONFIRMED", pushed_commit: remoteHead });
    if (pr) pr = await provider.reconcile(unit);
    if (!pr) {
      if (!authorization.operations.includes("draft-pr")) return { status: "AUTHORITY_REQUIRED", operation: "draft-pr" };
      unitState(target, taskId, unitId, { status: "PR_CREATING" });
      pr = await provider.createDraft(unit, body);
      if (!pr) throw new Error("Provider did not confirm PR creation");
    }
    if (!Number.isInteger(pr.number) || pr.url !== `https://github.com/${authorization.repository}/pull/${pr.number}` || !["OPEN", "CLOSED", "MERGED"].includes(pr.state) || pr.baseRefName !== unit.base_ref || pr.headRefOid !== unit.head_commit || !pr.body?.includes(`<!-- aak-unit:${taskId}/${unitId} -->`)) throw new Error("Provider PR identity does not match scoped unit");
    unitState(target, taskId, unitId, { status: pr.state === "MERGED" ? "MERGED" : "PR_OPEN", pr: { number: pr.number, url: pr.url, state: pr.state, draft: pr.isDraft } });
    const ci = await provider.ci(unit, pr);
    const latestFacts = unitFacts(target, unitAt(target, taskId, unitId));
    if (latestFacts.head_commit !== unit.head_commit) throw new Error("Candidate changed during remote delivery");
    let status = pr.state === "MERGED" ? "MERGED" : pr.state === "CLOSED" ? "CLOSED" : "CI_PENDING";
    if (status === "CI_PENDING" && ci.status === "PASSED" && ci.head_commit === unit.head_commit && latestFacts.verification_report.status === "PASSED") status = pr.isDraft ? "PR_OPEN" : "MERGE_READY";
    const saved = unitState(target, taskId, unitId, { status, pr: { number: pr.number, url: pr.url, state: pr.state, draft: pr.isDraft }, ci, head_commit: unit.head_commit, evidence_input_hash: latestFacts.verification_report.input_hash });
    return { status, unit: saved, merge_authorized: false, publish_authorized: false, deploy_authorized: false };
  } catch (error) { unitState(target, taskId, unitId, { status: "REMOTE_UNCERTAIN", uncertain_operation: unitAt(target, taskId, unitId).status === "PR_CREATING" ? "draft-pr" : "reconcile-or-push", error: redactSensitive(error.message).slice(0, 2000) }); return { status: "REMOTE_UNCERTAIN", blocker: redactSensitive(error.message), next_action: "Reconcile stable unit identity before any retry; no new PR is assumed." }; }
  finally { controlMutation(target, (_, append) => append("delivery.lease", { task_id: taskId, unit_id: unitId, lease, pid: process.pid, status: "RELEASED" })); }
}

// A combined result is accepted only from a clean worktree containing every
// declared unit head; this never merges branches or treats per-unit tests as an
// integration test. The normal verifier must have executed on this candidate.
export function verifyDeliveryIntegration(options = {}) {
  const target = path.resolve(options.target ?? process.cwd()); const taskId = deliveryId(options.taskId ?? options.id);
  const integrated = path.resolve(options.integrationTarget ?? target); const workspace = inspectTeamWorkspace({ target: integrated });
  if (!sameFilesystemPath(workspace.common_git_dir, inspectTeamWorkspace({ target }).common_git_dir) || !workspace.clean) throw new Error("Combined candidate must be a clean worktree of this repository");
  const units = latest(target, taskId); if (!units.length) throw new Error("No delivery plan");
  const heads = units.map((unit) => { const facts = unitFacts(target, unit); if (facts.verification_report.status !== "PASSED") throw new Error(`Unit ${unit.id} still needs current verified evidence`); git(integrated, ["merge-base", "--is-ancestor", facts.head_commit, "HEAD"]); return { id: unit.id, head_commit: facts.head_commit, input_hash: facts.verification_report.input_hash }; });
  const verificationTask = options.verificationTaskId ?? taskId;
  const report = verificationDecision({ target: integrated, id: verificationTask });
  if (report.status !== "PASSED") return { status: "BLOCKED", blockers: report.blockers, next_action: `Run the full required verification and independent review on ${verificationTask} in the integrated worktree.` };
  const result = { task_id: taskId, status: "PASSED", head_commit: workspace.commit, integration_target: integrated, verification_task_id: verificationTask, input_hash: report.input_hash, units: heads };
  controlMutation(target, (_, append) => append("delivery.integration", result));
  return result;
}
