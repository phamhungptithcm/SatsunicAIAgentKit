// Real Python/Chromium consumer harness. This is not live-provider assurance.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { fixture, write, qualityRecord, configurationContract, signedReview } from "../../test/helpers/quality-fixture.mjs";
import { runVerification, assertVerifiedCompletion, parseVerificationResult } from "../../src/verification.mjs";
import { deliveryInput } from "../../src/delivery-evidence.mjs";

const python = process.env.AAK_QUALITY_PYTHON;
assert.ok(python && fs.existsSync(python), "AAK_QUALITY_PYTHON must select an existing pytest-playwright environment.");
process.env.PYTHONDONTWRITEBYTECODE = "1";
const output = path.resolve(process.env.AAK_REFERENCE_OUTPUT ?? ".ai-agent-kit/harness/reuse-configuration");
fs.mkdirSync(output, { recursive: true });
const c = configurationContract(); c.scenarios.forEach(s => s.settings = ["SERVICE_URL", "TIMEOUT_MS", "API_TOKEN"]);
const { root } = fixture(null, { setup(root, policy) {
  write(root, ".gitignore", fs.readFileSync(path.join(root, ".gitignore"), "utf8") + ".pytest_cache/\n");
  policy.quality_gates.python_command = python;
  write(root, "tests/probe.py", fs.readFileSync("test/reference-quality/probe.py", "utf8").replace("from settings import", "import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parents[1]))\nfrom settings import"));
  fs.copyFileSync("test/reference-quality/test_browser.py", path.join(root, "tests/test_browser.py"));
  policy.checks.push({ id: "configuration", kind: "test", command: python, args: ["tests/probe.py"], parser: "configuration", required: true, commit: false, tier: "runtime", timeout_ms: 30000, tool_version: "fixture-python", configuration_contract: c });
  policy.checks.push({ id: "browser", kind: "test", command: python, args: ["-m", "pytest", "-q", "tests/test_browser.py", "--tracing=retain-on-failure", "--output=.ai-agent-kit/browser-artifacts"], parser: "pytest", required: true, commit: false, tier: "runtime", timeout_ms: 30000, tool_version: "fixture-pytest-playwright" });
} });
// The probe imports the real changed loader through the fixture's test directory.
fs.copyFileSync("test/reference-quality/settings.py", path.join(root, "settings.py"));
const settings = ["SERVICE_URL", "TIMEOUT_MS", "API_TOKEN"].map(name => ({ name, path: "settings.py", classification: name === "API_TOKEN" ? "secret" : name === "TIMEOUT_MS" ? "operational" : "deployment", owner: "Fixture application maintainer", source: "Existing loader with file and environment precedence", required: name !== "TIMEOUT_MS", default: name === "TIMEOUT_MS" ? "1000" : "NONE", type: name === "TIMEOUT_MS" ? "integer" : "string", units: name === "TIMEOUT_MS" ? "milliseconds" : "not applicable", validation: "Validate before downstream request; reject invalid values without printing values", precedence: "Environment over file over deliberate default", phase: "runtime" }));
qualityRecord(root, { settings });
const started = Date.now(); const pass = runVerification({ target: root, id: "QUALITY" });
fs.writeFileSync(path.join(output, "positive.json"), JSON.stringify(pass, null, 2));
assert.equal(pass.execution_status, "PASSED", JSON.stringify(pass.blockers));
signedReview(root, pass); assert.equal(assertVerifiedCompletion({ target: root, id: "QUALITY" }).status, "PASSED");
const candidate = deliveryInput(root, "QUALITY");
write(root, "app.py", "def total(left, right):\n    return left - right\n");
qualityRecord(root, { settings }); const failed = runVerification({ target: root, id: "QUALITY" });
assert.equal(failed.checks.find(c => c.id === "browser").status, "FAILED");
assert.throws(() => assertVerifiedCompletion({ target: root, id: "QUALITY" }));
fs.writeFileSync(path.join(output, "negative.json"), JSON.stringify(failed, null, 2));
const missingDir = fs.mkdtempSync(path.join(os.tmpdir(), "aak-no-browser-"));
const absent = spawnSync(python, ["-m", "pytest", "-q", "tests/test_browser.py"], { cwd: root, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: missingDir }, encoding: "utf8", timeout: 30000 });
assert.notEqual(absent.status, 0); assert.match(absent.stdout + absent.stderr, /Executable doesn't exist|playwright install/);
assert.equal(parseVerificationResult(root, { parser: "pytest" }, absent).status, "FAILED");
fs.copyFileSync("test/reference-quality/cancel_browser.py", path.join(root, "tests/cancel_browser.py"));
const cancellation = spawn(python, ["tests/cancel_browser.py"], {cwd:root,env:process.env,stdio:["ignore","pipe","pipe"]});
let cancellationError = ""; cancellation.stderr.on("data", chunk => cancellationError += chunk);
const finished = new Promise((resolve,reject) => {cancellation.once("error",reject);cancellation.once("close",resolve);});
const cancellationFile = path.join(root, ".ai-agent-kit/cancellation.json");
const deadline = Date.now()+20000;
while (!fs.existsSync(cancellationFile) && Date.now()<deadline && cancellation.exitCode === null) await new Promise(resolve=>setTimeout(resolve,100));
if (!fs.existsSync(cancellationFile)) {cancellation.kill("SIGTERM"); throw new Error(`Browser cancellation fixture did not start: ${cancellationError}`);}
cancellation.kill("SIGTERM");
const killDeadline = setTimeout(()=>cancellation.kill("SIGKILL"),10000);
const cancelledCode = await finished; clearTimeout(killDeadline);
assert.equal(cancelledCode,130,cancellationError);
const cleanup = JSON.parse(fs.readFileSync(cancellationFile));
assert.equal(cleanup.closed,true); assert.equal(cleanup.service_stopped,true);
let driverAlive = true;
try {process.kill(cleanup.driver_pid,0);} catch(error) {if(error.code === "ESRCH") driverAlive=false; else throw error;}
assert.equal(driverAlive,false,"Playwright driver must exit after cancellation");
const result = { status: "PASSED", evidence_class: "REAL_PYTHON_CHROMIUM_LOOPBACK", fixture: root, positive_candidate: candidate, elapsed_ms: Date.now() - started, configuration_scenarios: pass.checks.find(c => c.id === "configuration").result.configuration.scenarios, browser_positive: pass.checks.find(c => c.id === "browser").result, browser_negative: failed.checks.find(c => c.id === "browser").status, missing_browser: "REJECTED", cancellation: {exit_code:cancelledCode, browser_closed:cleanup.closed, service_stopped:cleanup.service_stopped, driver_exited:!driverAlive}, limitations: ["Synthetic deployments and reviewer identities; no production services or remote model evaluated."] };
fs.writeFileSync(path.join(output, "reuse-configuration-reference.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
