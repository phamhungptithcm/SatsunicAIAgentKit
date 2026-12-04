import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const STATE = ".ai-agent-kit/mendix/installation.json";
export const EXCLUDED = new Set([".git", ".svn", ".hg", "$tf", "_darcs", ".bzr", ".jj", "node_modules", "deployment", "backups", "backup", ".ai-agent-kit", ".mxcli", ".cache", "vendor", "dist", "build"]);
export const hash = data => crypto.createHash("sha256").update(data).digest("hex");
export function entryExists(file) {
  try { fs.lstatSync(file); return true; } catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
export function inside(root, relative) {
  if (typeof relative !== "string" || !relative || relative.includes("\0") || path.isAbsolute(relative) || /^[A-Za-z]:/.test(relative)) throw new Error("Mendix path must be repository-relative.");
  const target = path.resolve(root, relative), rel = path.relative(root, target);
  if (rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) throw new Error("Mendix path escapes the repository.");
  let current = root;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    if (entryExists(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error("Mendix paths must not contain symbolic links.");
  }
  return target;
}
export function readState(root) {
  const file = inside(root, STATE);
  if (!fs.existsSync(file)) return null;
  if (fs.statSync(file).size > 1024 * 1024) throw new Error("Mendix installation metadata is too large.");
  const state = JSON.parse(fs.readFileSync(file, "utf8"));
  if (state.schema !== 1) throw new Error("Unsupported Mendix installation schema; existing files were preserved.");
  inside(root, state.project);
  return state;
}
export function discoverProject(root, selected) {
  root = fs.realpathSync(root);
  if (selected) {
    const file = inside(root, selected);
    if (!file.toLowerCase().endsWith(".mpr") || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error("Selected Mendix project must be an existing .mpr file.");
    return path.relative(root, file).split(path.sep).join("/");
  }
  const previous = readState(root);
  if (previous && fs.existsSync(inside(root, previous.project))) return previous.project;
  const candidates = []; let entries = 0;
  function visit(directory, depth) {
    if (depth > 12) throw new Error("Mendix discovery depth exceeded; select --mendix-project explicitly.");
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (++entries > 25000) throw new Error("Mendix discovery limit exceeded; select --mendix-project explicitly.");
      if (entry.isSymbolicLink() || EXCLUDED.has(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file, depth + 1);
      else if (entry.isFile() && /\.mpr$/i.test(entry.name)) candidates.push(path.relative(root, file).split(path.sep).join("/"));
    }
  }
  visit(root, 0);
  if (!candidates.length) throw new Error("No Mendix .mpr project found. Open the project repository and retry; no app was created.");
  if (candidates.length !== 1) throw new Error(`Choose a Mendix project with --mendix-project: ${candidates.sort().join(", ")}`);
  return candidates[0];
}
export function parseStatus(output, expectedProject) {
  // Contract-pinned to mxcli v0.35.0; never infer a version from a directory.
  const clean = output.replace(/\u001b\[[0-9;]*m/g, "");
  const version = clean.match(/(?:Mendix [Vv]ersion|Version):\s*(\d+\.\d+\.\d+(?:\.\d+)?)/)?.[1];
  const format = clean.match(/(?:MPR [Ff]ormat|Format):\s*v?([12])/i)?.[1];
  if (!version || !format) throw new Error("Cannot read the Mendix version/format from this project; no version was guessed.");
  return { version, format: Number(format), name: path.basename(expectedProject, path.extname(expectedProject)), nameSource: "mpr-filename" };
}
export function projectFiles(root, project) {
  const file = inside(root, project), parent = path.dirname(file), result = new Map();
  let bytes = 0;
  function visit(full) {
    const rel = path.relative(root, full).split(path.sep).join("/"); inside(root, rel);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) throw new Error(`Unsafe Mendix project entry: ${rel}`);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) if (!EXCLUDED.has(name)) visit(path.join(full, name));
    } else {
      bytes += stat.size;
      if (bytes > 1024 * 1024 * 1024 || result.size >= 50000) throw new Error("Mendix snapshot exceeds the supported size limit.");
      result.set(rel, hash(fs.readFileSync(full)));
    }
  }
  visit(file);
  for (const name of ["mprcontents", "javasource", "javascriptsource", "mdlsource", "mlsource", "modules", "widgets", "theme", "themesource", "userlib", "vendorlib", "resources", "project-settings.json"]) {
    const full = path.join(parent, name); if (entryExists(full)) visit(full);
  }
  return result;
}
export function revision(files) { return hash(JSON.stringify([...files].sort(([a], [b]) => a.localeCompare(b)))); }
