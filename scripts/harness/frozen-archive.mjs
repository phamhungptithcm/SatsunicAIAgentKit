import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { deliveryCandidate, deliveryDigest, readDeliveryFile, readDeliveryJson } from "../../src/delivery-evidence.mjs";

export function assertFrozenArchive(root) {
  const candidate = deliveryCandidate(root);
  const manifest = readDeliveryJson(root, ".ai-agent-kit/release-candidate/manifest.json");
  const packed = readDeliveryFile(root, ".ai-agent-kit/release-candidate/package.tgz", 128 * 1024 * 1024);
  const pkg = readDeliveryJson(root, "package.json");
  if (manifest.schema_version !== 2 || manifest.archive !== "package.tgz" || manifest.sha256 !== packed.sha256 || manifest.package_name !== pkg.name || manifest.version !== pkg.version || deliveryDigest(manifest.candidate) !== deliveryDigest(candidate)) throw new Error("Frozen archive identity is missing, altered or stale for this candidate.");
  // A writer can re-hash a replaced archive. Compare the bytes to a new pack of
  // the verified source, without lifecycle scripts or changes to dist.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "aak-repack-"));
  try {
    const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temp], { cwd: root, encoding: "utf8", timeout: 180000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, npm_config_cache: path.join(temp, "cache") } });
    if (result.status !== 0 || result.error) throw new Error("Frozen archive reproducibility check failed to execute.");
    const records = JSON.parse(result.stdout);
    const name = records[0]?.filename;
    if (records.length !== 1 || typeof name !== "string" || path.basename(name) !== name) throw new Error("Unexpected repack output.");
    const expected = crypto.createHash("sha256").update(fs.readFileSync(path.join(temp, name))).digest("hex");
    if (expected !== packed.sha256) throw new Error("Frozen archive bytes do not match the verified source package.");
    if (deliveryDigest(candidate) !== deliveryDigest(deliveryCandidate(root))) throw new Error("Candidate changed during archive verification.");
    return { status: "PASSED", sha256: expected, candidate };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
