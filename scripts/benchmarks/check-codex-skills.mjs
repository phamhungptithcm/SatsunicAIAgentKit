// Exercise Codex's native skill loader without making a model request.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const root = path.resolve(process.argv[2] ?? ".");
const codex = process.argv[3] ?? "codex";
const skillRoot = path.join(root, ".agents", "skills");
const expected = fs.readdirSync(skillRoot).filter(name => fs.existsSync(path.join(skillRoot, name, "SKILL.md")));
const child = spawn(codex, ["app-server", "--stdio"], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
let buffer = ""; let diagnostics = ""; let finished = false;
const timer = setTimeout(() => { console.error("Native skill loader timed out"); child.kill("SIGKILL"); process.exitCode = 1; }, 30000);
const send = message => child.stdin.write(JSON.stringify(message) + "\n");
child.stderr.on("data", chunk => { diagnostics += chunk; });
child.stdout.on("data", chunk => {
  buffer += chunk;
  for (;;) {
    const end = buffer.indexOf("\n"); if (end < 0) break;
    const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
    let message; try { message = JSON.parse(line); } catch { continue; }
    if (message.id === 1 && message.result) {
      send({ method: "initialized" });
      send({ id: 2, method: "skills/list", params: { cwds: [root], forceReload: true } });
    }
    if (message.id !== 2) continue;
    finished = true;
    const entries = message.result?.data ?? [];
    const skills = entries.flatMap(entry => entry.skills ?? []).filter(skill => skill.path?.startsWith(skillRoot + path.sep));
    const errors = entries.flatMap(entry => entry.errors ?? []).filter(error => error.path?.startsWith(skillRoot + path.sep));
    const missing = expected.filter(name => !skills.some(skill => skill.path === path.join(skillRoot, name, "SKILL.md")));
    const metadataErrors = diagnostics.split("\n").filter(line => line.includes(skillRoot) && /failed to load|invalid type|failed to parse/i.test(line));
    const report = { status: !message.error && !errors.length && !missing.length && !metadataErrors.length ? "PASSED" : "FAILED",
      expected: expected.length, loaded: skills.length, metadata_loaded: skills.filter(skill => skill.interface != null).length,
      errors: errors.map(error => ({ path: path.relative(root, error.path), message: error.message })), missing,
      metadata_error_count: metadataErrors.length, model_calls: 0 };
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.status === "PASSED" ? 0 : 1;
    clearTimeout(timer); child.stdin.end(); child.kill("SIGTERM");
  }
});
child.on("error", error => { clearTimeout(timer); console.error(error.message); process.exitCode = 1; });
child.on("close", () => { clearTimeout(timer); if (!finished) process.exitCode = 1; });
send({ id: 1, method: "initialize", params: { clientInfo: { name: "aak-skill-check", version: "1.0.0" }, capabilities: { experimentalApi: true } } });
