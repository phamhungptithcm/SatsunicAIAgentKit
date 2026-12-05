import { deliveryDigest, readDeliveryFile, deliveryText } from "./delivery-evidence.mjs";
import { inspectQualitySource } from "./quality-source.mjs";
import { verifyWaivers } from "./pulse-policy.mjs";
import { redactSensitive } from "./action-gateway.mjs";

const need = (value, message) => { if (!value) throw new Error(`Quality gate: ${message}`); };
const object = value => value && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0 && value.length <= 1000 && !/[\x00-\x1f]/.test(value);
const scalar = value => typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) || text(value);
const exactKeys = (value, allowed) => need(object(value) && Object.keys(value).every(key => allowed.includes(key)), "unknown or invalid fields.");
const unique = values => need(new Set(values).size === values.length, "duplicate identifiers.");
export const CONFIG_CASES = ["valid", "missing", "empty", "malformed", "boundary", "precedence", "isolation", "redaction"];

export function validateQualityPolicy(policy) {
  const gates = policy.quality_gates;
  if (gates !== undefined) {
    exactKeys(gates, ["version", "python_command", "operational_keys", "waivers"]);
    need(gates.version === 1, "quality_gates must enable version 1.");
    if (gates.python_command !== undefined) need(text(gates.python_command), "invalid Python parser executable.");
    if (gates.operational_keys !== undefined) need(Array.isArray(gates.operational_keys) && gates.operational_keys.length <= 50 && gates.operational_keys.every(key => /^[A-Za-z_][\w]{0,80}$/.test(key)), "invalid operational setting names.");
    if (gates.waivers !== undefined) {
      need(Array.isArray(gates.waivers) && gates.waivers.length <= 100, "invalid waivers.");
      unique(gates.waivers.map(waiver => waiver.fingerprint));
      for (const waiver of gates.waivers) need(text(waiver.owner) && text(waiver.approved_by) && waiver.owner !== waiver.approved_by && text(waiver.reason) && /^[a-f0-9]{64}$/.test(waiver.fingerprint), "waiver needs independent approval, exact fingerprint and rationale; policy authority protects it.");
      need(verifyWaivers(gates.waivers).invalid.length === 0, "invalid or expired Pulse waiver.");
    }
  }
  for (const check of policy.checks) {
    if (check.parser !== "configuration" && !check.configuration_contract) continue;
    const c = check.configuration_contract;
    need(gates && check.parser === "configuration" && check.required && ["runtime", "release"].includes(check.tier), "configuration checks must be required runtime/release checks under enabled quality gates.");
    exactKeys(c, ["version", "scenarios"]); need(c.version === 1, "invalid configuration contract version.");
    need(Array.isArray(c.scenarios) && c.scenarios.length >= CONFIG_CASES.length && c.scenarios.length <= 100, "bounded configuration scenarios required.");
    unique(c.scenarios.map(s => s.id));
    for (const category of CONFIG_CASES) need(c.scenarios.some(s => s.category === category), `missing ${category} scenario.`);
    for (const s of c.scenarios) {
      exactKeys(s, ["id", "category", "description", "expect", "settings", "phase"]);
      need(/^[\w.-]{1,100}$/.test(s.id) && text(s.category) && text(s.description) && ["runtime", "build"].includes(s.phase), "invalid scenario identity/phase.");
      need(Array.isArray(s.settings) && s.settings.length > 0 && s.settings.length <= 50 && s.settings.every(key => /^[\w.-]{1,100}$/.test(key)), "scenario must identify setting names."); unique(s.settings);
      need(object(s.expect) && Object.keys(s.expect).length > 0 && Object.keys(s.expect).length <= 20 && Object.values(s.expect).every(scalar), "scenario requires scalar observations.");
      need(JSON.stringify(redactSensitive(s.expect)) === JSON.stringify(s.expect), "secret-like expectations are forbidden; assert redacted booleans/counts instead.");
    }
  }
}

export function assessQualityRequirements(root, policy, impact) {
  if (!policy.quality_gates) return { status: "LEGACY_UNENFORCED", required_profiles: [], reasons: ["Enable quality_gates version 1 through reviewed policy migration."] };
  const scan = inspectQualitySource(root, policy, impact);
  const required = [];
  if (scan.source_paths.length || impact.unknown && !impact.changed_paths.length) required.push("reuse");
  if (scan.config_paths.length || scan.findings.some(f => f.type !== "duplication" && f.type !== "structural-duplication") || scan.status !== "COMPLETE") required.push("configuration");
  if (scan.coverage_gaps.length && required.length) required.push("coverage-review");
  const waiverState = verifyWaivers(policy.quality_gates.waivers ?? []);
  const findings = scan.findings.map(finding => ({ ...finding, waiver: waiverState.valid.get(finding.fingerprint) ?? null }));
  return { status: "ENFORCED", required_profiles: required, scan: { ...scan, findings }, invalid_waivers: waiverState.invalid };
}

function sourceReference(root, reference) {
  exactKeys(reference, ["path", "sha256", "line", "symbol"]);
  need(text(reference.path) && /^[a-f0-9]{64}$/.test(reference.sha256) && Number.isInteger(reference.line) && reference.line > 0 && text(reference.symbol), "source reference needs path, hash, symbol and line.");
  need(!reference.path.startsWith(".ai-agent-kit/"), "reuse references must identify project source.");
  const content = readDeliveryFile(root, reference.path, 128 * 1024);
  need(content.sha256 === reference.sha256 && reference.line <= content.bytes.toString("utf8").split("\n").length, "source reference stale or line unavailable.");
  return reference;
}
export function inspectQualityEvidence(root, id, inputHash, assessment) {
  if (assessment.status !== "ENFORCED" || !assessment.required_profiles.length) return { status: "NOT_APPLICABLE", reasons: [], evidence_ref: null };
  const file = `.ai-agent-kit/runtime/quality/${id}.json`;
  try {
    need(assessment.scan.status === "COMPLETE", "source inspection incomplete; resolve the bounded scan failure.");
    const bytes = readDeliveryFile(root, file, 256 * 1024);
    const report = JSON.parse(bytes.bytes.toString("utf8"));
    exactKeys(report, ["schema_version", "task_id", "input_hash", "source_hash", "searched", "reuse", "settings", "findings", "coverage"]);
    need(report.schema_version === 1 && report.task_id === id && report.input_hash === inputHash && report.source_hash === assessment.scan.source_hash, "report belongs to a different task or candidate.");
    need(Array.isArray(report.searched) && report.searched.length > 0 && report.searched.length <= 200, "bounded search references required.");
    report.searched.forEach(ref => sourceReference(root, ref));
    need(Array.isArray(report.reuse) && report.reuse.length <= 200, "bounded reuse decisions required."); unique(report.reuse.map(item => item.path));
    for (const file of assessment.scan.source_paths) need(report.reuse.some(item => item.path === file), `missing reuse decision for ${file}.`);
    for (const item of report.reuse) {
      exactKeys(item, ["path", "decision", "reason", "candidates", "callers"]);
      need(text(item.path) && ["reuse", "extend", "new", "separate", "remove"].includes(item.decision), "invalid reuse decision.");
      deliveryText(item.reason, "reuse rationale", 1000);
      need(Array.isArray(item.candidates) && item.candidates.length <= 50 && Array.isArray(item.callers) && item.callers.length <= 50, "bounded candidate/caller references required.");
      if (["reuse", "extend"].includes(item.decision)) need(item.candidates.length > 0, "reuse requires an existing candidate reference.");
      [...item.candidates, ...item.callers].forEach(ref => sourceReference(root, ref));
    }
    need(Array.isArray(report.settings) && report.settings.length <= 100, "bounded setting inventory required."); unique(report.settings.map(item => item.name));
    for (const setting of report.settings) {
      exactKeys(setting, ["name", "path", "classification", "owner", "source", "required", "default", "type", "units", "validation", "precedence", "phase"]);
      need(/^[\w.-]{1,100}$/.test(setting.name) && text(setting.path) && ["deployment", "operational", "secret", "public-build", "constant"].includes(setting.classification) && ["runtime", "build"].includes(setting.phase) && typeof setting.required === "boolean", "invalid setting classification.");
      for (const key of ["owner", "source", "default", "type", "units", "validation", "precedence"]) deliveryText(setting[key], `setting ${key}`, 1000);
      if (setting.classification === "secret") need(setting.default === "REDACTED" || setting.default === "NONE", "secret defaults must be withheld.");
    }
    for (const file of assessment.scan.config_paths) need(report.settings.some(s => s.path === file), `missing configuration inventory for ${file}.`);
    need(Array.isArray(report.findings) && report.findings.length <= 2000, "finding dispositions required."); unique(report.findings.map(f => f.fingerprint));
    for (const finding of assessment.scan.findings) {
      const disposition = report.findings.find(item => item.fingerprint === finding.fingerprint);
      need(disposition && ["separate", "constant", "false-positive", "exception"].includes(disposition.disposition), "unresolved source finding.");
      deliveryText(disposition.reason, "finding rationale", 1000);
      if (finding.type === "duplication") need(finding.waiver, "exact duplication needs a pinned independently reviewed Pulse exception or a fix.");
      if (finding.type === "embedded-secret") need(disposition.disposition === "false-positive", "credential literal must be removed; only a reviewed false positive can remain.");
    }
    need(Array.isArray(report.coverage) && report.coverage.length <= 200, "coverage review required.");
    for (const gap of assessment.scan.coverage_gaps) need(report.coverage.some(item => item.path === gap.path && text(item.reason) && Array.isArray(item.references) && item.references.length && item.references.every(ref => sourceReference(root, ref))), "unresolved source/impact coverage gap.");
    need(!assessment.invalid_waivers.length, "invalid waiver.");
    return { status: "PASSED", evidence_ref: `file:${file}#${bytes.sha256}`, settings: report.settings, reasons: [], report_path: file, limitations: ["Search completeness and semantic decisions require authenticated independent review."] };
  } catch (error) { return { status: "BLOCKED", evidence_ref: null, report_path: file, reasons: [error.code === "ENOENT" ? `Missing current source reference or quality record. Prepare ${file} using .ai/guides/reuse-configuration.md.` : redactSensitive(error.message)] }; }
}

export function evaluateConfigurationResult(contract, output) {
  need(output?.schema_version === 1 && Array.isArray(output.scenarios) && output.scenarios.length === contract.scenarios.length, "missing configuration observations.");
  unique(output.scenarios.map(s => s.id));
  const scenarios = contract.scenarios.map(expected => {
    const actual = output.scenarios.find(s => s.id === expected.id);
    need(actual && object(actual.observed) && Object.keys(actual.observed).length <= 20 && Object.values(actual.observed).every(scalar), "invalid observed values.");
    need(JSON.stringify(redactSensitive(actual.observed)) === JSON.stringify(actual.observed), "secret-like observations cannot be stored.");
    const passed = actual.executed === true && actual.phase === expected.phase && Object.entries(expected.expect).every(([key, value]) => Object.hasOwn(actual.observed, key) && actual.observed[key] === value);
    return { id: expected.id, category: expected.category, settings: expected.settings, phase: actual.phase, expected: expected.expect, observed: actual.observed, status: passed ? "PASSED" : "FAILED" };
  });
  return { status: scenarios.every(s => s.status === "PASSED") ? "PASSED" : "FAILED", configuration: { scenarios }, reason: scenarios.some(s => s.status !== "PASSED") ? "Configuration scenario did not execute or failed its pinned assertion." : null };
}

export function configurationCoverage(evidence, checks) {
  const settings = (evidence.settings ?? []).filter(setting => setting.classification !== "constant");
  const scenarios = checks.filter(check => check.required && check.status === "PASSED").flatMap(check => check.result?.configuration?.scenarios ?? []);
  return settings.flatMap(setting => CONFIG_CASES.filter(category => !scenarios.some(s => s.status === "PASSED" && s.category === category && s.phase === setting.phase && s.settings.includes(setting.name))).map(category => `${setting.name}: missing ${category} ${setting.phase} evidence`));
}
export function renderQualityEvidence(verification) {
  const gate = verification?.quality_gates;
  if (!gate || gate.status === "LEGACY_UNENFORCED") return "Reuse/configuration checks: LEGACY_UNENFORCED — reviewed policy migration required.";
  if (!gate.required_profiles.length) return "Reuse/configuration checks: NOT_APPLICABLE to this change.";
  return [
    `Reuse/configuration checks: ${gate.evidence?.status ?? "NOT_RUN"}; required: ${gate.required_profiles.join(", ")}.`,
    `Source coverage: ${gate.scan.status}; inspected files: ${gate.scan.inspected_files}; findings: ${gate.scan.findings.length}; coverage gaps: ${gate.scan.coverage_gaps.length}.`,
    ...(gate.evidence?.reasons ?? []), ...(gate.configuration_blockers ?? []),
    `Review record: ${gate.evidence?.report_path ?? "missing"}; semantic decisions require authenticated independent review.`
  ].join("\n");
}
