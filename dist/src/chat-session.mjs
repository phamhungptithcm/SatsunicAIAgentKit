import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryId, deliveryDigest, deliveryScopeSnapshot, readDeliveryJson } from "./delivery-evidence.mjs";

// Association is stored in the existing host-controlled Git store, never in a
// repository-wide "latest task" file. Session IDs are identifiers, not credentials.
function identity(target, adapter, sessionId) {
  if (!["codex", "claude"].includes(adapter)) throw new Error("Unsupported chat host.");
  if (typeof sessionId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sessionId)) throw new Error("Invalid host session identity.");
  const root = fs.realpathSync(path.resolve(target));
  return { root, adapter, session_id: sessionId, session_key: deliveryDigest({ root, adapter, sessionId }) };
}
function latest(events, key) { return events.filter(e => e.type === "chat.session" && e.session_key === key).at(-1); }
function sessionData(value) {
  const { root, adapter, session_id, session_key, task_id, status, tool_observed, initial_content } = value;
  return { root, adapter, session_id, session_key, task_id, status, tool_observed, initial_content };
}
export function inspectChatSession({ target, adapter, sessionId }) {
  const key = identity(target, adapter, sessionId);
  return latest(controlEvents(key.root, "chat.session"), key.session_key) ?? null;
}
export function startChatSession({ target, adapter, sessionId }) {
  const key = identity(target, adapter, sessionId);
  return controlMutation(key.root, (events, append) => {
    const previous = latest(events, key.session_key);
    if (previous) return previous; // resume/compact never clears binding or attempts
    const session = { ...key, task_id: null, status: "IDLE", tool_observed: false, initial_content: deliveryDigest(deliveryScopeSnapshot(key.root)) };
    append("chat.session", session);
    return session;
  });
}
export function chatSessionFromEnvironment(target, env = process.env) {
  const explicit = env.AAK_HOST_SESSION_ID || env.AAK_HOST_ADAPTER;
  if (explicit) {
    const session = inspectChatSession({ target, adapter: env.AAK_HOST_ADAPTER, sessionId: env.AAK_HOST_SESSION_ID });
    if (!session) throw new Error("Host SessionStart binding is unavailable.");
    return session;
  }
  if (env.CODEX_THREAD_ID) {
    // Optional native detection must preserve the router's non-Git discovery
    // support. Explicit AAK bindings above still fail closed on setup errors.
    const git = spawnSync("git", ["rev-parse", "--git-dir"], { cwd: target, encoding: "utf8", timeout: 5000 });
    if (git.status !== 0) return null;
    return inspectChatSession({ target, adapter: "codex", sessionId: env.CODEX_THREAD_ID });
  }
  return null;
}
export function assertChatTaskAccess({ target, id, session }) {
  if (!session) return;
  deliveryId(id);
  for (const other of controlEvents(target, "chat.binding")) {
    if (other.root === session.root && other.task_id === id && other.session_key !== session.session_key) throw new Error("Task belongs to another conversation. Resume that conversation instead.");
  }
  if (session.task_id && session.task_id !== id && session.status !== "COMPLETE") throw new Error("Conversation already has a task. Continue it; do not replace its recovery state.");
  const current = new Map(controlEvents(target, "chat.session").map(e => [e.session_key, e]));
  if ([...current.values()].some(e => e.root === session.root && e.session_key !== session.session_key && e.task_id && !["COMPLETE", "INTERRUPTED"].includes(e.status))) throw new Error("Another conversation owns this workspace. Use an isolated worktree or interrupt it first.");
}
export function bindChatTask({ target, id, session }) {
  if (!session) return null;
  const key = identity(target, session.adapter, session.session_id);
  deliveryId(id);
  const task = readDeliveryJson(key.root, `.ai-agent-kit/runtime/tasks/${id}.json`);
  if (task.workflow_routing?.target && fs.realpathSync(task.workflow_routing.target) !== key.root) throw new Error("Task target differs from the conversation workspace.");
  return controlMutation(key.root, (events, append) => {
    const current = latest(events, key.session_key);
    if (!current) throw new Error("Host session is not registered.");
    if (current.task_id && current.task_id !== id && current.status !== "COMPLETE") throw new Error("Conversation task cannot be replaced.");
    if (events.some(e => e.type === "chat.binding" && e.root === key.root && e.task_id === id && e.session_key !== key.session_key)) throw new Error("Task belongs to another conversation.");
    const sessions = new Map(events.filter(e => e.type === "chat.session").map(e => [e.session_key, e]));
    for (const other of sessions.values()) {
      if (other.root !== key.root || other.session_key === key.session_key || !other.task_id) continue;
      if (other.task_id === id) throw new Error("Task belongs to another conversation.");
      if (!["COMPLETE", "INTERRUPTED"].includes(other.status)) throw new Error("Another conversation owns this workspace. Use an isolated worktree or interrupt it first.");
    }
    const next = { ...sessionData(current), task_id: id, status: "ACTIVE" };
    if (!events.some(e => e.type === "chat.binding" && e.root === key.root && e.task_id === id)) append("chat.binding", { ...key, task_id: id });
    append("chat.session", next);
    return next;
  });
}
export function updateChatSession({ target, adapter, sessionId, action }) {
  const key = identity(target, adapter, sessionId);
  return controlMutation(key.root, (events, append) => {
    const current = latest(events, key.session_key);
    if (!current) throw new Error("Host session is not registered.");
    const next = sessionData(current);
    if (action === "tool") next.tool_observed = true;
    else if (action === "interrupt") { if (next.status !== "COMPLETE") next.status = "INTERRUPTED"; }
    else if (action === "complete") next.status = "COMPLETE";
    else throw new Error("Unknown chat lifecycle action.");
    append("chat.session", next);
    return next;
  });
}
export function resolveChatTask({ target, adapter, event, legacyId }) {
  if (event?.cwd && fs.realpathSync(event.cwd) !== fs.realpathSync(target)) throw new Error("Hook workspace differs from its execution root.");
  if (!event?.session_id) {
    if (legacyId) return { id: deliveryId(legacyId), session: null };
    throw new Error("Host did not provide a session identity.");
  }
  const session = inspectChatSession({ target, adapter, sessionId: event.session_id });
  if (!session) {
    if (legacyId) return { id: deliveryId(legacyId), session: null };
    throw new Error("Host SessionStart did not register this conversation.");
  }
  if (legacyId && legacyId !== session.task_id) throw new Error("Environment task conflicts with the host conversation binding.");
  return { id: session.task_id, session };
}
