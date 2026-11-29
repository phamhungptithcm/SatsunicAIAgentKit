import path from "node:path";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryId, deliveryText, deliveryDigest, deliveryInput, deliveryCandidate, deliveryScopeSnapshot, verifyExecutionEvidence, readDeliveryJson } from "./delivery-evidence.mjs";
import { loadVerificationPolicy } from "./verification.mjs";

const MAX_ATTEMPTS = 9;
const MAX_TOOL_RETRIES = 12;
const MAX_AGE_MS = 4 * 60 * 60 * 1000;
export function inspectRecovery(options) {
  const issues = new Map(controlEvents(options.target, "recovery.issue").map((event) => [event.issue.issue_id, event.issue]));
  return [...issues.values()].filter((issue) => options.issueId ? issue.issue_id === options.issueId : issue.task_ids.includes(options.id));
}
export function recoveryBlockers(options) {
  return inspectRecovery(options).filter((issue) => ["RCA_REQUIRED", "ESCALATED"].includes(issue.status) || Date.now() - Date.parse(issue.created_at) > MAX_AGE_MS).map((issue) => `${issue.issue_id}: ${issue.status === "ACTIVE" ? "ESCALATED" : issue.status}`);
}
export function recoveryAction(options) {
  return applyRecoveryAction(options, readDeliveryJson(path.resolve(options.target ?? process.cwd()), options.file));
}
export function applyRecoveryAction(options, input) {
  const root = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const issueId = deliveryId(input.issue_id);
  const now = new Date().toISOString();
  return controlMutation(root, (events, append) => {
    const states = events.filter((e) => e.type === "recovery.issue");
    let issue = structuredClone(states.filter((e) => e.issue.issue_id === issueId).at(-1)?.issue);
    if (options.action === "open") {
      const expected = deliveryText(input.expected, "Expected behavior"); const reproduction = deliveryText(input.reproduction, "Original reproduction");
      const fingerprint = deliveryDigest({ expected: expected.toLowerCase().replace(/\s+/g, " "), reproduction });
      const same = states.filter((e) => e.issue.fingerprint === fingerprint).at(-1)?.issue;
      if (same) issue = structuredClone(same);
      if (issue && issue.fingerprint !== fingerprint) throw new Error("Issue identity cannot be reused for a different failure.");
      issue ??= { issue_id: issueId, fingerprint, expected, reproduction, created_at: now, task_ids: [], attempts: [], rcas: [], tool_retries: 0, non_solution_retries: 0, status: "ACTIVE" };
      if (!issue.task_ids.includes(id)) issue.task_ids.push(id);
    } else {
      if (!issue || !issue.task_ids.includes(id)) throw new Error("Open the existing issue for this task before recording recovery.");
      if (Date.now() - Date.parse(issue.created_at) > MAX_AGE_MS) issue.status = "ESCALATED";
      if (options.action === "begin") {
        const attemptId = deliveryId(input.attempt_id);
        if (issue.attempts.some((a) => a.attempt_id === attemptId)) return issue;
        if (issue.status !== "ACTIVE" || issue.attempts.some((a) => a.status === "PENDING")) throw new Error(`Further implementation blocked: ${issue.status}; finish pending attempt or record RCA/revised approach.`);
        if (issue.attempts.filter((a) => !["TOOL_ERROR", "UNAVAILABLE", "SKIPPED", "NO_CHANGE"].includes(a.status)).length >= MAX_ATTEMPTS) issue.status = "ESCALATED";
        else issue.attempts.push({ attempt_id: attemptId, hypothesis: deliveryText(input.hypothesis, "Attempt hypothesis"), approach: deliveryText(input.approach, "Attempt approach"), candidate: deliveryCandidate(root), content_hash: options.initialContentHash ?? deliveryDigest(deliveryScopeSnapshot(root)), started_at: now, status: "PENDING" });
      } else if (options.action === "finish") {
        const attempt = issue.attempts.find((a) => a.attempt_id === input.attempt_id);
        if (!attempt) throw new Error("Unknown attempt.");
        if (attempt.receipt_hash === input.receipt_hash) return issue;
        if (attempt.status !== "PENDING") throw new Error("Attempt already finished; recurrent regression needs a new attempt linked to this issue.");
        const receipt = verifyExecutionEvidence(root, id, input.receipt_hash, deliveryInput(root, id), false);
        const policy = loadVerificationPolicy(root);
        if (receipt.policy_hash !== deliveryDigest(policy) || !policy.checks.some((check) => check.id === receipt.check_id && check.required && receipt.command_hash === deliveryDigest({ command: check.command, args: check.args }))) throw new Error("Attempt needs a required validation check.");
        attempt.receipt_hash = input.receipt_hash; attempt.candidate = deliveryCandidate(root); attempt.observed_failure = deliveryText(input.observation, "Observed result"); attempt.finished_at = now;
        attempt.status = receipt.status;
        const contentHash = deliveryDigest(deliveryScopeSnapshot(root));
        if (receipt.status === "FAILED" && attempt.content_hash === contentHash) {
          const regressed = issue.attempts.find((prior) => prior.status === "PASSED" && prior.validated_content_hash === contentHash && !issue.attempts.some((a) => a.regression_of === prior.attempt_id));
          if (regressed) attempt.regression_of = regressed.attempt_id;
          else { attempt.status = "NO_CHANGE"; issue.non_solution_retries = (issue.non_solution_retries ?? 0) + 1; }
        }
        attempt.validated_content_hash = contentHash;
        if (["TOOL_ERROR", "UNAVAILABLE", "SKIPPED"].includes(receipt.status)) issue.tool_retries++;
        const lastRca = issue.rcas.at(-1)?.attempt_count ?? 0;
        const failures = issue.attempts.slice(lastRca).filter((a) => a.status === "FAILED").length;
        if (failures >= 3) issue.status = "RCA_REQUIRED";
        if (issue.attempts.filter((a) => !["TOOL_ERROR", "UNAVAILABLE", "SKIPPED", "NO_CHANGE"].includes(a.status)).length >= MAX_ATTEMPTS || issue.tool_retries >= MAX_TOOL_RETRIES || issue.non_solution_retries >= MAX_TOOL_RETRIES) issue.status = "ESCALATED";
      } else if (options.action === "rca") {
        if (issue.status !== "RCA_REQUIRED") throw new Error(`RCA cannot resume ${issue.status}. Escalate exhausted budgets to a human.`);
        for (const field of ["expected", "reproduction", "suspected_cause", "uncertainty", "revised_approach"]) deliveryText(input[field], `RCA ${field}`);
        if (input.expected !== issue.expected) throw new Error("RCA must preserve the original expected behavior.");
        const failed = issue.attempts.filter((a) => a.status === "FAILED");
        if (!Array.isArray(input.disproved) || failed.some((a) => !input.disproved.some((d) => d.attempt_id === a.attempt_id && typeof d.evidence === "string" && d.evidence.trim()))) throw new Error("RCA must explain what each failed attempt disproved.");
        if (!Array.isArray(input.solutions) || !input.solutions.length || input.solutions.length > 5) throw new Error("RCA needs solution comparison.");
        if (input.solutions.length < 2) deliveryText(input.only_viable_reason, "Why only one solution is viable");
        for (const solution of input.solutions) for (const field of ["approach", "impact", "compatibility", "complexity", "operations", "verification"]) deliveryText(solution[field], `Solution ${field}`);
        if (!loadVerificationPolicy(root).checks.some((check) => check.id === input.regression_check && check.required)) throw new Error("Revised approach needs a required regression check for the original failure.");
        issue.rcas.push({ ...input, recorded_at: now, attempt_count: issue.attempts.length }); issue.status = "ACTIVE";
      } else throw new Error("Recovery action must be open, begin, finish or rca.");
    }
    append("recovery.issue", { task_id: id, issue });
    return issue;
  });
}
