import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { hasSymlinkComponent } from "./paths.mjs";

const STORE = ".ai-agent-kit/svn";
const LIMIT = 32 * 1024 * 1024;
const hash = value => crypto.createHash("sha256").update(typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest("hex");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function run(root, args, deps = {}, optional = false) {
  const options = { cwd: root, timeout: 30000, maxBuffer: 64 * 1024 * 1024, encoding: "utf8", shell: false };
  const argv = args[0] === "--version" ? args : [args[0], "--non-interactive", "--no-auth-cache", ...args.slice(1)];
  const result = deps.runner ? deps.runner.run("svn", argv, options) : spawnSync("svn", argv, options);
  const code = result.code ?? result.status;
  if (code !== 0 || result.error) {
    if (optional) return null;
    throw new Error(`SVN ${args[0]} failed: ${result.error?.message ?? result.stderr ?? "SVN client unavailable"}. Existing backups were retained.`);
  }
  return result.stdout;
}
function xml(text) {
  if (typeof text !== "string" || /<!DOCTYPE|<!ENTITY/i.test(text) || !text.trim().endsWith(">")) throw new Error("Invalid SVN XML response.");
  return text;
}
function decode(text = "") {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, value) => value[0] === "#" ? String.fromCodePoint(value[1] === "x" ? parseInt(value.slice(2), 16) : Number(value.slice(1))) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[value]);
}
const attrs = text => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], decode(m[2])]));
const tag = (text, name) => decode(text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "");
export function parseSvnStatus(text) {
  if (!/<status(?:\s[^>]*)?\s*(?:>|\/>)/.test(xml(text))) throw new Error("Invalid SVN status response.");
  return [...xml(text).matchAll(/<entry\b([^>]*)>([\s\S]*?)<\/entry>/g)].map(m => {
    const entry = attrs(m[1]), status = attrs(m[2].match(/<wc-status\b([^>]*)>/)?.[1] ?? "");
    if (!entry.path || !status.item) throw new Error("Incomplete SVN status entry.");
    return { path: entry.path.split(path.sep).join("/"), ...status };
  });
}
function info(root, file, deps, optional = false) {
  const raw = run(root, ["info", "--xml", "--depth", "empty", "--", file === "." ? "." : `${file}@`], deps, optional);
  if (raw === null) return null;
  const body = xml(raw), entry = attrs(body.match(/<entry\b([^>]*)>/)?.[1] ?? "");
  return { url: tag(body, "url"), uuid: tag(body, "uuid"), revision: entry.revision ?? null, kind: entry.kind, schedule: tag(body, "schedule"), wcRoot: tag(body, "wcroot-abspath"), localLock: Boolean(tag(body, "token")) };
}
function rootFor(target, deps) {
  const root = fs.realpathSync(target);
  if (hasSymlinkComponent(root, ".svn") || !fs.statSync(path.join(root, ".svn")).isDirectory()) throw new Error("Select the SVN working-copy root.");
  const identity = info(root, ".", deps);
  if (!identity.uuid || !identity.url || fs.realpathSync(identity.wcRoot) !== root) throw new Error("SVN working-copy identity could not be verified.");
  return { root, identity: { root, uuid: identity.uuid, url: identity.url } };
}
function safePath(root, name) {
  if (typeof name !== "string" || !name || /[\x00-\x1f\\:]/.test(name) || path.isAbsolute(name) || name.split("/").some(p => !p || [".", "..", ".svn", ".git", ".ai-agent-kit"].includes(p))) throw new Error("Select a relative file path inside this working copy, outside source-control/runtime metadata.");
  if (hasSymlinkComponent(root, name)) throw new Error(`Symlinks are not supported for SVN mutations: ${name}`);
  return path.join(root, name);
}
function pathsFor(root, paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 100 || new Set(paths).size !== paths.length) throw new Error("Select 1–100 unique file paths for the checkpoint.");
  for (const name of paths) safePath(root, name);
  return [...paths].sort();
}
function content(root, name) {
  const file = safePath(root, name);
  if (!fs.existsSync(file)) return { exists: false };
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > LIMIT) throw new Error(`Checkpoint requires regular files with one link, at most 32 MiB each: ${name}`);
  const bytes = fs.readFileSync(file);
  return { exists: true, data: bytes.toString("base64"), mode: stat.mode & 0o777, sha256: hash(bytes) };
}
function properties(root, name, deps, tracked) {
  if (!tracked) return {};
  const raw = xml(run(root, ["proplist", "--xml", "--verbose", "--", `${name}@`], deps));
  return Object.fromEntries([...raw.matchAll(/<property\b([^>]*?)(?:\/>|>([\s\S]*?)<\/property>)/g)].map(m => {
    const a = attrs(m[1]);
    if (!a.name) throw new Error("Malformed SVN property.");
    return [a.name, a.encoding === "base64" ? (m[2] ?? "").replace(/\s/g, "") : Buffer.from(decode(m[2] ?? "")).toString("base64")];
  }).sort(([a], [b]) => a.localeCompare(b)));
}
function state(root, name, deps) {
  safePath(root, name);
  const entries = parseSvnStatus(run(root, ["status", "--xml", "--verbose", "--no-ignore", "--ignore-externals", "--depth", "empty", "--", `${name}@`], deps));
  const s = entries.find(e => e.path === name || path.resolve(root, e.path) === path.join(root, name));
  if (s && (s["wc-locked"] === "true" || s.switched === "true" || s["file-external"] === "true" || s["tree-conflicted"] === "true" || s.item === "conflicted" || s.props === "conflicted" || ["external", "obstructed", "incomplete", "ignored"].includes(s.item))) throw new Error(`SVN path needs review before checkpoint/recovery: ${name} (${s.item}, properties ${s.props}).`);
  const tracked = Boolean(s && s.item !== "unversioned");
  const i = tracked ? info(root, name, deps) : null;
  if (i && (!i.wcRoot || fs.realpathSync(i.wcRoot) !== root)) throw new Error(`Nested working copies and externals need their own task scope: ${name}`);
  if (i && (i.kind !== "file" || !i.uuid)) throw new Error(`Checkpoint scope must contain files: ${name}`);
  const binding = i ? { uuid: i.uuid, url: i.url, revision: i.revision, schedule: i.schedule, localLock: i.localLock, copied: s.copied ?? "false", movedFrom: s["moved-from"] ?? null, movedTo: s["moved-to"] ?? null } : null;
  return { path: name, binding, content: content(root, name), properties: properties(root, name, deps, tracked && i.schedule !== "delete") };
}
function snapshot(root, paths, deps) {
  const states = paths.map(name => state(root, name, deps));
  if (states.reduce((sum, s) => sum + (s.content.data?.length ?? 0) + Object.values(s.properties).reduce((bytes, value) => bytes + value.length, 0), 0) > LIMIT * 4 / 3) throw new Error("Checkpoint exceeds the 32 MiB total budget; select a smaller task scope.");
  return states;
}
function storePath(root, name = "") {
  const rel = `${STORE}${name ? `/${name}` : ""}`;
  if (hasSymlinkComponent(root, rel)) throw new Error("Unsafe SVN checkpoint storage symlink.");
  return path.join(root, rel);
}
function prepareStore(root, deps) {
  // Refuse to store backups in a versioned or scheduled runtime directory.
  const entries = parseSvnStatus(run(root, ["status", "--xml", "--verbose", "--depth", "empty", "--", ".ai-agent-kit@"], deps));
  if (entries.some(e => !["unversioned", "ignored", "none"].includes(e.item))) throw new Error("SVN checkpoint storage must remain unversioned: .ai-agent-kit.");
  fs.mkdirSync(storePath(root), { recursive: true, mode: 0o700 });
}
function writeJson(root, name, value) {
  const file = storePath(root, name), temporary = `${file}.${crypto.randomUUID()}.tmp`;
  const descriptor = fs.openSync(temporary, "wx", 0o600);
  try { fs.writeFileSync(descriptor, JSON.stringify(value, null, 2) + "\n"); fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
  fs.renameSync(temporary, file);
}
function readJson(root, name) {
  const file = storePath(root, name), stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > LIMIT * 3) throw new Error("Invalid or oversized SVN checkpoint record.");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function acquireLock(root) {
  const lock = storePath(root, "lock"), guard = storePath(root, "lock-recovery");
  const owner = JSON.stringify({ pid: process.pid, host: os.hostname(), started: new Date().toISOString() });
  if (fs.existsSync(guard)) throw new Error("SVN lock recovery is already in progress; preserve its record and retry after that process stops.");
  let descriptor;
  try { descriptor = fs.openSync(lock, "wx", 0o600); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    // Reclaim only a proven dead process on this machine. The guard prevents a
    // second reclaimer from deleting a newly acquired operation lock.
    try { fs.mkdirSync(guard, { mode: 0o700 }); }
    catch { throw new Error("Another SVN kit operation holds the checkpoint lock or is recovering it."); }
    try {
      const prior = fs.readFileSync(lock, "utf8"); let previous;
      try { previous = JSON.parse(prior); } catch { throw new Error("Another SVN kit operation holds an unreadable lock; preserve it for review."); }
      if (previous.host !== os.hostname() || !Number.isInteger(previous.pid) || previous.pid <= 0) throw new Error("Another SVN kit operation holds a lock whose owner cannot be verified.");
      let alive = true;
      try { process.kill(previous.pid, 0); } catch (error) { if (error.code === "ESRCH") alive = false; else throw error; }
      if (alive) throw new Error("Another SVN kit operation holds the checkpoint lock. Wait for it to finish.");
      if (fs.readFileSync(lock, "utf8") !== prior) throw new Error("Checkpoint lock changed during recovery; retry.");
      fs.unlinkSync(lock); descriptor = fs.openSync(lock, "wx", 0o600);
      fs.writeFileSync(descriptor, owner); fs.fsyncSync(descriptor);
      return descriptor;
    } finally { fs.rmdirSync(guard); }
  }
  // Close the gap between the initial guard check and exclusive creation.
  if (fs.existsSync(guard)) { fs.closeSync(descriptor); fs.unlinkSync(lock); throw new Error("SVN lock recovery is in progress; retry."); }
  fs.writeFileSync(descriptor, owner); fs.fsyncSync(descriptor);
  return descriptor;
}
function locked(root, deps, action) {
  prepareStore(root, deps);
  const descriptor = acquireLock(root);
  try { return action(); }
  finally { fs.closeSync(descriptor); fs.unlinkSync(storePath(root, "lock")); }
}
function checkpoint(root, identity, paths, deps) {
  const states = snapshot(root, paths, deps);
  if (!same(states, snapshot(root, paths, deps))) throw new Error("Files changed while creating the checkpoint; retry after the editor finishes writing.");
  const record = { schema: 1, identity, states }, id = crypto.randomUUID();
  writeJson(root, `${id}.json`, { ...record, digest: hash(record) });
  return { id, digest: hash(record), paths };
}
function loadCheckpoint(root, identity, id) {
  if (typeof id !== "string" || !/^[a-f\d-]{36}$/.test(id)) throw new Error("Invalid SVN checkpoint ID.");
  const saved = readJson(root, `${id}.json`), { digest, ...record } = saved;
  if (record.schema !== 1 || hash(record) !== digest || !same(record.identity, identity)) throw new Error("Checkpoint integrity or working-copy identity mismatch.");
  pathsFor(root, record.states.map(s => s.path));
  for (const state of record.states) {
    const c = state.content;
    if (!c || typeof c.exists !== "boolean" || (c.exists && (typeof c.data !== "string" || Buffer.from(c.data, "base64").toString("base64") !== c.data || hash(Buffer.from(c.data, "base64")) !== c.sha256 || !Number.isInteger(c.mode) || c.mode < 0 || c.mode > 0o777))) throw new Error("Invalid checkpoint file content.");
    if (!state.properties || typeof state.properties !== "object" || Array.isArray(state.properties)) throw new Error("Invalid checkpoint properties.");
    for (const [name, value] of Object.entries(state.properties)) if (!/^[A-Za-z_][\w:.-]*$/.test(name) || typeof value !== "string" || Buffer.from(value, "base64").toString("base64") !== value) throw new Error("Invalid checkpoint property value.");
  }
  return saved;
}
function bound(current, desired) {
  if (current.length !== desired.length || current.some((s, i) => s.path !== desired[i].path || !same(s.binding, desired[i].binding))) throw new Error("SVN base revision, schedule, move or working-copy binding changed. Preserve current work and create a new checkpoint after reviewing the SVN operation.");
}
export function probeSvn({ target }, deps = {}) {
  try {
    const version = run(target, ["--version", "--quiet"], deps).trim();
    const { identity } = rootFor(target, deps);
    return { status: "READY", version, identity, operations: ["inspect", "checkpoint", "restore-plan", "restore", "recover", "resolve-reviewed-text"] };
  } catch (error) { return { status: "UNAVAILABLE", reason: error.message, next: "Ask the agent to install or locate the SVN client and verify this working copy, then retry." }; }
}
export function inspectSvn({ target }, deps = {}) {
  const { root, identity } = rootFor(target, deps);
  const entries = parseSvnStatus(run(root, ["status", "--xml", "--verbose", "--no-ignore", "--ignore-externals", "--", "."], deps)).filter(e => e.path !== ".ai-agent-kit" && !e.path.startsWith(".ai-agent-kit/"));
  const diff = run(root, ["diff", "--internal-diff", "--", "."], deps);
  return { provider: "svn", identity, entries, conflicts: entries.filter(e => e.item === "conflicted" || e.props === "conflicted" || e["tree-conflicted"] === "true"), diff, revision: info(root, ".", deps).revision, readOnly: true };
}
export function createSvnCheckpoint({ target, paths }, deps = {}) {
  const { root, identity } = rootFor(target, deps); paths = pathsFor(root, paths);
  return locked(root, deps, () => ({ status: "CHECKPOINT_CREATED", ...checkpoint(root, identity, paths, deps) }));
}
export function planSvnRestore({ target, checkpoint: id }, deps = {}) {
  const { root, identity } = rootFor(target, deps), saved = loadCheckpoint(root, identity, id);
  const current = snapshot(root, saved.states.map(s => s.path), deps); bound(current, saved.states);
  return { status: "RESTORE_PREVIEW", checkpoint: id, expected: hash({ checkpoint: saved.digest, current }), changes: current.filter((s, i) => !same(s, saved.states[i])).map(s => s.path), files: current.map((s, i) => ({ path: s.path, current: { exists: s.content.exists, sha256: s.content.sha256 ?? null, mode: s.content.mode ?? null }, restore: { exists: saved.states[i].content.exists, sha256: saved.states[i].content.sha256 ?? null, mode: saved.states[i].content.mode ?? null }, changedProperties: [...new Set([...Object.keys(s.properties), ...Object.keys(saved.states[i].properties)])].filter(name => s.properties[name] !== saved.states[i].properties[name]) })), readOnly: true };
}
function operationsFor(before, desired) {
  const operations = [];
  for (let index = 0; index < desired.length; index++) {
    if (!same(before[index].content, desired[index].content)) operations.push({ index, kind: "content" });
    for (const name of [...new Set([...Object.keys(before[index].properties), ...Object.keys(desired[index].properties)])].sort()) {
      if (before[index].properties[name] !== desired[index].properties[name]) operations.push({ index, kind: "property", name });
    }
  }
  return operations;
}
function expectedStates(journal, operations, completed) {
  const states = structuredClone(journal.before);
  for (const op of operations.slice(0, completed)) {
    if (op.kind === "content") states[op.index].content = journal.desired[op.index].content;
    else if (op.name in journal.desired[op.index].properties) states[op.index].properties[op.name] = journal.desired[op.index].properties[op.name];
    else delete states[op.index].properties[op.name];
  }
  for (const state of states) state.properties = Object.fromEntries(Object.entries(state.properties).sort(([a], [b]) => a.localeCompare(b)));
  return states;
}
function performOperation(root, op, desired, before, deps) {
  const file = safePath(root, desired.path);
  if (("svn:needs-lock" in before.properties || "svn:needs-lock" in desired.properties) && !before.binding?.localLock) throw new Error("This SVN file requires a native lock before restoration; existing work and checkpoints were preserved.");
  if (op.kind === "content") {
    if (!same(content(root, desired.path), before.content)) throw new Error("Concurrent file edit detected before replacement.");
    if (desired.content.exists) {
      if (!fs.existsSync(path.dirname(file))) throw new Error(`Parent directory is missing: ${desired.path}`);
      const temporary = storePath(root, `file-${crypto.randomUUID()}.tmp`);
      try {
        const fd = fs.openSync(temporary, "wx", desired.content.mode);
        try { fs.writeFileSync(fd, Buffer.from(desired.content.data, "base64")); fs.fchmodSync(fd, desired.content.mode); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        safePath(root, desired.path);
        if (!same(content(root, desired.path), before.content)) throw new Error("Concurrent file edit detected before replacement.");
        fs.renameSync(temporary, file);
      } finally { fs.rmSync(temporary, { force: true }); }
    } else if (fs.existsSync(file)) fs.unlinkSync(file);
  } else if (!(op.name in desired.properties)) run(root, ["propdel", op.name, "--", `${desired.path}@`], deps);
  else {
    const temporary = storePath(root, `property-${crypto.randomUUID()}`);
    try { fs.writeFileSync(temporary, Buffer.from(desired.properties[op.name], "base64"), { mode: 0o600, flag: "wx" }); run(root, ["propset", op.name, "--file", temporary, "--", `${desired.path}@`], deps); }
    finally { fs.rmSync(temporary, { force: true }); }
  }
}
function finishRestore(root, journal, deps) {
  const operations = operationsFor(journal.before, journal.desired), paths = journal.desired.map(s => s.path);
  for (let cursor = journal.completed; cursor < operations.length; cursor++) {
    const current = snapshot(root, paths, deps), before = expectedStates(journal, operations, cursor), after = expectedStates(journal, operations, cursor + 1), op = operations[cursor];
    // A process may stop after the native operation but before the cursor write.
    // Only its exact recorded before/after states are eligible for resumption.
    if (!same(current, after)) {
      if (!same(current, before)) throw new Error("Concurrent edit or partial file write detected. Recovery stopped; current files and both checkpoints were retained.");
      performOperation(root, op, journal.desired[op.index], before[op.index], deps);
      if (deps.afterMutation) deps.afterMutation(cursor);
      if (!same(snapshot(root, paths, deps), after)) throw new Error("SVN restore verification failed; recovery journal and backups were retained.");
    }
    journal.completed = cursor + 1; writeJson(root, "restore.json", journal);
    if (deps.afterFile && operations[cursor + 1]?.index !== op.index) deps.afterFile(op.index);
  }
  if (!same(snapshot(root, paths, deps), journal.desired)) throw new Error("Concurrent edit detected during final restore verification; checkpoints retained.");
  journal.status = "RESTORED"; writeJson(root, "restore.json", journal);
  return { status: "RESTORED", checkpoint: journal.checkpoint, undoCheckpoint: journal.undoCheckpoint, restored: paths };
}
export function restoreSvnCheckpoint({ target, checkpoint: id, expected }, deps = {}) {
  const { root, identity } = rootFor(target, deps);
  return locked(root, deps, () => {
    if (fs.existsSync(storePath(root, "restore.json")) && readJson(root, "restore.json").status === "RESTORING") throw new Error("An interrupted restore exists. Recover it before starting another restore.");
    const saved = loadCheckpoint(root, identity, id), current = snapshot(root, saved.states.map(s => s.path), deps); bound(current, saved.states);
    for (let i = 0; i < current.length; i++) if (!same(current[i], saved.states[i]) && ("svn:needs-lock" in current[i].properties || "svn:needs-lock" in saved.states[i].properties) && !current[i].binding?.localLock) throw new Error("This SVN file requires a native lock before restoration; existing work and checkpoints were preserved.");
    if (expected !== hash({ checkpoint: saved.digest, current })) throw new Error("Restore preview is stale. Review a fresh preview; no project files were changed.");
    const undo = checkpoint(root, identity, saved.states.map(s => s.path), deps);
    if (!same(loadCheckpoint(root, identity, undo.id).states, current)) throw new Error("Concurrent edit during undo checkpoint creation; no project files were changed.");
    const journal = { schema: 1, status: "RESTORING", identity, checkpoint: id, undoCheckpoint: undo.id, before: current, desired: saved.states, completed: 0 };
    writeJson(root, "restore.json", journal);
    return finishRestore(root, journal, deps);
  });
}
export function recoverSvnRestore({ target }, deps = {}) {
  const { root, identity } = rootFor(target, deps);
  return locked(root, deps, () => {
    const journal = readJson(root, "restore.json");
    if (!same(journal.identity, identity) || journal.schema !== 1) throw new Error("Recovery identity mismatch.");
    const saved = loadCheckpoint(root, identity, journal.checkpoint), undo = loadCheckpoint(root, identity, journal.undoCheckpoint);
    if (!same(journal.desired, saved.states) || !same(journal.before, undo.states) || !Number.isInteger(journal.completed) || journal.completed < 0 || journal.completed > operationsFor(undo.states, saved.states).length) throw new Error("Recovery journal integrity mismatch.");
    if (journal.status === "RESTORED") return { status: "ALREADY_RESTORED", currentMatches: same(snapshot(root, journal.desired.map(s => s.path), deps), journal.desired), undoCheckpoint: journal.undoCheckpoint };
    if (journal.status !== "RESTORING") throw new Error("Invalid recovery state.");
    return finishRestore(root, journal, deps);
  });
}
function conflictMetadata(raw) {
  const sorted = value => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  return hash({ url: tag(raw, "url"), uuid: tag(raw, "uuid"), schedule: tag(raw, "schedule"), lock: tag(raw, "token"),
    entries: [...raw.matchAll(/<(entry|conflict|version)\b([^>]*)>/g)].map(m => [m[1], sorted(attrs(m[2]))]),
    artifacts: ["prev-base-file", "prev-wc-file", "cur-base-file"].map(name => tag(raw, name)) });
}
export function resolveSvnConflict({ target, file, expectedSha256 }, deps = {}) {
  const { root, identity } = rootFor(target, deps); safePath(root, file);
  return locked(root, deps, () => {
    const report = inspectSvn({ target: root }, deps), conflict = report.conflicts.find(e => e.path === file);
    if (!conflict || conflict["tree-conflicted"] === "true" || conflict.props === "conflicted") throw new Error("Select a text conflict. Tree and property conflicts require a reviewed native SVN resolution before proceeding.");
    const candidate = content(root, file);
    if (!candidate.exists || candidate.sha256 !== expectedSha256) throw new Error("Reviewed conflict content changed. Review the current file before resolving.");
    const bytes = Buffer.from(candidate.data, "base64");
    if (bytes.includes(0) || /^(?:<{7}|={7}|>{7}|\|{7})/m.test(bytes.toString("utf8"))) throw new Error("Unresolved conflict markers or binary content remain. Review and merge the text first.");
    const raw = xml(run(root, ["info", "--xml", "--", `${file}@`], deps));
    const artifacts = [...raw.matchAll(/<(prev-base-file|prev-wc-file|cur-base-file)>([\s\S]*?)<\/\1>/g)].map(m => {
      const absolute = path.resolve(root, decode(m[2]));
      const name = path.relative(root, absolute).split(path.sep).join("/");
      return { path: name, content: content(root, name) };
    });
    if (!artifacts.length) throw new Error("SVN did not expose conflict artifact paths; preserve the conflict for native review.");
    const id = crypto.randomUUID(); writeJson(root, `conflict-${id}.json`, { identity, file, candidate, artifacts, svnInfo: raw });
    if (!same(content(root, file), candidate) || conflictMetadata(xml(run(root, ["info", "--xml", "--", `${file}@`], deps))) !== conflictMetadata(raw) || artifacts.some(artifact => !same(content(root, artifact.path), artifact.content))) throw new Error("Concurrent edit or conflict metadata change detected before resolving; backup retained.");
    run(root, ["resolve", "--accept", "working", "--depth", "empty", "--", `${file}@`], deps);
    const remaining = inspectSvn({ target: root }, deps).conflicts.some(e => e.path === file);
    if (remaining || !same(content(root, file), candidate)) throw new Error("Conflict resolution did not preserve the reviewed content; inspect the retained backup.");
    return { status: "RESOLVED", file, backup: `${STORE}/conflict-${id}.json`, contentSha256: candidate.sha256, next: "Run project checks and review the native SVN diff before submitting." };
  });
}

export function cancelSvnRestore({ target }, deps = {}) {
  const { root, identity } = rootFor(target, deps);
  return locked(root, deps, () => {
    const journal = readJson(root, "restore.json");
    if (!same(journal.identity, identity) || journal.schema !== 1) throw new Error("Recovery identity mismatch.");
    if (journal.status !== "RESTORING") return { status: "NO_PENDING_RESTORE", projectFilesChanged: false };
    const archived = `cancelled-restore-${crypto.randomUUID()}.json`;
    writeJson(root, archived, journal);
    writeJson(root, "restore.json", { ...journal, status: "CANCELLED", archived });
    return { status: "CANCELLED_KEEPING_CURRENT", projectFilesChanged: false, journal: `${STORE}/${archived}`, checkpoint: journal.checkpoint, undoCheckpoint: journal.undoCheckpoint, next: "Current files and checkpoints were retained. Inspect the current SVN diff before continuing or creating a new checkpoint." };
  });
}
