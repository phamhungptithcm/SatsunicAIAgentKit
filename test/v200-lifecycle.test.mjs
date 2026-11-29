import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bootstrap } from '../src/bootstrap.mjs';
import { main } from '../src/cli.mjs';
import { uninstallInstallation } from '../src/inspection.mjs';

const run = (cwd, args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const runner = { run(command, args, opts) { if (command !== 'git') return { code: 1, stdout: '', stderr: 'unavailable fixture tool' }; const r = spawnSync(command, args, { cwd: opts.cwd, encoding: 'utf8' }); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; } };
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aak-lifecycle-v2-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  run(root, ['init']); run(root, ['config', 'user.name', 'Fixture']); run(root, ['config', 'user.email', 'fixture@example.test']);
  fs.mkdirSync(path.join(root, 'src')); fs.writeFileSync(path.join(root, 'src/main.mjs'), 'export const original = 1;\n');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Human instructions\nPreserve this.\n');
  run(root, ['add', '.']); run(root, ['commit', '-m', 'initial']);
  await bootstrap({ target: root, agents: 'codex', nonInteractive: true }, { runner, io: { log() {} } });
  return root;
}

test('uninstall public CLI removes only owned unchanged files and recovery preserves history', async t => {
  const root = await fixture(t);
  const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  fs.appendFileSync(path.join(root, '.ai/core/quality-gates.md'), '\nUser customization\n');
  fs.mkdirSync(path.join(root, '.ai-agent-kit/runtime/tasks'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ai-agent-kit/runtime/tasks/HISTORY.json'), '{"approval":"preserve"}');
  const outputs = []; const io = { log: value => outputs.push(value) };
  assert.equal(await main(['uninstall', '--apply', '--target', root], io, { runner }), 0);
  const report = JSON.parse(outputs.at(-1)); assert.equal(report.status, 'UNINSTALLED');
  assert.match(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), /Human instructions/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), /BEGIN @hunpeolabs/);
  assert.match(fs.readFileSync(path.join(root, '.ai/core/quality-gates.md'), 'utf8'), /User customization/);
  assert.equal(fs.readFileSync(path.join(root, 'src/main.mjs'), 'utf8'), 'export const original = 1;\n');
  assert.ok(fs.existsSync(path.join(root, '.ai/verification.json')));
  assert.ok(fs.existsSync(path.join(root, '.ai-agent-kit/runtime/tasks/HISTORY.json')));
  await main(['uninstall', '--recover', report.id, '--target', root], io, { runner });
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), agents);
  assert.ok(fs.existsSync(path.join(root, '.ai-agent-kit/installation.json')));
  await main(['uninstall', '--recover', report.id, '--target', root], io, { runner });
  assert.equal(JSON.parse(outputs.at(-1)).status, 'RECOVERED');
});

test('uninstall interruption rolls back and recovery refuses intervening edits', async t => {
  const root = await fixture(t); const before = fs.readFileSync(path.join(root, 'AGENTS.md'));
  assert.throws(() => uninstallInstallation({ target: root, apply: true }, { runner, failAfterWrites: 2 }), /Injected/);
  assert.deepEqual(fs.readFileSync(path.join(root, 'AGENTS.md')), before);
  const report = uninstallInstallation({ target: root, apply: true }, { runner });
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'New user edit after uninstall');
  await assert.rejects(main(['uninstall', '--recover', report.id, '--target', root], { log() {} }, { runner }), /intervening edits/);
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), 'New user edit after uninstall');
});

test('doctor JSON exposes readonly context and setup never starts product discovery', async t => {
  const root = await fixture(t); const output = [];
  const before = run(root, ['status', '--porcelain=v1', '--untracked-files=all']);
  await main(['doctor', '--target', root, '--format', 'json'], { log: value => output.push(value) }, { runner });
  assert.equal(JSON.parse(output[0]).projectContext.project_state, 'existing_implementation');
  assert.equal(run(root, ['status', '--porcelain=v1', '--untracked-files=all']), before);
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit/product')), false);
});
