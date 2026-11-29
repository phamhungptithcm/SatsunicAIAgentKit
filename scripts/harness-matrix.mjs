import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadHarnessMatrix, validateHarnessMatrix } from "./harness/catalog.mjs";
import { deliveryCandidate, deliveryDigest, writeDeliveryJson } from "../src/delivery-evidence.mjs";
import { verificationDecision } from "../src/verification.mjs";
import { releaseReadiness } from "./release-readiness.mjs";

const root = process.cwd(), args = process.argv.slice(2);
if (args.some(arg => !["--inventory", "--run", "--references"].includes(arg)) || args.includes("--references") && !args.includes("--run")) throw new Error("Usage: node scripts/harness-matrix.mjs [--inventory | --run [--references]]");
const inventory = validateHarnessMatrix(root);
if (args.includes("--inventory")) {
  if (args.length !== 1) throw new Error("--inventory cannot be combined with execution options.");
  console.log(JSON.stringify(inventory));
} else {
  const candidate = deliveryCandidate(root), matrix = loadHarnessMatrix();
  const runId = `${Date.now()}-${process.pid}`;
  const output = `.ai-agent-kit/harness/runs/${runId}`;
  const rows = matrix.rows.map(row => ({ ...row, status: "NOT_RUN", evidence: null }));
  let commandStatus = null;
  const execute = (command, commandArgs, name, env = {}, timeout = 30 * 60 * 1000) => {
    fs.mkdirSync(path.join(root, output), { recursive: true });
    const logPath = `${output}/${name}.log`;
    const fd = fs.openSync(path.join(root, logPath), "wx", 0o600);
    console.error(`[harness] Running ${name}; log: ${logPath}`);
    let result;
    try { result = spawnSync(command, commandArgs, { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", fd, fd], timeout }); }
    finally { fs.closeSync(fd); }
    return { status: result.status === 0 && !result.error ? "PASSED" : result.error?.code === "ENOENT" ? "UNAVAILABLE" : "FAILED", exit_code: result.status, signal: result.signal, error: result.error?.message ?? null, log: logPath };
  };
  if (args.includes("--run")) {
    commandStatus = execute(process.execPath, ["scripts/ci-verification.mjs", "--tier", "handoff"], "handoff");
    const decision = verificationDecision({ target: root, id: "CI-VERIFICATION", checksOnly: true });
    for (const row of rows.filter(row => row.level === "LOCAL_BEHAVIOR" || row.id === "reference-node")) {
      const check = decision.checks.find(check => check.id === row.check_id);
      row.status = check?.status ?? "NOT_RUN";
      row.evidence = { receipt_hash: check?.receipt_hash ?? null, log: commandStatus.log, scope: "SUITE_EXECUTION_NOT_LINE_COVERAGE" };
    }
    if (args.includes("--references")) for (const row of rows.filter(row => row.level === "REFERENCE_EXECUTION" && row.id !== "reference-node")) {
      const name = row.id.replace("reference-", ""), directory = path.join(root, output, name);
      const execution = execute(process.execPath, [`scripts/reference/${name}.mjs`], row.id, { AAK_REFERENCE_OUTPUT: directory });
      const file = path.join(directory, `${name}-reference.json`);
      let report;
      try { report = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* absent or malformed report never passes */ }
      row.status = report?.status === "UNAVAILABLE" ? "UNAVAILABLE" : execution.status === "PASSED" && report?.status === "PASSED" ? "PASSED" : "FAILED";
      row.evidence = { ...execution, report: fs.existsSync(file) ? path.relative(root, file) : null, local_status: report?.local_status ?? null, reason: report?.reason ?? null, scope: "STANDALONE_REFERENCE_NOT_RELEASE_RECEIPT" };
    }
  }
  const drift = deliveryDigest(candidate) !== deliveryDigest(deliveryCandidate(root));
  if (drift) for (const row of rows.filter(row => row.status === "PASSED")) row.status = "STALE";
  const readiness = releaseReadiness({ target: root });
  const executed = rows.filter(row => row.level !== "EXTERNAL_REQUIRED" && (row.level === "LOCAL_BEHAVIOR" || row.id === "reference-node" || args.includes("--references")));
  const report = { schema_version: 1, generated_at: new Date().toISOString(), candidate, environment: { platform: process.platform, arch: process.arch, node: process.version }, inventory, status: !args.includes("--run") ? "NOT_RUN" : drift || commandStatus.status !== "PASSED" || executed.some(row => row.status !== "PASSED") ? "BLOCKED" : "PASSED", scope: "LOCAL_MATRIX_ONLY", candidate_drift: drift, release_status: readiness.status, release_blockers: readiness.blockers, rows, limitations: ["Mapping every test file is not exhaustive behavior or line coverage.", "Local fixture success does not prove real host/provider/platform behavior.", "This report cannot authorize completion or publication; existing trusted receipts and signed review remain authoritative."] };
  writeDeliveryJson(root, ".ai-agent-kit/harness/matrix-report.json", report);
  console.log(JSON.stringify(report, null, 2));
  if (args.includes("--run") && report.status !== "PASSED") process.exitCode = 1;
}
