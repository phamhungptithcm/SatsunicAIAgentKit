#!/usr/bin/env node
// The installer binds this entrypoint to its exact local package version.
let runtime;
try {
  runtime = await import("@hunpeolabs/ai-agent-kit/dist/src/cli.mjs");
} catch (error) {
  console.error(`AI Agent Kit runtime could not load: ${error.message}\nIf the installed runtime moved or its cache was removed, rerun the original pinned install command to repair the binding.`);
  process.exitCode = 1;
}
if (runtime) {
  try {
    const code = await runtime.main(process.argv.slice(2));
    if (Number.isInteger(code) && code !== 0) process.exitCode = code;
  } catch (error) {
    console.error(`AI Agent Kit: ${error.message}`);
    process.exitCode = 1;
  }
}
