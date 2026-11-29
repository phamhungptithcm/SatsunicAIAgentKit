import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { referenceService } from "../../test/reference-node/service.mjs";

const sourceFiles = [fileURLToPath(import.meta.url), fileURLToPath(new URL("../../test/reference-node/service.mjs", import.meta.url))];
const sourceIdentity = () => sourceFiles.map(file => ({ path: path.basename(file), sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") }));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))];
export async function measureNodeReference(seed = "none") {
  const { server, metrics, clear } = referenceService({ seed });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${server.address().port}`; const headers = { "x-reference-user": "local-fixture" };
  const histogram = monitorEventLoopDelay({ resolution: 10 }); histogram.enable();
  const durations = []; const windows = []; let errors = 0; let succeeded = 0;
  const memoryBefore = process.memoryUsage(); const cpuBefore = process.cpuUsage();
  try {
    const denied = await fetch(`${base}/work?id=denied`); await denied.arrayBuffer();
    const invalid = await fetch(`${base}/work?id=%27`, { headers }); await invalid.arrayBuffer();
    for (let i = 0; i < 12; i++) { const r = await fetch(`${base}/work?id=warm-${i}`, { headers }); await r.arrayBuffer(); }
    const priorCount = metrics().count;
    for (let repetition = 0; repetition < 3; repetition++) {
      const start = performance.now();
      for (let group = 0; group < 25; group++) await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
        const begin = performance.now(); const response = await fetch(`${base}/work?id=${repetition}-${group}-${lane}`, { headers });
        await response.arrayBuffer(); durations.push(performance.now() - begin); if (response.status === 200) succeeded++; else errors++;
      }));
      windows.push({ repetition, elapsed_ms: performance.now() - start, requests: 100 });
    }
    const workloadCount = metrics().count - priorCount;
    const saturation = await Promise.all(Array.from({ length: 30 }, async (_, i) => { const r = await fetch(`${base}/slow?id=saturation-${i}`, { headers }); await r.arrayBuffer(); return r.status; }));
    const controller = new AbortController();
    const cancelled = fetch(`${base}/slow?id=cancelled`, { headers, signal: controller.signal }).catch(() => null);
    await sleep(25); controller.abort(); await cancelled; await sleep(150);
    global.gc?.();
    const memoryAfter = process.memoryUsage(); const observed = metrics();
    const violations = [];
    if (denied.status !== 403 || invalid.status !== 400) violations.push("authorization-input-contract");
    if (errors || workloadCount !== succeeded) violations.push("concurrent-counter-invariant");
    if (observed.active !== 0 || observed.pending !== 0) violations.push("cancelled-resource-cleanup");
    if (observed.peak_active > 4 || !saturation.includes(503)) violations.push("bounded-pool-saturation");
    if (observed.retained_cache_entries > 32) violations.push("retained-cache-bound");
    const elapsed = windows.reduce((sum, w) => sum + w.elapsed_ms, 0);
    return { schema_version: 1, status: violations.length ? "FAILED" : "PASSED", seed, sources: sourceIdentity(), evidence_level: "LOCAL_EXECUTED_REFERENCE", workload: { warmup: 12, repetitions: 3, measured_requests: 300, concurrency: 4, saturation_requests: 30, cancellation_requests: 1, network: "isolated localhost ephemeral port", gc: global.gc ? "explicit post-workload" : "runtime-managed; growth is a signal, not proof of a leak" }, environment: { node: process.version, platform: process.platform, arch: process.arch, cpu_model: os.cpus()[0]?.model, logical_cpus: os.cpus().length, memory_limit: "host; no imposed container limit" }, latency: { p50_ms: percentile(durations, 0.50), p95_ms: percentile(durations, 0.95), p99_ms: percentile(durations, 0.99) }, throughput_rps: succeeded / (elapsed / 1000), error_rate: errors / 300, windows, resources: { ...observed, heap_before: memoryBefore.heapUsed, heap_after: memoryAfter.heapUsed, rss_bytes: memoryAfter.rss, cpu_us: process.cpuUsage(cpuBefore), event_loop_p99_ms: histogram.percentile(99) / 1e6 }, violations };
  } finally { histogram.disable(); clear(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
export function parseNodeReferenceProcess(result) {
  if (result.error || result.signal) throw Object.assign(new Error(`Reference workload process failed: ${result.error?.message ?? result.signal}`), { unavailable: result.error?.code === "ENOENT" });
  let report;
  try { report = JSON.parse(result.stdout); }
  catch { throw new Error(`Reference workload emitted invalid JSON (exit ${result.status}): ${String(result.stderr ?? "").slice(-2000)}`); }
  if (report.status === "UNAVAILABLE") throw Object.assign(new Error(report.reason ?? "Reference workload environment is unavailable."), { unavailable: true });
  if (!["PASSED", "FAILED"].includes(report.status) || !Array.isArray(report.violations) || report.status === "PASSED" && result.status !== 0) throw new Error("Reference workload returned inconsistent process/report status.");
  return report;
}
export function runNodeRegressions() {
  const invoke = seed => {
    const result = spawnSync(process.execPath, ["--expose-gc", fileURLToPath(import.meta.url), "--seed", seed], { encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
    return parseNodeReferenceProcess(result);
  };
  const baseline = invoke("none"); assert.equal(baseline.status, "PASSED", JSON.stringify(baseline));
  const results = ["latency", "retention", "race", "authorization", "cleanup"].map(seed => {
    const result = invoke(seed);
    if (seed === "latency" && result.latency.p95_ms > baseline.latency.p95_ms * 2 + 10) result.violations.push("latency-regression");
    assert.ok(result.violations.length, `Seed ${seed} was not caught`);
    return { seed, detected: true, violations: result.violations, latency: result.latency, throughput_rps: result.throughput_rps, resources: result.resources };
  });
  return { schema_version: 1, status: "PASSED", adapter: "node-http-resource-v1", evidence_level: "LOCAL_EXECUTED_REFERENCE", baseline, seeded_regressions: results, tolerance: { p95_ratio: 2, p95_noise_ms: 10 }, limitations: ["Purpose-built reference workload; not a production capacity claim.", "Retained cache ownership is checked directly; heap delta alone does not establish a leak."] };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let report;
  try { report = process.argv.includes("--regressions") ? runNodeRegressions() : await measureNodeReference(process.argv.includes("--seed") ? process.argv[process.argv.indexOf("--seed") + 1] : "none"); }
  catch (error) { report = { schema_version: 1, status: error.unavailable || ["EPERM", "EACCES", "EADDRNOTAVAIL"].includes(error.code) ? "UNAVAILABLE" : "FAILED", adapter: "node-http-resource-v1", reason: String(error.message).slice(0, 3000), sources: sourceIdentity() }; }
  const output = process.env.AAK_REFERENCE_OUTPUT;
  if (output) { fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, "node-reference.json"), JSON.stringify(report, null, 2)); }
  console.log(JSON.stringify(report)); process.exitCode = report.status === "PASSED" ? 0 : 1;
}
