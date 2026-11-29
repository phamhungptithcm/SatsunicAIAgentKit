import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { detectProjectContext } from "../src/detect.mjs";
import { routeTask } from "../src/workflow-routing.mjs";
import { createTask } from "../src/governed-runtime.mjs";

function fixture(t, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-route-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  return root;
}
function write(root, file, text) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
function snapshot(root) {
  const files = {};
  function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, e.name); if (e.isDirectory()) walk(file); else if (e.isFile()) files[path.relative(root, file)] = fs.readFileSync(file).toString("base64"); } }
  walk(root); return files;
}

test("existing Spring and React scoped tasks ask zero repository questions and preserve every file", t => {
  for (const files of [
    { "pom.xml": "<project>spring-boot</project>", "src/main/java/Orders.java": "class Orders { int total() { return 12; } }" },
    { "package.json": '{"dependencies":{"react":"18"}}', "src/Orders.tsx": "export function Orders() { return <h1>Orders</h1>; }" }
  ]) {
    const target = fixture(t, files), before = snapshot(target);
    const result = routeTask({ target, hint: "Fix duplicate orders in this repository" });
    assert.equal(result.project_state, "existing_implementation"); assert.equal(result.task_intent, "fix");
    assert.equal(result.workflow, "existing_project_developer"); assert.equal(result.confirmation.question, null);
    assert.deepEqual(snapshot(target), before);
  }
});

test("new module in monorepo preserves surrounding architecture and package boundaries", t => {
  const target = fixture(t, { "package.json": '{"workspaces":["packages/*"]}', "packages/api/package.json": '{"name":"api"}', "packages/api/index.js": "export const api = 1;", "contracts/order.ts": "export type Order = { id: string };" });
  const before = snapshot(target);
  const result = routeTask({ target, subsystem: "packages/reporting", scope: "new_module", hint: "Implement a new reporting module using the order contracts" });
  assert.equal(result.workflow, "new_module"); assert.equal(result.target, path.join(target, "packages/reporting"));
  assert.equal(result.preservation.surrounding_contracts, true); assert.deepEqual(snapshot(target), before);
});

test("documentation and infrastructure repositories count meaningful content as existing implementation", t => {
  for (const files of [{ "docs/runbook.md": "# Operations\nRestart worker after draining requests." }, { "infra/main.tf": 'resource "aws_s3_bucket" "logs" {}' }]) {
    const target = fixture(t, files);
    assert.equal(routeTask({ target, hint: "Review this repository for consistency" }).workflow, "existing_project_developer");
  }
});

test("kit-only targets are empty and dependencies or manifests never prove implementation", t => {
  const target = fixture(t, { ".ai/scripts/kit.mjs": "throw new Error('not application');", "AGENTS.md": "Kit instructions", "node_modules/a/index.js": "export default 1;", "dist/main.js": "export default 1;", ".codex/config.toml": "model='x'" });
  assert.equal(detectProjectContext(target).project_state, "empty_target");
  assert.equal(routeTask({ target, hint: "Build a todo web app with local persistence" }).workflow, "greenfield_implementation");
  write(target, "package.json", '{"dependencies":{"react":"18"}}');
  assert.equal(detectProjectContext(target).project_state, "unknown");
});

test("starter scaffold continues without product discovery", t => {
  const target = fixture(t, { "package.json": '{"dependencies":{"react":"18"}}', "src/App.tsx": 'export default function App() { return <h1>Vite + React</h1>; }' });
  const result = routeTask({ target, hint: "Build a searchable customer directory" });
  assert.equal(result.project_state, "starter_scaffold"); assert.equal(result.workflow, "starter_continuation");
});

test("empty cwd resolves an explicitly named different repository and URL only against matching checkout", t => {
  const cwd = fixture(t), target = fixture(t, { "src/main.js": "export const handler = () => 1;" });
  assert.equal(routeTask({ cwd, hint: `Fix handler in ${target}` }).target, target);
  assert.equal(spawnSync("git", ["init", "--quiet"], { cwd: target }).status, 0);
  assert.equal(spawnSync("git", ["remote", "add", "origin", "https://github.com/example/service.git"], { cwd: target }).status, 0);
  const result = routeTask({ cwd, workspace: [cwd, target], repositoryUrl: "https://github.com/example/service", hint: "Fix handler output" });
  assert.equal(result.target, target); assert.equal(result.workflow, "existing_project_developer");
  assert.equal(routeTask({ cwd, repositoryUrl: "https://github.com/example/missing", hint: "Fix handler output" }).project_state, "unknown");
});

test("partial unreadable and unresolved targets remain unknown with actionable noninteractive blocker", t => {
  const target = fixture(t, { "pom.xml": "<project/>" });
  for (const destination of [target, path.join(target, "missing")]) {
    const result = routeTask({ target: destination, hint: "Fix the authentication bug", noninteractive: true, projectState: "existing_implementation" });
    assert.equal(result.project_state, "unknown"); assert.equal(result.status, "BLOCKED"); assert.match(result.blocker, /--target/);
  }
  write(target, "src/main.java", "class Main {}" );
  const file = path.join(target, "src/main.java");
  // chmod cannot remove read access on Windows. Exercise the actual read-error
  // path there; POSIX also covers permission bits even when run as root.
  if (process.platform === "win32") {
    const read = fs.readFileSync;
    try {
      fs.readFileSync = (name, ...args) => { if (name === file) throw Object.assign(new Error("Access denied"), { code: "EACCES" }); return read(name, ...args); };
      assert.equal(detectProjectContext(target).project_state, "unknown");
    } finally { fs.readFileSync = read; }
  } else {
    fs.chmodSync(file, 0);
    try { assert.equal(detectProjectContext(target).project_state, "unknown"); }
    finally { fs.chmodSync(file, 0o600); }
  }
});

test("one clarification persists on the existing task across resume and failed check metadata", t => {
  const stateTarget = fixture(t), target = fixture(t, { "src/main.js": "export const value = 1;" });
  createTask({ target: stateTarget, id: "ROUTE-1", goal: "Fix the issue", orchestrate: false });
  const first = routeTask({ target: stateTarget, stateTarget, id: "ROUTE-1", hint: "Fix the issue" });
  assert.equal(first.confirmation.status, "REQUIRED");
  const selected = routeTask({ stateTarget, id: "ROUTE-1", answer: { target, scope: "existing" } });
  assert.equal(selected.confirmation.status, "CONFIRMED"); assert.equal(selected.workflow, "existing_project_developer");
  const file = path.join(stateTarget, ".ai-agent-kit/runtime/tasks/ROUTE-1.json"), saved = JSON.parse(fs.readFileSync(file));
  saved.last_check = "FAILED"; fs.writeFileSync(file, JSON.stringify(saved));
  const resumed = routeTask({ stateTarget, id: "ROUTE-1", hint: "resume" });
  assert.equal(resumed.reused, true); assert.equal(resumed.target, target); assert.equal(resumed.confirmation.question, null);
  assert.equal(resumed.verification_required, true);
});

test("explicit new project scope inside nonempty workspace preserves existing files", t => {
  const target = fixture(t, { "src/legacy.js": "export const old = 1;" }), before = snapshot(target);
  const result = routeTask({ target, scope: "new_project", hint: "Build a new project for inventory tracking" });
  assert.equal(result.workflow, "greenfield_implementation"); assert.deepEqual(snapshot(target), before);
  assert.equal(result.permissions_unchanged, true);
});

test("user corrections and explicit discovery override inference but not unknown targets or checks", t => {
  const target = fixture(t, { "src/main.js": "export const value = 1;" });
  createTask({ target, id: "ROUTE-2", goal: "Fix main output", orchestrate: false });
  routeTask({ target, id: "ROUTE-2" });
  const discovery = routeTask({ target, id: "ROUTE-2", correction: "Please start explicit product discovery" });
  assert.equal(discovery.workflow, "product_discovery"); assert.equal(discovery.confirmation.status, "CONFIRMED");
  const corrected = routeTask({ target, id: "ROUTE-2", correction: "Actually refactor main without changing behavior" });
  assert.equal(corrected.workflow, "existing_project_developer"); assert.equal(corrected.task_intent, "refactor");
  assert.equal(corrected.verification_required, true); assert.equal(corrected.permissions_unchanged, true);
});

test("routing rejects symlinked task/config parents without altering external files", t => {
  const target = fixture(t), external = fixture(t, { "tasks/ESCAPE.json": '{"id":"ESCAPE","goal":"Fix output"}' });
  fs.symlinkSync(external, path.join(target, ".ai-agent-kit"), "dir");
  // task path is .ai-agent-kit/runtime/tasks, so put an external record there too.
  write(external, "runtime/tasks/ESCAPE.json", '{"id":"ESCAPE","goal":"Fix output"}');
  const before = snapshot(external);
  assert.throws(() => routeTask({ target, id: "ESCAPE", correction: "Fix output" }), /symbolic links/);
  assert.deepEqual(snapshot(external), before);
});

test("negative discovery instruction does not override a clear fix and unresolved status stays blocked", t => {
  const target = fixture(t, { "src/main.js": "export const value = 1;" });
  const result = routeTask({ target, hint: "Do not do product discovery, fix the output bug" });
  assert.equal(result.task_intent, "fix"); assert.equal(result.workflow, "existing_project_developer");
  assert.equal(routeTask({ target: path.join(target, "missing"), hint: "status" }).status, "BLOCKED");
});

test("public work entry is read-only in route-only mode and persists a single clarification through resume", async t => {
  const { main } = await import("../src/cli.mjs");
  const target = fixture(t, { "src/main.js": "export const value = 1;" }), stateTarget = fixture(t);
  const before = snapshot(target), output = [];
  const io = { log: value => output.push(JSON.parse(value)) };
  assert.equal(await main(["work", "--route-only", "--target", target, "--goal", "Sửa lỗi tính tổng đơn hàng", "--format", "json"], io), 0);
  assert.equal(output.at(-1).workflow, "existing_project_developer");
  assert.equal(output.at(-1).confirmation.question, null); assert.deepEqual(snapshot(target), before);
  assert.equal(await main(["work", "--id", "PUBLIC-1", "--target", stateTarget, "--goal", "Fix the issue", "--format", "json"], io), 1);
  assert.equal(output.at(-1).routing.confirmation.status, "REQUIRED");
  assert.equal(await main(["work", "--id", "PUBLIC-1", "--state-target", stateTarget, "--answer", JSON.stringify({ target, scope: "existing" }), "--format", "json"], io), 0);
  assert.equal(output.at(-1).routing.confirmation.status, "CONFIRMED");
  assert.equal(await main(["work", "--id", "PUBLIC-1", "--state-target", stateTarget, "--hint", "tiếp tục", "--format", "json"], io), 0);
  assert.equal(output.at(-1).routing.reused, true); assert.equal(output.at(-1).routing.target, target);
  assert.deepEqual(snapshot(target), before);
});

test("six public capabilities compose existing skills and specialist natural requests use actual routes", async () => {
  const { loadSkillRoutingConfig, routeSkill } = await import("../src/skill-routing.mjs");
  const base = path.resolve(import.meta.dirname, "../assets/enterprise-ai-agent-os/.ai");
  const catalog = JSON.parse(fs.readFileSync(path.join(base, "config/core-capabilities.json")));
  assert.deepEqual(catalog.capabilities.map(c => c.id), ["work", "investigate", "design", "refactor", "review", "deliver"]);
  for (const capability of catalog.capabilities) {
    for (const key of ["inputs", "outputs", "bounded_workflow", "required_tool_capabilities", "regression_examples"]) assert.ok(capability[key].length);
    for (const skill of capability.skills) assert.ok(fs.existsSync(path.join(base, "skills-src", skill)), skill);
    assert.match(capability.verification_handoff, /required checks/);
  }
  const config = loadSkillRoutingConfig(path.join(base, "config/skill-routing.json"));
  for (const [hint, expected] of [["Design a dashboard using current components", "design-taste-website"], ["Implement reduced motion for interaction animation", "animation-design-engineering"], ["Review the database migration recovery plan", "database-change"]]) assert.equal(routeSkill({ config, hint }).primary, expected);
  assert.notEqual(routeSkill({ config, hint: "I want to build an app" }).primary, "run-product-genesis");
});

test("generated content cannot establish an implementation and multiple workspace targets need one decision", t => {
  const target = fixture(t, { "generated/client.ts": "export const client = 1;", "src/api.generated.ts": "export const api = 1;", "src/types.ts": "// @generated\nexport type Value = string;" });
  assert.equal(detectProjectContext(target).project_state, "empty_target");
  const first = fixture(t, { "src/main.js": "export const first = 1;" }), second = fixture(t, { "src/main.js": "export const second = 1;" });
  const result = routeTask({ cwd: target, workspace: [first, second], hint: "Fix the API result" });
  assert.equal(result.status, "BLOCKED"); assert.equal(result.reason, "WORKSPACE_TARGET_AMBIGUOUS");
  assert.deepEqual(result.confirmation.choices, [first, second]);
  assert.equal(routeTask({ cwd: target, workspace: first, hint: "Fix the API result" }).target, first);
});

test("material new evidence can resolve a prior unknown without erasing a scoped user decision", t => {
  const target = fixture(t, { "package.json": '{"name":"partial"}' });
  createTask({ target, id: "MATERIAL", goal: "Fix response output", orchestrate: false });
  assert.equal(routeTask({ target, id: "MATERIAL" }).status, "BLOCKED");
  write(target, "src/main.js", "export function respond() { return 1; }");
  const result = routeTask({ target, id: "MATERIAL", hint: "resume" });
  assert.equal(result.reused, false); assert.equal(result.workflow, "existing_project_developer");
});

test("public resume from task workspace preserves the selected module and status performs no routing restart", async t => {
  const { main } = await import("../src/cli.mjs");
  const target = fixture(t, { "package.json": '{"workspaces":["packages/*"]}', "packages/api/index.js": "export const api = 1;" });
  const output = [], io = { log: value => output.push(JSON.parse(value)) };
  assert.equal(await main(["work", "--id", "MODULE", "--target", target, "--subsystem", "packages/api", "--scope", "existing", "--goal", "Fix API output", "--format", "json"], io), 0);
  assert.equal(await main(["work", "--id", "MODULE", "--target", target, "--hint", "resume", "--format", "json"], io), 0);
  assert.equal(output.at(-1).routing.target, path.join(target, "packages/api")); assert.equal(output.at(-1).routing.scope, "existing");
  assert.equal(output.at(-1).routing.reused, true);
  const result = routeTask({ target, id: "MODULE", hint: "status" });
  assert.equal(result.request_action, "status"); assert.equal(result.target, path.join(target, "packages/api"));
});

test("changing routing scope invalidates previously passing real verification evidence", async t => {
  const { installVerificationPolicy, runVerification, verificationDecision } = await import("../src/verification.mjs");
  const { deliveryInput } = await import("../src/delivery-evidence.mjs");
  const target = fixture(t, { "src/main.js": "export const value = 1;", ".gitignore": ".ai-agent-kit/\n" });
  assert.equal(spawnSync("git", ["init", "--quiet"], { cwd: target }).status, 0);
  write(target, ".ai/verification.json", JSON.stringify({ schema_version: 1, review_required: false, checks: [{ id: "behavior", kind: "test", required: true, commit: true, tool_version: process.version, command: process.execPath, args: ["-e", "process.exit(0)"], parser: "exit", timeout_ms: 5000 }] }));
  createTask({ target, id: "SCOPE", goal: "Fix response output", orchestrate: false });
  routeTask({ target, id: "SCOPE" }); installVerificationPolicy({ target });
  const before = deliveryInput(target, "SCOPE");
  assert.equal(runVerification({ target, id: "SCOPE" }).status, "PASSED");
  routeTask({ target, id: "SCOPE", scope: "new_module", intent: "implement" });
  assert.notEqual(deliveryInput(target, "SCOPE"), before);
  assert.equal(verificationDecision({ target, id: "SCOPE", checksOnly: true }).status, "BLOCKED");
});

test("explicit corrections update the effective task request but status and previews preserve it", t => {
  const target = fixture(t, { "src/main.js": "export const value = 1;" });
  createTask({ target, id: "CORRECT", goal: "Fix main output", orchestrate: false });
  routeTask({ target, id: "CORRECT" });
  const file = path.join(target, ".ai-agent-kit/runtime/tasks/CORRECT.json");
  const correction = "Actually refactor main without changing output";
  routeTask({ target, id: "CORRECT", correction, persist: false });
  assert.equal(JSON.parse(fs.readFileSync(file)).goal, "Fix main output");
  routeTask({ target, id: "CORRECT", correction, acceptanceCriteria: ["Output preserved"] });
  assert.equal(JSON.parse(fs.readFileSync(file)).goal, correction);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).acceptance_criteria, ["Output preserved"]);
  routeTask({ target, id: "CORRECT", hint: "status" });
  assert.equal(JSON.parse(fs.readFileSync(file)).goal, correction);
  routeTask({ target, id: "CORRECT", goal: "Extend the status endpoint with pagination" });
  assert.equal(JSON.parse(fs.readFileSync(file)).goal, "Extend the status endpoint with pagination");
  assert.equal(routeTask({ target, hint: "Fix status endpoint output" }).task_intent, "fix");
});
