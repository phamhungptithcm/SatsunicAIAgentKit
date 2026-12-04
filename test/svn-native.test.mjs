import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { inspectSvn, createSvnCheckpoint, planSvnRestore, restoreSvnCheckpoint, recoverSvnRestore, resolveSvnConflict, parseSvnStatus } from '../src/svn.mjs';
import { sourceControlCommand } from '../src/source-control-command.mjs';
const native = spawnSync('svnadmin', ['--version', '--quiet']).status === 0;
const live = (name, fn) => test(name, {skip: native ? false : 'Native SVN/SVNadmin unavailable; run the isolated SVN harness.'}, fn);
function cmd(root, command, args) { const r=spawnSync(command,args,{cwd:root,encoding:'utf8'});assert.equal(r.status,0,`${command} ${args.join(' ')}: ${r.stderr}`);return r.stdout; }
const svn=(root,...args)=>cmd(root,'svn',[...args,'--non-interactive','--no-auth-cache']);
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function fixture(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aak-real-svn-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 cmd(dir,'svnadmin',['create',path.join(dir,'repo')]);const url=pathToFileURL(path.join(dir,'repo')).href;
 svn(dir,'checkout',url,'wc');const root=path.join(dir,'wc');
 for(const file of ['app.txt','other.txt','space & quote\' @ file.txt'])fs.writeFileSync(path.join(root,file),'base\n');
 fs.writeFileSync(path.join(root,'binary.bin'),Buffer.from([0,1,2,255]));
 svn(root,'add','--force','.');svn(root,'commit','-m','baseline');svn(root,'update');
 svn(dir,'checkout',url,'other');return {root,other:path.join(dir,'other'),dir};
}
const plan=(root,id)=>planSvnRestore({target:root,checkpoint:id});
const restore=(root,id)=>restoreSvnCheckpoint({target:root,checkpoint:id,expected:plan(root,id).expected});
live('SVN native status and diff include text, property, add/delete and special filenames',t=>{
 const {root}=fixture(t);fs.writeFileSync(path.join(root,'app.txt'),'local\n');svn(root,'propset','custom:note','hello','app.txt');svn(root,'delete','other.txt');fs.writeFileSync(path.join(root,'new.txt'),'new');svn(root,'add','new.txt');
 const result=inspectSvn({target:root});assert.ok(result.diff.includes('+local'));assert.ok(result.diff.includes('custom:note'));assert.equal(result.entries.find(e=>e.path==='other.txt').item,'deleted');assert.equal(result.entries.find(e=>e.path==='new.txt').item,'added');assert.equal(result.conflicts.length,0);
 const checkpoint=createSvnCheckpoint({target:root,paths:["space & quote' @ file.txt"]});assert.equal(checkpoint.status,'CHECKPOINT_CREATED');
});
live('SVN restore preserves preexisting edits, binary bytes, properties and permissions; undo works',t=>{
 const {root}=fixture(t);fs.writeFileSync(path.join(root,'app.txt'),'user edit\n');svn(root,'propset','custom:note','user property','app.txt');
 const paths=['app.txt','binary.bin'];const cp=createSvnCheckpoint({target:root,paths});
 fs.writeFileSync(path.join(root,'app.txt'),'agent edit\n');svn(root,'propset','custom:note','agent property','app.txt');svn(root,'propset','custom:new','remove me','app.txt');fs.chmodSync(path.join(root,'app.txt'),0o700);fs.writeFileSync(path.join(root,'binary.bin'),Buffer.from([3,4,0]));
 const result=restore(root,cp.id);assert.equal(result.status,'RESTORED');assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'user edit\n');assert.equal(svn(root,'propget','custom:note','app.txt').trim(),'user property');assert.deepEqual(fs.readFileSync(path.join(root,'binary.bin')),Buffer.from([0,1,2,255]));
 restore(root,result.undoCheckpoint);assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'agent edit\n');assert.equal(svn(root,'propget','custom:note','app.txt').trim(),'agent property');
});
live('SVN checkpoint handles new, added, missing and scheduled deleted files without changing schedules',t=>{
 const {root}=fixture(t);fs.writeFileSync(path.join(root,'new.txt'),'untracked');fs.writeFileSync(path.join(root,'added.txt'),'added');svn(root,'add','added.txt');svn(root,'delete','other.txt');fs.unlinkSync(path.join(root,'app.txt'));
 const cp=createSvnCheckpoint({target:root,paths:['new.txt','added.txt','other.txt','app.txt','future.txt']});
 for(const file of ['new.txt','added.txt','other.txt','app.txt','future.txt'])fs.writeFileSync(path.join(root,file),'later');
 restore(root,cp.id);assert.equal(fs.readFileSync(path.join(root,'new.txt'),'utf8'),'untracked');assert.equal(fs.existsSync(path.join(root,'future.txt')),false);assert.equal(fs.existsSync(path.join(root,'app.txt')),false);assert.equal(inspectSvn({target:root}).entries.find(e=>e.path==='other.txt').item,'deleted');
});
live('SVN stale restore previews preserve concurrent changes',t=>{
 const {root}=fixture(t),cp=createSvnCheckpoint({target:root,paths:['app.txt']});fs.writeFileSync(path.join(root,'app.txt'),'agent');const preview=plan(root,cp.id);fs.writeFileSync(path.join(root,'app.txt'),'concurrent user');
 assert.throws(()=>restoreSvnCheckpoint({target:root,checkpoint:cp.id,expected:preview.expected}),/stale/);assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'concurrent user');
});
live('SVN interrupted multi-file restore resumes and remains idempotent',t=>{
 const {root}=fixture(t),cp=createSvnCheckpoint({target:root,paths:['app.txt','other.txt']});for(const f of ['app.txt','other.txt'])fs.writeFileSync(path.join(root,f),'agent');
 assert.throws(()=>restoreSvnCheckpoint({target:root,checkpoint:cp.id,expected:plan(root,cp.id).expected},{afterFile(){throw new Error('injected interruption');}}),/injected/);
 assert.equal(recoverSvnRestore({target:root}).status,'RESTORED');assert.equal(recoverSvnRestore({target:root}).status,'ALREADY_RESTORED');assert.equal(fs.readFileSync(path.join(root,'other.txt'),'utf8'),'base\n');
});
live('SVN interrupted restore refuses concurrent edits and retains both checkpoints',t=>{
 const {root}=fixture(t),cp=createSvnCheckpoint({target:root,paths:['app.txt','other.txt']});for(const f of ['app.txt','other.txt'])fs.writeFileSync(path.join(root,f),'agent');
 assert.throws(()=>restoreSvnCheckpoint({target:root,checkpoint:cp.id,expected:plan(root,cp.id).expected},{afterFile(){throw new Error('interruption');}}));fs.writeFileSync(path.join(root,'other.txt'),'concurrent');
 assert.throws(()=>recoverSvnRestore({target:root}),/Concurrent/);assert.equal(fs.readFileSync(path.join(root,'other.txt'),'utf8'),'concurrent');assert.ok(fs.readdirSync(path.join(root,'.ai-agent-kit/svn')).filter(n=>n.endsWith('.json')).length>=3);
});
live('SVN restore rejects changed base revisions and changed schedules',t=>{
 const {root,other}=fixture(t),cp=createSvnCheckpoint({target:root,paths:['app.txt']});svn(root,'delete','app.txt');assert.throws(()=>plan(root,cp.id),/binding changed/);svn(root,'revert','app.txt');
 fs.writeFileSync(path.join(other,'app.txt'),'incoming\n');svn(other,'commit','-m','incoming');svn(root,'update');assert.throws(()=>plan(root,cp.id),/binding changed/);
});
function conflict(f) { fs.writeFileSync(path.join(f.root,'app.txt'),'local\n');fs.writeFileSync(path.join(f.other,'app.txt'),'incoming\n');svn(f.other,'commit','-m','incoming');svn(f.root,'update','--accept','postpone'); }
live('SVN real text conflict is detected, reviewed, backed up and resolved without losing merged text',t=>{
 const f=fixture(t);conflict(f);assert.equal(inspectSvn({target:f.root}).conflicts.length,1);
 assert.throws(()=>createSvnCheckpoint({target:f.root,paths:['app.txt']}),/needs review/);
 assert.throws(()=>resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:digest(path.join(f.root,'app.txt'))}),/markers/);
 fs.writeFileSync(path.join(f.root,'app.txt'),'reviewed local + incoming\n');const result=resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:digest(path.join(f.root,'app.txt'))});
 assert.equal(result.status,'RESOLVED');assert.equal(inspectSvn({target:f.root}).conflicts.length,0);const backup=JSON.parse(fs.readFileSync(path.join(f.root,result.backup)));assert.equal(backup.artifacts.length,3);assert.equal(fs.readFileSync(path.join(f.root,'app.txt'),'utf8'),'reviewed local + incoming\n');
});
live('SVN resolve rejects stale content and tree/property conflicts',t=>{
 const f=fixture(t);conflict(f);fs.writeFileSync(path.join(f.root,'app.txt'),'reviewed');assert.throws(()=>resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:'0'.repeat(64)}),/changed/);
 svn(f.root,'revert','app.txt');svn(f.root,'propset','custom:p','ours','app.txt');svn(f.other,'propset','custom:p','theirs','app.txt');svn(f.other,'commit','-m','property');svn(f.root,'update','--accept','postpone');assert.throws(()=>resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:digest(path.join(f.root,'app.txt'))}),/property conflicts/);
});
live('SVN paths, symlinks, hardlinks, metadata, oversized files and tampered backups fail safely',t=>{
 const {root}=fixture(t);for(const name of ['../outside','.svn/wc.db','.ai-agent-kit/secret','/etc/passwd','./app.txt']) assert.throws(()=>createSvnCheckpoint({target:root,paths:[name]}),/relative file/);
 fs.symlinkSync(path.join(root,'app.txt'),path.join(root,'link'));assert.throws(()=>createSvnCheckpoint({target:root,paths:['link']}),/Symlinks/);
 fs.linkSync(path.join(root,'app.txt'),path.join(root,'hardlink'));assert.throws(()=>createSvnCheckpoint({target:root,paths:['hardlink']}),/one link/);fs.unlinkSync(path.join(root,'hardlink'));
 const cp=createSvnCheckpoint({target:root,paths:['app.txt']});const record=path.join(root,'.ai-agent-kit/svn',cp.id+'.json');fs.appendFileSync(record,'bad');assert.throws(()=>plan(root,cp.id));assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'base\n');
 const huge=path.join(root,'huge');fs.writeFileSync(huge,'');fs.truncateSync(huge,33*1024*1024);assert.throws(()=>createSvnCheckpoint({target:root,paths:['huge']}),/32 MiB/);
});
live('SVN versioned runtime, storage symlinks and overlapping operations are rejected',t=>{
 const {root}=fixture(t);fs.mkdirSync(path.join(root,'.ai-agent-kit'));svn(root,'add','.ai-agent-kit');assert.throws(()=>createSvnCheckpoint({target:root,paths:['app.txt']}),/unversioned/);svn(root,'revert','.ai-agent-kit');fs.rmSync(path.join(root,'.ai-agent-kit'),{recursive:true});fs.symlinkSync(os.tmpdir(),path.join(root,'.ai-agent-kit'),'junction');assert.throws(()=>createSvnCheckpoint({target:root,paths:['app.txt']}),/symlink/);fs.unlinkSync(path.join(root,'.ai-agent-kit'));
 createSvnCheckpoint({target:root,paths:['app.txt']});fs.writeFileSync(path.join(root,'.ai-agent-kit/svn/lock'),'existing lock');assert.throws(()=>createSvnCheckpoint({target:root,paths:['app.txt']}),/holds/);
});
live('SVN agent runtime dispatch reaches native operations with no user CLI setup',t=>{
 const {root}=fixture(t);assert.equal(sourceControlCommand(['inspect','--target',root]).provider,'svn');const cp=sourceControlCommand(['checkpoint','--target',root,'--path','app.txt']);assert.equal(cp.status,'CHECKPOINT_CREATED');assert.throws(()=>sourceControlCommand(['checkpoint','--target',root,'--unknown','x']),/Invalid/);
});
test('SVN XML rejects external entities and decodes escaped filenames',()=>{
 assert.throws(()=>parseSvnStatus('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><status/>'),/Invalid/);
 assert.equal(parseSvnStatus('<status><entry path="a &amp; b"><wc-status item="modified" props="none"/></entry></status>')[0].path,'a & b');
});
live('SVN real tree conflicts remain unresolved until native review',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.root,'app.txt'),'local edit\n');svn(f.other,'delete','app.txt');svn(f.other,'commit','-m','delete');svn(f.root,'update','--accept','postpone');
 assert.ok(inspectSvn({target:f.root}).conflicts.some(e=>e['tree-conflicted']==='true'));
 assert.throws(()=>resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:digest(path.join(f.root,'app.txt'))}),/Tree and property/);assert.equal(fs.readFileSync(path.join(f.root,'app.txt'),'utf8'),'local edit\n');
});
live('SVN checkpoints reject nested working copies and switched files',t=>{
 const f=fixture(t);const url=pathToFileURL(path.join(f.dir,'repo')).href;svn(f.dir,'checkout',url,path.join(f.root,'nested'));
 assert.throws(()=>createSvnCheckpoint({target:f.root,paths:['nested/app.txt']}),/Nested working copies/);
 svn(f.root,'copy',`${url}/app.txt`,`${url}/branch.txt`,'-m','branch file');
 svn(f.root,'switch','--ignore-ancestry',`${url}/branch.txt`,'app.txt');
 assert.throws(()=>createSvnCheckpoint({target:f.root,paths:['app.txt']}),/needs review/);
});
live('SVN checkpoints bind repository identity and detect hash corruption',t=>{
 const f=fixture(t),g=fixture(t),cp=createSvnCheckpoint({target:f.root,paths:['app.txt']});fs.mkdirSync(path.join(g.root,'.ai-agent-kit/svn'),{recursive:true});const source=path.join(f.root,'.ai-agent-kit/svn',cp.id+'.json');const destination=path.join(g.root,'.ai-agent-kit/svn',cp.id+'.json');fs.copyFileSync(source,destination);assert.throws(()=>plan(g.root,cp.id),/identity mismatch/);
 const value=JSON.parse(fs.readFileSync(source));value.states[0].content.data=Buffer.from('tampered').toString('base64');fs.writeFileSync(source,JSON.stringify(value));assert.throws(()=>plan(f.root,cp.id),/integrity/);
});
live('SVN native command failure preserves reviewed conflict content and artifacts',t=>{
 const f=fixture(t);conflict(f);fs.writeFileSync(path.join(f.root,'app.txt'),'reviewed\n');const runner={run(command,args,options){if(args[0]==='resolve')return {code:1,stderr:'injected native failure'};const r=spawnSync(command,args,options);return {...r,code:r.status};}};
 assert.throws(()=>resolveSvnConflict({target:f.root,file:'app.txt',expectedSha256:digest(path.join(f.root,'app.txt'))},{runner}),/native failure/);assert.equal(inspectSvn({target:f.root}).conflicts.length,1);assert.ok(fs.readdirSync(path.join(f.root,'.ai-agent-kit/svn')).some(n=>n.startsWith('conflict-')));
});
live('SVN missing client and malformed native output fail without touching source',t=>{
 const {root}=fixture(t);assert.throws(()=>inspectSvn({target:root},{runner:{run(){return {code:127,stderr:'client missing'};}}}),/client missing/);
 assert.throws(()=>inspectSvn({target:root},{runner:{run(){return {code:0,stdout:'<broken/>'};}}}));assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'base\n');
});
live('SVN mixed revisions are reported per file and unchanged task files can still restore',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.other,'other.txt'),'incoming\n');svn(f.other,'commit','-m','other');svn(f.root,'update','other.txt');
 const report=inspectSvn({target:f.root});assert.notEqual(report.entries.find(e=>e.path==='app.txt').revision,report.entries.find(e=>e.path==='other.txt').revision);
 const cp=createSvnCheckpoint({target:f.root,paths:['app.txt','other.txt']});fs.writeFileSync(path.join(f.root,'app.txt'),'local');assert.equal(restore(f.root,cp.id).status,'RESTORED');
});
if (process.env.AAK_REQUIRE_SVN === '1') test('Native SVN qualification must not skip for missing clients',()=>assert.ok(native,'svn and svnadmin must be installed'));
live('SVN install-to-use activates the installed chat runtime and reports native readiness',async t=>{
 const { bootstrap }=await import('../src/bootstrap.mjs');const {root}=fixture(t),logs=[];
 const runner={run(command,args,options){if(command==='svn'){const r=spawnSync(command,args,{...options,encoding:'utf8'});return {...r,code:r.status};}return {code:127,stdout:'',stderr:'optional tool unavailable'};}};
 await bootstrap({target:root,agents:'codex,claude'},{runner,io:{log:value=>logs.push(value)}});
 assert.match(logs.join('\n'),/SVN native operations: READY/);assert.match(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),/svn-workflow/);
 const invoke=args=>JSON.parse(cmd(root,process.execPath,['.ai/scripts/kit.mjs','scm',...args]));
 assert.equal(invoke(['inspect']).provider,'svn');const cp=invoke(['checkpoint','--path','app.txt']);fs.writeFileSync(path.join(root,'app.txt'),'agent edit');
 const preview=invoke(['restore-plan','--checkpoint',cp.id]);const restored=invoke(['restore','--checkpoint',cp.id,'--expected',preview.expected]);assert.equal(restored.status,'RESTORED');assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'base\n');
});
live('SVN resumes after content/property mutation before journal cursor persistence',t=>{
 for(const interruptedOperation of [0,1,2]) {
  const {root}=fixture(t);svn(root,'propset','custom:a','before','app.txt');svn(root,'propset','custom:b','before','app.txt');const cp=createSvnCheckpoint({target:root,paths:['app.txt']});
  fs.writeFileSync(path.join(root,'app.txt'),'agent');svn(root,'propset','custom:a','after','app.txt');svn(root,'propset','custom:b','after','app.txt');
  assert.throws(()=>restoreSvnCheckpoint({target:root,checkpoint:cp.id,expected:plan(root,cp.id).expected},{afterMutation(index){if(index===interruptedOperation)throw new Error('crash before cursor');}}),/crash/);
  assert.equal(recoverSvnRestore({target:root}).status,'RESTORED');assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'base\n');assert.equal(svn(root,'propget','custom:a','app.txt').trim(),'before');assert.equal(svn(root,'propget','custom:b','app.txt').trim(),'before');
 }
});
live('SVN automatically reclaims a dead local process lock and preserves active/foreign locks',t=>{
 const {root}=fixture(t);createSvnCheckpoint({target:root,paths:['app.txt']});const lock=path.join(root,'.ai-agent-kit/svn/lock');
 const dead=spawnSync(process.execPath,['-e','console.log(process.pid)'],{encoding:'utf8'});fs.writeFileSync(lock,JSON.stringify({pid:Number(dead.stdout.trim()),host:os.hostname()}));assert.equal(createSvnCheckpoint({target:root,paths:['app.txt']}).status,'CHECKPOINT_CREATED');
 for(const owner of [{pid:process.pid,host:os.hostname()},{pid:Number(dead.stdout.trim()),host:'another-machine'}]){fs.writeFileSync(lock,JSON.stringify(owner));assert.throws(()=>createSvnCheckpoint({target:root,paths:['app.txt']}),/holds/);assert.deepEqual(JSON.parse(fs.readFileSync(lock)),owner);fs.unlinkSync(lock);}
});
live('SVN executable properties and permission changes restore together',t=>{
 // SVN normalizes boolean properties to '*'; a literal wildcard is expanded by some Windows clients.
 const {root}=fixture(t);svn(root,'propset','svn:executable','yes','app.txt');const cp=createSvnCheckpoint({target:root,paths:['app.txt']});svn(root,'propdel','svn:executable','app.txt');fs.writeFileSync(path.join(root,'app.txt'),'changed');
 restore(root,cp.id);if(process.platform!=='win32')assert.ok(fs.statSync(path.join(root,'app.txt')).mode & 0o100);assert.equal(svn(root,'propget','svn:executable','app.txt').trim(),'*');
});
live('SVN needs-lock files cannot be restored by bypassing the native lock',t=>{
 const {root}=fixture(t);svn(root,'propset','svn:needs-lock','yes','app.txt');svn(root,'commit','-m','require lock');const cp=createSvnCheckpoint({target:root,paths:['app.txt']});fs.chmodSync(path.join(root,'app.txt'),0o600);fs.writeFileSync(path.join(root,'app.txt'),'preserve unlocked edit');
 assert.throws(()=>restore(root,cp.id),/requires a native lock/);assert.equal(fs.readFileSync(path.join(root,'app.txt'),'utf8'),'preserve unlocked edit');
});
live('SVN recovery can keep current work and retire a blocked journal without deleting backups',t=>{
 const {root}=fixture(t),cp=createSvnCheckpoint({target:root,paths:['app.txt','other.txt']});for(const f of ['app.txt','other.txt'])fs.writeFileSync(path.join(root,f),'agent');
 assert.throws(()=>restoreSvnCheckpoint({target:root,checkpoint:cp.id,expected:plan(root,cp.id).expected},{afterFile(){throw new Error('interrupted');}}));fs.writeFileSync(path.join(root,'other.txt'),'concurrent');assert.throws(()=>recoverSvnRestore({target:root}),/Concurrent/);
 const result=sourceControlCommand(['cancel-restore','--target',root]);assert.equal(result.status,'CANCELLED_KEEPING_CURRENT');assert.equal(fs.readFileSync(path.join(root,'other.txt'),'utf8'),'concurrent');assert.ok(fs.existsSync(path.join(root,result.journal)));const fresh=createSvnCheckpoint({target:root,paths:['app.txt','other.txt']});assert.equal(restore(root,fresh.id).status,'RESTORED');
});
