import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { bootstrap } from "../src/bootstrap.mjs";
import { approvalGuard, patchApprovalGuard, commandGuard, readOnlyTool, taskCorrectionTool } from "../src/hook-guards.mjs";
import { inferTaskIntent, routeTask } from "../src/workflow-routing.mjs";
import { routeSkill } from "../src/skill-routing.mjs";
import { compileContext } from "../src/context-compiler.mjs";
import { createTask, authorizeAction } from "../src/governed-runtime.mjs";
import { inspectInstallation } from "../src/inspection.mjs";
import { inspectVerificationBoundary, installVerificationPolicy, loadVerificationPolicy } from "../src/verification.mjs";
import { loadInstallationFiles } from "../src/assets.mjs";
import { mergeHostToml } from "../src/config-merge.mjs";

const scaffold = path.resolve("assets/enterprise-ai-agent-os");
const config = JSON.parse(fs.readFileSync(path.join(scaffold, ".ai/config/skill-routing.json")));
const runner = { run(command, args, options) {
  if (command !== "git") return { code: 127, stdout: "", stderr: "optional index unavailable" };
  const result = spawnSync(command, args, { cwd: options.cwd, encoding: "utf8" });
  return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
} };
function repo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-hardening-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  return root;
}
const put = (root, file, content) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), content); };
const approval = gate => `Plan ID/version: reviewed-v1\nRepository intelligence gate status: ${gate}\nApproval status: APPROVED\nApprover: operator\nApproval timestamp or task reference: test\nApproved paths:\n- \`src/**\`\n`;
const install = (root, logs = []) => bootstrap({ target: root, agents: "codex,claude" }, { runner, io: { log: value => logs.push(value) } });

test("F01/F02/F07: guards preserve native permissions, reject escapes and accept scoped DEGRADED evidence", t => {
  const root = repo(t), outside = repo(t);
  put(root, ".ai/local/implementation-approval.md", approval("DEGRADED"));
  put(root, "src/inside.txt", "original");
  assert.deepEqual(approvalGuard(root, { file_path: "src/new.txt" }), {});
  assert.deepEqual(commandGuard("node --version"), {});
  assert.deepEqual(patchApprovalGuard(root, "*** Begin Patch\n*** Add File: src/new.txt\n+ok\n*** End Patch"), {});
  assert.equal(patchApprovalGuard(root, "*** Begin Patch\n*** Update File: src/inside.txt\n*** Move to: ../outside.txt\n*** End Patch").hookSpecificOutput.permissionDecision, "deny");
  assert.equal(commandGuard("git push origin main").hookSpecificOutput.permissionDecision, "ask");
  assert.equal(commandGuard("rm -rf .").hookSpecificOutput.permissionDecision, "deny");
  const denied = ["../src/outside.txt", "src/../../outside.txt", path.join(outside, "outside.txt"), "C:\\outside\\file.txt", "src\\..\\..\\file.txt", "other/file.txt"];
  if (process.platform !== "win32") {
    fs.symlinkSync(outside, path.join(root, "src/link"), "dir");
    denied.push("src/link/new.txt", "src/link/../escape.txt");
  }
  for (const value of denied) assert.equal(approvalGuard(root, { file_path: value }).hookSpecificOutput.permissionDecision, "deny", value);
  assert.equal(fs.readFileSync(path.join(root, "src/inside.txt"), "utf8"), "original");
  for (const name of ["validate_implementation_approval.py", "enforce_command_policy.py"]) {
    const result = spawnSync("python3", [path.join(scaffold, ".ai/scripts", name), "--hook"], { cwd: root, input: JSON.stringify({ tool_input: { file_path: "src/new.txt", command: "node --version" } }), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr); assert.deepEqual(JSON.parse(result.stdout), {});
  }
});

test("F03/F08: EN/VI read-only requests and corrections retain constraints across routing and action authorization", t => {
  const hints = ["Review this bug; do not fix or edit anything", "Review the fix, do not change code", "Chỉ review lỗi này, không sửa code", "Explain the bug before implementing it", "Review only: fix login bug"];
  for (const hint of hints) {
    assert.ok(["review", "investigate"].includes(inferTaskIntent(hint)), hint);
    assert.notEqual(routeSkill({ config, hint }).primary, "fix-bug", hint);
  }
  const root = repo(t);
  put(root, "app.js", "export const value = 1;");
  put(root, ".ai/config/skill-routing.json", JSON.stringify(config));
  // Task can be created before installing specialist files; correction routes
  // from the installed config and the compiler subsequently checks availability.
  createTask({ target: root, id: "CORRECT", goal: "Fix bug", orchestrate: false, routingConfig: null, skillsRoot: path.join(scaffold, ".ai/skills-src") });
  routeTask({ target: root, id: "CORRECT", correction: "Review this bug; do not edit anything" });
  const task = JSON.parse(fs.readFileSync(path.join(root, ".ai-agent-kit/runtime/tasks/CORRECT.json")));
  assert.equal(task.workflow_routing.constraints.read_only, true);
  assert.equal(task.skill_routing.route_id, "code-review");
  const result = authorizeAction({ target: root, id: "CORRECT", adapter: "codex", tool: "write", path: "app.js" });
  assert.equal(result.decision, "deny"); assert.equal(result.reason_code, "READ_ONLY_TASK");
  routeTask({ target: root, id: "CORRECT", correction: "Fix the login bug" });
  const next = JSON.parse(fs.readFileSync(path.join(root, ".ai-agent-kit/runtime/tasks/CORRECT.json")));
  assert.equal(next.workflow_routing.constraints.read_only, false);
  assert.equal(next.skill_routing.route_id, "fix-bug");
});

test("F04: any mandatory skill or task fact excluded by budget blocks the pack", t => {
  const root = repo(t);
  const core = ["instruction-precedence", "mission", "engineering-principles", "required-workflow", "product-delivery", "risk-model", "quality-gates", "output-contract", "memory-policy"];
  let tokens = 0;
  for (const name of core) { const content = fs.readFileSync(path.join(scaffold, `.ai/core/${name}.md`), "utf8"); put(root, `.ai/core/${name}.md`, content); tokens += Math.ceil(content.length / 4); }
  for (const file of ["SKILL.md", "references/agent-output-review.md"]) {
    const rel = `.ai/skills-src/humanize-writing/${file}`;
    put(root, rel, fs.readFileSync(path.join(scaffold, rel), "utf8"));
  }
  put(root, ".ai/skills-src/fix-bug/SKILL.md", fs.readFileSync(path.join(scaffold, ".ai/skills-src/fix-bug/SKILL.md"), "utf8"));
  createTask({ target: root, id: "BUDGET", goal: "Fix issue", orchestrate: false });
  const file = path.join(root, ".ai-agent-kit/runtime/tasks/BUDGET.json");
  const task = JSON.parse(fs.readFileSync(file));
  task.skill_routing = { status: "ROUTED", skill: "fix-bug/SKILL.md", config_hash: "fixture", route_id: "fix-bug" };
  task.context.facts = [{ statement: "x".repeat(2000), source: "fixture" }];
  fs.writeFileSync(file, JSON.stringify(task));
  const limited = compileContext({ target: root, id: "BUDGET", budget: tokens }).pack;
  assert.equal(limited.status, "BLOCKED");
  assert.ok(limited.exclusions.some(item => item.reason === "required context missing or over budget" && item.path.includes("SKILL.md")));
  assert.ok(limited.exclusions.some(item => item.reason === "required context missing or over budget" && item.path.startsWith("task://")));
  assert.notEqual(compileContext({ target: root, id: "BUDGET", budget: 12000 }).pack.status, "BLOCKED");
  assert.ok(tokens < 6000, `Core grew to ${tokens} estimated tokens`);
});

test("F06: read-only shell capability is a bounded command grammar, not arbitrary Bash", () => {
  const event = command => ({ tool_name: "Bash", tool_input: { command } });
  assert.match(readOnlyTool(event("git status --short")).updatedInput.command, /core.fsmonitor=false/);
  for (const command of ["git status; touch x", "git status && rm x", "git -c core.fsmonitor=evil status", "git status > file", "git status $(touch x)", "git status\nnode bad.js"]) assert.equal(readOnlyTool(event(command)).readOnly, false);
  assert.equal(taskCorrectionTool(event('node .ai/scripts/kit.mjs work --id TASK --correction "Fix the bug"'), "TASK"), true);
  for (const command of ['node .ai/scripts/kit.mjs work --id OTHER --correction "Fix bug"', 'node .ai/scripts/kit.mjs work --id TASK --correction "$(touch x)"', 'node .ai/scripts/kit.mjs work --id TASK --correction "Fix bug" --run']) assert.equal(taskCorrectionTool(event(command), "TASK"), false);
});

test("F09/F10/F11/F12: merged config, repeat installs, Python-free hooks, offline runtime and progress report", async t => {
  const root = repo(t), logs = [];
  const customHook = { matcher: "Read", hooks: [{ type: "command", command: "node team-hook.mjs" }] };
  put(root, ".claude/settings.json", JSON.stringify({ permissions: { allow: ["Read"], deny: ["Bash(git push*)"] }, hooks: { PreToolUse: [customHook] } }));
  put(root, ".codex/config.toml", 'model = "chosen-model"\napproval_policy = "never"\n[features]\ncustom = true\n');
  const initial = await install(root, logs);
  const skill = path.join(root, ".claude/skills/fix-bug/SKILL.md");
  fs.appendFileSync(skill, "\nLocal convention: preserve me.\n");
  await install(root); await install(root);
  assert.match(fs.readFileSync(skill, "utf8"), /preserve me/);
  const settings = JSON.parse(fs.readFileSync(path.join(root, ".claude/settings.json")));
  assert.ok(settings.permissions.allow.includes("Read"));
  assert.ok(settings.permissions.deny.includes("Bash(git push*)"));
  assert.equal(settings.hooks.PreToolUse.filter(entry => JSON.stringify(entry) === JSON.stringify(customHook)).length, 1);
  assert.equal(settings.hooks.PreToolUse.flatMap(entry => entry.hooks).filter(item => item.command.endsWith("claude gateway")).length, 1);
  assert.match(fs.readFileSync(path.join(root, ".codex/config.toml"), "utf8"), /chosen-model/);
  for (let step = 1; step <= 7; step++) assert.ok(logs.some(line => line.startsWith(`[${step}/7]`)));
  const report = JSON.parse(fs.readFileSync(path.join(initial.transaction.txRoot, "report.json")));
  assert.equal(report.setup.hooks.status, "LOCAL_PROBES_PASSED");
  assert.equal(report.setup.hooks.host_dispatch, "PENDING_HOST_SESSION");
  const result = spawnSync(process.execPath, [".ai/scripts/kit.mjs", "--version"], { cwd: root, env: { ...process.env, npm_config_offline: "true" }, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const blocked = spawnSync(process.execPath, [".ai/scripts/kit.mjs", "work", "--route-only", "--hint", "unknown"], { cwd: root, encoding: "utf8" });
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.equal(JSON.parse(blocked.stdout).status, "BLOCKED");
  const withoutPython = spawnSync(process.execPath, [".ai/scripts/host_hook.mjs", "claude", "command"], { cwd: root, env: { ...process.env, PATH: "" }, input: JSON.stringify({ tool_input: { command: "node --version" } }), encoding: "utf8" });
  assert.equal(withoutPython.status, 0, withoutPython.stderr); assert.deepEqual(JSON.parse(withoutPython.stdout), {});
  const hooks = Object.values(settings.hooks).flatMap(entries => entries.flatMap(entry => entry.hooks));
  assert.ok(hooks.filter(item => item.command.includes("host_hook")).every(item => !/python|powershell|uv run|AI_AGENT_KIT_ADAPTER=/.test(item.command)));
});

test("F07: missing optional indexes do not block an otherwise intact installation", async t => {
  const root = repo(t); await install(root);
  assert.equal(inspectInstallation({ target: root }, { runner }).governedImplementation, "DEGRADED");
});

test("D01: intake reports protected regression additions without bypassing migration", t => {
  const root = repo(t);
  const policy = { schema_version: 1, review_required: false, checks: [{ id: "test", kind: "test", required: true, commit: true, parser: "exit", command: process.execPath, args: ["--version"], timeout_ms: 1000, tool_version: process.version }] };
  put(root, ".ai/verification.json", JSON.stringify(policy));
  installVerificationPolicy({ target: root });
  assert.equal(inspectVerificationBoundary(root).status, "UNCHANGED");
  put(root, "tests/new-regression.mjs", "// fixture");
  const boundary = inspectVerificationBoundary(root);
  assert.equal(boundary.status, "MIGRATION_REQUIRED");
  assert.ok(boundary.changed_paths.includes("tests/new-regression.mjs"));
  assert.throws(() => loadVerificationPolicy(root), /independent operator approval/);
});

test("host TOML merge preserves existing permissions and is idempotent", () => {
  const original = 'approval_policy = "never"\n[features]\nhooks = false\n';
  const incoming = 'approval_policy = "on-request"\n[features]\nhooks = true\n[agents]\nmax_threads = 1\n';
  const merged = mergeHostToml(original, incoming);
  assert.match(merged, /hooks = false/); assert.match(merged, /approval_policy = "never"/);
  assert.equal(mergeHostToml(merged, incoming), merged);
  assert.ok(loadInstallationFiles().get(".ai/scripts/kit.mjs").includes("file:"));
});


test("W01: writing review reaches coding context once without replacing the task skill", async t => {
  const root = repo(t); await install(root);
  createTask({ target: root, id: "WRITING", goal: "Fix checkout bug", orchestrate: false });
  const taskFile = path.join(root, ".ai-agent-kit/runtime/tasks/WRITING.json");
  const task = JSON.parse(fs.readFileSync(taskFile));
  task.skill_routing = { status: "ROUTED", skill: "fix-bug/SKILL.md", config_hash: "fixture", route_id: "fix-bug" };
  fs.writeFileSync(taskFile, JSON.stringify(task));
  const options = { target: root, id: "WRITING", budget: 12000 };
  const pack = compileContext(options).pack;
  assert.notEqual(pack.status, "BLOCKED");
  assert.equal(pack.task.skillRouting.route_id, "fix-bug");
  const outputContract = pack.items.find(item => item.path === ".ai/core/output-contract.md");
  assert.equal(outputContract.selectionReason, "mandatory governed context");
  for (const profile of ["answer", "plan", "progress", "investigation", "review", "verification", "delivery", "blocked", "decision", "setup", "release"]) {
    assert.ok(outputContract.content.includes(`| ${profile} |`), profile);
  }
  for (const rel of [".ai/skills-src/fix-bug/SKILL.md", ".ai/skills-src/humanize-writing/SKILL.md", ".ai/skills-src/humanize-writing/references/agent-output-review.md"]) {
    const items = pack.items.filter(item => item.path === rel);
    assert.equal(items.length, 1, rel);
    assert.equal(items[0].selectionReason, "mandatory governed context");
  }
  // Short review mode stays cheap; social-editing resources are not mandatory.
  for (const name of ["voices.md", "ai-patterns-dictionary.md", "rewrite-prose.md"]) {
    assert.ok(!pack.items.some(item => item.path.endsWith(`/references/${name}`) && item.selectionReason === "mandatory governed context"));
  }
  for (const host of [".agents", ".claude"]) {
    const review = fs.readFileSync(path.join(root, host, "skills/humanize-writing/references/agent-output-review.md"), "utf8");
    assert.match(review, /Write in English unless the user explicitly requests another/);
    assert.match(review, /Automated checks can verify/);
    assert.ok(fs.existsSync(path.join(root, host, "skills/humanize-writing/references/report-formats.md")));
    assert.ok(fs.existsSync(path.join(root, ".ai/guides/report-evidence.md")));
  }
  const reviewRel = ".ai/skills-src/humanize-writing/references/agent-output-review.md";
  const reviewPath = path.join(root, reviewRel);
  const content = fs.readFileSync(reviewPath, "utf8");
  const assertBlocked = () => {
    const result = compileContext(options).pack;
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.exclusions.some(item => item.path === reviewRel && item.reason === "required context missing or over budget"));
  };
  fs.unlinkSync(reviewPath); assertBlocked();
  fs.mkdirSync(reviewPath); assertBlocked(); fs.rmdirSync(reviewPath);
  if (process.platform !== "win32") {
    put(root, "outside-review.md", content);
    fs.symlinkSync(path.join(root, "outside-review.md"), reviewPath);
    assertBlocked(); fs.unlinkSync(reviewPath);
  }
  fs.writeFileSync(reviewPath, content);
  const mandatory = pack.items.filter(item => item.selectionReason === "mandatory governed context");
  for (const rel of [reviewRel, ".ai/skills-src/humanize-writing/SKILL.md"]) {
    const index = mandatory.findIndex(item => item.path === rel);
    const budget = mandatory.slice(0, index + 1).reduce((sum, item) => sum + item.estimatedTokens, 0) - 1;
    const tight = compileContext({ ...options, budget }).pack;
    assert.equal(tight.status, "BLOCKED");
    assert.ok(tight.exclusions.some(item => item.path === rel && item.reason === "required context missing or over budget"));
  }
});


test("W03: output profile validation rejects missing forms, optional fields and evidence", t => {
  const root = repo(t);
  const core = ".ai/core/output-contract.md", formats = ".ai/skills-src/humanize-writing/references/report-formats.md", evidence = ".ai/guides/report-evidence.md";
  const contents = Object.fromEntries([core, formats, evidence].map(rel => [rel, fs.readFileSync(path.join(scaffold, rel), "utf8")]));
  const reset = () => { for (const [rel, content] of Object.entries(contents)) put(root, rel, content); };
  const validate = () => {
    const program = "import sys,json; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from validate_agent_config import validate_output_profiles; errors=[]; validate_output_profiles(Path(sys.argv[2]),errors); print(json.dumps(errors))";
    const result = spawnSync("python3", ["-B", "-c", program, path.join(scaffold, ".ai/scripts"), root], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  reset(); assert.deepEqual(validate(), []);
  put(root, core, contents[core] + "\n| architecture-review | Scope; findings; consequences |\n");
  put(root, formats, contents[formats] + "\n## architecture-review\n\n**Form:** Scope and findings.\n\n**Optional:** Alternatives.\n\n**Omit:** Repeated evidence.\n");
  assert.deepEqual(validate(), []);
  put(root, formats, contents[formats]);
  assert.ok(validate().includes("output profile architecture-review needs one detailed format"));
  reset();
  put(root, formats, contents[formats].replace("## plan\n", "## removed-plan\n"));
  assert.ok(validate().includes("output profile plan needs one detailed format"));
  reset(); put(root, formats, contents[formats].replace("**Optional:**", "**Unspecified:**"));
  assert.ok(validate().includes("output profile answer missing Optional content"));
  reset(); put(root, evidence, contents[evidence].replaceAll("Validation results", "Removed field"));
  assert.ok(validate().includes("report evidence missing section: Validation results"));
  reset(); put(root, core, contents[core].replace(/^\| plan \|.*\n/m, ""));
  assert.ok(validate().includes("output contract has missing or duplicate profile rows"));
});
