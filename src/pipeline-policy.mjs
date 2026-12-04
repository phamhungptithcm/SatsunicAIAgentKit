import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { controlEvents } from "./managed-control.mjs";
import { readDeliveryJson, writeDeliveryJson } from "./delivery-evidence.mjs";
import { VERIFICATION_POLICY, installVerificationPolicy, validateVerificationPolicy } from "./verification.mjs";

function resourceDefaults(root) {
  const head = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", timeout: 10000 });
  const commit = head.status === 0 ? head.stdout.trim() : "";
  return { resource_gates: { version: 1 }, ...(/^[a-f0-9]{40,64}$/.test(commit) ? { impact_base: commit } : {}) };
}

// Detect executable npm entry points, never infer that their assertions are sufficient.
export function detectNpmPipeline(root, { allowUnpinnedDetection = false } = {}) {
  const manifest = readDeliveryJson(root, "package.json");
  const hasLock = fs.existsSync(path.join(root, "package-lock.json"));
  if (!hasLock && !allowUnpinnedDetection) throw new Error("Automatic pipeline setup requires package-lock.json; configure other package managers explicitly.");
  const scripts = manifest.scripts ?? {};
  let names;
  if (scripts.check) {
    const parts = scripts.check.split(/\s*&&\s*/);
    const parsed = parts.map((part) => part.match(/^npm\s+(?:run\s+)?([\w:.-]+)$/)?.[1]);
    names = parsed.every(Boolean) && parsed.every((name) => typeof scripts[name] === "string") ? [...new Set(parsed)] : ["check"];
  } else names = ["lint", "syntax", "typecheck", "test", "build"].filter((name) => scripts[name]);
  if (typeof scripts["check:release"] === "string" && !names.includes("check:release")) names.push("check:release");
  if (!names.some((name) => name === "check" || /test/.test(name))) throw new Error("No executable test/check script found. Configure meaningful project checks before installing policy.");
  return validateVerificationPolicy({
    schema_version: 1,
    ...resourceDefaults(root),
    review_required: true,
    runner: { command: "codex", args: ["exec", "--sandbox", "workspace-write", "--json", "-"], timeout_ms: 600000, max_turns: 9, max_total_ms: 14400000 },
    checks: names.map((name) => ({ id: name.replaceAll(":", "-"), tier: name === "check:release" ? "release" : /^(lint|syntax|typecheck|test)$/.test(name) ? "fast" : "handoff", kind: /typecheck/.test(name) && !/node\s+--check|scripts\/typecheck\.mjs|npm run syntax/.test(scripts[name]) ? "typecheck" : /lint|syntax|typecheck/.test(name) ? "static" : /build|packed/.test(name) ? "build" : /security/.test(name) ? "security" : "test", required: true, commit: /^(lint|syntax|typecheck|test)$/.test(name) || !names.some(candidate => /^(lint|syntax|typecheck|test)$/.test(candidate)) && name !== "check:release", parser: "exit", command: "npm", args: ["run", name], timeout_ms: name === "check:release" ? 3600000 : 600000, tool_version: hasLock ? "npm; package-lock.json pins dependencies" : "npm; dependency lock not yet present, review before pinning" }))
  });
}

export function detectProjectPipeline(root, options = {}) {
  root = path.resolve(root);
  if (fs.existsSync(path.join(root, "package.json"))) return detectNpmPipeline(root, options);
  if (fs.existsSync(path.join(root, "pom.xml"))) {
    const testRoot = path.join(root, "src/test"); let count = 0; let inspected = 0;
    const visit = directory => {
      if (!fs.existsSync(directory)) return;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (++inspected > 5000) throw new Error("Maven test discovery exceeded its bounded scope; configure policy explicitly.");
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) visit(path.join(directory, entry.name));
        else if (/\.(java|kt)$/.test(entry.name)) {
          const source = path.join(directory, entry.name);
          if (fs.statSync(source).size <= 128 * 1024 && /@(?:Test|ParameterizedTest|RepeatedTest|SpringBootTest)|extends\s+TestCase/.test(fs.readFileSync(source, "utf8"))) count++;
        }
      }
    };
    visit(testRoot);
    if (!count) throw new Error("Maven manifest found but no readable src/test Java/Kotlin implementation. Configure real test commands explicitly.");
    const wrapper = path.join(root, "mvnw"); let command = "mvn";
    if (fs.existsSync(wrapper) && fs.lstatSync(wrapper).isFile() && !fs.lstatSync(wrapper).isSymbolicLink() && (fs.statSync(wrapper).mode & 0o111)) command = "./mvnw";
    return validateVerificationPolicy({ schema_version: 1, ...resourceDefaults(root), review_required: true,
      runner: { command: "codex", args: ["exec", "--sandbox", "workspace-write", "--json", "-"], timeout_ms: 600000, max_turns: 9, max_total_ms: 14400000 },
      protected_paths: ["pom.xml", "src/test", ".mvn", ...(command === "./mvnw" ? ["mvnw"] : [])],
      checks: [{ id: "maven-tests", tier: "fast", command, args: ["-B", "-ntp", "test"], kind: "test", required: true, commit: true, parser: "exit", timeout_ms: 600000, tool_version: "Maven/JDK resolved at execution; pom.xml pins project dependencies" },
        { id: "maven-package", tier: "handoff", command, args: ["-B", "-ntp", "package", "-DskipTests"], kind: "build", required: true, commit: false, parser: "exit", timeout_ms: 600000, tool_version: "Maven/JDK resolved at execution; pom.xml pins project dependencies" }] });
  }
  throw new Error("No supported executable pipeline detected. Configure .ai/verification.json with the project's actual test/build commands; supported detection is npm lockfiles or Maven with test sources.");
}

export function installDetectedPipeline(options) {
  const root = path.resolve(options.target ?? process.cwd()); const source = options.file ?? VERIFICATION_POLICY;
  const previous = fs.existsSync(path.join(root, source)) ? readDeliveryJson(root, source) : null;
  if (previous && !(previous.checks?.length === 1 && previous.checks[0].command === "configure-project-checks" && previous.checks[0].tool_version === "UNCONFIGURED")) throw new Error("Existing user policy is preserved. Use policy install without --detect or independently approved migration.");
  const policy = detectProjectPipeline(root);
  // Never change even a starter file if an operator has already pinned its content.
  if (controlEvents(root, "verification.policy").length) throw new Error("An existing pinned policy requires independent migration.");
  writeDeliveryJson(root, source, policy);
  return installVerificationPolicy({ ...options, target: root, file: source });
}
