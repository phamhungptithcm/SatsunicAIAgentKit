import assert from "node:assert/strict";
import fs from "node:fs";
import { assertWorkflowContract } from "./ci/workflow-contract.mjs";

const packageData = JSON.parse(fs.readFileSync("package.json", "utf8"));
const lockData = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
const workflow = fs.readFileSync(".github/workflows/npm-publish.yml", "utf8").replaceAll("\r\n", "\n");
const verification = fs.readFileSync(".github/workflows/verify.yml", "utf8");
assertWorkflowContract(process.cwd());
const publisher = fs.readFileSync("scripts/publish-package.mjs", "utf8");
const finalizer = fs.readFileSync("scripts/github-release.mjs", "utf8");
const publishJob = workflow.split("\n  publish:\n")[1] ?? "";

assert.equal(lockData.lockfileVersion, 3, "package-lock must use lockfileVersion 3");
assert.equal(lockData.name, packageData.name, "package and lock names must match");
assert.equal(lockData.version, packageData.version, "package and lock versions must match");
assert.equal(lockData.packages[""].version, packageData.version, "root lock package version must match");
assert.equal(packageData.publishConfig?.registry, "https://registry.npmjs.org/", "npm registry must be explicit");
assert.ok(packageData.files.includes("dist/sbom.spdx.json"), "published files must include the SPDX SBOM");
assert.match(workflow, /permissions:\s*\n\s*contents: read/, "workflow must default to read-only contents");
assert.match(publishJob, /id-token: write/, "publish job must request OIDC publishing permission");
assert.doesNotMatch(publishJob, /NODE_AUTH_TOKEN|NPM_TOKEN/, "publish must use npm Trusted Publishing without a long-lived npm token");
assert.match(publishJob, /node scripts\/publish-package\.mjs --publish/, "publish must use the verified archive publisher");
assert.match(publisher, /spawnCommandSync\("npm", \["publish", archive, "--access", "public", "--tag", "latest", "--provenance", "--ignore-scripts"\]/, "publish must upload the archive with provenance and no rebuild scripts");
assert.match(publisher, /const candidate = inspectReleasePackage\(\);/, "publication must inspect candidate identity before uploading");
assert.match(verification, /node scripts\/freeze-release-candidate\.mjs/, "exact archive must be frozen before publication");
assert.match(publishJob, /needs: \[intent, verify, required-suite\]/, "publish must wait for validation and the tested artifact");
assert.match(publishJob, /github.ref == 'refs\/heads\/main'/, "publication must originate from the tested main commit");
assert.match(publishJob, /uses: actions\/download-artifact@[a-f0-9]{40}/, "publish must consume the prepared artifact");
assert.match(publishJob, /node scripts\/verify-published-package\.mjs/, "published artifact must be read back and clean-install verified");
assert.match(finalizer, /tag = `v\$\{candidate.version\}`/, "release tag must derive from the verified package version");
assert.match(finalizer, /receipt.artifact_sha256 !== candidate.sha256/, "release finalization must require readback of the exact archive");

console.log("supply-chain checks passed");
