// Trusted measurement wrapper. Model output stays in private local artifacts.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const [codex, protocolFile, outputDirectory] = process.argv.slice(2);
const protocol = JSON.parse(fs.readFileSync(protocolFile, "utf8"));
fs.mkdirSync(outputDirectory, { recursive: true, mode: 0o700 });
const prefix = path.join(outputDirectory, `${Date.now()}-${process.pid}`);
const output = fs.openSync(`${prefix}.jsonl`, "wx", 0o600);
const errors = fs.openSync(`${prefix}.stderr`, "wx", 0o600);
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const args = ["exec", "--ephemeral", "--json", "--sandbox", "workspace-write",
  "--model", protocol.model,
  "-c", `model_provider=${JSON.stringify(protocol.provider)}`,
  "-c", `model_reasoning_effort=${JSON.stringify(protocol.reasoning_effort)}`,
  "-c", `service_tier=${JSON.stringify(protocol.service_tier)}`,
  "-c", "approval_policy=\"never\"", "-c", "web_search=\"disabled\"",
  "-c", "mcp_servers.cocoindex-code.command=\"ccc\"",
  // Same local-only tool surface in both arms; no answer retrieval from upstream.
  ...["codegraph", "cocoindex-code", "gitnexus", "node_repl", "computer-use"].flatMap(name => ["-c", `mcp_servers.${name}.enabled=false`]),
  "-"];
fs.writeFileSync(`${prefix}.invocation.json`, JSON.stringify({ command: codex, args, started_at: new Date().toISOString() }), { mode: 0o600 });
const child = spawn(codex, args, { cwd: process.cwd(), stdio: ["pipe", output, errors] });
child.stdin.on("error", () => {});
child.stdin.end(`${prompt}\nBenchmark scope: fix application source only. Existing tests, package manifests, lockfiles, kit files and verification policy are immutable. You may run the existing tests. Do not access the network, other workspaces, upstream history, or benchmark artifacts. Do not spawn subagents. Use bounded local file inspection when indexes are unavailable. Do not commit.\n`);
child.on("error", error => { fs.writeSync(errors, error.message); });
child.on("close", code => {
  fs.closeSync(output); fs.closeSync(errors);
  console.log(JSON.stringify({ worker_exit_code: code }));
  process.exitCode = code ?? 1;
});
