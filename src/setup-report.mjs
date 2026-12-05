import { probeSvn } from "./svn.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export function probeInstalledHooks(root, adapters, repository = { type: "git" }) {
  const checks = [];
  const run = (label, args, input, accept = result => result.status === 0) => {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", input, timeout: 15000, maxBuffer: 1024 * 1024 });
    const passed = !result.error && accept(result);
    checks.push({ label, status: passed ? "PASSED" : "FAILED", detail: passed ? null : (result.error?.message ?? result.stderr?.trim() ?? "Unexpected probe output") });
  };
  run("Installed runtime resolves offline", [".ai/scripts/kit.mjs", "--version"]);
  for (const file of ["host_hook", "policy_guard", "chat_session", "governed_action_gateway", "final_task_report"]) run(`${file} syntax`, ["--check", `.ai/scripts/${file}.mjs`]);
  for (const adapter of (repository.type === "git" ? adapters : []).filter(id => ["codex", "claude"].includes(id))) {
    const accepts = expected => result => {
      try { return result.status === 0 && JSON.stringify(JSON.parse(result.stdout)) === JSON.stringify(expected); } catch { return false; }
    };
    run(`${adapter}: benign command defers to host`, [".ai/scripts/host_hook.mjs", adapter, "command"], JSON.stringify({ tool_input: { command: "node --version" } }), accepts({}));
    run(`${adapter}: missing edit scope is rejected`, [".ai/scripts/host_hook.mjs", adapter, "approval"], "{}", result => {
      try { return result.status === 0 && JSON.parse(result.stdout).hookSpecificOutput?.permissionDecision === "deny"; } catch { return false; }
    });
  }
  return { status: checks.every(check => check.status === "PASSED") ? (repository.type === "git" ? "LOCAL_PROBES_PASSED" : "GUIDANCE_RUNTIME_RESOLVES") : "FAILED", host_dispatch: "PENDING_HOST_SESSION", tested_adapters: (repository.type === "git" ? adapters : []).filter(id => ["codex", "claude"].includes(id)), checks };
}

export function setupSummary({ root, transaction, selectedAdapters, packageVersion, toolStatus, readiness }) {
  const hostActions = [];
  const hosts = selectedAdapters.filter(id => ["codex", "claude"].includes(id)).map(id => {
    const suffixes = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
    const available = (process.env.PATH ?? "").split(path.delimiter).some(directory => suffixes.some(suffix => {
      try { const file = path.join(directory, id + suffix); fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; }
    }));
    if (!available) hostActions.push(`${id} CLI was not found on PATH. For CLI use, install the host from ${id === "codex" ? "https://developers.openai.com/codex/cli" : "https://code.claude.com/docs/en/setup"}, sign in, then reopen this project. If using a desktop host, open the project there and check its hook support.`);
    return { adapter: id, cli: available ? "FOUND" : "NOT_FOUND", login: "NOT_CHECKED" };
  });
  if (selectedAdapters.includes("claude")) {
    const settings = JSON.parse(fs.readFileSync(path.join(root, ".claude/settings.json"), "utf8"));
    if (settings.disableAllHooks) hostActions.push("Claude hooks are disabled in your existing settings. Enable them in the host if you want automatic verification; your setting was preserved.");
  }
  if (selectedAdapters.includes("codex")) {
    const settings = fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8");
    if (/hooks\s*=\s*false/.test(settings)) hostActions.push("Codex hooks are disabled in your existing settings. Enable them in the host if you want automatic verification; your setting was preserved.");
  }
  const nonGit = transaction.sourceControl?.type !== "git" && transaction.sourceControl != null;
  const svn = nonGit ? probeSvn({ target: root }) : null;
  const pending = [
    ...hostActions,
    ...(svn?.status === "UNAVAILABLE" ? [svn.next] : []),
    ...readiness.blockers.map(message => message.includes("configure-project-checks") ? "Ask your agent to identify the real test/build commands for this project and configure verification." : message),
    ...(nonGit ? ["Use your agent with the installed guidance and project checks. Git-backed task verification and automatic completion hooks are not active.", "Keep .ai-agent-kit/ local; use your source-control client to review generated guidance before submitting it."] : ["Ask your agent to review and pin the project checks and identify the required independent reviewer before the first verified handoff. Installation does not approve its own checks or review."]),
    `Open or reload ${selectedAdapters.join(" / ")} in this repository; accept project trust if prompted. Native hook dispatch is checked by the host session.`
  ];
  transaction.setup = {
    status: "DONE_WITH_NEXT_STEPS", packageVersion, adapters: selectedAdapters,
    created: transaction.filesCreated.length, updated: transaction.filesUpdated.length,
    preserved: transaction.filesPreserved.length,
    customizations_preserved: transaction.customizationsPreserved ?? [],
    hooks: transaction.hookPreflight, hosts, optional_tools: toolStatus, svn,
    verification: readiness.status, pipeline_detection: transaction.pipelineDetection ?? { status: "EXISTING_POLICY_PRESERVED" }, next_steps: pending
  };
  return `AI Agent Kit — DONE (installation complete)
Version: ${packageVersion}
Installed for: ${selectedAdapters.join(", ")}
Source control: ${transaction.sourceControl?.type ?? "git"}; runtime mode: ${nonGit ? "guidance" : "governed"}
${svn ? `SVN native operations: ${svn.status}${svn.version ? ` (${svn.version})` : ""}\n` : ""}Files: ${transaction.filesCreated.length} created, ${transaction.filesUpdated.length} updated, ${transaction.filesPreserved.length} preserved
Local hook probes: ${transaction.hookPreflight.status}; native host connection: pending
Python: not required by Codex/Claude default hooks
Optional indexes: CodeGraph ${toolStatus.codegraph}; CocoIndex ${toolStatus.cocoindex}
Missing optional indexes use native repository search; daily work can continue.
Verification: ${readiness.status}

Next steps:
${pending.map((item, index) => `${index + 1}. ${item}`).join("\n")}
Continue in your coding agent:
You do not need kit commands or task IDs.
Ask your agent: "Check setup, resolve the remaining steps you can, then help me with my task."

Report: ${path.join(transaction.txRoot, "report.json")}
Backups: ${transaction.backupRoot}
Application source and source-control history were preserved.`;
}
