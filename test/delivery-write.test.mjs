import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDeliveryJson, writeDeliveryJson } from "../src/delivery-evidence.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-delivery-write-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeDeliveryJson(root, "receipt.json", { revision: 1 });
  return root;
}

for (const code of ["EPERM", "EACCES", "EBUSY"]) {
  test(`delivery JSON retries transient Windows ${code} without removing the old file`, (t) => {
    const root = fixture(t); let calls = 0; const waits = []; const sources = new Set();
    writeDeliveryJson(root, "receipt.json", { revision: 2 }, {
      platform: "win32", wait: (ms) => waits.push(ms),
      renameSync: (from, to) => {
        calls += 1; sources.add(from);
        assert.deepEqual(readDeliveryJson(root, "receipt.json"), { revision: 1 });
        assert.deepEqual(JSON.parse(fs.readFileSync(from, "utf8")), { revision: 2 });
        if (calls < 3) throw Object.assign(new Error("sharing violation"), { code });
        fs.renameSync(from, to);
      }
    });
    assert.equal(calls, 3); assert.equal(sources.size, 1); assert.deepEqual(waits, [50, 50]);
    assert.deepEqual(readDeliveryJson(root, "receipt.json"), { revision: 2 });
    assert.deepEqual(fs.readdirSync(root), ["receipt.json"]);
  });
}

test("persistent Windows denial exhausts the retry budget, preserves the original and cleans the temporary file", (t) => {
  const root = fixture(t); let calls = 0; let waited = 0;
  const failure = Object.assign(new Error("persistent denial"), { code: "EPERM" });
  assert.throws(() => writeDeliveryJson(root, "receipt.json", { revision: 2 }, {
    platform: "win32", wait: (ms) => { waited += ms; },
    renameSync: () => { calls += 1; throw failure; }
  }), (error) => error === failure);
  assert.equal(calls, 21); assert.equal(waited, 1000);
  assert.deepEqual(readDeliveryJson(root, "receipt.json"), { revision: 1 });
  assert.deepEqual(fs.readdirSync(root), ["receipt.json"]);
});

for (const [platform, code] of [["linux", "EPERM"], ["darwin", "EACCES"], ["win32", "ENOSPC"], ["win32", "ENOENT"]]) {
  test(`delivery JSON fails immediately for ${platform} ${code}`, (t) => {
    const root = fixture(t); let calls = 0;
    const failure = Object.assign(new Error("write failure"), { code });
    assert.throws(() => writeDeliveryJson(root, "receipt.json", { revision: 2 }, {
      platform, wait: () => assert.fail("unexpected retry"),
      renameSync: () => { calls += 1; throw failure; }
    }), (error) => error === failure);
    assert.equal(calls, 1);
    assert.deepEqual(readDeliveryJson(root, "receipt.json"), { revision: 1 });
    assert.deepEqual(fs.readdirSync(root), ["receipt.json"]);
  });
}
