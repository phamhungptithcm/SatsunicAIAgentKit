import { spawnSync } from "node:child_process";
for (const command of ["svn", "svnadmin"]) {
  const result = spawnSync(command, ["--version", "--quiet"], { encoding: "utf8" });
  if (result.status !== 0) { console.error(`${command} is required for native SVN qualification; this check cannot pass with skipped scenarios.`); process.exit(1); }
  console.log(`${command}: ${result.stdout.trim()}`);
}
const result = spawnSync(process.execPath, ["--test", "test/svn-native.test.mjs"], { stdio: "inherit", env: { ...process.env, AAK_REQUIRE_SVN: "1" } });
process.exit(result.status ?? 1);
