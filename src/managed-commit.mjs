import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { spawnCommandSync } from "./command.mjs";
import { loadVerificationPolicy, parseVerificationResult, verifyIsolatedPolicy } from "./verification.mjs";
import { deliveryDigest, deliveryCandidate, deliveryId, deliveryText, executableIdentity } from "./delivery-evidence.mjs";
import { controlMutation } from "./managed-control.mjs";

function git(root, args, extra = {}) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 30000, maxBuffer: 16 * 1024 * 1024, ...extra });
  if (result.status !== 0 || result.error) throw new Error(`Git operation failed: ${args[0]}`);
  return result.stdout.trim();
}
export function managedCommit(options) {
  const root = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const message = deliveryText(options.message ?? options.summary, "Commit message");
  const policy = loadVerificationPolicy(root);
  const head = git(root, ["rev-parse", "HEAD"]);
  const branch = git(root, ["symbolic-ref", "HEAD"]);
  const indexPath = path.resolve(root, git(root, ["rev-parse", "--git-path", "index"]));
  if (fs.lstatSync(indexPath).isSymbolicLink()) throw new Error("Index cannot be a symbolic link.");
  // Git writers respect index.lock. Never stash/reset or alter the user's index/worktree.
  const lockPath = `${indexPath}.lock`; const descriptor = fs.openSync(lockPath, "wx", 0o600);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "aak-staged-"));
  const isolated = path.join(temporary, "worktree"); fs.mkdirSync(isolated);
  const indexBytes = fs.readFileSync(indexPath);
  const copiedIndex = path.join(temporary, "index"); fs.writeFileSync(copiedIndex, indexBytes);
  const indexEnvironment = { ...process.env, GIT_INDEX_FILE: copiedIndex };
  try {
    const tree = git(root, ["write-tree"], { env: indexEnvironment });
    const modes = git(root, ["ls-files", "--stage"]);
    if (/^(120000|160000) /m.test(modes)) throw new Error("Staged symlinks/submodules need an explicit isolated runner; commit blocked.");
    const before = deliveryCandidate(root);
    git(root, ["checkout-index", "--all", `--prefix=${isolated}/`], { env: indexEnvironment });
    git(isolated, ["init", "--quiet"]);
    git(isolated, ["add", "--all"]);
    const isolatedTree = git(isolated, ["write-tree"]);
    if (isolatedTree !== tree) throw new Error("Isolated tree differs from staged content.");
    verifyIsolatedPolicy(root, isolated);
    const checks = policy.checks.filter((check) => check.commit).map((check) => {
      const relocate = (value) => path.isAbsolute(value) && value.startsWith(`${root}${path.sep}`) ? path.join(isolated, path.relative(root, value)) : value;
      const command = relocate(check.command);
      const tool = executableIdentity(command, isolated);
      const result = spawnCommandSync(command, check.args.map(relocate), { cwd: isolated, env: { ...process.env, AAK_CANDIDATE_HASH: tree }, encoding: "utf8", timeout: check.timeout_ms, maxBuffer: 4 * 1024 * 1024, shell: false });
      const parsed = parseVerificationResult(isolated, check, result, tree);
      if (parsed.status === "PASSED" && (!tool || deliveryDigest(tool) !== deliveryDigest(executableIdentity(command, isolated)))) {
        parsed.status = "TOOL_ERROR"; parsed.reason = "Executable identity changed during staged verification.";
      }
      return { id: check.id, required: check.required, command_hash: deliveryDigest({ command: check.command, args: check.args }), tool_version: check.tool_version, tool_identity: tool, timeout_ms: check.timeout_ms, ...parsed };
    });
    git(isolated, ["add", "--all"]);
    if (git(isolated, ["write-tree"]) !== tree || deliveryDigest(deliveryCandidate(root)) !== deliveryDigest(before) || deliveryDigest(loadVerificationPolicy(root)) !== deliveryDigest(policy) || !fs.readFileSync(indexPath).equals(indexBytes) || git(root, ["rev-parse", "HEAD"]) !== head) throw new Error("Candidate changed during staged verification.");
    if (checks.some((check) => check.required && check.status !== "PASSED")) throw new Error(`Commit checks blocked: ${checks.filter((c) => c.status !== "PASSED").map((c) => `${c.id}:${c.status}`).join(", ")}`);
    const evidence = { task_id: id, staged_tree: tree, parent: head, policy_hash: deliveryDigest(policy), checks };
    controlMutation(root, (_, append) => append("verification.precommit", evidence));
    // The checked tree is the commit payload; CAS prevents moving a changed branch.
    const commit = git(root, ["commit-tree", tree, "-p", head], { input: `${message}\n` });
    if (git(root, ["rev-parse", `${commit}^{tree}`]) !== tree) throw new Error("Commit tree mismatch.");
    git(root, ["update-ref", branch, commit, head]);
    controlMutation(root, (_, append) => append("verification.commit", { ...evidence, commit }));
    return { status: "COMMITTED", commit, staged_tree: tree, checks, handoff: "Run final verification for actual delivery scope; commit checks do not complete the task." };
  } finally { fs.closeSync(descriptor); fs.unlinkSync(lockPath); fs.rmSync(temporary, { recursive: true, force: true }); }
}
