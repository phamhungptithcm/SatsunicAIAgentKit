import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAdapterRegistry } from "../../src/adapter-sdk.mjs";

const catalogFile = fileURLToPath(new URL("./matrix.json", import.meta.url));
export function loadHarnessMatrix() { return JSON.parse(fs.readFileSync(catalogFile, "utf8")); }
export function validateHarnessMatrix(root, matrix = loadHarnessMatrix()) {
  const errors = [], ids = new Set(), mapped = new Set();
  if (matrix.schema_version !== 1 || !Array.isArray(matrix.rows) || !matrix.rows.length) throw new Error("Harness matrix must contain versioned rows.");
  for (const row of matrix.rows) {
    if (!/^[a-z][a-z0-9-]+$/.test(row.id) || ids.has(row.id)) errors.push(`Invalid or duplicate row: ${row.id}`);
    ids.add(row.id);
    if (!["LOCAL_BEHAVIOR", "REFERENCE_EXECUTION", "EXTERNAL_REQUIRED"].includes(row.level) || !row.area || !row.check_id || !row.expectation) errors.push(`Incomplete row: ${row.id}`);
    if (row.level === "LOCAL_BEHAVIOR" && !row.files?.length) errors.push(`Missing behavioral tests: ${row.id}`);
    for (const file of row.files ?? []) {
      if (!/^test\/[a-z0-9-]+\.test\.mjs$/.test(file) || !fs.existsSync(path.join(root, file))) errors.push(`Missing or unsafe test: ${file}`);
      if (mapped.has(file)) errors.push(`Test mapped twice: ${file}`);
      mapped.add(file);
    }
    if (row.script && !JSON.parse(fs.readFileSync(path.join(root, "package.json"))).scripts[row.script]) errors.push(`Missing command: ${row.script}`);
  }
  // Traverse nested test directories too: a new suite cannot silently escape the matrix.
  const visit = (dir) => {
    for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${item.name}`;
      if (item.isDirectory() && !["node_modules", "target", "dist", ".ai-agent-kit"].includes(item.name)) visit(rel);
      else if (item.isFile() && item.name.endsWith(".test.mjs") && !mapped.has(rel)) errors.push(`Unmapped test: ${rel}`);
    }
  };
  visit("test");
  for (const os of ["linux", "darwin", "win32"]) for (const node of [20, 22, 24]) if (!ids.has(`platform-${os}-node${node}`)) errors.push(`Missing platform: ${os}/Node${node}`);
  for (const adapter of loadAdapterRegistry().adapters) if (!ids.has(`host-${adapter.id}`)) errors.push(`Missing live host: ${adapter.id}`);
  if (errors.length) throw new Error(errors.join("\n"));
  return { schema_version: 1, status: "PASSED", rows: matrix.rows.length, mapped_test_files: mapped.size, scope: "INVENTORY_ONLY" };
}
