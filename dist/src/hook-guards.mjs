import fs from "node:fs";
import path from "node:path";

export function hookDecision(decision, reason) {
  // Passing a kit guard never approves the host's permission prompt.
  if (decision === "ask" && process.env.AI_AGENT_KIT_ADAPTER === "codex") return { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: `Scoped authorization required: ${reason}. Native host permissions remain in force.` } };
  return decision === "allow" ? {} : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason } };
}

export function commandGuard(command) {
  if (typeof command !== "string" || !command.trim()) return hookDecision("deny", "Empty shell command");
  const deny = [
    /\bgit\s+(reset\s+--hard|clean\s+-|checkout\s+--|restore\s+\.)/i,
    /\b(terraform\s+(apply|destroy)|kubectl\s+(delete|apply|create))\b/i,
    /\b(rm\s+-[a-z]*r[a-z]*|Remove-Item\b.*-Recurse|del\s+\/s)\b/i,
    /\b(curl|wget|iwr|Invoke-WebRequest)\b.*\|\s*(sh|bash|zsh|pwsh|powershell)\b/i,
    /\b(psql|mysql|sqlcmd|mongo|redis-cli)\b.*\b(drop|truncate|delete|flushall)\b/i
  ];
  const ask = [
    /\bgit\s+(add|commit|push|tag|merge|rebase|switch|checkout)\b/i,
    /\b(npm|pnpm|yarn|pip|pip3|uv)\b.*\b(install|add|update|upgrade|tool)\b/i,
    /\b(terraform|kubectl|aws|az|gcloud|psql|mysql|sqlcmd|mongo|redis-cli)\b/i,
    /^\s*(env|printenv|set)\s*$/i,
    /\b(curl|wget|iwr|Invoke-WebRequest)\b/i
  ];
  if (deny.some(rule => rule.test(command))) return hookDecision("deny", "Protected destructive command");
  if (ask.some(rule => rule.test(command))) return hookDecision("ask", "Confirm protected command under existing task authority");
  return {};
}

function canonicalTarget(root, value) {
  if (typeof value !== "string" || !value || value.includes("\0")) throw new Error("Protected edit target is missing");
  if (process.platform !== "win32" && (value.includes("\\") || /^[a-z]:/i.test(value))) throw new Error("Foreign platform path is outside approved scope");
  if (value.replaceAll("\\", "/").split("/").includes("..")) throw new Error("Traversal is outside approved scope; use a canonical path");
  const base = fs.realpathSync(root);
  const absolute = path.resolve(base, value);
  let parent = absolute;
  const suffix = [];
  while (!fs.existsSync(parent)) {
    // existsSync is false for dangling symlinks: reject rather than resolve past one.
    try { if (fs.lstatSync(parent).isSymbolicLink()) throw new Error("Dangling symlink target"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    const next = path.dirname(parent);
    if (parent === next) throw new Error("Cannot resolve target");
    suffix.unshift(path.basename(parent)); parent = next;
  }
  const resolved = path.resolve(fs.realpathSync(parent), ...suffix);
  const relative = path.relative(base, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Path outside approved scope");
  return relative.replaceAll("\\", "/");
}

function matchesPattern(target, pattern) {
  if (!pattern || pattern.startsWith("/") || pattern.includes("\\") || pattern.split("/").includes("..")) return false;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replaceAll("?", ".");
  return new RegExp(`^${escaped}$`).test(target) || (pattern.endsWith("/**") && target === pattern.slice(0, -3));
}

export function approvalGuard(root, input, record = process.env.AI_AGENT_APPROVAL_RECORD ?? ".ai/local/implementation-approval.md") {
  try {
    const text = fs.readFileSync(path.resolve(root, record), "utf8");
    const fields = new Map(); const patterns = []; let inPaths = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line === "Approved paths:") { inPaths = true; continue; }
      if (inPaths && /^- `.*`$/.test(line)) { patterns.push(line.slice(3, -1)); continue; }
      if (line && !line.startsWith("-")) inPaths = false;
      const colon = line.indexOf(":");
      if (colon >= 0 && !line.startsWith("-")) fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
    for (const key of ["Plan ID/version", "Repository intelligence gate status", "Approval status", "Approver", "Approval timestamp or task reference"]) {
      if (!fields.get(key) || fields.get(key).includes("TODO")) throw new Error(`Approval field missing or unresolved: ${key}`);
    }
    if (fields.get("Approval status").toUpperCase() !== "APPROVED") throw new Error("Approval status must be APPROVED");
    if (!["READY", "DEGRADED"].includes(fields.get("Repository intelligence gate status").split("—")[0].trim().toUpperCase())) throw new Error("Repository evidence is unavailable");
    const target = canonicalTarget(root, input?.file_path ?? input?.path ?? input?.notebook_path);
    if (!patterns.some(pattern => matchesPattern(target, pattern))) throw new Error(`Path outside approved scope: ${target}`);
    return {};
  } catch (error) { return hookDecision("deny", `Implementation guard: ${error.message}`); }
}

// A tiny command grammar, not a general shell safety classifier. Replace the
// exact status request with a command that disables locks and fsmonitor hooks.
// No pipes, substitutions, redirects, -C, config overrides or arbitrary options.
export function readOnlyTool(event, adapter = "claude") {
  const mendixRead = /^mcp__ai[-_]agent[-_]kit[-_]mendix(?:__|\.)mendix_(?:status|list|describe|impact|search|validate)$/.test(event.tool_name ?? "");
  if (mendixRead && event.cwd) {
    try {
      const root = fs.realpathSync(event.cwd);
      const metadata = JSON.parse(fs.readFileSync(path.join(root, ".ai-agent-kit/mendix/installation.json"), "utf8"));
      const rel = ".ai-agent-kit/mendix/runtime/bridge.mjs";
      if (metadata.schema === 1 && metadata.readReady && metadata.baselines?.[rel] === fs.readFileSync(path.join(root, rel), "utf8")) return { readOnly: true };
    } catch { /* A custom or unavailable server retains normal tool gates. */ }
  }
  if (["Read", "Glob", "Grep", "WebSearch", "WebFetch", "update_plan"].includes(event.tool_name)) return { readOnly: true };
  const safePrefix = "git --no-pager --no-optional-locks -c core.fsmonitor=false -c status.submoduleSummary=false status --ignore-submodules=all";
  if (event.tool_name === "Bash" && ["", " --short", " --porcelain", " --porcelain=v1"].some(suffix => event.tool_input?.command === safePrefix + suffix)) return { readOnly: true };
  if (event.tool_name === "Bash" && ["git status", "git status --short", "git status --porcelain", "git status --porcelain=v1"].includes(event.tool_input?.command)) {
    const command = event.tool_input.command.replace("git status", safePrefix);
    // Codex requires `allow` to rewrite input; returning it would change native
    // permissions. Ask the agent to resubmit the safe command instead.
    if (adapter === "codex") return { readOnly: false, retryCommand: command };
    return { readOnly: true, updatedInput: { ...event.tool_input, command } };
  }
  return { readOnly: false };
}

export function patchApprovalGuard(root, patch) {
  if (typeof patch !== "string" || !patch.trim().startsWith("*** Begin Patch\n") || !patch.trim().endsWith("*** End Patch")) return hookDecision("deny", "Implementation guard: unsupported or missing patch input");
  const targets = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(match => match[1]);
  if (!targets.length) return hookDecision("deny", "Implementation guard: patch has no scoped targets");
  for (const file_path of targets) {
    const result = approvalGuard(root, { file_path });
    if (result.hookSpecificOutput?.permissionDecision === "deny") return result;
  }
  return {};
}

export function taskCorrectionTool(event, id) {
  // Allow the existing task to receive an explicit scope correction without
  // opening arbitrary shell execution or launching a writable worker. Reject
  // expansion syntax across Bash, PowerShell and cmd; keep host permissions.
  if (event.tool_name !== "Bash" || typeof event.tool_input?.command !== "string") return false;
  const match = event.tool_input.command.match(/^node \.ai\/scripts\/kit\.mjs work --id ([A-Za-z0-9][A-Za-z0-9._-]{0,127}) --correction "([^"$`\\\r\n%!^]{1,4096})"(?: --format json)?$/);
  return Boolean(match && match[1] === id);
}
