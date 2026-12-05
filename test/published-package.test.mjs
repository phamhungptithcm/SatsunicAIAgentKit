import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { spawnCommandSync } from "../src/command.mjs";
import { inspectReleasePackage, publishReleasePackage, assertForwardPublication } from "../scripts/publish-package.mjs";
import { finalizeGithubRelease } from "../scripts/github-release.mjs";
import { verifyPublishedPackage } from "../src/published-package.mjs";

const bytes = Buffer.from("fixture tarball"); const options = { packageName: "@hunpeolabs/ai-agent-kit", version: "1.5.0", expectedBytes: bytes };
function provider(change = {}) {
  return async (url) => url.includes("/-/") ? { ok: true, arrayBuffer: async () => bytes } : { ok: true, text: async () => JSON.stringify({ name: options.packageName, version: options.version, dist: { integrity: `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`, tarball: "https://registry.npmjs.org/@hunpeolabs/ai-agent-kit/-/ai-agent-kit-1.5.0.tgz", ...change } }) };
}
test("post-publish sanity checks exact registry bytes and exercises a clean installed CLI", async () => {
  const calls = [];
  const result = await verifyPublishedPackage(options, { fetch: provider(), execute: (command, args) => { calls.push([command, args]); return { status: 0, stdout: args.includes("--version") ? "1.5.0\n" : "fixture execution" }; } });
  assert.equal(calls[0][0], "git"); assert.equal(calls[1][0], process.platform === "win32" ? "npm.cmd" : "npm");
  assert.equal(result.status, "PASSED"); assert.equal(result.evidence_level, "REGISTRY_READBACK_AND_CLEAN_INSTALL"); assert.ok(calls.some(([, args]) => args.includes("--dry-run"))); assert.ok(calls.some(([, args]) => args.includes("status"))); assert.ok(calls.some(([, args]) => args.includes("update")));
});

test("publication uploads once, resumes identical uploads, and never overwrites an existing version", async () => {
  const candidate = { name: options.packageName, version: options.version, archive: "tested.tgz", integrity: "sha512-fixture" };
  let uploads = 0;
  const publish = archive => { assert.equal(archive, candidate.archive); uploads++; return { status: 0 }; };
  const missing = async () => ({ status: 404 });
  assert.equal((await publishReleasePackage(candidate, { request: missing, publish })).status, "UPLOADED_AWAITING_READBACK");
  assert.equal(uploads, 1);
  const exists = integrity => async () => ({ ok: true, text: async () => JSON.stringify({ name: candidate.name, version: candidate.version, dist: { integrity } }) });
  assert.equal((await publishReleasePackage(candidate, { request: exists(candidate.integrity), publish })).status, "ALREADY_PUBLISHED");
  await assert.rejects(publishReleasePackage(candidate, { request: exists("different"), publish }), /different bytes/);
  assert.equal((await publishReleasePackage(candidate, { request: exists("different"), publish, allowExistingVersion: true })).status, "SKIPPED_VERSION_EXISTS");
  for (const status of [401, 403, 429, 500]) await assert.rejects(publishReleasePackage(candidate, { request: async () => ({ status }), publish }), /no publication attempted/);
  assert.equal(uploads, 1);
  await assert.rejects(publishReleasePackage(candidate, { request: missing, publish: () => ({ status: 1 }) }), /npm rejected/);
});

function archiveFixture(t) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "aak-publish-test-"));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const root = path.join(temporary, "repo"); fs.mkdirSync(root);
  const pkg = { name: "@example/release-fixture", version: "2.0.0", repository: { url: "git+https://github.com/example/repo.git" } };
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg));
  const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git(["init", "-q"]); git(["add", "package.json"]);
  git(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--no-gpg-sign", "-qm", "fixture"]);
  const commit = git(["rev-parse", "HEAD"]), directory = path.join(root, ".ai-agent-kit/release-candidate");
  fs.mkdirSync(directory, { recursive: true });
  const packed = spawnCommandSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary], { cwd: root, encoding: "utf8", env: { ...process.env, npm_config_cache: path.join(temporary, "cache") } });
  assert.equal(packed.status, 0, packed.stderr);
  fs.renameSync(path.join(temporary, JSON.parse(packed.stdout)[0].filename), path.join(directory, "package.tgz"));
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(path.join(directory, "package.tgz"))).digest("hex");
  const manifest = { schema_version: 2, archive: "package.tgz", package_name: pkg.name, version: pkg.version, candidate: { commit }, sha256 };
  fs.writeFileSync(path.join(directory, "manifest.json"), JSON.stringify(manifest));
  return { root, directory, pkg, manifest, env: { GITHUB_REPOSITORY: "example/repo", GITHUB_SHA: commit, GITHUB_REF: "refs/heads/main", GITHUB_RUN_ID: "123" } };
}

test("downloaded release artifact rejects wrong commit, version, repository and changed bytes", t => {
  const f = archiveFixture(t);
  assert.equal(inspectReleasePackage(f).sha256, f.manifest.sha256);
  for (const env of [{ ...f.env, GITHUB_SHA: "0".repeat(40) }, { ...f.env, GITHUB_REPOSITORY: "wrong/repo" }, { ...f.env, GITHUB_REF: "refs/tags/v9.0.0" }]) assert.throws(() => inspectReleasePackage({ root: f.root, env }));
  for (const patch of [{ version: "9.0.0" }, { candidate: { commit: "0".repeat(40) } }, { sha256: "bad" }, { archive: "../other.tgz" }]) {
    fs.writeFileSync(path.join(f.directory, "manifest.json"), JSON.stringify({ ...f.manifest, ...patch }));
    assert.throws(() => inspectReleasePackage(f), /does not match/);
  }
  fs.writeFileSync(path.join(f.directory, "manifest.json"), JSON.stringify(f.manifest));
  fs.appendFileSync(path.join(f.directory, "package.tgz"), "tampered");
  assert.throws(() => inspectReleasePackage(f), /does not match/);
});

test("GitHub finalization requires registry readback and never moves a conflicting tag", t => {
  const f = archiveFixture(t), candidate = inspectReleasePackage(f), calls = [];
  const old = "1".repeat(40); let oldCommit = "2".repeat(40);
  const execute = (command, args) => {
    calls.push([command, args]);
    if (command === "gh" && args[1] === "view") return { status: 0, stdout: JSON.stringify({ isDraft: true, body: "Custom maintainer notes.\n> **Release status:** draft" }) };
    if (command === "git" && args[0] === "ls-remote") return { status: 0, stdout: `${old}\trefs/tags/v2.0.0\n${oldCommit}\trefs/tags/v2.0.0^{}\n` };
    return { status: 0, stdout: "" };
  };
  const receiptPath = path.join(f.directory, "post-publish-sanity.json");
  const receipt = { status: "PASSED", package_name: candidate.name, version: candidate.version, artifact_sha256: candidate.sha256 };
  fs.writeFileSync(receiptPath, JSON.stringify({ ...receipt, artifact_sha256: "wrong" }));
  assert.throws(() => finalizeGithubRelease({ ...f, candidate }, execute), /Registry readback/);
  assert.equal(calls.length, 0);
  fs.writeFileSync(receiptPath, JSON.stringify(receipt));
  assert.throws(() => finalizeGithubRelease({ ...f, candidate }, execute), /another commit/);
  assert.ok(!calls.some(([command, args]) => command === "git" && args[0] === "push"));
  oldCommit = f.env.GITHUB_SHA; calls.length = 0;
  assert.equal(finalizeGithubRelease({ ...f, candidate }, execute).status, "RELEASED");
  assert.ok(!calls.some(([command, args]) => command === "git" && args[0] === "push"));
  assert.ok(calls.at(-1)[1].includes("--draft=false"));
  const notes = fs.readFileSync(path.join(f.directory, "github-release-notes.md"), "utf8");
  assert.match(notes, /Custom maintainer notes/);
  assert.match(notes, /published to npm/);
  assert.ok(notes.includes(candidate.sha256));
  calls.length = 0;
  const published = (command, args) => { calls.push([command, args]); return { status: 0, stdout: command === "gh" ? JSON.stringify({ isDraft: false }) : `${f.env.GITHUB_SHA}\trefs/tags/v2.0.0\n` }; };
  assert.equal(finalizeGithubRelease({ ...f, candidate }, published).status, "ALREADY_RELEASED");
  assert.equal(calls.length, 2, "A published release is verified, never rewritten");
  assert.throws(() => finalizeGithubRelease({ ...f, candidate }, (command) => ({ status: 0, stdout: command === "gh" ? JSON.stringify({ isDraft: false }) : `${old}\trefs/tags/v2.0.0\n` })), /another commit/);
});
test("post-publish sanity fails closed on integrity mismatch and untrusted download location", async () => {
  await assert.rejects(verifyPublishedPackage(options, { fetch: provider({ integrity: "sha512-wrong" }) }), /integrity/);
  await assert.rejects(verifyPublishedPackage(options, { fetch: provider({ tarball: "https://untrusted.invalid/package.tgz" }) }), /not trusted/);
});
test("post-publish sanity rejects clean-install failures and misleading installed version", async () => {
  await assert.rejects(verifyPublishedPackage(options, { fetch: provider(), execute: (command) => ({ status: command === "git" ? 0 : 1 }) }), /clean-install failed/);
  await assert.rejects(verifyPublishedPackage(options, { fetch: provider(), execute: () => ({ status: 0, stdout: "wrong version" }) }), /different version/);
});
test("post-publish sanity enforces network body budgets before parsing or installing", async () => {
  await assert.rejects(verifyPublishedPackage(options, { fetch: async () => ({ ok: true, headers: { get: () => String(3 * 1024 * 1024) }, text: async () => { throw new Error("must not read oversized body"); } }) }), /exceeds its budget/);
});

test("registry processing retries transient metadata visibility within a finite budget", async () => {
  let metadataCalls = 0; let sleeps = 0;
  const good = provider();
  const fetch = async url => {
    if (!url.includes("/-/") && ++metadataCalls < 3) return {ok:false,status:404};
    return good(url);
  };
  const result = await verifyPublishedPackage(options, {fetch, sleep:async ms=>{assert.equal(ms,30000);sleeps++;},execute:(_,args)=>({status:0,stdout:args.includes("--version")?"1.5.0":"ok"})});
  assert.equal(result.status,"PASSED");assert.equal(metadataCalls,3);assert.equal(sleeps,2);
  let calls=0; sleeps=0;
  await assert.rejects(verifyPublishedPackage(options,{fetch:async()=>{calls++;return {ok:false,status:404};},sleep:async()=>{sleeps++;}}),/unavailable/);
  assert.equal(calls,21);assert.equal(sleeps,20);
  calls=0;
  await assert.rejects(verifyPublishedPackage(options,{fetch:async()=>{calls++;return {ok:false,status:401};},sleep:async()=>{throw Error("must not retry");}}),/unavailable/);
  assert.equal(calls,1);
});


test("supply-chain check follows the unified publisher and rejects weakened publication", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-supply-chain-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.resolve(import.meta.dirname, "..");
  const files = ["package.json", "package-lock.json", ".github/workflows/npm-publish.yml", "scripts/supply-chain-check.mjs", "scripts/publish-package.mjs", "scripts/github-release.mjs", ".github/workflows/ci.yml", ".github/workflows/verify.yml", ".github/workflows/svn.yml", "scripts/ci/workflow-contract.mjs"];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.copyFileSync(path.join(source, file), path.join(root, file));
  }
  const run = () => spawnCommandSync(process.execPath, ["scripts/supply-chain-check.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(run().status, 0);
  const workflowPath = path.join(root, ".github/workflows/npm-publish.yml");
  fs.writeFileSync(workflowPath, fs.readFileSync(workflowPath, "utf8").replaceAll("\r\n", "\n").replaceAll("\n", "\r\n"));
  assert.equal(run().status, 0, "Windows line endings preserve the publication contract");
  for (const [file, before, after] of [
    [".github/workflows/npm-publish.yml", "id-token: write", "id-token: read"],
    [".github/workflows/npm-publish.yml", "id: npm", "id: npm\n        env: { NODE_AUTH_TOKEN: token }"],
    ["scripts/publish-package.mjs", '"--provenance", ', ""],
    ["scripts/publish-package.mjs", "const candidate = inspectReleasePackage();", "const candidate = {};"],
    [".github/workflows/npm-publish.yml", "needs: [intent, verify, required-suite]", "needs: [verify]"],
    [".github/workflows/npm-publish.yml", "github.ref == 'refs/heads/main'", "true"],
    [".github/workflows/npm-publish.yml", "node scripts/verify-published-package.mjs", "echo skipped"],
    ["scripts/github-release.mjs", "tag = `v${candidate.version}`", 'tag = "v9.0.0"'],
    ["scripts/github-release.mjs", "receipt.artifact_sha256 !== candidate.sha256", "false"]
  ]) {
    const target = path.join(root, file), original = fs.readFileSync(target, "utf8");
    assert.ok(original.includes(before), `Mutation must modify ${file}`);
    fs.writeFileSync(target, original.replace(before, after));
    assert.notEqual(run().status, 0, `Must reject removal of ${before}`);
    fs.writeFileSync(target, original);
  }
});

test("serialized publication cannot move latest backwards when verification finishes out of order", async () => {
  const candidate = { name: options.packageName, version: "2.2.0" };
  const latest = version => async () => ({ ok: true, text: async () => JSON.stringify({ name: candidate.name, version }) });
  await assertForwardPublication(candidate, latest("2.1.0"));
  await assertForwardPublication(candidate, async () => ({ status: 404 }));
  for (const version of ["2.2.0", "2.3.0", "3.0.0"]) await assert.rejects(assertForwardPublication(candidate, latest(version)), /regress or replace/);
  for (const status of [401, 429, 500]) await assert.rejects(assertForwardPublication(candidate, async () => ({ status })), /no publication attempted/);
  let uploads = 0;
  await assert.rejects(publishReleasePackage(candidate, { request: async url => url.endsWith("/latest") ? { ok: true, text: async () => JSON.stringify({ name: candidate.name, version: "2.3.0" }) } : { status: 404 }, publish: () => { uploads++; return { status: 0 }; } }), /regress/);
  assert.equal(uploads, 0);
});

test("tarball propagation retries readback only and never masks corrupt bytes", async () => {
  const good = provider(); let reads = 0, sleeps = 0, installs = 0;
  const result = await verifyPublishedPackage(options, {
    fetch: async url => url.includes("/-/") && ++reads < 3 ? { ok: false, status: 404 } : good(url),
    sleep: async ms => { assert.equal(ms, 10000); sleeps++; },
    execute: (_, args) => { installs++; return { status: 0, stdout: args.includes("--version") ? options.version : "ok" }; }
  });
  assert.equal(result.status, "PASSED"); assert.equal(reads, 3); assert.equal(sleeps, 2); assert.equal(installs, 8);
  reads = 0; sleeps = 0;
  await assert.rejects(verifyPublishedPackage(options, { fetch: async url => { if (url.includes("/-/")) { reads++; return { ok: false, status: 404 }; } return good(url); }, sleep: async () => { sleeps++; } }), /tarball readback failed/);
  assert.equal(reads, 6); assert.equal(sleeps, 5);
  await assert.rejects(verifyPublishedPackage(options, { fetch: async url => url.includes("/-/") ? { ok: true, arrayBuffer: async () => Buffer.from("tampered") } : good(url), sleep: async () => { throw Error("must not retry corruption"); } }), /bytes differ/);
});
