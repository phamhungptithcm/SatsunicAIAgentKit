import fs from "node:fs";
import path from "node:path";
import { spawnCommandSync } from "./command.mjs";
import { findInstalledDependency } from "./activation.mjs";
import { hasSymlinkComponent } from "./paths.mjs";
import { requireRepositoryRoot } from "./repository.mjs";
import { createRunner } from "./runner.mjs";

const PACKAGE = "@hunpeolabs/ai-agent-kit";
const versionParts = value => /^\d+\.\d+\.\d+$/.test(value ?? "") ? value.split(".").map(Number) : null;

// Explicit update intent authorizes acquisition. Ordinary chat hooks never call
// this function or download code. Resolve latest once, then pin every operation.
export function updateLatest(options, deps = {}) {
  const root = requireRepositoryRoot(deps.runner ?? createRunner(), path.resolve(options.target));
  if (hasSymlinkComponent(root, ".ai-agent-kit/installation.json")) throw new Error("Unsafe installation metadata path");
  const metadata = path.join(root, ".ai-agent-kit/installation.json");
  if (!fs.existsSync(metadata)) throw new Error("Install the kit before requesting an update.");
  const installed = JSON.parse(fs.readFileSync(metadata, "utf8"));
  const io = deps.io ?? console;
  const execute = deps.execute ?? ((args, timeout) => {
    const result = spawnCommandSync("npm", args, { cwd: root, encoding: "utf8", timeout, maxBuffer: 8 * 1024 * 1024 });
    return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? result.error?.message ?? "" };
  });
  io.log("[1/3] Checking the latest published version...");
  const lookup = execute(["view", PACKAGE, "dist-tags.latest", "--json"], 30000);
  if (lookup.code !== 0) throw new Error(`Cannot check npm for updates. Existing files were not changed. Retry when registry access is available. ${lookup.stderr}`);
  let latest;
  try { latest = JSON.parse(lookup.stdout); } catch { throw new Error("npm returned an invalid version response; existing files were not changed."); }
  const incoming = versionParts(latest), current = versionParts(installed.version);
  if (!incoming) throw new Error("npm latest must identify a stable semantic version; existing files were not changed.");
  let newer = !current;
  if (current) for (let index = 0; index < 3; index++) {
    if (incoming[index] !== current[index]) { newer = incoming[index] > current[index]; break; }
  }
  if (!newer && current && options.mendix) latest = installed.version;
  const dependency = findInstalledDependency(root);
  let dependencyVersion = null;
  if (dependency) {
    try { dependencyVersion = JSON.parse(fs.readFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), "utf8")).version; } catch { /* Missing package needs acquisition. */ }
  }
  const dependencyDrift = dependency && latest === installed.version && dependencyVersion !== latest;
  if (!newer && !dependencyDrift && !options.mendix) {
    io.log(`DONE — Installed ${installed.version}; latest published ${latest}. No downgrade or reinstall needed.`);
    return { status: "ALREADY_CURRENT", installedVersion: installed.version, latestVersion: latest };
  }
  const report = { installedVersion: installed.version, latestVersion: latest, installationMode: dependency ?? "external-runtime" };
  if (options.dryRun) { io.log(`Update available: ${installed.version} → ${latest}. No files changed.`); return { ...report, status: "AVAILABLE" }; }
  const adapters = Object.entries(installed.adapters ?? {}).filter(([, active]) => active).map(([id]) => id);
  io.log(`[2/3] Downloading ${latest} and upgrading the existing installation in place...`);
  const spec = `${PACKAGE}@${latest}`;
  const mendixArgs = options.mendix ? ["--mendix", ...(options.mendixProject ? ["--mendix-project", options.mendixProject] : [])] : [];
  let args;
  if (dependency) {
    const flag = { dependencies: "--save-prod", devDependencies: "--save-dev", optionalDependencies: "--save-optional" }[dependency];
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const previousSpec = manifest[dependency]?.[PACKAGE] ?? "";
    const range = /^[~^]\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(previousSpec) ? previousSpec[0] : null;
    // Pin the download, not a previously ranged dependency. Respect exact pins;
    // preserve caret/tilde intent even when global npm save-exact is enabled.
    const saveOptions = range ? ["--save-exact=false", `--save-prefix=${range}`] : ["--save-exact"];
    args = ["install", "--foreground-scripts", flag, ...saveOptions, spec];
  } else {
    args = ["exec", "--yes", "--package", spec, "--", "ai-agent-kit", "bootstrap", "--target", root];
    if (adapters.length) args.push("--agents", adapters.join(","));
    args.push(...mendixArgs);
  }
  const result = execute(args, 600000);
  if (result.stdout.trim()) io.log(result.stdout.trim());
  if (result.code !== 0) throw new Error(`Update to ${latest} did not complete. Keep the existing installation. Ask your agent to inspect the installation report and resolve saved conflicts before retrying. ${result.stderr}`);
  io.log("[3/3] Confirming the installed version and saved report...");
  let actual;
  try { actual = JSON.parse(fs.readFileSync(metadata, "utf8")); } catch { throw new Error("Package download finished, but installation metadata is unavailable. Ask your agent to complete activation; do not delete existing files."); }
  if (dependency && (actual.version !== latest || dependencyDrift || options.mendix)) {
    io.log("      Confirming activation after package acquisition...");
    const activationArgs = ["exec", "--offline", "--yes", "--package", spec, "--", "ai-agent-kit", "bootstrap", "--target", root];
    if (adapters.length) activationArgs.push("--agents", adapters.join(","));
    activationArgs.push(...mendixArgs);
    const activation = execute(activationArgs, 600000);
    if (activation.stdout.trim()) io.log(activation.stdout.trim());
    if (activation.code !== 0) throw new Error(`Activation needs an agent review; preserve the existing files and inspect the saved conflict report. ${activation.stderr}`);
    actual = JSON.parse(fs.readFileSync(metadata, "utf8"));
  }
  if (actual.version !== latest) throw new Error(`Package ${latest} downloaded, but kit activation is still ${actual.version ?? "unknown"}. Ask your agent to run the downloaded version's bootstrap to finish activation; install scripts may be disabled.`);
  if (dependency) {
    let actualDependency;
    try { actualDependency = JSON.parse(fs.readFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), "utf8")).version; } catch { /* Report incomplete acquisition below. */ }
    if (actualDependency !== latest) throw new Error(`Kit files are activated at ${latest}, but the project dependency is ${actualDependency ?? "missing"}. Retry the exact npm acquisition command before claiming completion; preserve the installed files.`);
  }
  io.log(`DONE — Updated ${installed.version} → ${latest}. Existing project files and local configuration were preserved by the installer. Reload your agent to load the updated instructions and hooks.`);
  return { ...report, status: "UPDATED", version: actual.version };
}
