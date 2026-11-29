import path from "node:path";
import { pathToFileURL } from "node:url";
import { verificationDecision, loadVerificationPolicy } from "../src/verification.mjs";
import { assertFrozenArchive } from "./harness/frozen-archive.mjs";
import { inspectFinalReview } from "../src/final-review.mjs";
import { assertCanonicalCiPolicy } from "./harness/ci-policy.mjs";
import { loadHarnessMatrix, validateHarnessMatrix } from "./harness/catalog.mjs";

// Reuse the existing authority and receipt ledger. Matrix reports and manifests
// are diagnostic artifacts, never a second source of approval.
export function releaseReadiness({ target = process.cwd(), id = "CI-VERIFICATION", archive = false } = {}) {
  const root = path.resolve(target), blockers = [];
  const decision = verificationDecision({ target: root, id, tier: "release" });
  blockers.push(...decision.blockers);
  try {
    validateHarnessMatrix(root);
    assertCanonicalCiPolicy(root);
    const policy = loadVerificationPolicy(root);
    if (policy.review_required !== true) blockers.push("Release policy must require independent review.");
    const review = inspectFinalReview({ target: root, id });
    if (review.status !== "PASSED" || review.assurance?.status !== "VERIFIED") blockers.push("Release requires current independently signed review.");
    for (const row of loadHarnessMatrix().rows.filter(row => row.level === "EXTERNAL_REQUIRED")) {
      const check = policy.checks.find(check => check.id === row.check_id);
      const evidence = decision.checks.find(check => check.id === row.check_id);
      if (!check || check.required !== true || check.tier !== "release" || check.triggers || evidence?.status !== "PASSED") blockers.push(`${row.id}: require unconditional pinned release check ${row.check_id} and current executed evidence. ${row.expectation}`);
    }
    if (archive) assertFrozenArchive(root);
  } catch (error) { blockers.push(error.message); }
  if (decision.status !== "PASSED" || decision.tier !== "release") blockers.push("A current complete release pipeline is required; handoff green is insufficient.");
  return { schema_version: 1, status: blockers.length ? "BLOCKED" : "PASSED", task_id: id, scope: "RELEASE_READINESS_NOT_PUBLICATION_AUTHORITY", candidate: decision.candidate ?? null, blockers: [...new Set(blockers)] };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--archive")) throw new Error("Usage: node scripts/release-readiness.mjs [--archive]");
  const result = releaseReadiness({ archive: args.includes("--archive") });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === "PASSED" ? 0 : 1;
}
