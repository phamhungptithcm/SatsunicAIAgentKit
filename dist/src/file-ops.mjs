import crypto from "node:crypto";
import { mergeThreeWay } from "./content-merge.mjs";
import { mergeHostJson, mergeHostToml } from "./config-merge.mjs";
import fs from "node:fs";
import path from "node:path";
import { hasSymlinkComponent, isApprovedConfigPath, normalizeRelPath } from "./paths.mjs";
import { MANAGED_BEGIN, MANAGED_END } from "./templates.mjs";

export function ensureParent(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

export function readIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
}

export function mergeManagedSection(existing, section) {
  if (existing == null || existing.length === 0) return section;
  const begin = existing.indexOf(MANAGED_BEGIN);
  const end = existing.indexOf(MANAGED_END);
  if ((begin === -1) !== (end === -1)) {
    return { conflict: "managed section markers are incomplete" };
  }
  if (begin === -1) {
    const spacer = existing.endsWith("\n") ? "\n" : "\n\n";
    return `${existing}${spacer}${section}`;
  }
  const afterEnd = end + MANAGED_END.length;
  return `${existing.slice(0, begin)}${section.trimEnd()}${existing.slice(afterEnd)}`;
}

export function createTransaction(root, transactionId, packageVersion, initialStatus, detection, gitInfo, options = {}) {
  const txRoot = path.join(root, ".ai-agent-kit", "transactions", transactionId);
  const backupRoot = path.join(root, ".ai-agent-kit", "backups", transactionId);
  if (options.createDirectories !== false) {
    fs.mkdirSync(txRoot, { recursive: true });
    fs.mkdirSync(backupRoot, { recursive: true });
  }
  const state = {
    transactionId,
    packageVersion,
    repositoryRoot: root,
    repositoryCommit: gitInfo.commit,
    initialGitStatus: initialStatus,
    detectedProfile: detection,
    installationPlan: [],
    filesCreated: [],
    filesUpdated: [],
    filesPreserved: [],
    filesSkipped: [],
    conflicts: [],
    backups: [],
    toolInstallationResults: [],
    indexResults: [],
    validationResults: [],
    txRoot,
    backupRoot,
    touched: new Set()
  };
  return state;
}

export function writeTransactionReport(transaction, filename = "report.json") {
  const serializable = { ...transaction, touched: [...transaction.touched] };
  fs.writeFileSync(path.join(transaction.txRoot, filename), JSON.stringify(serializable, null, 2) + "\n");
}

function backupExisting(root, transaction, relPath) {
  const source = path.join(root, relPath);
  if (!fs.existsSync(source)) return null;
  const backup = path.join(transaction.backupRoot, relPath);
  ensureParent(backup);
  fs.copyFileSync(source, backup);
  transaction.backups.push({ relPath, backup: path.relative(root, backup).replaceAll("\\", "/") });
  return backup;
}

export function writeConfigFile(root, transaction, relPath, content, options = {}) {
  const rel = normalizeRelPath(relPath);
  if (!isApprovedConfigPath(rel)) {
    throw new Error(`Bootstrap attempted to modify a non-approved path: ${rel}`);
  }
  if (hasSymlinkComponent(root, rel)) {
    throw new Error(`Bootstrap refuses to write through a symbolic link: ${rel}`);
  }
  transaction.installationPlan.push({ relPath: rel, mode: options.mode ?? "replace" });
  if (options.dryRun) return { action: "planned" };

  const filePath = path.join(root, rel);
  const existing = readIfExists(filePath);
  let next = content;
  const savedBase = transaction.priorManaged?.get(rel)?.baseSnapshot;
  const priorBase = savedBase ? normalizeRelPath(savedBase) : null;
  const baselinePath = priorBase?.startsWith(".ai-agent-kit/baselines/") && !hasSymlinkComponent(root, priorBase) ? path.join(root, priorBase) : null;
  const baselineStat = baselinePath && fs.existsSync(baselinePath) ? fs.statSync(baselinePath) : null;
  let baseline = baselineStat?.isFile() && baselineStat.size <= 10_000_000 ? readIfExists(baselinePath) : null;
  if (baseline != null && transaction.priorManaged?.get(rel)?.baseSha256 && crypto.createHash("sha256").update(baseline).digest("hex") !== transaction.priorManaged.get(rel).baseSha256) baseline = null;
  baseline = transaction.legacyBaselines?.get(rel) ?? baseline;
  const historicalBaselineUnverified = priorBase && transaction.priorManaged.get(rel).baseKind !== "upstream" && !transaction.legacyBaselines?.has(rel);
  const upstream = options.upstreamContent ?? content;
  transaction.incomingContents ??= new Map(); transaction.incomingContents.set(rel, options.mode === "managed-section" ? upstream.trimEnd() : upstream);
  if (options.mode === "managed-section") {
    let section = content;
    if (existing != null) {
      const begin = existing.indexOf(MANAGED_BEGIN), end = existing.indexOf(MANAGED_END);
      if (begin >= 0 && end > begin) {
        const local = existing.slice(begin, end + MANAGED_END.length);
        const prior = transaction.priorManaged?.get(rel);
        if (historicalBaselineUnverified && local !== content.trimEnd()) return recordConflict(transaction, rel, baseline, local, content.trimEnd());
        const base = baseline ?? (prior?.installedSha256 === crypto.createHash("sha256").update(local).digest("hex") ? local : null);
        if (base == null && local !== content.trimEnd()) return recordConflict(transaction, rel, null, local, content.trimEnd());
        const result = mergeThreeWay(base ?? local, local, content.trimEnd());
        if (result.conflict) return recordConflict(transaction, rel, base, local, content.trimEnd());
        section = result.content;
      }
    }
    const merged = mergeManagedSection(existing, section);
    if (typeof merged === "object" && merged.conflict) {
      transaction.conflicts.push(`${rel}: ${merged.conflict}`);
      transaction.filesSkipped.push(rel);
      return { action: "conflict" };
    }
    next = merged;
  } else if (existing != null && options.generatedOnly && [".claude/settings.json", ".codex/hooks.json", ".mcp.json"].includes(rel)) {
    try { next = mergeHostJson(existing, content, baseline); }
    catch (error) { throw new Error(`${rel}: ${error.message}. Correct this file and rerun installation; your settings were preserved.`); }
  } else if (existing != null && options.generatedOnly && rel === ".codex/config.toml") {
    try { next = mergeHostToml(existing, content, baseline); }
    catch (error) { throw new Error(`${rel}: ${error.message}. Your settings were preserved.`); }
  } else if (existing != null && existing !== content && options.generatedOnly && transaction.priorManaged?.has(rel)) {
    const prior = transaction.priorManaged.get(rel);
    if (historicalBaselineUnverified) return recordConflict(transaction, rel, baseline, existing, content);
    const base = baseline ?? (crypto.createHash("sha256").update(existing).digest("hex") === prior.installedSha256 ? existing : null);
    const merged = base != null ? mergeThreeWay(base, existing, content) : { conflict: true };
    if (merged.conflict) return recordConflict(transaction, rel, base, existing, content);
    next = merged.content;
    if (next !== content) {
      transaction.customizationsPreserved ??= [];
      transaction.customizationsPreserved.push(rel);
    }
  } else if (
    existing != null &&
    existing !== content &&
    options.generatedOnly &&
    !transaction.priorManaged?.has(rel)
  ) {
    return recordConflict(transaction, rel, null, existing, content);
  }

  if (existing === next) {
    transaction.filesPreserved.push(rel);
    return { action: "unchanged" };
  }

  if (existing != null) backupExisting(root, transaction, rel);
  ensureParent(filePath);
  fs.writeFileSync(filePath, next, "utf8");
  transaction.touched.add(rel);
  if (existing == null) transaction.filesCreated.push(rel);
  else transaction.filesUpdated.push(rel);
  return { action: existing == null ? "created" : "updated" };
}

export function rollback(root, transaction) {
  for (const rel of [...transaction.touched].reverse()) {
    const backup = transaction.backups.find((item) => item.relPath === rel);
    const target = path.join(root, rel);
    if (backup) {
      ensureParent(target);
      fs.copyFileSync(path.join(root, backup.backup), target);
    } else if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true, recursive: true });
    }
  }
  writeTransactionReport(transaction, "rollback-report.json");
}


function recordConflict(transaction, rel, base, local, incoming) {
  transaction.conflicts.push(`${rel}: overlapping or unowned edits need an agent review; the existing installation is preserved`);
  transaction.filesPreserved.push(rel);
  transaction.mergeConflicts ??= [];
  transaction.mergeConflicts.push({ path: rel, base, local, incoming });
  return { action: "conflict" };
}

export function saveMergeConflicts(root, transaction) {
  if (!transaction.mergeConflicts?.length) return;
  const directory = `.ai-agent-kit/conflicts/${transaction.transactionId}`;
  const write = (rel, content) => {
    if (hasSymlinkComponent(root, rel)) throw new Error(`Unsafe conflict evidence path: ${rel}`);
    ensureParent(path.join(root, rel));
    fs.writeFileSync(path.join(root, rel), content, { mode: 0o600 });
  };
  const hash = text => text == null ? null : crypto.createHash("sha256").update(text).digest("hex");
  const resolutions = [];
  for (const item of transaction.mergeConflicts) {
    for (const key of ["base", "local", "incoming"]) write(`${directory}/${item.path}/${key}.txt`, item[key] ?? "UNAVAILABLE");
    resolutions.push({ path: item.path, baseSha256: hash(item.base), localSha256: hash(item.local), incomingSha256: hash(item.incoming), content: null });
  }
  transaction.resolutionFile = `${directory}/resolutions.json`;
  write(transaction.resolutionFile, JSON.stringify(resolutions, null, 2) + "\n");
}
