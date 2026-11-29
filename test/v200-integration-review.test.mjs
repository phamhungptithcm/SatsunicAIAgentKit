import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { main } from "../src/cli.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { routeTask } from "../src/workflow-routing.mjs";
import { installVerificationPolicy, verificationDecision } from "../src/verification.mjs";
import { uninstallInstallation, recoverInstallation } from "../src/inspection.mjs";
import { MANAGED_BEGIN, MANAGED_END } from "../src/templates.mjs";
import { planDeliveryUnits, provisionDeliveryUnit, inspectDeliveryUnits } from "../src/delivery-units.mjs";
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
function write(root, relative, text) { fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true }); fs.writeFileSync(path.join(root, relative), text); }
function fixture(t, { pipeline = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aak-integration-review-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q", "-b", "main"); git(root, "config", "user.name", "Fixture"); git(root, "config", "user.email", "fixture@example.invalid");
  write(root, "src/main.mjs", "export const value = 1;\n"); write(root, ".gitignore", ".ai-agent-kit/\n");
  if (pipeline) {
    write(root, "worker.mjs", "import fs from 'node:fs';fs.writeFileSync('.ai-agent-kit/WORKER_RAN','unexpected');\n");
    write(root, ".ai/verification.json", JSON.stringify({ schema_version: 1, review_required: false, runner: { command: process.execPath, args: ["worker.mjs"], timeout_ms: 5000, max_turns: 1, max_total_ms: 60000 }, checks: [{ id: "syntax", command: process.execPath, args: ["--check", "src/main.mjs"], kind: "typecheck", required: true, commit: true, parser: "exit", tool_version: process.version, timeout_ms: 5000 }] }));
  }
  git(root, "add", "."); git(root, "commit", "-qm", "test: fixture");
  if (pipeline) installVerificationPolicy({ target: root });
  return root;
}
function ownedFixture(t) {
  const root = fixture(t);
  const section = `${MANAGED_BEGIN}\nKit instructions\n${MANAGED_END}`;
  write(root, "AGENTS.md", `Human prefix\n${section}\nHuman suffix\n`);
  write(root, ".ai-agent-kit/installation.json", JSON.stringify({ managedFiles: [{ path: "AGENTS.md", mode: "managed-section", installedSha256: crypto.createHash("sha256").update(section).digest("hex") }] }));
  return root;
}

test("status and status-via-work never launch configured worker, including legacy task without saved route", async t => {
  const root = fixture(t, { pipeline: true }), output = [], io = { log: value => output.push(JSON.parse(value)) };
  createTask({ target: root, id: "LEGACY", goal: "Fix main value", orchestrate: false });
  const file = path.join(root, ".ai-agent-kit/runtime/tasks/LEGACY.json");
  const before = fs.readFileSync(file, "utf8"), source = fs.readFileSync(path.join(root, "src/main.mjs"), "utf8");
  assert.equal(await main(["status", "--target", root, "--id", "LEGACY", "--format", "json"], io), 0);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/WORKER_RAN")), false);
  routeTask({ target: root, id: "LEGACY" });
  assert.equal(await main(["work", "--target", root, "--id", "LEGACY", "--hint", "status", "--run", "--format", "json"], io), 0);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/WORKER_RAN")), false);
  assert.equal(fs.readFileSync(path.join(root, "src/main.mjs"), "utf8"), source);
});

test("unresolved routing cannot launch worker through public work or legacy runtime entry", async t => {
  const root = fixture(t, { pipeline: true }), output = [], io = { log: value => output.push(JSON.parse(value)) };
  assert.equal(await main(["work", "--target", root, "--id", "AMBIGUOUS", "--goal", "Please help", "--run", "--format", "json"], io), 1);
  assert.equal(output.at(-1).routing.status, "BLOCKED");
  assert.equal(await main(["status", "--target", root, "--id", "AMBIGUOUS", "--format", "json"], io), 0);
  assert.equal(output.at(-1).status, "BLOCKED");
  assert.match(output.at(-1).next_action, /target|scope|ambiguity|resolve/i);
  assert.equal(await main(["runtime", "task", "run", "--target", root, "--id", "AMBIGUOUS"], io), 1);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit/WORKER_RAN")), false);
  assert.equal(verificationDecision({ target: root, id: "AMBIGUOUS" }).status, "BLOCKED");
});

test("uninstall rejects redirected transaction storage before removing managed content", t => {
  const root = ownedFixture(t), outside = fixture(t), original = fs.readFileSync(path.join(root, "AGENTS.md"));
  fs.symlinkSync(outside, path.join(root, ".ai-agent-kit/transactions"), "dir");
  const before = fs.readdirSync(outside).sort();
  assert.throws(() => uninstallInstallation({ target: root, apply: true }), /Unsafe|symbolic|symlink/i);
  assert.deepEqual(fs.readdirSync(outside).sort(), before);
  assert.deepEqual(fs.readFileSync(path.join(root, "AGENTS.md")), original);
});

test("uninstall preserves externally hardlinked managed sections", t => {
  const root = ownedFixture(t), outside = fixture(t), original = fs.readFileSync(path.join(root, "AGENTS.md"));
  fs.linkSync(path.join(root, "AGENTS.md"), path.join(outside, "shared.md"));
  try { uninstallInstallation({ target: root, apply: true }); } catch (error) { assert.match(error.message, /link|regular|unsafe/i); }
  assert.deepEqual(fs.readFileSync(path.join(outside, "shared.md")), original);
});

test("recovery preflights all files before restoring any after intervening edits", t => {
  const root = ownedFixture(t), original = fs.readFileSync(path.join(root, "AGENTS.md"));
  const report = uninstallInstallation({ target: root, apply: true });
  write(root, ".ai-agent-kit/installation.json", '{"user":"new installation"}');
  const after = fs.readFileSync(path.join(root, "AGENTS.md"));
  assert.throws(() => recoverInstallation({ target: root, transaction: report.id }), /intervening edits/);
  assert.deepEqual(fs.readFileSync(path.join(root, "AGENTS.md")), after);
  assert.notDeepEqual(after, original);
});

test("unit worktree remaps the parent route and scope-only parent corrections invalidate its plan", async t => {
  const root = fixture(t, { pipeline: true });
  createTask({ target: root, id: "UNIT", goal: "Fix main value", orchestrate: false });
  routeTask({ target: root, id: "UNIT", subsystem: "src", scope: "existing" });
  const unit = { id: "main", purpose: "Fix main value", scope: "Main behavior", files: ["src/main.mjs"], acceptance: ["Value correct"], verification: ["Pinned syntax check"], risk: "Local module", recovery: "Revert unit" };
  planDeliveryUnits({ target: root, id: "UNIT", units: [unit] });
  const result = provisionDeliveryUnit({ target: root, taskId: "UNIT", unitId: "main", worktreeRoot: path.join(root, ".ai-agent-kit/worktrees") });
  t.after(() => { try { git(root, "worktree", "remove", "--force", result.unit.worktree); } catch {} });
  const child = JSON.parse(fs.readFileSync(path.join(result.unit.worktree, `.ai-agent-kit/runtime/tasks/${result.unit.verification_task_id}.json`)));
  assert.equal(child.workflow_routing.target, path.join(result.unit.worktree, "src"));
  assert.equal(child.workflow_routing.workspace_root, result.unit.worktree);
  assert.equal(verificationDecision({ target: result.unit.worktree, id: result.unit.verification_task_id }).blockers.some(reason => /outside.*repository/i.test(reason)), false);
  routeTask({ target: root, id: "UNIT", scope: "new_project" });
  const inspected = inspectDeliveryUnits({ target: root, id: "UNIT" });
  assert.match(inspected.units[0].blocker, /requirements changed/);
});

test("repeated public update planning does not rewrite unchanged managed sections or surrounding whitespace", async t => {
  const { planUpdate, applyUpdate } = await import("../src/update.mjs");
  const { gitignoreSection } = await import("../src/templates.mjs");
  const root = ownedFixture(t), agents = path.join(root, "AGENTS.md");
  fs.writeFileSync(agents, `User prefix with trailing spaces  \n\n${MANAGED_BEGIN}\nKit instructions\n${MANAGED_END}\n\nUser suffix  \n\n`);
  fs.writeFileSync(path.join(root, ".gitignore"), gitignoreSection());
  const before = fs.readFileSync(agents);
  const deps = { scaffoldFiles: new Map([["AGENTS.md", "Kit instructions\n\n"]]), packageVersion: "2.0.0" };
  for (let pass = 0; pass < 2; pass++) {
    const plan = planUpdate({ target: root }, deps);
    assert.equal(plan.decisions.find(entry => entry.path === "AGENTS.md").action, "UNCHANGED");
    applyUpdate({ target: root, apply: true }, deps);
    assert.deepEqual(fs.readFileSync(agents), before);
  }
});
