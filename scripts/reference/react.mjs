import { referenceInputs } from "./evidence.mjs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = path.join(repo, "test/reference-react");
const output = path.resolve(process.env.AAK_REFERENCE_OUTPUT ?? path.join(repo, ".ai-agent-kit/reference/react"));
fs.mkdirSync(output, { recursive: true, mode: 0o700 });
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "aak-react-reference-"));
let browser; let server;
const report = { schema_version: 1, adapter_sha256: crypto.createHash("sha256").update(fs.readFileSync(fileURLToPath(import.meta.url))).digest("hex"), status: "UNAVAILABLE", adapter: "react-typescript-browser-v1", evidence_level: "LOCAL_EXECUTED_REFERENCE", tools: {}, commands: [], artifacts: [], checks: [], limitations: ["Automated accessibility checks do not certify accessibility or replace subjective design review.", "Screenshots record rendered states; no approved visual baseline has been supplied, so visual-diff approval remains unavailable."] };
function command(name, args) {
  const start = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: temporary, encoding: "utf8", timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
  report.commands.push({ name, executable: process.execPath, args, elapsed_ms: Date.now() - start, exit_code: r.status, stdout_sha256: crypto.createHash("sha256").update(r.stdout ?? "").digest("hex"), stderr_sha256: crypto.createHash("sha256").update(r.stderr ?? "").digest("hex") });
  assert.equal(r.status, 0, `${name}: ${r.stderr || r.stdout}`);
}
try {
  report.inputs = referenceInputs(fixture);
  const modules = path.join(fixture, "node_modules");
  if (!fs.existsSync(path.join(modules, "playwright/index.mjs"))) throw Object.assign(new Error("Run npm ci --prefix test/reference-react; install Chromium with that Playwright version or set AAK_CHROMIUM_EXECUTABLE."), { unavailable: true });
  fs.cpSync(fixture, temporary, { recursive: true, filter: source => !source.includes(`${path.sep}node_modules`) });
  fs.symlinkSync(modules, path.join(temporary, "node_modules"), "dir");
  const { chromium } = await import(pathToFileURL(path.join(modules, "playwright/index.mjs")));
  const { default: AxeBuilder } = await import(pathToFileURL(path.join(modules, "@axe-core/playwright/dist/index.mjs")));
  const executablePath = process.env.AAK_CHROMIUM_EXECUTABLE ?? (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  if (!fs.existsSync(executablePath)) throw Object.assign(new Error("Chromium is unavailable: run npx --prefix test/reference-react playwright install chromium or configure AAK_CHROMIUM_EXECUTABLE."), { unavailable: true });
  for (const name of ["typescript", "vite", "react", "playwright", "axe-core"]) report.tools[name] = JSON.parse(fs.readFileSync(path.join(modules, name, "package.json"))).version;
  report.tools.node = process.version;
  command("semantic TypeScript checking", [path.join(modules, "typescript/bin/tsc"), "--noEmit"]);
  command("production bundle", [path.join(modules, "vite/bin/vite.js"), "build"]);
  const dist = path.join(temporary, "dist");
  server = http.createServer((req, res) => {
    const relative = new URL(req.url, "http://localhost").pathname;
    const file = path.join(dist, relative === "/" ? "index.html" : relative);
    if (!file.startsWith(`${dist}${path.sep}`) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.setHeader("content-type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, executablePath }); report.tools.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto(url); await page.getByText("No tasks yet.").waitFor();
  await page.keyboard.press("Tab"); assert.equal(await page.locator("#title").evaluate(element => element === document.activeElement), true);
  await page.keyboard.type("Verify keyboard flow"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Adding…" }).waitFor();
  await page.getByRole("listitem").filter({ hasText: "Verify keyboard flow" }).waitFor();
  assert.equal(await page.locator("#title").evaluate(element => element === document.activeElement), true);
  report.checks.push("empty, loading, successful save, keyboard submit and restored focus");
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    assert.deepEqual(axe.violations, [], JSON.stringify(axe.violations));
    const file = path.join(output, `react-${width}.png`); await page.screenshot({ path: file, fullPage: true });
    report.artifacts.push({ path: file, sha256: crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"), viewport: { width, height: 800 }, axe_violations: axe.violations.length });
  }
  await page.goto(`${url}/?mode=error`); await page.getByLabel("Task title").fill("Retain failed request"); await page.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("alert").waitFor(); assert.equal(await page.getByLabel("Task title").inputValue(), "Retain failed request");
  await page.goto(`${url}/?mode=readonly`); await page.getByText("Read-only access.", { exact: false }).waitFor(); assert.equal(await page.getByLabel("Task title").isDisabled(), true);
  report.checks.push("error preserves input; permission state disables mutation; responsive no horizontal overflow; axe WCAG A/AA");
  // Inject an actual broken rendered control and verify the real accessibility engine rejects it.
  await page.evaluate(() => { const button = document.createElement("button"); button.style.cssText = "width:40px;height:40px"; document.querySelector("main").append(button); });
  const seeded = await new AxeBuilder({ page }).analyze();
  assert.ok(seeded.violations.some(v => v.id === "button-name"));
  report.seeded_regressions = [{ seed: "unlabelled rendered button", detected: true, rule: "button-name" }];
  assert.deepEqual(errors, []); report.status = "PASSED";
} catch (error) { report.status = error.unavailable ? "UNAVAILABLE" : "FAILED"; report.reason = String(error.stack ?? error.message).slice(0, 4000); }
finally { await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } fs.rmSync(temporary, { recursive: true, force: true }); }
fs.writeFileSync(path.join(output, "react-reference.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report)); process.exitCode = report.status === "PASSED" ? 0 : 1;
