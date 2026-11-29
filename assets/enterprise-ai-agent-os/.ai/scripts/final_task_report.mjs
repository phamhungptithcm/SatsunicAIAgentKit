#!/usr/bin/env node
import process from "node:process";

try {
  const { runStopVerification } = await import("@hunpeolabs/ai-agent-kit/dist/src/managed-runner.mjs");
  const { AI_AGENT_KIT_TASK_ID: id, AAK_SUPERVISOR_TOKEN: token } = process.env;
  const report = runStopVerification({ target: process.cwd(), id, token,
    onProgress: (event) => process.stderr.write(`[verification] ${JSON.stringify(event)}\n`) });
  if (!["PASSED", "SUPERVISED"].includes(report.status)) {
    process.stdout.write(`${JSON.stringify({ decision: "block", reason: `Verification blocked: ${(report.blockers ?? []).join("; ")}. Fix authorized deterministic failures. Stop implementation at RCA, exhausted budget, missing credentials or independent review; report BLOCKED honestly.` })}\n`);
  } else process.stdout.write("{}\n");
} catch {
  process.stdout.write(`${JSON.stringify({ decision: "block", reason: "Managed verifier is unavailable. Restore the trusted package/task binding or report blocked status; do not claim verified completion." })}\n`);
}
