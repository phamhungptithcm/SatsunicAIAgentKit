import { validateQualityPolicy, inspectQualityEvidence, evaluateConfigurationResult, configurationCoverage } from "./quality-gates.mjs";
import { validateResourcePolicy, evaluateResourceResult } from "./resource-gates.mjs";
import { redactSensitive } from "./action-gateway.mjs";
import crypto from "node:crypto";
import { selectVerificationChecks, VERIFICATION_TIERS, VERIFICATION_RISKS } from "./verification-selection.mjs";
import fs from "node:fs";
import path from "node:path";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryId, deliveryDigest, deliveryInput, deliveryCandidate, deliveryFile, readDeliveryJson, readDeliveryFile, writeDeliveryJson, runDeliveryCheck, verifyExecutionEvidence } from "./delivery-evidence.mjs";
import { inspectFinalReview } from "./final-review.mjs";
import { verifySignedTeamAction } from "./team-control-contract.mjs";
import { withTeamControlStore } from "./team-control-store.mjs";

export const VERIFICATION_POLICY = ".ai/verification.json";
const STATUSES = new Set(["PASSED", "FAILED", "SKIPPED", "UNAVAILABLE", "TOOL_ERROR"]);
export function validateVerificationPolicy(policy) {
  if (policy?.schema_version !== 1 || !Array.isArray(policy.checks) || !policy.checks.length || policy.checks.length > 50) throw new Error("Verification policy needs a non-empty bounded check set.");
  if (typeof policy.review_required !== "boolean") throw new Error("review_required must be explicit.");
  if (policy.runner != null) {
    const runner = policy.runner;
    if (typeof runner.command !== "string" || !runner.command || runner.command.includes("\0") || !Array.isArray(runner.args) || runner.args.length > 100 || runner.args.some((arg) => typeof arg !== "string" || arg.length > 4096 || arg.includes("\0"))) throw new Error("Runner requires a bounded executable/argument array.");
    for (const [key, maximum] of [["max_turns", 9], ["timeout_ms", 600000], ["max_total_ms", 14400000]]) if (!Number.isInteger(runner[key]) || runner[key] < 1 || runner[key] > maximum) throw new Error(`Runner ${key} must be 1-${maximum}.`);
  }
  if (policy.protected_paths != null && (!Array.isArray(policy.protected_paths) || policy.protected_paths.length > 100 || policy.protected_paths.some((p) => typeof p !== "string"))) throw new Error("protected_paths must be a bounded path list.");
  if (policy.decisions != null) {
    const { approvers, slack } = policy.decisions;
    if (!Array.isArray(approvers) || !approvers.length || approvers.length > 100 || approvers.some((principal) => typeof principal !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(principal))) throw new Error("Decision approvers must be an explicit bounded identity list.");
    if (slack && (!/^T[A-Z0-9]+$/.test(slack.team_id ?? "") || !/^[CGD][A-Z0-9]+$/.test(slack.channel_id ?? ""))) throw new Error("Slack workspace and channel ids must be explicit.");
  }
  if (policy.impact_base != null && !/^[a-f0-9]{40,64}$/.test(policy.impact_base)) throw new Error("impact_base must be an immutable commit id.");
  if (policy.release_required != null && typeof policy.release_required !== "boolean") throw new Error("release_required must be a boolean.");
  const ids = new Set();
  for (const check of policy.checks) {
    deliveryId(check.id);
    if (ids.has(check.id)) throw new Error("Duplicate check id.");
    ids.add(check.id);
    if (check.tier != null && !VERIFICATION_TIERS.includes(check.tier)) throw new Error("Invalid verification tier.");
    if (check.max_age_ms != null && (!Number.isInteger(check.max_age_ms) || check.max_age_ms < 1 || check.max_age_ms > 604800000)) throw new Error("Check freshness must be bounded to seven days.");
    if (check.triggers != null) {
      const { paths = [], risks = [] } = check.triggers;
      if (!["runtime", "release"].includes(check.tier) || !Array.isArray(paths) || !Array.isArray(risks) || !paths.length && !risks.length || paths.length > 100 || risks.length > VERIFICATION_RISKS.length || paths.some(p => typeof p !== "string" || !p || p.length > 256 || p.includes("..") || p.startsWith("/") || p.includes("\\")) || risks.some(r => !VERIFICATION_RISKS.includes(r))) throw new Error("Risk triggers require bounded relative paths/known risks on runtime or release checks.");
    }
    if (typeof check.required !== "boolean" || typeof check.commit !== "boolean") throw new Error("Checks must declare required and commit booleans.");
    if (!["test", "static", "typecheck", "build", "security", "review", "ci"].includes(check.kind)) throw new Error("Check evidence kind is invalid.");
    if (!["exit", "json", "ocr", "resource", "cargo-test", "unittest", "pytest", "configuration"].includes(check.parser)) throw new Error("Check parser is invalid.");
    if (check.kind === "ci" && check.parser !== "json") throw new Error("CI checks require candidate-bound JSON.");
    if (typeof check.command !== "string" || !check.command || check.command.includes("\0") || !Array.isArray(check.args) || check.args.some((arg) => typeof arg !== "string" || arg.includes("\0"))) throw new Error("Check command must be an executable and argument array.");
    if (!Number.isInteger(check.timeout_ms) || check.timeout_ms < 1 || check.timeout_ms > (check.tier === "release" ? 3600000 : 600000)) throw new Error("Check timeout must be bounded: ordinary checks 600000 ms; release checks 3600000 ms.");
    if (typeof check.tool_version !== "string" || !check.tool_version.trim()) throw new Error("Check tool_version identity is required.");
    if (check.parser === "ocr" && (!check.provider || !check.model)) throw new Error("OCR needs provider and model identity.");
  }
  if (!policy.checks.some((check) => check.required && check.kind !== "ci" && check.kind !== "review")) throw new Error("At least one required deterministic check is necessary.");
  if (!policy.checks.some((check) => check.required && check.commit)) throw new Error("At least one required commit check is necessary.");
  validateResourcePolicy(policy);
  validateQualityPolicy(policy);
  return policy;
}

function protectedSources(root, policy) {
  const inputs = new Set(["package.json", "package-lock.json", "test", "tests", "scripts", ...(policy.protected_paths ?? [])]);
  for (const check of [...policy.checks, ...(policy.runner ? [policy.runner] : [])]) for (const arg of [check.command, ...check.args]) {
    if (typeof arg === "string" && !arg.startsWith("-") && !/^\.?\/?(?:\.venv|venv)\//.test(arg) && fs.existsSync(path.resolve(root, arg))) {
      const relative = path.relative(root, path.resolve(root, arg)).split(path.sep).join("/");
      if (relative && !relative.startsWith("../") && !path.isAbsolute(relative)) inputs.add(relative);
    }
  }
  const files = {};
  function visit(relative) {
    if (relative.split("/").includes("node_modules")) return; // lockfiles pin dependencies; vendor trees are not authored checks.
    const file = deliveryFile(root, relative);
    if (!fs.existsSync(file)) { files[relative] = null; return; }
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(file).sort()) visit(`${relative}/${entry}`);
    } else files[relative] = readDeliveryFile(root, relative, 16 * 1024 * 1024).sha256;
    if (Object.keys(files).length > 10000) throw new Error("Protected verification inputs exceed file budget.");
  }
  for (const input of inputs) visit(input);
  return files;
}
export function installVerificationPolicy(options) {
  const root = path.resolve(options.target ?? process.cwd());
  const policy = validateVerificationPolicy(readDeliveryJson(root, options.file ?? VERIFICATION_POLICY));
  const sources = protectedSources(root, policy);
  return controlMutation(root, (events, append) => {
    const previous = events.filter((e) => e.type === "verification.policy").at(-1);
    if (previous && (deliveryDigest(previous.policy) !== deliveryDigest(policy) || deliveryDigest(previous.protected_sources) !== deliveryDigest(sources))) throw new Error("Pinned verification policy differs. An operator must approve migration outside candidate execution; bootstrap cannot weaken it.");
    if (!previous) append("verification.policy", { policy, protected_sources: sources, source: options.file ?? VERIFICATION_POLICY });
    return { status: previous ? "UNCHANGED" : "PINNED", policy_hash: deliveryDigest(policy), checks: policy.checks.map((c) => c.id), next: "runtime task create --id TASK --goal <goal> --acceptance <behavior>" };
  });
}
export function loadVerificationPolicy(root) {
  const pinned = controlEvents(root, "verification.policy").at(-1);
  if (!pinned) throw new Error("Verification policy is unavailable. Configure .ai/verification.json and run runtime policy install under operator authority.");
  const policy = validateVerificationPolicy(pinned.policy);
  const current = readDeliveryJson(root, pinned.source);
  if (deliveryDigest(current) !== deliveryDigest(policy)) throw new Error("Verification policy drift: candidate cannot approve changed obligations.");
  if (deliveryDigest(pinned.protected_sources) !== deliveryDigest(protectedSources(root, policy))) throw new Error("Protected verification inputs changed; independent operator approval required.");
  return policy;
}

export function verifyIsolatedPolicy(root, isolated) {
  const pinned = controlEvents(root, "verification.policy").at(-1);
  if (!pinned || deliveryDigest(readDeliveryJson(isolated, pinned.source)) !== deliveryDigest(pinned.policy) || deliveryDigest(protectedSources(isolated, pinned.policy)) !== deliveryDigest(pinned.protected_sources)) throw new Error("Staged verification inputs differ from the pinned baseline.");
}

export function parseVerificationResult(root, check, result, candidateHash) {
  if (result.error?.code === "ENOENT") return { status: "UNAVAILABLE", reason: "Executable is missing." };
  if (result.error || result.signal) return { status: "TOOL_ERROR", reason: result.error?.code ?? result.signal };
  if (check.parser === "pytest") {
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "");
    const counts = [...output.matchAll(/(?:^|[ ,=])(\d+) passed\b/gm)];
    const passed = Number(counts.at(-1)?.[1] ?? 0);
    return { status: result.status === 0 && passed > 0 ? "PASSED" : "FAILED", tests_passed: passed, reason: passed ? null : "No passing pytest cases observed; skipped or empty runs cannot satisfy verification." };
  }
  if (check.parser === "unittest") {
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const count = Number(output.match(/Ran (\d+) tests? in /)?.[1] ?? 0);
    const skipped = Number(output.match(/OK \(skipped=(\d+)\)/)?.[1] ?? 0);
    return { status: result.status === 0 && count > skipped ? "PASSED" : "FAILED", tests_run: count, reason: count > skipped ? null : "No executed Python unittest cases observed." };
  }
  if (check.parser === "cargo-test") {
    const summaries = [...`${result.stdout ?? ""}\n${result.stderr ?? ""}`.matchAll(/test result: ok\. (\d+) passed; (\d+) failed;/g)];
    const passed = summaries.reduce((sum, match) => sum + Number(match[1]), 0);
    return { status: result.status === 0 && passed > 0 && summaries.every(match => Number(match[2]) === 0) ? "PASSED" : "FAILED", tests_passed: passed, reason: passed ? null : "No passing Rust tests observed; compilation or ignored tests alone cannot satisfy verification." };
  }
  if (check.parser === "exit") return { status: result.status === 0 ? "PASSED" : "FAILED" };
  try {
    const value = JSON.parse(String(result.stdout));
    if (check.parser === "configuration") {
      const evaluated = evaluateConfigurationResult(check.configuration_contract, value);
      return result.status === 0 ? evaluated : { ...evaluated, status: "FAILED", reason: "Configuration probe exited unsuccessfully." };
    }
    if (check.parser === "resource") {
      const evaluated = evaluateResourceResult(check.resource_contract, value);
      return result.status === 0 ? evaluated : { ...evaluated, status: "FAILED", reason: "Resource command exited unsuccessfully." };
    }
    if (check.parser === "ocr") {
      if (!Array.isArray(value.comments) || !value.llm || value.llm.provider !== check.provider || value.llm.model !== check.model) throw new Error("OCR comments and resolved provider/model must match the policy.");
      if (value.status === "skipped") return { status: "SKIPPED" };
      if (!["success", "complete"].includes(value.status) || value.warnings?.length) return { status: "TOOL_ERROR", reason: "OCR review was partial, failed, or warned about missing coverage." };
      for (const comment of value.comments) if (typeof comment.path !== "string" || typeof comment.content !== "string") throw new Error("Malformed OCR comment.");
      return { status: result.status === 0 && value.comments.length === 0 ? "PASSED" : "FAILED", findings: value.comments.map((c) => ({ path: c.path, line: c.start_line, summary: redactSensitive(String(c.content).slice(0, 1000)) })), provider: check.provider, model: check.model };
    }
    if (value.schema_version !== 1 || !STATUSES.has(value.status)) throw new Error("Expected schema_version:1 and explicit check status.");
    if (check.kind === "ci" && (value.candidate_hash !== candidateHash || typeof value.run_url !== "string" || !value.run_url.startsWith("https://"))) throw new Error("CI result must match candidate_hash and identify the provider run.");
    return { status: result.status === 0 || value.status !== "PASSED" ? value.status : "FAILED", reason: typeof value.reason === "string" ? redactSensitive(value.reason.slice(0, 1000)) : null, run_url: value.run_url ?? null };
  } catch (error) { if (["resource", "configuration"].includes(check.parser)) return { status: "TOOL_ERROR", reason: redactSensitive(String(error.message).slice(0, 1000)) }; return { status: "TOOL_ERROR", reason: "Malformed or mismatched provider result. Inspect bounded provider diagnostics in the authorized execution environment." }; }
}
function taskSelection(root, policy, tier, id) {
  const task = id ? readDeliveryJson(root, `.ai-agent-kit/runtime/tasks/${deliveryId(id)}.json`) : null;
  const intent = task ? [task.goal, ...(task.acceptance_criteria ?? [])].join(" ") : "";
  const selection = selectVerificationChecks(root, policy, tier, intent);
  if (!id || tier === "fast") return selection;
  const latest = new Map(controlEvents(root, "recovery.issue").map(event => [event.issue.issue_id, event.issue]));
  for (const issue of latest.values()) {
    if (!issue.task_ids.includes(id) || !issue.attempts.some(attempt => attempt.status === "PENDING")) continue;
    for (const check of policy.checks) {
      if (!check.required || issue.reproduction !== JSON.stringify({ command: check.command, args: check.args }) || selection.selected.some(item => item.id === check.id)) continue;
      selection.excluded = selection.excluded.filter(item => item.id !== check.id);
      selection.selected.push({ id: check.id, tier: check.tier ?? "handoff", required: true, reason: "A pending recovery attempt requires actual check execution before reconciliation; scope can widen but cannot invent a pass." });
    }
  }
  return selection;
}
export function verificationSelection(options) {
  const root = path.resolve(options.target ?? process.cwd());
  return taskSelection(root, loadVerificationPolicy(root), options.tier ?? "handoff", options.id);
}
export function runVerification(options) {
  const root = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const policy = loadVerificationPolicy(root);
  const before = deliveryInput(root, id); const candidate = deliveryCandidate(root);
  const tier = options.tier ?? "handoff";
  const selection = taskSelection(root, policy, tier, id);
  const runId = crypto.randomUUID();
  const publish = (type, data) => controlMutation(root, (_, append) => append(type, { task_id: id, run_id: runId, tier, ...data }));
  publish("verification.started", { selected_checks: selection.selected.map(c => c.id), input_hash: before, pid: process.pid, selection });
  const checks = [];
  let expired = false; let executionError = null;
  try {
  for (const check of policy.checks.filter(c => selection.selected.some(item => item.id === c.id))) {
    const remaining = options.deadline == null ? check.timeout_ms : options.deadline - Date.now();
    if (remaining < 1) { expired = true; break; }
    publish("verification.check", { check_id: check.id, status: "RUNNING" });
    options.onProgress?.({ check: check.id, status: "RUNNING" });
    // The wrapper shares the actual runner and receipt contract; only this pinned definition executes.
    const receipt = runDeliveryCheck({ target: root, id, check: check.id, command: check.command, args: check.args, timeoutMs: Math.min(check.timeout_ms, remaining), authorized: true, environment: { AAK_CANDIDATE_HASH: before } });
    publish("verification.check", { check_id: check.id, status: receipt.status, receipt_hash: receipt.receipt_hash });
    options.onProgress?.({ check: check.id, status: receipt.status });
    checks.push({ id: check.id, kind: check.kind, required: check.required, receipt_hash: receipt.receipt_hash, status: receipt.status, tool_version: check.tool_version });
  }
  } catch (error) { executionError = redactSensitive(error.message); }
  const record = { task_id: id, run_id: runId, tier, selection, input_hash: before, candidate, policy_hash: deliveryDigest(policy), checks, expired, execution_error: executionError, finished_at: new Date().toISOString() };
  controlMutation(root, (_, append) => append("verification.run", record));
  const result = verificationDecision({ target: root, id, checksOnly: true, tier });
  if (executionError) { result.status = "BLOCKED"; result.blockers.push(executionError); }
  if (expired) { result.status = "BLOCKED"; result.blockers.push("Verification time budget exhausted."); }
  const executionStatus = !expired && !executionError && (!result.quality_gates?.required_profiles?.length || tier === "fast" || result.quality_gates.evidence?.status === "PASSED" && !result.quality_gates.configuration_blockers?.length) && !result.resource_gates?.profiles.some(profile => profile.status !== "PASSED") && selection.selected.every(selected => checks.some(check => check.id === selected.id && (!selected.required || check.status === "PASSED"))) ? "PASSED" : "BLOCKED";
  result.execution_status = executionStatus;
  publish("verification.finished", { status: result.status, execution_status: executionStatus, selected_checks: selection.selected.map(c => c.id), input_hash: before });
  return result;
}

export function verificationDecision(options, deps = {}) {
  const root = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const blockers = []; let policy; let inputHash; let candidate; let checks = []; let approvals = []; let review = { status: "NOT_RUN" }; let selection = null; let resourceGates = null; let qualityGates = null;
  try {
    policy = loadVerificationPolicy(root); inputHash = deliveryInput(root, id); candidate = deliveryCandidate(root);
    const route = readDeliveryJson(root, `.ai-agent-kit/runtime/tasks/${id}.json`).workflow_routing;
    if (route && (route.status !== "READY" || route.workflow === "clarify")) blockers.push("Workflow routing is unresolved; resolve the saved target/scope decision before completion.");
    if (route?.target && path.resolve(route.target) !== root) blockers.push("Workflow target differs from the verified task root; create or bind the task in its resolved target before execution.");
    if (!options.checksOnly) {
      const runner = controlEvents(root, "runner.state").filter((event) => event.task_id === id).at(-1);
      if (runner && !["READY", "PASSED"].includes(runner.status)) blockers.push(`Managed runner: ${runner.status}`);
    }
    const tier = options.checksOnly ? (options.tier ?? "handoff") : (options.tier === "release" ? "release" : "handoff");
    selection = taskSelection(root, policy, tier, id);
    if (!options.checksOnly) {
      const run = controlEvents(root, "verification.run").filter(e => e.task_id === id && e.input_hash === inputHash && e.policy_hash === deliveryDigest(policy)).at(-1);
      const started = controlEvents(root, "verification.started").filter(e => e.task_id === id && e.input_hash === inputHash).at(-1);
      const finished = controlEvents(root, "verification.finished").filter(e => e.task_id === id && e.run_id === run?.run_id).at(-1);
      // Legacy direct receipts remain valid, but once a pipeline is started its partial,
      // interrupted or expired outcome cannot inherit a previous run's readiness.
      if (policy.checks.some(c => c.tier) || run || started) {
        const covered = run && selection.selected.every(selected => run.checks.some(check => check.id === selected.id && (!selected.required || check.status === "PASSED")));
        if (!run || !finished || (finished.execution_status ?? finished.status) !== "PASSED" || started?.run_id !== run.run_id || run.tier === "fast" || tier === "release" && run.tier !== "release" || !covered) blockers.push(`A successfully finished current ${tier} pipeline run is required; partial, expired or interrupted runs cannot complete a task.`);
      }
    }
    resourceGates = { ...selection.resources, profiles: [] };
    if (tier !== "fast" && resourceGates.status === "ENFORCED") {
      for (const profile of resourceGates.required_profiles) {
        const covering = policy.checks.filter(check => check.required && check.parser === "resource" && check.resource_contract?.profile === profile && selection.selected.some(selected => selected.id === check.id));
        resourceGates.profiles.push({ profile, check_ids: covering.map(check => check.id), status: covering.length ? "PENDING" : "MISSING" });
        if (!covering.length) blockers.push(`Required resource check missing: ${profile}. Add a pinned executable resource contract with project budgets and scenarios; ordinary test success cannot cover this obligation.`);
      }
    }
    const executions = controlEvents(root, "verification.execution").filter((e) => e.task_id === id);
    checks = policy.checks.map((check) => {
      const excluded = selection.excluded.find(c => c.id === check.id);
      if (excluded) return { ...excluded, kind: check.kind, command: { executable: check.command, args: check.args }, receipt_hash: null };
      const evidence = executions.filter((c) => c.check_id === check.id).at(-1);
      let status = "NOT_RUN"; let reason = null; let tool = null; let result = null;
      try {
        if (evidence) {
          const receipt = verifyExecutionEvidence(root, id, evidence.receipt_hash, inputHash, false);
          if (receipt.policy_hash !== deliveryDigest(policy) || receipt.command_hash !== deliveryDigest({ command: check.command, args: check.args })) throw new Error("Check definition changed.");
          if (check.max_age_ms && Date.now() - Date.parse(receipt.finished_at) > check.max_age_ms) throw new Error("Check evidence is stale: freshness budget expired.");
          if (receipt.status === "PASSED") verifyExecutionEvidence(root, id, evidence.receipt_hash, inputHash, true);
          status = receipt.status; tool = receipt.tool; result = receipt.result;
        }
      } catch (error) { status = /stale/.test(error.message) ? "STALE" : "REJECTED"; reason = error.message; }
      if (check.required && status !== "PASSED") blockers.push(`${check.id}: ${status}${reason ? ` (${reason})` : ""}`);
      return { id: check.id, kind: check.kind, required: check.required, status, reason, receipt_hash: evidence?.receipt_hash ?? null, command: { executable: check.command, args: check.args }, tool_version: check.tool_version, tool_identity: tool, result };
    });
    for (const profile of resourceGates.profiles) {
      if (profile.status !== "MISSING") profile.status = profile.check_ids.every(checkId => checks.some(check => check.id === checkId && check.status === "PASSED" && check.result?.resource?.profile === profile.profile)) ? "PASSED" : "BLOCKED";
      if (profile.status === "BLOCKED") blockers.push(`Resource evidence incomplete: ${profile.profile}.`);
    }
    qualityGates = { ...selection.quality };
    if (tier !== "fast" && qualityGates.status === "ENFORCED" && qualityGates.required_profiles.length) {
      qualityGates.evidence = inspectQualityEvidence(root, id, inputHash, qualityGates);
      if (qualityGates.evidence.status !== "PASSED") blockers.push(...qualityGates.evidence.reasons.map(reason => `Reuse/configuration: ${reason}`));
      const configured = checks.filter(check => policy.checks.some(def => def.id === check.id && def.parser === "configuration") && !["DEFERRED", "NOT_APPLICABLE"].includes(check.status));
      qualityGates.configuration_blockers = configurationCoverage(qualityGates.evidence, configured);
      if (qualityGates.required_profiles.includes("configuration") && qualityGates.evidence.status === "PASSED" && !qualityGates.evidence.settings.length) qualityGates.configuration_blockers.push("Configuration inventory cannot be empty for an applicable change.");
      blockers.push(...qualityGates.configuration_blockers);
    }
    if (!options.checksOnly && (policy.review_required || qualityGates?.required_profiles?.length)) {
      review = inspectFinalReview({ target: root, id }, deps);
      if (review.status !== "PASSED" || review.assurance?.status !== "VERIFIED") blockers.push(`Independent review: ${review.status}/${review.assurance?.status ?? "UNAVAILABLE"}`);
      if (qualityGates?.required_profiles?.length) {
        const refs = review.dimensions?.code_quality?.evidence_refs ?? [];
        if (review.dimensions?.code_quality?.status !== "PASSED" || !qualityGates.evidence?.evidence_ref || !refs.includes(qualityGates.evidence.evidence_ref)) blockers.push("Independent code-quality review must cover the current reuse/configuration record.");
        for (const check of checks.filter(check => check.required && check.result?.configuration)) if (!refs.includes(`execution:${check.receipt_hash}`)) blockers.push(`Independent code-quality review must cover configuration receipt ${check.id}.`);
      }
    }
    const events = controlEvents(root, "recovery.issue");
    const latestIssues = new Map(events.map((e) => [e.issue.issue_id, e.issue]));
    for (const issue of latestIssues.values()) if (issue.task_ids.includes(id) && (["RCA_REQUIRED", "ESCALATED"].includes(issue.status) || issue.attempts.some((a) => a.status === "PENDING") || Date.now() - Date.parse(issue.created_at) > 4 * 60 * 60 * 1000)) blockers.push(`Issue ${issue.issue_id}: ${issue.status}`);
    const requests = controlEvents(root, "decision.request").filter((e) => e.task_id === id);
    const resolutions = controlEvents(root, "decision.resolved");
    for (const request of requests.filter((request) => !requests.some((newer) => newer.packet.supersedes === request.request_id))) {
      const resolution = resolutions.find((e) => e.request_hash === request.request_hash);
      approvals.push({ request_id: request.request_id, request_hash: request.request_hash, scope_hash: request.scope_hash, resolution: resolution ? { principal: resolution.principal, choice: resolution.choice, transport: resolution.transport } : null, expires_at: request.expires_at });
      const scopeHash = deliveryDigest(request.packet.scope.map((file) => [file, readDeliveryFile(root, file).sha256]));
      if (!resolution || !request.packet.options.includes(resolution.choice) || request.scope_hash !== scopeHash || Date.parse(request.expires_at) <= Date.now()) blockers.push(`Decision ${request.request_id}: waiting, rejected, stale or expired.`);
    }
  } catch (error) { blockers.push(error.message); }
  return { schema_version: 1, task_id: id, status: blockers.length ? "BLOCKED" : selection?.partial ? "PARTIAL" : "PASSED", tier: selection?.tier ?? null, selection, resource_gates: resourceGates, quality_gates: qualityGates, candidate, input_hash: inputHash, policy_hash: policy ? deliveryDigest(policy) : null, checks, review, approvals, blockers, local_success: checks.some((c) => c.kind !== "ci") && checks.filter((c) => c.required && c.kind !== "ci" && !["DEFERRED", "NOT_APPLICABLE"].includes(c.status)).every((c) => c.status === "PASSED"), ci_success: checks.some((c) => c.kind === "ci") ? checks.filter((c) => c.kind === "ci").every((c) => c.status === "PASSED") : null, limitations: ["Host must protect trusted installation and Git control store from candidate writes.", "Local completion is not merge, publication, deployment, or proof of absence of defects."] };
}
export function assertVerifiedCompletion(options, deps) {
  const report = verificationDecision({ target: options.target, id: options.id, tier: options.tier }, deps);
  if (report.status !== "PASSED") throw new Error(`Completion blocked: ${report.blockers.join("; ")}`);
  return report;
}
export function completeVerifiedTask(options) {
  const report = assertVerifiedCompletion(options);
  // Re-read binding immediately before recording completion. Never commit or publish here.
  if (deliveryInput(path.resolve(options.target ?? process.cwd()), options.id) !== report.input_hash) throw new Error("Candidate changed before completion.");
  controlMutation(options.target, (_, append) => append("verification.completed", { task_id: options.id, input_hash: report.input_hash, policy_hash: report.policy_hash, tier: report.tier }));
  writeDeliveryJson(path.resolve(options.target ?? process.cwd()), `.ai-agent-kit/runtime/reports/${options.id}.json`, report);
  return report;
}

export function proposeVerificationPolicy(options) {
  const root = path.resolve(options.target ?? process.cwd());
  const previous = controlEvents(root, "verification.policy").at(-1);
  if (!previous) throw new Error("Install a baseline policy first.");
  const policy = validateVerificationPolicy(readDeliveryJson(root, options.file ?? VERIFICATION_POLICY));
  return { previous_hash: deliveryDigest({ policy: previous.policy, protected_sources: previous.protected_sources }), policy, protected_sources: protectedSources(root, policy), source: options.file ?? VERIFICATION_POLICY };
}

// Read-only intake evidence: surface protected changes before implementation,
// without installing, migrating or weakening the pinned policy.
export function inspectVerificationBoundary(root) {
  let previous;
  try { previous = controlEvents(root, "verification.policy").at(-1); }
  catch (error) {
    if (!/not a git repository/i.test(error.message)) throw error;
    return { status: "SETUP_REQUIRED", protected_roots: [], changed_paths: [], next_action: "Initialize or select the project Git repository before configuring verification. Routing can continue read-only." };
  }
  if (!previous) return { status: "SETUP_REQUIRED", protected_roots: ["test", "tests", "scripts", "package.json", "package-lock.json"], changed_paths: [], next_action: "Review project checks and configure independent review, then pin the policy before claiming verified completion." };
  const current = protectedSources(root, previous.policy);
  const changed = [...new Set([...Object.keys(current), ...Object.keys(previous.protected_sources)])].filter(file => current[file] !== previous.protected_sources[file]);
  const policyChanged = deliveryDigest(readDeliveryJson(root, previous.source)) !== deliveryDigest(previous.policy);
  return {
    status: changed.length || policyChanged ? "MIGRATION_REQUIRED" : "UNCHANGED",
    protected_roots: ["test", "tests", "scripts", "package.json", "package-lock.json", ...(previous.policy.protected_paths ?? [])],
    changed_paths: [...(policyChanged ? [previous.source] : []), ...changed],
    previous_hash: deliveryDigest({ policy: previous.policy, protected_sources: previous.protected_sources }),
    next_action: "If planned edits touch protected inputs (including new regression tests), prepare the exact policy proposal for the configured independent operator. Preserve the baseline and task history."
  };
}

// Signed operator approval for policy migrations; the writer cannot self-approve.
export function migrateVerificationPolicy(options) {
  const root = path.resolve(options.target ?? process.cwd());
  const policy = validateVerificationPolicy(readDeliveryJson(root, options.file));
  const authorization = readDeliveryJson(root, options.input);
  return withTeamControlStore({ target: root }, (store) => store.database.transaction(() => {
    const previous = store.inspect().events.filter((e) => e.type === "verification.policy").at(-1);
    if (!previous) throw new Error("Install a baseline policy first.");
    const sources = protectedSources(root, policy);
    const payload = { previous_hash: deliveryDigest({ policy: previous.policy, protected_sources: previous.protected_sources }), policy, protected_sources: sources, source: options.file };
    const action = verifySignedTeamAction(authorization, { resolveIdentityKey: (key) => store.getTrustedKey(key), repositoryId: store.location.repository_id, operation: "verification.policy", payloadHash: deliveryDigest(payload) });
    const key = store.getTrustedKey(action.key_id);
    if (!key.roles.includes("operator") || key.roles.includes("implementer") || !key.capabilities.includes("trust.admin")) throw new Error("Independent operator trust.admin authority required.");
    if (action.principal_id === options.actorId || !options.actorId) throw new Error("Independent policy approver must differ from the writer.");
    store.consumeNonce({ keyId: action.key_id, nonce: action.nonce, operation: action.operation, taskId: action.task_id, expiresAt: action.expires_at });
    store.mutate((snapshot) => store.appendEvent(snapshot, "verification.policy", { policy, protected_sources: sources, source: options.file, approved_by: action.principal_id }));
    return { status: "PINNED", policy_hash: deliveryDigest(policy) };
  }).immediate());
}
