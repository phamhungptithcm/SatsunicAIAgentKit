import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { inside, STATE } from "./project.mjs";
import { selectedSkillRoots } from "../adapters.mjs";

const JOURNAL = ".ai-agent-kit/mendix/setup-journal.json";
const allowed = new Set([STATE, ".mcp.json", ".codex/config.toml", ".gitignore", ".ai/rules/mendix-model-safety.md"]);
for (const root of [".ai/skills-src", ...selectedSkillRoots(["codex", "claude"])]) for (const name of ["SKILL.md", "references/safe-changes.md", "references/verification.md"]) allowed.add(`${root}/mendix-development/${name}`);
for (const name of ["project.mjs", "tools.mjs", "bridge.mjs", "changes.mjs", "toolchain.json", "binding.mjs"]) allowed.add(`.ai-agent-kit/mendix/runtime/${name}`);
function read(root, rel) {
  const file = inside(root, rel);
  if (!fs.existsSync(file)) return null;
  if (!fs.statSync(file).isFile() || fs.statSync(file).size > 4 * 1024 * 1024) throw new Error(`Unsupported Mendix setup file: ${rel}`);
  return fs.readFileSync(file, "utf8");
}
function replace(root, rel, value) {
  const file = inside(root, rel);
  if (value === null) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stage = inside(root, `.ai-agent-kit/mendix/setup-staging/${crypto.randomUUID()}`);
  fs.mkdirSync(path.dirname(stage), { recursive: true });
  const fd = fs.openSync(stage, "wx", 0o600);
  try { fs.writeFileSync(fd, value); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(stage, file);
}
function load(root) {
  const text = read(root, JOURNAL); if (text === null) return null;
  const journal = JSON.parse(text);
  if (journal.schema !== 1 || !["APPLYING", "COMMITTED"].includes(journal.status) || !Array.isArray(journal.files) || journal.files.length > 64) throw new Error("Mendix setup journal cannot be verified; existing files were preserved.");
  const seen = new Set();
  for (const item of journal.files) {
    if (!allowed.has(item.path) || seen.has(item.path) || (item.before !== null && typeof item.before !== "string") || typeof item.after !== "string") throw new Error("Mendix setup journal contains an unsupported entry; existing files were preserved.");
    seen.add(item.path);
  }
  return journal;
}
export function recoverSetup(root) {
  const journal = load(root); if (!journal) return { status: "CLEAN", restored: [] };
  const conflicts = [], restored = [];
  if (journal.status === "APPLYING") {
    // Check all entries before restoring any. Interrupted temporary files live
    // under the ignored runtime directory and cannot block a fresh attempt.
    for (const item of journal.files) {
      const actual = read(root, item.path);
      if (actual !== item.before && actual !== item.after) conflicts.push(item.path);
    }
    if (conflicts.length) throw new Error(`Mendix setup recovery preserved concurrent edits: ${conflicts.join(", ")}. Report: ${inside(root, JOURNAL)}`);
    for (const item of [...journal.files].reverse()) {
      if (read(root, item.path) === item.after && item.before !== item.after) { replace(root, item.path, item.before); restored.push(item.path); }
    }
  }
  fs.rmSync(inside(root, JOURNAL));
  return { status: journal.status === "COMMITTED" ? "COMMITTED" : "ROLLED_BACK", restored };
}
export function beginSetup(root, files) {
  if (fs.existsSync(inside(root, JOURNAL))) throw new Error("Recover the prior Mendix setup before starting another.");
  const entries = [...files].map(([rel, after]) => {
    if (!allowed.has(rel) || typeof after !== "string") throw new Error(`Unsupported Mendix setup target: ${rel}`);
    return { path: rel, before: read(root, rel), after };
  }).filter(item => item.before !== item.after);
  const journal = { schema: 1, status: "APPLYING", files: entries };
  replace(root, JOURNAL, JSON.stringify(journal));
  return {
    apply() {
      for (const item of entries) {
        if (read(root, item.path) !== item.before) throw new Error(`Concurrent Mendix setup edit: ${item.path}`);
        replace(root, item.path, item.after);
      }
    },
    commit() { replace(root, JOURNAL, JSON.stringify({ ...journal, status: "COMMITTED" })); fs.rmSync(inside(root, JOURNAL)); },
    rollback() { return recoverSetup(root); }
  };
}
