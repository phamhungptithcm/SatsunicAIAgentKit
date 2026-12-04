import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inspectPostinstall } from "../src/postinstall.mjs";
import { updateLatest } from "../src/update-latest.mjs";

const PACKAGE = "@hunpeolabs/ai-agent-kit";
function fixture(t, spec = "^2.0.0", field = "devDependencies") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aak-npm-update-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, ".git")); // Git commands are supplied by the test runner.
  fs.mkdirSync(path.join(root, ".ai-agent-kit"));
  fs.mkdirSync(path.join(root, "src", "feature"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ [field]: { [PACKAGE]: spec } }));
  fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.0.0", adapters: { codex: true } }));
  return root;
}

test("N01: npm update activates existing direct dependencies of every supported type", t => {
  for (const field of ["dependencies", "devDependencies", "optionalDependencies"]) {
    const root = fixture(t, "^2.0.0", field);
    const inspection = inspectPostinstall({ initCwd: root, packageRoot: path.join(root, "node_modules", PACKAGE), env: { npm_command: "update" } });
    assert.equal(inspection.reason, "already-activated"); assert.equal(inspection.dependencyField, field);
  }
});

test("N02: npm update from a source subdirectory still activates the owning project", t => {
  const root = fixture(t);
  const inspection = inspectPostinstall({ initCwd: path.join(root, "src/feature"), packageRoot: path.join(root, "node_modules", PACKAGE), env: { npm_command: "update" } });
  assert.equal(inspection.target, root); assert.equal(inspection.reason, "already-activated");
});

test("N03: transient or unrelated runtimes cannot activate the project dependency", t => {
  const root = fixture(t), unrelated = fixture(t);
  for (const packageRoot of [path.join(unrelated, "node_modules", PACKAGE), path.join(root, "node_modules/other/node_modules", PACKAGE)]) {
    assert.equal(inspectPostinstall({ initCwd: root, packageRoot, env: { npm_command: "update" } }).reason, "not-a-project-install");
  }
});

test("N04: chat updates keep caret and tilde preferences so future npm update remains usable", t => {
  for (const [spec, expected] of [["^2.0.0", "--save-prefix=^"], ["~2.0.0", "--save-prefix=~"], ["2.0.0", "--save-exact"]]) {
    const root = fixture(t, spec), calls = [];
    updateLatest({ target: root }, {
      runner: { run: () => ({ code: 0, stdout: root, stderr: "" }) }, io: { log() {} },
      execute(args) {
        calls.push(args);
        if (args[0] === "view") return { code: 0, stdout: '"2.1.0"', stderr: "" };
        fs.mkdirSync(path.join(root, "node_modules", PACKAGE), { recursive: true });
        fs.writeFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), JSON.stringify({ version: "2.1.0" }));
        fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.1.0" }));
        return { code: 0, stdout: "", stderr: "" };
      }
    });
    assert.ok(calls[1].includes(`${PACKAGE}@2.1.0`));
    assert.ok(calls[1].includes(expected), `${spec}: ${calls[1].join(" ")}`);
    if (spec[0] !== "2") assert.ok(calls[1].includes("--save-exact=false"));
  }
});


test("N05: a hoisted direct dependency remains recognized when npm runs inside its workspace", t => {
  const root = fixture(t), member = path.join(root, "src/feature");
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ private: true, workspaces: ["src/feature"] }));
  fs.writeFileSync(path.join(member, "package.json"), JSON.stringify({ name: "member", devDependencies: { [PACKAGE]: "^2.0.0" } }));
  const inspection = inspectPostinstall({ initCwd: member, packageRoot: path.join(root, "node_modules", PACKAGE), env: { npm_command: "update" } });
  assert.equal(inspection.target, root); assert.equal(inspection.dependencyField, "devDependencies");
  assert.equal(inspection.reason, "already-activated");
});


test("N06: metadata matching latest cannot hide a rolled-back or missing npm dependency", t => {
  const root = fixture(t), calls = [];
  fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.1.0", adapters: { codex: true } }));
  const result = updateLatest({ target: root }, {
    runner: { run: () => ({ code: 0, stdout: root, stderr: "" }) }, io: { log() {} },
    execute(args) {
      calls.push(args);
      if (args[0] === "install") {
        fs.mkdirSync(path.join(root, "node_modules", PACKAGE), { recursive: true });
        fs.writeFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), JSON.stringify({ version: "2.1.0" }));
      }
      return { code: 0, stdout: args[0] === "view" ? '\"2.1.0\"' : "", stderr: "" };
    }
  });
  assert.equal(result.status, "UPDATED");
  assert.deepEqual(calls.map(args => args[0]), ["view", "install", "exec"]);
});


test("N07: successful npm exit without the requested dependency never produces DONE", t => {
  const root = fixture(t), logs = [];
  assert.throws(() => updateLatest({ target: root }, {
    runner: { run: () => ({ code: 0, stdout: root, stderr: "" }) }, io: { log: message => logs.push(message) },
    execute(args) {
      if (args[0] !== "view") fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.1.0" }));
      return { code: 0, stdout: args[0] === "view" ? '\"2.1.0\"' : "", stderr: "" };
    }
  }), /project dependency is missing/);
  assert.ok(!logs.some(line => line.startsWith("DONE")));
});

test("N08: Mendix opt-in survives dependency activation without being passed as an npm flag", t => {
  const root = fixture(t), calls = [];
  updateLatest({ target: root, mendix: true, mendixProject: "apps/Orders.mpr" }, {
    runner: { run: () => ({ code: 0, stdout: root, stderr: "" }) }, io: { log() {} },
    execute(args) {
      calls.push(args);
      if (args[0] === "view") return { code: 0, stdout: '"2.1.0"', stderr: "" };
      fs.mkdirSync(path.join(root, "node_modules", PACKAGE), { recursive: true });
      fs.writeFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), JSON.stringify({ version: "2.1.0" }));
      fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.1.0" }));
      return { code: 0, stdout: "", stderr: "" };
    }
  });
  assert.equal(calls.find(args => args[0] === "install").includes("--mendix"), false);
  const activation = calls.find(args => args[0] === "exec"); assert.ok(activation.indexOf("--mendix") > activation.indexOf("--"));
  assert.equal(activation[activation.indexOf("--mendix-project") + 1], "apps/Orders.mpr");
});
test("N09: enabling Mendix on an already newer kit never downgrades it", t => {
  const root = fixture(t), calls = [];
  fs.writeFileSync(path.join(root, ".ai-agent-kit/installation.json"), JSON.stringify({ version: "2.2.0", adapters: { codex: true } }));
  updateLatest({ target: root, mendix: true }, {
    runner: { run: () => ({ code: 0, stdout: root, stderr: "" }) }, io: { log() {} },
    execute(args) {
      calls.push(args); if (args[0] === "view") return { code: 0, stdout: '"2.1.0"', stderr: "" };
      fs.mkdirSync(path.join(root, "node_modules", PACKAGE), { recursive: true });
      fs.writeFileSync(path.join(root, "node_modules", PACKAGE, "package.json"), JSON.stringify({ version: "2.2.0" }));
      return { code: 0, stdout: "", stderr: "" };
    }
  });
  assert.ok(calls[1].includes(`${PACKAGE}@2.2.0`)); assert.ok(calls.at(-1).includes("--mendix"));
});
