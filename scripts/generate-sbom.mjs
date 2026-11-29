import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function generateSbom({ root = process.cwd(), output = path.join("dist", "sbom.spdx.json") } = {}) {
  const packageData = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const lockData = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  const packages = Object.entries(lockData.packages ?? {}).map(([location, metadata], index) => ({
    SPDXID: `SPDXRef-Package-${index}`,
    name: metadata.name ?? (location || packageData.name),
    versionInfo: metadata.version ?? "unknown",
    downloadLocation: "NOASSERTION",
    filesAnalyzed: false
  }));
  const commitTime = spawnSync("git", ["show", "-s", "--format=%ct", "HEAD"], { cwd: root, encoding: "utf8", timeout: 30000 });
  const epoch = Number(process.env.SOURCE_DATE_EPOCH ?? (commitTime.status === 0 ? commitTime.stdout.trim() : 0));
  if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > 253402300799) throw new Error("SOURCE_DATE_EPOCH must be a valid epoch second.");
  const identity = crypto.createHash("sha256").update(JSON.stringify({ packageData, lockData })).digest("hex");
  const document = {
    spdxVersion: "SPDX-2.3",
    dataLicense: "CC0-1.0",
    SPDXID: "SPDXRef-DOCUMENT",
    name: `${packageData.name}-${packageData.version}`,
    documentNamespace: `https://github.com/phamhungptithcm/ai-agent-kit/sbom/${packageData.version}/${identity}`,
    creationInfo: {
      created: new Date(epoch * 1000).toISOString(),
      creators: ["Tool: @hunpeolabs/ai-agent-kit"]
    },
    packages
  };
  const target = path.join(root, output);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
  return target;
}
