import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { readDeliveryFile, deliveryDigest } from "./delivery-evidence.mjs";
import { sourceDuplicationFindings } from "./pulse-duplication.mjs";
import { classifyFindingChanges } from "./pulse-policy.mjs";

const generated = /(^|\/)(?:node_modules|vendor|dist|build|generated|coverage|\.git|\.ai|\.ai-agent-kit|\.venv|venv|__pycache__|\.agents|\.claude|\.codex|\.cursor|\.cline|\.windsurf)(\/|$)/;
const tests = /(^|\/)(?:tests?|__tests__|fixtures?|docs?)(\/|$)|(?:\.test|\.spec)\.[^.]+$|(^|\/)test_[^/]+\.py$/;
export const qualitySource = file => !generated.test(file) && !tests.test(file) && /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|cs|rb|php|swift|dart|c|cpp|h|sh|bash|vue|svelte)$/.test(file);
export const qualityConfig = file => !generated.test(file) && !tests.test(file) && (/(?:^|\/)(?:\.env(?:\.[\w.-]+)?|Dockerfile|[^/]*(?:settings|config|deploy|values)[^/]*)$/i.test(file) || /\.(?:ya?ml|toml|tf)$/.test(file));
const hash = value => deliveryDigest(value);
function git(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0 || r.error) throw new Error("Quality source Git evidence unavailable.");
  return r.stdout;
}
function read(root, file, base) {
  if (base) return git(root, ["show", `${base}:${file}`]);
  return readDeliveryFile(root, file, 128 * 1024).bytes.toString("utf8");
}
function literalFindings(sources, operationalKeys) {
  const findings = [], configPaths = new Set();
  const add = (entry, line, kind) => findings.push({ type: kind, fingerprint: hash({ type: kind, path: entry.path, line }), locations: [{ path: entry.path, line }], evidence_tier: "SOURCE_FALLBACK", title: kind === "embedded-secret" ? "Potential credential literal; value withheld" : "Deployment-sensitive literal or fallback requires review" });
  for (const entry of sources) {
    const lines = entry.source.split(/\r?\n/);
    if (qualityConfig(entry.path) || /\b(?:getenv|environ|process\.env|BaseSettings|load_dotenv|config|settings)\b/.test(entry.source)) configPaths.add(entry.path);
    lines.forEach((line, index) => {
      if (/^\s*(?:#|\/\/|\*)/.test(line)) return;
      // Match assignments and consumers, not every URL in a comment or string.
      const secretName = /(?:password|secret|token|api[_-]?key|private[_-]?key)/i;
      const envAssignment = /(?:^|\/)\.env(?:[./]|$)/.test(entry.path) && line.match(/^\s*(?:export\s+)?([\w]+)\s*=\s*(.+)$/);
      const secret = /\b[\w]*(?:password|secret|token|api[_-]?key|private[_-]?key)[\w]*["']?\s*[:=]\s*["'][^"'\r\n]+["']/i.test(line) || Boolean(envAssignment && secretName.test(envAssignment[1]) && !/^\$\{|^["']?\s*["']$/.test(envAssignment[2]));
      const sink = /\b(?:fetch|connect|create_engine|navigate|goto|requests\.(?:get|post|put|delete)|axios\.(?:get|post))\s*\(/.test(line);
      if (sink) configPaths.add(entry.path); // An indirect consumer still needs a settings inventory and review.
      const assignment = /\b[\w]*(?:url|host|endpoint|bucket|database|region|directory|path)[\w]*["']?\s*[:=]/i.test(line);
      const literal = /["'](?:https?:\/\/|postgres(?:ql)?:\/\/|mysql:\/\/|redis:\/\/|s3:\/\/|arn:|\/(?:var|home|Users|opt)\/|[A-Z]:\\)[^"']+["']/.test(line);
      const productionFallback = /(?:getenv|environ\.get|process\.env)/.test(line) && /["'][^"']*(?:prod|production)[^"']*["']/.test(line) && /,|\|\||\?\?/.test(line);
      const operational = operationalKeys.some(key => new RegExp(`\\b${key}\\b["']?\\s*[:=]\\s*\\d`).test(line));
      if (secret || (sink || assignment) && literal || productionFallback || operational) {
        configPaths.add(entry.path); add(entry, index + 1, secret ? "embedded-secret" : "configuration-literal");
      }
    });
  }
  return { findings, configPaths: [...configPaths].sort() };
}
function structuralFindings(sources, pythonCommand, root) {
  const blocks = [], gaps = [];
  const py = sources.filter(entry => entry.path.endsWith(".py"));
  if (py.length) {
    const result = spawnSync(pythonCommand, ["-I", fileURLToPath(new URL("./quality-python.py", import.meta.url))], { cwd: root, input: JSON.stringify(py), encoding: "utf8", timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
    let parsed = [];
    try { if (result.status === 0) parsed = JSON.parse(result.stdout); } catch { /* coverage reported below */ }
    for (const entry of py) {
      const item = parsed.find(item => item.path === entry.path);
      if (item?.status !== "PARSED") gaps.push({ path: entry.path, reason: "Python AST unavailable or grammar unsupported; inspect with the project interpreter." });
      else for (const fn of item.functions) blocks.push({ path: entry.path, line: fn.line, hash: fn.hash, tier: "AST_VERIFIED" });
    }
  }
  // JS/TS lexical candidates deliberately remain review signals, never AST claims.
  for (const entry of sources.filter(entry => /\.[cm]?[jt]sx?$/.test(entry.path))) {
    const tokens = [...entry.source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b[A-Za-z_$][\w$]*\b|\d+(?:\.\d+)?|[^\s]/g)].filter(match => !/^\/[/\*]/.test(match[0]));
    const words = new Set("return if else for while const let var function async await new throw try catch finally switch case true false null undefined this typeof import export from class extends yield".split(" "));
    const window = 45;
    for (let i = 0; i + window <= tokens.length; i += 5) {
      const names = new Map();
      const value = tokens.slice(i, i + window).map((token, n) => {
        const word = token[0];
        if (!/^[A-Za-z_$][\w$]*$/.test(word) || words.has(word) || tokens[i + n - 1]?.[0] === ".") return word;
        if (!names.has(word)) names.set(word, `v${names.size}`);
        return names.get(word);
      }).join(" ");
      blocks.push({ path: entry.path, line: entry.source.slice(0, tokens[i].index).split("\n").length, hash: hash(value), tier: "SOURCE_FALLBACK" });
      if (blocks.length > 20000) throw new Error("Structural duplication budget exceeded.");
    }
  }
  for (const entry of sources.filter(entry => qualitySource(entry.path) && !/\.(?:py|[cm]?[jt]sx?)$/.test(entry.path))) gaps.push({ path: entry.path, reason: "Structural parser unsupported; bounded source review required." });
  const seen = new Map(), findings = new Map();
  for (const block of blocks) {
    const previous = seen.get(block.hash) ?? [];
    for (const old of previous) {
      if (old.path === block.path && Math.abs(old.line - block.line) < 6) continue;
      const locations = [{ path: old.path, line: old.line }, { path: block.path, line: block.line }];
      const fingerprint = hash({ type: "structural-duplication", hash: block.hash, locations });
      findings.set(fingerprint, { type: "structural-duplication", fingerprint, locations, evidence_tier: block.tier, title: "Structurally similar code; shared semantics require independent review" });
      if (findings.size > 2000) throw new Error("Structural findings budget exceeded.");
    }
    if (previous.length < 50) previous.push(block); else throw new Error("Repeated structural block exceeds evidence budget.");
    seen.set(block.hash, previous);
  }
  return { findings: [...findings.values()], gaps };
}
export function inspectQualitySource(root, policy, impact) {
  const changed = impact.changed_paths.filter(file => qualitySource(file) || qualityConfig(file));
  const result = { version: 1, status: "COMPLETE", changed_paths: changed, source_paths: changed.filter(qualitySource), config_paths: [], findings: [], legacy_findings: [], coverage_gaps: [], inspected_files: 0, cache: "NOT_USED" };
  if (!changed.length && !impact.unknown) return result;
  try {
    let base = policy.impact_base;
    if (!base) {
      const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", timeout: 10000 });
      if (head.status === 0) base = head.stdout.trim();
    }
    if (base) base = git(root, ["rev-parse", "--verify", `${base}^{commit}`]).trim();
    const currentPaths = [...new Set(git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]).split("\0").filter(file => file && (qualitySource(file) || qualityConfig(file))))].sort();
    const previousPaths = base ? git(root, ["ls-tree", "-r", "--name-only", "-z", base]).split("\0").filter(file => file && (qualitySource(file) || qualityConfig(file))) : [];
    if (currentPaths.length + previousPaths.length > 3000) throw new Error("Quality scan exceeds 3000 file budget; narrow reviewed component scope.");
    let bytes = 0;
    const gather = (files, commit) => files.flatMap(file => {
      if (!commit && !fs.existsSync(path.join(root, file))) return [];
      const source = read(root, file, commit); bytes += Buffer.byteLength(source);
      if (Buffer.byteLength(source) > 128 * 1024 || bytes > 8 * 1024 * 1024) throw new Error("Quality source exceeds bounded byte budget.");
      return [{ path: file, source }];
    });
    const current = gather(currentPaths), previous = gather(previousPaths, base);
    for (const file of git(root, ["diff", "--cached", "--name-only", "-z"]).split("\0").filter(file => file && (qualitySource(file) || qualityConfig(file)))) {
      const currentEntry = current.find(entry => entry.path === file);
      const staged = spawnSync("git", ["show", `:${file}`], { cwd: root, encoding: "utf8", timeout: 10000, maxBuffer: 128 * 1024 });
      if (staged.status === 0 && (!currentEntry || staged.stdout !== currentEntry.source)) throw new Error("Staged and working source differ; reconcile them or verify an isolated staged candidate.");
      if (staged.status !== 0 && currentEntry) throw new Error("Staged deletion differs from working source; reconcile the candidate.");
      if (staged.error) throw new Error("Staged quality source unavailable.");
    }
    const analyze = sources => {
      const literals = literalFindings(sources, policy.quality_gates.operational_keys ?? []);
      const structure = structuralFindings(sources.filter(entry => qualitySource(entry.path)), policy.quality_gates.python_command ?? [".venv/bin/python", "venv/bin/python", ".venv/Scripts/python.exe"].map(file => path.join(root, file)).find(file => fs.existsSync(file)) ?? (process.platform === "win32" ? "python" : "python3"), root);
      return { findings: [...sourceDuplicationFindings(sources.filter(entry => qualitySource(entry.path))), ...structure.findings, ...literals.findings], configPaths: literals.configPaths, gaps: structure.gaps };
    };
    const before = analyze(previous), after = analyze(current);
    const diff = classifyFindingChanges({ snapshot: { finding_catalog: before.findings } }, { finding_catalog: after.findings });
    const touched = finding => finding.locations.some(location => impact.affected_paths.includes(location.path));
    result.findings = [...diff.new, ...diff.updated, ...diff.unchanged.filter(touched)];
    result.legacy_findings = diff.unchanged.filter(finding => !touched(finding));
    result.config_paths = [...new Set([...after.configPaths, ...before.configPaths].filter(file => impact.affected_paths.includes(file)))];
    result.coverage_gaps = after.gaps.filter(gap => impact.affected_paths.includes(gap.path));
    result.inspected_files = current.length;
    if (impact.unknown) result.coverage_gaps.push({ path: null, reason: "Dependency impact is incomplete; inspect affected callers and configuration consumers." });
    result.source_hash = hash({ version: 1, baseline: base ?? null, sources: current.map(entry => [entry.path, hash(entry.source)]), findings: after.findings.map(f => f.fingerprint), coverage: result.coverage_gaps });
  } catch (error) { result.status = "BLOCKED"; result.coverage_gaps.push({ path: null, reason: error.message }); }
  return result;
}
