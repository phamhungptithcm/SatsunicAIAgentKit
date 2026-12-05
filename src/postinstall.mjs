import fs from "node:fs";
import path from "node:path";
import { findInstalledDependency } from "./activation.mjs";
import { main } from "./cli.mjs";

export function inspectPostinstall({
  initCwd = process.env.INIT_CWD,
  packageRoot,
  env = process.env
} = {}) {
  if (!initCwd || !packageRoot) return { action: "skip", reason: "missing-context" };

  let target = path.resolve(initCwd);
  const installedPackageRoot = path.resolve(packageRoot);
  if (target === installedPackageRoot) return { action: "skip", reason: "package-development" };
  if (env.npm_config_global === "true") return { action: "skip", reason: "global-install" };

  // INIT_CWD is where the user typed npm, which may be a source subfolder.
  // Only the direct package installed under this project may activate it;
  // a transient npx runtime or a nested dependency must not write into it.
  const owner = path.resolve(installedPackageRoot, "..", "..", "..");
  if (installedPackageRoot !== path.join(owner, "node_modules", "@hunpeolabs", "ai-agent-kit")) {
    return { action: "skip", reason: "not-a-project-install" };
  }
  const relative = path.relative(owner, target);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || relative.split(path.sep).includes("node_modules")) {
    return { action: "skip", reason: "not-a-project-install" };
  }
  let dependencyField = null;
  for (let directory = target; ; directory = path.dirname(directory)) {
    dependencyField = findInstalledDependency(directory);
    if (dependencyField || directory === owner) break;
  }
  target = owner;
  const isTopLevelInstall = env.npm_command === "install";
  if (!dependencyField && !isTopLevelInstall) {
    return { action: "skip", reason: "not-a-project-install" };
  }
  if (fs.existsSync(path.join(target, ".ai-agent-kit", "installation.json"))) {
    return { action: "skip", reason: "already-activated", target, dependencyField };
  }

  return {
    action: "import",
    target,
    dependencyField: dependencyField ?? "top-level npm install"
  };
}

export async function runPostinstall(options = {}) {
  const io = options.io ?? console;
  const inspection = inspectPostinstall(options);
  if (inspection.action !== "import" && inspection.reason !== "already-activated") return inspection;
  let adapterArgs = [];
  if (inspection.reason === "already-activated") {
    let installed;
    try { installed = JSON.parse(fs.readFileSync(path.join(inspection.target, ".ai-agent-kit/installation.json"), "utf8")); }
    catch { throw new Error("Invalid .ai-agent-kit/installation.json. Restore it from a known-good backup, then rerun installation; existing files were preserved."); }
    if (!installed || typeof installed !== "object" || Array.isArray(installed)) throw new Error("Invalid .ai-agent-kit/installation.json object. Restore it from a known-good backup before retrying.");
    const adapters = Object.entries(installed.adapters ?? {}).filter(([, enabled]) => enabled).map(([id]) => id);
    if (adapters.length) adapterArgs = ["--agents", adapters.join(",")];
  }

  io.log(`AI Agent Kit: installing kit into ${inspection.target}`);
  await main(
    [
      "bootstrap",
      "--preset", "governed",
      "--non-interactive",
      "--yes",
      "--target", inspection.target, ...adapterArgs
    ],
    io,
    options.deps
  );
  const installation = JSON.parse(fs.readFileSync(path.join(inspection.target, ".ai-agent-kit/installation.json"), "utf8"));
  io.log(`AI Agent Kit: ${installation.runtimeMode === "guidance" ? "kit installed successfully" : "governed kit imported successfully"}. Installation DONE; see the report above for host connection and verification next steps.`);
  return inspection;
}
