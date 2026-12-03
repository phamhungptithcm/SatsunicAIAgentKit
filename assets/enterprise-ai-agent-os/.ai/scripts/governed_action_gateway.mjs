#!/usr/bin/env node
import process from "node:process";

function readStdin() {
  return new Promise((resolve, reject) => {
    let value = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { value += chunk; if (Buffer.byteLength(value) > 1024 * 1024) { reject(new Error("Hook input exceeds 1 MiB")); process.stdin.destroy(); } });
    process.stdin.on("end", () => resolve(value));
    process.stdin.on("error", reject);
  });
}

function output(decision, reason) {
  const permissionDecision = decision === "allow" ? "allow" : decision === "ask" ? "ask" : "deny";
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision,
      permissionDecisionReason: reason
    }
  })}\n`);
}

try {
  const raw = await readStdin();
  const event = raw.trim() ? JSON.parse(raw) : {};
  const taskId = process.env.AI_AGENT_KIT_TASK_ID;
  if (!taskId && ["codex", "claude"].includes(process.env.AI_AGENT_KIT_ADAPTER)) {
    const { resolveChatTask, updateChatSession, bindChatTask, assertChatTaskAccess } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-session.mjs");
    const adapter = process.env.AI_AGENT_KIT_ADAPTER;
    const { session, id } = resolveChatTask({ target: process.cwd(), adapter, event });
    const readOnly = ["Read", "Glob", "Grep", "WebSearch", "WebFetch", "update_plan"].includes(event.tool_name);
    if (!readOnly) {
      assertChatTaskAccess({ target: process.cwd(), id: id ?? "unbound-probe", session });
      if (id) bindChatTask({ target: process.cwd(), id, session });
      updateChatSession({ target: process.cwd(), adapter, sessionId: event.session_id, action: "tool" });
      if (id) {
        const { recoveryBlockers } = await import("@hunpeolabs/ai-agent-kit/dist/src/recovery.mjs");
        if (recoveryBlockers({ target: process.cwd(), id }).length) throw new Error("Recovery requires resolution before another implementation action.");
      }
    }
    // Active-chat execution retains native host permissions and the existing
    // implementation/command hooks. Never auto-allow a host approval prompt.
    process.stdout.write("{}\n");
    process.exit(0);
  }
  if (!taskId) { process.stdout.write("{}\n"); process.exit(0); }
  if (["codex", "claude"].includes(process.env.AI_AGENT_KIT_ADAPTER) && event.session_id) {
    const { resolveChatTask } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-session.mjs");
    resolveChatTask({ target: process.cwd(), adapter: process.env.AI_AGENT_KIT_ADAPTER, event, legacyId: taskId });
  }
  const input = event.tool_input ?? event.input ?? {};
  const runtime = await import("@hunpeolabs/ai-agent-kit/dist/src/governed-runtime.mjs");
  const result = runtime.authorizeAction({
    target: process.cwd(),
    id: taskId,
    adapter: process.env.AI_AGENT_KIT_ADAPTER ?? "unknown",
    tool: event.tool_name ?? event.tool ?? "unknown",
    path: input.file_path ?? input.path ?? input.notebook_path,
    command: input.command,
    domain: input.domain,
    risk: input.risk ?? "low",
    parameters: input
  });
  output(result.decision, `${result.reason_code}; receipt=${result.receipt_hash}`);
} catch (error) {
  output("deny", `Universal gateway unavailable or invalid: ${error instanceof Error ? error.message : String(error)}`);
}
