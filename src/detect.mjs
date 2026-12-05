import fs from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set([
  ".git", ".svn", ".hg", "$tf", "_darcs", ".bzr", ".jj",
  "node_modules", ".venv", "venv", ".build", ".dart_tool", "__pycache__",
  "target",
  "build",
  "dist",
  ".codegraph",
  ".cocoindex_code",
  "coverage",
  ".ai-agent-kit"
]);
const MAX_MANIFEST_BYTES = 1_000_000;
const MAX_PACKAGE_MANIFESTS = 50;

function sortEntries(entries) {
  return [...entries].sort((left, right) => {
    if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? 1 : -1;
    return left.name.localeCompare(right.name);
  });
}

export function collectRepositoryFiles(root, maxFiles = 5000) {
  const files = [];
  function walk(dir) {
    if (files.length >= maxFiles) return;
    const entries = sortEntries(fs.readdirSync(dir, { withFileTypes: true }));
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replaceAll("\\", "/");
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(rel);
    }
  }
  walk(root);
  return files;
}

function readManifest(root, relPath) {
  const filePath = path.join(root, relPath);
  try {
    if (fs.statSync(filePath).size > MAX_MANIFEST_BYTES) return null;
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function packageManifests(root, files) {
  return files
    .filter((file) => path.posix.basename(file) === "package.json")
    .sort((left, right) => {
      const depth = left.split("/").length - right.split("/").length;
      return depth || left.localeCompare(right);
    })
    .slice(0, MAX_PACKAGE_MANIFESTS)
    .flatMap((relPath) => {
      const text = readManifest(root, relPath);
      if (text == null) return [];
      try {
        return [{ path: relPath, data: JSON.parse(text) }];
      } catch {
        return [];
      }
    });
}

function dependencyCatalog(manifests) {
  const dependencies = new Map();
  for (const manifest of manifests) {
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      for (const [name, version] of Object.entries(manifest.data[field] ?? {})) {
        if (!dependencies.has(name.toLowerCase())) dependencies.set(name.toLowerCase(), String(version));
      }
    }
  }
  return dependencies;
}

function dependencyMatches(dependencies, expression) {
  return [...dependencies.keys()].some((name) => expression.test(name));
}

function manifestContains(root, files, basenames, expression) {
  return files
    .filter((file) => basenames.has(path.posix.basename(file).toLowerCase()))
    .some((file) => expression.test(readManifest(root, file) ?? ""));
}

function firstManifest(root, files, basename) {
  const relPath = files.find((file) => path.posix.basename(file).toLowerCase() === basename);
  return relPath ? { path: relPath, text: readManifest(root, relPath) ?? "" } : null;
}

function dependencyVersion(dependencies, name) {
  return dependencies.get(name.toLowerCase()) ?? null;
}

export function detectProfile(root, requestedProfile = "auto") {
  const files = collectRepositoryFiles(root);
  const lowerFiles = files.map((file) => file.toLowerCase());
  const has = (predicate) => files.some(predicate);
  const hasLower = (expression) => lowerFiles.some((file) => expression.test(file));
  const packages = packageManifests(root, files);
  const dependencies = dependencyCatalog(packages);
  const pomHasSpringBoot = manifestContains(root, files, new Set(["pom.xml"]), /spring-boot|org\.springframework\.boot/i);
  const pythonManifest = manifestContains(
    root,
    files,
    new Set(["pyproject.toml", "requirements.txt", "requirements-dev.txt", "pipfile"]),
    /(?:^|[\s"'=<>~])(?:fastapi|django|flask)(?:[\s"'=<>~]|$)/im
  );
  const goManifest = firstManifest(root, files, "go.mod");
  const pubspec = firstManifest(root, files, "pubspec.yaml");

  const tech = {
    node: packages.length > 0,
    typescript: dependencies.has("typescript") || has((file) => file.endsWith("tsconfig.json") || /\.(?:ts|tsx|mts|cts)$/i.test(file)),
    java: has((file) => path.posix.basename(file) === "pom.xml" || file.endsWith(".java")),
    springBoot: pomHasSpringBoot || hasLower(/(?:^|\/)application\.(?:yml|yaml|properties)$/),
    python: has((file) => /(?:^|\/)(?:pyproject\.toml|requirements[^/]*\.txt|pipfile)$/i.test(file) || file.endsWith(".py")),
    fastapi: dependencyMatches(dependencies, /^fastapi$/) || (pythonManifest && manifestContains(root, files, new Set(["pyproject.toml", "requirements.txt", "requirements-dev.txt", "pipfile"]), /fastapi/i)),
    django: dependencyMatches(dependencies, /^django$/) || hasLower(/(?:^|\/)manage\.py$/),
    flask: dependencyMatches(dependencies, /^flask$/) || (pythonManifest && manifestContains(root, files, new Set(["pyproject.toml", "requirements.txt", "requirements-dev.txt", "pipfile"]), /flask/i)),
    go: Boolean(goManifest),
    rust: hasLower(/(?:^|\/)cargo\.toml$|\.rs$/),
    c: hasLower(/\.c$/),
    cpp: hasLower(/\.(?:cpp|cc|cxx|hpp|hxx)$/),
    dart: Boolean(pubspec) || hasLower(/\.dart$/),
    swift: hasLower(/(?:^|\/)package\.swift$|\.swift$|\.xcodeproj\//),
    mendix: hasLower(/\.mpr$/),
    lowCode: hasLower(/lowcode|low-code|model-driven|\.mpr$/),
    react: dependencies.has("react") || hasLower(/(?:^|\/)react(?:\/|[-_.])/),
    angular: dependencies.has("@angular/core") || has((file) => file.endsWith("angular.json")),
    flutter: /sdk:\s*flutter|flutter:\s*$/im.test(pubspec?.text ?? ""),
    sql: has((file) => /\.(sql|pls|plsql)$/i.test(file)),
    oracle: dependencies.has("oracledb") || hasLower(/oracle|plsql|\.pls$/),
    postgres: dependencies.has("pg") || dependencyMatches(dependencies, /postgres|postgresql/) || hasLower(/postgres|postgresql|pg_/),
    kafka: dependencyMatches(dependencies, /kafka/) || hasLower(/kafka|avro|schema-registry/),
    batchScheduler: dependencyMatches(dependencies, /quartz|cron/) || hasLower(/batch|scheduler|cron|quartz/),
    kubernetes: has((file) => /(^|\/)(kubernetes|k8s|helm)\//i.test(file) || /deployment\.ya?ml$/i.test(file)),
    terraform: has((file) => file.endsWith(".tf")),
    gitlabCi: has((file) => file === ".gitlab-ci.yml" || path.posix.basename(file) === "Jenkinsfile"),
    regulatedDomain: dependencyMatches(dependencies, /auth|payment|billing|ledger/) ||
      hasLower(/payment|billing|account|transaction|ledger|invoice|compliance|pii|iam|auth/)
  };

  const versions = Object.fromEntries(Object.entries({
    node: packages.find((manifest) => manifest.data.engines?.node)?.data.engines?.node ?? null,
    typescript: dependencyVersion(dependencies, "typescript"),
    react: dependencyVersion(dependencies, "react"),
    angular: dependencyVersion(dependencies, "@angular/core"),
    springBoot: pomHasSpringBoot ? "manifest-detected" : null,
    go: goManifest?.text.match(/^go\s+([^\s]+)$/m)?.[1] ?? null,
    flutter: pubspec?.text.match(/^\s*sdk:\s*["']?([^"'\s]+)["']?\s*$/m)?.[1] ?? null
  }).filter(([, version]) => version));

  const profile = requestedProfile === "auto" ? (tech.regulatedDomain ? "regulated-enterprise" : "generic") : requestedProfile;
  const protectedPaths = ["src/", "app/", "services/", "modules/", "database/", "migrations/", "terraform/", "kubernetes/", "helm/"].filter((dir) =>
    fs.existsSync(path.join(root, dir))
  );
  const manifests = [
    ...packages.map((manifest) => manifest.path),
    ...["pom.xml", "pyproject.toml", "requirements.txt", "go.mod", "pubspec.yaml", "Cargo.toml", "Package.swift", "CMakeLists.txt", "build.gradle", "build.gradle.kts"]
      .flatMap((basename) => files.filter((file) => path.posix.basename(file).toLowerCase() === basename.toLowerCase()))
  ].filter((value, index, values) => values.indexOf(value) === index);

  return {
    profile,
    technologies: tech,
    versions,
    manifests,
    protectedPaths,
    sampledFileCount: files.length
  };
}


const CONTEXT_SKIP = new Set([...SKIP_DIRS, ".ai", ".agents", ".claude", ".codex", ".cursor", ".continue", ".amazonq", ".junie", ".windsurf", ".cline", "generated", "vendor", ".next", ".venv", "__pycache__"]);
const KIT_NAMES = /^(?:AGENTS|CLAUDE|GEMINI|CONVENTIONS|AI_AGENT_TEAM_GUIDE)\.md$|^\.clinerules$|^ai-agent-kit(?:\.config)?\./i;
const MANIFEST = /(?:^|\/)(?:package\.json|pom\.xml|build\.gradle(?:\.kts)?|go\.mod|Cargo\.toml|pyproject\.toml|pubspec\.yaml|pnpm-workspace\.yaml|lerna\.json)$/;

// Evidence is bounded and read-only. A technology manifest is supporting evidence,
// never proof of an implementation. Kit installation surfaces are not project code.
export function detectProjectContext(root, options = {}) {
  const target = path.resolve(root);
  const evidence = [], errors = [], boundaries = [];
  let count = 0, bytes = 0, incomplete = false;
  const limits = { files: 1200, depth: 8, file_bytes: 65536, total_bytes: 2 * 1024 * 1024 };
  function walk(directory, depth) {
    if (depth > limits.depth) { incomplete = true; return; }
    let entries;
    try {
      const stat = fs.lstatSync(directory);
      if (!stat.isDirectory() || stat.isSymbolicLink() || !(stat.mode & 0o444)) throw new Error("unreadable directory");
      entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch { errors.push(path.relative(target, directory) || "."); return; }
    for (const entry of entries) {
      if (count >= limits.files) { incomplete = true; return; }
      if (CONTEXT_SKIP.has(entry.name) || KIT_NAMES.test(entry.name)) continue;
      const file = path.join(directory, entry.name), relative = path.relative(target, file).replaceAll("\\", "/");
      if (/^(?:assets\/enterprise-ai-agent-os|\.github\/(?:agents|skills|prompts)|\.github\/copilot-instructions\.md)(?:\/|$)/.test(relative)) continue;
      if (entry.isSymbolicLink()) { errors.push(relative); continue; }
      if (entry.isDirectory()) { walk(file, depth + 1); continue; }
      if (!entry.isFile()) continue;
      count++;
      let kind = null;
      if (MANIFEST.test(relative)) kind = "manifest";
      else if (/\.(?:java|kt|tsx?|jsx?|mjs|cjs|py|go|rs|rb|php|swift|dart|c|cpp|cs|vue|svelte|html|css|scss|sh)$/i.test(relative)) kind = /(?:^|\/)(?:test|tests|__tests__)\/|\.(?:test|spec)\./.test(relative) ? "test" : "source";
      else if (/\.sql$/i.test(relative)) kind = "migration";
      else if (/\.(?:tf|tfvars)$/i.test(relative) || /(?:^|\/)(?:Dockerfile|compose\.ya?ml|docker-compose\.ya?ml|Jenkinsfile)$/.test(relative) || /(?:^|\/)(?:k8s|kubernetes|helm|ansible)\/.*\.ya?ml$/.test(relative)) kind = "infrastructure";
      else if (/^\.github\/workflows\/|^\.gitlab-ci\.ya?ml$/.test(relative)) kind = "ci";
      else if (/\.(?:md|rst|adoc)$/i.test(relative)) kind = "documentation";
      else if (/\.(?:svg|png|jpg|webp|woff2?)$/i.test(relative)) kind = "asset";
      if (!kind) continue;
      try {
        const stat = fs.lstatSync(file);
        if (!(stat.mode & 0o444)) throw new Error("unreadable file");
        if (stat.size > limits.file_bytes || bytes + stat.size > limits.total_bytes) { incomplete = true; continue; }
        const content = fs.readFileSync(file, "utf8"); bytes += stat.size;
        if (!content.trim()) continue;
        if (/\.(?:generated|g|min)\.[^.]+$/.test(relative) || /@generated|auto[- ]generated|generated code|generated file[^\n]*do not edit/i.test(content.slice(0, 1024))) continue;
        if (/generated by (?:ai.agent.kit|ai agent kit)|enterprise-ai-agent-os|ai-agent-kit managed/i.test(content) && kind === "documentation") continue;
        const starter = /(?:vite \+ react|edit (?:src\/)?App\.(?:tsx|jsx)|create-next-app|Get started by editing|Welcome to Spring Boot|starter scaffold|generated starter)/i.test(content);
        evidence.push({ path: relative, kind, bytes: stat.size, starter });
        if (kind === "manifest") {
          let workspace = false;
          if (relative.endsWith("package.json")) { try { workspace = Boolean(JSON.parse(content).workspaces); } catch { errors.push(relative); } }
          boundaries.push({ path: path.posix.dirname(relative), manifest: relative, workspace: workspace || /pnpm-workspace|lerna/.test(relative) });
        }
      } catch { errors.push(relative); }
    }
  }
  walk(target, 0);
  const source = evidence.filter(e => ["source", "migration", "infrastructure"].includes(e.kind));
  const docs = evidence.filter(e => e.kind === "documentation");
  const starters = evidence.filter(e => e.starter);
  // Starter labels require actual starter content, not a dependency or a missing test.
  const state = errors.length || (incomplete && !source.length && !docs.length) ? "unknown"
    : starters.length && source.length <= 5 && source.every(e => e.starter || /(?:^|\/)(?:main|index|App|styles?|vite-env)\.(?:[cm]?[jt]sx?|css|scss)$|Application\.java$/.test(e.path)) ? "starter_scaffold"
    : source.length || docs.length || evidence.some(e => e.kind === "asset") ? "existing_implementation"
    : evidence.length === 0 && !incomplete ? "empty_target" : "unknown";
  return { target, project_state: state, evidence, boundaries, errors, incomplete, inspected_files: count, inspected_bytes: bytes, limits, read_only: true };
}
