import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import test from "node:test";
import { installVerificationPolicy, verificationDecision, runVerification, parseVerificationResult } from "../src/verification.mjs";
import { deliveryInput, deliveryCandidate, deliveryDigest, writeDeliveryJson, runDeliveryCheck, verifyExecutionEvidence } from "../src/delivery-evidence.mjs";
import { recoveryAction, inspectRecovery } from "../src/recovery.mjs";
import { managedCommit } from "../src/managed-commit.mjs";
import { requestDecision, exchangeSlackDecision, resolveLocalDecision, slackTransport } from "../src/decision-transport.mjs";
import { generateTeamSigningKeyPair, createEd25519TeamIdentity, createSignedTeamAction } from "../src/team-control-contract.mjs";
import { withTeamControlStore } from "../src/team-control-store.mjs";
import { resolveRepositoryIdentity } from "../src/memory-contract.mjs";
import { buildFinalTaskReport } from "../src/task-report.mjs";
const cli = path.resolve("bin/ai-agent-kit.mjs");
const id = "FIX-1";
function git(root, args) { return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim(); }
function command(root, args, expected = 0) {
  const r = spawnSync(process.execPath, [cli, ...args, "--target", root], { encoding: "utf8" });
  assert.equal(r.status, expected, r.stderr || r.stdout); return JSON.parse(r.stdout);
}
function fixture(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-verification-"));
  git(root, ["init", "-q"]); git(root, ["config", "core.autocrlf", "false"]); git(root, ["config", "user.name", "Fixture"]); git(root, ["config", "user.email", "fixture@example.invalid"]);
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\nnode_modules/\n");
  fs.writeFileSync(path.join(root, "app.mjs"), "export const sum = (a,b) => a+b;\n");
  fs.writeFileSync(path.join(root, "check.mjs"), "import assert from 'node:assert/strict'; import {sum} from './app.mjs'; assert.equal(sum(2,3),5);\n");
  fs.mkdirSync(path.join(root, ".ai"));
  const policy = { schema_version: 1, review_required: false, checks: [{ id: "tests", kind: "test", required: true, commit: true, parser: "exit", command: process.execPath, args: ["check.mjs"], timeout_ms: 10000, tool_version: process.version }], ...extra };
  writeDeliveryJson(root, ".ai/verification.json", policy);
  git(root, ["add", "."]); git(root, ["commit", "-qm", "fixture"]);
  command(root, ["runtime", "task", "create", "--id", id, "--goal", "Fix addition", "--acceptance", "2+3=5"]);
  installVerificationPolicy({ target: root });
  return { root, policy };
}
function signer(root, principal, roles, capabilities) {
  const key = generateTeamSigningKeyPair({ keyId: `key-${principal}` });
  const issued = new Date(Date.now() - 1000).toISOString();
  const identity = createEd25519TeamIdentity({ schema_version: 1, principal_id: principal, type: "MEMBER", issuer: "fixture", subject: principal, roles, capabilities, issued_at: issued, expires_at: new Date(Date.now() + 3600000).toISOString(), evidence_digest: deliveryDigest({ principal }), authentication: { key_id: key.key_id, nonce: `identity-${principal}` } }, key.private_key_pem);
  withTeamControlStore({ target: root }, (store) => store.putTrustedKey({ key_id: key.key_id, issuer: "fixture", principal_id: principal, public_key_pem: key.public_key_pem, roles, capabilities, max_ttl_seconds: 7200, valid_from: issued }, { administeredBy: "fixture-owner", authorizationEvidenceHash: deliveryDigest({ fixture: principal }) }));
  return { key, identity };
}
function sign(root, payload, who, operation) { return createSignedTeamAction({ privateKeyPem: who.key.private_key_pem, keyId: who.key.key_id, principalId: who.identity.principal_id, repositoryId: resolveRepositoryIdentity({ target: root }).repository_id, taskId: id, operation, payloadHash: deliveryDigest(payload) }); }
function review(root, receipt, author, reviewer) {
  const dimensions = Object.fromEntries(["requirement_match", "security", "code_quality", "failure_paths", "error_handling", "production_readiness", "trade_offs"].map((name) => [name, { status: "PASSED", summary: "Fixture independently reviewed", evidence_refs: [`execution:${receipt}`] }]));
  const record = { schema_version: 2, task_id: id, input_hash: deliveryInput(root, id), status: "PASSED", dimensions, findings: [], residual_risks: ["Fixture only"], limitations: [], author_identity: author.identity, reviewer_identity: reviewer.identity };
  record.reviewer_action = sign(root, record, reviewer, "review.submit");
  writeDeliveryJson(root, ".ai-agent-kit/review.json", record);
  return command(root, ["runtime", "review", "record", "--id", id, "--file", path.join(root, ".ai-agent-kit/review.json")]);
}
test("public CLI completes actual checks and independently signed review without publishing", () => {
  const { root } = fixture({ review_required: true });
  const author = signer(root, "writer", ["implementer"], ["result.publish"]);
  const reviewer = signer(root, "reviewer", ["reviewer"], ["review.submit"]);
  const before = git(root, ["rev-parse", "HEAD"]);
  const result = command(root, ["runtime", "check", "run", "--id", id]);
  command(root, ["runtime", "task", "verify", "--id", id], 1);
  review(root, result.checks[0].receipt_hash, author, reviewer);
  assert.equal(command(root, ["runtime", "task", "complete", "--id", id]).status, "PASSED");
  assert.equal(buildFinalTaskReport({ target: root, id }).verification.status, "PASSED");
  assert.equal(git(root, ["rev-parse", "HEAD"]), before);
  assert.equal(git(root, ["remote"]), "");
  fs.appendFileSync(path.join(root, "app.mjs"), "// new candidate\n");
  command(root, ["runtime", "task", "verify", "--id", id], 1);
});
test("writer cannot authenticate as its own reviewer", () => {
  const { root } = fixture({ review_required: true });
  const writer = signer(root, "writer", ["implementer", "reviewer"], ["result.publish", "review.submit"]);
  const result = runVerification({ target: root, id });
  assert.throws(() => review(root, result.checks[0].receipt_hash, writer, writer));
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
});
for (const [label, script, parser, expected] of [
  ["failure", "process.exit(2)", "exit", "FAILED"],
  ["skip", "console.log(JSON.stringify({schema_version:1,status:'SKIPPED'}))", "json", "SKIPPED"],
  ["malformed", "console.log('{}')", "json", "TOOL_ERROR"],
  ["timeout", "setInterval(()=>{},100)", "exit", "TOOL_ERROR"]
]) test(`required ${label} blocks completion`, () => {
  const check = { id: "tests", kind: "test", required: true, commit: true, parser, command: process.execPath, args: ["-e", script], timeout_ms: label === "timeout" ? 20 : 10000, tool_version: process.version };
  const { root } = fixture({ checks: [check] });
  const result = command(root, ["runtime", "check", "run", "--id", id], 1);
  assert.equal(result.checks[0].status, expected);
  command(root, ["runtime", "task", "verify", "--id", id], 1);
});
test("missing tool and missing CI/provider never become clean", () => {
  const { root } = fixture({ review_required: true, checks: [
    { id: "tests", kind: "test", required: true, commit: true, parser: "exit", command: "aak-no-such-tool", args: [], timeout_ms: 50, tool_version: "missing" },
    { id: "ci", kind: "ci", required: true, commit: false, parser: "json", command: process.execPath, args: ["-e", "console.log('{}')"], timeout_ms: 1000, tool_version: "fixture-v1" }
  ] });
  const result = runVerification({ target: root, id });
  assert.equal(result.checks[0].status, "UNAVAILABLE"); assert.equal(result.checks[1].status, "TOOL_ERROR");
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
});
test("empty requirements and candidate-weakened policy fail closed", () => {
  const { root, policy } = fixture();
  runVerification({ target: root, id });
  writeDeliveryJson(root, ".ai/verification.json", { ...policy, checks: [] });
  assert.throws(() => installVerificationPolicy({ target: root }), /non-empty/);
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
  writeDeliveryJson(root, ".ai/verification.json", { ...policy, review_required: true });
  assert.throws(() => installVerificationPolicy({ target: root }), /Pinned/);
});
test("staged-only drift, relevant untracked files, requirements and in-check mutation invalidate evidence", () => {
  const { root } = fixture();
  runVerification({ target: root, id }); const original = fs.readFileSync(path.join(root, "app.mjs"));
  fs.appendFileSync(path.join(root, "app.mjs"), "// staged\n"); git(root, ["add", "app.mjs"]); fs.writeFileSync(path.join(root, "app.mjs"), original);
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
  runVerification({ target: root, id }); fs.writeFileSync(path.join(root, "new.txt"), "relevant");
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
  runVerification({ target: root, id });
  const file = `.ai-agent-kit/runtime/tasks/${id}.json`; const task = JSON.parse(fs.readFileSync(path.join(root, file))); task.acceptance_criteria.push("new requirement"); writeDeliveryJson(root, file, task);
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
  const receipt = runDeliveryCheck({ target: root, id, check: "mutator", command: process.execPath, args: ["-e", "require('fs').writeFileSync('changed.txt','x')"], authorized: true });
  assert.equal(receipt.status, "STALE");
});
test("fabricated correctly hashed receipt cannot prove execution", () => {
  const { root } = fixture();
  const value = { schema_version: 1, task_id: id, check_id: "tests", input_hash: deliveryInput(root, id), status: "PASSED", evidence_level: "LOCAL_EXECUTED", exit_code: 0, candidate_unchanged: true };
  value.receipt_hash = deliveryDigest(value);
  writeDeliveryJson(root, `.ai-agent-kit/runtime/executions/${id}/${value.receipt_hash}.json`, value);
  assert.throws(() => verifyExecutionEvidence(root, id, value.receipt_hash, value.input_hash), /trusted runner/);
});
test("managed commit checks exact staged tree and preserves unstaged work", () => {
  const { root } = fixture();
  fs.appendFileSync(path.join(root, "app.mjs"), "// staged candidate\n"); git(root, ["add", "app.mjs"]);
  fs.writeFileSync(path.join(root, "app.mjs"), "export const sum = () => -1; // unrelated unstaged work\n");
  const before = fs.readFileSync(path.join(root, "app.mjs"), "utf8");
  const result = managedCommit({ target: root, id, summary: "fix(math): preserve addition" });
  assert.equal(result.status, "COMMITTED");
  assert.equal(git(root, ["rev-parse", "HEAD^{tree}"]), result.staged_tree);
  assert.equal(fs.readFileSync(path.join(root, "app.mjs"), "utf8"), before);
  assert.match(git(root, ["show", "HEAD:app.mjs"]), /staged candidate/);
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
});
test("three failed fixes survive restarts and duplicates; RCA preserves work", () => {
  const { root } = fixture(); const file = ".ai-agent-kit/recovery.json";
  const action = (op, value) => { writeDeliveryJson(root, file, { issue_id: "addition", ...value }); return command(root, ["runtime", "recovery", op, "--id", id, "--file", file]); };
  action("open", { expected: "2+3=5", reproduction: "Run check.mjs" });
  fs.writeFileSync(path.join(root, "unrelated.txt"), "preserve me");
  for (let i = 1; i <= 3; i++) {
    action("begin", { attempt_id: `try-${i}`, hypothesis: `Hypothesis ${i}`, approach: `Alternative ${i}` });
    fs.writeFileSync(path.join(root, "app.mjs"), `export const sum = () => ${i};\n`);
    const receipt = runDeliveryCheck({ target: root, id, check: "tests", command: process.execPath, args: ["check.mjs"], authorized: true });
    action("finish", { attempt_id: `try-${i}`, receipt_hash: receipt.receipt_hash, observation: "Original behavior still fails" });
    action("finish", { attempt_id: `try-${i}`, receipt_hash: receipt.receipt_hash, observation: "Duplicate" });
  }
  assert.equal(inspectRecovery({ target: root, id })[0].status, "RCA_REQUIRED");
  writeDeliveryJson(root, file, { issue_id: "addition", attempt_id: "try-4", hypothesis: "Guess", approach: "Patch again" });
  assert.throws(() => recoveryAction({ target: root, id, action: "begin", file }), /blocked/);
  const solution = (approach) => ({ approach, impact: "Math only", compatibility: "Same API", complexity: "One expression", operations: "None", verification: "check.mjs" });
  action("rca", { expected: "2+3=5", reproduction: "check.mjs assertion", suspected_cause: "Constant return ignores operands", uncertainty: "Other numeric boundaries", revised_approach: "Use arithmetic and verify original regression", regression_check: "tests", disproved: [1,2,3].map((i) => ({ attempt_id: `try-${i}`, evidence: "Constants do not implement addition" })), solutions: [solution("Add operands"), solution("Delegate to arithmetic helper")] });
  assert.equal(inspectRecovery({ target: root, id })[0].status, "ACTIVE");
  assert.equal(fs.readFileSync(path.join(root, "unrelated.txt"), "utf8"), "preserve me");
  assert.equal(inspectRecovery({ target: root, id })[0].attempts.length, 3);
});
test("Slack authenticates workspace and request; unavailable transport stays waiting", async () => {
  const { root } = fixture({ decisions: { approvers: ["UAPPROVER"], slack: { team_id: "TTEAM", channel_id: "CCHANNEL" } } });
  const file = ".ai-agent-kit/decision.json";
  writeDeliveryJson(root, file, { request_id: "contract", problem: "Public behavior needs a decision", evidence: "check.mjs", scope: ["app.mjs"], options: ["keep", "change"], recommended: "keep", consequences: "Compatibility preserved", decision: "Choose public contract", expires_at: new Date(Date.now() + 3600000).toISOString() });
  const request = requestDecision({ target: root, id, file });
  const options = { target: root, id, requestId: "contract", apply: true };
  assert.equal((await exchangeSlackDecision(options, slackTransport({ token: "" }))).status, "WAITING");
  let sends = 0; const ts = `${Math.floor(Date.now()/1000)}.000001`;
  const fake = { authenticate: async () => ({ team_id: "TTEAM" }), send: async () => { sends++; return { channel: "CCHANNEL", ts }; }, replies: async () => ({ messages: [{ user: "ATTACKER", thread_ts: ts, ts: String(Date.now()/1000), text: `DECIDE ${request.nonce} keep` }] }) };
  assert.equal((await exchangeSlackDecision(options, fake)).status, "WAITING");
  fake.replies = async () => ({ messages: [{ user: "UAPPROVER", thread_ts: ts, ts: String(Date.now()/1000), text: `DECIDE ${request.nonce} keep` }] });
  assert.equal((await exchangeSlackDecision(options, fake)).status, "RESOLVED"); assert.equal(sends, 1);
  fs.appendFileSync(path.join(root, "app.mjs"), "// scope changed\n");
  await assert.rejects(() => exchangeSlackDecision(options, fake), /scope changed/);
});
test("local decision requires a trusted signature with current scope", () => {
  const { root } = fixture({ decisions: { approvers: ["owner"] } });
  const owner = signer(root, "owner", ["operator"], ["trust.admin"]);
  writeDeliveryJson(root, ".ai-agent-kit/decision.json", { request_id: "decision", problem: "API impact", evidence: "check.mjs", scope: ["app.mjs"], options: ["keep", "change"], recommended: "keep", consequences: "Compatibility", decision: "Choose", expires_at: new Date(Date.now()+60000).toISOString() });
  const request = requestDecision({ target: root, id, file: ".ai-agent-kit/decision.json" });
  const payload = { request_hash: request.request_hash, scope_hash: request.scope_hash, choice: "keep" };
  const response = { choice: "keep", action: sign(root, payload, owner, "decision.resolve") };
  writeDeliveryJson(root, ".ai-agent-kit/response.json", response);
  assert.equal(resolveLocalDecision({ target: root, id, requestId: "decision", file: ".ai-agent-kit/response.json" }).status, "RESOLVED");
});
test("OCR adapter distinguishes findings, skipped, partial and malformed output", () => {
  const check = { parser: "ocr", provider: "fixture", model: "reviewer" };
  const parse = (value) => parseVerificationResult(".", check, { status: 0, stdout: JSON.stringify(value) }, "candidate");
  const base = { status: "success", llm: { provider: "fixture", model: "reviewer" }, comments: [] };
  assert.equal(parse(base).status, "PASSED");
  assert.equal(parse({ ...base, status: "skipped" }).status, "SKIPPED");
  assert.equal(parse({ ...base, status: "partial" }).status, "TOOL_ERROR");
  assert.equal(parse({ ...base, comments: [{ path: "app.mjs", content: "Incorrect behavior", start_line: 1 }] }).status, "FAILED");
  assert.equal(parse({}).status, "TOOL_ERROR");
});

test("editing check implementation cannot weaken the pinned baseline", () => {
  const { root } = fixture(); runVerification({ target: root, id });
  fs.writeFileSync(path.join(root, "check.mjs"), "// delete all assertions\n");
  assert.throws(() => runVerification({ target: root, id }), /Protected verification inputs/);
  assert.throws(() => installVerificationPolicy({ target: root }), /Pinned/);
  assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
});
test("raw check API cannot bypass the configured result parser", () => {
  const check = { id: "tests", kind: "test", required: true, commit: true, parser: "json", command: process.execPath, args: ["-e", "console.log(JSON.stringify({schema_version:1,status:'FAILED'}))"], timeout_ms: 1000, tool_version: process.version };
  const { root } = fixture({ checks: [check] });
  const receipt = runDeliveryCheck({ target: root, id, check: "tests", command: check.command, args: check.args, authorized: true, resultParser: () => ({ status: "PASSED" }) });
  assert.equal(receipt.status, "FAILED"); assert.equal(verificationDecision({ target: root, id }).status, "BLOCKED");
});
test("custom CI uses candidate binding and stays distinct from local checks", () => {
  const deterministic = { id: "tests", kind: "test", required: true, commit: true, parser: "exit", command: process.execPath, args: ["check.mjs"], timeout_ms: 1000, tool_version: process.version };
  // An offline provider fixture demonstrates parsing/binding, not a live authenticated CI run.
  const ci = { id: "ci", kind: "ci", required: true, commit: false, parser: "json", command: process.execPath, args: ["-e", "console.log(JSON.stringify({schema_version:1,status:'PASSED',candidate_hash:process.env.AAK_CANDIDATE_HASH,run_url:'https://ci.example.invalid/fixture/1'}))"], timeout_ms: 1000, tool_version: "offline-fixture-v1" };
  const { root } = fixture({ checks: [deterministic, ci] });
  const result = runVerification({ target: root, id });
  assert.equal(result.local_success, true); assert.equal(result.ci_success, true);
  assert.equal(parseVerificationResult(root, ci, { status: 0, stdout: JSON.stringify({ schema_version: 1, status: "PASSED", candidate_hash: "wrong", run_url: "https://ci.example.invalid/fixture/1" }) }, "actual").status, "TOOL_ERROR");
});

test("staged test weakening cannot hide behind unchanged working-tree tests", () => {
  const { root } = fixture();
  const original = fs.readFileSync(path.join(root, "check.mjs"));
  fs.writeFileSync(path.join(root, "check.mjs"), "// disabled assertions\n"); git(root, ["add", "check.mjs"]);
  fs.writeFileSync(path.join(root, "check.mjs"), original);
  const before = git(root, ["rev-parse", "HEAD"]);
  assert.throws(() => managedCommit({ target: root, id, summary: "test: attempt weakening" }), /Staged verification inputs/);
  assert.equal(git(root, ["rev-parse", "HEAD"]), before);
});

test("tool retries and unrelated issues do not consume the three-solution counter", () => {
  const check = { id: "tests", kind: "test", required: true, commit: true, parser: "exit", command: "aak-missing-infrastructure", args: [], timeout_ms: 50, tool_version: "unavailable" };
  const { root } = fixture({ checks: [check] }); const file = ".ai-agent-kit/recovery.json";
  const action = (op, value) => { writeDeliveryJson(root, file, { issue_id: "infra", ...value }); return recoveryAction({ target: root, id, action: op, file }); };
  action("open", { expected: "2+3=5", reproduction: "Regression execution" });
  for (let i = 0; i < 12; i++) {
    action("begin", { attempt_id: `infra-${i}`, hypothesis: "Tool may be available", approach: "Run regression" });
    const receipt = runDeliveryCheck({ target: root, id, check: check.id, command: check.command, args: check.args, authorized: true });
    const state = action("finish", { attempt_id: `infra-${i}`, receipt_hash: receipt.receipt_hash, observation: "Executable unavailable" });
    assert.equal(state.status, i < 11 ? "ACTIVE" : "ESCALATED"); assert.equal(state.tool_retries, i+1);
  }
  action("open", { issue_id: "other", expected: "Other issue", reproduction: "Different reproduction" });
  const issues = inspectRecovery({ target: root, id });
  assert.equal(issues.find((i) => i.issue_id === "other").attempts.length, 0);
  assert.equal(issues.find((i) => i.issue_id === "infra").attempts.length, 12);
});

test("decision policy rejects substring approvers and Slack rejects wrong workspace, stale and replayed responses", async () => {
  assert.throws(() => fixture({ decisions: { approvers: "UAPPROVER" } }), /identity list/);
  const { root } = fixture({ decisions: { approvers: ["UAPPROVER"], slack: { team_id: "TTEAM", channel_id: "CCHANNEL" } } });
  const packet = { request_id: "scope", problem: "Public change", evidence: "check.mjs", scope: ["app.mjs"], options: ["keep", "change"], recommended: "keep", consequences: "Contract impact", decision: "Choose contract", expires_at: new Date(Date.now()+60000).toISOString() };
  writeDeliveryJson(root, ".ai-agent-kit/decision.json", packet);
  const request = requestDecision({ target: root, id, file: ".ai-agent-kit/decision.json" });
  const options = { target: root, id, requestId: "scope", apply: true };
  // Slack timestamps retain a fractional part even at an exact second.
  let sends = 0; const ts = (Date.now()/1000).toFixed(6); const replyTs = ((Date.now()+1)/1000).toFixed(6);
  const fake = { authenticate: async () => ({ team_id: "TWRONG" }), send: async () => { sends++; return { channel: "CCHANNEL", ts }; }, replies: async () => ({ messages: [] }) };
  assert.equal((await exchangeSlackDecision(options, fake)).status, "WAITING"); assert.equal(sends, 0);
  fake.authenticate = async () => ({ team_id: "TTEAM" });
  fake.replies = async () => ({ messages: [{ user: "UAPPROVER", thread_ts: ts, ts: "1.000001", text: `DECIDE ${request.nonce} keep` }] });
  assert.equal((await exchangeSlackDecision(options, fake)).status, "WAITING");
  fake.replies = async () => ({ messages: [{ user: "UAPPROVER", thread_ts: ts, ts: replyTs, text: `DECIDE ${request.nonce} keep` }] });
  const accepted = await exchangeSlackDecision(options, fake);
  assert.equal(accepted.status, "RESOLVED", JSON.stringify(accepted));
  assert.equal((await exchangeSlackDecision(options, fake)).status, "RESOLVED"); assert.equal(sends, 1);
  fs.writeFileSync(path.join(root, "unrelated.md"), "Independent edit");
  assert.equal((await exchangeSlackDecision(options, fake)).status, "RESOLVED");
  fake.replies = async () => ({ messages: [{ user: "UAPPROVER", thread_ts: ts, ts: String(Date.now()/1000), text: `DECIDE ${request.nonce} change` }] });
  assert.equal((await exchangeSlackDecision(options, fake)).status, "WAITING");
});

test("rechecking an unchanged failing patch is not three substantive fixes", () => {
  const { root } = fixture(); const file = ".ai-agent-kit/recovery.json";
  const action = (op, value) => { writeDeliveryJson(root, file, { issue_id: "repeat", ...value }); return recoveryAction({ target: root, id, action: op, file }); };
  action("open", { expected: "2+3=5", reproduction: "check.mjs" });
  fs.writeFileSync(path.join(root, "app.mjs"), "export const sum = () => 0;\n");
  for (let i = 0; i < 3; i++) {
    action("begin", { attempt_id: `repeat-${i}`, hypothesis: "Repeat validation", approach: "No patch" });
    const receipt = runDeliveryCheck({ target: root, id, check: "tests", command: process.execPath, args: ["check.mjs"], authorized: true });
    const state = action("finish", { attempt_id: `repeat-${i}`, receipt_hash: receipt.receipt_hash, observation: "Same patch failed" });
    assert.equal(state.status, "ACTIVE"); assert.equal(state.attempts.at(-1).status, "NO_CHANGE");
  }
});


test("npm verification runs through the public receipt interface", () => {
  const { root } = fixture();
  const result = runDeliveryCheck({ target: root, id, check: "npm-version", command: "npm", args: ["--version"], authorized: true });
  assert.equal(result.status, "PASSED", JSON.stringify(result));
  assert.ok(result.tool?.sha256, "the executed npm tool is fingerprinted");
  if (process.platform === "win32") assert.ok(result.tool.runtime?.sha256, "the Node interpreter is fingerprinted too");
});
