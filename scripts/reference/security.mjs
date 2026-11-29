import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const targetIndex = process.argv.indexOf("--target");
const target = targetIndex >= 0 ? path.resolve(process.argv[targetIndex + 1]) : repo;
const output = path.resolve(process.env.AAK_REFERENCE_OUTPUT ?? path.join(repo, ".ai-agent-kit/reference/security"));
fs.mkdirSync(output, { recursive: true, mode: 0o700 });
const report = { schema_version: 1, adapter_sha256: crypto.createHash("sha256").update(fs.readFileSync(fileURLToPath(import.meta.url))).digest("hex"), status: "UNAVAILABLE", adapter: "scoped-node-security-v1", target, evidence_level: "LOCAL_EXECUTED", tools: {}, findings: [], seeded_regressions: [], artifacts: [], limitations: ["Scoped JavaScript rules and recognizable secret patterns; not comprehensive SAST or secrets assurance.", "npm audit sends dependency metadata to the configured registry; run --audit only with that scoped external authority.", "Container/IaC scanners, Java SAST and Maven vulnerability scanning remain separate unavailable obligations."] };
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const rules = { "security/detect-eval-with-expression": "error", "security/detect-new-buffer": "error", "security/detect-pseudoRandomBytes": "error", "no-implied-eval": "error" };
function secrets(text) {
  const definitions = [["private-key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/], ["github-token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/], ["aws-access-id", /\bAKIA[A-Z0-9]{16}\b/]];
  return text.split(/\r?\n/).flatMap((line, index) => definitions.filter(([, expression]) => expression.test(line)).map(([rule]) => ({ rule, line: index + 1, value_hash: hash(line) })));
}
try {
  const modules = path.join(repo, "test/reference-security/node_modules");
  if (!fs.existsSync(path.join(modules, "eslint/lib/api.js"))) throw Object.assign(new Error("Run npm ci --prefix test/reference-security to provide the pinned scoped SAST adapter."), { unavailable: true });
  const { ESLint } = await import(pathToFileURL(path.join(modules, "eslint/lib/api.js")));
  const { default: security } = await import(pathToFileURL(path.join(modules, "eslint-plugin-security/index.js")));
  const linter = new ESLint({ cwd: target, overrideConfigFile: true, overrideConfig: [{ files: ["**/*.mjs", "**/*.js", "**/*.cjs"], plugins: { security }, languageOptions: { ecmaVersion: "latest", sourceType: "module" }, rules }] });
  report.tools = { node: process.version, eslint: JSON.parse(fs.readFileSync(path.join(modules, "eslint/package.json"))).version, security_rules: JSON.parse(fs.readFileSync(path.join(modules, "eslint-plugin-security/package.json"))).version, enabled_rules: Object.keys(rules), secret_rules: "aak-recognizable-secrets-v1" };
  const list = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: target, encoding: "utf8", timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
  if (list.status !== 0) throw Object.assign(new Error("Source inventory is unavailable; provide a readable Git target."), { unavailable: true });
  const files = [...new Set(list.stdout.split("\0"))].filter(file => file && !/(^|\/)(node_modules|dist|build|target|vendor|test|tests|fixtures|\.ai-agent-kit|assets)(\/|$)/.test(file) && /\.(?:[mc]?js|ts|tsx|jsx|java|ya?ml|json|tf|properties)$/.test(file));
  if (files.length > 3000) throw new Error("Scoped source inventory exceeds 3000 files; configure a narrower adapter target.");
  for (const relative of files) {
    const file = path.resolve(target, relative); if (!fs.existsSync(file)) continue;
    const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error(`Uninspectable security input: ${relative}`);
    const source = fs.readFileSync(file, "utf8");
    report.findings.push(...secrets(source).map(finding => ({ path: relative, ...finding })));
    if (/\.[mc]?js$/.test(relative)) {
      const results = await linter.lintText(source, { filePath: file });
      for (const result of results) for (const finding of result.messages) if (finding.severity === 2) report.findings.push({ path: relative, line: finding.line, rule: finding.ruleId ?? "parse", message: finding.message });
    }
  }
  report.scanned_files = files.length;
  const seeded = await linter.lintText("export function unsafe(source) { return eval(source); }", { filePath: path.join(target, "seed.mjs") });
  if (!seeded.some(result => result.messages.some(finding => finding.ruleId === "security/detect-eval-with-expression"))) throw new Error("SAST seeded eval regression was not detected.");
  const seedToken = "gh" + "p_" + "A".repeat(36);
  if (!secrets(`const value = '${seedToken}';`).length) throw new Error("Recognizable secret seed was not detected.");
  report.seeded_regressions = [{ seed: "evaluated user-controlled expression", detected: true, tool: "eslint-plugin-security" }, { seed: "recognizable fake GitHub credential", detected: true, tool: "aak-recognizable-secrets-v1", data: "synthetic, never a live credential" }];
  report.local_status = report.findings.length ? "FAILED" : "PASSED";
  report.advisory_status = "UNAVAILABLE";
  if (!process.argv.includes("--audit")) throw Object.assign(new Error("Dependency advisory lookup is UNAVAILABLE until npm audit metadata disclosure is authorized; then rerun with --audit. Local security results are recorded separately."), { unavailable: true });
  const audit = spawnSync("npm", ["audit", "--json"], { cwd: target, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  let parsed; try { parsed = JSON.parse(audit.stdout); } catch { throw Object.assign(new Error("npm audit returned no valid advisory snapshot; network or registry unavailable."), { unavailable: true }); }
  if (audit.error || parsed.error || parsed.auditReportVersion !== 2 || !parsed.metadata?.vulnerabilities) throw Object.assign(new Error("npm dependency-vulnerability analysis unavailable; inspect registry/network access."), { unavailable: true });
  const auditFile = path.join(output, "npm-audit.json"); fs.writeFileSync(auditFile, JSON.stringify(parsed, null, 2), { mode: 0o600 });
  report.artifacts.push({ path: auditFile, sha256: hash(fs.readFileSync(auditFile)) });
  report.advisory_status = parsed.metadata.vulnerabilities.total > 0 ? "FAILED" : "PASSED";
  report.advisory_snapshot = { retrieved_at: new Date().toISOString(), registry: "npm configured registry", audit_format_version: parsed.auditReportVersion, database_version: null, counts: parsed.metadata.vulnerabilities, exceptions: [] };
  report.status = report.findings.length || parsed.metadata.vulnerabilities.total > 0 ? "FAILED" : "PASSED";
} catch (error) { report.status = report.local_status === "FAILED" ? "FAILED" : error.unavailable ? "UNAVAILABLE" : "FAILED"; report.reason = String(error.message).slice(0, 3000); }
fs.writeFileSync(path.join(output, "security-reference.json"), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report)); process.exitCode = report.status === "PASSED" ? 0 : 1;
