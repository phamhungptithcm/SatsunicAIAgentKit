import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { commandInvocation } from "../src/command.mjs";

const workspace = process.cwd();
const sourceControl = process.env.AAK_TEST_SOURCE_CONTROL ?? "git";
if (!["git", "svn"].includes(sourceControl)) throw new Error("Unsupported fixture source control");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "aak-manual-npm-update-"));
const PACKAGE = "@hunpeolabs/ai-agent-kit";
const manifest = JSON.parse(fs.readFileSync(path.join(workspace, "package.json")));
const oldVersion = "2.0.0", newVersion = "2.1.0"; // Synthetic archives; never published.
const mission = ".ai/core/mission.md";
let visibleVersion = oldVersion;
const archives = new Map(), versions = {};
let registry;
const results = [];
const startAt = process.argv.length === 2 ? 1 : process.argv.length === 4 && process.argv[2] === "--from" && /^M0[1-7]$/.test(process.argv[3]) ? Number(process.argv[3].slice(1)) : NaN;
if (!Number.isInteger(startAt)) throw new Error("Use --from M01 through M07 for a scoped rerun; CI runs every scenario.");
const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const write = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };
const installed = root => JSON.parse(read(root, ".ai-agent-kit/installation.json"));
const packaged = root => JSON.parse(read(root, `node_modules/${PACKAGE}/package.json`));
const cli = root => path.join(root, "node_modules", PACKAGE, "dist/bin/ai-agent-kit.mjs");

async function run(command, args, cwd, expected = 0) {
  const invocation = commandInvocation(command, args, { cwd });
  const env = { ...process.env, npm_config_cache: path.join(temporary, "cache"), npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false", npm_config_foreground_scripts: "false", npm_config_ignore_scripts: "false" };
  const output = await new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error(`Timed out: ${command} ${args[0]}`)); }, 240000);
    child.stdout.on("data", data => { stdout += data; }); child.stderr.on("data", data => { stderr += data; });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
  assert.equal(output.code, expected, `${command} ${args.join(" ")}\n${output.stdout.slice(-6000)}\n${output.stderr.slice(-6000)}`);
  return output;
}

async function fixture(name, spec = "^2.0.0") {
  console.log(`RUN ${name}`);
  visibleVersion = oldVersion;
  const root = path.join(temporary, name); fs.mkdirSync(root);
  if (sourceControl === "git") await run("git", ["init", "-q"], root);
  else fs.mkdirSync(path.join(root, ".svn"));
  // Cold dependency installation is covered by smoke-packed. Reuse this
  // platform's dependencies here instead of compiling SQLite seven times on
  // runtimes without a prebuilt binary. The kit itself is still installed and
  // updated by real npm commands through the isolated fixture registry.
  fs.cpSync(path.join(workspace, "node_modules"), path.join(root, "node_modules"), { recursive: true });
  write(root, "package.json", JSON.stringify({ name: name.toLowerCase(), private: true }));
  write(root, ".npmrc", `@hunpeolabs:registry=${registry}\n`);
  write(root, "app.mjs", "// User application.\n");
  await run("npm", ["install", "--save-dev", "--foreground-scripts", ...(spec === oldVersion ? ["--save-exact"] : []), `${PACKAGE}@${spec}`], root);
  assert.equal(installed(root).version, oldVersion);
  write(root, mission, read(root, mission) + "\nLocal team convention.\n");
  write(root, "AGENTS.md", read(root, "AGENTS.md") + "\nUser instructions outside the managed section.\n");
  const settings = JSON.parse(read(root, ".claude/settings.json")); settings.disableAllHooks = true;
  write(root, ".claude/settings.json", JSON.stringify(settings));
  visibleVersion = newVersion;
  return root;
}

function confirm(root, version = newVersion) {
  if (sourceControl !== "git") {
    assert.equal(installed(root).runtimeMode, "guidance");
    assert.equal(installed(root).sourceControl.type, sourceControl);
    assert.equal(fs.existsSync(path.join(root, ".git")), false);
  }
  assert.equal(installed(root).version, version); assert.equal(packaged(root).version, version);
  assert.match(read(root, mission), /Local team convention/);
  assert.match(read(root, "AGENTS.md"), /User instructions outside/);
  assert.equal(JSON.parse(read(root, ".claude/settings.json")).disableAllHooks, true);
  assert.equal(read(root, "app.mjs"), "// User application.\n");
}
function passed(id, detail) { results.push({ id, status: "PASSED", detail }); console.log(`PASS ${id}: ${detail}`); }

const server = http.createServer((request, response) => {
  const route = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  response.setHeader("Cache-Control", "no-store");
  if (archives.has(route)) { response.end(archives.get(route)); return; }
  if (route === `/${PACKAGE}`) {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ name: PACKAGE, "dist-tags": { latest: visibleVersion }, versions: visibleVersion === oldVersion ? { [oldVersion]: versions[oldVersion] } : versions })); return;
  }
  response.writeHead(404); response.end("Fixture registry: package not found");
});

try {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  registry = `http://127.0.0.1:${server.address().port}`;
  const packed = await run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary], workspace);
  const packedName = JSON.parse(packed.stdout)[0].filename;
  const extracted = path.join(temporary, "source"); fs.mkdirSync(extracted);
  await run("tar", ["-xzf", path.join(temporary, packedName), "-C", extracted], temporary);
  const packageRoot = path.join(extracted, "package");
  const originalMission = read(packageRoot, `assets/enterprise-ai-agent-os/${mission}`);
  for (const version of [oldVersion, newVersion]) {
    const data = { ...manifest, version };
    write(packageRoot, "package.json", JSON.stringify(data));
    write(packageRoot, `assets/enterprise-ai-agent-os/${mission}`, `Package fixture ${version}.\n` + originalMission);
    const pack = await run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", extracted], packageRoot);
    const bytes = fs.readFileSync(path.join(extracted, JSON.parse(pack.stdout)[0].filename));
    const route = `/archives/kit-${version}.tgz`; archives.set(route, bytes);
    versions[version] = { ...data, dist: { tarball: `${registry}${route}`, integrity: `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`, shasum: crypto.createHash("sha1").update(bytes).digest("hex") } };
  }

  if (startAt <= 1) {
    const plain = await fixture("M01-plain");
    const adapters = installed(plain).adapters;
    const plainOutput = await run("npm", ["update", PACKAGE], plain);
    confirm(plain); assert.deepEqual(installed(plain).adapters, adapters);
    assert.doesNotMatch(plainOutput.stdout, /\[1\/7\]/);
    passed("M01", "plain npm update activates the kit; npm captures lifecycle progress by default");

  }
  if (startAt <= 2) {
    const nested = await fixture("M02-subdirectory");
    fs.mkdirSync(path.join(nested, "src/feature"), { recursive: true });
    const foreground = await run("npm", ["update", PACKAGE, "--foreground-scripts"], path.join(nested, "src/feature"));
    confirm(nested);
    for (let step = 1; step <= 7; step++) assert.ok(foreground.stdout.includes(`[${step}/7]`));
    assert.match(foreground.stdout, /DONE/);
    passed("M02", "subdirectory update activates the owning project and displays all seven steps");

  }
  if (startAt <= 3) {
    const pinned = await fixture("M03-pinned", oldVersion);
    await run("npm", ["update", PACKAGE, "--foreground-scripts"], pinned);
    confirm(pinned, oldVersion);
    assert.equal(JSON.parse(read(pinned, "package.json")).devDependencies[PACKAGE], oldVersion);
    passed("M03", "an exact dependency pin is respected; npm update does not promise latest");

  }
  if (startAt <= 4) {
    const disabled = await fixture("M04-scripts-disabled");
    await run("npm", ["update", PACKAGE, "--ignore-scripts"], disabled);
    assert.equal(packaged(disabled).version, newVersion); assert.equal(installed(disabled).version, oldVersion);
    await run(process.execPath, [cli(disabled), "bootstrap", "--target", disabled], disabled);
    confirm(disabled);
    passed("M04", "disabled lifecycle scripts leave activation pending; agent-operated activation completes without deletion");

  }
  if (startAt <= 5) {
    console.log("RUN M05-external");
    const external = path.join(temporary, "M05-external"); fs.mkdirSync(external);
    write(external, "package.json", JSON.stringify({ name: "external-fixture", private: true }));
    write(external, ".npmrc", `@hunpeolabs:registry=${registry}\n`);
    write(external, ".ai-agent-kit/installation.json", JSON.stringify({ version: oldVersion }));
    await run("npm", ["update", PACKAGE], external);
    assert.equal(installed(external).version, oldVersion);
    assert.equal(fs.existsSync(path.join(external, "node_modules", PACKAGE)), false);
    passed("M05", "npm update cannot upgrade an external npx-only kit that is not a project dependency");

  }
  if (startAt <= 6) {
    const conflict = await fixture("M06-conflict");
    write(conflict, mission, read(conflict, mission).replace(`Package fixture ${oldVersion}.`, "Local replacement of the package rule."));
    const before = read(conflict, mission);
    await run("npm", ["update", PACKAGE, "--foreground-scripts"], conflict, 1);
    assert.equal(installed(conflict).version, oldVersion); assert.equal(read(conflict, mission), before);
    const conflicts = path.join(conflict, ".ai-agent-kit/conflicts");
    const tx = fs.readdirSync(conflicts).find(name => fs.existsSync(path.join(conflicts, name, "resolutions.json")));
    assert.ok(tx);
    const resolutionFile = `.ai-agent-kit/conflicts/${tx}/resolutions.json`;
    const resolutions = JSON.parse(read(conflict, resolutionFile));
    assert.equal(resolutions.length, 1); assert.equal(resolutions[0].path, mission);
    resolutions[0].content = `Package fixture ${newVersion}.\n` + before;
    write(conflict, resolutionFile, JSON.stringify(resolutions));
    // npm may restore the old dependency after a failed postinstall. Resolve with
    // the exact incoming runtime, then retry acquisition to finish both layers.
    console.log(`INFO M06: dependency ${packaged(conflict).version}; activation ${installed(conflict).version} after failed postinstall`);
    await run("npm", ["exec", "--yes", "--package", `${PACKAGE}@${newVersion}`, "--", "ai-agent-kit", "update", "--apply", "--resolutions", resolutionFile, "--target", conflict], conflict);
    await run("npm", ["update", PACKAGE, "--foreground-scripts"], conflict);
    confirm(conflict); assert.match(read(conflict, mission), /Local replacement of the package rule/);
    passed("M06", "conflicting npm update preserves installed files; exact-input resolution and activation resume successfully");

  }
  if (startAt <= 7) {
    const chat = await fixture("M07-chat-range");
    await run(process.execPath, [cli(chat), "update", "--latest", "--apply", "--target", chat], chat);
    confirm(chat);
    assert.equal(JSON.parse(read(chat, "package.json")).devDependencies[PACKAGE], `^${newVersion}`);
    passed("M07", "chat update pins the acquired version while keeping the caret dependency range");
  }
  console.log(JSON.stringify({ status: "PASSED", sourceControl, scope: startAt === 1 ? "ALL_SCENARIOS" : `M0${startAt}_THROUGH_M07`, node: process.version, scenarios: results, evidence_class: "LOCAL_NPM_REGISTRY_SYNTHETIC_ARCHIVES", dependencies: "REUSED_CURRENT_PLATFORM_INSTALL; cold install is covered separately by smoke-packed", published: false }, null, 2));
} finally {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(temporary, { recursive: true, force: true });
}
