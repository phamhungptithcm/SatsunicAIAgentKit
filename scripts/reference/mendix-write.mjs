// Qualification only: copy a disposable fixture and exercise the actual installed
// governance binding. A process-local compatibility override permits testing a
// candidate version; it NEVER changes the shipped manifest or user's fixture.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { bootstrap } from "../../src/bootstrap.mjs";
import { discoverProject, projectFiles, revision, readState, STATE, hash } from "../../src/mendix/project.mjs";
import { startChatSession, bindChatTask } from "../../src/chat-session.mjs";
import { createTask, transitionTask } from "../../src/governed-runtime.mjs";
const args = process.argv.slice(2);
const option = key => { const i = args.indexOf(key); if (i < 0 || !args[i + 1]) throw new Error(`Missing ${key}`); return args[i + 1]; };
const fixture = fs.realpathSync(option("--fixture")), script = fs.readFileSync(option("--change"), "utf8"), cacheRoot = path.resolve(option("--cache"));
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "aak-mendix-write-"));
const project = discoverProject(fixture), original = projectFiles(fixture, project), before = revision(original);
for (const rel of original.keys()) { const target = path.join(root, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(path.join(fixture, rel), target); }
const git = values => execFileSync("git", values, { cwd: root, stdio: "pipe" });
git(["init", "-q"]);
const steps = [], report = { schema: 1, status: "FAILED", scope: "REAL_MODEL_FILE_WRITE_QUALIFICATION", platform: process.platform, arch: process.arch, node: process.version, root, project, fixture, steps, compatibilityOverride: "PROCESS_LOCAL_TEST_ONLY", productionWritesEnabled: false, studioProReopen: "NOT_RUN", behavior: "NOT_RUN" };
try {
  await bootstrap({ target: root, agents: "codex", mendix: true }, { mendix: { cacheRoot, io: { log(text) { console.error(text); } } }, io: { log(text) { console.error(text); } } });
  const state = readState(root); assert.equal(state.validator.status, "PASSED", state.validator.output ?? state.validator.reason);
  report.identity = state.identity; report.mxcli = state.mxcli; report.baselineRevision = before;
  assert.equal(revision(projectFiles(root, project)), before); steps.push("installation preserved the valid baseline");
  git(["add", "."]); git(["-c", "user.name=Qualification", "-c", "user.email=qualification@example.invalid", "commit", "-qm", "test: establish disposable Mendix baseline"]);
  const id = "MENDIX-QUALIFICATION", sessionId = "mendix-live-qualification", approvalHash = hash(`disposable fixture change:${script}`);
  const task = createTask({ target: root, id, goal: "Fix the calculation in the disposable Mendix qualification app", acceptanceCriteria: ["Validated candidate applies only to its bound task and revision"], paths: [project, "mprcontents/**", "javasource/**", "javascriptsource/**", "mdlsource/**", "mlsource/**", "modules/**", "widgets/**", "theme/**", "themesource/**", "userlib/**", "vendorlib/**", "resources/**"], tools: ["read", "edit"], risk: "medium", approvalHash, orchestrate: false, maxActions: 2000 });
  bindChatTask({ target: root, id, session: startChatSession({ target: root, adapter: "codex", sessionId }) });
  for (const [to, evidence] of [["ANALYZE", {}], ["PLAN_READY", { repository_intelligence: "native model inspection" }], ["APPROVED", { approval_hash: approvalHash, approver: "disposable qualification harness" }], ["IMPLEMENTING", { capability_hash: task.capability_hash }]]) transitionTask({ target: root, id, to, evidence });
  const runtime = path.join(root, ".ai-agent-kit/mendix/runtime");
  const { TOOLCHAIN, writeQualificationTarget } = await import(pathToFileURL(path.join(runtime, "tools.mjs")));
  const manifestBefore = fs.readFileSync(path.join(runtime, "toolchain.json"), "utf8");
  TOOLCHAIN.qualifiedWriteTargets.push(writeQualificationTarget(state));
  report.target = writeQualificationTarget(state);
  state.writeReady = true; fs.writeFileSync(path.join(root, STATE), JSON.stringify(state));
  const { createBridge } = await import(pathToFileURL(path.join(runtime, "bridge.mjs")));
  const call = createBridge(root), context = { adapter: "codex", sessionId, taskId: id };
  await assert.rejects(call("mendix_preview", { script, context: { ...context, sessionId: "unbound-session" } })); steps.push("unbound session rejected by real governance binding");
  const preview = await call("mendix_preview", { script, context });
  assert.equal(revision(projectFiles(root, project)), before); assert.notEqual(preview.afterRevision, before);
  steps.push("real MDL preflight, semantic diff and official candidate validation passed without changing baseline");
  report.preview = preview;
  const applied = await call("mendix_apply", { receipt: preview.receipt, context }); assert.equal(applied.status, "APPLIED");
  assert.equal(revision(projectFiles(root, project)), preview.afterRevision); report.applied = applied;
  steps.push("validated candidate applied through actual task/session authority and trusted one-use receipt");
  await assert.rejects(call("mendix_apply", { receipt: preview.receipt, context })); steps.push("receipt replay rejected");
  report.validation = await call("mendix_validate"); steps.push("applied model passed official validation");
  assert.equal(fs.readFileSync(path.join(runtime, "toolchain.json"), "utf8"), manifestBefore);
  report.status = "PASSED";
} catch (error) { report.error = error.stack; process.exitCode = 1; }
assert.equal(revision(projectFiles(fixture, project)), before, "source fixture changed");
report.sourcePreserved = true;
console.log(JSON.stringify(report, null, 2));
