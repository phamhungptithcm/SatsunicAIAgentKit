import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { Readable } from "node:stream";
import { startChatSession, inspectChatSession, bindChatTask, assertChatTaskAccess, updateChatSession, resolveChatTask, chatSessionFromEnvironment } from "../src/chat-session.mjs";
import { runChatLifecycle, runChatStop, stopHookOutput, readHookEvent } from "../src/chat-hooks.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, proposeVerificationPolicy, migrateVerificationPolicy, loadVerificationPolicy } from "../src/verification.mjs";
import { controlEvents } from "../src/managed-control.mjs";
import { deliveryDigest, writeDeliveryJson } from "../src/delivery-evidence.mjs";
import { generateTeamSigningKeyPair, createSignedTeamAction } from "../src/team-control-contract.mjs";
import { withTeamControlStore } from "../src/team-control-store.mjs";
import { resolveRepositoryIdentity } from "../src/memory-contract.mjs";

const source = path.resolve(".");
function fixture(t, review = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-chat-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.mkdirSync(path.join(root, ".ai/scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\nnode_modules/\n");
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs';fs.appendFileSync('.ai-agent-kit/checks.log','ran\\n');if(fs.readFileSync('app.txt','utf8')!=='fixed')process.exit(1);\n");
  for (const file of ["chat_session.mjs", "final_task_report.mjs", "governed_action_gateway.mjs"]) fs.copyFileSync(path.join(source, "assets/enterprise-ai-agent-os/.ai/scripts", file), path.join(root, ".ai/scripts", file));
  fs.mkdirSync(path.join(root, "node_modules/@hunpeolabs"), { recursive: true });
  fs.symlinkSync(source, path.join(root, "node_modules/@hunpeolabs/ai-agent-kit"), "dir");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: review, checks: [{ id: "regression", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  installVerificationPolicy({ target: root });
  return root;
}
function session(root, adapter = "codex", sessionId = "chat-1") { return startChatSession({ target: root, adapter, sessionId }); }
function task(root, current, id = "FIX") {
  createTask({ target: root, id, goal: "Fix value", acceptanceCriteria: ["value equals fixed"], orchestrate: false });
  return bindChatTask({ target: root, id, session: current });
}
function stop(root, current, extra = {}) { return runChatStop({ target: root, adapter: current.adapter, event: { session_id: current.session_id, cwd: root, ...extra }, env: {} }); }
function hook(root, file, event, extra = {}) {
  const env = { ...process.env, AI_AGENT_KIT_ADAPTER: "codex", ...extra };
  delete env.AI_AGENT_KIT_TASK_ID;
  const result = spawnSync(process.execPath, [`.ai/scripts/${file}.mjs`], { cwd: root, env, input: JSON.stringify({ cwd: root, ...event }), encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("F05/F06: interleaved tools reuse fresh evidence and concurrent status stays read-only", t => {
  const root = fixture(t), current = task(root, session(root));
  assert.equal(stop(root, current).status, "PASSED");
  const output = hook(root, "governed_action_gateway", { session_id: current.session_id, tool_name: "Bash", tool_input: { command: "git status --short" } });
  assert.equal(output.hookSpecificOutput.permissionDecision, "deny");
  assert.match(output.hookSpecificOutput.permissionDecisionReason, /bounded read-only/);
  const safeStatus = "git --no-pager --no-optional-locks -c core.fsmonitor=false -c status.submoduleSummary=false status --ignore-submodules=all --short";
  assert.deepEqual(hook(root, "governed_action_gateway", { session_id: current.session_id, tool_name: "Bash", tool_input: { command: safeStatus } }), {});
  assert.equal(stop(root, current).status, "PASSED");
  // Even a non-classified tool that reactivates the session must not invalidate
  // the actual candidate/requirements/policy-bound verification evidence.
  assert.deepEqual(hook(root, "governed_action_gateway", { session_id: current.session_id, tool_name: "Bash", tool_input: { command: "node --version" } }), {});
  assert.equal(stop(root, current).status, "PASSED");
  assert.equal(controlEvents(root, "runner.turn").length, 1);
  bindChatTask({ target: root, id: "FIX", session: current });
  const reviewer = session(root, "codex", "reviewer");
  const read = hook(root, "governed_action_gateway", { session_id: reviewer.session_id, tool_name: "Bash", tool_input: { command: safeStatus } });
  assert.deepEqual(read, {});
  const write = hook(root, "governed_action_gateway", { session_id: reviewer.session_id, tool_name: "Bash", tool_input: { command: "touch new-file" } });
  assert.equal(write.hookSpecificOutput.permissionDecision, "deny");
  fs.writeFileSync(path.join(root, "app.txt"), "broken");
  assert.notEqual(stop(root, current).status, "PASSED");
  assert.equal(controlEvents(root, "runner.turn").length, 2);
});

for (const adapter of ["codex", "claude"]) {
  test(`S01 ${adapter}: help has no engineering task, no worker, no checks`, t => {
    const root = fixture(t), current = session(root, adapter);
    assert.equal(stop(root, current).status, "NO_TASK");
    assert.equal(controlEvents(root, "runner.turn").length, 0);
    assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/runtime/tasks")), false);
  });
  test(`S02 ${adapter}: real Stop executes checks and saves completion; duplicate Stop is free`, t => {
    const root = fixture(t), current = task(root, session(root, adapter));
    assert.equal(stop(root, current).status, "PASSED");
    assert.equal(stop(root, current).status, "PASSED");
    assert.equal(controlEvents(root, "runner.turn").length, 1);
    assert.equal(controlEvents(root, "verification.completed").length, 1);
  });
}
test("S03: two chats cannot bind the same task or run two writers in one workspace", t => {
  const root = fixture(t), a = task(root, session(root)), b = session(root, "codex", "chat-2");
  assert.throws(() => bindChatTask({ target: root, id: "FIX", session: b }), /another conversation/);
  assert.throws(() => assertChatTaskAccess({ target: root, id: "NEW", session: b }), /owns this workspace/);
  assert.equal(stop(root, b).status, "NO_TASK");
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: a.session_id }).task_id, "FIX");
});
test("S04: resume and compaction retain binding; fork starts without borrowing a task", t => {
  const root = fixture(t), a = task(root, session(root));
  assert.equal(session(root).task_id, a.task_id);
  assert.equal(session(root, "codex", "fork-1").task_id, null);
});
test("S05: environment conflicts and unknown sessions never select latest task", t => {
  const root = fixture(t); task(root, session(root));
  assert.throws(() => resolveChatTask({ target: root, adapter: "codex", event: { session_id: "chat-1" }, legacyId: "OTHER" }), /conflicts/);
  assert.throws(() => resolveChatTask({ target: root, adapter: "codex", event: { session_id: "unknown" } }), /did not register/);
  assert.throws(() => session(root, "other"), /Unsupported/);
  assert.throws(() => session(root, "codex", "a\nexport BAD=1"), /Invalid/);
});
test("S06: same session ID in separate repositories cannot borrow state", t => {
  const first = fixture(t), second = fixture(t); task(first, session(first));
  assert.equal(session(second).task_id, null);
  assert.throws(() => resolveChatTask({ target: second, adapter: "codex", event: { cwd: first, session_id: "chat-1" } }), /workspace differs/);
});
test("S07: interruption preserves task and budgets, explicit resume restores it", t => {
  const root = fixture(t), current = task(root, session(root));
  updateChatSession({ target: root, adapter: "codex", sessionId: "chat-1", action: "interrupt" });
  assert.equal(stop(root, current).status, "BLOCKED");
  assert.equal(controlEvents(root, "runner.turn").length, 0);
  bindChatTask({ target: root, id: "FIX", session: current });
  assert.equal(stop(root, current).status, "PASSED");
});
test("S08: changed candidate invalidates completion and runs fresh checks", t => {
  const root = fixture(t), current = task(root, session(root));
  assert.equal(stop(root, current).status, "PASSED");
  fs.writeFileSync(path.join(root, "app.txt"), "broken");
  assert.equal(stop(root, current).status, "BLOCKED");
  assert.equal(controlEvents(root, "runner.turn").length, 2);
});
test("S09: missing review stops the conversation without a retry or fake completion", t => {
  const root = fixture(t, true), current = task(root, session(root));
  const result = stop(root, current);
  assert.equal(result.status, "BLOCKED");
  assert.equal(stopHookOutput(result).continue, false);
  stop(root, current, { stop_hook_active: true });
  assert.equal(controlEvents(root, "runner.turn").length, 1);
  assert.equal(controlEvents(root, "verification.completed").length, 0);
});
test("S10: failed checks allow one repair continuation, unchanged repeated Stop cannot loop", t => {
  const root = fixture(t), current = task(root, session(root));
  fs.writeFileSync(path.join(root, "app.txt"), "broken");
  const failed = stop(root, current);
  assert.equal(stopHookOutput(failed).decision, "block");
  const repeated = stop(root, current, { stop_hook_active: true });
  assert.equal(stopHookOutput(repeated, { stop_hook_active: true }).continue, false);
  assert.equal(controlEvents(root, "runner.turn").length, 1);
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
  assert.equal(stop(root, current, { stop_hook_active: true }).status, "PASSED");
});
test("S11: no-task read-only shell is allowed; unbound mutation cannot pass Stop", t => {
  const root = fixture(t), current = session(root);
  updateChatSession({ target: root, adapter: "codex", sessionId: "chat-1", action: "tool" });
  assert.equal(stop(root, current).status, "NO_TASK");
  fs.writeFileSync(path.join(root, "app.txt"), "unauthorized");
  assert.equal(stop(root, current).status, "BLOCKED");
});
test("S12: completed task can be followed by a new task without losing old ownership", t => {
  const root = fixture(t), current = task(root, session(root));
  stop(root, current);
  const completed = inspectChatSession({ target: root, adapter: "codex", sessionId: "chat-1" });
  task(root, completed, "NEXT");
  const other = session(root, "claude", "other");
  assert.throws(() => assertChatTaskAccess({ target: root, id: "FIX", session: other }), /another conversation/);
});
test("S13: Claude session environment is shell-safe and preserves earlier variables", t => {
  const root = fixture(t), envFile = path.join(root, ".ai-agent-kit/session.env");
  fs.mkdirSync(path.dirname(envFile), { recursive: true }); fs.writeFileSync(envFile, "export EXISTING=1\n");
  runChatLifecycle({ target: root, adapter: "claude", event: { hook_event_name: "SessionStart", session_id: "claude-1" }, env: { CLAUDE_ENV_FILE: envFile } });
  assert.match(fs.readFileSync(envFile, "utf8"), /^export EXISTING=1\n/);
  assert.equal(chatSessionFromEnvironment(root, { AAK_HOST_ADAPTER: "claude", AAK_HOST_SESSION_ID: "claude-1" }).session_id, "claude-1");
  assert.throws(() => chatSessionFromEnvironment(root, { AAK_HOST_ADAPTER: "claude", AAK_HOST_SESSION_ID: "missing" }), /unavailable/);
});
test("S14: hook input rejects malformed, oversized and non-object payloads", async () => {
  for (const data of ["{", "[]", "x".repeat(1024 * 1024 + 1)]) await assert.rejects(readHookEvent(Readable.from([data])));
});
test("S15: installed script protocol preserves native permissions and reads actual stdin", t => {
  const root = fixture(t);
  assert.match(hook(root, "chat_session", { hook_event_name: "SessionStart", session_id: "chat-1" }).hookSpecificOutput.additionalContext, /binding is ready/);
  assert.deepEqual(hook(root, "governed_action_gateway", { hook_event_name: "PreToolUse", session_id: "chat-1", tool_name: "Read" }), {});
  assert.deepEqual(hook(root, "final_task_report", { hook_event_name: "Stop", session_id: "chat-1" }), {});
  const malformed = hook(root, "governed_action_gateway", { hook_event_name: "PreToolUse", session_id: "missing", tool_name: "Write" });
  assert.equal(malformed.hookSpecificOutput.permissionDecision, "deny");
  assert.equal("continue" in malformed, false, "Codex rejects this field for PreToolUse");
});
test("S16: unavailable runtime reports blocked with host-compatible Stop output", t => {
  const root = fixture(t);
  fs.unlinkSync(path.join(root, "node_modules/@hunpeolabs/ai-agent-kit"));
  const result = hook(root, "final_task_report", { hook_event_name: "Stop", session_id: "chat-1" });
  assert.equal("continue" in result, false); assert.match(result.systemMessage, /BLOCKED/);
  const claude = hook(root, "final_task_report", { hook_event_name: "Stop", session_id: "chat-1" }, { AI_AGENT_KIT_ADAPTER: "claude" });
  assert.equal(claude.continue, false); assert.match(claude.systemMessage, /BLOCKED/);
});
test("S17: work router binds the current host automatically without changing its parent environment", t => {
  const root = fixture(t); session(root);
  const result = spawnSync(process.execPath, [path.join(source, "bin/ai-agent-kit.mjs"), "work", "--id", "FIX", "--goal", "Fix existing app.txt", "--acceptance", "value is fixed", "--target", root, "--format", "json"], { cwd: root, env: { ...process.env, CODEX_THREAD_ID: "chat-1" }, encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(inspectChatSession({ target: root, adapter: "codex", sessionId: "chat-1" }).task_id, "FIX");
  assert.equal(JSON.parse(result.stdout).execution, "ACTIVE_HOST_HANDOFF");
});
test("S18: explicitly configured legacy worker task is bound at SessionStart", t => {
  const root = fixture(t);
  createTask({ target: root, id: "LEGACY", goal: "Check value", acceptanceCriteria: ["fixed"], orchestrate: false });
  runChatLifecycle({ target: root, adapter: "codex", event: { hook_event_name: "SessionStart", session_id: "worker" }, env: { AI_AGENT_KIT_TASK_ID: "LEGACY" } });
  assert.equal(resolveChatTask({ target: root, adapter: "codex", event: { session_id: "worker" }, legacyId: "LEGACY" }).id, "LEGACY");
});
test("S19: SessionEnd preserves completed status for the next task on resume", t => {
  const root = fixture(t), current = task(root, session(root));
  stop(root, current);
  runChatLifecycle({ target: root, adapter: "codex", event: { hook_event_name: "SessionEnd", session_id: "chat-1" }, env: {} });
  const resumed = session(root);
  assert.equal(resumed.status, "COMPLETE");
  assert.doesNotThrow(() => assertChatTaskAccess({ target: root, id: "NEXT", session: resumed }));
});
test("S20: no-task second chat cannot mutate while another chat owns the workspace", t => {
  const root = fixture(t); task(root, session(root)); session(root, "codex", "other");
  const result = hook(root, "governed_action_gateway", { hook_event_name: "PreToolUse", session_id: "other", tool_name: "Write", tool_input: { file_path: "app.txt" } });
  assert.equal(result.hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(hook(root, "governed_action_gateway", { hook_event_name: "PreToolUse", session_id: "other", tool_name: "Read" }), {});
});
test("S21: policy drift requires exact independent signature; stale and writer approvals fail", t => {
  const root = fixture(t);
  fs.appendFileSync(path.join(root, "check.mjs"), "// Reviewed regression improvement\n");
  assert.throws(() => installVerificationPolicy({ target: root }), /Pinned verification policy differs/);
  const signer = generateTeamSigningKeyPair({ keyId: "fixture-operator-key" });
  withTeamControlStore({ target: root }, store => store.putTrustedKey({ key_id: signer.key_id, issuer: "fixture", principal_id: "fixture-operator", public_key_pem: signer.public_key_pem, roles: ["operator"], capabilities: ["trust.admin"], max_ttl_seconds: 7200, valid_from: new Date(Date.now() - 1000).toISOString() }, { administeredBy: "fixture-owner", authorizationEvidenceHash: deliveryDigest({ fixture: true }) }));
  const sign = () => {
    const action = createSignedTeamAction({ privateKeyPem: signer.private_key_pem, keyId: signer.key_id, principalId: "fixture-operator", repositoryId: resolveRepositoryIdentity({ target: root }).repository_id, taskId: "MIGRATE", operation: "verification.policy", payloadHash: deliveryDigest(proposeVerificationPolicy({ target: root, file: ".ai/verification.json" })) });
    writeDeliveryJson(root, ".ai-agent-kit/migration.json", action);
  };
  const migrate = actorId => migrateVerificationPolicy({ target: root, file: ".ai/verification.json", input: ".ai-agent-kit/migration.json", actorId });
  sign();
  assert.throws(() => migrate("fixture-operator"), /differ from the writer/);
  fs.appendFileSync(path.join(root, "check.mjs"), "// Changed after approval\n");
  assert.throws(() => migrate("fixture-writer"), /payload|hash|match/i);
  sign();
  assert.equal(migrate("fixture-writer").status, "PINNED");
  assert.equal(loadVerificationPolicy(root).checks[0].id, "regression");
  assert.throws(() => migrate("fixture-writer"), /payload|hash|match|nonce/i);
});


test("W02: installed SessionStart reinforces output selection and review on start and resume", t => {
  for (const adapter of ["codex", "claude"]) {
    const root = fixture(t), sessionId = `writing-${adapter}`;
    const invoke = source => hook(root, "chat_session", { hook_event_name: "SessionStart", session_id: sessionId, source }, { AI_AGENT_KIT_ADAPTER: adapter });
    const fresh = invoke("startup");
    const current = inspectChatSession({ target: root, adapter, sessionId });
    assert.equal(current.task_id, null, "help remains task-free");
    task(root, current, `WRITING-${adapter}`);
    const resumed = invoke("resume");
    assert.equal(inspectChatSession({ target: root, adapter, sessionId }).task_id, `WRITING-${adapter}`);
    for (const result of [fresh, resumed]) {
      assert.equal(result.hookSpecificOutput.hookEventName, "SessionStart");
      const context = result.hookSpecificOutput.additionalContext;
      assert.match(context, /Before each user-facing message/);
      assert.match(context, /profile from \.ai\/core\/output-contract\.md/);
      assert.match(context, /humanize-writing\/SKILL\.md/);
      assert.match(context, /does not certify writing quality/);
      assert.equal("decision" in result, false);
      assert.equal("permissionDecision" in result.hookSpecificOutput, false);
    }
  }
});
