#!/usr/bin/env node
try {
  const { readHookEvent, runChatLifecycle } = await import("@hunpeolabs/ai-agent-kit/dist/src/chat-hooks.mjs");
  const event = await readHookEvent();
  const result = runChatLifecycle({ target: process.cwd(), adapter: process.env.AI_AGENT_KIT_ADAPTER, event });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch {
  process.stdout.write(`${JSON.stringify({ continue: false, stopReason: "Chat binding unavailable. Restore the trusted runtime and host setup.", systemMessage: "AI Agent Kit chat binding failed; no verified completion is available." })}\n`);
}
