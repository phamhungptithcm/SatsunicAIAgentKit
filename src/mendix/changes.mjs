import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { inside, projectFiles, revision, hash } from "./project.mjs";
import { runTool, requireSuccess, isWriteQualified } from "./tools.mjs";

const safeId = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
function checkCancellation(deps) { if (deps.signal?.aborted) throw new Error("Mendix operation cancelled."); }
export function checkScript(script) {
  if (typeof script !== "string" || !script.trim() || Buffer.byteLength(script) > 128 * 1024) throw new Error("Supply a nonempty MDL change of at most 128 KiB.");
  // Restrict the bridge to model declarations. Commands that change the open
  // project, import/export files, run SQL, or manage runtimes belong elsewhere.
  // Strings/comments are consumed atomically; malformed input is rejected.
  const pattern = /(?:'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.)*"|\/\*[\s\S]*?\*\/|--[^\n]*|\/\/[^\n]*|[A-Za-z_][A-Za-z0-9_]*|\s+|[^A-Za-z_'"/\-]+)/gy;
  let offset = 0, match; const words = [];
  while ((match = pattern.exec(script))) { offset = pattern.lastIndex; if (/^[A-Za-z_]/.test(match[0])) words.push(match[0].toUpperCase()); }
  if (offset !== script.length) throw new Error("Unsupported or unterminated MDL token; use a focused model declaration.");
  if (words.some(word => ["CONNECT", "DISCONNECT", "OPEN", "IMPORT", "EXPORT", "EXECUTE", "INCLUDE", "SOURCE", "SHELL", "SQL", "CATALOG", "CONVERT", "DEPLOY"].includes(word))) throw new Error("This MDL includes an operation outside guarded model editing.");
  if (!words.some(word => ["CREATE", "ALTER"].includes(word))) throw new Error("The change must contain a model CREATE or ALTER declaration.");
  return script;
}
export async function assertEditorClosed(execute = runTool) {
  const args = process.platform === "win32" ? ["/FO", "CSV", "/NH"] : ["-A", "-o", "comm="];
  const result = await execute(process.platform === "win32" ? "tasklist" : "ps", args, { timeout: 5000 });
  if (result.code !== 0 || !result.stdout.trim()) throw new Error("Cannot establish Studio Pro process state; model writes remain disabled.");
  if (/(?:studiopro|studioprolauncher|mendix.*studio)/i.test(result.stdout)) throw new Error("Close the Mendix project in Studio Pro before file-based model edits.");
}
async function binding(root, context, authorize, paths = []) {
  if (!context || !safeId(context.taskId) || !safeId(context.sessionId) || !["codex", "claude"].includes(context.adapter)) throw new Error("A current host session and kit task binding are required for model changes.");
  if (!authorize) {
    const module = await import(new URL("./binding.mjs", import.meta.url));
    authorize = module.authorize;
  }
  await authorize(root, context, paths);
}
function writeGate(state) {
  if (state.repository && state.repository.type !== "git") throw new Error("Non-Git model writes are not qualified; model inspection remains available.");
  if (!state.writeReady || !state.validator?.writeReady || !isWriteQualified(state)) throw new Error("Model writes are unavailable: this exact project/tool/validator combination has not passed qualification. Reading remains available.");
}
function atomicJson(file, value) {
  const temp = `${file}.${crypto.randomUUID()}.tmp`, fd = fs.openSync(temp, "wx", 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(value, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { fs.renameSync(temp, file); } finally { fs.rmSync(temp, { force: true }); }
}
export async function previewChange(root, state, args, deps = {}) {
  checkCancellation(deps);
  writeGate(state); await binding(root, args.context, deps.authorize, [state.project]);
  await (deps.assertEditorClosed ?? assertEditorClosed)(); checkScript(args.script);
  const execute = deps.execute ?? runTool, before = projectFiles(root, state.project), beforeRevision = revision(before);
  const id = crypto.randomUUID(), directory = inside(root, `.ai-agent-kit/mendix/changes/${id}`), scratch = path.join(directory, "candidate");
  fs.mkdirSync(scratch, { recursive: true });
  for (const rel of before.keys()) { const target = inside(scratch, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(inside(root, rel), target); }
  const script = path.join(directory, "change.mdl"); fs.writeFileSync(script, args.script);
  const candidate = inside(scratch, state.project);
  try {
    requireSuccess(await execute(state.mxcli.path, ["check", script, "-p", candidate], { cwd: scratch, signal: deps.signal }), "MDL preflight failed");
    const diff = requireSuccess(await execute(state.mxcli.path, ["diff", script, "-p", candidate], { cwd: scratch, timeout: 120000, signal: deps.signal }), "Semantic preview failed");
    requireSuccess(await execute(state.mxcli.path, ["exec", script, "-p", candidate], { cwd: scratch, timeout: 120000, signal: deps.signal }), "Candidate change failed");
    const validation = requireSuccess(await execute(state.mxcli.path, ["docker", "check", "-p", candidate], { cwd: scratch, timeout: 180000, signal: deps.signal }), "Candidate model validation failed");
    checkCancellation(deps);
    const after = projectFiles(scratch, state.project);
    if (beforeRevision !== revision(projectFiles(root, state.project))) throw new Error("Project changed during preview; generate a new preview.");
    const receipt = { schema: 1, id, root, project: state.project, context: args.context, before: [...before], after: [...after], beforeRevision, afterRevision: revision(after), scriptHash: hash(args.script), mxcliHash: state.mxcli.sha256, createdAt: Date.now(), status: "PREVIEWED", validation };
    await binding(root, args.context, deps.authorize, [...new Set([...before.keys(), ...after.keys()])].filter(rel => before.get(rel) !== after.get(rel)));
    const recordReceipt = deps.recordReceipt ?? (await import("./binding.mjs")).recordReceipt;
    await recordReceipt(root, receipt);
    atomicJson(path.join(directory, "receipt.json"), receipt);
    return { receipt: id, beforeRevision, afterRevision: receipt.afterRevision, diff, validation, behaviorTest: "NOT_RUN", applied: false };
  } catch (error) { fs.rmSync(directory, { recursive: true, force: true }); throw error; }
}
export async function applyChange(root, state, args, deps = {}) {
  checkCancellation(deps);
  writeGate(state); await binding(root, args.context, deps.authorize, [state.project]); await (deps.assertEditorClosed ?? assertEditorClosed)();
  if (!/^[a-f0-9-]{36}$/.test(args.receipt ?? "")) throw new Error("Invalid Mendix preview receipt.");
  const directory = inside(root, `.ai-agent-kit/mendix/changes/${args.receipt}`), file = path.join(directory, "receipt.json");
  const receipt = JSON.parse(fs.readFileSync(file, "utf8")), scratch = path.join(directory, "candidate");
  if (receipt.status !== "PREVIEWED" || receipt.root !== root || receipt.project !== state.project || JSON.stringify(receipt.context) !== JSON.stringify(args.context) || receipt.mxcliHash !== state.mxcli.sha256 || Date.now() - receipt.createdAt > 30 * 60 * 1000) throw new Error("Mendix preview is stale or belongs to another task/session.");
  if (receipt.beforeRevision !== revision(projectFiles(root, state.project)) || receipt.afterRevision !== revision(projectFiles(scratch, state.project)) || receipt.scriptHash !== hash(fs.readFileSync(path.join(directory, "change.mdl")))) throw new Error("Mendix preview inputs changed; generate a new preview.");
  const verifyReceipt = deps.verifyReceipt ?? (await import("./binding.mjs")).verifyReceipt;
  await verifyReceipt(root, receipt);
  const perform = deps.perform ?? (await import("./binding.mjs")).perform;
  const lock = inside(root, ".ai-agent-kit/mendix/write.lock"); let fd;
  try { fd = fs.openSync(lock, "wx"); } catch { throw new Error("Another Mendix write or an interrupted transaction needs review before applying."); }
  fs.writeFileSync(fd, JSON.stringify({ receipt: receipt.id, root, pid: process.pid }));
  const journal = { status: "APPLYING", receipt: receipt.id, files: [] };
  const backup = path.join(directory, "backup"), journalPath = path.join(directory, "journal.json");
  try {
    atomicJson(journalPath, journal);
    const claimReceipt = deps.claimReceipt ?? (await import("./binding.mjs")).claimReceipt;
    await claimReceipt(root, receipt);
    if (receipt.beforeRevision !== revision(projectFiles(root, state.project))) throw new Error("Project changed before application.");
    const before = new Map(receipt.before), after = new Map(receipt.after);
    for (const rel of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(rel) === after.get(rel)) continue;
      checkCancellation(deps);
      const target = inside(root, rel), prior = fs.existsSync(target) ? hash(fs.readFileSync(target)) : null;
      if (prior !== (before.get(rel) ?? null)) throw new Error("Concurrent model edit detected; transaction requires recovery.");
      if (prior !== null) { const copy = inside(backup, rel); fs.mkdirSync(path.dirname(copy), { recursive: true }); fs.copyFileSync(target, copy); }
      journal.files.push({ path: rel, before: prior, after: after.get(rel) ?? null }); atomicJson(journalPath, journal);
      await perform(root, args.context, rel, () => {
        const current = fs.existsSync(target) ? hash(fs.readFileSync(target)) : null;
        if (current !== prior) throw new Error("Concurrent model edit detected inside the write authorization.");
        if (after.has(rel) && hash(fs.readFileSync(inside(scratch, rel))) !== after.get(rel)) throw new Error("Candidate changed during application.");
        if (!after.has(rel)) fs.rmSync(target);
        else { fs.mkdirSync(path.dirname(target), { recursive: true }); const temp = inside(root, `${rel}.aak-${receipt.id}`); fs.copyFileSync(inside(scratch, rel), temp, fs.constants.COPYFILE_EXCL); fs.renameSync(temp, target); }
      });
    }
    if (receipt.afterRevision !== revision(projectFiles(root, state.project))) throw new Error("Concurrent model edit detected after application.");
    receipt.status = "APPLIED"; atomicJson(file, receipt); journal.status = "APPLIED"; atomicJson(journalPath, journal);
    return { status: "APPLIED", receipt: receipt.id, changed: journal.files.map(item => item.path), modelValidation: "PASSED_ON_IDENTICAL_CANDIDATE", behaviorTest: "NOT_RUN", next: "Run the task's behavior regression and required review before reporting completion." };
  } catch (error) {
    journal.status = "NEEDS_RECOVERY"; journal.error = error.message; atomicJson(journalPath, journal);
    // Retain lock, backup and candidate. Recovery compares each file; never
    // restore a whole project over edits made by another writer.
    if (fd !== undefined) fs.closeSync(fd); fd = undefined;
    throw new Error(`Mendix change needs recovery: ${error.message}. Journal: ${journalPath}`);
  } finally { if (fd !== undefined) { fs.closeSync(fd); fs.rmSync(lock, { force: true }); } }
}

export async function recoverChange(root, state, args, deps = {}) {
  if (state.repository && state.repository.type !== "git") throw new Error("Non-Git model recovery is not qualified.");
  checkCancellation(deps);
  await binding(root, args.context, deps.authorize); await (deps.assertEditorClosed ?? assertEditorClosed)();
  if (!/^[a-f0-9-]{36}$/.test(args.receipt ?? "")) throw new Error("Invalid Mendix receipt.");
  const directory = inside(root, `.ai-agent-kit/mendix/changes/${args.receipt}`), journalPath = path.join(directory, "journal.json");
  const receipt = JSON.parse(fs.readFileSync(path.join(directory, "receipt.json"), "utf8"));
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")), lock = inside(root, ".ai-agent-kit/mendix/write.lock");
  if (!["APPLYING", "NEEDS_RECOVERY"].includes(journal.status) || receipt.root !== root || receipt.project !== state.project || JSON.stringify(receipt.context) !== JSON.stringify(args.context)) throw new Error("Recovery is not bound to this interrupted project/task.");
  const owner = JSON.parse(fs.readFileSync(lock, "utf8"));
  if (owner.receipt !== args.receipt || owner.root !== root) throw new Error("Another transaction owns the writer lock.");
  if (owner.pid !== process.pid) {
    try { process.kill(owner.pid, 0); throw new Error("The original writer is still running."); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  const verifyReceipt = deps.verifyReceipt ?? (await import("./binding.mjs")).verifyReceipt;
  await verifyReceipt(root, receipt);
  const perform = deps.perform ?? (await import("./binding.mjs")).perform;
  const before = new Map(receipt.before), after = new Map(receipt.after);
  const conflicts = [];
  for (const change of [...journal.files].reverse()) {
    if ((before.get(change.path) ?? null) !== change.before || (after.get(change.path) ?? null) !== change.after) throw new Error("Recovery journal differs from the trusted preview.");
    const file = inside(root, change.path), actual = fs.existsSync(file) ? hash(fs.readFileSync(file)) : null;
    if (actual === change.before) continue;
    if (actual !== change.after) { conflicts.push(change.path); continue; }
    if (change.before === null) await perform(root, args.context, change.path, () => {
      if (hash(fs.readFileSync(file)) !== change.after) throw new Error("Concurrent edit during recovery.");
      fs.rmSync(file);
    });
    else {
      const backup = inside(path.join(directory, "backup"), change.path);
      if (hash(fs.readFileSync(backup)) !== change.before) { conflicts.push(change.path); continue; }
      await perform(root, args.context, change.path, () => {
        const current = fs.existsSync(file) ? hash(fs.readFileSync(file)) : null;
        if (current !== change.after) throw new Error("Concurrent edit during recovery.");
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(backup, file);
      });
    }
  }
  journal.status = conflicts.length ? "NEEDS_RECOVERY" : "ROLLED_BACK"; atomicJson(journalPath, journal);
  if (!conflicts.length) fs.rmSync(lock);
  return { status: journal.status, conflicts, preservedConcurrentEdits: true };
}
