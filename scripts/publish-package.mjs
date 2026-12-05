import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { spawnCommandSync } from "../src/command.mjs";
import { compareStableVersions } from "./ci/release-intent.mjs";
import { verifyArchiveInstallation } from "../src/published-package.mjs";

const hash = (bytes, algorithm = "sha256", encoding = "hex") => crypto.createHash(algorithm).update(bytes).digest(encoding);

export function inspectReleasePackage({ root = process.cwd(), env = process.env } = {}) {
  const directory = path.join(root, ".ai-agent-kit/release-candidate");
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const archive = path.join(directory, "package.tgz"), stat = fs.lstatSync(archive);
  if (!stat.isFile() || stat.size < 1 || stat.size > 64 * 1024 * 1024) throw new Error("Invalid release archive.");
  const bytes = fs.readFileSync(archive);
  const head = spawnCommandSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  if (head.status !== 0 || !/^[a-f0-9]{40}$/.test(head.stdout.trim())) throw new Error("Release checkout must identify an exact commit.");
  if (manifest.schema_version !== 2 || manifest.archive !== "package.tgz" || manifest.candidate?.commit !== head.stdout.trim() || manifest.package_name !== pkg.name || manifest.version !== pkg.version || manifest.sha256 !== hash(bytes)) throw new Error("Release artifact does not match this checkout, version or checksum.");
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version) || !/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name)) throw new Error("A stable package name/version is required.");
  if (env.GITHUB_SHA && env.GITHUB_SHA !== head.stdout.trim()) throw new Error("Release artifact does not match the workflow commit.");
  if (env.GITHUB_REF?.startsWith("refs/tags/") && env.GITHUB_REF !== `refs/tags/v${pkg.version}`) throw new Error("Release tag must be v followed by the package version.");
  if (env.GITHUB_REPOSITORY && pkg.repository?.url !== `git+https://github.com/${env.GITHUB_REPOSITORY}.git`) throw new Error("package.json repository must match the publishing repository for npm provenance.");
  const unpacked = spawnCommandSync("tar", ["-xOf", archive, "package/package.json"], { cwd: root, encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
  if (unpacked.status !== 0) throw new Error("Cannot read the archive package identity.");
  const packed = JSON.parse(unpacked.stdout);
  if (packed.name !== pkg.name || packed.version !== pkg.version || packed.repository?.url !== pkg.repository?.url) throw new Error("Archive package identity differs from the checked-out source.");
  return { archive, bytes, name: pkg.name, version: pkg.version, sha256: manifest.sha256, integrity: `sha512-${hash(bytes, "sha512", "base64")}` };
}

// Re-running a successful upload is safe only when the registry has the same bytes.
export async function publicationState(candidate, request = fetch) {
  const response = await request(`https://registry.npmjs.org/${encodeURIComponent(candidate.name)}/${candidate.version}`, { redirect: "error", signal: AbortSignal.timeout(30000) });
  if (response.status === 404) { await response.body?.cancel?.(); return "UNPUBLISHED"; }
  if (!response.ok) throw new Error(`Registry lookup failed (${response.status}); no publication attempted.`);
  if (Number(response.headers?.get("content-length")) > 1024 * 1024) throw new Error("Registry metadata is too large.");
  const text = await response.text();
  if (Buffer.byteLength(text) > 1024 * 1024) throw new Error("Registry metadata is too large.");
  const metadata = JSON.parse(text);
  if (metadata.name !== candidate.name || metadata.version !== candidate.version) throw new Error("Registry returned a different package identity.");
  if (metadata.dist?.integrity !== candidate.integrity) return "VERSION_EXISTS_WITH_DIFFERENT_BYTES";
  return "ALREADY_PUBLISHED";
}

// Publication jobs are serialized, but verification may finish out of order.
// Never let an older candidate move the public latest tag backwards.
export async function assertForwardPublication(candidate, request = fetch) {
  const response = await request(`https://registry.npmjs.org/${encodeURIComponent(candidate.name)}/latest`, { redirect: "error", signal: AbortSignal.timeout(30000) });
  if (response.status === 404) { await response.body?.cancel?.(); return; }
  if (!response.ok) throw new Error("Cannot establish latest version; no publication attempted.");
  if (Number(response.headers?.get("content-length")) > 1024 * 1024) throw new Error("Latest metadata is too large.");
  const text = await response.text();
  if (Buffer.byteLength(text) > 1024 * 1024) throw new Error("Latest metadata is too large.");
  const metadata = JSON.parse(text);
  if (metadata.name !== candidate.name || compareStableVersions(candidate.version, metadata.version) <= 0) throw new Error("Candidate would regress or replace latest; no publication attempted.");
}

export async function publishReleasePackage(candidate, { allowExistingVersion = false, request = fetch, publish = archive => spawnCommandSync("npm", ["publish", archive, "--access", "public", "--tag", "latest", "--provenance", "--ignore-scripts"], { stdio: "inherit", timeout: 180000 }) } = {}) {
  const state = await publicationState(candidate, request);
  if (state === "VERSION_EXISTS_WITH_DIFFERENT_BYTES") {
    if (!allowExistingVersion) throw new Error("This version already exists with different bytes; choose a new version.");
    return { status: "SKIPPED_VERSION_EXISTS", version: candidate.version, reason: "Bump package.json version to publish these changes. The existing npm version and tag are unchanged." };
  }
  if (state === "ALREADY_PUBLISHED") return { status: state, version: candidate.version };
  await assertForwardPublication(candidate, request);
  const result = publish(candidate.archive);
  if (result.status !== 0 || result.error) throw new Error("npm rejected publication. Check the npm Trusted Publisher repository, workflow and publish permission; do not retry with a different archive.");
  return { status: "UPLOADED_AWAITING_READBACK", version: candidate.version };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 1 || !["--check", "--smoke", "--publish"].includes(args[0])) throw new Error("Use --check, --smoke or --publish.");
    const candidate = inspectReleasePackage();
    const result = args[0] === "--publish" ? await publishReleasePackage(candidate)
      : args[0] === "--smoke" ? verifyArchiveInstallation({ packageName: candidate.name, version: candidate.version, bytes: candidate.bytes })
        : { status: "VERIFIED_ARTIFACT", version: candidate.version, sha256: candidate.sha256 };
    console.log(JSON.stringify(result, null, 2));
    if (args[0] === "--publish" && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `release=${result.status !== "SKIPPED_VERSION_EXISTS"}\n`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
