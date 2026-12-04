import fs from "node:fs";
import path from "node:path";
import * as git from "./git.mjs";

// Only Git and SVN are supported. Other markers are rejection guards so a
// nested unsupported checkout cannot accidentally resolve to its parent Git repo.
const UNSUPPORTED_MARKERS = [".hg", ".p4config", ".p4root", "$tf", ".fslckout", "_FOSSIL_", "_darcs", ".bzr", ".jj"];
export function findNonGitWorkingCopy(target) {
  const requested = fs.realpathSync(target);
  if (!fs.statSync(requested).isDirectory()) throw new Error("Select an existing project directory.");
  let directory = requested;
  for (;;) {
    if (UNSUPPORTED_MARKERS.some(name => fs.existsSync(path.join(directory, name)))) throw new Error("Unsupported source control. AI Agent Kit supports Git and SVN working copies only; no files were changed.");
    const svn = path.join(directory, ".svn");
    if (fs.existsSync(svn)) {
      if (fs.lstatSync(svn).isSymbolicLink()) throw new Error("Unsafe source-control metadata symlink; select the actual working copy.");
      if (!fs.statSync(svn).isDirectory()) throw new Error("Invalid SVN metadata; select an SVN working copy.");
      if (fs.existsSync(path.join(directory, ".git"))) throw new Error("Ambiguous source-control metadata; select a single working copy.");
      return { type: "svn", root: directory, revision: null, revisionSource: "unavailable" };
    }
    if (fs.existsSync(path.join(directory, ".git"))) return null;
    if (["HEAD", "objects", "config"].every(name => fs.existsSync(path.join(directory, name)))) throw new Error("A bare Git repository has no working tree; select a checkout.");
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error("No Git or SVN working copy found. Run setup inside an existing Git or SVN project, or select it with --target. No files were changed.");
    directory = parent;
  }
}

export function resolveRepository(runner, target) {
  const svn = findNonGitWorkingCopy(target);
  if (svn) return { ...svn, capabilities: { installation: true, update: true, nativeHistory: false, governedRuntime: false } };
  return { type: "git", root: fs.realpathSync(git.requireGitRoot(runner, target)), capabilities: { installation: true, update: true, nativeHistory: true, governedRuntime: true } };
}
export function requireRepositoryRoot(runner, target) { return resolveRepository(runner, target).root; }
export function getBranch(runner, root) { return findNonGitWorkingCopy(root) ? null : git.getBranch(runner, root); }
export function getCommit(runner, root) { return findNonGitWorkingCopy(root) ? null : git.getCommit(runner, root); }
export { statusToObject } from "./git.mjs";
const SKIP = new Set([".git", ".svn", ".hg", "$tf", "_darcs", ".bzr", ".jj", ".ai-agent-kit", "node_modules", ".codegraph", ".cocoindex_code"]);
export function getStatus(runner, root) {
  if (!findNonGitWorkingCopy(root)) return git.getStatus(runner, root);
  const result = new Map(); let count = 0;
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      if (++count > 100000) throw new Error("Working-copy inventory exceeds 100,000 entries; select a smaller project folder.");
      const file = path.join(directory, entry.name), rel = path.relative(root, file).split(path.sep).join("/");
      const stat = fs.lstatSync(file, { bigint: true });
      if (entry.isDirectory()) visit(file);
      else result.set(rel, `${stat.mode}:${stat.size}:${stat.mtimeNs}:${entry.isSymbolicLink() ? fs.readlinkSync(file) : ""}`);
    }
  }
  visit(root); return result;
}
export function getManagedDiff(runner, root) {
  if (!findNonGitWorkingCopy(root)) return git.getManagedDiff(runner, root);
  return { code: 0, stdout: "", stderr: "Native VCS diff is not implemented for this provider; inspect the installation report and saved file backups." };
}

const NON_GIT_ENTRY = `# Repository engineering workflow\n\nThis working copy uses guidance mode. Use the host's native permissions and tools.\nRead relevant skills in .ai/skills-src/ and rules in .ai/rules/, inspect the code,\nmake focused changes, run the project's test/build commands, and review the diff\nwith the existing source-control tools. Preserve local changes and history.\nDo not initialize Git or migrate source control to use the kit.\n\nGit-backed task sessions, protected verification receipts, automated Stop gates,\nand managed commits are unavailable here. Do not call the governed task runtime\nor claim its verified handoff. Report actual check results and limitations in chat.\nKeep task scope, decisions and remaining work in the conversation.\nFor SVN changes, follow .ai/guides/svn-workflow.md. Use the installed scm runtime\nto inspect native changes, checkpoint task files, resolve reviewed text conflicts,\nand preview/recover restores without overwriting concurrent work.\nBefore user-facing output, follow .ai/core/output-contract.md and apply\n.ai/skills-src/humanize-writing/SKILL.md in agent-output mode.\nInstallation/update/inspection remain available through the installed kit runtime.\nKeep .ai-agent-kit/ machine-local and out of source-control submissions.\n`;
export function adaptFilesToRepository(files, repository) {
  if (repository.type === "git") return files;
  files.delete(".gitignore");
  for (const name of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md", ".ai/core/agent-entry.md", ".github/copilot-instructions.md", ".cursor/rules/ai-agent-kit.mdc", ".windsurf/rules/ai-agent-kit.md", ".continue/rules/ai-agent-kit.md", ".amazonq/rules/ai-agent-kit.md", ".clinerules/ai-agent-kit.md", ".junie/AGENTS.md", "AI_AGENT_TEAM_GUIDE.md"])
    if (files.has(name)) {
      const text = files.get(name), begin = "<!-- BEGIN @hunpeolabs/ai-agent-kit managed -->", end = "<!-- END @hunpeolabs/ai-agent-kit managed -->";
      files.set(name, text.includes(begin) ? `${begin}\n${NON_GIT_ENTRY}\n${end}\n` : `${text.startsWith("---\n") ? (text.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? "") : ""}${NON_GIT_ENTRY}`);
    }
  for (const name of [".claude/settings.json", ".codex/hooks.json", ".github/hooks/ai-agent-kit.json"]) if (files.has(name)) {
    const settings = JSON.parse(files.get(name));
    settings.hooks = {};
    if (name.startsWith(".claude/")) settings.includeGitInstructions = false;
    files.set(name, JSON.stringify(settings, null, 2) + "\n");
  }
  return files;
}
