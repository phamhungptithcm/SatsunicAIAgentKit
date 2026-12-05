import { readScannedSource } from "./pulse-scanner.mjs";
import { pulseDigest, pulseFingerprint } from "./pulse-contract.mjs";

// Exact normalized-line clones are review signals, not a mandate to merge domain concepts.
// Findings enter Pulse's existing catalog/baseline/ratchet rather than a second policy engine.
export function duplicationFindings(scan) {
  if (!scan.config.duplication) return [];
  const minimum = scan.config.duplication.min_lines ?? 12;
  return sourceDuplicationFindings(scan.inventory.entries.filter(entry => entry.role === "source" && !/(^|\/)(migrations?|fixtures?|generated|vendor|dist)(\/|$)/i.test(entry.path)).map(entry => ({ path: entry.path, source: readScannedSource(scan, entry) })), minimum, () => scan.deadline.check("duplication analysis"), true);
}

export function sourceDuplicationFindings(sources, minimum = 8, checkDeadline = () => {}, preserveCrossFileIdentity = false) {
  const blocks = new Map(); const pairs = new Map(); let windows = 0;
  for (const entry of sources) {
    const lines = entry.source.split(/\r?\n/).map((text, index) => ({ text: text.trim(), line: index + 1 })).filter(({ text }) => text && !/^(?:\/\/|\/\*|\*|#)/.test(text));
    for (let index = 0; index + minimum <= lines.length; index++) {
      if (++windows > 100000) throw new Error("Duplication scan exceeded 100000 bounded windows; narrow the reviewed scope.");
      checkDeadline();
      const text = lines.slice(index, index + minimum).map(l => l.text).join("\n");
      if (text.length < 180) continue;
      const hash = pulseDigest(text); const occurrences = blocks.get(hash) ?? [];
      for (const old of occurrences) {
        if (old.path === entry.path && index - old.index < minimum) continue;
        const paths = [old.path, entry.path].sort();
        const legacy = preserveCrossFileIdentity && old.path !== entry.path;
        const key = (legacy ? paths : [...paths, old.line, lines[index].line]).join("\0");
        if (!pairs.has(key)) {
          const identity = { paths, block_hash: hash, minimum_lines: minimum, ...(legacy ? {} : {lines: [old.line, lines[index].line]}) };
          pairs.set(key, { type: "duplication", fingerprint: pulseFingerprint("duplication", identity), identity, title: `${minimum}+ normalized source lines repeated across ${paths.join(" and ")}`, evidence_tier: "SOURCE_FALLBACK", locations: [{ path: old.path, line: old.line }, { path: entry.path, line: lines[index].line }], notice: "Investigate shared ownership before consolidating; similarity alone does not establish shared semantics." });
        }
      }
      if (occurrences.length >= 50 || pairs.size >= 2000) throw new Error("Duplication findings exceed bounded evidence budget.");
      occurrences.push({ path: entry.path, line: lines[index].line, index });
      blocks.set(hash, occurrences);
    }
  }
  return [...pairs.values()].sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
}
