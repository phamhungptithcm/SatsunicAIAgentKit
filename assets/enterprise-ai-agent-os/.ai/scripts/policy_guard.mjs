#!/usr/bin/env node
import { approvalGuard, patchApprovalGuard, commandGuard, hookDecision } from "@hunpeolabs/ai-agent-kit/dist/src/hook-guards.mjs";
import { readHookEvent } from "@hunpeolabs/ai-agent-kit/dist/src/chat-hooks.mjs";
try {
  const event = await readHookEvent();
  const output = process.argv.includes("--approval") ? (event.tool_name === "apply_patch" ? patchApprovalGuard(process.cwd(), event.tool_input?.command) : approvalGuard(process.cwd(), event.tool_input)) : commandGuard(event.tool_input?.command);
  process.stdout.write(`${JSON.stringify(output)}\n`);
} catch (error) { process.stdout.write(`${JSON.stringify(hookDecision("deny", error.message))}\n`); }
