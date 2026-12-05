import path from "node:path";
import { pathToFileURL } from "node:url";
try {
  const { createBridge } = await import(pathToFileURL(path.resolve(".ai-agent-kit/mendix/runtime/bridge.mjs")).href);
  const result = await createBridge(process.cwd())("mendix_validate", {});
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(`Mendix model validation unavailable or failed: ${error.message}. Ask your agent to finish the Mendix integration setup; model consistency does not replace behavior tests.`);
  process.exitCode = 1;
}
