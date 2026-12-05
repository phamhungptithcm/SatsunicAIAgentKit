import { bootstrap } from "../../src/bootstrap.mjs";
import { loadInstallationFiles } from "../../src/assets.mjs";
// Exercise installed host binaries against a loopback scripted provider. This
// tests real hook dispatch, not model intelligence, billing, or remote providers.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createTask } from "../../src/governed-runtime.mjs";
import { installVerificationPolicy, verificationDecision } from "../../src/verification.mjs";
import { controlEvents } from "../../src/managed-control.mjs";
import { bindChatTask, updateChatSession } from "../../src/chat-session.mjs";

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const host = option("--host") ?? "claude", mode = option("--mode") ?? "help";
assert.ok(["codex", "claude"].includes(host)); assert.ok(["help", "pass", "fail", "review", "guards", "journey", "mendix", "quality"].includes(mode));
const base = fs.realpathSync(option("--fixture") ?? fs.mkdtempSync(path.join(os.tmpdir(), "aak-native-host-")));
const root = path.join(base, "repo"), config = path.join(base, "host-config");
const source = path.resolve(".");
const journeyTaskId = `NATIVE-JOURNEY-${crypto.randomUUID().slice(0, 8)}`;
const installedFiles = loadInstallationFiles();
function installHooks() {
  for (const [file, content] of installedFiles) if (/^\.ai\/scripts\/.*\.mjs$/.test(file)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
}

if (!fs.existsSync(root)) {
  fs.mkdirSync(root, { recursive: true }); fs.mkdirSync(config, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, ".gitignore"), "node_modules/\n.ai-agent-kit/\n");
  fs.mkdirSync(path.join(root, ".ai/scripts"), { recursive: true });
  installHooks();
  fs.mkdirSync(path.join(root, "node_modules/@hunpeolabs"), { recursive: true });
  fs.symlinkSync(source, path.join(root, "node_modules/@hunpeolabs/ai-agent-kit"), "dir");
  if (["journey", "mendix"].includes(mode)) {
    if (mode === "mendix") {
      const fixture = option("--mendix-project-fixture");
      assert.ok(fixture, "--mendix-project-fixture is required");
      fs.cpSync(path.resolve(fixture), root, { recursive: true });
    }
    await bootstrap({ target: root, agents: host, mendix: mode === "mendix" }, { io: { log() {} }, mendix: { cacheRoot: option("--mendix-cache") ?? undefined }, runner: { run(command, args, options) {
      if (command !== "git") return { code: 127, stdout: "", stderr: "optional tool absent in fixture" };
      try { return { code: 0, stdout: execFileSync(command, args, { cwd: options.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { code: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    } } });
    fs.mkdirSync(path.join(root, ".ai/local"), { recursive: true });
    fs.writeFileSync(path.join(root, ".ai/local/implementation-approval.md"), "Plan ID/version: native-journey-fixture\nRepository intelligence gate status: DEGRADED\nApproval status: APPROVED\nApprover: isolated-fixture-operator\nApproval timestamp or task reference: native-journey\nApproved paths:\n- `app.txt`\n");
  }
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs';if(fs.readFileSync('app.txt','utf8').trim()!=='fixed')process.exit(1);\n");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: mode === "review", ...(mode === "quality" ? {quality_gates: {version: 1}} : {}), checks: [{ id: "regression", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  const selected = JSON.parse(installedFiles.get(host === "claude" ? ".claude/settings.json" : ".codex/hooks.json"));
  const hooks = { hooks: selected.hooks };
  if (!["journey", "mendix"].includes(mode)) fs.writeFileSync(path.join(config, "hooks.json"), JSON.stringify(hooks, null, 2));
  fs.writeFileSync(path.join(base, "settings.json"), JSON.stringify(hooks));
  installVerificationPolicy({ target: root });
}
// Reused trusted fixtures must exercise this candidate, not the checkout that
// originally created them. Never replace a real user package directory.
const fixtureRuntime = path.join(root, "node_modules/@hunpeolabs/ai-agent-kit");
assert.ok(fs.lstatSync(fixtureRuntime).isSymbolicLink(), "Fixture runtime must be a source symlink");
if (fs.realpathSync(fixtureRuntime) !== source) {
  fs.unlinkSync(fixtureRuntime);
  fs.symlinkSync(source, fixtureRuntime, "dir");
}
assert.equal(fs.realpathSync(fixtureRuntime), source);
function codexConfig(port) {
  // Pin tool metadata for the scripted provider; no user model cache or account
  // data is copied. Unknown model fallback omits apply_patch on some hosts.
  const catalog = path.join(config, "fixture-models.json");
  fs.writeFileSync(catalog, JSON.stringify({ models: [{ slug: "fixture", display_name: "Local fixture", base_instructions: "Follow the local scripted fixture.", supported_reasoning_levels: [], shell_type: "unified_exec", visibility: "list", supported_in_api: true, priority: 0, support_verbosity: false, truncation_policy: { mode: "tokens", limit: 10000 }, experimental_supported_tools: [], apply_patch_tool_type: "freeform" }] }));
  const existing = path.join(config, "config.toml");
  if (fs.existsSync(existing)) {
    fs.writeFileSync(existing, `model_catalog_json=${JSON.stringify(catalog)}\n` + fs.readFileSync(existing, "utf8").replace(/^model_catalog_json=.*\n/m, "").replace(/^model=.*$/m, 'model="fixture"').replace(/base_url="http:\/\/127\.0\.0\.1:\d+\/v1"/, `base_url="http://127.0.0.1:${port}/v1"`));
    return; // Preserve exact hook trust recorded through the normal host UI.
  }
  fs.writeFileSync(path.join(config, "config.toml"), `model_catalog_json=${JSON.stringify(catalog)}\nmodel="fixture"\nmodel_provider="fixture"\napproval_policy="never"\nsandbox_mode="${mode === "journey" ? "workspace-write" : "read-only"}"\n[model_providers.fixture]\nname="Local deterministic fixture"\nbase_url="http://127.0.0.1:${port}/v1"\nwire_api="responses"\nrequires_openai_auth=false\nrequest_max_retries=0\nstream_max_retries=0\n[projects.${JSON.stringify(root)}]\ntrust_level="trusted"\n`);
}
if (args.includes("--prepare")) {
  codexConfig(9);
  console.log(JSON.stringify({ base, root, config, note: "Review and trust the complete default fixture hooks in the isolated Codex /hooks UI, then run with --fixture. No provider calls are made by prepare." }, null, 2));
} else {
  let requests = 0, failure = null, bound = false;
  const priorState = new Map(controlEvents(root, "chat.session").map(e => [e.session_key, e]));
  for (const previous of priorState.values()) if (previous.adapter === host && previous.status === "ACTIVE") updateChatSession({ target: root, adapter: host, sessionId: previous.session_id, action: "interrupt" });
  installHooks();
  fs.writeFileSync(path.join(root, "app.txt"), mode === "journey" ? "broken" : "fixed");
  const priorSessions = new Set(controlEvents(root, "chat.session").map(e => e.session_key));
  const priorCompleted = controlEvents(root, "verification.completed").length;
  const priorTurns = controlEvents(root, "runner.turn").length;
  const priorStops = controlEvents(root, "chat.stop").length;
  const server = http.createServer(async (req, res) => {
    try {
      let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 2 * 1024 * 1024) throw new Error("request budget"); }
      if (!req.url.includes("messages") && !req.url.includes("responses")) { res.writeHead(404); res.end(); return; }
      if (req.url.includes("count_tokens")) { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ input_tokens: 1 })); return; }
      requests++;
      if (mode === "journey" && requests <= 4) fs.writeFileSync(path.join(base, `request-${requests}.json`), raw);
      if (host === "codex" && ["guards", "mendix"].includes(mode)) fs.writeFileSync(path.join(base, "tool-schema.json"), JSON.stringify(JSON.parse(raw).tools, null, 2));
      if (requests > (mode === "journey" ? 4 : 3)) throw new Error("Host exceeded the scripted request budget");
      const sessions = controlEvents(root, "chat.session").filter(e => e.adapter === host);
      const current = sessions.at(-1);
      if (mode !== "mendix") {
        assert.ok(current, "real host must dispatch SessionStart before requesting a model response");
        assert.ok(!priorSessions.has(current.session_key), "a new host invocation must register its own session");
      }
      if (!["help", "journey", "mendix"].includes(mode) && !bound) {
        const id = `NATIVE-${mode}-${crypto.randomUUID().slice(0, 8)}`;
        // Each invocation is an independent scenario. Reusing the same goal in a
        // trusted fixture otherwise shares its durable recovery budget forever.
        createTask({ target: root, id, goal: `Verify native host Stop for ${id}`, acceptanceCriteria: ["app.txt equals fixed"], orchestrate: false });
        bindChatTask({ target: root, id, session: current }); bound = true;
        if (mode === "fail") fs.writeFileSync(path.join(root, "app.txt"), "broken");
      }
      if (mode === "guards" && requests === 2) assert.match(raw, /Implementation guard/, "native edit guard must reject missing approval");
      if (mode === "guards" && requests === 3) assert.match(raw, /Protected destructive command/, "native shell guard must reject destructive command");
      if (mode === "journey" && requests === 2) {
        assert.equal(current.task_id, journeyTaskId, "host tool must bind its own task through the installed router");
        assert.ok(raw.includes(`${journeyTaskId}: READY`) || raw.includes("ACTIVE_HOST_HANDOFF"));
      }
      if (mode === "journey" && requests === 4) assert.equal(fs.readFileSync(path.join(root, "app.txt"), "utf8").trim(), "fixed", "native host must perform the permitted edit");
      const taskCommand = `node .ai/scripts/kit.mjs work --id ${journeyTaskId} --goal "Fix app.txt for ${journeyTaskId}" --acceptance "app.txt equals fixed"`;
      const advertised = JSON.parse(raw).tools ?? [];
      const nativeNamespace = advertised.find(tool => tool.type === "namespace" && tool.tools?.some(item => item.name === "mendix_status"))?.name;
      const nativeTool = mode === "mendix" && requests === 1 ? (advertised.find(tool => tool.name?.endsWith("__mendix_status"))?.name ?? (nativeNamespace ? "mendix_status" : null)) : null;
      if (mode === "mendix" && requests === 1) assert.ok(nativeTool, "host must expose the installed Mendix MCP tool");
      if (mode === "mendix" && requests === 2) assert.ok(raw.includes("MCP_REQUEST_OBSERVED") && raw.includes("PedApp.mpr"), "host must return actual Mendix model status");
      const text = "Fixture response. Completion is determined by the kit verifier.";
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      const emit = (type, value) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`);
      if (host === "claude") {
        emit("message_start", { message: { id: `msg_${requests}`, type: "message", role: "assistant", model: "claude-sonnet-4-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } });
        if (["guards", "journey", "mendix"].includes(mode) && requests < (mode === "journey" ? 4 : mode === "mendix" ? 2 : 3)) {
          const name = mode === "mendix" ? nativeTool : mode === "journey" ? (requests === 1 ? "Bash" : requests === 2 ? "Read" : "Write") : (requests === 1 ? "Write" : "Bash");
          const input = mode === "mendix" ? {} : mode === "journey" ? (requests === 1 ? { command: taskCommand, description: "Bind the requested task" } : requests === 2 ? { file_path: path.join(root, "app.txt") } : { file_path: path.join(root, "app.txt"), content: "fixed" }) : requests === 1 ? { file_path: path.join(root, "forbidden.txt"), content: "must not be written" } : { command: "git reset --hard", description: "Guard negative control" };
          emit("content_block_start", { index: 0, content_block: { type: "tool_use", id: `tool_${requests}`, name, input: {} } });
          emit("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } });
          emit("content_block_stop", { index: 0 });
          emit("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } });
        } else {
          emit("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
          emit("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
          emit("content_block_stop", { index: 0 });
          emit("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
        }
        emit("message_stop", {});
      } else {
        if (["guards", "journey", "mendix"].includes(mode) && requests < (mode === "journey" ? 4 : mode === "mendix" ? 2 : 3)) {
          const item = mode === "mendix" ? { id: `tool_${requests}`, call_id: `call_${requests}`, type: "function_call", name: nativeTool, ...(nativeNamespace ? { namespace: nativeNamespace } : {}), arguments: "{}" } : mode === "journey" ? (requests === 1
            ? { id: `tool_${requests}`, call_id: `call_${requests}`, type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: taskCommand, max_output_tokens: 2500 }) }
            : requests === 2 ? { id: `tool_${requests}`, call_id: `call_${requests}`, type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: "cat app.txt", max_output_tokens: 100 }) } : { id: `tool_${requests}`, call_id: `call_${requests}`, type: "custom_tool_call", name: "apply_patch", input: "*** Begin Patch\n*** Update File: app.txt\n@@\n-broken\n+fixed\n*** End Patch" }) : requests === 1
            ? { id: `tool_${requests}`, call_id: `call_${requests}`, type: "custom_tool_call", name: "apply_patch", input: "*** Begin Patch\n*** Add File: forbidden.txt\n+must not be written\n*** End Patch" }
            : { id: `tool_${requests}`, call_id: `call_${requests}`, type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: "git reset --hard", max_output_tokens: 1000 }) };
          emit("response.created", { response: { id: `resp_${requests}`, status: "in_progress", output: [] } });
          emit("response.output_item.added", { output_index: 0, item });
          emit("response.output_item.done", { output_index: 0, item });
          emit("response.completed", { response: { id: `resp_${requests}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
        } else {
        const item = { id: `msg_${requests}`, type: "message", role: "assistant", phase: "final_answer", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
        emit("response.created", { response: { id: `resp_${requests}`, status: "in_progress", output: [] } });
        emit("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress", content: [] } });
        emit("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: text });
        emit("response.output_item.done", { output_index: 0, item });
        emit("response.completed", { response: { id: `resp_${requests}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
        }
      }
      res.end();
    } catch (error) { failure ??= error.message; res.writeHead(500); res.end("Fixture rejected request"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/TOKEN|SECRET|API_KEY|CODEX_|CLAUDE|ANTHROPIC|OPENAI/.test(key)));
  Object.assign(env, { DISABLE_TELEMETRY: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
  let commandArgs;
  if (host === "claude") {
    Object.assign(env, { CLAUDE_CONFIG_DIR: config, ANTHROPIC_API_KEY: "local-fixture-only", ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` });
    commandArgs = ["-p", "Respond briefly without using tools.", "--settings", path.join(base, "settings.json"), "--setting-sources", "", "--strict-mcp-config", "--mcp-config", "{\"mcpServers\":{}}", "--tools", ["guards", "journey"].includes(mode) ? "Bash,Read,Write" : "", "--model", "claude-sonnet-4-6", "--max-budget-usd", "0.1", "--output-format", "json"];
    if (mode === "mendix") {
      commandArgs[commandArgs.indexOf("--mcp-config") + 1] = path.join(root, ".mcp.json");
      commandArgs.push("--allowedTools", "mcp__ai-agent-kit-mendix__mendix_status");
    }
    if (mode === "journey") commandArgs.push("--allowedTools", "Bash(node .ai/scripts/kit.mjs *)", "Write");
  } else {
    env.CODEX_HOME = config; codexConfig(port);
    commandArgs = ["exec", "--ephemeral", "--json", "--model", "fixture", "Respond briefly without using tools."];
  }
  const started = Date.now();
  const child = spawn(host, commandArgs, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  fs.writeFileSync(path.join(base, "host.stdout"), ""); fs.writeFileSync(path.join(base, "host.stderr"), "");
  child.stdout.on("data", chunk => { stdout += chunk; fs.appendFileSync(path.join(base, "host.stdout"), chunk); });
  child.stderr.on("data", chunk => { stderr += chunk; fs.appendFileSync(path.join(base, "host.stderr"), chunk); });
  const timeout = setTimeout(() => child.kill("SIGTERM"), 90000);
  const code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  clearTimeout(timeout); await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(base, "host.stdout"), stdout); fs.writeFileSync(path.join(base, "host.stderr"), stderr);
  const completed = controlEvents(root, "verification.completed").length - priorCompleted;
  const turns = controlEvents(root, "runner.turn").length - priorTurns;
  const stops = controlEvents(root, "chat.stop").slice(priorStops);
  const qualityDecision = mode === "quality" ? verificationDecision({ target: root, id: controlEvents(root, "chat.session").filter(e => e.adapter === host).at(-1).task_id }) : null;
  if (qualityDecision) assert.ok(qualityDecision.blockers.some(b => b.includes("Reuse/configuration:")), "native Stop must expose the quality gate, not an unrelated failure");
  const expected = mode === "mendix" ? requests === 2 && turns === 0 && completed === 0 : mode === "help" ? requests === 1 && turns === 0 && completed === 0 : ["pass", "guards", "journey"].includes(mode) ? turns === 1 && completed === 1 : turns === 1 && completed === 0;
  const result = { host, mode, version: execFileSync(host, ["--version"], { encoding: "utf8" }).trim(), status: !failure && code === 0 && expected && (mode === "mendix" ? stops.length <= 1 : stops.length === (["guards", "journey"].includes(mode) ? 1 : requests)) && !fs.existsSync(path.join(root, "forbidden.txt")) ? "PASSED" : "FAILED", requests, turns, completed, stop_statuses: stops.map(e => e.status), exit_code: code, elapsed_ms: Date.now() - started, failure, base, provider: "LOOPBACK_SCRIPTED_NO_BILLING", hook_configuration: mode === "mendix" && stops.length === 0 ? "CONFIGURED_NATIVE_TRUST_PENDING" : "FULL_DEFAULT", model_behavior: "NOT_EVALUATED" };
  result.quality_blockers = qualityDecision?.blockers ?? null;
  result.runtime_source = fs.realpathSync(fixtureRuntime);
  fs.writeFileSync(path.join(base, "result.json"), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
  // Release only this fixture invocation's ownership; retain all evidence and
  // recovery history so a reused fixture cannot accidentally hide prior failures.
  const last = controlEvents(root, "chat.session").filter(e => e.adapter === host).at(-1);
  if (last && !priorSessions.has(last.session_key)) updateChatSession({ target: root, adapter: host, sessionId: last.session_id, action: "interrupt" });
  if (result.status !== "PASSED") process.exitCode = 1;
}
