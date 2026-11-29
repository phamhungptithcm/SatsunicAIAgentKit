import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { generateSbom } from "./generate-sbom.mjs";

execFileSync("python3", ["assets/enterprise-ai-agent-os/.ai/scripts/sync_agent_assets.py"], { stdio: "inherit" });
const dist = "dist";
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.cpSync("bin", path.join(dist, "bin"), { recursive: true });
fs.cpSync("src", path.join(dist, "src"), { recursive: true });
generateSbom();
console.log("build complete");
