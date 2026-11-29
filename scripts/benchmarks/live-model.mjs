// Opt-in, bounded real-model experiment. No model calls from npm test/check.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const protocolPath = path.join(here, "live-protocol.json");
const protocol = JSON.parse(fs.readFileSync(protocolPath, "utf8"));
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const read = file => fs.readFileSync(file, "utf8");
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
function command(executable, args, cwd, timeout = 180000) {
  const start = performance.now();
  const r = spawnSync(executable, args, { cwd, encoding: "utf8", timeout, maxBuffer: 20 * 1024 * 1024 });
  return { exit_code: r.status, signal: r.signal, error: r.error?.code ?? null,
    elapsed_ms: Math.round(performance.now() - start), stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function required(executable, args, cwd) {
  const result = command(executable, args, cwd);
  if (result.exit_code !== 0) throw new Error(`${executable} ${args[0]} failed: ${result.stderr.slice(-2000)} ${result.stdout.slice(-2000)}`);
  return result.stdout;
}
function kitIdentity(root) {
  const files = required("rg", ["--files", "--hidden", "src", "bin", "assets"], root).trim().split("\n").sort();
  return { source_sha256: digest(files.map(file => `${file}\0${digest(fs.readFileSync(path.join(root, file)))}`).join("\n")), commit: command("git", ["rev-parse", "HEAD"], root).stdout.trim() || null };
}
function copyProject(source, target) {
  fs.mkdirSync(target, { recursive: false });
  fs.cpSync(source, target, { recursive: true, filter: item => !["node_modules", ".git"].includes(path.basename(item)) });
  // Independent dependencies: neither trial can modify the other's installation.
  fs.cpSync(path.join(source, "node_modules"), path.join(target, "node_modules"), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
}
function checks(root, oracleText) {
  if (oracleText != null) fs.writeFileSync(path.join(root, "test.js"), oracleText);
  const behavior = command(process.execPath, ["node_modules/ava/entrypoints/cli.mjs", "test.js"], root, 120000);
  const types = command(process.execPath, ["node_modules/tsd/dist/cli.js"], root, 60000);
  return { passed: behavior.exit_code === 0 && types.exit_code === 0, behavior, types };
}
function compactCheck(result) {
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, typeof value === "object" ? {
    exit_code: value.exit_code, signal: value.signal, error: value.error, elapsed_ms: value.elapsed_ms,
    stdout_sha256: digest(value.stdout), stderr_sha256: digest(value.stderr),
    test_summary: value.stdout.match(/\d+ tests? passed|\d+ tests? failed/g) ?? []
  } : value]));
}
export function usageFromEvents(events) {
  const completed = events.filter(event => event.type === "turn.completed");
  const keys = ["input_tokens", "cached_input_tokens", "output_tokens"];
  if (!completed.length || completed.some(event => keys.some(key => !Number.isSafeInteger(event.usage?.[key]) || event.usage[key] < 0))) return null;
  return Object.fromEntries(keys.map(key => [key, completed.reduce((sum, event) => sum + event.usage[key], 0)]));
}
export function summarize(records) {
  return ["baseline", "candidate"].flatMap(arm => protocol.tasks.map(task => {
    const rows = records.filter(row => row.arm === arm && row.task === task.id);
    const median = key => { const values = rows.map(row => row[key]).filter(Number.isFinite).sort((a, b) => a - b); const n = values.length; return n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null; };
    return { arm, task: task.id, attempted: rows.length, solved: rows.filter(row => row.solved).length,
      missing_usage: rows.filter(row => !row.usage).length, median_elapsed_ms: median("elapsed_ms"), median_total_tokens: median("total_tokens") };
  }));
}
async function main() {
  const [mode, configFile] = process.argv.slice(2);
  if (!["prepare", "run", "report"].includes(mode) || !configFile) throw new Error("Usage: node scripts/benchmarks/live-model.mjs prepare|run|report CONFIG.json");
  const config = JSON.parse(read(configFile));
  const output = path.resolve(config.output);
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const manifestFile = path.join(output, "manifest.json");
  if (mode === "prepare") {
    if (fs.existsSync(manifestFile)) throw new Error("Experiment already prepared; use a new output directory.");
    const oracles = [];
    for (const task of protocol.tasks) {
      const upstream = config.upstreams[task.id];
      const oracle = required("git", ["show", `${task.fix}:${task.oracle}`], upstream);
      const target = path.join(output, `oracle-${task.id}`);
      copyProject(config.prepared[task.id], target);
      const red = checks(target, oracle);
      fs.writeFileSync(path.join(target, "index.js"), required("git", ["show", `${task.fix}:index.js`], upstream));
      const green = checks(target);
      save(path.join(output, `oracle-${task.id}.private.json`), { red, green });
      if (red.behavior.exit_code !== 1 || !green.passed) throw new Error(`${task.id}: oracle must fail on parent and pass on upstream fix. Inspect private results.`);
      oracles.push({ task: task.id, oracle_sha256: digest(oracle), lock_sha256: digest(read(path.join(target, "package-lock.json"))), red: compactCheck(red), green: compactCheck(green) });
      console.log(`${task.id}: upstream oracle RED → GREEN`);
    }
    const kits = Object.fromEntries(["baseline", "candidate"].map(arm => [arm, kitIdentity(config[arm])]));
    save(manifestFile, { schema_version: 1, created_at: new Date().toISOString(), protocol, protocol_sha256: digest(read(protocolPath)), kits, oracles,
      worker_sha256: digest(read(path.join(here, "live-worker.mjs"))),
      environment: { node: process.version, os: `${os.type()} ${os.release()}`, architecture: os.arch(), cpu: os.cpus()[0]?.model, codex: required(config.codex, ["--version"], output).trim() },
      limitations: ["Two public historical bugs; training-data contamination is possible.", "Two replicates per arm/task; not a general productivity estimate.", "ChatGPT login; token usage measured, monetary cost unavailable.", "Local file tools; named MCP indexes disabled identically. Global host plugins may emit startup warnings.", "Full upstream behavioral suite and type tests; no production load or security audit.", "Independent review remains required; test success is not release approval."] });
    return;
  }
  const manifest = JSON.parse(read(manifestFile));
  if (manifest.protocol_sha256 !== digest(read(protocolPath))) throw new Error("Protocol changed after registration.");
  if (mode === "run") {
    if (manifest.worker_sha256 !== digest(read(path.join(here, "live-worker.mjs")))) throw new Error("Worker changed after registration.");
    for (const arm of ["baseline", "candidate"]) if (kitIdentity(config[arm]).source_sha256 !== manifest.kits[arm].source_sha256) throw new Error(`${arm} source changed after registration.`);
  }
  const rows = [];
  for (let repeat = 1; repeat <= protocol.replicates; repeat++) for (const task of protocol.tasks) {
    const order = (repeat + protocol.tasks.indexOf(task)) % 2 ? ["baseline", "candidate"] : ["candidate", "baseline"];
    for (const arm of order) {
      const id = `${task.id}-${repeat}-${arm}`;
      const resultFile = path.join(output, `${id}.json`);
      if (fs.existsSync(resultFile)) { rows.push(JSON.parse(read(resultFile))); continue; }
      if (mode === "report") continue;
      if (fs.existsSync(path.join(output, "STOP"))) throw new Error("Operator requested a stop; completed trials are preserved.");
      const root = path.join(output, id);
      // Existing directories are interrupted attempts, never silently rerun them.
      if (fs.existsSync(root)) throw new Error(`Interrupted attempt ${id}; preserve and classify it before continuing.`);
      copyProject(config.prepared[task.id], root);
      required("git", ["init", "-q"], root);
      fs.appendFileSync(path.join(root, ".gitignore"), "\nnode_modules/\n.ai-agent-kit/\n");
      const kit = config[arm]; const cli = path.join(kit, "bin/ai-agent-kit.mjs");
      const kitCommand = args => required(process.execPath, [cli, ...args, "--target", root], root);
      kitCommand(["bootstrap", "--agents", "codex", "--yes", "--no-index"]);
      const telemetry = path.join(output, `${id}-private`);
      const policy = { schema_version: 1, review_required: true, protected_paths: ["test.js", "index.test-d.ts"],
        runner: { command: process.execPath, args: [path.join(here, "live-worker.mjs"), config.codex, protocolPath, telemetry], timeout_ms: protocol.trial_budget_ms, max_total_ms: protocol.trial_budget_ms, max_turns: protocol.max_worker_turns },
        checks: [["behavior", ["node_modules/ava/entrypoints/cli.mjs", "test.js"]], ["types", ["node_modules/tsd/dist/cli.js"]]].map(([id, args]) => ({ id, command: process.execPath, args, kind: "test", required: true, commit: true, parser: "exit", tool_version: process.version, timeout_ms: 120000 })) };
      save(path.join(root, ".ai/verification.json"), policy);
      required("git", ["add", "."], root);
      required("git", ["-c", "user.name=Benchmark", "-c", "user.email=benchmark@example.invalid", "commit", "-qm", "Benchmark parent snapshot"], root);
      const goalArgs = ["--id", "FIX", "--goal", task.goal, "--acceptance", "Fix the reported behavior while preserving the existing test suite, API and out-of-scope files."];
      const route = kitCommand(arm === "candidate" ? ["work", ...goalArgs, "--format", "json"] : ["runtime", "task", "create", ...goalArgs]);
      save(path.join(output, `${id}-route.private.json`), JSON.parse(route));
      kitCommand(["runtime", "policy", "install", "--id", "FIX"]);
      console.log(`START ${id}`);
      const startedAt = new Date().toISOString();
      const run = command(process.execPath, [cli, "runtime", "task", "run", "--id", "FIX", "--target", root], root, protocol.trial_budget_ms + 30000);
      save(path.join(output, `${id}-supervisor.private.json`), run);
      const patch = required("git", ["diff", "--", "index.js", "index.d.ts"], root);
      const invocations = fs.existsSync(telemetry) ? fs.readdirSync(telemetry).filter(file => file.endsWith(".jsonl")).sort().map(file => read(path.join(telemetry, file)).split("\n").flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } })) : [];
      const events = invocations.flat();
      const workerTurns = invocations.length;
      const completeTurns = invocations.filter(turn => turn.some(event => event.type === "turn.completed") && !turn.some(event => event.type === "turn.failed")).length;
      const usage = completeTurns === workerTurns ? usageFromEvents(events) : null;
      const diagnostics = fs.existsSync(telemetry) ? fs.readdirSync(telemetry).filter(file => file.endsWith(".stderr")).map(file => read(path.join(telemetry, file))).join("\n") : "";
      const gradeRoot = path.join(output, `${id}-grade`);
      copyProject(config.prepared[task.id], gradeRoot);
      for (const file of ["index.js", "index.d.ts"]) fs.copyFileSync(path.join(root, file), path.join(gradeRoot, file));
      const oracle = required("git", ["show", `${task.fix}:${task.oracle}`], config.upstreams[task.id]);
      const grade = checks(gradeRoot, oracle);
      save(path.join(output, `${id}-grade.private.json`), grade);
      let supervisor; try { supervisor = JSON.parse(run.stdout); } catch { supervisor = { status: "TOOL_ERROR" }; }
      const row = { id, task: task.id, repeat, arm, model: protocol.model, started_at: startedAt,
        elapsed_ms: run.elapsed_ms, usage, total_tokens: usage ? usage.input_tokens + usage.output_tokens : null,
        worker_turns: workerTurns, repair_turns: Math.max(0, workerTurns - 1),
        model_completed: workerTurns > 0 && completeTurns === workerTurns,
        solved: grade.passed && workerTurns > 0 && completeTurns === workerTurns && run.error == null && supervisor.agent?.status !== "TOOL_ERROR",
        host_skill_load_errors: diagnostics.split("\n").filter(line => line.includes(root) && /failed to load skill|invalid type: string/.test(line)).length,
        supervisor_status: supervisor.status, supervisor_blockers: supervisor.blockers ?? [],
        execution_error: run.error, oracle: compactCheck(grade), patch_sha256: digest(patch), patch_bytes: Buffer.byteLength(patch),
        route_sha256: digest(route), policy_sha256: digest(JSON.stringify(policy)), monetary_cost: null };
      save(resultFile, row); rows.push(row);
      save(path.join(output, "results.json"), { manifest, records: rows, summary: summarize(rows) });
      console.log(`END ${id}: solved=${row.solved}, elapsed=${Math.round(row.elapsed_ms / 1000)}s, tokens=${row.total_tokens ?? "unavailable"}, supervisor=${row.supervisor_status}`);
      if (!row.model_completed) throw new Error(`Model infrastructure did not complete ${id}; stop further paid trials and inspect private diagnostics.`);
    }
  }
  save(path.join(output, "results.json"), { manifest, records: rows, summary: summarize(rows) });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
