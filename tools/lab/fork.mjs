// Uses only a marked owner directory and the UI that ships in the candidate.
import {scenario,assert,wait} from './scenario.mjs';
import fs from 'node:fs';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {execFileSync} from 'node:child_process';
const restart=process.argv.includes('--restart');
await scenario(restart?'fork-restored':'fork',async({page,manager,modal,button,row,open,close,call,id,fixture,pass,shot,record,box})=>{
 const {lab,env}=box,results=join(lab,'ui-forks.json');
 const marker=JSON.parse(fs.readFileSync(join(lab,'isolation.json')));
 assert.equal(marker.root,lab);assert.equal(marker.purpose,'lumina-synthetic-v1');
 function inside(dir){
   const sub=relative(lab,fs.realpathSync.native(dir));
   assert.ok(sub&&!isAbsolute(sub)&&!sub.startsWith('..')&&dir===resolve(dir),'not a local lab directory');return dir;
 }
 const read=(dir,file)=>fs.readFileSync(join(inside(dir),file),'utf8').replaceAll('\r\n','\n');
 const git=(dir,...args)=>execFileSync('git',['--no-optional-locks','-c','core.quotepath=false',...args],{cwd:inside(dir),env,windowsHide:true,encoding:'utf8',stdio:'pipe'}).replaceAll('\r\n','\n');
 const src=inside(fixture.projects[4].path);
 const state=dir=>({head:git(dir,'rev-parse','HEAD').trim(),branch:git(dir,'branch','--show-current').trim(),
   staged:git(dir,'show',':notes.md'),modified:read(dir,'notes.md'),base:git(dir,'show','HEAD:notes.md'),
   status:git(dir,'status','--porcelain','--ignored','-uall').split('\n').filter(line=>line&&!line.includes('.agents/')),
   selected:read(dir,'选中.txt'),excluded:fs.existsSync(join(dir,'excluded.txt')),ignored:fs.existsSync(join(dir,'keep.tmp'))});
 const source=s=>call('source',{id:s}),messages=async s=>(await call('preview',{id:s})).messages;
 const origin=state(src);
 assert.equal(origin.staged,'staged\n');assert.equal(origin.modified,'staged\nunstaged\n');assert.ok(origin.excluded&&origin.ignored);
 const saved=fs.existsSync(results)?JSON.parse(fs.readFileSync(results)):{origin};
 if(!restart)assert.ok(!saved.history&&!saved.git,'Use fresh fixture for a new write');
 const audit=async(which,info)=>{
   const parent=which==='history'?7:18,original=id(parent);
   assert.notEqual(info.sessionId,original);
   const target=await source(info.sessionId),prior=await source(original);
   assert.equal(target.id,info.sessionId);assert.equal(target.workingDirectory,info.workingDirectory);
   assert.equal(target.projectId,fixture.projects[which==='history'?3:4].id);
   assert.equal(target.model,info.model);assert.equal(target.agentPreset,info.agentPreset);
   assert.equal(prior.agentPreset,'standard');assert.equal(prior.model,'offline');
   const a=await messages(original),b=await messages(info.sessionId);
   assert.equal(a.length,which==='history'?6:4);
   assert.deepEqual(b.map(m=>[m.role,m.text]),a.slice(0,which==='history'?3:4).map(m=>[m.role,m.text]));
   if(which==='history'){
      assert.equal(info.cutoffSeq,a[2].seq);assert.equal(info.workingDirectory,fixture.projects[3].path);
   }else{
      const targetState=state(info.workingDirectory);
      assert.deepEqual(state(src),saved.origin);
      assert.notEqual(targetState.branch,origin.branch);
      assert.equal(targetState.branch,info.git.branch);
      for(const key of ['head','base','staged','modified','selected'])assert.equal(targetState[key],origin[key]);
      assert.equal(targetState.excluded,false);assert.equal(targetState.ignored,false);
      assert.deepEqual(targetState.status,['MM notes.md','?? 选中.txt']);
      record('git-readback',{source:origin,independent:targetState,sourceStillIdentical:true});
   }
   pass((restart?'restarted ':'')+which+' fork read back',{id:info.sessionId,sourceId:original,model:target.model,agentPreset:target.agentPreset,cutoff:info.cutoffSeq,count:b.length,project:target.projectId});
 };
 if(restart){for(const variant of ['history','git'])await audit(variant,saved[variant]);return;}
 const choose=(name,value)=>modal.getByRole('combobox',{name,exact:true}).selectOption(value);
 const create=async(which)=>{
   await button('创建分叉',modal).waitFor();await shot(which+'-review');
   const response=page.waitForResponse(res=>res.url().endsWith('/lumina-suite')&&res.request().postDataJSON()?.op==='fork',{timeout:60000});
   await button('创建分叉',modal).click();
   const body=await (await response).json();
   if(!body.ok)throw Error(body.code+' '+body.message);
   const info=body.result;
   saved[which]=info;fs.writeFileSync(results,JSON.stringify(saved));
   await button('完成',modal).waitFor();await shot(which+'-receipt');
   await button('完成',modal).click();await modal.waitFor({state:'hidden'});await audit(which,info);await wait(520);
 };
 await open();await row(7).locator('.lm-read').click();
 const from=manager.locator('.lm-message').nth(2);
 await button('从此处分叉',from).click();
 await choose('分叉位置','project');await choose('目标项目',fixture.projects[3].id);
 const presets=await modal.getByRole('combobox',{name:'Agent 预设'}).locator('option').evaluateAll(a=>a.map(o=>o.value).filter(Boolean));
 const override=presets.find(id=>id!=='standard');
 if(override)await choose('Agent 预设',override);
 await choose('创建后','later');await shot('history-picker');await button('核对分叉',modal).click();await create('history');
 if(override)assert.equal(saved.history.agentPreset,override);
 await row(18).locator('.lm-read').click();
 await manager.getByText('核对第一版 · 2',{exact:true}).waitFor();
 await button('分叉',manager.locator('.lm-actions')).click();await choose('分叉位置','worktree');await choose('创建后','later');
 await button('预览工作树',modal).click();
 await modal.getByRole('checkbox',{name:'选中.txt',exact:true}).check({timeout:30000});
 assert.equal(await modal.getByRole('checkbox',{name:'excluded.txt',exact:true}).isChecked(),false);
 await create('git');await close();
},{synthetic:2000,port:35815});
