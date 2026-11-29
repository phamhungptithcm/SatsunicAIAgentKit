import fs from "node:fs";
import path from "node:path";
import { createTask } from "../src/governed-runtime.mjs";
import { installVerificationPolicy, runVerification } from "../src/verification.mjs";
import { writeDeliveryJson } from "../src/delivery-evidence.mjs";
import { assertCanonicalCiPolicy } from "./harness/ci-policy.mjs";

// Same executor, parsers and candidate binding as the supervised local workflow.
// CI proves checks; it does not impersonate the independent task reviewer.
const root = process.cwd();
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--tier" || !["handoff", "release"].includes(args[1]))) throw new Error("Use --tier handoff|release");
const tier = args[1] ?? "handoff";
assertCanonicalCiPolicy(root);
const id = "CI-VERIFICATION";
if (!fs.existsSync(path.join(root, `.ai-agent-kit/runtime/tasks/${id}.json`))) createTask({ target: root, id, goal: "Verify this repository candidate", acceptanceCriteria: ["Every canonical npm verification stage passes without candidate drift"], orchestrate: false });
installVerificationPolicy({ target: root });
const report = runVerification({ target: root, id, tier, deadline: Date.now() + 25 * 60 * 1000,
  onProgress: (event) => console.error(`[verification] ${JSON.stringify(event)}`) });
writeDeliveryJson(root, ".ai-agent-kit/runtime/ci-verification.json", { ...report, scope: "EXECUTABLE_CHECKS_ONLY", independent_review: "SEPARATE_REQUIRED_OBLIGATION" });
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.status === "PASSED" ? 0 : 1;
