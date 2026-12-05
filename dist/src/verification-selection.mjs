import { assessQualityRequirements } from "./quality-gates.mjs";
import { assessResourceRequirements, resourceSource, verificationDiffBase } from "./resource-gates.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { analyzeArchitecturePulse } from "./pulse.mjs";

export const VERIFICATION_TIERS = ["fast", "handoff", "runtime", "release"];
export const VERIFICATION_RISKS = ["sql", "migration", "async", "pool", "cache", "allocation", "hot-path", "ui", "security", "infrastructure"];
const riskPatterns = {
  sql: /\.sql$|\b(?:SELECT|INSERT|UPDATE|DELETE|JdbcTemplate|queryForObject|createQuery)\b/i,
  migration: /migration|flyway|liquibase|ALTER\s+TABLE/i,
  async: /\b(?:async|await|Promise|Executor|Thread|CompletableFuture|AbortController|setTimeout|setInterval)\b/,
  pool: /\b(?:Pool|Hikari|DataSource|connection|acquire|release)\b/i,
  cache: /\b(?:cache|Map|WeakMap|ConcurrentHashMap)\b/i,
  allocation: /\b(?:Buffer|ArrayBuffer|alloc|malloc|new\s+Array|collect|stream)\b/i,
  "hot-path": /hot.?path|benchmark|performance|throughput/i,
  ui: /\.(?:tsx|jsx|css|scss|html)$|\b(?:React|render|document|aria-)\b/,
  security: /auth|permission|credential|input|validat|secret|package-lock|pom\.xml/i,
  infrastructure: /Dockerfile|\.tf$|\.github\/|kubernetes|helm|deploy/i
};
function git(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0 || result.error) throw new Error("Git change evidence is unavailable.");
  return result.stdout;
}
function match(file, pattern) {
  const base = pattern.replace(/\/\*\*$/, "");
  if (base === file || file.startsWith(`${base}/`)) return true;
  const expression = pattern.split("**").map(part => part.split("*").map(s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*");
  return new RegExp(`^${expression}$`).test(file);
}
export function inspectVerificationImpact(root, policy) {
  const result = { changed_paths: [], affected_paths: [], risks: [], unknown: false, reasons: [], dependency_analysis: "NOT_NEEDED" };
  try {
    const base = verificationDiffBase(root, policy);
    const scopes = base.length ? [base] : [[], ["--cached"]];
    const changed = scopes.flatMap(scope => git(root, ["diff", "--no-renames", "--name-only", "-z", ...scope, "--", ".", ":(exclude).ai-agent-kit/**"]).split("\0"));
    const changedText = scopes.map(scope => git(root, ["diff", "--no-ext-diff", "--no-textconv", "--unified=0", ...scope, "--", ".", ":(exclude).ai-agent-kit/**"])).join("\n");
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0");
    result.changed_paths = [...new Set([...changed, ...untracked].filter(file => file && !/(^|\/)(node_modules|\.ai-agent-kit)(\/|$)/.test(file)))].sort();
    if (!result.changed_paths.length) { result.unknown = true; result.reasons.push("No changed surface against the configured base; widen instead of inferring no risk."); }
    if (result.changed_paths.length > 5000) throw new Error("Changed-surface evidence exceeds the file budget.");
    const affected = new Set(result.changed_paths);
    if (((policy.resource_gates || policy.quality_gates) && result.changed_paths.some(resourceSource) || policy.checks.some(check => check.triggers) && result.changed_paths.some(file => /\.(?:m?[jt]sx?|java|py|go|rs|cs)$/.test(file)))) {
      const pulse = analyzeArchitecturePulse({ target: root, configObject: { max_files: 5000, timeout_ms: 10000 } });
      result.dependency_analysis = pulse.analysis_status;
      if (pulse.analysis_status !== "COMPLETE" || pulse.coverage.unresolved_internal || pulse.coverage.ambiguous || pulse.coverage.parse_failed || pulse.inventory.counts.truncated || pulse.coverage.unsupported_in_scope) {
        result.unknown = true; result.reasons.push("Dependency coverage is incomplete; all configured risk obligations widen.");
      }
      let count;
      do { count = affected.size; for (const edge of pulse.graph.edges) if (affected.has(edge.to)) affected.add(edge.from); } while (count !== affected.size);
    }
    result.affected_paths = [...affected].sort();
    const risks = new Set(); let bytes = 0;
    for (const [risk, expression] of Object.entries(riskPatterns)) if (expression.test(changedText)) risks.add(risk);
    for (const file of result.affected_paths) {
      let content = "";
      const absolute = path.resolve(root, file);
      if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error("Changed path escaped target.");
      if (fs.existsSync(absolute)) {
        const stat = fs.lstatSync(absolute);
        if (stat.isSymbolicLink()) throw new Error("Impact evidence contains an unresolved symbolic link.");
        if (stat.isFile() && stat.size < 128 * 1024 && bytes + stat.size < 8 * 1024 * 1024) { content = fs.readFileSync(absolute, "utf8"); bytes += stat.size; }
        else if (stat.isFile()) { result.unknown = true; result.reasons.push(`Bounded content inspection unavailable: ${file}`); }
      }
      for (const [risk, expression] of Object.entries(riskPatterns)) if (expression.test(`${file}\n${content}`)) risks.add(risk);
    }
    result.risks = [...risks].sort();
  } catch (error) { result.unknown = true; result.reasons.push(error.message); }
  return result;
}
// Selection is subordinate to the pinned policy. No caller-provided changed-file list can narrow it.
export function selectVerificationChecks(root, policy, tier = "handoff", intent = "") {
  if (!VERIFICATION_TIERS.includes(tier)) throw new Error(`Verification tier must be ${VERIFICATION_TIERS.join(", ")}.`);
  const impact = inspectVerificationImpact(root, policy);
  const resources = assessResourceRequirements(root, policy, impact, intent);
  const quality = assessQualityRequirements(root, policy, impact);
  const selected = []; const excluded = [];
  for (const check of policy.checks) {
    const checkTier = check.tier ?? "handoff";
    const base = { id: check.id, tier: checkTier, required: check.required };
    if (tier === "fast" && !(checkTier === "fast" || (!check.tier && check.commit))) {
      excluded.push({ ...base, status: "DEFERRED", reason: `Required ${checkTier} obligation is outside the fast partial tier.` }); continue;
    }
    if (checkTier === "release" && tier !== "release" && !policy.release_required) {
      excluded.push({ ...base, status: "DEFERRED", reason: "Release/soak obligation runs at the explicit release gate; handoff does not claim release readiness." }); continue;
    }
    if (check.resource_contract && !check.triggers && !resources.required_profiles.includes(check.resource_contract.profile)) {
      excluded.push({ ...base, status: "NOT_APPLICABLE", reason: "No production resource risk or explicit profile requirement matched." }); continue;
    }
    if (check.configuration_contract && !quality.required_profiles.includes("configuration")) {
      excluded.push({ ...base, status: "NOT_APPLICABLE", reason: "No changed configuration consumer or setting requires this check." }); continue;
    }
    const triggers = check.triggers;
    const requiredResource = check.resource_contract && resources.required_profiles.includes(check.resource_contract.profile);
    if (triggers && !impact.unknown && !requiredResource && !check.configuration_contract) {
      const matchingPaths = impact.affected_paths.filter(file => triggers.paths?.some(pattern => match(file, pattern)));
      const matchingRisks = impact.risks.filter(risk => triggers.risks?.includes(risk));
      if (!matchingPaths.length && !matchingRisks.length) {
        excluded.push({ ...base, status: "NOT_APPLICABLE", reason: "No configured path/risk trigger matched actual changed surfaces or dependency impact.", evaluated_paths: impact.affected_paths.slice(0, 50), evaluated_path_count: impact.affected_paths.length, evaluated_risks: impact.risks }); continue;
      }
      selected.push({ ...base, reason: `Pinned trigger matched ${[...matchingPaths.slice(0, 5), ...matchingRisks].join(", ")}.` }); continue;
    }
    selected.push({ ...base, reason: triggers ? "Impact is unknown; conservatively include this risk obligation." : "Unconditional pinned project obligation." });
  }
  return { tier, impact, resources, quality, selected, excluded, partial: tier === "fast", release_scope: tier === "release" };
}
