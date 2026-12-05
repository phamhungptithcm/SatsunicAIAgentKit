import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { inspectInstallation } from '../src/inspection.mjs';
import { bootstrap } from '../src/bootstrap.mjs';
import { main } from '../src/cli.mjs';
import { applyUpdate, planUpdate } from '../src/update.mjs';
import { updateLatest } from '../src/update-latest.mjs';
import { runPostinstall } from '../src/postinstall.mjs';
import { findNonGitWorkingCopy, getStatus } from '../src/repository.mjs';
import { assertMendixRepositoryVersion, ignoreSvnRuntime } from '../src/mendix/repository.mjs';
import { discoverProject } from '../src/mendix/project.mjs';
const silent = {log(){}};
const noVcs = {run(command) { assert.ok(!['git','svn','hg','p4','tf','fossil'].includes(command), `Unexpected VCS command: ${command}`); return {code:127,stdout:'',stderr:'optional tool missing'}; }};
function fixture(t, marker = '.svn') {
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'aak-scm-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'README.md'),'# Existing project\n');
  fs.writeFileSync(path.join(root,'app.js'),'export const value = 1;\n');
  if(marker) {
    if(['.p4config','.fslckout','_FOSSIL_'].includes(marker)) fs.writeFileSync(path.join(root,marker),'existing VCS metadata');
    else {fs.mkdirSync(path.join(root,marker));fs.writeFileSync(path.join(root,marker,'sentinel'),'existing VCS metadata');}
  }
  return root;
}
for(const [marker,type] of [['.svn','svn']]) {
 test(`SCM install and update: ${type}, no VCS CLI required`,async t=>{
  const root=fixture(t,marker), initial=getStatus(noVcs,root);
  const logs=[];
  const result=await bootstrap({target:root,agents:'codex,claude'}, {runner:noVcs,io:{log:s=>logs.push(s)}});
  assert.equal(result.status,'success');
  const installation=JSON.parse(fs.readFileSync(path.join(root,'.ai-agent-kit/installation.json'),'utf8'));
  assert.equal(installation.sourceControl.type,type);assert.equal(installation.runtimeMode,'guidance');assert.equal(installation.repositoryCommit,null);
  assert.equal(inspectInstallation({target:root},{runner:noVcs}).governedImplementation,'UNAVAILABLE_SOURCE_CONTROL');
  assert.equal(fs.existsSync(path.join(root,'.gitignore')),false);assert.equal(fs.existsSync(path.join(root,'.git')),false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'.claude/settings.json'),'utf8')).hooks,{});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'.codex/hooks.json'),'utf8')).hooks,{});
  assert.match(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),/guidance mode/);
  assert.match(logs.join('\n'),/DONE/);assert.match(logs.join('\n'),/runtime mode: guidance/);
  fs.appendFileSync(path.join(root,'AGENTS.md'),'\nLocal instruction to preserve.\n');
  const updated=applyUpdate({target:root},{runner:noVcs,packageVersion:'2.2.0'});
  assert.equal(updated.status,'APPLIED');
  assert.match(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),/Local instruction to preserve/);
  assert.equal(fs.readFileSync(path.join(root,'app.js'),'utf8'),'export const value = 1;\n');
  const final=getStatus(noVcs,root);
  for(const name of ['README.md','app.js']) assert.equal(final.get(name),initial.get(name));
  if(marker) assert.equal(fs.readFileSync(path.join(root,marker,...(['.p4config','.fslckout'].includes(marker)?[]:['sentinel'])),'utf8'),'existing VCS metadata');
 });
}
test('SCM preview writes nothing and subdirectory updates find the installation',async t=>{
 const root=fixture(t), before=fs.readdirSync(root);
 await bootstrap({target:root,agents:'codex',dryRun:true},{runner:noVcs,io:silent});assert.deepEqual(fs.readdirSync(root),before);
 await bootstrap({target:root,agents:'codex'},{runner:noVcs,io:silent});
 fs.mkdirSync(path.join(root,'src'));
 assert.equal(planUpdate({target:path.join(root,'src')},{runner:noVcs}).repositoryRoot,root);
});
test('SCM nearest working copy wins over unrelated parent Git; mixed roots and symlinks fail',t=>{
 const root=fixture(t,null);fs.mkdirSync(path.join(root,'.git'));fs.mkdirSync(path.join(root,'child'));fs.mkdirSync(path.join(root,'child','.svn'));
 assert.equal(findNonGitWorkingCopy(path.join(root,'child')).root,path.join(root,'child'));
 fs.mkdirSync(path.join(root,'child','.git'));assert.throws(()=>findNonGitWorkingCopy(path.join(root,'child')),/Ambiguous/);
 fs.rmSync(path.join(root,'child','.git'),{recursive:true});fs.rmSync(path.join(root,'child','.svn'),{recursive:true});fs.symlinkSync(path.join(root,'.git'),path.join(root,'child','.svn'));
 assert.throws(()=>findNonGitWorkingCopy(path.join(root,'child')),/symlink/);
});
test('SCM rollback preserves source and existing configuration',async t=>{
 const root=fixture(t,'.svn');fs.writeFileSync(path.join(root,'AGENTS.md'),'User instructions\n');
 await assert.rejects(bootstrap({target:root,agents:'codex'},{runner:noVcs,io:silent,failStep:'after-write'}),/Injected/);
 assert.equal(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),'User instructions\n');assert.equal(fs.readFileSync(path.join(root,'app.js'),'utf8'),'export const value = 1;\n');
});
test('SCM preserves custom host hooks and does not overwrite local settings',async t=>{
 const root=fixture(t,'.svn');fs.mkdirSync(path.join(root,'.claude'));
 const custom={hooks:{Stop:[{hooks:[{type:'command',command:'custom-check'}]}]}};
 fs.writeFileSync(path.join(root,'.claude/settings.json'),JSON.stringify(custom));
 await bootstrap({target:root,agents:'claude'},{runner:noVcs,io:silent});
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'.claude/settings.json'),'utf8')).hooks,custom.hooks);
});
test('SCM npm lifecycle installs and upgrades without Git or Mendix',async t=>{
 const root=fixture(t,'.svn'),packageRoot=path.join(root,'node_modules/@hunpeolabs/ai-agent-kit');fs.mkdirSync(packageRoot,{recursive:true});
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({devDependencies:{'@hunpeolabs/ai-agent-kit':'^2.1.0'}}));
 for(const version of ['2.1.0','2.2.0']) await runPostinstall({initCwd:root,packageRoot,env:{npm_command:'update'},io:silent,deps:{runner:noVcs,packageVersion:version}});
 assert.equal(JSON.parse(fs.readFileSync(path.join(root,'.ai-agent-kit/installation.json'),'utf8')).version,'2.2.0');
});
test('SCM latest update preserves adapters and validates activation without Git',async t=>{
 const root=fixture(t,'.svn');await bootstrap({target:root,agents:'codex'},{runner:noVcs,io:silent,packageVersion:'2.1.0'});const calls=[];
 const result=updateLatest({target:root,apply:true},{runner:noVcs,io:silent,execute(args){calls.push(args);if(args[0]==='view') return {code:0,stdout:'"2.2.0"',stderr:''};const file=path.join(root,'.ai-agent-kit/installation.json'),installed=JSON.parse(fs.readFileSync(file,'utf8'));installed.version='2.2.0';fs.writeFileSync(file,JSON.stringify(installed));return {code:0,stdout:'',stderr:''};}});
 assert.equal(result.status,'UPDATED');assert.ok(calls[1].includes('codex'));assert.ok(!calls[1].includes('--mendix'));
});
test('SCM CLI update and status work without Git',async t=>{
 const root=fixture(t,'.svn');await bootstrap({target:root,agents:'codex'},{runner:noVcs,io:silent});
 assert.equal(await main(['update','--dry-run','--target',root],silent,{runner:noVcs}),0);
 assert.equal(await main(['status','--target',root],silent,{runner:noVcs}),0);
});
test('Mendix keeps its version-specific restriction separate from general SCM support',t=>{
 for(const version of ['8.18.0','9.24.0']) assert.doesNotThrow(()=>assertMendixRepositoryVersion({type:'svn'},{version}));
 for(const version of ['10.0.0','11.13.0','12.0.0']) assert.throws(()=>assertMendixRepositoryVersion({type:'svn'},{version}),/10\+ requires Git/);
 const root=fixture(t,'.svn');fs.writeFileSync(path.join(root,'App.mpr'),'model');fs.writeFileSync(path.join(root,'.svn','decoy.mpr'),'metadata');assert.equal(discoverProject(root),'App.mpr');
});
test('SCM concurrent source edits are detected and preserved during rollback',async t=>{
 const root=fixture(t,'.svn');let changed=false;
 const runner={run(command){assert.notEqual(command,'git');if(!changed){fs.writeFileSync(path.join(root,'app.js'),'Concurrent user edit\n');changed=true;}return {code:127,stdout:'',stderr:'missing'};}};
 await assert.rejects(bootstrap({target:root,agents:'codex'},{runner,io:silent}),/Application file changed/);
 assert.equal(fs.readFileSync(path.join(root,'app.js'),'utf8'),'Concurrent user edit\n');
});
test('SVN preserves unrelated files and all host entry points use guidance',async t=>{
 const root=fixture(t);fs.mkdirSync(path.join(root,'.custom-vcs'));fs.writeFileSync(path.join(root,'.custom-vcs','history'),'preserve');
 await bootstrap({target:root,agents:'all'},{runner:noVcs,io:silent});
 for(const name of ['AGENTS.md','CLAUDE.md','GEMINI.md','CONVENTIONS.md','.github/copilot-instructions.md','.cursor/rules/ai-agent-kit.mdc','.continue/rules/ai-agent-kit.md','.amazonq/rules/ai-agent-kit.md','.clinerules/ai-agent-kit.md','.junie/AGENTS.md']) assert.match(fs.readFileSync(path.join(root,name),'utf8'),/guidance mode/,name);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'.github/hooks/ai-agent-kit.json'),'utf8')).hooks,{});
 assert.equal(fs.readFileSync(path.join(root,'.custom-vcs','history'),'utf8'),'preserve');
});
test('SVN exclusion preserves custom patterns and is idempotent',t=>{
 const root=fixture(t,'.svn');let value='*.log\ncustom-folder\n',writes=0;
 const runner={run(command,args){assert.equal(command,'svn');const stdout=args[0]==='status'?'<status></status>':args[0]==='proplist'?'<properties><property name="svn:ignore"/></properties>':args[0]==='propget'?value:'';
 if(args[0]==='propset'){value=fs.readFileSync(args[3],'utf8');writes++;}return {code:0,stdout,stderr:''};}};
 ignoreSvnRuntime(root,runner);ignoreSvnRuntime(root,runner);
 assert.equal(value,'*.log\ncustom-folder\n.ai-agent-kit\n');assert.equal(writes,1);
});
test('SVN exclusion refuses tracked runtime files and failed property reads',t=>{
 const root=fixture(t,'.svn');let calls=0;
 assert.throws(()=>ignoreSvnRuntime(root,{run(){calls++;return {code:0,stdout:'<status><wc-status item="normal"/></status>'};}}),/unversioned/);assert.equal(calls,1);
 assert.throws(()=>ignoreSvnRuntime(root,{run(command,args){return args[0]==='status'?{code:0,stdout:'<status/>'}:{code:1,stdout:'',stderr:'broken working copy'};}}),/properties/);
});

for (const marker of ['.hg', '.p4config', '.p4root', '$tf', '.fslckout', '_FOSSIL_', '_darcs', '.bzr', '.jj', null, '.custom-vcs']) {
 test(`Unsupported working copy is rejected without writes: ${marker ?? 'no source control'}`, async t => {
  const root = fixture(t, marker), before = fs.readdirSync(root);
  await assert.rejects(bootstrap({target: root, agents: 'codex'}, {runner: noVcs, io: silent}), /supports Git and SVN|No Git or SVN/);
  assert.deepEqual(fs.readdirSync(root), before);
  assert.equal(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), 'export const value = 1;\n');
  assert.equal(fs.existsSync(path.join(root, '.ai-agent-kit')), false);
 });
}
test('Unsupported nested checkout cannot resolve to a parent Git repository', t => {
 const root = fixture(t, null); fs.mkdirSync(path.join(root, '.git'));
 const child = path.join(root, 'child'); fs.mkdirSync(child); fs.mkdirSync(path.join(child, '.hg'));
 assert.throws(() => findNonGitWorkingCopy(child), /Unsupported source control/);
});
test('Existing unsupported installation cannot bypass provider validation on update', t => {
 const root = fixture(t, '.hg'); fs.mkdirSync(path.join(root, '.ai-agent-kit'));
 const file = path.join(root, '.ai-agent-kit/installation.json');
 const content = JSON.stringify({sourceControl: {type: 'mercurial'}, runtimeMode: 'guidance'}); fs.writeFileSync(file, content);
 assert.throws(() => planUpdate({target: root}, {runner: noVcs}), /Unsupported source control/);
 assert.equal(fs.readFileSync(file, 'utf8'), content);
});
