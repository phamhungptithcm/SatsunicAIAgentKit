#!/usr/bin/env node
// Portable launcher: no shell environment assignment or Python prerequisite.
const [adapter, hook] = process.argv.slice(2);
const scripts = { session: "chat_session.mjs", gateway: "governed_action_gateway.mjs", stop: "final_task_report.mjs", approval: "policy_guard.mjs", command: "policy_guard.mjs" };
if (!["codex", "claude"].includes(adapter) || !scripts[hook]) throw new Error("Unknown kit hook");
process.env.AI_AGENT_KIT_ADAPTER = adapter;
if (hook === "approval") process.argv.push("--approval");
await import(new URL(scripts[hook], import.meta.url));
