import { resolveRepository, adaptFilesToRepository } from "./repository.mjs";
import { recoverLegacyBaselines } from "./baselines.mjs";
import crypto from "node:crypto";
import { filterOptionalIntegrations } from "./optional-integrations.mjs";
import { checkCodeGraph, checkCocoIndex } from "./tools.mjs";
import { mergeThreeWay } from "./content-merge.mjs";
import { mergeHostJson, mergeHostToml } from "./config-merge.mjs";
export { mergeThreeWay } from "./content-merge.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  ADAPTER_IDS,
  ALL_SKILL_ROOTS,
  selectedSkillRoots,
  shouldIncludeScaffoldPath
} from "./adapters.mjs";
import { loadInstallationFiles } from "./assets.mjs";
import { requireRepositoryRoot, getBranch, getCommit } from "./repository.mjs";
import { createRunner } from "./runner.mjs";
import { createOwnershipPlan, finalizeOwnership, ownedContent } from "./ownership.mjs";
import { hasSymlinkComponent, normalizeRelPath, isApprovedConfigPath } from "./paths.mjs";
import { gitignoreSection, managedSection } from "./templates.mjs";
import { getPackageVersion } from "./version.mjs";

function sha256(value) {
  return crypto.createHash("sha256").update(value ?? "", "utf8").digest("hex");
}

function transactionId(now = new Date()) {
  return `${now.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "Z")}-${crypto.randomBytes(3).toString("hex")}`;
}

function readJson(filePath) {
  return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : null;
}

function readInstallation(root) {
  return readJson(path.join(root, ".ai-agent-kit", "installation.json"));
}

function installedAdapterIds(installation) {
  const selected = ADAPTER_IDS.filter((id) => installation.adapters?.[id] === true);
  if (selected.length) return selected;
  return ["claude", "codex"].filter((id) => installation.adapters?.[id] !== false);
}

function incomingFiles({ selectedAdapters }, sourceFiles) {
  const files = new Map(sourceFiles ?? loadInstallationFiles());
  const activeSkillRoots = selectedSkillRoots(selectedAdapters);
  for (const rel of [...files.keys()]) {
    const skillRoot = ALL_SKILL_ROOTS.find((root) => rel.startsWith(`${root}/`));
    if (skillRoot) {
      if (!activeSkillRoots.includes(skillRoot)) files.delete(rel);
      continue;
    }
    if (!shouldIncludeScaffoldPath(rel, selectedAdapters)) files.delete(rel);
  }
  for (const rel of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md"]) {
    if (files.has(rel)) files.set(rel, managedSection(files.get(rel)));
  }
  files.set(".gitignore", gitignoreSection());
  return files;
}

function snapshotContent(root, entry) {
  if (!entry?.baseSnapshot) return null;
  let rel;
  try {
    rel = normalizeRelPath(entry.baseSnapshot);
  } catch {
    return null;
  }
  if (!rel.startsWith(".ai-agent-kit/baselines/") || hasSymlinkComponent(root, rel)) return null;
  const filePath = path.join(root, rel);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile() || fs.statSync(filePath).size > 10_000_000) return null;
  const text = fs.readFileSync(filePath, "utf8");
  return entry.baseSha256 && sha256(text) !== entry.baseSha256 ? null : text;
}


function baseForEntry(root, installedEntry, local, recovered) {
  if (recovered != null) return { content: recovered, source: "recovered-upstream-transaction" };
  const snapshot = snapshotContent(root, installedEntry);
  if (snapshot != null) return { content: snapshot, source: installedEntry.baseKind === "upstream" ? installedEntry.baseSnapshot : "legacy-snapshot-unverified" };
  if (installedEntry?.installedSha256 && local != null && sha256(local) === installedEntry.installedSha256) {
    return { content: local, source: "legacy-installed-hash" };
  }
  return { content: null, source: installedEntry ? "legacy-base-unavailable" : "new-entry" };
}

function decisionFor({ root, entry, installedEntry, incoming, recovered }) {
  // ownedContent excludes whitespace outside the managed section. Compare the
  // same boundary, otherwise every repeated update rewrites unchanged sections.
  if (entry.mode === "managed-section") incoming = incoming.trimEnd();
  if (!isApprovedConfigPath(entry.path) || hasSymlinkComponent(root, entry.path)) throw new Error(`Unsafe managed update path: ${entry.path}`);
  const local = ownedContent(root, entry);
  const base = baseForEntry(root, installedEntry, local, recovered);
  const evidence = {
    baseSha256: base.content == null ? installedEntry?.installedSha256 ?? null : sha256(base.content),
    localSha256: local == null ? null : sha256(local),
    incomingSha256: sha256(incoming),
    baseSource: base.source
  };
  const structuredHost = [".claude/settings.json", ".codex/hooks.json", ".mcp.json", ".codex/config.toml"].includes(entry.path);
  if (!installedEntry && local === incoming) return { path: entry.path, mode: entry.mode, action: "UNCHANGED", incoming, local, base: incoming, evidence };
  if (!installedEntry && !(structuredHost && local != null)) {
    return local == null
      ? { path: entry.path, mode: entry.mode, action: "CREATE", incoming, local, base: null, evidence }
      : { path: entry.path, mode: entry.mode, action: "NEEDS_REVIEW", reason: "unowned local path exists", incoming, local, base: null, evidence };
  }
  if (local == null) {
    return { path: entry.path, mode: entry.mode, action: "CREATE", reason: "restore missing kit-owned file", incoming, local, base: base.content, evidence };
  }
  if (structuredHost) {
    try {
      const next = entry.path.endsWith(".toml") ? mergeHostToml(local, incoming, base.content) : mergeHostJson(local, incoming, base.content);
      return { path: entry.path, mode: entry.mode, action: next === local ? "PRESERVE_LOCAL" : "MERGE", next, incoming, local, base: base.content, evidence };
    } catch (error) {
      return { path: entry.path, mode: entry.mode, action: "NEEDS_REVIEW", reason: error.message, incoming, local, base: base.content, evidence };
    }
  }
  if (local === incoming) return { path: entry.path, mode: entry.mode, action: "UNCHANGED", incoming, local, base: base.content, evidence };
  if (base.source === "legacy-snapshot-unverified") return { path: entry.path, mode: entry.mode, action: "NEEDS_REVIEW", reason: "historical baseline may contain local edits; agent must recover upstream or review the saved inputs", incoming, local, base: base.content, evidence };
  if (base.content == null) {
    return { path: entry.path, mode: entry.mode, action: "NEEDS_REVIEW", reason: "legacy base snapshot unavailable for modified content", incoming, local, base: null, evidence };
  }
  if (local === incoming) return { path: entry.path, mode: entry.mode, action: "UNCHANGED", incoming, local, base: base.content, evidence };
  if (local === base.content) return { path: entry.path, mode: entry.mode, action: "UPDATE", incoming, local, base: base.content, evidence };
  if (incoming === base.content) return { path: entry.path, mode: entry.mode, action: "PRESERVE_LOCAL", incoming, local, base: base.content, evidence };
  const merged = mergeThreeWay(base.content, local, incoming);
  if (merged.conflict) {
    return {
      path: entry.path, mode: entry.mode, action: "NEEDS_REVIEW",
      reason: `overlapping edits at line(s) ${merged.lines.join(", ")}`,
      incoming, local, base: base.content, evidence
    };
  }
  return { path: entry.path, mode: entry.mode, action: "MERGE", next: merged.content, incoming, local, base: base.content, evidence };
}

export function planUpdate(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  for (const rel of [".ai-agent-kit/installation.json", ".ai-agent-kit/transactions", ".ai-agent-kit/backups", ".ai-agent-kit/conflicts", ".ai-agent-kit/baselines"]) if (hasSymlinkComponent(root, rel)) throw new Error(`Unsafe update metadata path: ${rel}`);
  const installation = readInstallation(root);
  if (!installation) throw new Error("AI Agent Kit is not installed in this repository.");
  if (!Array.isArray(installation.managedFiles)) throw new Error("Invalid installation ownership metadata");
  for (const entry of installation.managedFiles) if (!isApprovedConfigPath(normalizeRelPath(entry.path))) throw new Error("Invalid installation ownership path");
  const legacyBaselines = recoverLegacyBaselines(root, installation.managedFiles);
  const selectedAdapters = installedAdapterIds(installation);
  const files = adaptFilesToRepository(incomingFiles({ selectedAdapters }, deps.scaffoldFiles), resolveRepository(runner, root));
  const optionalRunner = { run: (command, args, runOptions) => runner.run(command, args, { ...runOptions, timeout: 5000 }) };
  filterOptionalIntegrations(files, { codegraph: checkCodeGraph(optionalRunner, root), cocoindex: checkCocoIndex(optionalRunner, root) });
  const plan = createOwnershipPlan(files, { selectedAdapters })
    .filter((entry) => files.has(entry.path))
    .map((entry) => decisionFor({
      root,
      entry,
      installedEntry: (installation.managedFiles ?? []).find((candidate) => candidate.path === entry.path),
      incoming: files.get(entry.path),
      recovered: legacyBaselines.get(entry.path)
    }));
  const retired = (installation.managedFiles ?? [])
    .filter((entry) => !files.has(entry.path))
    .map((entry) => ({ path: entry.path, mode: entry.mode, action: "PRESERVE_RETIRED", reason: "no longer managed by incoming version" }));
  if (options.resolutions) {
    const rel = normalizeRelPath(options.resolutions);
    if (hasSymlinkComponent(root, rel)) throw new Error("Unsafe update resolution path");
    const file = path.join(root, rel);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 10 * 1024 * 1024) throw new Error("Update resolutions must be a bounded JSON file");
    const resolutions = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(resolutions)) throw new Error("Update resolutions must be an array");
    const seen = new Set();
    for (const resolution of resolutions) {
      const decision = plan.find(item => item.path === resolution.path);
      if (!decision || decision.action !== "NEEDS_REVIEW" || seen.has(resolution.path)) throw new Error("Unknown, duplicate, or unnecessary update resolution. Use the exact package version that created the conflict evidence; npm may have restored the old dependency after activation failed.");
      seen.add(resolution.path);
      for (const field of ["baseSha256", "localSha256", "incomingSha256"]) if (resolution[field] !== decision.evidence[field]) throw new Error(`Stale update resolution: ${resolution.path}`);
      if (typeof resolution.content !== "string" || resolution.content.includes("<<<<<<<") || resolution.content.includes(">>>>>>>")) throw new Error("Resolution must contain reviewed content without conflict markers");
      if (decision.mode === "managed-section" && (!resolution.content.startsWith("<!-- BEGIN @hunpeolabs/ai-agent-kit managed -->") || !resolution.content.trimEnd().endsWith("<!-- END @hunpeolabs/ai-agent-kit managed -->"))) throw new Error("Resolution must preserve managed section boundaries");
      Object.assign(decision, { action: "MERGE", next: resolution.content, reason: "reviewed resolution matches all three inputs" });
    }
  }
  const decisions = [...plan, ...retired].sort((left, right) => left.path.localeCompare(right.path));
  return {
    schemaVersion: 1,
    operation: "update",
    repositoryRoot: root,
    sourceControl: resolveRepository(runner, root),
    installedVersion: installation.version ?? "legacy",
    incomingVersion: deps.packageVersion ?? getPackageVersion(),
    repositoryCommit: getCommit(runner, root),
    repositoryBranch: getBranch(runner, root),
    decisions,
    summary: decisions.reduce((counts, item) => {
      counts[item.action] = (counts[item.action] ?? 0) + 1;
      return counts;
    }, {})
  };
}

function replaceOwnedSection(fullText, ownedText) {
  const begin = fullText.indexOf("<!-- BEGIN @hunpeolabs/ai-agent-kit managed -->");
  const endMarker = "<!-- END @hunpeolabs/ai-agent-kit managed -->";
  const end = fullText.indexOf(endMarker);
  if (begin < 0 && end < 0) return `${fullText}${fullText.endsWith("\n") ? "\n" : "\n\n"}${ownedText}`;
  if (begin < 0 || end < begin) throw new Error("Incomplete managed section; preserve the file and review its boundaries");
  return `${fullText.slice(0, begin)}${ownedText.trimEnd()}${fullText.slice(end + endMarker.length)}`;
}

export function applyUpdate(options, deps = {}) {
  const plan = planUpdate(options, deps);
  const root = plan.repositoryRoot;
  const txId = deps.transactionId ?? transactionId(deps.now);
  const txRoot = path.join(root, ".ai-agent-kit", "transactions", txId);
  const backupRoot = path.join(root, ".ai-agent-kit", "backups", txId);
  const conflictRoot = path.join(root, ".ai-agent-kit", "conflicts", txId);
  const written = [];
  let writeCount = 0;
  const write = (relPath, content) => {
    const rel = normalizeRelPath(relPath);
    if (hasSymlinkComponent(root, rel)) throw new Error(`Update refuses to write through a symbolic link: ${rel}`);
    const target = path.join(root, rel);
    const existed = fs.existsSync(target);
    const previous = existed ? fs.readFileSync(target) : null;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    written.push({ rel, existed, previous });
    writeCount += 1;
    if (deps.failAfterWrites === writeCount) throw new Error(`Injected update failure after write ${writeCount}`);
  };
  const rollback = () => {
    for (const item of [...written].reverse()) {
      const target = path.join(root, item.rel);
      if (item.existed) fs.writeFileSync(target, item.previous);
      else if (fs.existsSync(target)) fs.rmSync(target, { force: true });
    }
  };
  fs.mkdirSync(txRoot, { recursive: true });
  fs.mkdirSync(backupRoot, { recursive: true });
  try {
    write(path.relative(root, path.join(txRoot, "journal.json")), `${JSON.stringify({ ...plan, status: "PLANNED" }, null, 2)}\n`);
    if (plan.summary.NEEDS_REVIEW) {
      const conflicts = plan.decisions.filter(item => item.action === "NEEDS_REVIEW");
      for (const decision of conflicts) {
        const directory = path.join(conflictRoot, decision.path);
        for (const [name, content] of Object.entries({ "base.txt": decision.base ?? "BASE UNAVAILABLE", "local.txt": decision.local ?? "MISSING", "incoming.txt": decision.incoming, "metadata.json": JSON.stringify({ reason: decision.reason, evidence: decision.evidence }, null, 2) })) write(path.relative(root, path.join(directory, name)), content);
      }
      const resolutionFile = path.relative(root, path.join(conflictRoot, "resolutions.json"));
      write(resolutionFile, JSON.stringify(conflicts.map(item => ({ path: item.path, ...item.evidence, content: null })), null, 2) + "\n");
      const report = { ...plan, transactionId: txId, status: "NEEDS_REVIEW", resolutionFile, nextAction: "Ask your agent to review the saved base/local/incoming files, fill the resolution file, then retry this update with --resolutions. Keep the existing installation; do not delete it." };
      write(path.relative(root, path.join(txRoot, "report.json")), JSON.stringify(report, null, 2) + "\n");
      return report;
    }
    for (const decision of plan.decisions) {
      if (!["CREATE", "UPDATE", "MERGE"].includes(decision.action)) continue;
      const rel = normalizeRelPath(decision.path);
      const target = path.join(root, rel);
      if (fs.existsSync(target)) {
        const backupRel = path.relative(root, path.join(backupRoot, rel));
        write(backupRel, fs.readFileSync(target));
      }
      let next = decision.action === "MERGE" ? decision.next : decision.incoming;
      if (decision.mode === "managed-section" && fs.existsSync(target)) {
        next = replaceOwnedSection(fs.readFileSync(target, "utf8"), next);
      }
      write(rel, next);
    }
    const selectedAdapters = installedAdapterIds(readInstallation(root));
    const updateFiles = new Map(plan.decisions.filter(item => item.incoming != null).map(item => [item.path, item.incoming]));
    const activeEntries = createOwnershipPlan(updateFiles, { selectedAdapters })
      .filter((entry) => (plan.sourceControl.type === "git" || entry.path !== ".gitignore") && fs.existsSync(path.join(root, entry.path)));
    const previousInstallation = readInstallation(root);
    const finalizedEntries = finalizeOwnership(root, activeEntries, plan.incomingVersion);
    const managedFiles = finalizedEntries.map((entry) => {
      const decision = plan.decisions.find((candidate) => candidate.path === entry.path);
      if (!decision || decision.incoming == null || decision.action === "NEEDS_REVIEW") {
        const previous = previousInstallation.managedFiles?.find((candidate) => candidate.path === entry.path);
        return previous ?? entry;
      }
      const content = decision.incoming;
      const baseSnapshot = `.ai-agent-kit/baselines/${plan.incomingVersion}/${entry.path}`;
      write(baseSnapshot, content);
      return { ...entry, baseKind: "upstream", installedSha256: sha256(content), baseSnapshot, baseSha256: sha256(content) };
    });
    const activePaths = new Set(managedFiles.map((entry) => entry.path));
    for (const retired of previousInstallation.managedFiles ?? []) {
      if (!activePaths.has(retired.path)) managedFiles.push({ ...retired, retired: true });
    }
    managedFiles.sort((left, right) => left.path.localeCompare(right.path));
    const nextInstallation = {
      ...previousInstallation,
      version: plan.incomingVersion,
      contractVersion: 3,
      repositoryCommit: plan.repositoryCommit,
      sourceControl: plan.sourceControl,
      runtimeMode: plan.sourceControl.type === "git" ? "governed" : "guidance",
      managedFiles
    };
    write(".ai-agent-kit/installation.json", `${JSON.stringify(nextInstallation, null, 2)}\n`);
    const report = { ...plan, transactionId: txId, status: plan.summary.NEEDS_REVIEW ? "NEEDS_REVIEW" : "APPLIED" };
    write(path.relative(root, path.join(txRoot, "report.json")), `${JSON.stringify(report, null, 2)}\n`);
    return report;
  } catch (error) {
    rollback();
    fs.mkdirSync(txRoot, { recursive: true });
    fs.writeFileSync(
      path.join(txRoot, "journal.json"),
      `${JSON.stringify({
        ...plan,
        transactionId: txId,
        status: "ROLLED_BACK",
        error: error instanceof Error ? error.message : String(error)
      }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 }
    );
    throw error;
  }
}

export function renderUpdatePlan(plan, mode = "DRY RUN") {
  return `AI Agent Kit Update: ${mode}

Repository: ${plan.repositoryRoot}
Installed version: ${plan.installedVersion}
Incoming version: ${plan.incomingVersion}
Decision summary: ${Object.entries(plan.summary).map(([key, value]) => `${key}=${value}`).join(", ") || "none"}

Decisions:
${plan.decisions.map((item) => `- ${item.action}: ${item.mode ?? "retired"}: ${item.path}${item.reason ? ` — ${item.reason}` : ""}`).join("\n") || "- None"}

${mode === "DRY RUN" ? "No files were modified." : "Transaction evidence was written under .ai-agent-kit/."}
${plan.nextAction ?? "Keep working in your agent. Reload the host if it has cached the previous hooks."}
No Git operations were performed.`;
}
