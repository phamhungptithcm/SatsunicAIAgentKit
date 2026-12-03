// Deterministic completion-event benchmark. No model, network, or billing calls.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createTask } from "../../src/governed-runtime.mjs";
import { installVerificationPolicy } from "../../src/verification.mjs";
import { runStopVerification } from "../../src/managed-runner.mjs";
import { startChatSession, bindChatTask } from "../../src/chat-session.mjs";
import { runChatStop } from "../../src/chat-hooks.mjs";

const source = path.resolve(import.meta.dirname, "../..");
const rows = [];
for (const adapter of ["codex", "claude"]) {
  for (const arm of ["direct-verifier", "session-aware"]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-efficiency-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: root });
      fs.mkdirSync(path.join(root, ".ai"));
      fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
      fs.writeFileSync(path.join(root, "app.txt"), "fixed\n");
      fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs'; fs.appendFileSync('.ai-agent-kit/checks.log', 'ran\\n'); if (!fs.readFileSync('app.txt','utf8').startsWith('fixed')) process.exit(1);\n");
      fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "regression", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
      installVerificationPolicy({ target: root });
      createTask({ target: root, id: "BENCH", goal: "Preserve fixed behavior", acceptanceCriteria: ["app starts with fixed"], orchestrate: false });
      const current = startChatSession({ target: root, adapter, sessionId: "benchmark" });
      bindChatTask({ target: root, id: "BENCH", session: current });
      const observations = [];
      for (let event = 1; event <= 6; event++) {
        if (event === 4) fs.writeFileSync(path.join(root, "app.txt"), "fixed\nchanged candidate\n");
        const report = arm === "direct-verifier"
          ? runStopVerification({ target: root, id: "BENCH" })
          : runChatStop({ target: root, adapter, event: { session_id: "benchmark", cwd: root }, env: {} });
        assert.equal(report.status, "PASSED", JSON.stringify(report));
        const checkRuns = fs.readFileSync(path.join(root, ".ai-agent-kit/checks.log"), "utf8").trim().split("\n").length;
        observations.push({ event, candidate_changed: event === 1 || event === 4, cumulative_check_runs: checkRuns, status: report.status });
      }
      assert.deepEqual(observations.map(x => x.cumulative_check_runs), arm === "direct-verifier" ? [1, 2, 3, 4, 5, 6] : [1, 1, 1, 2, 2, 2]);
      rows.push({ adapter, arm, observations });
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
}
const files = ["scripts/benchmarks/chat-efficiency.mjs", "src/chat-hooks.mjs", "src/chat-session.mjs", "src/managed-runner.mjs", "src/verification.mjs"];
console.log(JSON.stringify({ schema_version: 1, evidence_kind: "DETERMINISTIC_COMPLETION_EVENTS", recorded_at: new Date().toISOString(), package_version: JSON.parse(fs.readFileSync(path.join(source, "package.json"))).version, environment: { node: process.version, platform: process.platform, arch: process.arch }, protocol: { events_per_arm: 6, candidate_change_event: 4, review_required: false, comparison: "Same current verification engine called directly versus current session-aware Stop handler; not a previous-version or competing-agent benchmark", model_calls: 0, cost_usd: null }, source_sha256: Object.fromEntries(files.map(file => [file, crypto.createHash("sha256").update(fs.readFileSync(path.join(source, file))).digest("hex")])), rows, limitations: ["Local fixtures exercise runtime functions, not native host dispatch", "One passing regression check per fixture; review disabled only in disposable fixtures", "Check-run counts do not measure time, tokens, money, or overall productivity", "No old-version comparison or real-model trials"] }, null, 2));
