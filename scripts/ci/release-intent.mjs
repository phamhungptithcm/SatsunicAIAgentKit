import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

export function compareStableVersions(a, b) {
  const parse = version => {
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? "")) throw new Error("A stable semantic version is required.");
    return version.split(".").map(BigInt);
  };
  const left = parse(a), right = parse(b);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  return 0;
}

export function releaseIntent({ eventName, ref, before, current, changelog }) {
  if (eventName !== "push" || ref !== "refs/heads/main") throw new Error("Only a main push can request automatic publication.");
  if (!before || current.name !== before.name) throw new Error("Release baseline package identity is missing or changed.");
  const comparison = compareStableVersions(current.version, before.version);
  if (comparison < 0) throw new Error("Package version must not decrease.");
  if (!comparison) return { publish: false, tier: "work", reason: "Version unchanged: verification only." };
  const versionHeading = current.version.replaceAll(".", "\\.");
  if (!new RegExp(`^## \\[?${versionHeading}(?:\\]|\\s|$)`, "m").test(changelog)) throw new Error("A version bump requires its changelog entry.");
  return { publish: true, tier: "release", reason: `Reviewed version increase: ${before.version} → ${current.version}` };
}

export async function assertVersionUnpublished(candidate, request = fetch) {
  const response = await request(`https://registry.npmjs.org/${encodeURIComponent(candidate.name)}/${candidate.version}`, { redirect: "error", signal: AbortSignal.timeout(30000) });
  await response.body?.cancel?.();
  if (response.status === 404) return;
  if (response.ok) throw new Error("Version already exists. Recover by rerunning the failed publish job with its retained artifact; do not rebuild it.");
  throw new Error(`Cannot establish release intent: registry returned ${response.status}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  if (!/^[a-f0-9]{40}$/.test(event.before ?? "") || /^0+$/.test(event.before)) throw new Error("A main push requires an exact previous commit.");
  const before = JSON.parse(execFileSync("git", ["show", `${event.before}:package.json`], { encoding: "utf8", timeout: 30000 }));
  const current = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const result = releaseIntent({ eventName: process.env.GITHUB_EVENT_NAME, ref: process.env.GITHUB_REF, before, current, changelog: fs.readFileSync("CHANGELOG.md", "utf8") });
  if (result.publish) await assertVersionUnpublished(current);
  for (const [key, value] of Object.entries(result)) if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  console.log(JSON.stringify(result, null, 2));
}
