import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import test from "node:test";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, verificationDecision } from "../src/verification.mjs";
import { runManagedTask, runStopVerification } from "../src/managed-runner.mjs";
import { installDetectedPipeline } from "../src/pipeline-policy.mjs";
import { controlEvents } from "../src/managed-control.mjs";
import { inspectRecovery, applyRecoveryAction } from "../src/recovery.mjs";

const cli = path.resolve("bin/ai-agent-kit.mjs");
function fixture(agent, { runner = {}, review = false, check = {}, extraChecks = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-supervisor-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.mkdirSync(path.join(root, ".ai"));
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\nnode_modules/\n");
  fs.writeFileSync(path.join(root, "app.txt"), "broken");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs'; fs.appendFileSync('.ai-agent-kit/checks.log','ran\\n'); if(fs.readFileSync('app.txt','utf8')!=='fixed') {console.error('expected fixed');process.exit(1)}\n");
  fs.writeFileSync(path.join(root, "agent.mjs"), `import fs from 'node:fs'; let prompt=''; for await(const chunk of process.stdin) prompt+=chunk; ${agent}\n`);
  const policy = { schema_version: 1, review_required: review,
    runner: { command: process.execPath, args: ["agent.mjs"], timeout_ms: 10000, max_turns: 9, max_total_ms: 120000, ...runner },
    checks: [{ id: "regression", command: process.execPath, args: ["check.mjs"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 5000, tool_version: process.version, ...check }, ...extraChecks] };
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify(policy));
  createTask({ target: root, id: "FIX", goal: "Fix value", acceptanceCriteria: ["value equals fixed"], orchestrate: false });
  installVerificationPolicy({ target: root });
  return root;
}
function runCli(root) {
  const r = spawnSync(process.execPath, [cli, "runtime", "task", "run", "--id", "FIX", "--target", root], { encoding: "utf8", timeout: 90000 });
  assert.equal(r.signal, null, r.stderr); return { code: r.status, report: JSON.parse(r.stdout), stderr: r.stderr };
}
function checks(root) { return fs.readFileSync(path.join(root, ".ai-agent-kit/checks.log"), "utf8").trim().split("\n").length; }

test("CLI supervisor runs checks even when agent claims done and retries with real diagnostics", () => {
  const root = fixture("const n=Number(fs.existsSync('.ai-agent-kit/turn')?fs.readFileSync('.ai-agent-kit/turn','utf8'):0)+1; fs.writeFileSync('.ai-agent-kit/turn',String(n)); fs.writeFileSync('app.txt',n===1?'still broken':'fixed'); if(n===2 && !prompt.includes('expected fixed')) process.exit(3); console.log('DONE ALL CHECKS PASSED');");
  const r = runCli(root);
  assert.equal(r.code, 0, JSON.stringify(r.report)); assert.equal(r.report.status, "PASSED");
  assert.equal(checks(root), 2); assert.equal(controlEvents(root, "runner.turn").length, 2);
  assert.equal(controlEvents(root, "verification.completed").length, 1);
  assert.equal(execFileSync("git", ["remote"], { cwd: root, encoding: "utf8" }).trim(), "");
});
test("three observed failed patches stop before fourth agent and remain blocked across processes", () => {
  const root = fixture("const n=Number(fs.existsSync('.ai-agent-kit/n')?fs.readFileSync('.ai-agent-kit/n','utf8'):0)+1;fs.writeFileSync('.ai-agent-kit/n',String(n));fs.writeFileSync('app.txt',fs.existsSync('.ai-agent-kit/revised')?'fixed':'broken-'+n);console.log('done');");
  fs.writeFileSync(path.join(root, "unrelated.txt"), "keep me");
  assert.equal(runCli(root).code, 1);
  assert.equal(checks(root), 3); assert.equal(inspectRecovery({ target: root, id: "FIX" })[0].status, "RCA_REQUIRED");
  assert.equal(runCli(root).code, 1); assert.equal(checks(root), 3);
  assert.equal(fs.readFileSync(path.join(root, "unrelated.txt"), "utf8"), "keep me");
  assert.equal(verificationDecision({ target: root, id: "FIX" }).status, "BLOCKED");
  const issue = inspectRecovery({ target: root, id: "FIX" })[0];
  applyRecoveryAction({ target: root, id: "FIX", action: "rca" }, { issue_id: issue.issue_id, expected: issue.expected, reproduction: issue.reproduction, suspected_cause: "Output ignored the expected exact value", uncertainty: "No remote service involved", revised_approach: "Write the expected value and rerun regression", regression_check: "regression", disproved: issue.attempts.map(a => ({ attempt_id: a.attempt_id, evidence: a.receipt_hash })), solutions: [{ approach: "Write expected value", impact: "One local file", compatibility: "Keeps file format", complexity: "Constant", operations: "No service change", verification: "Pinned regression" }], only_viable_reason: "Fixture has one explicitly specified output value" });
  fs.writeFileSync(path.join(root, ".ai-agent-kit/revised"), "recorded revision");
  assert.equal(runCli(root).code, 0); assert.equal(checks(root), 4);
  assert.equal(controlEvents(root, "runner.turn").length, 4);
});
test("unchanged claims exhaust persisted turn budget without falsely counting substantive patches", () => {
  const root = fixture("console.log('PASSED')", { runner: { max_turns: 2 } });
  assert.equal(runCli(root).code, 1); assert.equal(checks(root), 2);
  const issue = inspectRecovery({ target: root, id: "FIX" })[0];
  assert.equal(issue.attempts.filter(a => a.status === "FAILED").length, 0);
  assert.equal(runCli(root).code, 1); assert.equal(checks(root), 2);
});
test("agent nonzero exit and timeout cannot become success even with passing checks", () => {
  for (const [agent, runner] of [["fs.writeFileSync('app.txt','fixed');process.exit(7)", {}], ["setInterval(()=>{},100)", { timeout_ms: 100 }]]) {
    const root = fixture(agent, { runner });
    const result = runCli(root); assert.equal(result.code, 1); assert.equal(checks(root), 1);
    assert.equal(controlEvents(root, "verification.completed").length, 0);
    assert.equal(runStopVerification({ target: root, id: "FIX" }).status, "BLOCKED");
  }
});
test("required independent review remains blocking after automatic green checks", () => {
  const root = fixture("fs.writeFileSync('app.txt','fixed')", { review: true });
  assert.equal(runCli(root).code, 1); assert.equal(checks(root), 1);
  assert.equal(runCli(root).code, 1); assert.equal(controlEvents(root, "runner.turn").length, 1);
  assert.equal(controlEvents(root, "verification.completed").length, 0);
});
test("agent cannot weaken pinned checks to produce green completion", () => {
  const root = fixture("fs.writeFileSync('check.mjs','process.exit(0)');console.log('all green')");
  const result = runCli(root); assert.equal(result.code, 1); assert.match(result.report.blockers.join(), /Protected verification/);
  assert.equal(controlEvents(root, "verification.completed").length, 0);
});
test("agent cannot replace task requirements while producing green checks", () => {
  const root = fixture("fs.writeFileSync('app.txt','fixed');const f='.ai-agent-kit/runtime/tasks/FIX.json';const task=JSON.parse(fs.readFileSync(f));task.acceptance_criteria=[];fs.writeFileSync(f,JSON.stringify(task));");
  const result = runCli(root); assert.equal(result.code, 1); assert.match(result.report.blockers.join(), /requirements changed/);
  assert.equal(checks(root), 1); assert.equal(controlEvents(root, "verification.completed").length, 0);
});
test("Stop executes fresh checks, missing binding blocks, forged supervisor token cannot skip", () => {
  const root = fixture("console.log('done')");
  assert.equal(runStopVerification({ target: root }).status, "BLOCKED");
  assert.equal(runStopVerification({ target: root, id: "FIX", token: "invented" }).status, "BLOCKED");
  assert.equal(checks(root), 1);
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
  assert.equal(runStopVerification({ target: root, id: "FIX" }).status, "PASSED"); assert.equal(checks(root), 2);
  fs.writeFileSync(path.join(root, "app.txt"), "regression");
  assert.equal(runStopVerification({ target: root, id: "FIX" }).status, "BLOCKED"); assert.equal(checks(root), 3);
});
test("supervisor lock prevents concurrent writers on the same candidate", async () => {
  const root = fixture("await new Promise(r=>setTimeout(r,500));fs.writeFileSync('app.txt','fixed')");
  const first = runManagedTask({ target: root, id: "FIX" });
  await assert.rejects(runManagedTask({ target: root, id: "FIX" }), /still active/);
  assert.equal((await first).status, "PASSED"); assert.equal(checks(root), 1);
});
test("user cancellation stops the worker and preserves pending validation for resume", { skip: process.platform === "win32" }, async () => {
  const root = fixture("fs.writeFileSync('.ai-agent-kit/started','yes');setInterval(()=>{},100)");
  const child = spawn(process.execPath, [cli, "runtime", "task", "run", "--id", "FIX", "--target", root], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = ""; child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.resume();
  const finished = new Promise(resolve => child.on("close", code => resolve(code)));
  const deadline = Date.now() + 20000;
  while (!fs.existsSync(path.join(root, ".ai-agent-kit/started")) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(fs.existsSync(path.join(root, ".ai-agent-kit/started")));
  child.kill("SIGTERM");
  assert.equal(await finished, 1); assert.match(stdout, /cancelled/);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/checks.log")), false);
  assert.ok(inspectRecovery({ target: root, id: "FIX" })[0].attempts.some(a => a.status === "PENDING"));
});
test("npm detection preserves real suite stages and never replaces established policy", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-detect-")); execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { check: "npm run lint && npm test && npm run build", lint: "node -e 0", test: "node --test", build: "node -e 0" } }));
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  const result = installDetectedPipeline({ target: root }); assert.deepEqual(result.checks, ["lint", "test", "build"]);
  const before = fs.readFileSync(path.join(root, ".ai/verification.json"), "utf8");
  assert.throws(() => installDetectedPipeline({ target: root }), /preserved/);
  assert.equal(fs.readFileSync(path.join(root, ".ai/verification.json"), "utf8"), before);
});

test("CI executes pinned checks but cannot substitute for missing quality evidence", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-ci-")); execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: {
    check: "npm test && npm run harness:inventory && npm run eval:developer && npm run quality:node",
    test: "node check.mjs", "harness:inventory": "node check.mjs", "eval:developer": "node check.mjs", "quality:node": "node check.mjs"
  } }));
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs';fs.writeFileSync('.ai-agent-kit/ci-ran','actual execution');");
  installDetectedPipeline({ target: root });
  const script = path.resolve("scripts/ci-verification.mjs");
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 1, result.stderr);
  const ciReport = JSON.parse(result.stdout);
  assert.equal(ciReport.status, "BLOCKED");
  assert.ok(ciReport.checks.every(check => check.status === "PASSED"));
  assert.ok(ciReport.blockers.some(reason => reason.startsWith("Reuse/configuration:")));
  assert.equal(fs.readFileSync(path.join(root, ".ai-agent-kit/ci-ran"), "utf8"), "actual execution");
  assert.equal(controlEvents(root, "verification.completed").length, 0, "CI does not impersonate independent completion review");
  const file = path.join(root, ".ai/verification.json"); const policy = JSON.parse(fs.readFileSync(file)); policy.checks=[]; fs.writeFileSync(file, JSON.stringify(policy));
  const bad = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8", timeout: 30000 });
  assert.equal(bad.status, 1); assert.match(bad.stderr, /retain every canonical/);
});


test("supervisor retries selected checks without opening deferred release recovery", () => {
  const root = fixture("const n=Number(fs.existsSync('.ai-agent-kit/turn')?fs.readFileSync('.ai-agent-kit/turn','utf8'):0)+1; fs.writeFileSync('.ai-agent-kit/turn',String(n)); fs.writeFileSync('app.txt',n===1?'still broken':'fixed');", {
    check: { tier: "fast" },
    extraChecks: [{ id: "release-only", tier: "release", kind: "test", required: true, commit: false, parser: "exit", command: process.execPath, args: ["-e", "process.exit(1)"], timeout_ms: 5000, tool_version: process.version }]
  });
  const result = runCli(root);
  assert.equal(result.code, 0, JSON.stringify(result.report));
  assert.equal(checks(root), 2);
  assert.equal(inspectRecovery({ target: root, id: "FIX" }).length, 1);
  assert.ok(inspectRecovery({ target: root, id: "FIX" }).every(issue => !issue.attempts.some(attempt => attempt.status === "PENDING")));
  assert.equal(verificationDecision({ target: root, id: "FIX", tier: "release" }).status, "BLOCKED");
});
