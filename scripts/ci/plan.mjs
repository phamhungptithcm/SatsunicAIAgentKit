import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

export function verificationPlan({ tier, files = null }) {
  if (!["work", "integration", "release"].includes(tier)) throw new Error("Unknown verification tier.");
  const protectedPath = /^(?:\.github\/|\.ai\/|package(?:-lock)?\.json$|scripts\/(?:ci\/|ci-verification|supply-chain-check|publish-package|verify-published-package|github-release|freeze-release-candidate|harness\/ci-policy)|src\/published-package)/;
  const knownPath = /^(?:(?:src|bin|test|scripts|assets|docs)\/|(?:README|CHANGELOG|CONTRIBUTING|SECURITY)\.md$|LICENSE$|\.gitignore$|\.gitattributes$|\.npmignore$)/;
  if (!Array.isArray(files) || files.some(file => typeof file !== "string" || protectedPath.test(file) || !knownPath.test(file))) tier = "release";
  const full = tier === "release", integration = tier !== "work";
  const runtime = integration || files.some(file => /^(src|bin|test|scripts|assets)\//.test(file));
  const references = integration || files.some(file => /^(src|bin|scripts|assets|test\/reference)/.test(file));
  const svn = integration || files.some(file => /^(?:src\/(?:scm|bootstrap|command)|scripts\/reference\/svn|test\/(?:scm|svn|bootstrap))/.test(file));
  const expected = { validate: "success", platform: runtime ? "success" : "skipped", references: references ? "success" : "skipped", "native-svn": svn ? "success" : "skipped", package: full ? "success" : "skipped", "archive-smoke": full ? "success" : "skipped" };
  return { tier, linux: integration ? [20, 22, 24] : [24], platforms: full ? [20, 22, 24] : [24], runtime, references, svn, full, expected };
}

export function assertJobResults(expected, needs) {
  const ids = ["validate", "platform", "references", "native-svn", "package", "archive-smoke"];
  if (needs.plan?.result !== "success" || Object.keys(expected ?? {}).sort().join() !== ids.sort().join()) throw new Error("Missing or invalid verification plan.");
  for (const id of ids) {
    if (!["success", "skipped"].includes(expected[id]) || needs[id]?.result !== expected[id]) throw new Error(`${id}: expected ${expected[id]}, got ${needs[id]?.result ?? "missing"}`);
  }
  if (Object.keys(needs).some(id => id !== "plan" && !ids.includes(id))) throw new Error("Unexpected verification job.");
}

export function changedFiles(root, base) {
  if (!/^[a-f0-9]{40}$/.test(base ?? "") || /^0+$/.test(base)) return null;
  try {
    // PR checkout is the synthetic merge, so compare its tree with the PR base.
    return execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"], { cwd: root, encoding: "utf8", timeout: 30000 }).split("\0").filter(Boolean);
  } catch { return null; } // Missing history always broadens coverage.
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv[2] === "gate") {
    assertJobResults(JSON.parse(process.env.EXPECTED_JOBS), JSON.parse(process.env.JOB_RESULTS));
    console.log("Every planned verification obligation passed.");
  } else {
    const plan = verificationPlan({ tier: process.env.CI_TIER, files: changedFiles(process.cwd(), process.env.BASE_SHA) });
    if (process.env.GITHUB_OUTPUT) for (const [key, value] of Object.entries(plan)) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${typeof value === "string" ? value : JSON.stringify(value)}\n`);
    console.log(JSON.stringify(plan, null, 2));
  }
}
