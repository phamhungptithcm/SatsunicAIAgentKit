import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { verificationPlan, assertJobResults, changedFiles } from "../scripts/ci/plan.mjs";
import { releaseIntent, compareStableVersions, assertVersionUnpublished } from "../scripts/ci/release-intent.mjs";
import { assertWorkflowContract } from "../scripts/ci/workflow-contract.mjs";
import { runSmokeCommand, SMOKE_COMMAND_TIMEOUT_MS, NPM_UPDATE_SUITE_TIMEOUT_MS } from "../scripts/harness/smoke-command.mjs";

const source = path.resolve(import.meta.dirname, "..");
function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-ci-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("work checks retain canonical validation and broaden platform or unknown changes", () => {
  const docs = verificationPlan({ tier: "work", files: ["README.md", "docs/installation.md"] });
  assert.deepEqual(docs.linux, [24]); assert.equal(docs.runtime, false); assert.equal(docs.full, false);
  const code = verificationPlan({ tier: "work", files: ["src/cli.mjs"] });
  assert.deepEqual(code.linux, [24]); assert.deepEqual(code.platforms, [24]); assert.equal(code.runtime, true); assert.equal(code.references, true);
  assert.equal(verificationPlan({ tier: "work", files: ["src/scm/svn.mjs"] }).svn, true);
  for (const files of [null, ["unrecognized.cfg"], ["package-lock.json"], [".ai/verification.json"], ["scripts/ci/plan.mjs"], [".github/workflows/ci.yml"]]) {
    const plan = verificationPlan({ tier: "work", files });
    assert.equal(plan.tier, "release"); assert.deepEqual(plan.linux, [20, 22, 24]); assert.deepEqual(plan.platforms, [20, 22, 24]);
    assert.ok(Object.values(plan.expected).every(result => result === "success"));
  }
  assert.throws(() => verificationPlan({ tier: "typo", files: [] }), /Unknown/);
  const integration = verificationPlan({ tier: "integration", files: ["README.md"] });
  assert.deepEqual(integration.linux, [20, 22, 24]); assert.equal(integration.full, false); assert.equal(integration.svn, true);
});

test("required gate rejects missing, failed, cancelled and unexpected skipped checks", () => {
  for (const tier of ["work", "integration", "release"]) {
    const { expected } = verificationPlan({ tier, files: ["README.md"] });
    const needs = { plan: { result: "success" }, ...Object.fromEntries(Object.entries(expected).map(([id, result]) => [id, { result }])) };
    assert.doesNotThrow(() => assertJobResults(expected, needs));
    for (const id of Object.keys(needs)) {
      for (const result of ["failure", "cancelled", "skipped"]) {
        if (needs[id].result === result) continue;
        assert.throws(() => assertJobResults(expected, { ...needs, [id]: { result } }));
      }
      const missing = { ...needs }; delete missing[id]; assert.throws(() => assertJobResults(expected, missing));
    }
    assert.throws(() => assertJobResults({}, needs));
    assert.throws(() => assertJobResults(expected, { ...needs, hidden: { result: "success" } }));
  }
});

test("change selection uses actual Git trees and fails closed when history is unavailable", t => {
  const root = temporary(t), git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q"); fs.writeFileSync(path.join(root, "README.md"), "base"); git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--no-gpg-sign", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  fs.mkdirSync(path.join(root, "src")); fs.writeFileSync(path.join(root, "src/cli.mjs"), "// changed"); git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--no-gpg-sign", "-qm", "candidate");
  assert.deepEqual(changedFiles(root, base), ["src/cli.mjs"]);
  assert.equal(changedFiles(root, "not-a-sha"), null); assert.equal(changedFiles(root, "0".repeat(40)), null);
});

const intent = (patch = {}) => releaseIntent({ eventName: "push", ref: "refs/heads/main", before: { name: "@example/kit", version: "2.1.0" }, current: { name: "@example/kit", version: "2.2.0" }, changelog: "# Changelog\n\n## 2.2.0\n\nChanges.", ...patch });
test("only an intentional main version increase can request publication", () => {
  assert.equal(intent().publish, true);
  assert.equal(intent({ current: { name: "@example/kit", version: "2.1.0" } }).publish, false);
  for (const patch of [{ eventName: "pull_request" }, { eventName: "workflow_dispatch" }, { ref: "refs/heads/dev" }, { ref: "refs/tags/v2.2.0" }, { before: null }, { changelog: "## 2.2.01" }, { current: { name: "wrong", version: "2.2.0" } }, { current: { name: "@example/kit", version: "2.0.0" } }, { current: { name: "@example/kit", version: "2.2.0-rc.1" } }]) assert.throws(() => intent(patch));
  assert.equal(compareStableVersions("2.10.0", "2.9.0"), 1); assert.equal(compareStableVersions("3.0.0", "2.99.99"), 1);
  assert.throws(() => compareStableVersions("02.1.0", "2.1.0"));
});

test("release preflight never treats a registry outage or existing version as a new upload", async () => {
  const candidate = { name: "@example/kit", version: "2.2.0" };
  await assertVersionUnpublished(candidate, async () => ({ status: 404 }));
  await assert.rejects(assertVersionUnpublished(candidate, async () => ({ status: 200, ok: true })), /retained artifact/);
  for (const status of [401, 403, 429, 500]) await assert.rejects(assertVersionUnpublished(candidate, async () => ({ status })), /registry returned/);
  await assert.rejects(assertVersionUnpublished(candidate, async () => { throw Error("network failure"); }), /network failure/);
});

test("automatic event ownership has no push/PR, tag/release, or reusable-workflow duplication", () => {
  assertWorkflowContract(source);
  const ci = fs.readFileSync(path.join(source, ".github/workflows/ci.yml"), "utf8");
  const release = fs.readFileSync(path.join(source, ".github/workflows/npm-publish.yml"), "utf8");
  const on = text => text.split("\non:\n")[1].split("\npermissions:")[0];
  const owns = (text, event, branch) => {
    const block = (`\n${on(text)}`).split(`\n  ${event}:`)[1];
    if (block === undefined) return false;
    const scope = block.split(/\n  [a-z_]+:/)[0];
    const branches = scope.match(/branches: \[([^\]]+)\]/)?.[1].split(/,\s*/);
    return !branches || branches.includes(branch);
  };
  for (const [event, branch, count] of [["push", "feature", 0], ["push", "dev", 0], ["push", "main", 1], ["push", "v2.2.0", 0], ["pull_request", "dev", 1], ["pull_request", "main", 1], ["merge_group", "main", 1], ["release", "main", 0], ["workflow_run", "main", 0]]) {
    assert.equal([ci, release].filter(text => owns(text, event, branch)).length, count, `${event}/${branch}`);
  }
  assert.match(ci, /github.event.action != 'edited' \|\| github.event.changes.base != null/);
  assert.doesNotMatch(ci, /ready_for_review|labeled|unlabeled/);
});

test("workflow contract rejects duplicate triggers, weakened gates and artifact substitution", t => {
  const root = temporary(t); fs.cpSync(path.join(source, ".github/workflows"), path.join(root, ".github/workflows"), { recursive: true });
  const mutations = [
    ["ci.yml", "  merge_group:", "  push:\n    branches: [main]\n  merge_group:"],
    ["verify.yml", "  workflow_call:", "  push:\n  workflow_call:"],
    ["svn.yml", "  workflow_call:", "  pull_request:\n  workflow_call:"],
    ["ci.yml", "cancel-in-progress: true", "cancel-in-progress: false"],
    ["ci.yml", "format('metadata-{0}', github.run_id)", "github.event.pull_request.number"],
    ["ci.yml", "node scripts/ci/metadata-gate.mjs", "echo passed"],
    ["ci.yml", 'test "$PASSED" = true', 'echo skipped'],
    ["verify.yml", "node scripts/ci/plan.mjs gate", "echo passed"],
    ["verify.yml", "Baseline verification script changed", "Baseline guard disabled"],
    ["npm-publish.yml", "queue: max", "queue: single"],
    ["npm-publish.yml", "needs: [intent, verify, required-suite]", "needs: [intent, verify]"],
    ["npm-publish.yml", "artifact-ids: ${{ needs.verify.outputs.artifact-id }}", "name: arbitrary-artifact"],
    ["npm-publish.yml", "node scripts/verify-published-package.mjs", "echo passed"]
  ];
  for (const [name, before, after] of mutations) {
    const file = path.join(root, ".github/workflows", name), original = fs.readFileSync(file, "utf8");
    assert.ok(original.includes(before), before); fs.writeFileSync(file, original.replace(before, after));
    assert.throws(() => assertWorkflowContract(root), `${name}: ${before}`); fs.writeFileSync(file, original);
  }
});

test("packed-smoke module import accepts paths with spaces and URL metacharacters", t => {
  const root = temporary(t), file = path.join(root, "quality # percent %.mjs"); fs.writeFileSync(file, "export const value = 42;");
  // Execute the same file-URL conversion in a real subprocess. The Windows CI
  // smoke executes this path on Windows too, without invoking a shell.
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", 'import {pathToFileURL} from "node:url"; const module = await import(pathToFileURL(process.argv[1]).href); console.log(module.value)', file], { encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr); assert.equal(child.stdout.trim(), "42");
  const smoke = fs.readFileSync(path.join(source, "scripts/smoke-packed.mjs"), "utf8");
  assert.match(smoke, /JSON.stringify\(pathToFileURL\(qualityModule\).href\)/); assert.match(smoke, /runSmokeCommand\(command, args/); assert.doesNotMatch(smoke, /shell: true|shell: process.platform/);
});

test("packed smoke distinguishes suite budgets and reports actual subprocess failures", () => {
  assert.ok(NPM_UPDATE_SUITE_TIMEOUT_MS > 240000, "The suite must outlive one of its own command budgets");
  assert.ok(NPM_UPDATE_SUITE_TIMEOUT_MS > SMOKE_COMMAND_TIMEOUT_MS);
  const smoke = fs.readFileSync(path.join(source, "scripts/smoke-packed.mjs"), "utf8");
  assert.match(smoke, /scripts\/smoke-npm-update.mjs"\)\], workspace, \{ timeout: NPM_UPDATE_SUITE_TIMEOUT_MS \}/);
  assert.throws(() => runSmokeCommand(process.execPath, ["-e", "setInterval(() => {}, 1000)"], source, { timeout: 100 }), /"error":"ETIMEDOUT"/);
  assert.throws(() => runSmokeCommand(process.execPath, ["-e", 'console.log("progress-before-failure"); console.error("assertion-detail"); process.exit(7)'], source), error => {
    assert.match(error.message, /"status":7/);
    assert.match(error.message, /progress-before-failure/);
    assert.match(error.message, /assertion-detail/);
    return true;
  });
  assert.equal(runSmokeCommand(process.execPath, ["-e", 'console.log("expected-negative-case"); process.exit(7)'], source, { expectedStatus: 7 }).stdout.trim(), "expected-negative-case");
  assert.throws(() => runSmokeCommand("aak-missing-command-fixture", [], source), /ENOENT/);
  for (const timeout of [0, -1, NaN, Infinity]) assert.throws(() => runSmokeCommand(process.execPath, [], source, { timeout }), /positive finite/);
});

test("metadata gate reuses only successful verification of the exact source and target", async () => {
  const { verifyMetadata } = await import("../scripts/ci/metadata-gate.mjs");
  const pr = { number: 119, head: { sha: "a".repeat(40), repo: { id: 1 } }, base: { sha: "b".repeat(40), ref: "main", repo: { id: 1 } } };
  const event = { action: "edited", changes: { body: {} }, pull_request: pr };
  const run = { id: 10, event: "pull_request", path: ".github/workflows/ci.yml", repository: { full_name: "owner/repo" }, head_sha: pr.head.sha, pull_requests: [pr], status: "completed", conclusion: "success" };
  const jobs = ["verify / plan", "verify / gate", "required-suite"].map(name => ({ name, conclusion: "success" }));
  const verify = (patch = {}) => verifyMetadata(patch.event ?? event, { repository: "owner/repo", runId: 20, attempts: 2, sleep: async () => {}, api: async route => {
    if (route.startsWith("/pulls/")) return patch.current ?? pr;
    if (route.includes("/jobs?")) return { total_count: patch.count ?? 3, jobs: patch.jobs ?? jobs };
    return { workflow_runs: patch.runs ?? [run] };
  } });
  assert.equal((await verify()).reused_run, 10);
  for (const mutation of [
    { head_sha: "x" }, { repository: { full_name: "other/repo" } }, { event: "workflow_dispatch" },
    { path: ".github/workflows/other.yml" }, { id: 21 }, { conclusion: "failure" },
    { pull_requests: [{ ...pr, base: { ...pr.base, ref: "dev" } }] },
    { pull_requests: [{ ...pr, base: { ...pr.base, sha: "c".repeat(40) } }] },
    { pull_requests: [{ ...pr, head: { ...pr.head, repo: { id: 2 } } }] }
  ]) await assert.rejects(verify({ runs: [{ ...run, ...mutation }] }));
  for (const conclusion of ["skipped", "cancelled", "failure", null]) {
    await assert.rejects(verify({ jobs: jobs.map(job => job.name === "verify / gate" ? { ...job, conclusion } : job) }));
  }
  await assert.rejects(verify({ jobs: [{ name: "verify", conclusion: "skipped" }] }));
  await assert.rejects(verify({ count: 101 }));
  await assert.rejects(verify({ event: { ...event, changes: { base: {} } } }));
  await assert.rejects(verify({ current: { ...pr, base: { ...pr.base, ref: "dev" } } }));
  await assert.rejects(verify({ runs: [{ ...run, status: "in_progress", conclusion: null }] }), /still pending/);
  // Never fall back to an older passing run after a newer verification failed.
  await assert.rejects(verify({ runs: [run, { ...run, id: 11, conclusion: "failure" }] }));
  let polls = 0;
  const result = await verifyMetadata(event, { repository: "owner/repo", runId: 20, attempts: 2, sleep: async () => {}, api: async route => {
    if (route.startsWith("/pulls/")) return pr;
    if (route.includes("/jobs?")) return { total_count: jobs.length, jobs };
    return { workflow_runs: [{ ...run, status: ++polls === 1 ? "in_progress" : "completed" }] };
  } });
  assert.equal(result.status, "PASSED"); assert.equal(polls, 2);
});
