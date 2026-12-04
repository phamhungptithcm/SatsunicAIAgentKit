import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

// Git finds changed ranges; merge those ranges against the common base rather
// than comparing line positions after insertions. No repository is modified.
export function mergeThreeWay(base, local, incoming) {
  if (local === incoming || incoming === base) return { content: local, changed: false };
  if (local === base) return { content: incoming, changed: true };
  if ([base, local, incoming].some(value => value.includes("\0") || Buffer.byteLength(value) > 2 * 1024 * 1024)) return { conflict: true, lines: [], reason: "binary or oversized content requires review" };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aak-content-merge-"));
  try {
    for (const [name, content] of Object.entries({ base, local, incoming })) fs.writeFileSync(path.join(directory, name), content, { mode: 0o600 });
    const changes = name => {
      const result = spawnSync("git", ["-c", "core.autocrlf=false", "diff", "--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "--text", "--unified=0", "--", "base", name], { cwd: directory, encoding: "utf8", timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
      if (result.error || ![0, 1].includes(result.status)) throw new Error("Unable to compare merge inputs");
      const next = lines(name === "local" ? local : incoming);
      return [...result.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(match => {
        const count = Number(match[2] ?? 1), nextCount = Number(match[4] ?? 1);
        const start = Number(match[1]) - (count ? 1 : 0);
        const nextStart = Number(match[3]) - (nextCount ? 1 : 0);
        return { start, end: start + count, content: next.slice(nextStart, nextStart + nextCount).join("") };
      });
    };
    const localChanges = changes("local"), incomingChanges = changes("incoming");
    const combined = [...localChanges];
    const conflicts = [];
    for (const right of incomingChanges) {
      let duplicate = false;
      for (const left of localChanges) {
        if (JSON.stringify(left) === JSON.stringify(right)) { duplicate = true; continue; }
        const leftInsert = left.start === left.end, rightInsert = right.start === right.end;
        const overlap = leftInsert && rightInsert ? left.start === right.start
          : leftInsert ? right.start < left.start && left.start < right.end
          : rightInsert ? left.start < right.start && right.start < left.end
          : Math.max(left.start, right.start) < Math.min(left.end, right.end);
        if (overlap) conflicts.push(Math.min(left.start, right.start) + 1);
      }
      if (!duplicate) combined.push(right);
    }
    if (conflicts.length) return { conflict: true, lines: [...new Set(conflicts)] };
    const original = lines(base), output = []; let cursor = 0;
    for (const change of combined.sort((a, b) => a.start - b.start || a.end - b.end)) {
      output.push(original.slice(cursor, change.start).join(""), change.content);
      cursor = change.end;
    }
    output.push(original.slice(cursor).join(""));
    return { content: output.join(""), changed: true };
  } catch (error) {
    return { conflict: true, lines: [], reason: error.message };
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}
