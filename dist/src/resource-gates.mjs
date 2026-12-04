import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Project policy supplies budgets and assertions; these are coverage obligations,
// not universal performance targets or evidence that a workload is representative.
export const RESOURCE_PROFILES = {
  performance: { metrics: ["latency_p95_ms", "throughput_per_s", "error_rate"], risks: ["hot-path"], categories: ["positive", "overload", "recovery"] },
  connections: { metrics: ["unreleased_checkouts", "acquisition_timeouts", "pending_after_settle"], risks: ["pool"], categories: ["positive", "exception", "timeout", "cancellation", "recovery"] },
  memory: { metrics: ["retained_growth_bytes_per_cycle", "heap_after_settle_bytes"], risks: ["allocation", "cache", "pool"], categories: ["positive", "repeated-lifecycle", "failure", "recovery"] },
  "database-access": { metrics: ["queries_per_operation", "db_time_ms_per_operation"], risks: ["sql"], categories: ["positive", "scale", "negative"] },
  "database-contention": { metrics: ["lock_wait_p95_ms", "deadlocks", "transaction_p95_ms"], risks: ["sql", "migration"], categories: ["concurrent", "rollback", "recovery"] },
  resilience: { metrics: ["max_attempts", "max_inflight_operations", "pending_after_recovery", "duplicate_side_effects"], risks: ["async", "pool"], categories: ["timeout", "retry", "cancellation", "recovery", "idempotency"] },
  "cache-correctness": { metrics: ["stale_reads_after_invalidation", "cross_scope_hits"], risks: ["cache"], categories: ["invalidation", "expiry", "isolation", "concurrent"] },
  "concurrency-integrity": { metrics: ["lost_updates", "duplicate_side_effects"], risks: ["async", "sql"], categories: ["concurrent", "duplicate", "rollback"] },
  "migration-safety": { metrics: ["invariant_violations", "lock_wait_p95_ms"], risks: ["migration"], categories: ["upgrade", "compatibility", "rollback"] }
};
const patterns = {
  "hot-path": /hot.?path|benchmark|performance|throughput/i,
  pool: /\b(?:Pool|Hikari|DataSource|connection|acquire|release)\b/i,
  allocation: /\b(?:Buffer|ArrayBuffer|alloc|malloc|new\s+Array|stream|addEventListener|subscribe|setInterval)\b/i,
  cache: /\b(?:cache|Map|WeakMap|ConcurrentHashMap|redis|memcached)\b/i,
  sql: /\.sql\b|\b(?:SELECT|INSERT|UPDATE|DELETE|JdbcTemplate|queryForObject|createQuery|prisma|sequelize|typeorm|knex|mongoose|repository)\b/i,
  migration: /migration|flyway|liquibase|ALTER\s+TABLE/i,
  async: /\b(?:async|await|Promise|Executor|Thread|CompletableFuture|AbortController|retry|fetch|axios|queue)\b/
};
const id = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);
const text = value => typeof value === "string" && value.trim().length > 0 && value.length <= 512 && !/[\x00-\x1f]/.test(value);
const number = value => typeof value === "number" && Number.isFinite(value);
const scalar = value => typeof value === "boolean" || number(value) || text(value);
const owns = (object, key) => Object.hasOwn(object, key);
const requireValue = (condition, message) => { if (!condition) throw new Error(`Resource gate: ${message}`); };
const keys = (value, allowed, label) => requireValue(Object.keys(value).every(key => allowed.includes(key)), `${label} contains unknown fields.`);
const unique = (values, label) => requireValue(new Set(values).size === values.length, `${label} contains duplicates.`);

export function validateResourcePolicy(policy) {
  const setting = policy.resource_gates;
  if (setting !== undefined) {
    requireValue(setting && setting.version === 1 && Object.keys(setting).every(key => ["version", "require_profiles", "unknown_scope"].includes(key)), "resource_gates must declare version 1; disabling or unknown options are not supported.");
    const profiles = setting.require_profiles ?? [];
    requireValue(Array.isArray(profiles) && profiles.length <= 9 && profiles.every(name => owns(RESOURCE_PROFILES, name)), "invalid required profiles.");
    unique(profiles, "required profiles");
    if (setting.unknown_scope !== undefined) {
      const scope = setting.unknown_scope;
      requireValue(scope && Array.isArray(scope.profiles) && scope.profiles.length > 0 && scope.profiles.length <= 9 && scope.profiles.every(name => owns(RESOURCE_PROFILES, name)) && text(scope.rationale), "unknown_scope requires reviewed profiles and rationale.");
      keys(scope, ["profiles", "rationale"], "unknown scope"); unique(scope.profiles, "unknown scope profiles");
    }
  }
  for (const check of policy.checks) {
    if (!check.resource_contract && check.parser !== "resource") continue;
    const contract = check.resource_contract;
    requireValue(setting && check.parser === "resource" && contract?.version === 1 && owns(RESOURCE_PROFILES, contract.profile), "resource checks need an enabled policy, resource parser and versioned known profile.");
    requireValue(check.required === true && ["runtime", "release"].includes(check.tier), "resource checks must be required runtime/release checks.");
    keys(contract, ["version", "profile", "rationale", "workload", "metrics", "scenarios"], "contract");
    requireValue(text(contract.rationale), "a project-specific budget rationale is required.");
    const workload = contract.workload;
    requireValue(workload && ["min_duration_ms", "min_operations", "min_repetitions"].every(key => number(workload[key]) && workload[key] > 0), "positive workload minimums are required.");
    keys(workload, ["min_duration_ms", "min_operations", "min_repetitions"], "workload");
    requireValue(Number.isInteger(workload.min_operations) && Number.isInteger(workload.min_repetitions) && workload.min_duration_ms <= check.timeout_ms, "workload minimums must be executable within the check budget.");
    requireValue(Array.isArray(contract.metrics) && contract.metrics.length > 0 && contract.metrics.length <= 30, "1-30 metric budgets are required.");
    unique(contract.metrics.map(metric => metric.id), "metrics");
    for (const metric of RESOURCE_PROFILES[contract.profile].metrics) requireValue(contract.metrics.some(item => item.id === metric), `${contract.profile} needs metric ${metric}.`);
    for (const metric of contract.metrics) {
      keys(metric, ["id", "unit", "aggregate", "min_samples", "min", "max", "baseline_required", "max_regression_pct", "better"], "metric");
      requireValue(id(metric.id) && text(metric.unit) && ["mean", "min", "max", "last", "sum", "p50", "p95", "p99"].includes(metric.aggregate), "invalid metric definition.");
      requireValue(Number.isInteger(metric.min_samples) && metric.min_samples > 0 && metric.min_samples <= 10000, "metric min_samples must be 1-10000.");
      requireValue((owns(metric, "min") || owns(metric, "max")) && ["min", "max"].every(key => !owns(metric, key) || number(metric[key])), "finite metric min/max budget is required.");
      requireValue(!owns(metric, "min") || !owns(metric, "max") || metric.min <= metric.max, "metric bounds are reversed.");
      if (metric.baseline_required !== undefined) requireValue(typeof metric.baseline_required === "boolean", "baseline_required must be boolean.");
      if (metric.max_regression_pct !== undefined) requireValue(metric.baseline_required === true && number(metric.max_regression_pct) && metric.max_regression_pct >= 0 && ["lower", "higher"].includes(metric.better), "relative budgets require a baseline and improvement direction.");
    }
    requireValue(contract.metrics.reduce((sum, metric) => sum + metric.min_samples * (metric.baseline_required ? 2 : 1), 0) <= 20000, "sample minimums exceed the bounded evidence budget.");
    requireValue(Array.isArray(contract.scenarios) && contract.scenarios.length > 0 && contract.scenarios.length <= 50, "bounded scenario assertions are required.");
    unique(contract.scenarios.map(scenario => scenario.id), "scenarios");
    for (const category of RESOURCE_PROFILES[contract.profile].categories) requireValue(contract.scenarios.some(scenario => scenario.category === category), `${contract.profile} needs a ${category} scenario.`);
    for (const scenario of contract.scenarios) {
      keys(scenario, ["id", "category", "description", "expect"], "scenario");
      requireValue(id(scenario.id) && text(scenario.category) && text(scenario.description) && scenario.expect && typeof scenario.expect === "object" && !Array.isArray(scenario.expect), "invalid scenario definition.");
      const entries = Object.entries(scenario.expect);
      requireValue(entries.length > 0 && entries.length <= 20 && entries.every(([key, value]) => id(key) && scalar(value)), "scenario must pin 1-20 observable scalar expectations.");
    }
  }
}

export function verificationDiffBase(root, policy) {
  if (policy.impact_base) return [policy.impact_base];
  const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", timeout: 10000 });
  return head.status === 0 ? ["HEAD"] : [];
}

export function resourceSource(file) {
  return !/(^|\/)(?:docs?|tests?|__tests__|fixtures|node_modules|dist|build|coverage|\.ai|\.ai-agent-kit|\.git|\.agents|\.claude|\.codex|\.cursor|\.github|\.windsurf|\.cline)(\/|$)/i.test(file)
    && !/(?:\.test|\.spec)\.[^.]+$/i.test(file)
    && /\.(?:[cm]?[jt]sx?|java|kt|py|go|rs|cs|cpp|c|h|rb|php|swift|dart|scala|exs?|vue|svelte|wasm|sql|prisma|graphql|ya?ml|json|toml|xml)$/i.test(file);
}

export function assessResourceRequirements(root, policy, impact, intent = "") {
  if (!policy.resource_gates) return { status: "LEGACY_UNENFORCED", required_profiles: [], reasons: ["Pinned policy predates resource gates; enable version 1 through reviewed policy migration."] };
  const paths = impact.affected_paths.filter(resourceSource);
  const reasons = []; const risks = new Set();
  let unknown = impact.unknown && (paths.length > 0 || impact.changed_paths.length === 0);
  let bytes = 0;
  const base = verificationDiffBase(root, policy);
  for (const file of paths) {
    const absolute = path.resolve(root, file);
    try {
      requireValue(absolute.startsWith(`${path.resolve(root)}${path.sep}`), "scope escaped repository.");
      let body = "";
      if (fs.existsSync(absolute)) {
        const stat = fs.lstatSync(absolute);
        requireValue(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 128 * 1024 && bytes + stat.size <= 8 * 1024 * 1024, "source cannot be inspected within bounds.");
        body = fs.readFileSync(absolute, "utf8"); bytes += stat.size;
      }
      // Include deleted behavior, not only the remaining source.
      let deleted = "";
      for (const scope of base.length ? [base] : [[], ["--cached"]]) {
        const diff = spawnSync("git", ["diff", "--no-ext-diff", "--no-textconv", "--unified=0", ...scope, "--", file], { cwd: root, encoding: "utf8", timeout: 10000, maxBuffer: 256 * 1024 });
        if (diff.status !== 0 || diff.error) unknown = true;
        deleted += diff.stdout ?? "";
      }
      for (const [risk, expression] of Object.entries(patterns)) if (expression.test(`${file}\n${body}\n${deleted}`)) risks.add(risk);
    } catch { unknown = true; reasons.push(`Resource scope unavailable: ${file}`); }
  }
  const required = new Set(policy.resource_gates.require_profiles ?? []);
  const intentPatterns = {
    performance: /(?:benchmark|optimi[sz]|measure|improve|regression).{0,60}(?:performance|latency|throughput)|performance.{0,30}(?:benchmark|regression)/i,
    connections: /(?:fix|detect|check|test|investigate).{0,60}(?:connection|pool).{0,20}(?:leak|exhaust)/i,
    memory: /(?:fix|detect|check|test|investigate).{0,60}memory.{0,20}(?:leak|growth|retention)/i,
    "database-access": /(?:fix|detect|check|test|optimi[sz]|reduce).{0,60}(?:N\+1|excessive quer|database calls|queries per)/i,
    "database-contention": /(?:fix|detect|check|test|reduce).{0,60}(?:contention|deadlock|lock wait)/i
  };
  for (const [profile, pattern] of Object.entries(intentPatterns)) if (pattern.test(intent)) required.add(profile);
  for (const [name, profile] of Object.entries(RESOURCE_PROFILES)) if (profile.risks.some(risk => risks.has(risk))) required.add(name);
  if (unknown) {
    for (const name of policy.resource_gates.unknown_scope?.profiles ?? Object.keys(RESOURCE_PROFILES)) required.add(name);
    reasons.push(policy.resource_gates.unknown_scope ? "Production impact is unknown; use the pinned reviewed scope plus any detected risks." : "Production impact is unknown; require all resource profiles instead of silently skipping them.");
  }
  return { status: "ENFORCED", required_profiles: [...required].sort(), risks: [...risks].sort(), inspected_paths: paths, unknown, reasons };
}

function aggregate(samples, method) {
  if (method === "last") return samples.at(-1);
  if (method === "sum" || method === "mean") {
    const total = samples.reduce((a, b) => a + b, 0);
    return method === "mean" ? total / samples.length : total;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  if (method === "min") return sorted[0];
  if (method === "max") return sorted.at(-1);
  return sorted[Math.ceil(Number(method.slice(1)) / 100 * sorted.length) - 1];
}

export function evaluateResourceResult(contract, output) {
  requireValue(output?.schema_version === 1 && output.profile === contract.profile, "result profile/version mismatch.");
  const workload = output.workload;
  requireValue(workload && ["environment", "dataset", "description"].every(key => text(workload[key])), "observed workload identity is required.");
  requireValue(["duration_ms", "operations", "repetitions", "concurrency"].every(key => number(workload[key]) && workload[key] > 0), "invalid observed workload.");
  requireValue(["operations", "repetitions", "concurrency"].every(key => Number.isInteger(workload[key])), "workload counts must be integers.");
  const failures = [];
  for (const key of ["duration_ms", "operations", "repetitions"]) if (workload[key] < contract.workload[`min_${key}`]) failures.push(`Workload ${key} below pinned minimum.`);
  requireValue(Array.isArray(output.metrics) && output.metrics.length === contract.metrics.length, "missing or extra measurements.");
  unique(output.metrics.map(metric => metric.id), "observed metrics");
  requireValue(output.metrics.reduce((sum, metric) => sum + (metric.samples?.length ?? 0) + (metric.baseline_samples?.length ?? 0), 0) <= 20000, "raw samples exceed the bounded evidence budget.");
  if (contract.metrics.some(metric => metric.baseline_required)) {
    requireValue(output.baseline_workload && ["environment", "dataset", "description", "concurrency", "operations", "repetitions"].every(key => output.baseline_workload[key] === workload[key]), "baseline and candidate workload identities must match.");
  }
  const metrics = contract.metrics.map(definition => {
    const observed = output.metrics.find(metric => metric.id === definition.id);
    requireValue(observed && observed.unit === definition.unit, `missing metric or unit mismatch: ${definition.id}.`);
    const readSamples = samples => {
      requireValue(Array.isArray(samples) && samples.length >= definition.min_samples && samples.length <= 10000 && samples.every(number), `invalid or insufficient samples: ${definition.id}.`);
      const value = aggregate(samples, definition.aggregate);
      requireValue(number(value), `non-finite aggregate: ${definition.id}.`); return value;
    };
    const value = readSamples(observed.samples);
    const baseline = observed.baseline_samples === undefined ? null : readSamples(observed.baseline_samples);
    requireValue(!definition.baseline_required || baseline !== null, `baseline required: ${definition.id}.`);
    let passed = (!owns(definition, "min") || value >= definition.min) && (!owns(definition, "max") || value <= definition.max);
    let regression = null;
    if (definition.max_regression_pct !== undefined) {
      requireValue(baseline > 0, `relative comparison needs a positive baseline: ${definition.id}.`);
      regression = (definition.better === "lower" ? value - baseline : baseline - value) / baseline * 100;
      passed &&= regression <= definition.max_regression_pct;
    }
    if (!passed) failures.push(`Metric budget failed: ${definition.id}.`);
    return { id: definition.id, unit: definition.unit, aggregate: definition.aggregate, value, baseline, sample_count: observed.samples.length, samples: observed.samples, baseline_samples: observed.baseline_samples ?? null, delta: baseline === null ? null : value - baseline, regression_pct: regression, budget: { min: definition.min ?? null, max: definition.max ?? null, max_regression_pct: definition.max_regression_pct ?? null }, status: passed ? "PASSED" : "FAILED" };
  });
  requireValue(Array.isArray(output.scenarios) && output.scenarios.length === contract.scenarios.length, "missing or extra scenario results.");
  unique(output.scenarios.map(scenario => scenario.id), "observed scenarios");
  const scenarios = contract.scenarios.map(definition => {
    const result = output.scenarios.find(scenario => scenario.id === definition.id);
    requireValue(result?.observed && typeof result.observed === "object" && !Array.isArray(result.observed), `missing scenario observations: ${definition.id}.`);
    requireValue(Object.values(result.observed).every(scalar), `scenario observations must be scalar: ${definition.id}.`);
    const passed = Object.entries(definition.expect).every(([key, expected]) => owns(result.observed, key) && result.observed[key] === expected);
    if (!passed) failures.push(`Scenario assertion failed: ${definition.id}.`);
    return { id: definition.id, category: definition.category, expected: definition.expect, observed: Object.fromEntries(Object.keys(definition.expect).map(key => [key, result.observed[key] ?? null])), status: passed ? "PASSED" : "FAILED" };
  });
  return { status: failures.length ? "FAILED" : "PASSED", reason: failures.join(" ") || null, resource: { profile: contract.profile, workload, metrics, scenarios, limitations: ["Measurements come from the pinned executable; instrumentation correctness and representative workloads still require independent review."] } };
}

export function renderResourceEvidence(verification, { compact = false } = {}) {
  const gate = verification?.resource_gates;
  if (!gate) return "Resource checks: UNAVAILABLE";
  if (gate.status === "LEGACY_UNENFORCED") return "Resource checks: LEGACY_UNENFORCED — pinned policy needs reviewed migration.";
  const profiles = gate.profiles ?? [];
  const passed = profiles.filter(profile => profile.status === "PASSED").length;
  const summary = `Resource checks: ${passed}/${gate.required_profiles.length} required profiles passed${verification.tier === "fast" ? " (partial fast tier)" : ""}.`;
  if (compact) return summary;
  const lines = [summary];
  for (const profile of profiles) lines.push(`  - ${profile.profile}: ${profile.status}${profile.status === "MISSING" ? "; configure project measurements and scenarios before completion" : ""}`);
  for (const check of verification.checks ?? []) {
    if (!check.result?.resource) continue;
    const evidence = check.result.resource;
    lines.push(`${evidence.profile} evidence: ${check.status}; environment: ${evidence.workload.environment}; operations: ${evidence.workload.operations}; duration: ${evidence.workload.duration_ms} ms.`);
    for (const metric of evidence.metrics) lines.push(`  - ${metric.id}: ${metric.value} ${metric.unit}; baseline: ${metric.baseline ?? "not measured"}; budget: ${metric.budget.min ?? "no minimum"} to ${metric.budget.max ?? "no maximum"}; samples: ${metric.sample_count}; ${metric.status}.`);
    for (const scenario of evidence.scenarios) lines.push(`  - ${scenario.category}/${scenario.id}: ${scenario.status}; expected ${JSON.stringify(scenario.expected)}; observed ${JSON.stringify(scenario.observed)}.`);
    if (check.receipt_hash && verification.task_id) lines.push(`  - Receipt: .ai-agent-kit/runtime/executions/${verification.task_id}/${check.receipt_hash}.json`);
  }
  return lines.join("\n");
}
