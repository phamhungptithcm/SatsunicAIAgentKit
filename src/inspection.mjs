import { findNonGitWorkingCopy } from "./repository.mjs";
import fs from "node:fs";
import path from "node:path";
import { ADAPTERS, ADAPTER_IDS, adapterOwnsPath } from "./adapters.mjs";
import { verifyContract } from "./contract.mjs";
import { getManagedDiff, getStatus, requireRepositoryRoot } from "./repository.mjs";
import { hasSymlinkComponent, isApprovedConfigPath } from "./paths.mjs";
import { verifyOwnership } from "./ownership.mjs";
import { createRunner } from "./runner.mjs";
import { checkCodeGraph, checkCocoIndex } from "./tools.mjs";
import { getPackageVersion } from "./version.mjs";
import crypto from "node:crypto";
import { detectProjectContext } from "./detect.mjs";
import { MANAGED_BEGIN, MANAGED_END } from "./templates.mjs";
import { normalizeRelPath } from "./paths.mjs";
import { readDeliveryJson, executableIdentity } from "./delivery-evidence.mjs";
import { validateVerificationPolicy } from "./verification.mjs";

function exists(root, relPath) {
  return fs.existsSync(path.join(root, relPath));
}

export function inspectReadiness(root) {
  const context = detectProjectContext(root);
  let scripts = {}; let policy = null; const blockers = [];
  try { if (exists(root, "package.json")) scripts = readDeliveryJson(root, "package.json").scripts ?? {}; }
  catch (error) { blockers.push(`Manifest: ${error.message}`); }
  try { policy = validateVerificationPolicy(readDeliveryJson(root, ".ai/verification.json")); }
  catch (error) { blockers.push(`Configure executable verification: ${error.message}`); }
  const checks = (policy?.checks ?? []).map(check => ({ id: check.id, command: check.command, args: check.args, required: check.required, tool_available: Boolean(executableIdentity(check.command, root)), declared_version: check.tool_version }));
  for (const check of checks) if (check.required && !check.tool_available) blockers.push(`Required executable unavailable: ${check.command}`);
  if (context.project_state === "unknown") blockers.push("Target context is unknown; inspect evidence and resolve the actual target.");
  if (findNonGitWorkingCopy(root)) return { status: "GUIDANCE_READY", project_state: context.project_state, checks, blockers, next_action: "Use the installed skills and rules in the agent chat; run project checks with host tools. Git-backed task verification is unavailable.", read_only: true };
  return { status: blockers.length ? "CONFIGURATION_REQUIRED" : "CONFIGURED_NOT_VERIFIED", project_state: context.project_state, evidence: context.evidence, build_test_scripts: scripts, checks, blockers,
    host: process.env.CODEX_THREAD_ID ? "codex-active-host" : process.env.CLAUDE_CODE ? "claude-active-host" : "unknown",
    capabilities: { worker: policy?.runner ? { command: policy.runner.command, executable_available: Boolean(executableIdentity(policy.runner.command, root)), model_session: "NOT_TESTED" } : null, browser: { configured: (policy?.checks ?? []).some(check => /playwright|browser|visual/.test(check.id)), execution: "NOT_TESTED" }, independent_review: policy?.review_required ? "REQUIRED_VALIDATE_TRUST_AT_HANDOFF" : "PROJECT_POLICY" },
    next_action: blockers.length ? "Resolve listed configuration blockers; then work --id TASK --goal <request>." : "Pin or validate policy, then work --id TASK --goal <request>.", read_only: true };
}

function readInstallation(root) {
  const installationPath = path.join(root, ".ai-agent-kit", "installation.json");
  if (!fs.existsSync(installationPath)) return null;
  if (hasSymlinkComponent(root, ".ai-agent-kit/installation.json")) {
    throw new Error("Refusing to read AI Agent Kit installation metadata through a symbolic link");
  }
  try {
    return JSON.parse(fs.readFileSync(installationPath, "utf8"));
  } catch (error) {
    throw new Error(`Invalid AI Agent Kit installation metadata: ${error.message}`);
  }
}

function legacyAdapterStatus(root) {
  return {
    claude: exists(root, "CLAUDE.md") && exists(root, ".claude/settings.json") ? "READY" : "NOT_INSTALLED",
    codex: exists(root, "AGENTS.md") && exists(root, ".codex/config.toml") ? "READY" : "NOT_INSTALLED"
  };
}

function selectedAdapterStatus(ownership, enabled, predicate) {
  if (!enabled) return "NOT_INSTALLED";
  const entries = ownership.entries.filter((entry) => predicate(entry.path));
  if (
    entries.length === 0 ||
    entries.some((entry) =>
      ["MISSING", "INVALID_MANAGED_SECTION", "INVALID_PATH", "TOO_LARGE", "SYMLINK"].includes(entry.state)
    )
  ) {
    return "INCOMPLETE";
  }
  if (entries.some((entry) => entry.state === "MODIFIED")) return "DRIFTED";
  if (entries.some((entry) => entry.state === "UNVERIFIED")) return "UNVERIFIED";
  return "READY";
}

function adapterStatus(root, installation, ownership) {
  if (!installation?.adapters) return legacyAdapterStatus(root);
  return Object.fromEntries(ADAPTER_IDS.map((id) => [
    id,
    selectedAdapterStatus(
      ownership,
      Boolean(installation.adapters[id]),
      (relPath) => adapterOwnsPath(id, relPath)
    )
  ]));
}

function renderAdapterStatus(adapters) {
  return Object.entries(adapters)
    .map(([id, state]) => `${ADAPTERS[id]?.label ?? id} adapter: ${state}`)
    .join("\n");
}

function intelligenceStatus(codegraph, cocoindex) {
  if (codegraph.status === "READY" && cocoindex.status === "READY") return "READY";
  if (codegraph.status === "MISSING" || cocoindex.status === "MISSING") return "NOT_CONFIGURED";
  return "BLOCKED";
}

function ownershipStatus(ownership) {
  if (ownership.entries.length === 0) return "LEGACY_UNVERIFIED";
  if (
    ownership.entries.some((entry) =>
      ["MISSING", "INVALID_MANAGED_SECTION", "INVALID_PATH", "TOO_LARGE", "SYMLINK", "MODIFIED"].includes(entry.state)
    )
  ) {
    return "DRIFTED";
  }
  if (ownership.entries.some((entry) => entry.state === "UNVERIFIED")) return "UNVERIFIED";
  return "VERIFIED";
}

function ownershipSummary(ownership) {
  const order = [
    "UNCHANGED",
    "MODIFIED",
    "MISSING",
    "INVALID_MANAGED_SECTION",
    "INVALID_PATH",
    "TOO_LARGE",
    "SYMLINK",
    "UNVERIFIED"
  ];
  return order
    .filter((state) => ownership.counts[state])
    .map((state) => `${state}=${ownership.counts[state]}`)
    .join(", ") || "none";
}

function ownershipConflicts(ownership) {
  return ownership.entries.filter((entry) => entry.state !== "UNCHANGED");
}

export function inspectInstallation(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  const installation = readInstallation(root);
  const ownership = verifyOwnership(root, installation?.managedFiles ?? []);
  const contract = installation
    ? verifyContract(root, ownership)
    : { state: "INCOMPLETE", requiredPaths: [".ai/manifest.yaml"], missingPaths: [".ai/manifest.yaml"], driftedPaths: [] };
  const core = contract.state;
  const adapters = adapterStatus(root, installation, ownership);
  const codegraph = checkCodeGraph(runner, root);
  const cocoindex = checkCocoIndex(runner, root);
  const repositoryIntelligence = intelligenceStatus(codegraph, cocoindex);
  const installedAdapters = Object.values(adapters).filter((state) => state !== "NOT_INSTALLED");
  const adaptersReady = installedAdapters.length > 0 && installedAdapters.every((state) => state === "READY");
  const governedImplementation = findNonGitWorkingCopy(root) ? "UNAVAILABLE_SOURCE_CONTROL" : core === "CORE_READY" && adaptersReady
    ? (repositoryIntelligence === "READY" ? "READY" : "DEGRADED")
    : "BLOCKED";

  return {
    root,
    projectContext: detectProjectContext(root),
    readiness: inspectReadiness(root),
    installation,
    installedVersion: installation?.version ?? "not-installed",
    currentVersion: deps.packageVersion ?? getPackageVersion(),
    preset: installation?.preset ?? (installation ? "governed-v0.1" : "not-installed"),
    core,
    contract,
    ownership,
    ownershipStatus: ownershipStatus(ownership),
    adapters,
    codegraph,
    cocoindex,
    repositoryIntelligence,
    governedImplementation,
    missingCoreFiles: contract.missingPaths,
    driftedCoreFiles: contract.driftedPaths
  };
}

// Ownership, rather than filename conventions, determines what uninstall may remove.
// Runtime history, policy, approvals, baselines and backups remain available for recovery.
export function uninstallInstallation(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  if (hasSymlinkComponent(root, ".ai-agent-kit/transactions")) throw new Error("Unsafe lifecycle directory");
  const installation = readInstallation(root);
  if (!installation?.managedFiles?.length) throw new Error("Uninstall requires an ownership manifest; inspect/update legacy installation first.");
  const ownership = verifyOwnership(root, installation.managedFiles);
  const decisions = ownership.entries.map(entry => {
    if (!isApprovedConfigPath(entry.path) || entry.path.startsWith(".ai-agent-kit/runtime/") || entry.path === ".ai/verification.json") return { ...entry, action: "PRESERVE" };
    if (entry.state === "UNCHANGED") {
      const stat = fs.lstatSync(path.join(root, entry.path));
      if (!stat.isFile() || stat.nlink !== 1) return { ...entry, action: "PRESERVE", reason: "Linked or nonregular user file" };
    }
    return { ...entry, action: entry.state === "UNCHANGED" ? "REMOVE" : "PRESERVE" };
  });
  if (!options.apply) return { status: "PREVIEW", decisions };
  const id = `uninstall-${crypto.randomUUID()}`;
  const directory = path.join(root, ".ai-agent-kit/transactions", id);
  fs.mkdirSync(directory, { recursive: true });
  const report = { schema_version: 1, operation: "uninstall", id, status: "ACTIVE", files: [], preserved: decisions.filter(d => d.action === "PRESERVE").map(d => d.path) };
  const reportFile = path.join(directory, "report.json");
  const save = () => fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  const digest = bytes => bytes === null ? null : crypto.createHash("sha256").update(bytes).digest("hex");
  const apply = (relative, next) => {
    const rel = normalizeRelPath(relative);
    if (hasSymlinkComponent(root, rel)) throw new Error(`Unsafe lifecycle path: ${rel}`);
    const file = path.join(root, rel); const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16000000) throw new Error(`Unsafe lifecycle file: ${rel}`);
    const previous = fs.readFileSync(file);
    const backup = path.join(directory, `backup-${report.files.length}`);
    fs.writeFileSync(backup, previous);
    report.files.push({ path: rel, backup: path.basename(backup), before: digest(previous), after: digest(next) });
    save(); // Write-ahead: recovery accepts either pre-write or post-write content.
    if (next === null) fs.unlinkSync(file); else fs.writeFileSync(file, next);
    if (deps.failAfterWrites === report.files.length) throw new Error("Injected uninstall interruption");
  };
  try {
    for (const entry of decisions.filter(d => d.action === "REMOVE")) {
      if (verifyOwnership(root, [entry]).entries[0].state !== "UNCHANGED") throw new Error(`Ownership changed: ${entry.path}`);
      let next = null;
      if (entry.mode === "managed-section") {
        const text = fs.readFileSync(path.join(root, entry.path), "utf8");
        const start = text.indexOf(MANAGED_BEGIN); const end = text.indexOf(MANAGED_END) + MANAGED_END.length;
        next = Buffer.from(text.slice(0, start) + text.slice(end));
      }
      apply(entry.path, next);
    }
    apply(".ai-agent-kit/installation.json", null);
    report.status = "UNINSTALLED"; save();
    return report;
  } catch (error) {
    report.status = "INTERRUPTED"; report.error = error.message; save();
    recoverInstallation({ target: root, transaction: id }, deps);
    throw error;
  }
}

export function recoverInstallation(options, deps = {}) {
  const root = requireRepositoryRoot(deps.runner ?? createRunner(), path.resolve(options.target));
  if (!/^uninstall-[a-f0-9-]+$/.test(options.transaction ?? "")) throw new Error("Invalid uninstall transaction");
  const relative = `.ai-agent-kit/transactions/${options.transaction}`;
  if (hasSymlinkComponent(root, relative)) throw new Error("Unsafe transaction directory");
  const directory = path.join(root, relative); const file = path.join(directory, "report.json");
  if (hasSymlinkComponent(root, `${relative}/report.json`)) throw new Error("Unsafe recovery report");
  const reportStat = fs.lstatSync(file);
  if (!reportStat.isFile() || reportStat.nlink !== 1 || reportStat.size > 16000000) throw new Error("Unsafe recovery report");
  const report = JSON.parse(fs.readFileSync(file, "utf8"));
  if (report.status === "RECOVERED") return report;
  if (report.operation !== "uninstall" || !Array.isArray(report.files) || report.files.length > 10000) throw new Error("Invalid recovery report");
  const digest = bytes => bytes === null ? null : crypto.createHash("sha256").update(bytes).digest("hex");
  const restore = report.files.map(entry => {
    const rel = normalizeRelPath(entry.path);
    if (!isApprovedConfigPath(rel) || hasSymlinkComponent(root, rel) || !/^backup-\d+$/.test(entry.backup) || hasSymlinkComponent(root, `${relative}/${entry.backup}`)) throw new Error("Unsafe recovery path");
    if (rel.startsWith(".ai-agent-kit/runtime/") || rel === ".ai/verification.json") throw new Error("Recovery cannot replace runtime authority or operator policy");
    const backupStat = fs.lstatSync(path.join(directory, entry.backup));
    if (!backupStat.isFile() || backupStat.nlink !== 1 || backupStat.size > 16000000) throw new Error("Unsafe recovery backup");
    const bytes = fs.readFileSync(path.join(directory, entry.backup));
    if (digest(bytes) !== entry.before) throw new Error("Recovery backup changed");
    const destination = path.join(root, rel);
    if (fs.existsSync(destination)) { const stat = fs.lstatSync(destination); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16000000) throw new Error(`Unsafe recovery destination: ${rel}`); }
    const current = fs.existsSync(destination) ? digest(fs.readFileSync(destination)) : null;
    if (current !== entry.after && current !== entry.before) throw new Error(`Recovery preserves intervening edits: ${rel}`);
    return { destination, bytes };
  });
  for (const item of restore.reverse()) { fs.mkdirSync(path.dirname(item.destination), { recursive: true }); fs.writeFileSync(item.destination, item.bytes); }
  report.status = "RECOVERED"; fs.writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  return report;
}

export function renderStatus(status) {
  return `AI Agent Kit Status

Repository: ${status.root}
Installed version: ${status.installedVersion}
Current CLI version: ${status.currentVersion}
Preset: ${status.preset}

Core policy: ${status.core}
Ownership: ${status.ownershipStatus} (${ownershipSummary(status.ownership)})
${renderAdapterStatus(status.adapters)}
CodeGraph: ${status.codegraph.status}
CocoIndex: ${status.cocoindex.status}
Repository Intelligence: ${status.repositoryIntelligence}
Governed implementation: ${status.governedImplementation}
Task verification readiness: ${status.readiness?.status ?? "UNKNOWN"}`;
}

export function renderDoctor(status) {
  const actions = [];
  actions.push(...(status.readiness?.blockers ?? []));
  if (!status.installation) {
    actions.push("Run: npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --preset governed --dry-run");
  } else if (status.missingCoreFiles.length > 0 || status.driftedCoreFiles.length > 0) {
    actions.push("Preview repair: npx --yes @hunpeolabs/ai-agent-kit@latest update --dry-run");
  }
  if (status.repositoryIntelligence === "NOT_CONFIGURED") {
    actions.push("Review tool changes: npx --yes @hunpeolabs/ai-agent-kit@latest tools plan");
    actions.push("After review: npx --yes @hunpeolabs/ai-agent-kit@latest tools install --apply");
  } else if (status.repositoryIntelligence !== "READY") {
    actions.push("Refresh ready indexes: npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --refresh-indexes");
  }
  if (actions.length === 0) actions.push("No blocking issue found.");

  const missing = status.missingCoreFiles.length > 0
    ? `\n\nMissing core files:\n${status.missingCoreFiles.map((file) => `- ${file}`).join("\n")}`
    : "";
  const drifted = status.driftedCoreFiles.length > 0
    ? `\n\nDrifted core files:\n${status.driftedCoreFiles.map((file) => `- ${file}`).join("\n")}`
    : "";

  return `${renderStatus(status)}

Diagnosis:
- Installation and operational readiness are reported separately.
- Optional indexes may be DEGRADED; use native source evidence. Task authorization and required verification remain separate gates.
- Doctor is read-only and did not modify repository files.

Next actions:
${actions.map((action) => `- ${action}`).join("\n")}${missing}${drifted}`;
}

export function renderManagedDiff(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  if (findNonGitWorkingCopy(root)) {
    const installation = readInstallation(root);
    const ownership = verifyOwnership(root, installation?.managedFiles ?? []);
    return `AI Agent Kit Managed Files

Repository: ${root}
Comparison: installed kit file baselines. Native SVN changes are available through scm inspect.
${ownership.entries.filter(entry => entry.state !== "UNCHANGED").map(entry => `- ${entry.state}: ${entry.path}`).join("\n") || "No managed file changes detected."}

No files were modified.`;
  }
  const managedStatus = [...getStatus(runner, root)]
    .filter(([relPath]) => isApprovedConfigPath(relPath))
    .map(([relPath, state]) => `${state} ${relPath}`);
  const diff = getManagedDiff(runner, root);
  const diffText = diff.stdout.trim() || "No tracked managed diff.";

  return `AI Agent Kit Managed Diff

Repository: ${root}

Managed Git status:
${managedStatus.map((line) => `- ${line}`).join("\n") || "- Clean"}

Tracked managed diff:
${diffText}

No files were modified.`;
}

export function renderUpdatePreview(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  const installation = readInstallation(root);
  if (!installation) {
    throw new Error("AI Agent Kit is not installed in this repository. Run bootstrap --dry-run first.");
  }
  const currentVersion = deps.packageVersion ?? getPackageVersion();
  const managedCount = Array.isArray(installation.managedFiles) ? installation.managedFiles.length : 0;
  const ownership = verifyOwnership(root, installation.managedFiles ?? []);
  const conflicts = ownershipConflicts(ownership);

  return `AI Agent Kit Update: DRY RUN

Repository: ${root}
Installed version: ${installation.version ?? "unknown"}
Current CLI version: ${currentVersion}
Preset: ${installation.preset ?? "governed-v0.1"}
Managed entries recorded: ${managedCount || "legacy installation - ownership manifest unavailable"}
Ownership verification: ${ownershipStatus(ownership)} (${ownershipSummary(ownership)})
Entries requiring review:
${conflicts.map((entry) => `- ${entry.state}: ${entry.mode}: ${entry.path}`).join("\n") || "- None"}

An applied update would use the same transactional merge, backup, protected-path validation, and rollback controls as bootstrap.
No files were modified.
No tools were installed.
No indexes were refreshed.
No Git operations were performed.`;
}

export function renderUninstallPreview(options, deps = {}) {
  const runner = deps.runner ?? createRunner();
  const root = requireRepositoryRoot(runner, path.resolve(options.target));
  const installation = readInstallation(root);
  if (!installation) {
    throw new Error("AI Agent Kit is not installed in this repository.");
  }
  const managedFiles = Array.isArray(installation.managedFiles) ? installation.managedFiles : [];
  if (managedFiles.length === 0) {
    return `AI Agent Kit Uninstall: DRY RUN

Repository: ${root}
Installed version: ${installation.version ?? "unknown"}

This legacy installation has no ownership manifest. Refusing to infer removable files.
No files were modified.
Run update --dry-run with the current CLI before planning a future transactional uninstall.`;
  }
  const ownership = verifyOwnership(root, managedFiles);

  return `AI Agent Kit Uninstall: DRY RUN

Repository: ${root}
Installed version: ${installation.version ?? "unknown"}
Preset: ${installation.preset ?? "governed"}
Ownership verification: ${ownershipStatus(ownership)} (${ownershipSummary(ownership)})

Managed entries that would require transactional review:
${ownership.entries.map((entry) => `- ${entry.state}: ${entry.mode}: ${entry.path}`).join("\n")}

Managed sections would be removed without deleting surrounding human content.
Only UNCHANGED generated files could be considered safe for a future removal.
MODIFIED, MISSING, INVALID_MANAGED_SECTION, INVALID_PATH, TOO_LARGE, SYMLINK, and UNVERIFIED entries require human review and would be preserved.
No files were modified.
No Git operations were performed.`;
}
