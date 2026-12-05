import fs from "node:fs";
import path from "node:path";

const skip = new Set([".git", ".ai", ".ai-agent-kit", ".agents", ".claude", ".codex", "node_modules", "vendor", "target", "build", "dist", ".build", ".dart_tool", ".venv", "venv", "__pycache__"]);
export function pipelineFiles(root) {
  const files = []; let visited = 0;
  const walk = (directory, depth) => {
    if (depth > 12) throw new Error("Project discovery exceeds depth limit; configure the component checks explicitly.");
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      if (++visited > 10000) throw new Error("Project discovery exceeds file limit; configure the component checks explicitly.");
      if (skip.has(item.name) || item.isSymbolicLink()) continue;
      const absolute = path.join(directory, item.name);
      if (item.isDirectory()) walk(absolute, depth + 1);
      else if (item.isFile()) files.push(path.relative(root, absolute).split(path.sep).join("/"));
    }
  };
  walk(root, 0); return files;
}
export function manifestText(root, file) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) return "";
  const stat = fs.lstatSync(absolute);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256 * 1024) throw new Error(`Cannot safely inspect ${file}; use explicit project verification.`);
  return fs.readFileSync(absolute, "utf8");
}
export const nativeCheck = (id, command, args, kind = "test", tier = "fast") => ({ id, command, args, kind, tier, required: true, commit: tier === "fast", parser: "exit", timeout_ms: 600000, tool_version: "Project toolchain; executable identity recorded at execution" });
const group = (checks, protected_paths) => ({ checks, protected_paths });
const exists = (root, file) => fs.existsSync(path.join(root, file));
function requireTests(files, expression, stack) {
  if (!files.some(file => expression.test(file))) throw new Error(`${stack}: no test sources found. Ask the agent to add meaningful regression tests or configure the existing test location before pinning verification.`);
}

// Detection only reads files. It never installs tools, resolves dependencies or runs project code.
export function detectLanguagePipelines(root) {
  const files = pipelineFiles(root), groups = [];
  if (["pyproject.toml", "requirements.txt", "setup.cfg", "setup.py", "Pipfile"].some(file => exists(root, file)) || files.some(file => /^(?:tests?\/)?(?:test_[^/]+|[^/]+_test)\.py$/.test(file))) {
    requireTests(files, /(^|\/)(test_[^/]+|[^/]+_test)\.py$/, "Python");
    const configFiles = ["pyproject.toml", "requirements.txt", "requirements-dev.txt", "setup.cfg", "pytest.ini", "tox.ini", "Pipfile"];
    const config = configFiles.map(file => manifestText(root, file)).join("\n");
    const managers = ["uv.lock", "poetry.lock", "Pipfile.lock"].filter(file => exists(root, file));
    if (managers.length > 1) throw new Error("Python: multiple environment lockfiles; select the authoritative environment in verification policy.");
    let command = process.platform === "win32" ? "python" : "python3", prefix = [];
    const local = process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python";
    if (managers[0] === "uv.lock") { command = "uv"; prefix = ["run", "--locked", "--no-sync", "python"]; }
    else if (managers[0] === "poetry.lock") { command = "poetry"; prefix = ["run", "python"]; }
    else if (managers[0] === "Pipfile.lock") { command = "pipenv"; prefix = ["run", "python"]; }
    else if (exists(root, local)) command = `./${local}`;
    const check = (id, module, args, kind = "test") => nativeCheck(id, command, [...prefix, "-m", module, ...args], kind);
    const unittest = !/pytest/i.test(config) && files.filter(file => /test.*\.py$/.test(file)).some(file => /(?:import unittest|from unittest)/.test(manifestText(root, file)));
    const checks = [unittest ? { ...check("python-tests", "unittest", ["discover", "-s", exists(root, "tests") ? "tests" : "."]), parser: "unittest" } : { ...check("python-tests", "pytest", ["-q", ...(/pytest-playwright(?:-asyncio)?\b/.test(config) ? ["--tracing", "retain-on-failure"] : [])]), parser: "pytest" }];
    if (/\bruff\b/.test(config) || exists(root, "ruff.toml") || exists(root, ".ruff.toml")) checks.unshift(check("python-lint", "ruff", ["check", "."], "static"));
    if (/\bmypy\b/.test(config) || exists(root, "mypy.ini")) checks.push(check("python-types", "mypy", ["."], "typecheck"));
    groups.push(group(checks, [...configFiles, "uv.lock", "poetry.lock", "Pipfile.lock", "ruff.toml", ".ruff.toml", "mypy.ini", "conftest.py", "tests", "test"]));
  }
  if (exists(root, "Cargo.toml")) {
    manifestText(root, "Cargo.toml");
    if (!files.filter(file => file.endsWith(".rs")).some(file => /#\s*\[\s*(?:(?:tokio|async_std)::)?test\b/.test(manifestText(root, file)))) throw new Error("Rust: no executable test functions found; configure custom harnesses explicitly or add regression tests.");
    groups.push(group([
      nativeCheck("rust-format", "cargo", ["fmt", "--all", "--", "--check"], "static"),
      nativeCheck("rust-check", "cargo", ["check", "--workspace", "--all-targets", "--locked"], "typecheck"),
      { ...nativeCheck("rust-tests", "cargo", ["test", "--workspace", "--locked"]), parser: "cargo-test" }
    ], ["Cargo.toml", "Cargo.lock", "rust-toolchain", "rust-toolchain.toml", ".cargo", "rustfmt.toml", ".rustfmt.toml", ...files.filter(file => /(^|\/)(Cargo.toml|build.rs)$/.test(file))]));
  }
  if (!exists(root, "pom.xml") && ["build.gradle", "build.gradle.kts"].some(file => exists(root, file))) {
    requireTests(files, /(^|\/)src\/test\/.*\.(?:java|kt|groovy)$/, "Gradle");
    const wrapper = process.platform === "win32" ? "gradlew.bat" : "gradlew";
    const command = exists(root, wrapper) ? `./${wrapper}` : "gradle";
    groups.push(group([nativeCheck("gradle-check", command, ["--no-daemon", "check"]), nativeCheck("gradle-build", command, ["--no-daemon", "assemble"], "build", "handoff")], ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "gradle.properties", "gradle.lockfile", "gradle", wrapper, ...files.filter(file => /(^|\/)(?:build.gradle(?:.kts)?|gradle.lockfile)$/.test(file)), "src/test"]));
  }
  if (exists(root, "CMakeLists.txt")) {
    manifestText(root, "CMakeLists.txt");
    const build = ".ai-agent-kit/build/cmake";
    groups.push(group([
      nativeCheck("native-configure", "cmake", ["-S", ".", "-B", build, "-DBUILD_TESTING=ON"], "build"),
      nativeCheck("native-build", "cmake", ["--build", build, "--config", "Debug"], "build"),
      nativeCheck("native-tests", "ctest", ["--test-dir", build, "-C", "Debug", "--output-on-failure", "--no-tests=error"])
    ], files.filter(file => /(^|\/)(?:CMakeLists.txt|CMakePresets.json|CMakeUserPresets.json)$|\.cmake$/.test(file))));
  }
  if (exists(root, "pubspec.yaml")) {
    const config = manifestText(root, "pubspec.yaml");
    requireTests(files, /(^|\/)test\/.*_test\.dart$/, "Dart/Flutter");
    const flutter = /sdk:\s*flutter\b/.test(config), command = flutter ? "flutter" : "dart";
    groups.push(group([
      nativeCheck("dart-format", "dart", ["format", "--output=none", "--set-exit-if-changed", "."], "static"),
      nativeCheck("dart-analyze", command, ["analyze", ...(flutter ? ["--no-pub"] : [])], "static"),
      nativeCheck("dart-tests", command, ["test", ...(flutter ? ["--no-pub"] : [])])
    ], ["pubspec.yaml", "pubspec.lock", "analysis_options.yaml", "dart_test.yaml", "test"]));
  }
  if (exists(root, "Package.swift")) {
    manifestText(root, "Package.swift"); requireTests(files, /^Tests\/.*\.swift$/, "Swift Package Manager");
    const locked = exists(root, "Package.resolved") ? ["--force-resolved-versions"] : [];
    groups.push(group([nativeCheck("swift-build", "swift", ["build", ...locked], "build"), nativeCheck("swift-tests", "swift", ["test", ...locked])], ["Package.swift", "Package.resolved", "Tests", ".swift-version"]));
  }
  if (files.some(file => file.endsWith(".mpr"))) {
    groups.push(group([
      nativeCheck("mendix-model", "node", [".ai/scripts/check_mendix_model.mjs"], "static"),
      nativeCheck("mendix-behavior", "configure-mendix-behavior-tests", [])
    ], [".ai/scripts/check_mendix_model.mjs"]));
  }
  return groups;
}
