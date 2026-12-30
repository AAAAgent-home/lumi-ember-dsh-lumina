// Exercise a real CLI-installed plugin in the extracted Desktop application.
// This control run is intentionally labelled separately from packaged Desktop.
import {serveMessages} from './loopback-messages.mjs';
import {observeWall,bootReport,verifyLooks} from './installed-look.mjs';
import {journey} from './installed-journey.mjs';
import {root,pkg,setup,runtime} from './environment.mjs';
import {launch,wait} from './launch.mjs';
import {testWorkspace} from '../../test/dsh-workspace-host.mjs';
import {uiProbe} from '../../test/dsh-window-native.mjs';
import fs from 'node:fs';
import {join,relative} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const [name,trial,tag]=process.argv.slice(2);
for(const k of [name,trial,tag])assert.match(k,/^[a-z][a-z0-9-]{1,38}$/);
const runRoot=join(root,'evidence',tag.startsWith('r4-')?'ASTRA':'R3','MAIN');
fs.mkdirSync(runRoot,{recursive:true});
const proof=join(runRoot,tag);
fs.mkdirSync(proof);
const read=p=>JSON.parse(fs.readFileSync(p,'utf-8'));
const lab=setup(name,'desktop',root,{plugin:false,models:false,fixtures:false,preserveProfile:true,ownedTemp:true});
const dependencies=read(join(lab.profile,'package.json')).dependencies;
assert.deepEqual(Object.keys(dependencies),[pkg.name]);
const release=read(join(root,'evidence/ASTRA/MAIN/release-'+trial,'manifest.json'));
const stage=join(lab.profile,'node_modules',pkg.name);
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const verify=()=>{
 for(const [file,item] of Object.entries(release.contents)){
   assert.equal(sha(join(stage,file)),item.sha256,file);
 }
};
verify();
const report={kind:'isolated Desktop control, extracted shell',application:read(join(runtime,'package.json')).version,release:release.version,
 packageSha256:release.packageSha256,files:release.fileCount,fixturePlugins:false,models:false,
 launches:[],actions:[],errors:[],httpErrors:[],transportErrors:[]};
const save=()=>fs.writeFileSync(join(proof,'report.json'),JSON.stringify(report,null,2)+'\n');
const note=(action,facts={})=>{report.actions.push({action,...facts});save();console.log(action,JSON.stringify(facts).slice(0,310));};
const until=async(fn,msg,timeout=20000)=>{
 const end=Date.now()+timeout;let why;
 while(Date.now()<end){
  try{const v=await fn();if(v)return v;}catch(e){why=e.message.slice(0,120);}
  await wait(140);
 }
 throw Error('timeout '+msg+' '+(why||''));
};
const groupPath=join(lab.local,'LuminaDSH','WebView2');
const groups=()=>fs.existsSync(groupPath)?fs.readdirSync(groupPath).filter(n=>n.startsWith('g-')):[];
const initialGroups=new Set(groups());
const started=Date.now();
let session,ui,lite,local;
try{
 const sends=process.argv.includes('--journey');
 const phase=process.argv.find(v=>v.startsWith('--look='))?.slice(7);
 const images=[];const resources=[];
 if(sends){
   local=await serveMessages(lab,note);
   report.models='stock Messages provider with loopback fixed replies';
 }
 session=await launch({kind:'desktop',name,timeout:155000,options:{models:sends,...(phase?{observeWall}:{}),fixtures:false,preserveProfile:true,ownedTemp:true}});
 const {page,app,box,child}=session;
 if(phase)await page.evaluate(observeWall);
 if(phase)page.on('response',r=>{
   const p=new URL(r.url()).pathname;
   if(p.endsWith('lumina-suite')||/\/lumina-amber\/(skin\.css|suite\.css|stills\/lite|walls\/)/.test(p)){
     const op=p.endsWith('lumina-suite')?r.request().postDataJSON()?.op:p.split('/lumina-amber/').pop();
     if(resources.length<32)resources.push({op,ms:Date.now()-started,method:r.request().method(),status:r.status()});
   }
 });
 if(phase)page.on('request',req=>{const file=req.url().split('/skin-assets/lumina-amber/')[1]?.split(/[?#]/)[0];if(file)images.push(file);});
 let finishing=false;
 page.on('requestfailed',req=>{
   if(report.transportErrors.length>=25)return;
   const path=new URL(req.url()).pathname;
   if(!path.startsWith('/skin-assets/lumina-amber/')&&!path.endsWith('/lumina-suite'))return;
   let op;
   if(path.endsWith('/lumina-suite'))try{op=req.postDataJSON()?.op;}catch{}
   report.transportErrors.push({path,op,method:req.method(),ms:Date.now()-started,
     error:req.failure()?.errorText?.slice(0,95),finishing});
 });
 page.on('pageerror',e=>{report.errors.push(e.message.slice(0,190));save();});
 page.on('response',response=>{
   if(response.status()<400||report.httpErrors.length>=25)return;
   const path=new URL(response.url()).pathname;
   let operation;
   if(path.endsWith('/lumina-suite')){
     try{operation=response.request().postDataJSON()?.op;}catch{}
   }
   report.httpErrors.push({at:Date.now()-started,operation,path:path.replace(/session-[a-f0-9-]{30,}/g,'session-lab').slice(0,128),status:response.status(),finishing});
 });
 const onClose=()=>{if(!finishing)note('early-close',{ms:Date.now()-started,child:child.exitCode});};
 page.once('close',onClose);
 page.once('crash',()=>note('renderer-crash'));
 const stats=()=>({active:report.launches.filter(v=>v.ok).length,closed:page.isClosed()});
 const shot=async label=>{
   // capturePage can return the previous native compositor frame immediately
   // after a focus transfer. Wait for paints without changing any CSS/timers.
   const fresh=await page.evaluate(()=>new Promise(done=>{
     const timer=setTimeout(()=>done(false),2200);
     requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);done(true);}));
   }));
   if(!fresh)note('capture-frame-timeout',{label});
   await wait(380);
   // In a background Electron window the first surface copy can still be one
   // operation behind the DOM. Ask Chromium for its current compositor frame.
   if(process.argv.includes('--page-shot')){
     try{
       const bytes=await page.screenshot({type:'png',scale:'css',timeout:18000});
       assert.ok(bytes.length>1500,'Empty DSH surface');
       fs.writeFileSync(join(proof,label+'.png'),bytes);
       return;
     }catch(error){
       // On a non-input Windows desktop Chromium may never resolve a
       // screenshot even though UI assertions passed. Record the alternate
       // compositor source. Surface size and content still need verification.
       if(error.name!=='TimeoutError'||!process.argv.includes('--native-fallback'))throw error;
       note('capture-native-fallback',{label,reason:error.name});
     }
   }
   const windowHandle=await app.browserWindow(page);
   try{
     const data=await windowHandle.evaluate(async w=>(await w.webContents.capturePage()).toPNG().toString('base64'));
     const bytes=Buffer.from(data,'base64');
     assert.ok(bytes.length>1500,'Empty DSH surface');
     fs.writeFileSync(join(proof,label+'.png'),bytes);
   }finally{await windowHandle.dispose();}
 };
 const btn=(n,scope=page)=>scope.getByRole('button',{name:n,exact:true});
 const modal=page.locator('dialog.lm-window-hub[open]');
 const side=page.locator('[data-lm-windows]');
 const repair=page.locator('dialog[data-lm-window-repair][open]');
 const mainOnly=()=>page.locator('dialog:visible,[role=dialog]:visible').evaluateAll(els=>els.map(n=>[n.className,n.innerText?.slice(0,95)]));
 const waitForShell=async()=>{
  await page.locator('[data-lm-launch]').first().waitFor({state:'attached',timeout:145000});
  await wait(1750);
  for(let i=0;i<4;i++){
    const close=page.locator('.lumina-boot-skip:visible,button:visible').filter({hasText:/^(继续|跳过 · Esc|知道了|我知道了)$/}).first();
    if(await close.count()){await close.click({timeout:4000}).catch(()=>{});await wait(600);}
  }
  if(await page.getByText('开始使用',{exact:true}).isVisible())await btn('关闭').last().click();
 };
 const profile=join(box.profile,'node_modules',pkg.name);
 await waitForShell();
 if(phase!=='rail'){
   const expand=page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first();
   if(await expand.isVisible()){await expand.click();await side.waitFor({timeout:14000});await wait(510);}
 }
 const actualPid=await app.evaluate(()=>process.pid);
 const cmd=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoLogo','-NonInteractive','-NoProfile','-Command',"$ErrorActionPreference='Stop';$p=Get-CimInstance Win32_Process -Filter 'ParentProcessId = "+Number(actualPid)+"' -Property ProcessId,CommandLine,Name; foreach($row in $p){if($row.CommandLine -like '*dsh-desktop-host*index.js*'){Write-Output $row.ProcessId}else{[Console]::Error.WriteLine('other '+$row.ProcessId+' '+$row.Name+' '+$row.CommandLine.Length)}}"],
  {encoding:'utf8',env:box.env,windowsHide:true,timeout:17000});
 const pid=Number(cmd.stdout.trim());
 assert.ok(Number.isSafeInteger(pid)&&pid>0,'single child host PID '+cmd.status+' '+cmd.stderr?.slice(0,320)+' '+cmd.stdout?.slice(0,160));
 ui=testWorkspace(pid,proof,box.env);
 page.setDefaultTimeout(10000);
 page.on('response',async response=>{
   if(!response.url().endsWith('/api/dsh/lumina-suite'))return;
   try{
    const body=await response.json(),{op,args}=response.request().postDataJSON();
    if(op==='windowOpen')report.launches.push({at:Date.now()-started,mode:args.mode,home:args.home===true,selected:Boolean(args.id),status:response.status(),ok:body.ok,code:body.code,message:body.message});
    if(!body.ok||op==='windowOpen'){save();console.log('CALL',op,response.status(),body.code||'');}
   }catch{}
 });
 verify();
 const identity=await page.evaluate(()=>({protocol:location.protocol,originHost:location.hostname,version:window.dshDesktop?.protocolVersion,fileActions:!!window.dshDesktop?.fileActions,
   launch:document.querySelectorAll('[data-lm-launch]').length,entry:document.querySelectorAll('[data-lm-windows]').length,top:window===window.top,
   dialogs:[...document.querySelectorAll('dialog[open]')].map(n=>n.className)}));
 note('cold',{...identity,pid,ms:Date.now()-started,physical:relative(box.profile,fs.realpathSync.native(profile)),longestFile:Math.max(...Object.keys(release.contents).map(f=>join(fs.realpathSync.native(profile),f).length))});
 await shot('00-cold');
 assert.equal(identity.entry,1);
 assert.equal((await ui.list()).length,0);
 const startWindow=async(label,fn,expected=1)=>{
  const old=await ui.list(),prior=report.launches.length,time=Date.now();
  await fn();
  await until(async()=>page.isClosed()||report.launches.length>=prior+expected||await repair.isVisible(),label+' response',40000).catch(()=>{});
  const calls=report.launches.slice(prior);
  if(calls.length!==expected||calls.some(v=>!v.ok)){
    note(label+'-failed',{calls,overlays:await mainOnly(),message:await page.locator('.lm-toast-status').allTextContents()});
    await shot(label+'-failure');throw Error('independent window failed at '+label);
  }
  const fresh=await until(async()=>{
    const all=(await ui.list()).filter(w=>!old.some(v=>v.pid===w.pid));
    return all.length===expected&&all;
  },label+' HWND');
  const views=[];
  for(const raw of fresh){
    const w=ui.connect(raw);
    const state=await until(async()=>{const q=await w.inspect();return q.items.length&&q;},'visible UIA tree');
    const labels=state.items.filter(n=>n.name&&!n.offscreen).map(n=>n.name.slice(0,48)).slice(0,28);
    await w.shot(label+'-'+(views.length+1));
    note(label,{ms:Date.now()-time,hwnd:w.handle,pid:w.pid,rect:state.rect,title:raw.title,labels});
    views.push(w);
  }
  return views;
 };
 try{
  if(phase){
    const styles=await page.evaluate(()=>Array.from(document.querySelectorAll('link[data-lm-suite],#lumina-amber-style'),
      link=>({file:new URL(link.href).pathname.split('/').pop(),loaded:!!link.sheet,media:link.media})));
    note('early-http',{resources:[...resources],styles});
    assert.deepEqual(styles.filter(s=>s.loaded&&s.media!=='not all').map(s=>s.file).sort(),['skin.css','suite.css']);
    const timing=await bootReport(page,note);
    if(timing.times)images.push(...timing.times.map(e=>e.file));
    await verifyLooks({page,app,startWindow,btn,shot,ui,until,note,phase,timing,images});
    report.ok=true;
  }else if(sends){
    lite=uiProbe(pid,proof,box.env);
    await journey({page,btn,side,modal,shot,note,startWindow,until,ui,lite,local});
    report.ok=true;
  }else if(process.argv.includes('--quick-close')){
    const [one]=await startWindow('direct',()=>page.locator('[data-lm-new-window]').click());
    await one.enabled('收起侧栏');
    await one.call('close');
    await until(async()=>!(await ui.list()).length,'close directly before exit');
    report.ok=true;
  }else if(process.argv.includes('--burst')){
    const press=()=>page.keyboard.press('Control+Shift+n');
    await press();await wait(120);await press();
    await wait(270);note('rapid-feedback',{text:await page.locator('.lm-toast-status').allTextContents()});
    const expected=trial==='final'?1:2;
    await until(async()=>await repair.isVisible()||report.launches.length>=expected,'rapid responses',40000);
    assert.equal(report.launches.length,expected);
    assert.ok(report.launches.every(v=>v.ok),'each keypress must produce a successful open');
    const visible=await until(async()=>{
      const list=await ui.list();
      return list.length>=expected&&list;
    },'rapid visible windows');
    const frames=[];
    for(const raw of visible){
      const win=ui.connect(raw);
      const state=await until(async()=>{
        const snapshot=await win.inspect();
        return snapshot.items.some(item=>item.name==='收起侧栏'&&item.enabled)&&snapshot;
      },'rapid workspace controls');
      frames.push({pid:win.pid,handle:win.handle,rect:state.rect});
    }
    note('rapid',{...stats(),pids:visible.map(v=>v.pid),frames});
    assert.equal(new Set(frames.map(f=>f.handle)).size,expected);
    assert.equal(new Set(frames.map(f=>f.pid)).size,expected);
    assert.ok(frames.every(f=>f.handle>0&&f.rect.length===4&&f.rect[2]>0&&f.rect[3]>0));
    assert.equal(new Set(frames.map(f=>f.rect.slice(0,2).join(','))).size,expected,'new windows overlap exactly');
    await shot('rapid');
    for(const w of visible){const actual=ui.connect(w);await actual.shot('rapid-'+w.pid);await actual.call('close');}
    await until(async()=>!(await ui.list()).length,'rapid closed');
    assert.equal(visible.length,expected);
    report.ok=true;
  }else{
  await side.click();await modal.waitFor();await shot('01-hub');
  const [a]=await startWindow('02-panel',()=>btn('新建工作区窗口',modal).click());
  await modal.waitFor({state:'hidden'});
  await a.click('收起侧栏');await a.enabled('展开侧栏');await a.shot('03-fold');await a.click('展开侧栏');
  const shortcut=()=>page.keyboard.press('Control+Shift+n');
  const [b]=await startWindow('04-shortcut',shortcut);
  const [c]=await startWindow('05-repeat',shortcut);
  await a.click('窗口管理');await a.enabled('新建工作区窗口');
  const [d]=await startWindow('06-sibling',()=>a.click('新建工作区窗口'));
  await side.click();await modal.waitFor();await until(async()=>await modal.locator('.lm-wh-item').count()===4,'hub count');
  const frames=[];
  for(const win of [a,b,c,d]){
    const {rect}=await win.inspect();
    frames.push({pid:win.pid,handle:win.handle,rect});
  }
  note('concurrent-workspaces',{frames});
  assert.equal(new Set(frames.map(f=>f.handle)).size,4);
  assert.equal(new Set(frames.map(f=>f.pid)).size,4);
  assert.equal(new Set(frames.map(f=>f.rect.slice(0,2).join(','))).size,4,'existing windows overlap exactly');
  await shot('07-manage');await btn('关闭窗口管理',modal).click();
  await d.call('close');await until(async()=>(await ui.list()).length===3,'child close');
  const [e]=await startWindow('08-reopen',shortcut);
  const views=[a,b,c,e];assert.equal(new Set(views.map(w=>w.handle)).size,4);
  for(const w of views)await w.call('close');
  await until(async()=>!(await ui.list()).length,'empty');
  await wait(1800);
  await side.click();await modal.getByText('还没有独立窗口',{exact:true}).waitFor();await shot('09-empty');
  await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
  note('pass-empty',{distinct:4,closed:true});
  report.ok=true;
  }
 }catch(e){
  note('interrupted',{message:String(e.message).slice(0,450),overlays:await mainOnly().catch(()=>[])});
  await shot('failure').catch(()=>{});throw e;
 }finally{finishing=true;}
}finally{
 if(ui){
   for(const w of await ui.list().catch(()=>[]))await ui.connect(w).call('close').catch(()=>{});
   ui.close();
 }
 if(local)local.release();
 if(lite){
    for(const id of (await lite.invoke('list').catch(()=>({ids:[]}))).ids)await lite.invoke('close',id).catch(()=>{});
    lite.close();
 }
 const exitStarted=Date.now();
 if(session)await session.finish();
 if(local)await local.close();
 if(report.ok && report.errors.length){
   report.ok=false;save();
   assert.deepEqual(report.errors,[],'Renderer failed');
 }
 if(report.ok && trial!=='final' && report.launches.some(v=>v.ok && v.mode!=='lite')){
    const left=()=>groups().filter(n=>!initialGroups.has(n));
    const afterFinish=left().length;
    for(let i=0;i<40 && left().length;i++)await wait(200);
    const residue=left().length;
    if(residue)report.ok=false;
    note('private-groups',{previous:initialGroups.size,afterFinish,residue,elapsedMs:Date.now()-exitStarted});
    assert.equal(residue,0,'new private WebView2 group remained after last close');
 }
 save();
}
