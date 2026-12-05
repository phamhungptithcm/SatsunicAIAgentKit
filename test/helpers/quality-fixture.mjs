import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createTask } from "../../src/governed-runtime.mjs";
import { installVerificationPolicy, verificationSelection, runVerification } from "../../src/verification.mjs";
import { deliveryInput, readDeliveryFile, writeDeliveryJson, deliveryDigest } from "../../src/delivery-evidence.mjs";
import { recordFinalReview } from "../../src/final-review.mjs";
import { generateTeamSigningKeyPair, createEd25519TeamIdentity, createSignedTeamAction, teamControlDigest } from "../../src/team-control-contract.mjs";
import { withTeamControlStore } from "../../src/team-control-store.mjs";
import { resolveRepositoryIdentity } from "../../src/memory-contract.mjs";
import { CONFIG_CASES } from "../../src/quality-gates.mjs";
export const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export function write(root, file, content) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), content); }
export const configurationContract = () => ({ version: 1, scenarios: CONFIG_CASES.map(category => ({ id: category, category, description: `Observe ${category}`, settings: ["SERVICE_URL"], phase: "runtime", expect: { correct: true } })) });
export const configurationOutput = contract => ({ schema_version: 1, scenarios: contract.scenarios.map(s => ({ id: s.id, phase: s.phase, executed: true, observed: { correct: true } })) });
export function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-quality-"));
  t?.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, "init", "-q"); git(root, "config", "user.name", "Quality fixture"); git(root, "config", "user.email", "fixture@example.invalid");
  write(root, ".gitignore", ".ai-agent-kit/\nnode_modules/\n__pycache__/\n");
  write(root, "app.py", "def total(left, right):\n    return left + right\n");
  write(root, "tests/check.mjs", "import fs from 'node:fs'; if (!fs.readFileSync('app.py','utf8').includes('return')) process.exit(1);\n");
  const policy = { schema_version: 1, review_required: false, quality_gates: { version: 1 }, checks: [{ id: "unit", command: process.execPath, args: ["tests/check.mjs"], kind: "test", tier: "fast", commit: true, required: true, parser: "exit", timeout_ms: 10000, tool_version: process.version }], ...options.policy };
  if (options.configuration) {
    const c = configurationContract();
    write(root, "tests/config.mjs", `console.log(JSON.stringify(${JSON.stringify(configurationOutput(c))}));\n`);
    policy.checks.push({ ...policy.checks[0], id: "config", args: ["tests/config.mjs"], tier: "runtime", commit: false, parser: "configuration", configuration_contract: c });
  }
  options.setup?.(root, policy);
  writeDeliveryJson(root, ".ai/verification.json", policy);
  git(root, "add", "."); git(root, "commit", "-qm", "fixture baseline");
  createTask({ target: root, id: "QUALITY", goal: "Improve the scoped implementation", acceptanceCriteria: ["Existing behavior remains correct"], orchestrate: false });
  installVerificationPolicy({ target: root });
  write(root, "app.py", "def total(left, right):\n    return left + right + 0\n");
  return { root, policy };
}
export function sourceRef(root, file = "app.py") { return { path: file, sha256: readDeliveryFile(root, file).sha256, line: 1, symbol: "fixture implementation" }; }
export function qualityRecord(root, overrides = {}) {
  const q = verificationSelection({ target: root }).quality;
  const ref = sourceRef(root);
  const record = { schema_version: 1, task_id: "QUALITY", input_hash: deliveryInput(root, "QUALITY"), source_hash: q.scan.source_hash,
    searched: [ref], reuse: q.scan.source_paths.map(file => ({ path: file, decision: "new", reason: "Fixture search found no suitable existing implementation; behavior is explicitly tested.", candidates: [], callers: [ref] })),
    settings: q.scan.config_paths.map(file => ({ name: "SERVICE_URL", path: file, classification: "deployment", owner: "Fixture component maintainer", source: "Environment through the existing loader", required: true, default: "NONE", type: "URL", units: "not applicable", validation: "Reject absent or invalid URL before side effects", precedence: "Environment overrides test default", phase: "runtime" })),
    findings: q.scan.findings.map(f => ({ fingerprint: f.fingerprint, disposition: "false-positive", reason: "Synthetic fixture reviewed against known behavior" })),
    coverage: q.scan.coverage_gaps.map(g => ({ path: g.path, reason: "Fixture caller surface inspected directly", references: [ref] })), ...overrides };
  writeDeliveryJson(root, ".ai-agent-kit/runtime/quality/QUALITY.json", record); return record;
}
export function signer(root, principal, roles, capabilities) {
  const key = generateTeamSigningKeyPair({ keyId: `key-${principal}` }); const issued = new Date(Date.now() - 1000).toISOString();
  const identity = createEd25519TeamIdentity({ schema_version: 1, principal_id: principal, type: "MEMBER", issuer: "quality-fixture", subject: principal, roles, capabilities, issued_at: issued, expires_at: new Date(Date.now() + 3600000).toISOString(), evidence_digest: deliveryDigest({ principal }), authentication: { key_id: key.key_id, nonce: `identity-${principal}` } }, key.private_key_pem);
  withTeamControlStore({ target: root }, store => store.putTrustedKey({ key_id: key.key_id, issuer: "quality-fixture", principal_id: principal, public_key_pem: key.public_key_pem, roles, capabilities, max_ttl_seconds: 7200, valid_from: issued }, { administeredBy: "fixture-owner", authorizationEvidenceHash: deliveryDigest({ fixture: principal }) }));
  return { key, identity };
}
export function signedReview(root, run, { omitQuality = false, sameAuthor = false } = {}) {
  const author = signer(root, "writer", ["implementer"], ["result.publish"]);
  const reviewer = sameAuthor ? author : signer(root, "reviewer", ["reviewer"], ["review.submit"]);
  const refs = run.checks.filter(c => c.receipt_hash && c.status === "PASSED").map(c => `execution:${c.receipt_hash}`);
  if (!omitQuality) refs.push(run.quality_gates.evidence.evidence_ref);
  const dimensions = Object.fromEntries(["requirement_match", "security", "code_quality", "failure_paths", "error_handling", "production_readiness", "trade_offs"].map(name => [name, { status: "PASSED", summary: "Isolated fixture review; not production assurance", evidence_refs: refs }]));
  const report = { schema_version: 2, task_id: "QUALITY", input_hash: deliveryInput(root, "QUALITY"), status: "PASSED", dimensions, findings: [], residual_risks: ["Synthetic fixture"], limitations: [], author_identity: author.identity, reviewer_identity: reviewer.identity };
  report.reviewer_action = createSignedTeamAction({ privateKeyPem: reviewer.key.private_key_pem, keyId: reviewer.key.key_id, principalId: reviewer.identity.principal_id, repositoryId: resolveRepositoryIdentity({ target: root }).repository_id, taskId: "QUALITY", operation: "review.submit", payloadHash: teamControlDigest(report) });
  writeDeliveryJson(root, ".ai-agent-kit/quality-review.json", report);
  return recordFinalReview({ target: root, id: "QUALITY", file: path.join(root, ".ai-agent-kit/quality-review.json") });
}
export function executeQuality(root) { qualityRecord(root); return runVerification({ target: root, id: "QUALITY" }); }
