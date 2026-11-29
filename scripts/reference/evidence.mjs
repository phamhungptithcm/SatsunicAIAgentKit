import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Reference artifacts use the same input hashing convention without storing another task state.
export function referenceInputs(root) {
  const entries = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (["node_modules", "target", "dist"].includes(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Reference input cannot be a symbolic link.");
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) entries.push({ path: path.relative(root, file).split(path.sep).join("/"), sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") });
      if (entries.length > 1000) throw new Error("Reference input inventory exceeded its bounded budget.");
    }
  }
  visit(root); return entries;
}
