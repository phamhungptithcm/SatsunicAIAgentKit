import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hash, entryExists } from "./project.mjs";

export const TOOLCHAIN = JSON.parse(fs.readFileSync(new URL("./toolchain.json", import.meta.url), "utf8"));
export function writeQualificationTarget(state) {
  return { version: state.identity.version, format: state.identity.format, platform: process.platform, arch: process.arch, mxcliSha256: state.mxcli.sha256 };
}
export function isWriteQualified(state) {
  const target = writeQualificationTarget(state);
  return state.mxcli.platform === target.platform && state.mxcli.arch === target.arch && TOOLCHAIN.qualifiedWriteTargets.some(item => Object.entries(target).every(([key, value]) => item[key] === value));
}

export function acquireLock(file) {
  safeCache(file);
  try {
    const owner = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Number.isSafeInteger(owner.pid) && owner.pid > 0) {
      try { process.kill(owner.pid, 0); } catch (error) {
        if (error.code === "ESRCH" && fs.readFileSync(file, "utf8") === JSON.stringify(owner)) fs.unlinkSync(file);
      }
    }
  } catch (error) { if (!["ENOENT"].includes(error.code) && !(error instanceof SyntaxError)) throw error; }
  let fd;
  try { fd = fs.openSync(file, "wx", 0o600); } catch (error) {
    if (error.code === "EEXIST") throw new Error(`Mendix setup is already running or its lock cannot be verified: ${file}`);
    throw error;
  }
  const value = JSON.stringify({ pid: process.pid, token: crypto.randomUUID() });
  try { fs.writeFileSync(fd, value); } finally { fs.closeSync(fd); }
  return () => { if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === value) fs.unlinkSync(file); };
}
export async function runTool(command, args, { cwd, timeout = 30000, maxBytes = 2 * 1024 * 1024, signal, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Mendix operation cancelled.")); return; }
    const child = spawn(command, args, { cwd, env, shell: false, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", bytes = 0, failure;
    const terminate = message => {
      failure ??= new Error(message);
      if (!child.pid) return;
      if (process.platform === "win32") { spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", shell: false }).on("error", () => child.kill()); }
      else { try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") child.kill("SIGKILL"); } }
    };
    const cancel = () => terminate("Mendix operation cancelled.");
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => terminate("Mendix tool timed out; no automatic mutation retry was attempted."), timeout);
    for (const [stream, name] of [[child.stdout, "stdout"], [child.stderr, "stderr"]]) stream.on("data", data => {
      bytes += data.length;
      if (bytes > maxBytes) { terminate("Mendix tool output limit exceeded; narrow the query."); return; }
      if (name === "stdout") stdout += data; else stderr += data;
    });
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", cancel); };
    child.on("error", error => { cleanup(); reject(error); });
    child.on("close", code => { cleanup(); if (failure) reject(failure); else resolve({ code, stdout, stderr }); });
  });
}
export function requireSuccess(result, label) {
  if (result.code !== 0) throw new Error(`${label}: ${result.stderr.slice(-3000) || result.stdout.slice(-3000) || `exit ${result.code}`}`);
  return result.stdout;
}
function safeCache(directory) {
  let current = path.resolve(directory);
  while (true) {
    if (entryExists(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error("Mendix tool cache must not contain symbolic links.");
    const parent = path.dirname(current); if (current === parent) break; current = parent;
  }
}
export async function provisionMxcli({ cacheRoot, platform = process.platform, arch = process.arch, fetcher = fetch, execute = runTool } = {}) {
  const artifact = TOOLCHAIN.assets[`${platform}-${arch}`];
  if (!artifact) throw new Error(`No qualified mxcli artifact for ${platform}/${arch}.`);
  const directory = path.join(cacheRoot ?? path.join(os.homedir(), ".cache", "ai-agent-kit", "mendix"), TOOLCHAIN.mxcliVersion, `${platform}-${arch}`);
  safeCache(directory); fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, platform === "win32" ? "mxcli.exe" : "mxcli");
  if (entryExists(file)) {
    if (fs.lstatSync(file).isSymbolicLink() || hash(fs.readFileSync(file)) !== artifact.sha256) throw new Error("Cached mxcli checksum mismatch. Preserve it for inspection and retry with a clean tool cache.");
  } else {
    const lock = `${file}.lock`;
    let release;
    for (let attempt = 0; attempt < 120; attempt++) {
      try { release = acquireLock(lock); break; } catch (error) {
        if (!error.message.startsWith("Mendix setup is already running")) throw error;
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (fs.existsSync(file)) return provisionMxcli({ cacheRoot, platform, arch, fetcher, execute });
      }
    }
    if (!release) throw new Error(`Mendix tool download is already running. Retry after it finishes; lock: ${lock}`);
    const stage = `${file}.${crypto.randomUUID()}.part`;
    try {
      const response = await fetcher(artifact.url, { signal: AbortSignal.timeout(180000) });
      if (!response.ok) throw new Error(`mxcli download failed (HTTP ${response.status}); existing tools were preserved.`);
      const out = fs.openSync(stage, "wx", 0o700); let size = 0; const digest = crypto.createHash("sha256");
      try { for await (const chunk of response.body) { size += chunk.length; if (size > artifact.size) throw new Error("mxcli download exceeded its pinned size."); digest.update(chunk); fs.writeSync(out, chunk); } } finally { fs.closeSync(out); }
      if (size !== artifact.size || digest.digest("hex") !== artifact.sha256) throw new Error("Downloaded mxcli does not match the pinned checksum; it was not executed.");
      fs.renameSync(stage, file);
    } finally { fs.rmSync(stage, { force: true }); release(); }
  }
  const output = requireSuccess(await execute(file, ["--version"]), "mxcli probe failed");
  if (!output.includes(`version ${TOOLCHAIN.mxcliVersion} `)) throw new Error("mxcli version does not match the pinned runtime.");
  return { path: file, version: TOOLCHAIN.mxcliVersion, sha256: artifact.sha256, platform, arch };
}
export async function provisionValidator(mxcli, project, execute = runTool) {
  // The pinned upstream command reuses native Studio Pro on macOS/Windows and
  // provisions matching MxBuild on Linux; never force a Linux binary onto macOS.
  const setup = await execute(mxcli.path, ["setup", "mxbuild", "-p", project], { cwd: path.dirname(project), timeout: 240000 });
  if (setup.code !== 0) return { status: "UNAVAILABLE", reason: (setup.stderr || setup.stdout).slice(-3000), writeReady: false };
  const check = await execute(mxcli.path, ["docker", "check", "-p", project], { cwd: path.dirname(project), timeout: 180000 });
  return { status: check.code === 0 ? "PASSED" : "FAILED", output: (check.stdout + check.stderr).slice(-12000), writeReady: check.code === 0 };
}
export const RUNTIME_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
