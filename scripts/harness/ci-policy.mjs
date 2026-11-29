import { deliveryDigest, readDeliveryJson } from "../../src/delivery-evidence.mjs";
import { detectNpmPipeline } from "../../src/pipeline-policy.mjs";
export function assertCanonicalCiPolicy(root) {
  const configured = readDeliveryJson(root, ".ai/verification.json"), canonical = detectNpmPipeline(root).checks;
  if (configured.review_required !== true || !Array.isArray(configured.checks) || canonical.some(check => deliveryDigest(configured.checks.find(item => item.id === check.id) ?? null) !== deliveryDigest(check)) || configured.checks.filter(check => !canonical.some(item => item.id === check.id)).some(check => check.tier !== "release" || check.required !== true || check.triggers)) throw new Error("CI policy must retain every canonical package verification stage and threshold, independent review, and unconditional required release extensions.");
  return configured;
}
