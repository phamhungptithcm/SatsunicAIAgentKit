import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { hasSymlinkComponent } from "./paths.mjs";

const hash = text => crypto.createHash("sha256").update(text).digest("hex");

// Older updates saved merged output as the next baseline. Their transaction
// reports retain the incoming package text. Recover only when the saved output
// hash matches the installed baseline; never infer a baseline from current edits.
export function recoverLegacyBaselines(root, entries) {
  const pending = new Map(entries.filter(entry => entry.baseKind !== "upstream" && entry.baseSha256).map(entry => [entry.path, entry]));
  const recovered = new Map();
  const directory = ".ai-agent-kit/transactions";
  if (!pending.size || hasSymlinkComponent(root, directory) || !fs.existsSync(path.join(root, directory))) return recovered;
  let total = 0;
  const candidates = fs.readdirSync(path.join(root, directory), { withFileTypes: true }).filter(entry => entry.isDirectory()).slice(-512).reverse();
  for (const candidate of candidates) {
    const rel = `${directory}/${candidate.name}/report.json`;
    if (hasSymlinkComponent(root, rel)) continue;
    let report;
    try {
      const file = path.join(root, rel), stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024) continue;
      total += stat.size;
      if (total > 64 * 1024 * 1024) break;
      report = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch { continue; }
    if (!["APPLIED", "NEEDS_REVIEW"].includes(report.status) || !Array.isArray(report.decisions)) continue;
    for (const decision of report.decisions) {
      const entry = pending.get(decision.path);
      if (!entry || typeof decision.incoming !== "string") continue;
      const output = decision.action === "MERGE" ? decision.next : ["PRESERVE_LOCAL", "UNCHANGED"].includes(decision.action) ? decision.local : ["CREATE", "UPDATE"].includes(decision.action) ? decision.incoming : null;
      if (typeof output !== "string" || hash(output) !== entry.baseSha256) continue;
      if (decision.evidence?.incomingSha256 !== hash(decision.incoming)) continue;
      recovered.set(entry.path, decision.incoming);
      pending.delete(entry.path);
    }
    if (!pending.size) break;
  }
  return recovered;
}
