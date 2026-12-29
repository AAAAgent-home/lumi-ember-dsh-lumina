// Create a second, clean test checkout. A fresh launcher path and its own synthetic
// seed marker are mandatory. No follow-up is allowed to supply an arbitrary path.
import fs from 'node:fs';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {scenario,wait,assert} from './scenario.mjs';
const repeat=process.argv.includes('--verify');
await scenario(repeat?'trees-restored':'trees',async({page,box,fixture,open,close,row,modal,manager,id,button,call,shot,pass,record})=>{
 const {lab,env}=box,marker=JSON.parse(fs.readFileSync(join(lab,'isolation.json'))),src=fixture.projects[4].path;
 assert.equal(marker.root,lab);assert.equal(marker.purpose,'lumina-synthetic-v1');assert.equal(src,join(lab,'projects','git-source'));
 assert.equal(fs.realpathSync.native(src),src);assert.equal(id(18),'session-10000000-0000-4000-8000-000000000018');
 const file=join(lab,'clean-ui-tree.json');
 const git=(...args)=>execFileSync('git',['--no-optional-locks','-c','core.quotepath=false',...args],{cwd:src,env,encoding:'utf8',windowsHide:true}).trimEnd();
 const sourceSnapshot=()=>[git('status','--porcelain','-uall'),git('show',':notes.md'),fs.readFileSync(join(src,'notes.md'),'utf8'),git('branch','--show-current')];
 const original=sourceSnapshot();
 const operate=async(op,click)=>{
    const receipt=page.waitForResponse(r=>r.url().endsWith('lumina-suite')&&r.request().postDataJSON().op===op,{timeout:110000});
    await click();const body=await (await receipt).json();
    assert.equal(body.ok,true,body.message);
    return body.result;
 };
 const projects=fixture.projects.map(p=>p.id);
 const snapshot=async info=>{
   const records=await call('trees');
   assert.ok(!records.trees.some(t=>t.directory===info.workingDirectory));
   assert.equal(fs.existsSync(info.workingDirectory),false);
   assert.equal(git('rev-parse','refs/heads/'+info.git.branch),info.git.baseCommit);
   const session=await call('source',{id:info.sessionId});
   assert.equal(session.projectId,projects[4]);assert.equal(session.workingDirectory,src);
   assert.equal((await call('preview',{id:info.sessionId})).messages.length,4);
   const other=join(lab,'ui-forks.json');
   if(fs.existsSync(other)){
     const dirty=JSON.parse(fs.readFileSync(other)).git;
     assert.ok(records.trees.some(t=>t.directory===dirty.workingDirectory&&!t.canClean));
     assert.equal(fs.readFileSync(join(dirty.workingDirectory,'选中.txt'),'utf8').trim(),'选中.txt');
   }
   assert.deepEqual(sourceSnapshot(),info.before);pass('checkout absent, branch and commit kept, main unchanged, all session history retained',{otherDirtyCheckout:fs.existsSync(other)});
 };
 if(repeat){await snapshot(JSON.parse(fs.readFileSync(file)));return;}
 await open();
 let info;
 const action=text=>button(text,manager.locator('.lm-actions')).click();
 if(!fs.existsSync(file)){
   await row(18).locator('.lm-read').click();await manager.getByText('核对第一版 · 2',{exact:true}).waitFor();
   await action('分叉');await modal.getByRole('combobox',{name:'分叉位置'}).selectOption('worktree');
   await modal.getByRole('combobox',{name:'创建后'}).selectOption('later');await button('预览工作树',modal).click();
   for(const name of [/带入已暂存修改/,/带入未暂存修改/])await modal.getByRole('checkbox',{name}).uncheck({timeout:32000});
   assert.equal(await modal.getByRole('checkbox',{checked:true}).count(),0);
   await shot('01-no-transfer');
   info=await operate('fork',()=>button('创建分叉',modal).click());info.before=original;
   assert.equal(info.git.staged.length+info.git.unstaged.length+info.git.untracked.length,0);
   fs.writeFileSync(file,JSON.stringify(info));await button('完成',modal).click();await wait(760);
   pass('unchecked all transfer choices, created independent clean checkout',{session:info.sessionId,branch:info.git.branch});
 }else info=JSON.parse(fs.readFileSync(file));
 const dir=info.workingDirectory;
 assert.match(info.git.branch,/^lumina-[0-9a-f]{18}$/);assert.equal(dir,join(src,'.agents','worktrees',info.git.branch));
 assert.equal(fs.realpathSync.native(dir),dir);assert.ok(fs.lstatSync(join(dir,'.git')).isFile());
 assert.deepEqual(sourceSnapshot(),info.before);
 const own=await call('source',{id:info.sessionId});assert.equal(own.id,info.sessionId);
 const clean=(inventory)=>inventory.trees.find(t=>t.directory===dir);
 if(own.workingDirectory!==src){
   assert.equal(own.workingDirectory,dir);
   const launch=await operate('trees',()=>button('工作树',manager).click());
   const initial=clean(launch);assert.equal(initial.canClean,false);
   assert.equal(initial.sessions.find(s=>s.id===info.sessionId).using,true);
   await shot('02-protected');await button('完成',modal).click();await wait(350);
   await row(info.sessionId).locator('.lm-read').click();await manager.getByText('核对第一版 · 2',{exact:true}).waitFor();
   await action('移至项目');await modal.getByRole('combobox',{name:'目标项目'}).selectOption(projects[4]);
   assert.equal(await button('检查移动条件',modal).isDisabled(),true);
   await modal.getByRole('checkbox',{name:'同步切换到目标工作目录'}).check();
   await button('检查移动条件',modal).click();await button('确认移动',modal).waitFor();
   await shot('03-switch-back');
   const move=await operate('moveExecute',()=>button('确认移动',modal).click());
   assert.equal(move.status,'done',move.message);await wait(800);
   pass('protected while attached, returned to original workspace root through visible move controls');
 }
 const result=await operate('trees',()=>button('工作树',manager).click());
 const tree=clean(result);
 record('inventory',{warnings:result.warnings,retain:result.retainOnArchive,entries:result.trees.map(t=>({id:t.id,branch:t.branch,staged:t.staged,unstaged:t.unstaged,untracked:t.untracked,ignored:t.ignored,canClean:t.canClean,blockers:t.blockers}))});
 assert.equal(tree.canClean,true,tree.blockers.join(' '));
 const entry=modal.locator('.lm-tree-entry').filter({hasText:info.git.branch});
 await button('检查清理条件',entry).waitFor({timeout:20000});await shot('04-inventory');
 const auth=await call('cleanupPlan',{id:tree.id});
 assert.equal(auth.canClean,true);assert.equal(auth.tree.directory,dir);
 const confirmation={token:auth.token,targetIds:[tree.id],confirmed:true};
 await assert.rejects(call('cleanup',confirmation),/cleanup\/consent/);
 await assert.rejects(call('cleanup',{...confirmation,userClosedTools:true}),/confirmation\/invalid/);
 assert.equal(fs.existsSync(dir),true);pass('missing external-tools confirmation rejected; token cannot be replayed');
 const inspect=async()=>{
   const plan=await operate('cleanupPlan',()=>button('检查清理条件',entry).click());
   assert.equal(plan.tree.directory,dir);assert.equal(plan.id,tree.id);assert.equal(plan.canClean,true);
   assert.equal(await button('移除此目录',modal).isDisabled(),true);
 };
 await inspect();await button('保留工作树',modal).click();
 await button('检查清理条件',entry).waitFor({timeout:65000});assert.ok(fs.existsSync(dir));pass('cancel leaves the checkout untouched');
 await inspect();await modal.getByRole('checkbox').check();await shot('05-confirm');
 assert.equal(fs.realpathSync.native(dir),dir);assert.equal(dirname(dir),join(src,'.agents','worktrees'));
 const removal=await operate('cleanup',()=>button('移除此目录',modal).click());
 assert.equal(removal.status,'done',removal.message);assert.equal(removal.directory,dir);assert.equal(removal.id,tree.id);
 await modal.getByText(/已确认移出清单/).waitFor({timeout:50000});await shot('06-verified');
 await button('完成',modal).click();await close();await snapshot(info);
},{port:35810,synthetic:2000});
