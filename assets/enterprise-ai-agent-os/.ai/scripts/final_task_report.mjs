#!/usr/bin/env node
import process from "node:process";

try {
  const { readHookEvent, runChatStop, stopHookOutput } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-hooks.mjs");
  const event = await readHookEvent();
  const report = runChatStop({ target: process.cwd(), adapter: process.env.AI_AGENT_KIT_ADAPTER, event,
    onProgress: (event) => process.stderr.write(`[verification] ${JSON.stringify(event)}\n`) });
  process.stdout.write(`${JSON.stringify(stopHookOutput(report, event))}\n`);
} catch {
  const reason = "Managed verifier is unavailable. Restore the trusted package/task binding; completion remains BLOCKED.";
  process.stdout.write(`${JSON.stringify(process.env.AI_AGENT_KIT_ADAPTER === "codex" ? { systemMessage: reason } : { continue: false, stopReason: reason, systemMessage: reason })}\n`);
}
