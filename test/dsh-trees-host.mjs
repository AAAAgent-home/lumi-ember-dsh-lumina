// Explicit opt-in only. Windows user-owned synthetic DSH lab. Record the
// new lab's path for the primary integrator to verify and remove afterwards.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const src=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const repo=fs.existsSync(join(src,'tools/lab/fixture.mjs'))?src:resolve(src,'../../..');

async function experiment(ctx,root) {
  const result={phase:'start',checks:[]};
  const log=async(label,data={})=>{
    result.phase=label;result.checks.push({label,...data});
    await writeFile(join(root,'c4-latest.json'),JSON.stringify(result,null,2));
  };
  const mode=process.env.C4_PHASE;
  try {
    const identity=JSON.parse(await readFile(join(root,'isolation.json'),'utf8'));
    assert.equal(identity.purpose,'lumina-synthetic-v1');
    assert.equal(identity.root,root);
    const seed=JSON.parse(await readFile(join(root,'seed.json'),'utf8'));
    const home=join(root,'projects','git-source');
    assert.equal(home,seed.projects[4].path);
    const controller=ctx.get('sessionController'),worktrees=ctx.get('worktrees'),wd=ctx.get('workingDirectory');
    const registry=ctx.get('workspaceRegistry');
    const data=createDshData(ctx,{getMeta:async()=>({})});
    const service=createDshTrees(ctx,data);
    const confirmations=createConfirmations();
    const id=n=>seed.results.find(r=>r.n===n).id;
    const owner=id(18),second=id(2);
    const run=async(cwd,...args)=>text(await git(cwd,args));
    const review=async target=>{
      const list=await service.list();
      assert.equal(list.retainOnArchive,true);
      const found=list.trees.filter(t=>t.directory===target);
      if(found.length!==1)throw Error('Expected one record '+JSON.stringify(list));
      return found[0];
    };
    const prepare=async tree=>{
      const plan=await service.plan(tree.id);
      assert.equal(plan.status,'ready',JSON.stringify(plan));
      const {token}=confirmations.issue('cleanup',plan,[tree.id]);
      const confirmed=confirmations.claim('cleanup',{token,targetIds:[tree.id],confirmed:true});
      assert.throws(()=>confirmations.claim('cleanup',{token,targetIds:[tree.id],confirmed:true}));
      return confirmed;
    };
    if(mode==='restart') {
      const previous=JSON.parse(await readFile(join(root,'c4-create.json'),'utf8'));
      const state=previous.result;
      assert.equal(await statOrNull(state.directory),null);
      assert.equal(await run(home,'rev-parse','refs/heads/'+state.branch),state.commit);
      assert.equal(await run(home,'status','--porcelain=v1'),state.status);
      assert.equal((await service.list()).trees.some(t=>t.directory===state.directory),false);
      for(const sid of [owner,second]) {
        const row=await data.sourceFor(sid);
        assert.equal(row.workingDirectory,home);
        assert.equal(row.missing,false);
        assert.ok((await data.preview(sid,0)).messages.length);
      }
      const left=await review(state.dirty);
      assert.equal(left.canClean,false);
      assert.equal(await readFile(join(state.dirty,'keep.tmp'),'utf8'),'ignored');
      await log('restart-verified',{mainPreserved:true,branch:state.branch,commit:state.commit,retainedSessions:2,retainedDirty:true});
      return;
    }
    const resolveAgent=async sid=>{
      const selected=await controller.resolveAgent(sid);
      if(selected.error)throw selected.error;
      return selected.agent;
    };
    const agent=await resolveAgent(owner),other=await resolveAgent(second);
    await wd.set(other,home);
    const status=await run(home,'status','--porcelain=v1');
    const base=await run(home,'rev-parse','HEAD');
    const branch='lumina-c4-safe';
    const made=await worktrees.create(agent,{name:branch,from:base});
    const directory=made.path;
    assert.equal(directory,join(home,'.agents','worktrees',branch));
    const row=await review(directory);
    await log('in-use',{tree:row});
    assert.equal(row.canClean,false);assert.equal(row.sessions[0].using,true);
    await worktrees.enter(other,{name:branch});
    await worktrees.exit(agent);
    const shared=await review(directory);
    assert.equal(shared.sessions.length,2);
    assert.equal(shared.canClean,false);
    await log('shared',{sessions:shared.sessions});
    await registry.archiveSession(second);
    await wait(340);
    const archived=await review(directory);
    assert.equal(archived.sessions.find(s=>s.id===second).archived,true);
    assert.equal(archived.canClean,false);
    await log('archived-cwd',{blocked:archived.blockers});
    await registry.unarchiveSession(second);
    await worktrees.exit(other);
    await writeFile(join(directory,'notes.md'),'committed in linked checkout\n');
    await git(directory,['add','--','notes.md']);
    await git(directory,['-c','user.name=Lumina Lab','-c','user.email=lab@example.invalid','commit','-m','Keep this synthetic commit']);
    const newHead=await run(directory,'rev-parse','HEAD');
    assert.notEqual(newHead,base);
    await log('branch-advanced',{base,newHead});
    const free=await review(directory);
    await log('available',{tree:free});
    assert.equal(free.canClean,true,JSON.stringify(free));
    const lease=await prepare(free);
    assert.equal((await service.execute(JSON.parse(JSON.stringify(lease)))).status,'blocked');
    await worktrees.enter(other,{name:branch});
    assert.equal((await service.execute(lease)).status,'blocked');
    await worktrees.exit(other);
    await log('stale-binding-blocked');
    const held=spawn(process.execPath,['-e',"process.stdout.write('ready');process.stdin.resume()"],
      {cwd:directory,stdio:'pipe',windowsHide:true,env:{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP}});
    try {
      await once(held.stdout,'data');
      const check=await service.plan(free.id);
      await log('external-process-cwd',{status:check.status,reason:check.message});
      assert.equal(check.status,'blocked');
    }finally{
      if(held.exitCode===null){const end=once(held,'exit');held.stdin.end();await end;}
    }
    const changed=await prepare(free);
    const notes=join(directory,'notes.md'),stat=await fileStat(notes);
    await fileTimes(notes,stat.atime,new Date(Date.now()-120000));
    const stale=await service.execute(changed);
    await log('changed-after-preview',{status:stale.status});
    assert.notEqual(stale.status,'done');
    await git(home,['worktree','lock','--reason','Synthetic hold',directory]);
    const locked=await service.plan(free.id);
    assert.equal(locked.status,'blocked');
    await git(home,['worktree','unlock',directory]);
    await log('git-lock',{reason:locked.message});
    for(const flag of ['skip-worktree','assume-unchanged']) {
      await git(directory,['update-index','--'+flag,'notes.md']);
      const hidden=await service.plan(free.id);
      assert.equal(hidden.status,'blocked');
      await git(directory,['update-index','--no-'+flag,'notes.md']);
      await log(flag,{reason:hidden.message});
    }
    const dirtyAgent=await resolveAgent(id(3));
    await wd.set(dirtyAgent,home);
    const dirty=(await worktrees.create(dirtyAgent,{name:'lumina-c4-dirty',from:base})).path;
    await worktrees.exit(dirtyAgent);
    await writeFile(join(dirty,'keep.tmp'),'ignored');
    const ignored=await review(dirty);
    assert.equal(ignored.canClean,false);
    assert.equal(ignored.ignored,1);
    assert.equal(ignored.untracked+ignored.unstaged+ignored.staged,0);
    await log('ignored-only',{reason:ignored.blockers});
    await writeFile(join(dirty,'notes.md'),'staged\n');
    await git(dirty,['add','--','notes.md']);
    await writeFile(join(dirty,'notes.md'),'staged\nunstaged\n');
    await writeFile(join(dirty,'draft.txt'),'untracked');
    const dirtyRow=await review(dirty);
    await log('dirty',{tree:dirtyRow});
    assert.equal(dirtyRow.canClean,false);
    assert.deepEqual([dirtyRow.staged,dirtyRow.unstaged,dirtyRow.untracked,dirtyRow.ignored],[1,1,1,1]);
    const planned=await prepare(free);
    const resultAction=await service.execute(planned);
    await log('removed',{result:resultAction});
    assert.equal(resultAction.status,'done',JSON.stringify(resultAction));
    assert.equal((await service.execute(planned)).status,'blocked');
    assert.equal(await statOrNull(directory),null);
    assert.equal(await run(home,'rev-parse','refs/heads/'+branch),newHead);
    assert.equal(await run(home,'show',newHead+':notes.md'),'committed in linked checkout');
    assert.equal(await run(home,'status','--porcelain=v1'),status);
    assert.equal(await readFile(join(dirty,'keep.tmp'),'utf8'),'ignored');
    for(const sid of [owner,second]) {
      const original=await data.sourceFor(sid);
      assert.equal(original.workingDirectory,home);
      assert.equal(original.missing,false);
    }
    await ctx.get('sessionPersistence').flush();
    result.result={directory,dirty,branch,commit:newHead,status};
    await log('verified',{mainUnchanged:true,branchUnchanged:true,sessionsPreserved:true,otherCheckoutUntouched:true});
  }catch(e){
    result.error=String(e.stack||e).slice(0,4000);
  }finally{
    await writeFile(join(root,'c4-'+mode+'.json'),JSON.stringify(result,null,2));
  }
}

async function runLab() {
  assert.equal(process.platform,'win32');
  const parent=fs.realpathSync.native(tmpdir());
  const scratch=fs.mkdtempSync(join(parent,'lmc4-'));
  assert.equal(fs.realpathSync.native(scratch),scratch);
  const marker=join(scratch,'c4-owner.json');
  fs.writeFileSync(marker,JSON.stringify({owner:'C',root:scratch,purpose:'C4 isolated DSH worktree cleanup test'}));
  if(process.env.C4_ROOT_LOG)fs.appendFileSync(process.env.C4_ROOT_LOG,JSON.stringify({root:scratch,marker})+'\n');
  const lab=join(scratch,'tools/lab');
  fs.mkdirSync(lab,{recursive:true});
  fs.copyFileSync(join(repo,'package.json'),join(scratch,'package.json'));
  for(const name of ['fixture.mjs','environment.mjs']) {
    const code=fs.readFileSync(join(repo,'tools/lab',name),'utf8').replaceAll('127.0.0.1:35819','127.0.0.1:35849');
    fs.writeFileSync(join(lab,name),code);
  }
  process.env.LUMINA_RUNTIME=join(repo,'.astra/runtime');
  const {setup,nm}=await import(pathToFileURL(join(lab,'environment.mjs')));
  const box=setup('trees','web',repo,{plugin:false,fixtures:true,worktrees:true,models:false});
  const entry=join(box.home,'profiles/web/node_modules/@local/lumina-synthetic-lab/index.mjs');
  const suite=join(dirname(entry),'suite');
  fs.cpSync(join(repo,'suite'),suite,{recursive:true});
  for(const file of ['dsh-trees.js','dsh-trees-inspect.js','dsh-trees-probe.ps1'])fs.copyFileSync(join(src,'suite',file),join(suite,file));
  const fixture=fs.readFileSync(entry,'utf8')
    .replace("['workspaceRegistry','sessionPersistence','attachments']","['workspaceRegistry','sessionPersistence','attachments','sessionQuery','sessionController','worktrees','workingDirectory','agents','sessions']")
    .replace('seed(inner,root).catch','seed(inner,root).then(()=>experiment(inner,root)).catch');
  const header=[
    "import {createDshData} from './suite/dsh-data.js';",
    "import {createDshTrees} from './suite/dsh-trees.js';",
    "import {createConfirmations} from './suite/confirmation.js';",
    "import {git,text,statOrNull} from './suite/git-commands.js';",
    "import {spawn} from 'node:child_process';",
    "import {once} from 'node:events';",
    "import {stat as fileStat,utimes as fileTimes} from 'node:fs/promises';",
    "import {setTimeout as wait} from 'node:timers/promises';",
    "import assert from 'node:assert/strict';",
  ].join('\n');
  fs.writeFileSync(entry,header+'\n'+fixture+'\n'+experiment.toString());
  const clean=value=>String(value)
    .replaceAll(scratch.replaceAll('\\','\\\\'),'<lab>').replaceAll(scratch.replaceAll('\\','/'),'<lab>')
    .replaceAll(scratch,'<lab>').replaceAll(process.env.LUMINA_RUNTIME,'<runtime>')
    .replace(/\x1b\[[\d;]*m/g,'').replace(/https?:\/\/\S+/g,'<address>');
  for(const phase of ['create','restart']) {
    const env={...box.env,C4_PHASE:phase};
    const child=spawn(process.execPath,[join(nm,'dsh/lib/bin.js'),'--profile','web','--no-open','--host','127.0.0.1','--port','35843'],
      {env,cwd:box.cwd,windowsHide:true,stdio:'pipe'});
    let log='',last='';
    const collect=b=>{log=(log+b.toString()).slice(-6000);};
    child.stdout.on('data',collect);child.stderr.on('data',collect);
    try {
      const status=join(box.lab,'c4-'+phase+'.json'),latest=join(box.lab,'c4-latest.json');
      const fault=join(box.lab,'seed-error.log');
      const end=Date.now()+240000;
      while(Date.now()<end&&child.exitCode===null&&!fs.existsSync(status)&&!fs.existsSync(fault)) {
        await wait(250);
        if(fs.existsSync(latest)) {
          let progress;try{progress=JSON.parse(fs.readFileSync(latest));}catch{}
          if(progress&&progress.phase!==last){last=progress.phase;console.log('C4',last);}
        }
      }
      if(fs.existsSync(fault))throw Error(clean(fs.readFileSync(fault)));
      if(!fs.existsSync(status))throw Error(clean(log));
      const data=JSON.parse(fs.readFileSync(status));
      const proof=clean(JSON.stringify(data,null,2));
      if(process.env.C4_PROOF)fs.writeFileSync(join(process.env.C4_PROOF,'C4-'+phase+'.json'),proof);
      if(data.error)throw Error(clean(data.error));
      assert.equal(data.phase,phase==='create'?'verified':'restart-verified');
      console.log('C4 result',phase,data.phase);
    }finally{
      if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}
    }
  }
}
if(process.argv.includes('--isolated-host'))await runLab();

