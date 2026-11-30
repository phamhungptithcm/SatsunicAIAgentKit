import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { spawnCommandSync } from "../src/command.mjs";
import test from "node:test";
import { loadHarnessMatrix, validateHarnessMatrix } from "../scripts/harness/catalog.mjs";
import { assertCanonicalCiPolicy } from "../scripts/harness/ci-policy.mjs";
import { detectNpmPipeline } from "../src/pipeline-policy.mjs";
import crypto from "node:crypto";
import { assertFrozenArchive } from "../scripts/harness/frozen-archive.mjs";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification } from "../src/verification.mjs";
import { deliveryCandidate, runDeliveryCheck } from "../src/delivery-evidence.mjs";
import { parseNodeReferenceProcess } from "../scripts/reference/node.mjs";
import { releasePreflight, releaseReadiness } from "../scripts/release-readiness.mjs";
import { generateSbom } from "../scripts/generate-sbom.mjs";
const source = path.resolve(import.meta.dirname, "..");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-harness-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.mkdirSync(path.join(root, ".ai"));
  fs.writeFileSync(path.join(root, ".gitignore"), ".ai-agent-kit/\n");
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "fixture", version: "1.0.0", scripts: { test: "node --test", "check:release": "node --test" } }));
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"lockfileVersion":3}');
  return root;
}
function writePolicy(root, policy) { fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify(policy)); }

test("SBOM bytes survive merge metadata and a source-only checkout", t => {
  const root = fixture(t);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  pkg.config = { source_date_epoch: 1767225600 };
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
  const git = (args, date) => execFileSync("git", args, { cwd: root, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  git(["config", "user.name", "SBOM fixture"]);
  git(["config", "user.email", "sbom@example.invalid"]);
  git(["add", "."]);
  git(["commit", "-qm", "source"], "2026-01-01T00:00:00Z");
  const read = () => fs.readFileSync(generateSbom({ root }), "utf8");
  const before = read();
  git(["commit", "--allow-empty", "-qm", "merge metadata"], "2026-02-01T00:00:00Z");
  assert.equal(read(), before, "Commit metadata must not change build output");
  fs.rmSync(path.join(root, ".git"), { recursive: true, force: true });
  assert.equal(read(), before, "Source-only packaging must preserve SBOM bytes");
});

test("SBOM honors explicit source epoch and rejects invalid timestamps", t => {
  const root = fixture(t), original = process.env.SOURCE_DATE_EPOCH;
  t.after(() => { if (original === undefined) delete process.env.SOURCE_DATE_EPOCH; else process.env.SOURCE_DATE_EPOCH = original; });
  process.env.SOURCE_DATE_EPOCH = "1767225600";
  assert.equal(JSON.parse(fs.readFileSync(generateSbom({ root }))).creationInfo.created, "2026-01-01T00:00:00.000Z");
  for (const value of ["-1", "invalid", "253402300800", "1.5"]) {
    process.env.SOURCE_DATE_EPOCH = value;
    assert.throws(() => generateSbom({ root }), /valid epoch second/);
  }
});

test("harness inventory covers every existing suite, supported platform and registered host", () => {
  const result = validateHarnessMatrix(source);
  assert.equal(result.status, "PASSED");
  assert.equal(result.mapped_test_files, fs.readdirSync(path.join(source, "test")).filter(file => file.endsWith(".test.mjs")).length);
  assert.equal(loadHarnessMatrix().rows.filter(row => row.id.startsWith("platform-")).length, 9);
  assert.equal(loadHarnessMatrix().rows.filter(row => row.id.startsWith("host-")).length, 12);
});

test("matrix rejects omitted, duplicated and missing tests, platforms and hosts", () => {
  const catalog = loadHarnessMatrix();
  for (const changed of [
    { ...catalog, rows: catalog.rows.filter(row => row.id !== "tests-verification") },
    { ...catalog, rows: [...catalog.rows, catalog.rows[0]] },
    { ...catalog, rows: catalog.rows.filter(row => row.id !== "platform-win32-node22") },
    { ...catalog, rows: catalog.rows.filter(row => row.id !== "host-codex") },
    { ...catalog, rows: [...catalog.rows, { id: "missing-suite", level: "LOCAL_BEHAVIOR", area: "test", check_id: "test", expectation: "pass", files: ["test/not-real.test.mjs"] }] }
  ]) assert.throws(() => validateHarnessMatrix(source, changed));
});

test("CI preserves canonical obligations and accepts only unconditional required release extensions", t => {
  const root = fixture(t);
  fs.copyFileSync(path.join(source, "package.json"), path.join(root, "package.json"));
  const canonical = JSON.parse(fs.readFileSync(path.join(source, ".ai/verification.json")));
  writePolicy(root, canonical); assert.doesNotThrow(() => assertCanonicalCiPolicy(root));
  const extra = { ...canonical.checks[0], id: "release-host-codex", tier: "release", commit: false };
  writePolicy(root, { ...canonical, checks: [...canonical.checks, extra] });
  assert.doesNotThrow(() => assertCanonicalCiPolicy(root));
  for (const bad of [
    { ...canonical, review_required: false },
    { ...canonical, checks: canonical.checks.slice(1) },
    { ...canonical, checks: [{ ...canonical.checks[0], required: false }, ...canonical.checks.slice(1)] },
    ...[{ required: false }, { tier: "handoff" }, { triggers: { paths: ["never/**"] } }].map(change => ({ ...canonical, checks: [...canonical.checks, { ...extra, ...change }] }))
  ]) { writePolicy(root, bad); assert.throws(() => assertCanonicalCiPolicy(root), /canonical/); }
});

test("CI requires v2 handoff checks independently of the unchanged baseline command", t => {
  const root = fixture(t);
  const manifest = JSON.parse(fs.readFileSync(path.join(source, "package.json")));
  const policy = JSON.parse(fs.readFileSync(path.join(source, ".ai/verification.json")));
  const writeManifest = value => fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(value));
  writeManifest(manifest);
  const baseline = detectNpmPipeline(root).checks;
  assert.ok(baseline.some(check => check.id === "typecheck"));
  assert.equal(manifest.scripts.typecheck, "node scripts/typecheck.mjs");
  writePolicy(root, policy);
  assert.doesNotThrow(() => assertCanonicalCiPolicy(root));
  for (const name of ["harness:inventory", "eval:developer", "quality:node"]) {
    const id = name.replaceAll(":", "-");
    assert.ok(!baseline.some(check => check.id === id), `${name} must be enforced separately`);
    for (const change of [null, { required: false }, { tier: "release" }, { triggers: { paths: ["never/**"] } }, { args: ["run", "test"] }]) {
      const checks = policy.checks.flatMap(check => check.id !== id ? [check] : change ? [{ ...check, ...change }] : []);
      writePolicy(root, { ...policy, checks });
      assert.throws(() => assertCanonicalCiPolicy(root), /canonical/, `${name} must not be omitted or weakened`);
    }
    writePolicy(root, policy);
    const scripts = { ...manifest.scripts }; delete scripts[name];
    writeManifest({ ...manifest, scripts });
    assert.throws(() => assertCanonicalCiPolicy(root), /canonical CI extension script/);
    writeManifest(manifest);
  }
});

test("public release gate rejects missing authority even if a hand-authored matrix says passed", t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, ".ai-agent-kit/harness"), { recursive: true });
  fs.writeFileSync(path.join(root, ".ai-agent-kit/harness/matrix-report.json"), JSON.stringify({ status: "PASSED", release_status: "PASSED" }));
  const before = fs.readFileSync(path.join(root, "package.json"));
  const result = spawnSync(process.execPath, [path.join(source, "scripts/release-readiness.mjs"), "--archive"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "BLOCKED");
  assert.match(report.blockers.join(" "), /release pipeline/);
  assert.deepEqual(fs.readFileSync(path.join(root, "package.json")), before);
  assert.equal(releaseReadiness({ target: root }).status, "BLOCKED");
});

test("publish path runs release scope and both readiness gates before npm publication", () => {
  const workflow = fs.readFileSync(path.join(source, ".github/workflows/npm-publish.yml"), "utf8").replaceAll("\r\n", "\n");
  const publishStart = workflow.indexOf("\n  publish:\n");
  const referenceStart = workflow.indexOf("\n  release-references:\n");
  assert.ok(referenceStart >= 0 && publishStart > referenceStart);
  const publishJob = workflow.slice(publishStart);
  const referencesJob = workflow.slice(referenceStart, publishStart);
  assert.match(workflow, /name: Release configuration preflight/);
  assert.match(workflow, /run: node scripts\/release-readiness\.mjs --preflight/);
  for (const job of ["validate", "cross-platform-smoke", "release-references"]) {
    const section = workflow.split(`\n  ${job}:\n`)[1].split(/\n  [a-z-]+:\n/)[0];
    assert.match(section, /needs: release-preflight/);
    assert.match(section, /!cancelled\(\) && \(needs.release-preflight.result == 'success' \|\| needs.release-preflight.result == 'skipped'\)/);
  }
  assert.match(publishJob, /needs:[\s\S]*?- release-preflight/);
  assert.match(referencesJob, /runs-on: ubuntu-24\.04/);
  assert.match(publishJob, /runs-on: ubuntu-24\.04/);
  assert.match(referencesJob, /uses: \.\/\.github\/actions\/setup-release-references/);
  assert.match(referencesJob, /run: npm run check:release/);
  assert.doesNotMatch(referencesJob, /continue-on-error/);
  assert.match(publishJob, /needs:[\s\S]*?- release-references/);
  assert.ok(publishJob.indexOf("uses: ./.github/actions/setup-release-references") < publishJob.indexOf("node scripts/ci-verification.mjs --tier release"));
  assert.match(publishJob, /uses: \.\/\.github\/actions\/setup-release-references/);
  const commands = ["node scripts/ci-verification.mjs --tier release", "node scripts/release-readiness.mjs\n", "node scripts/freeze-release-candidate.mjs", "node scripts/release-readiness.mjs --archive", "npm publish .ai-agent-kit/release-candidate/package.tgz"];
  let position = -1;
  for (const command of commands) { const next = publishJob.indexOf(command); assert.ok(next > position, `Missing or out-of-order gate: ${command}`); position = next; }
  assert.doesNotMatch(publishJob, /continue-on-error/);
  assert.match(workflow, /node-version: \[20, 22, 24\]/);
  assert.ok(workflow.includes('"[0-9]*.[0-9]*.[0-9]*"'), "literal 2.0.0 tags trigger the guarded release path");
  assert.ok(workflow.includes('tag_version="${GITHUB_REF_NAME#v}"'));
});

test("release preflight reports configuration gaps without creating verification state", t => {
  const root = fixture(t);
  for (const file of ["package.json", ".ai/verification.json"]) fs.copyFileSync(path.join(source, file), path.join(root, file));
  fs.mkdirSync(path.join(root, "test"));
  for (const row of loadHarnessMatrix().rows) for (const file of row.files ?? []) fs.writeFileSync(path.join(root, file), "");
  const policyPath = path.join(root, ".ai/verification.json"), before = fs.readFileSync(policyPath);
  const run = (...args) => spawnSync(process.execPath, [path.join(source, "scripts/release-readiness.mjs"), ...args], { cwd: root, encoding: "utf8" });
  const missing = run("--preflight");
  assert.equal(missing.status, 1, missing.stderr);
  const report = JSON.parse(missing.stdout);
  assert.equal(report.status, "BLOCKED");
  assert.equal(report.blockers.length, loadHarnessMatrix().rows.filter(row => row.level === "EXTERNAL_REQUIRED").length);
  assert.deepEqual(fs.readFileSync(policyPath), before);
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit")), false);

  const policy = JSON.parse(before);
  // Synthetic configuration exercises the preflight contract, not live adapters.
  const extensions = loadHarnessMatrix().rows.filter(row => row.level === "EXTERNAL_REQUIRED").map(row => ({ ...policy.checks[0], id: row.check_id, tier: "release" }));
  writePolicy(root, { ...policy, checks: [...policy.checks, ...extensions] });
  const configured = run("--preflight");
  assert.equal(configured.status, 0, configured.stderr);
  assert.equal(JSON.parse(configured.stdout).status, "CONFIGURED");
  assert.equal(JSON.parse(configured.stdout).scope, "CONFIGURATION_ONLY_NOT_RELEASE_APPROVAL");
  assert.equal(fs.existsSync(path.join(root, ".ai-agent-kit")), false);
  assert.equal(run().status, 1, "Configuration must never substitute for release evidence");
  assert.notEqual(run("--preflight", "--archive").status, 0);
  for (const change of [{ required: false }, { tier: "handoff" }, { triggers: { paths: ["never/**"] } }]) {
    writePolicy(root, { ...policy, checks: [...policy.checks, { ...extensions[0], ...change }, ...extensions.slice(1)] });
    assert.equal(releasePreflight({ target: root }).status, "BLOCKED");
  }
});

test("actual local security finding remains failed when advisory lookup is unavailable", t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "unsafe.mjs"), "export function unsafe(source) { return eval(source); }\n");
  const output = path.join(root, ".ai-agent-kit/security");
  const result = spawnSync(process.execPath, [path.join(source, "scripts/reference/security.mjs"), "--target", root], { cwd: root, encoding: "utf8", env: { ...process.env, AAK_REFERENCE_OUTPUT: output }, timeout: 30000 });
  assert.equal(result.status, 1);
  const report = JSON.parse(fs.readFileSync(path.join(output, "security-reference.json")));
  // Tool absence is explicit in environments without optional reference dependencies.
  if (!fs.existsSync(path.join(source, "test/reference-security/node_modules/eslint/lib/api.js"))) {
    assert.equal(report.status, "UNAVAILABLE"); return;
  }
  assert.equal(report.local_status, "FAILED");
  assert.equal(report.advisory_status, "UNAVAILABLE");
  assert.equal(report.status, "FAILED");
  assert.ok(report.findings.some(finding => finding.rule === "security/detect-eval-with-expression"));
});

test("frozen archive rejects drift and substituted bytes even with a recomputed manifest hash", t => {
  const root = fixture(t);
  const directory = path.join(root, ".ai-agent-kit/release-candidate");
  fs.mkdirSync(directory, { recursive: true });
  const packed = spawnCommandSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", directory], { cwd: root, encoding: "utf8", env: { ...process.env, npm_config_cache: path.join(root, ".ai-agent-kit/cache") }, timeout: 30000 });
  assert.equal(packed.status, 0, packed.stderr);
  fs.renameSync(path.join(directory, JSON.parse(packed.stdout)[0].filename), path.join(directory, "package.tgz"));
  const archive = path.join(directory, "package.tgz"), file = path.join(directory, "manifest.json");
  const manifest = { schema_version: 2, package_name: "fixture", version: "1.0.0", archive: "package.tgz", candidate: deliveryCandidate(root), sha256: crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex") };
  fs.writeFileSync(file, JSON.stringify(manifest));
  assert.equal(assertFrozenArchive(root).status, "PASSED");
  fs.writeFileSync(path.join(root, "new-source.mjs"), "export const changed = true;\n");
  assert.throws(() => assertFrozenArchive(root), /stale/);
  fs.rmSync(path.join(root, "new-source.mjs"));
  fs.writeFileSync(archive, "substituted package");
  assert.throws(() => assertFrozenArchive(root), /altered/);
  manifest.sha256 = crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
  fs.writeFileSync(file, JSON.stringify(manifest));
  assert.throws(() => assertFrozenArchive(root), /do not match/);
});

test("real green handoff and release checks cannot replace missing matrix evidence or signed review", t => {
  const root = fixture(t);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  pkg.scripts = Object.fromEntries(["test", "check:release", "harness:inventory", "eval:developer", "quality:node", "quality:react", "quality:spring", "quality:security"].map(name => [name, "node check.mjs"]));
  pkg.scripts.check = "npm test && npm run harness:inventory && npm run eval:developer && npm run quality:node";
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
  fs.writeFileSync(path.join(root, "check.mjs"), "import assert from 'node:assert/strict'; assert.equal(2+3,5);\n");
  fs.mkdirSync(path.join(root, "test"));
  // Inventory placeholders exist only in this disposable gate fixture, never as
  // substitute coverage/evidence for the real release candidate.
  for (const file of loadHarnessMatrix().rows.flatMap(row => row.files ?? [])) fs.writeFileSync(path.join(root, file), "// Gate fixture inventory\n");
  writePolicy(root, detectNpmPipeline(root));
  createTask({ target: root, id: "CI-VERIFICATION", goal: "Exercise release boundary", acceptanceCriteria: ["Release cannot use handoff or unsigned claims"], orchestrate: false });
  installVerificationPolicy({ target: root });
  assert.equal(runVerification({ target: root, id: "CI-VERIFICATION", tier: "handoff" }).status, "PASSED");
  const handoff = releaseReadiness({ target: root });
  assert.equal(handoff.status, "BLOCKED");
  assert.ok(handoff.blockers.some(reason => reason.includes("release pipeline")));
  assert.equal(runVerification({ target: root, id: "CI-VERIFICATION", tier: "release" }).status, "PASSED");
  const release = releaseReadiness({ target: root });
  assert.equal(release.status, "BLOCKED");
  assert.ok(release.blockers.some(reason => reason.includes("independently signed review")));
  for (const row of loadHarnessMatrix().rows.filter(row => row.level === "EXTERNAL_REQUIRED")) assert.ok(release.blockers.some(reason => reason.startsWith(row.id + ":")), row.id);
});

test("check deleting its task requirements records STALE even when the subprocess exits zero", t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs'; fs.unlinkSync('.ai-agent-kit/runtime/tasks/DELETE-REQUIREMENTS.json');\n");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json")));
  pkg.scripts = { test: "node check.mjs" };
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
  writePolicy(root, detectNpmPipeline(root));
  createTask({ target: root, id: "DELETE-REQUIREMENTS", goal: "Protect requirements", acceptanceCriteria: ["Deleted requirements cannot produce passing evidence"], orchestrate: false });
  installVerificationPolicy({ target: root });
  const receipt = runDeliveryCheck({ target: root, id: "DELETE-REQUIREMENTS", check: "test", command: "npm", args: ["run", "test"], authorized: true });
  assert.equal(receipt.exit_code, 0);
  assert.equal(receipt.candidate_unchanged, false);
  assert.equal(receipt.status, "STALE");
});

test("Node reference preserves unavailable environments and rejects malformed or contradictory subprocess output", () => {
  assert.throws(() => parseNodeReferenceProcess({ status: 1, stdout: JSON.stringify({ status: "UNAVAILABLE", reason: "listen EPERM" }) }), error => error.unavailable === true && /EPERM/.test(error.message));
  assert.throws(() => parseNodeReferenceProcess({ status: 1, stdout: "", stderr: "listen denied" }), /invalid JSON.*listen denied/);
  assert.throws(() => parseNodeReferenceProcess({ status: 1, stdout: JSON.stringify({ status: "PASSED", violations: [] }) }), /inconsistent/);
  assert.equal(parseNodeReferenceProcess({ status: 1, stdout: JSON.stringify({ status: "FAILED", violations: ["seeded-regression"] }) }).status, "FAILED");
});
