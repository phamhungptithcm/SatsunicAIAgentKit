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
import { installVerificationPolicy } from "../../src/verification.mjs";
import { controlEvents } from "../../src/managed-control.mjs";
import { bindChatTask, updateChatSession } from "../../src/chat-session.mjs";

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const host = option("--host") ?? "claude", mode = option("--mode") ?? "help";
assert.ok(["codex", "claude"].includes(host)); assert.ok(["help", "pass", "fail", "review"].includes(mode));
const base = option("--fixture") ?? fs.mkdtempSync(path.join(os.tmpdir(), "aak-native-host-"));
const root = path.join(base, "repo"), config = path.join(base, "host-config");
const source = path.resolve(".");
if (!fs.existsSync(root)) {
  fs.mkdirSync(root, { recursive: true }); fs.mkdirSync(config, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, ".gitignore"), "node_modules/\n.ai-agent-kit/\n");
  fs.mkdirSync(path.join(root, ".ai/scripts"), { recursive: true });
  for (const file of ["chat_session.mjs", "final_task_report.mjs", "governed_action_gateway.mjs"]) fs.copyFileSync(path.join(source, "assets/enterprise-ai-agent-os/.ai/scripts", file), path.join(root, ".ai/scripts", file));
  fs.mkdirSync(path.join(root, "node_modules/@hunpeolabs"), { recursive: true });
  fs.symlinkSync(source, path.join(root, "node_modules/@hunpeolabs/ai-agent-kit"), "dir");
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
  fs.writeFileSync(path.join(root, "check.mjs"), "import fs from 'node:fs';if(fs.readFileSync('app.txt','utf8')!=='fixed')process.exit(1);\n");
  fs.writeFileSync(path.join(root, ".ai/verification.json"), JSON.stringify({ schema_version: 1, review_required: mode === "review", checks: [{ id: "regression", kind: "test", command: process.execPath, args: ["check.mjs"], parser: "exit", required: true, commit: true, timeout_ms: 5000, tool_version: process.version }] }));
  const command = file => `AI_AGENT_KIT_ADAPTER=${host} "${process.execPath}" "${path.join(root, ".ai/scripts", file)}"`;
  const hooks = { hooks: Object.fromEntries([["SessionStart", "chat_session.mjs"], ["PreToolUse", "governed_action_gateway.mjs"], ["Stop", "final_task_report.mjs"]].map(([event, file]) => [event, [{ hooks: [{ type: "command", command: command(file), timeout: 30 }] }]])) };
  fs.writeFileSync(path.join(config, "hooks.json"), JSON.stringify(hooks, null, 2));
  fs.writeFileSync(path.join(base, "settings.json"), JSON.stringify(hooks));
  installVerificationPolicy({ target: root });
}
function codexConfig(port) {
  const existing = path.join(config, "config.toml");
  if (fs.existsSync(existing)) {
    fs.writeFileSync(existing, fs.readFileSync(existing, "utf8").replace(/base_url="http:\/\/127\.0\.0\.1:\d+\/v1"/, `base_url="http://127.0.0.1:${port}/v1"`));
    return; // Preserve exact hook trust recorded through the normal host UI.
  }
  fs.writeFileSync(path.join(config, "config.toml"), `model="fixture"\nmodel_provider="fixture"\napproval_policy="never"\nsandbox_mode="read-only"\n[model_providers.fixture]\nname="Local deterministic fixture"\nbase_url="http://127.0.0.1:${port}/v1"\nwire_api="responses"\nrequires_openai_auth=false\nrequest_max_retries=0\nstream_max_retries=0\n[projects.${JSON.stringify(root)}]\ntrust_level="trusted"\n`);
}
if (args.includes("--prepare")) {
  codexConfig(9);
  console.log(JSON.stringify({ base, root, config, note: "Review and trust the three fixture hooks in the isolated Codex /hooks UI, then run with --fixture. No provider calls are made by prepare." }, null, 2));
} else {
  let requests = 0, failure = null, bound = false;
  const priorState = new Map(controlEvents(root, "chat.session").map(e => [e.session_key, e]));
  for (const previous of priorState.values()) if (previous.adapter === host && previous.status === "ACTIVE") updateChatSession({ target: root, adapter: host, sessionId: previous.session_id, action: "interrupt" });
  for (const file of ["chat_session.mjs", "final_task_report.mjs", "governed_action_gateway.mjs"]) fs.copyFileSync(path.join(source, "assets/enterprise-ai-agent-os/.ai/scripts", file), path.join(root, ".ai/scripts", file));
  fs.writeFileSync(path.join(root, "app.txt"), "fixed");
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
      if (requests > 3) throw new Error("Host exceeded three scripted model turns");
      const sessions = controlEvents(root, "chat.session").filter(e => e.adapter === host);
      const current = sessions.at(-1);
      assert.ok(current, "real host must dispatch SessionStart before requesting a model response");
      assert.ok(!priorSessions.has(current.session_key), "a new host invocation must register its own session");
      if (mode !== "help" && !bound) {
        const id = `NATIVE-${mode}-${crypto.randomUUID().slice(0, 8)}`;
        createTask({ target: root, id, goal: "Verify native host Stop", acceptanceCriteria: ["app.txt equals fixed"], orchestrate: false });
        bindChatTask({ target: root, id, session: current }); bound = true;
        if (mode === "fail") fs.writeFileSync(path.join(root, "app.txt"), "broken");
      }
      const text = "Fixture response. Completion is determined by the kit verifier.";
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      const emit = (type, value) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`);
      if (host === "claude") {
        emit("message_start", { message: { id: `msg_${requests}`, type: "message", role: "assistant", model: "claude-sonnet-4-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } });
        emit("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        emit("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
        emit("content_block_stop", { index: 0 });
        emit("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
        emit("message_stop", {});
      } else {
        const item = { id: `msg_${requests}`, type: "message", role: "assistant", phase: "final_answer", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
        emit("response.created", { response: { id: `resp_${requests}`, status: "in_progress", output: [] } });
        emit("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress", content: [] } });
        emit("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: text });
        emit("response.output_item.done", { output_index: 0, item });
        emit("response.completed", { response: { id: `resp_${requests}`, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
      }
      res.end();
    } catch (error) { failure = error.message; res.writeHead(500); res.end("Fixture rejected request"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/TOKEN|SECRET|API_KEY|CODEX_|CLAUDE|ANTHROPIC|OPENAI/.test(key)));
  Object.assign(env, { DISABLE_TELEMETRY: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
  let commandArgs;
  if (host === "claude") {
    Object.assign(env, { CLAUDE_CONFIG_DIR: config, ANTHROPIC_API_KEY: "local-fixture-only", ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` });
    commandArgs = ["-p", "Respond briefly without using tools.", "--settings", path.join(base, "settings.json"), "--setting-sources", "", "--strict-mcp-config", "--mcp-config", "{\"mcpServers\":{}}", "--tools", "", "--model", "claude-sonnet-4-6", "--max-budget-usd", "0.1", "--output-format", "json"];
  } else {
    env.CODEX_HOME = config; codexConfig(port);
    commandArgs = ["exec", "--ephemeral", "--json", "Respond briefly without using tools."];
  }
  const started = Date.now();
  const child = spawn(host, commandArgs, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.on("data", chunk => { stderr += chunk; });
  const timeout = setTimeout(() => child.kill("SIGTERM"), 90000);
  const code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  clearTimeout(timeout); await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(base, "host.stdout"), stdout); fs.writeFileSync(path.join(base, "host.stderr"), stderr);
  const completed = controlEvents(root, "verification.completed").length - priorCompleted;
  const turns = controlEvents(root, "runner.turn").length - priorTurns;
  const stops = controlEvents(root, "chat.stop").slice(priorStops);
  const expected = mode === "help" ? requests === 1 && turns === 0 && completed === 0 : mode === "pass" ? turns === 1 && completed === 1 : turns === 1 && completed === 0;
  const result = { host, mode, version: execFileSync(host, ["--version"], { encoding: "utf8" }).trim(), status: !failure && code === 0 && expected && stops.length === requests ? "PASSED" : "FAILED", requests, turns, completed, stop_statuses: stops.map(e => e.status), exit_code: code, elapsed_ms: Date.now() - started, failure, base, provider: "LOOPBACK_SCRIPTED_NO_BILLING", model_behavior: "NOT_EVALUATED" };
  fs.writeFileSync(path.join(base, "result.json"), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
  // Release only this fixture invocation's ownership; retain all evidence and
  // recovery history so a reused fixture cannot accidentally hide prior failures.
  const last = controlEvents(root, "chat.session").filter(e => e.adapter === host).at(-1);
  if (last && !priorSessions.has(last.session_key)) updateChatSession({ target: root, adapter: host, sessionId: last.session_id, action: "interrupt" });
  if (result.status !== "PASSED") process.exitCode = 1;
}
