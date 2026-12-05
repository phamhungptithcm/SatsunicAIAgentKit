import { spawnCommandSync } from "../../src/command.mjs";

export const SMOKE_COMMAND_TIMEOUT_MS = 180000;
// This child runs seven scenarios, each containing several bounded commands.
// It must not inherit the budget of a single npm/git invocation.
export const NPM_UPDATE_SUITE_TIMEOUT_MS = 900000;

export function runSmokeCommand(command, args, cwd, options = {}) {
  const timeout = options.timeout ?? SMOKE_COMMAND_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeout) || timeout <= 0) throw new Error("Smoke commands require a positive finite timeout.");
  const start = Date.now();
  const result = spawnCommandSync(command, args, {
    cwd, encoding: "utf8", input: options.input, timeout,
    maxBuffer: 8 * 1024 * 1024, env: options.env ?? process.env
  });
  if (result.error || result.status !== (options.expectedStatus ?? 0)) {
    const diagnostic = {
      status: result.status, signal: result.signal,
      error: result.error?.code ?? null, timeout_ms: timeout,
      elapsed_ms: Date.now() - start
    };
    throw new Error(`${command} ${args.join(" ")} failed: ${JSON.stringify(diagnostic)}\n${result.error?.message ?? ""}\nstdout:\n${result.stdout ?? ""}\nstderr:\n${result.stderr ?? ""}`, { cause: result.error });
  }
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
