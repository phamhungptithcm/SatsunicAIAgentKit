import { deliveryDigest, readDeliveryJson } from "../../src/delivery-evidence.mjs";
import { detectNpmPipeline } from "../../src/pipeline-policy.mjs";
export function assertCanonicalCiPolicy(root) {
  const configured = readDeliveryJson(root, ".ai/verification.json"), canonical = detectNpmPipeline(root).checks;
  // Keep package.json's baseline commands unchanged while requiring the v2
  // obligations as separate candidate-bound checks in every CI handoff.
  const scripts = readDeliveryJson(root, "package.json").scripts ?? {};
  for (const name of ["harness:inventory", "eval:developer", "quality:node"]) {
    if (typeof scripts[name] !== "string" || !scripts[name].trim()) throw new Error(`Missing canonical CI extension script: ${name}`);
    const check = { id: name.replaceAll(":", "-"), tier: "handoff", kind: "test", required: true, commit: false, parser: "exit", command: "npm", args: ["run", name], timeout_ms: 600000, tool_version: "npm; package-lock.json pins dependencies" };
    if (!canonical.some(item => item.id === check.id)) canonical.push(check);
  }
  if (configured.review_required !== true || !Array.isArray(configured.checks) || canonical.some(check => deliveryDigest(configured.checks.find(item => item.id === check.id) ?? null) !== deliveryDigest(check)) || configured.checks.filter(check => !canonical.some(item => item.id === check.id)).some(check => check.tier !== "release" || check.required !== true || check.triggers)) throw new Error("CI policy must retain every canonical package verification stage and threshold, independent review, and unconditional required release extensions.");
  return configured;
}
