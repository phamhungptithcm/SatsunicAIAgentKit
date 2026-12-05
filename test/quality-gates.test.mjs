import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, write, git, sourceRef, qualityRecord, signedReview, configurationContract, configurationOutput } from "./helpers/quality-fixture.mjs";
import { validateVerificationPolicy, verificationSelection, runVerification, verificationDecision, assertVerifiedCompletion, parseVerificationResult } from "../src/verification.mjs";
import { deliveryInput, writeDeliveryJson, readDeliveryFile } from "../src/delivery-evidence.mjs";
import { inspectQualityEvidence, evaluateConfigurationResult, configurationCoverage, renderQualityEvidence } from "../src/quality-gates.mjs";
import { inspectQualitySource } from "../src/quality-source.mjs";
import { sourceDuplicationFindings } from "../src/pulse-duplication.mjs";
import { pulseDigest } from "../src/pulse-contract.mjs";
import { verifyWaivers } from "../src/pulse-policy.mjs";
import { detectProjectPipeline } from "../src/pipeline-policy.mjs";
import { stopHookOutput, runChatStop } from "../src/chat-hooks.mjs";
import { buildTaskStatus } from "../src/operator-view.mjs";

const assess = root => verificationSelection({ target: root }).quality;
const inspect = root => inspectQualityEvidence(root, "QUALITY", deliveryInput(root, "QUALITY"), assess(root));
const clone = Array.from({ length: 9 }, (_, i) => `const importantValue${i} = computeSomething(${i}, input);`).join("\n");

test("R01/R02: reuse and justified new implementation require current evidence and independent review", t => {
  const { root } = fixture(t);
  const record = qualityRecord(root); record.reuse[0].decision = "reuse"; record.reuse[0].candidates = [sourceRef(root)];
  writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", record);
  const run = runVerification({ target: root, id: "QUALITY" }); assert.equal(run.execution_status, "PASSED", JSON.stringify(run.blockers));
  assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY" }), /Independent/);
  signedReview(root, run); assert.equal(assertVerifiedCompletion({ target: root, id: "QUALITY" }).status, "PASSED");
});
test("R03/R04: exact clones across and within files are detected", () => {
  assert.ok(sourceDuplicationFindings([{ path: "a.js", source: clone }, { path: "b.js", source: clone }]).length);
  assert.ok(sourceDuplicationFindings([{ path: "a.js", source: `${clone}\n${clone}` }]).length);
});
test("R05/R06: Python renamed structural clones need review; distinct semantics remain explicit", t => {
  const { root } = fixture(t);
  const a = 'def calculate(items):\n    result = []\n    for item in items:\n        result.append(item * 2)\n    return sorted(result)\n';
  write(root, "app.py", a); write(root, "other.py", a.replaceAll("calculate", "different").replaceAll("items", "values").replaceAll("result", "output").replaceAll("item", "value"));
  const q = assess(root); assert.ok(q.scan.findings.some(f => f.type === "structural-duplication" && f.evidence_tier === "AST_VERIFIED"));
  const record = qualityRecord(root); record.findings = []; writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", record);
  assert.equal(inspect(root).status, "BLOCKED");
  qualityRecord(root); assert.equal(inspect(root).status, "PASSED");
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED", "self-declared separate semantics is not final review");
});
test("R07/R08: untouched legacy clones remain visible; new copies and moved source require review", t => {
  const { root } = fixture(t, { setup(root) { write(root, "one.js", clone); write(root, "two.js", clone); write(root, "generated/copy.js", clone); } });
  const q = assess(root); assert.ok(q.scan.legacy_findings.some(f => f.type === "duplication")); assert.ok(!q.scan.findings.some(f => f.type === "duplication"));
  write(root, "three.js", clone); assert.ok(assess(root).scan.findings.some(f => f.type === "duplication"));
  qualityRecord(root); assert.match(inspect(root).reasons.join(" "), /exact duplication/);
  fs.rmSync(path.join(root, "three.js")); git(root, "mv", "one.js", "generated/one.js");
  assert.ok(assess(root).scan.source_paths.includes("one.js"));
});
test("R09: a failing consumer regression blocks despite a complete quality record", t => {
  const { root } = fixture(t); write(root, "app.py", "value = 5\n"); qualityRecord(root);
  const run = runVerification({ target: root, id: "QUALITY" }); assert.equal(run.checks[0].status, "FAILED"); assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY" }));
});
test("R10/C09: unavailable parser and indirect configuration create visible review obligations", t => {
  const { root } = fixture(t, { policy: { quality_gates: { version: 1, python_command: "aak-missing-python" } } });
  write(root, "app.py", "from custom import settings\ndef total(a,b):\n    return settings.endpoint\n");
  const q = assess(root); assert.ok(q.required_profiles.includes("coverage-review")); assert.ok(q.required_profiles.includes("configuration"));
  qualityRecord(root, { coverage: [] }); assert.equal(inspect(root).status, "BLOCKED");
});
test("C02/C03/C07/C08: deployment literals and unsafe fallback identified without printing values", t => {
  const { root } = fixture(t); write(root, "app.py", 'HTTP_OK = 200\nSERVICE_URL = "https://production.example.invalid"\npassword = "fixture-credential-do-not-print"\nFALLBACK = os.getenv("SERVICE", "production")\ndef total(a,b): return a+b\n');
  const q = assess(root); assert.ok(q.scan.findings.some(f => f.type === "configuration-literal")); assert.ok(q.scan.findings.some(f => f.type === "embedded-secret"));
  assert.ok(!JSON.stringify(q).includes("fixture-credential-do-not-print")); assert.ok(!q.scan.findings.some(f => f.locations.some(l => l.line === 1)));
});
for (const category of ["valid", "missing", "empty", "malformed", "boundary", "precedence", "isolation", "redaction"]) test(`C01/C04/C05/C06/C08: ${category} observations enforce pinned assertions`, () => {
  const c = configurationContract(), out = configurationOutput(c);
  assert.equal(evaluateConfigurationResult(c, out).status, "PASSED");
  out.scenarios.find(s => s.id === category).observed.correct = false; out.status = "PASSED";
  assert.equal(evaluateConfigurationResult(c, out).status, "FAILED");
  out.scenarios.find(s => s.id === category).observed.correct = true; out.scenarios.find(s => s.id === category).executed = false;
  assert.equal(evaluateConfigurationResult(c, out).status, "FAILED");
});
test("C10/C11: renamed settings and build-time settings cannot borrow unrelated runtime evidence", () => {
  const c = configurationContract(), result = evaluateConfigurationResult(c, configurationOutput(c));
  const checks = [{ required: true, status: "PASSED", result }];
  assert.equal(configurationCoverage({ settings: [{ name: "SERVICE_URL", phase: "runtime", classification: "deployment" }] }, checks).length, 0);
  assert.equal(configurationCoverage({ settings: [{ name: "RENAMED", phase: "runtime", classification: "deployment" }] }, checks).length, 8);
  assert.equal(configurationCoverage({ settings: [{ name: "SERVICE_URL", phase: "build", classification: "public-build" }] }, checks).length, 8);
});
test("G01/G02: stale task, source references and forged completion cannot pass", t => {
  const { root } = fixture(t); const report = qualityRecord(root); report.task_id = "OTHER"; writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", report); assert.equal(inspect(root).status, "BLOCKED");
  qualityRecord(root); const run = runVerification({ target: root, id: "QUALITY" }); signedReview(root, run);
  write(root, "app.py", "def total(a,b): return a-b\n"); assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
  const stale = qualityRecord(root); stale.searched[0].sha256 = "0".repeat(64); writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", stale); assert.equal(inspect(root).status, "BLOCKED");
});
test("G03/G04: config coverage overrides narrow triggers and rejects absent/release-only checks", t => {
  const { root } = fixture(t, { configuration: true, setup(root, policy) { policy.checks[1].triggers = { paths: ["unrelated/**"] }; } });
  write(root, "app.py", 'import os\nSERVICE_URL = os.environ["SERVICE_URL"]\ndef total(a,b): return a+b\n'); qualityRecord(root);
  assert.ok(verificationSelection({ target: root }).selected.some(c => c.id === "config"));
  const fast = runVerification({ target: root, id: "QUALITY", tier: "fast" }); assert.equal(fast.status, "PARTIAL"); assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY" }));
  const run = runVerification({ target: root, id: "QUALITY" }); assert.equal(run.execution_status, "PASSED", run.blockers.join(";")); signedReview(root, run); assert.equal(assertVerifiedCompletion({ target: root, id: "QUALITY" }).status, "PASSED");
  const missing = fixture(t); write(missing.root, "app.py", 'SERVICE_URL = "https://api.example.invalid"\ndef total(a,b): return a+b\n'); qualityRecord(missing.root); const blocked = runVerification({ target: missing.root, id: "QUALITY" }); assert.equal(blocked.execution_status, "BLOCKED"); assert.ok(blocked.quality_gates.configuration_blockers.length);
  const deferred = fixture(t, { configuration: true, setup(root, policy) { policy.checks[1].tier = "release"; } }); write(deferred.root, "app.py", 'SERVICE_URL = "https://api.example.invalid"\ndef total(a,b): return a+b\n'); qualityRecord(deferred.root); assert.equal(runVerification({ target: deferred.root, id: "QUALITY" }).execution_status, "BLOCKED");
});
test("G05/G06: policy weakening and invalid or self-approved exceptions fail closed", t => {
  const { root, policy } = fixture(t); policy.quality_gates = { version: 1, exclusions: ["**"] }; assert.throws(() => validateVerificationPolicy(policy), /Quality/);
  const body = { fingerprint: "a".repeat(64), owner: "writer", approved_by: "writer", reason: "test", created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 60000).toISOString() };
  const waiver = { ...body, integrity: { algorithm: "SHA-256", digest: pulseDigest(body) } };
  assert.throws(() => validateVerificationPolicy({ ...policy, quality_gates: { version: 1, waivers: [waiver] } }), /independent/);
  const badDate = { ...body, created_at: "bad", expires_at: "bad" }; assert.equal(verifyWaivers([{ ...badDate, integrity: { algorithm: "SHA-256", digest: pulseDigest(badDate) } }]).invalid.length, 1);
  writeDeliveryJson(root, ".ai/verification.json", { ...policy, quality_gates: undefined }); assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});
test("G07: docs-only changes avoid quality work; missing evidence gives actionable status", t => {
  const { root } = fixture(t); git(root, "checkout", "--", "app.py"); write(root, "docs/note.md", "Clarification\n"); assert.deepEqual(assess(root).required_profiles, []);
  write(root, "app.py", "def total(a,b): return a+b+0\n"); const status = buildTaskStatus({ target: root, id: "QUALITY" }); assert.equal(status.phase, "quality-check-setup"); assert.match(status.next_action, /reuse\/configuration/);
});
test("G08: staged-only source and report replacement cannot inherit passing evidence", t => {
  const { root } = fixture(t); qualityRecord(root); const run = runVerification({ target: root, id: "QUALITY" }); signedReview(root, run);
  const saved = fs.readFileSync(path.join(root, ".ai-agent-kit/runtime/quality/QUALITY.json"));
  const replaced = JSON.parse(saved); replaced.reuse[0].reason = "Changed after independent review";
  writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", replaced);
  assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
  fs.writeFileSync(path.join(root, ".ai-agent-kit/runtime/quality/QUALITY.json"), saved);
  const original = fs.readFileSync(path.join(root, "app.py")); write(root, "app.py", 'SERVICE_URL = "https://prod.example.invalid"\n'); git(root, "add", "app.py"); fs.writeFileSync(path.join(root, "app.py"), original);
  assert.equal(assess(root).scan.status, "BLOCKED"); assert.equal(verificationDecision({ target: root, id: "QUALITY" }).status, "BLOCKED");
});
test("P01/P02: Python detection preserves environment and coexists with npm", t => {
  const { root } = fixture(t); write(root, "pyproject.toml", '[project]\nname="fixture"\nversion="1.0"\ndependencies=["pytest", "pytest-playwright"]\n'); write(root, "tests/test_app.py", "def test_ok(): assert True\n"); write(root, "uv.lock", "version = 1\n");
  write(root, "package.json", JSON.stringify({ scripts: { test: "node --test" } })); write(root, "package-lock.json", "{}\n");
  const p = detectProjectPipeline(root); const check = p.checks.find(c => c.id === "python-tests"); assert.equal(check.command, "uv"); assert.equal(check.parser, "pytest"); assert.ok(p.checks.some(c => c.id === "test")); assert.equal(p.quality_gates.version, 1);
  write(root, "poetry.lock", ""); assert.throws(() => detectProjectPipeline(root), /multiple environment/);
});
test("P04: pytest skip/empty/failure and missing executable never count as passing", () => {
  const check = { parser: "pytest" };
  for (const stdout of ["2 skipped in 0.1s", "no tests ran in 0.1s", "1 failed in 0.1s", ""]) assert.equal(parseVerificationResult(".", check, { stdout, status: 0 }).status, "FAILED");
  assert.equal(parseVerificationResult(".", check, { stdout: ".. [100%]\n2 passed, 1 skipped in 0.1s\n", status: 0 }).status, "PASSED");
  assert.equal(parseVerificationResult(".", check, { stdout: "1 passed", status: 1 }).status, "FAILED");
  assert.equal(parseVerificationResult(".", check, { error: { code: "ENOENT" } }).status, "UNAVAILABLE");
});
test("H01/H03: host Stop rejects missing quality evidence; legacy policy remains explicit", t => {
  const { root } = fixture(t); const report = runChatStop({ target: root, adapter: "codex", event: { session_id: "quality-host", hook_event_name: "Stop" }, env: { AI_AGENT_KIT_TASK_ID: "QUALITY" } });
  assert.equal(report.status, "BLOCKED"); assert.notDeepEqual(stopHookOutput(report), {});
  const legacy = fixture(t, { policy: { quality_gates: undefined } }); assert.equal(assess(legacy.root).status, "LEGACY_UNENFORCED"); assert.match(renderQualityEvidence({ quality_gates: assess(legacy.root) }), /LEGACY_UNENFORCED/);
});
test("G02: signed review must explicitly cover the quality record, not just unit tests", t => {
  const { root } = fixture(t); qualityRecord(root); const run = runVerification({ target: root, id: "QUALITY" });
  signedReview(root, run, { omitQuality: true }); assert.match(verificationDecision({ target: root, id: "QUALITY" }).blockers.join(";"), /must cover the current/);
});


test("C08: credential-bearing probe output is rejected without persisting raw diagnostics", t => {
  const { root } = fixture(t, { configuration: true, setup(root) {
    write(root, "tests/config.mjs", 'console.error("password=fixture-secret-never-retain"); console.log(JSON.stringify({schema_version:1,scenarios:[]})); process.exit(1);');
  } });
  write(root, "app.py", 'import os\ndef total(a,b):\n    return os.getenv("SERVICE_URL")\n');
  qualityRecord(root); const run = runVerification({ target: root, id: "QUALITY" });
  assert.notEqual(run.execution_status, "PASSED");
  assert.ok(!JSON.stringify(run).includes("fixture-secret-never-retain"));
  const check = run.checks.find(item => item.id === "config");
  assert.ok(!fs.readFileSync(path.join(root, `.ai-agent-kit/runtime/executions/QUALITY/${check.receipt_hash}.json`), "utf8").includes("fixture-secret-never-retain"));
});

test("C08: structured secret-key observations and expectations are rejected", () => {
  const c = configurationContract(), out = configurationOutput(c);
  out.scenarios[0].observed.API_TOKEN = "unpatterned-private-value";
  assert.throws(() => evaluateConfigurationResult(c, out), /secret-like/);
});


test("G06: independently approved exact waiver is scoped and expiry is enforced", t => {
  const { root } = fixture(t); write(root, "a.js", clone); write(root, "b.js", clone);
  qualityRecord(root); const assessment = assess(root);
  assert.equal(inspectQualityEvidence(root, "QUALITY", deliveryInput(root, "QUALITY"), assessment).status, "BLOCKED");
  const findings = assessment.scan.findings.filter(f => f.type === "duplication");
  const waivers = findings.map(f => {
    const body = { fingerprint: f.fingerprint, owner: "component-owner", approved_by: "independent-operator", reason: "Separately owned protocol adapters preserve incompatible dependency directions", created_at: new Date(Date.now()-1000).toISOString(), expires_at: new Date(Date.now()+60000).toISOString() };
    return {...body, integrity:{algorithm:"SHA-256", digest:pulseDigest(body)}};
  });
  const state = verifyWaivers(waivers);
  const approved = structuredClone(assessment); approved.scan.findings.forEach(f => f.waiver = state.valid.get(f.fingerprint) ?? null);
  assert.equal(inspectQualityEvidence(root, "QUALITY", deliveryInput(root, "QUALITY"), approved).status, "PASSED");
  const wrong = structuredClone(assessment); wrong.scan.findings.forEach(f => f.waiver = state.valid.get("0".repeat(64)) ?? null);
  assert.equal(inspectQualityEvidence(root, "QUALITY", deliveryInput(root, "QUALITY"), wrong).status, "BLOCKED");
  assert.equal(verifyWaivers(waivers, new Date(Date.now()+120000)).valid.size, 0);
});


test("C08/C11: frontend credential literals and unquoted env secrets remain findings", t => {
  const {root}=fixture(t);
  write(root,"client.js",'const API_TOKEN = "fixture-public-bundle-token";\nexport const token = API_TOKEN;\n');
  write(root,".env.example",'DATABASE_PASSWORD=fixture-plain-value\n');
  const scan=assess(root).scan;
  for (const file of ["client.js",".env.example"]) assert.ok(scan.findings.some(f=>f.type==="embedded-secret" && f.locations.some(l=>l.path===file)),file);
  assert.ok(!JSON.stringify(scan).includes("fixture-public-bundle-token"));
  assert.ok(!JSON.stringify(scan).includes("fixture-plain-value"));
});


test("G01: mutable baselines are rejected and source evidence binds immutable baseline identity", t => {
  const {root,policy}=fixture(t);
  assert.throws(()=>validateVerificationPolicy({...policy,impact_base:"refs/heads/review-base"}),/immutable commit/);
  const head=git(root,"rev-parse","HEAD");
  const tree=git(root,"rev-parse","HEAD^{tree}");
  const extra=git(root,"commit-tree",tree,"-p","HEAD","-m","Alternate reviewed baseline");
  const impact={changed_paths:["app.py"],affected_paths:["app.py"],unknown:false};
  const first=inspectQualitySource(root,{...policy,impact_base:head},impact);
  const second=inspectQualitySource(root,{...policy,impact_base:extra},impact);
  assert.equal(first.status,"COMPLETE"); assert.equal(second.status,"COMPLETE");
  assert.notEqual(first.source_hash,second.source_hash);
});
