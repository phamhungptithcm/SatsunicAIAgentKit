import { referenceInputs } from "./evidence.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.resolve(process.env.AAK_REFERENCE_OUTPUT ?? path.join(repo, ".ai-agent-kit/reference/spring"));
fs.mkdirSync(output, { recursive: true, mode: 0o700 });
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "aak-spring-reference-"));
const application = path.join(temporary, "app"); const database = path.join(temporary, "postgres");
const report = { schema_version: 1, adapter_sha256: crypto.createHash("sha256").update(fs.readFileSync(fileURLToPath(import.meta.url))).digest("hex"), status: "UNAVAILABLE", adapter: "spring-postgres-v1", evidence_level: "LOCAL_EXECUTED_REFERENCE", tools: {}, commands: [], artifacts: [], seeded_regressions: [], isolation: "Disposable local database, loopback only, no external credentials or production URL accepted", limitations: ["Purpose-built 10000-row service reference, not a production sizing claim.", "Local JFR captures diagnostics; no production profiler is attached.", "Single host and JDK; wider platform matrix remains separately required."] };
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
let started = false; let pg;
function execute(command, args, options = {}) {
  const begin = Date.now(); const r = spawnSync(command, args, { cwd: application, encoding: "utf8", timeout: 180000, maxBuffer: 8 * 1024 * 1024, ...options });
  const stdout = String(r.stdout ?? ""); const stderr = String(r.stderr ?? "");
  report.commands.push({ executable: command, args, elapsed_ms: Date.now() - begin, exit_code: r.status, signal: r.signal, stdout_sha256: hash(stdout), stderr_sha256: hash(stderr) });
  if (r.error?.code === "ENOENT") throw Object.assign(new Error(`Required executable unavailable: ${command}`), { unavailable: true });
  return { ...r, stdout, stderr };
}
try {
  report.inputs = referenceInputs(path.join(repo, "test/reference-spring"));
  fs.cpSync(path.join(repo, "test/reference-spring"), application, { recursive: true, filter: source => !source.includes(`${path.sep}target`) });
  const candidates = [process.env.AAK_POSTGRES_BIN, "/opt/homebrew/opt/postgresql@18/bin", "/opt/homebrew/opt/postgresql@14/bin", "/usr/lib/postgresql/18/bin", "/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/16/bin", ...String(process.env.PATH).split(path.delimiter)].filter(Boolean);
  pg = candidates.find(directory => fs.existsSync(path.join(directory, "initdb")) && fs.existsSync(path.join(directory, "pg_ctl")));
  if (!pg) throw Object.assign(new Error("PostgreSQL server tools unavailable. Install a local PostgreSQL test server and set AAK_POSTGRES_BIN to its bin directory; remote/production database URLs are intentionally unsupported."), { unavailable: true });
  const java = execute("java", ["-version"]); const maven = execute("mvn", ["-version"]); const postgres = execute(path.join(pg, "postgres"), ["--version"]);
  if ([java, maven, postgres].some(r => r.status !== 0)) throw Object.assign(new Error("JDK17+, Maven and PostgreSQL executables must be functional."), { unavailable: true });
  report.tools = { java: java.stderr.trim(), maven: maven.stdout.trim(), postgres: postgres.stdout.trim(), spring_boot: "3.5.6", postgres_jdbc: "42.7.8" };
  const port = await new Promise((resolve, reject) => { const probe = net.createServer(); probe.once("error", reject); probe.listen(0, "127.0.0.1", () => { const value = probe.address().port; probe.close(() => resolve(value)); }); });
  const init = execute(path.join(pg, "initdb"), ["-D", database, "-U", "aak_reference", "--auth=trust", "--no-locale", "--encoding=UTF8"]);
  if (init.status !== 0) throw new Error(`Isolated initdb failed: ${init.stderr.slice(-1500)}`);
  const start = execute(path.join(pg, "pg_ctl"), ["-D", database, "-l", path.join(temporary, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port} -F -c max_connections=20 -c unix_socket_directories='${temporary}'`, "-w", "start"]);
  if (start.status !== 0) throw new Error(`Isolated PostgreSQL start failed: ${start.stderr.slice(-1500)}`); started = true;
  const created = execute(path.join(pg, "createdb"), ["-h", "127.0.0.1", "-p", String(port), "-U", "aak_reference", "aak_reference"]);
  if (created.status !== 0) throw new Error("Unable to create isolated reference database.");
  for (const seed of ["none", "unsafe-sql", "n-plus-one", "missing-index"]) {
    const destination = path.join(output, seed); fs.mkdirSync(destination, { recursive: true });
    const args = ["-B", "-ntp", "test", `-Daak.seed=${seed}`, `-Daak.output=${destination}`];
    const result = execute("mvn", args, { env: { ...process.env, AAK_TEST_DATABASE_URL: `jdbc:postgresql://127.0.0.1:${port}/aak_reference` } });
    const log = path.join(destination, "maven.log"); fs.writeFileSync(log, `${result.stdout}\n${result.stderr}`, { mode: 0o600 });
    report.artifacts.push({ path: log, sha256: hash(fs.readFileSync(log)) });
    if (result.error || result.signal) throw new Error(`Maven workload failed to execute for ${seed}.`);
    const xmlFile = path.join(application, "target/surefire-reports/TEST-kit.reference.ReferenceIntegrationTest.xml");
    if (!fs.existsSync(xmlFile)) throw new Error(`No actual Surefire test evidence: ${seed}; inspect ${log}`);
    const xml = fs.readFileSync(xmlFile, "utf8");
    const stats = { tests: Number(xml.match(/tests="(\d+)"/)?.[1]), failures: Number(xml.match(/failures="(\d+)"/)?.[1]), errors: Number(xml.match(/errors="(\d+)"/)?.[1]), skipped: Number(xml.match(/skipped="(\d+)"/)?.[1]) };
    const copied = path.join(destination, "surefire.xml"); fs.writeFileSync(copied, xml); report.artifacts.push({ path: copied, sha256: hash(xml) });
    if (seed === "none") {
      if (result.status !== 0 || stats.tests !== 5 || stats.failures || stats.errors || stats.skipped) throw new Error(`Baseline Spring/PostgreSQL obligations did not pass: ${JSON.stringify(stats)}; inspect ${log}`);
      report.baseline = { ...stats, measurements: JSON.parse(fs.readFileSync(path.join(destination, "spring-measurements.json"))) };
      for (const name of ["spring-measurements.json", "reference.jfr"]) { const file = path.join(destination, name); report.artifacts.push({ path: file, sha256: hash(fs.readFileSync(file)) }); }
    } else {
      const expectedTest = seed === "missing-index" ? "actualPostgresPlanMigrationAndInvariants" : "authorizationParameterizationAndQueryBudget";
      if (result.status === 0 || !stats.failures || stats.errors || !new RegExp(`<testcase name="${expectedTest}"[^>]*>(?:(?!</testcase>)[\\s\\S])*<failure`).test(xml)) throw new Error(`Seed ${seed} did not produce the expected contract assertion failure.`);
      report.seeded_regressions.push({ seed, detected: true, expected_test: expectedTest, ...stats });
    }
  }
  report.status = "PASSED";
} catch (error) { report.status = error.unavailable ? "UNAVAILABLE" : "FAILED"; report.reason = String(error.message).slice(0, 4000); }
finally {
  if (started) {
    const stop = execute(path.join(pg, "pg_ctl"), ["-D", database, "-m", "immediate", "-w", "stop"], { timeout: 30000 });
    if (stop.status !== 0) { report.status = "FAILED"; report.reason = "Isolated database shutdown failed; investigate preserved test directory."; report.recovery_directory = temporary; }
  }
  if (!report.recovery_directory) fs.rmSync(temporary, { recursive: true, force: true });
}
fs.writeFileSync(path.join(output, "spring-reference.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report)); process.exitCode = report.status === "PASSED" ? 0 : 1;
