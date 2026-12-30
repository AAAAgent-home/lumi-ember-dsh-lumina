// Opt-in Desktop acceptance in a fresh isolated, user-owned directory.
// No ordinary DSH profile, browser, saved account or authorization material.
import fs from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';

const here=dirname(fileURLToPath(import.meta.url)), src=resolve(here,'..');
const repo=src;
const profileName=process.env.LM_WINDOW_LAB || 'workspace-main';
assert.match(profileName,/^[a-zA-Z0-9_-]{2,42}$/);
const proofName=process.env.LM_WINDOW_PROOF||profileName;
assert.match(proofName,/^[a-zA-Z0-9_-]{2,42}$/);
const proof=join(repo,'evidence/ASTRA/MAIN',proofName);
const records=[];
function note(kind,value) {
  const data = {kind,value};
  records.push(data);
  console.log(kind,JSON.stringify(value).slice(0,550));
  fs.writeFileSync(join(proof,'W-desktop.json'),JSON.stringify(records,null,2));
}
const read=file=>fs.readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
async function until(action,label,timeout=15000) {
  const deadline=Date.now()+timeout;
  let reason='';
  while(Date.now()<deadline) {
    try {const result=await action(); if(result)return result;}
    catch (e) {reason=String(e);}
    await wait(260);
  }
  throw Error('等待超时 '+label+' '+reason);
}
export function testWorkspace(owner,proof,env){
  const shell=join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const proc=spawn(shell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-File',
    join(here,'dsh-webview-ui.ps1'),'-LabParent',String(owner),'-Action','stream','-Path',proof],
    {stdio:'pipe',env,cwd:here,windowsHide:true});
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  proc.stderr.on('data',d=>console.warn('UIA',d.toString().slice(0,260)));
  async function call(action,view={},extra={}) {
    proc.stdin.write(JSON.stringify({action,pid:view.pid,handle:view.handle,...extra})+'\n');
    const data=await lines.next();
    if(data.done)throw Error('UIA closed');
    const result=JSON.parse(data.value);
    if(result.error)throw Error(result.error+' at '+result.number);
    return result;
  }
  const list=async()=>(await call('list')).windows;
  const connect=v=>{
    const inspect=()=>call('inspect',v);
    const match=(state,text)=>state.items.some(n=>n.name?.includes(text));
    const item=(state,name)=>state.items.find(n=>n.name===name);
    const value=async name=>item(await inspect(),name)?.value;
    const ask=(key,name)=>until(async()=>item(await inspect(),name)?.[key],name);
    const has=async text=>match(await inspect(),text);
    const showing=(text,timeout=21000)=>until(()=>has(text),text,timeout);
    const click=name=>call('click',v,{name});
    const fill=(text,name='输入消息')=>call('fill',v,{name,value:Buffer.from(text).toString('base64')});
    const shot=async label=>{await wait(440);await call('capture',v,{file:'W-'+label+'.png'});};
    const select=async(title,searchTerm=title)=>{
      await fill(searchTerm,'搜索会话');
      await wait(600);
      await until(async()=>{const s=await inspect();return s.items.some(n=>n.name==='会话 '+title&&!n.offscreen&&n.enabled);},'找到候选 '+title);
      await click('会话 '+title);
      await until(async()=>(await inspect()).title.includes(title),'切至 '+title);
      await fill('','搜索会话');
    };
    return {...v,call:(op,extra)=>call(op,v,extra),inspect,item,select,match,value,has,showing,click,fill,shot,enabled:n=>ask('enabled',n)};
  };
  return {list,connect,close:()=>proc.stdin.end()};
}

async function exercise() {
  fs.mkdirSync(proof,{recursive:true});
  const {launch}=await import('../tools/lab/launch.mjs');
  const preserveProfile=process.argv.includes('--preinstalled');
  const gallery=process.argv.includes('--gallery'),restart=process.argv.includes('--restart');
  const media=[],posters=[];
  const track=url=>{if(url.includes('/skin-assets/lumina-amber/'))media.push(url.split('/skin-assets/lumina-amber/').pop().split('?')[0]);};
  const session=await launch({kind:'desktop',name:profileName,source:process.env.LUMINA_PACKAGE||repo,
    options:{models:true,fixtures:true,worktrees:true,synthetic:16000,approvalTest:true,ownedTemp:true,preserveProfile}});
  const {page,box}=session;
  let ui;
  const capture=async name=>page.screenshot({path:join(proof,'W-'+name+'.png')});
  if(gallery)page.on('request',req=>track(req.url()));
  const seen=[],traffic=[];
  page.on('request',req=>{
    if(!req.url().endsWith('/api/dsh/lumina-suite'))return;
    try{
      const {op,args}=req.postDataJSON();
      if(op==='windowSync'||op==='windowWatch')traffic.push({op,time:Date.now(),count:args.items?.length||1});
    }catch{}
  });
  page.on('response',async response=>{
    if(!response.url().endsWith('/api/dsh/lumina-suite'))return;
    try{
      const data=await response.json();const args=response.request().postDataJSON();
      if(gallery&&['windowOpen','windowSync'].includes(args.op)&&args.args.appearance){
        const {wall,theme,stillQuality}=args.args.appearance;
        posters.push({wall,theme,stillQuality,result:response.status()});
      }
      if(args.op==='windowSync' && !data.result?.command && !args.args.ack && data.ok)return;
      if(args.op==='revisions'||args.op==='windowWatch'&&data.ok)return;
      const info={op:args.op,id:args.args.id,status:response.status(),code:data.code,kind:data.result?.command?.kind,
        target:data.result?.command?.id,ack:args.args.ack?.ok,reason:args.args.ack?.reason,created:args.args.ack?.sessionId};
      seen.push(info);
      if(!data.ok || args.op.startsWith('window'))note('owner',info);
    }catch{}
  });
  try{
    page.setDefaultTimeout(10000);
    await page.locator('[data-lm-launch]').waitFor({timeout:230000});
    const seed=await until(()=>json(join(box.lab,'seed.json')),'合成数据');
    const model=()=>json(join(box.lab,'model-state.json'));
    const initial=await until(()=>model(),'合成模型');
    assert.equal(initial.phase,'ready');
    note('desktop',{version:await session.app.evaluate(({app})=>app.getVersion()),model:'local-synthetic',count:seed.results.length});
    const id=n=>seed.results.find(x=>x.n===n).id;
    ui=testWorkspace(initial.pid,proof,box.env);
    const windows=ui.list;
    const phases=()=>read(join(box.lab,'model-phases.jsonl')).trim().split(/\r?\n/).map(JSON.parse);
    const hasPhase=(run,phase)=>phases().some(p=>p.run===run&&p.phase===phase);
    const waitPhase=(run,phase,timeout=38000)=>until(()=>hasPhase(run,phase),'本地合成任务 '+run+' '+phase,timeout);
    const waitMessage=async(w,run)=>w.showing('本地合成答复 · '+run,30000);
    const title=n=>seed.results.find(x=>x.n===n).title;
    await wait(1800);
    for(let i=0;i<3;i++){
      const close=page.locator('.lumina-boot-skip:visible,button:visible').filter({hasText:/^(继续|跳过 · Esc|知道了|我知道了)$/}).first();
      if(await close.count()){await close.click({timeout:3000}).catch(()=>{});await wait(450);}
    }
    if(await page.getByText('开始使用',{exact:true}).isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click();
    assert.deepEqual(await windows(),[]);
    const privatePool=join(box.local,'LuminaDSH/WebView2');
    const groupCount=()=>fs.existsSync(privatePool)?fs.readdirSync(privatePool).length:0;
    note('cold',{nativeWorkspaceCount:0,privateProfiles:groupCount()});
    if(process.argv.includes('--smoke')||process.argv.includes('--fork-window')){
      assert.equal(groupCount(),0,'A prior private profile remains. Use a new isolated input for this run.');
    }
    const side=n=>page.locator('[data-lm-session-id="'+id(n)+'"]:visible').first();
    const clickMenu=async n=>{
      await wait(600);
      for(let i=0;i<3;i++){
        await side(n).click({button:'right'});
        const action=page.getByText('在新窗口中打开',{exact:true}).last();
        await action.waitFor();
        if(!fs.existsSync(join(proof,'W-menu.png')))await capture('menu');
        if(await action.isVisible()){await action.click({timeout:2400});return;}
      }
      throw Error('未见窗口菜单');
    };
    const open=async(n,from)=>{
      const known=await windows();
      const started=Date.now();
      if(from)await from.click('在新窗口中打开');
      else await clickMenu(n);
      const found=await until(async()=>(await windows()).find(v=>!known.some(k=>k.pid===v.pid)&&v.title.includes(title(n))),'工作区 '+n,30000);
      const w=ui.connect(found);
      const loaded=await w.inspect();
      note('opened',{pid:w.pid,handle:w.handle,title:found.title,loadMs:Date.now()-started,via:from?'sibling':'main',size:loaded.size});
      if(!loaded.items.length)throw Error('Empty automation tree');
      await w.enabled('新会话');
      return w;
    };
    const setSkin=async values=>page.evaluate(values=>{
      const key='lumina:standalone:v1';
      const prev=JSON.parse(localStorage.getItem(key)||'{}');
      localStorage.setItem(key,JSON.stringify({...prev,values:{...prev.values,...values}}));
    },values);
    // Start from the real appearance settings and reopen the isolated renderer.
    if(!gallery||!restart){
      await setSkin({sceneChoice:gallery?'wall-lm-still-glasshouse':'wall-train',scene:true,sceneDuringChat:true,theme:gallery?'light':'dark',
        wallpaperMode:gallery?'auto':'still',stillQuality:'lite',displayRig:'holo',boot:false,sceneStrength:42});
      await page.reload({waitUntil:'domcontentloaded'});
    }
    await page.locator('[data-lm-launch]').waitFor({timeout:42000});
    await wait(1600);
    const skip=page.locator('.lumina-boot-skip:visible').first();
    if(await skip.count())await skip.click().catch(()=>{});
    // The first native workspace restore can still be in progress even
    // after the suite launcher is visible. Wait for the host's active row,
    // then target the actual title control rather than a decorative wrapper.
    await page.locator('.lm-side-open[aria-current="page"]:visible').first().waitFor({timeout:42000});
    const firstTitle=side(3).locator('button.lm-side-open');
    await firstTitle.click();
    await page.locator('[data-lm-session-id="'+id(3)+'"] .lm-side-open[aria-current="page"]').first().waitFor({timeout:24000});
    const main=page.getByText('访谈的开放编码怎么做？',{exact:false}).first();
    await main.waitFor({timeout:18000});
    await capture('00-main');
    const {pkg}=await import('../tools/lab/environment.mjs');
    const invoke=(op,args)=>page.evaluate(async({version,op,args})=>{
      const response=await fetch('/api/dsh/lumina-suite',{method:'POST',headers:{'content-type':'application/json','x-lumina-suite':version},body:JSON.stringify({op,args})});
      return response.json();
    },{version:pkg.version,op,args});
    assert.equal(id(7),'session-10000000-0000-4000-8000-000000000007');
    assert.equal(json(join(box.lab,'isolation.json')).root,box.lab);
    if(gallery){
      const {luminaMedia:{stills}}=await import('../lib/media.js');
      const saved=async()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
      const key=w=>'wall-'+w.id;
      if(restart){
        assert.equal((await saved())[id(2)]?.sceneChoice,key(stills[7]));
        const initial=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>e.name));
        initial.forEach(track);
      }
      const a=await open(2);await a.showing('哪些聚落');
      const closeLook=()=>a.click('取消');
      const openLook=async()=>{
        const buttons=(await a.inspect()).items.filter(n=>n.enabled&&!n.offscreen);
        const activity=buttons.find(b=>b.name==='会话外观')||buttons.find(b=>b.name==='打开会话外观');
        assert.ok(activity,'会话外观入口');
        await a.click(activity.name);await a.enabled('保存外观');
      };
      const checkNotice=async(art,quality='轻量')=>a.showing('静景 · '+art.label+' · '+quality);
      const settle=async w=>{
        await until(async()=>(await saved())[id(2)]?.sceneChoice===(w?key(w):undefined),'会话选项回读');
        await until(async()=>posters.at(-1)?.wall===key(w||stills[0]),'工作区主窗回执');
        await wait(1200);
      };
      await a.enabled('会话外观');
      if(!restart){
        await a.shot('art-00-follow-light');
        for(const [i,w] of stills.entries()){
          await openLook();
          if(i===0)await a.shot('art-00-gallery-light');
          await a.click(w.label);
          await checkNotice(w);await a.click('保存外观');
          await settle(w);await a.shot('art-0'+(i+1)+'-lite');
        }
        await page.locator('[data-lm-launch]').click();
        const button=(el,name)=>el.getByRole('button',{name,exact:true});
        await button(page.locator('.lm-manager:visible').first(),'套件设置').click();
        await button(page.locator('.lm-settings:visible').first(),'全局外观设置').click();
        const appearance=page.locator('#lumina-settings');
        await appearance.locator('[data-key="theme"]').selectOption('dark');
        await appearance.locator('[data-key="stillQuality"]').selectOption('native');
        await until(async()=>posters.at(-1)?.theme==='dark'&&posters.at(-1)?.stillQuality==='native','工作区跟随全局画质与主题');
        await button(appearance,'关闭').click();await wait(700);await page.keyboard.press('Escape');
        await openLook();await checkNotice(stills[7],'高清');await a.shot('art-09-dark-gallery');
        await closeLook();await a.shot('art-10-dark-hd');
      }else{
        assert.equal(posters.at(-1).theme,'dark');
        assert.equal(posters.at(-1).stillQuality,'native');
        await a.shot('art-11-restart');
        await openLook();await checkNotice(stills[7],'高清');await a.shot('art-12-readback');
        await closeLook();
      }
      await a.call('resize',{width:770,height:1152});await wait(850);
      const s=await a.inspect();assert.ok(s.size[0]<s.size[1]);
      await a.shot(restart?'art-13-narrow':'art-10-narrow-dark');
      if(restart){
        await openLook();await checkNotice(stills[7],'高清');
        await a.click('跟随全局');await a.click('保存外观');await settle(null);
        await a.shot('art-14-follow-glasshouse');
        await side(2).click();
        await page.waitForFunction(()=>document.querySelector('#lumina-scene')?.dataset.lmWall==='lm-still-glasshouse');
        await capture('art-15-main-follow');
      }
      const videos=media.filter(p=>p.startsWith('walls/')&&/\.mp4$/.test(p));
      note('art',{restart,posters,mainRequests:media.filter(p=>/^(stills|walls)\//.test(p)),videos,rect:s.rect,mode:'static webp via WebView2 local resources'});
      assert.deepEqual(videos,[]);
      await a.call('close');await until(async()=>!(await windows()).length,'关窗');
      await until(()=>!fs.readdirSync(join(box.local,'LuminaDSH/WebView2')).length,'临时数据释放');
      note('gallery-pass',{restart,persisted:true,desktop:true,localOnly:true});return;
    }
    if(process.argv.includes('--hub')){
      const count=async()=>(await invoke('list',{view:'active',limit:60})).result.total;
      const before=await count();
      const blank=async run=>{
        const known=await windows(),start=Date.now();
        await run();
        const v=await until(async()=>(await windows()).find(n=>!known.some(k=>k.pid===n.pid)&&n.title.includes('新工作区')),'打开空白工作区',30000);
        const w=ui.connect(v);await w.enabled('选择项目新建会话');
        note('blank',{number:known.length+1,loadMs:Date.now()-start,home:true,canCreate:true});
        return w;
      };
      const windowHub=page.locator('dialog.lm-window-hub[open]');
      const useCenter=async()=>{
        if(!await windowHub.count())await page.keyboard.press('Control+Alt+l');
        await windowHub.waitFor();
        await windowHub.locator('.lm-wh-count').filter({hasText:/\d+ \/ 6/}).waitFor();
      };
      const centerAction=label=>windowHub.getByRole('button',{name:label,exact:true}).click();
      const a=await blank(()=>page.keyboard.press('Control+Shift+n'));
      await a.shot('hub-01-home');
      assert.equal(await count(),before,'打开空白工作区不产生会话');
      await a.select(title(7),'整理访谈');
      await a.showing('第一轮提问');await a.fill('窗口 1 留在这里的草稿');
      await a.select(title(2),'走访提纲');await a.enabled('返回上一会话');
      await a.click('返回上一会话');await a.showing('第一轮提问');
      assert.equal(await a.value('输入消息'),'窗口 1 留在这里的草稿');
      await a.enabled('前进到下一会话');await a.click('前进到下一会话');
      await a.showing('哪些聚落');await a.enabled('返回上一会话');await a.click('返回上一会话');
      await a.showing('第一轮提问');
      await a.click('窗口管理');await a.enabled('新建工作区窗口');await a.shot('hub-02-new');
      const b=await blank(()=>a.click('新建工作区窗口'));
      assert.equal(await count(),before);
      note('travel',{homeWithoutRecord:true,back:true,forward:true,retained:true});
      await b.select(title(2),'走访提纲');await b.showing('哪些聚落');
      const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
      await b.enabled('会话外观');await b.click('会话外观');await b.enabled('星坠镜湖');await b.shot('hub-03-still-gallery');
      await b.click('星坠镜湖');await b.click('保存外观');
      await until(async()=>(await saved())[id(2)]?.sceneChoice==='wall-lm-still-mirror','副窗静景集应用');
      await wait(1800);await b.shot('hub-04-still');
      const c=await open(2,b);await c.showing('哪些聚落');await c.shot('hub-05-clone');
      await c.click('会话外观');await c.enabled('温室初晴');await c.click('温室初晴');await c.click('保存外观');
      await until(async()=>(await saved())[id(2)]?.sceneChoice==='wall-lm-still-glasshouse','另一窗口切换静景');
      await wait(1700);await b.shot('hub-06-after-sync');
      await b.click('会话外观');await b.click('跟随全局');await b.click('保存外观');
      await until(async()=>!(await saved())[id(2)]?.sceneChoice,'副窗跟随全局');
      await wait(1500);await c.shot('hub-07-inherit');
      note('still-siblings',{id:id(2),applied:['lm-still-mirror','lm-still-glasshouse','inherit'],mainSelectionUnchanged:await main.isVisible()});
      const live=[a,b,c];
      if(process.argv.includes('--four')){
        const launcher=page.locator('[data-lm-windows]');
        assert.equal(await launcher.count(),1);
        await launcher.click();await windowHub.waitFor();
        await until(async()=>await windowHub.locator('.lm-wh-item').count()===3,'侧栏窗口管理入口');
        await capture('hub-08-main-management');
        const d=await blank(()=>centerAction('新建工作区窗口'));
        await d.select(title(7),'整理访谈');await d.showing('第一轮提问');
        await d.click('收起侧栏');live.push(d);
      }
      await b.fill('第二个窗口的内容只在这里');
      await c.fill('第三个窗口的独立草稿');await c.click('收起侧栏');
      assert.equal(await b.value('输入消息'),'第二个窗口的内容只在这里');
      assert.ok(await main.isVisible());
      const mode=async(style,label)=>{
        const rects=[];
        for(let n=0;n<live.length;n++){
          const w=live[n],s=await w.inspect();
          const name='hub-'+label+'-'+(n+1);
          assert.ok(s.rect[2]>0&&s.rect[3]>0);
          await w.shot(name);
          rects.push({no:n+1,rect:s.rect,name:s.title,file:'W-'+name+'.png'});
        }
        for(const [i,{rect:[x,y,w,h]}] of rects.entries()){
          for(const {rect:[rx,ry,rw,rh]} of rects.slice(i+1)){
            if(style==='tile')assert.ok(Math.min(x+w,rx+rw)<=Math.max(x,rx)+2||Math.min(y+h,ry+rh)<=Math.max(y,ry)+2,'各窗口不重叠');
            else assert.ok(rx>x&&ry>y&&rx<x+w&&ry<y+h,'层叠窗口必须有位移和重叠');
          }
        }
        note(style,rects);
      };
      await useCenter();
      await until(async()=>await windowHub.locator('.lm-wh-item').count()===live.length,'主窗管理清单');
      assert.ok((await windowHub.innerText()).includes('有草稿'));
      assert.ok(!(await windowHub.innerText()).includes('第二个窗口的内容只在这里'));
      await capture('hub-09-list');
      if(process.argv.includes('--idle-proof')){
        await wait(3200);
        const start=Date.now();
        const cpu=()=>session.app.evaluate(({app})=>app.getAppMetrics().map(({type,cpu,memory})=>({
          type,cpu:cpu.percentCPUUsage,privateKiB:memory.privateBytes})));
        await cpu();
        await wait(13000);
        const metrics=await cpu();
        const stop=Date.now(),quiet=traffic.filter(t=>t.time>=start&&t.time<stop);
        const counts={windows:live.length,durationMs:stop-start,requests:quiet.length,
          watch:quiet.filter(t=>t.op==='windowWatch').length,
          sync:quiet.filter(t=>t.op==='windowSync').length,largestGroup:Math.max(0,...quiet.map(t=>t.count)),metrics};
        note('idle-window-traffic',counts);
        if(!process.argv.includes('--no-watch')){
          assert.ok(counts.watch>=3&&counts.watch<=9&&counts.sync===0&&counts.largestGroup===live.length);
        }else assert.ok(!counts.watch&&counts.sync>=live.length*12);
      }
      await centerAction('平铺工作区窗口');await wait(1350);
      await mode('tile','10-tile');
      await a.click('窗口管理');await a.enabled('层叠工作区窗口');await a.shot('hub-11-narrow-center');
      await a.click('层叠工作区窗口');await wait(1400);
      await mode('cascade','12-cascade');
      await b.click('窗口管理');await b.enabled('最小化窗口 1');
      await b.shot('hub-12-controls');
      await b.click('最小化窗口 1');
      await until(async()=>(await a.inspect()).state==='Minimized','窗口 1 最小化');
      await b.enabled('还原窗口 1');await b.shot('hub-13-minimized');
      await b.click('还原窗口 1');await until(async()=>(await a.inspect()).state==='Normal','窗口 1 还原');
      assert.equal(await a.value('输入消息'),'窗口 1 留在这里的草稿');
      await useCenter();await centerAction('关闭窗口 3');
      await until(async()=>(await c.inspect()).prompt,'从主窗远程关闭时草稿询问');
      await c.shot('hub-14-draft-guard');await c.click('继续编辑');
      assert.equal(await c.value('输入消息'),'第三个窗口的独立草稿');
      assert.equal((await windows()).length,live.length);
      assert.equal(await windowHub.locator('.lm-wh-item').count(),live.length);
      await centerAction('关闭窗口 3');await until(async()=>(await c.inspect()).prompt,'重新关闭');
      await c.click('丢弃并关闭');
      await until(async()=>await windowHub.locator('.lm-wh-item').count()===live.length-1,'关闭后移除清单');
      await capture('hub-15-after-close');
      await centerAction('关闭窗口管理');
      assert.equal(await b.value('输入消息'),'第二个窗口的内容只在这里');
      assert.ok(await main.isVisible());assert.equal(await count(),before);
      for(const w of live.filter(x=>x.pid!==c.pid)){
        const old=(await windows()).length;
        await w.call('close');
        await until(async()=>{if((await windows()).length===old-1)return true;
          if((await w.inspect()).prompt)await w.click('丢弃并关闭');
          return false;
        },'关闭其余窗');
      }
      await until(()=>!fs.readdirSync(join(box.local,'LuminaDSH/WebView2')).length,'工作区全部回收');
      if(process.argv.includes('--idle-proof')){
        await wait(2200);
        const start=Date.now();await wait(2700);
        const leftover=traffic.filter(t=>t.time>=start);
        note('after-last-window',{durationMs:Date.now()-start,requests:leftover.length});
        assert.equal(leftover.length,0);
      }
      note('hub-pass',{windows:live.length,actions:['home','clone','back','forward','tile','cascade','minimize','restore','draft-cancel','close'],
        sessionCountBefore:before,sessionCountAfter:await count(),preserved:true,privateProfiles:0});
      return;
    }
    if(process.argv.includes('--fork-window')){
      const preview=async target=>(await invoke('preview',{id:target})).result.messages;
      const source=await preview(id(7));
      assert.equal(source.length,6);
      const mgr=page.locator('.lm-manager'), dialog=page.locator('.lm-dialog[open]');
      await page.locator('[data-lm-launch]').click();
      await mgr.locator('[data-lm-session-id="'+id(7)+'"] .lm-read').click();
      await mgr.locator('.lm-message').nth(3).getByRole('button',{name:'从此处分叉',exact:true}).click();
      await dialog.getByRole('combobox',{name:'创建后'}).selectOption('new');
      await capture('fork-01-select');
      await dialog.getByRole('button',{name:'核对分叉',exact:true}).click();
      await dialog.getByRole('button',{name:'创建分叉'}).waitFor();
      await capture('fork-02-review');
      const response=page.waitForResponse(res=>res.url().endsWith('/lumina-suite')&&res.request().postDataJSON()?.op==='fork',{timeout:60000});
      await dialog.getByRole('button',{name:'创建分叉',exact:true}).click();
      const body=await (await response).json();
      if(!body.ok)throw Error(body.code+' '+body.message);
      const info=body.result;
      assert.notEqual(info.sessionId,id(7));assert.equal(info.cutoffSeq,source[3].seq);
      assert.equal(info.model,'offline');assert.equal(info.agentPreset,'standard');
      assert.equal(info.projectId,seed.projects[0].id);
      await until(()=>seen.find(s=>s.op==='windowOpen' && s.id===info.sessionId&&s.status===200),'分叉子窗口打开回执',28000);
      assert.equal(seen.filter(s=>s.op==='fork').length,1);
      const opened=await until(async()=>(await windows())[0],'新窗口');
      const child=ui.connect(opened);
      await child.showing('第一轮答复 · 2');
      assert.equal(await child.has('第一轮提问 · 3'),false);
      const paired=rows=>rows.map(r=>[r.role,r.text]);
      assert.deepEqual(paired(await preview(info.sessionId)),paired(source.slice(0,4)));
      await child.shot('fork-03-child');
      if(await mgr.isVisible())await mgr.getByRole('button',{name:'关闭会话管理器'}).click();
      assert.ok(await main.isVisible());
      await child.fill('W1 分叉后独立继续');
      await child.click('发送消息');await waitPhase(1,'started');await waitMessage(child,1);
      assert.ok(await main.isVisible());
      assert.deepEqual(paired(await preview(id(7))),paired(source));
      assert.ok((await preview(info.sessionId)).some(v=>v.text==='W1 分叉后独立继续'));
      await child.shot('fork-04-continue');
      await child.call('close');await until(async()=>!(await windows()).length,'关闭新窗口');
      await until(()=>groupCount()===0,'释放窗口');
      note('after-release',{privateProfiles:groupCount()});
      note('fork-in-window',{oneFork:true,sessionId:info.sessionId,cutoff:info.cutoffSeq,messages:4,agentPreset:info.agentPreset,model:info.model,sourceUnchanged:true,continuedInNewWindow:true});
      return;
    }
    const beforeOpen=await invoke('deletePlan',{ids:[id(7)]});
    const a=await open(7);
    const assertMain=async()=>assert.ok(await main.isVisible(),'主窗保持自己的会话');
    await a.showing('第一轮提问');
    await a.fill('工作区甲 · 我的草稿');
    await a.shot('01-A');
    const activeCheck=await invoke('deletePlan',{ids:[id(7)]});
    assert.ok(activeCheck.ok,JSON.stringify(activeCheck).slice(0,350));
    assert.equal(activeCheck.result.canDelete,false);
    assert.equal(activeCheck.result.token,undefined);
    assert.ok(activeCheck.result.windowIds.includes(id(7)));
    assert.ok(['paused','blocked'].includes(activeCheck.result.status));
    assert.equal(beforeOpen.result?.canDelete,true);
    assert.deepEqual(beforeOpen.result.targets.map(t=>t.id),[id(7)]);
    const afterOpen=await invoke('deleteExecute',{confirmed:true,token:beforeOpen.result.token,targetIds:[id(7)]});
    assert.equal(afterOpen.code,'windows/in-use');
    assert.ok(afterOpen.windowIds.includes(id(7)));
    const preserved=await invoke('source',{id:id(7)});
    assert.equal(preserved.result.id,id(7));
    assert.equal(preserved.result.title,title(7));
    note('deletion-guard',{beforeOpen:'ready',activeCheck:activeCheck.result.blockedReason,afterOpen:afterOpen.code,preserved:true});
    await a.click('分区');
    const extra=await invoke('classify',{op:'create',name:'实地走访'});
    assert.ok(extra.ok);
    const assigned=await invoke('classify',{op:'assign',ids:[id(7)],sectionId:extra.result.id});
    assert.ok(assigned.ok);
    await a.showing('分区 实地走访');
    await a.shot('01-sections');
    await a.click('项目树');
    await a.showing('项目 fairagent-polarization');
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    note('section-change',{mainUpdated:true,inOtherWindow:true});
    await assertMain();
    await a.click('收起侧栏');
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    await a.shot('02-collapsed');
    await a.click('展开侧栏');await wait(460);
    await a.select(title(2),'走访提纲');
    await a.showing('哪些聚落');
    assert.equal(await a.value('输入消息'),'');
    await a.shot('03-switched');
    await a.select(title(7),'整理访谈');
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    await assertMain();note('navigation',{retained:true,mainUnchanged:true});
    await a.call('close');
    await until(async()=>(await a.inspect()).prompt,'关窗草稿提醒');
    await a.shot('04-draft');
    await a.click('继续编辑');
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    if(process.argv.includes('--smoke')){
      await a.call('close');await wait(350);await a.click('丢弃并关闭');
      await until(async()=>!(await windows()).length,'关闭工作区');
      // The HWND disappears before the WebView2 process has released its
      // profile. Keep the owner alive for the normal bounded release.
      await until(()=>groupCount()===0,'关闭工作区后等待释放');
      note('after-release',{privateProfiles:groupCount()});
      note('smoke','success');return;
    }
    const b=await open(7,a);
    await b.fill('工作区乙 · 独立输入');
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    assert.equal(await b.value('输入消息'),'工作区乙 · 独立输入');
    await b.shot('05-B');
    await assertMain();
    const browserPool=join(box.local,'LuminaDSH/WebView2');
    const groups=fs.readdirSync(browserPool).filter(f=>/^g-[a-f0-9]{32}-[a-f0-9]+$/i.test(f));
    assert.equal(groups.length,1);
    const members=fs.readdirSync(join(browserPool,groups[0])).filter(f=>f.startsWith('member-'));
    assert.equal(members.length,2);
    note('twoWindows',{draftsIndependent:true,sameBackend:true,groups:groups.length,members:members.length});
    await b.enabled('会话外观');
    const savedLook=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
    const beforeAppearance=await savedLook();
    await b.click('会话外观');await b.enabled('星环归航');
    await b.click('星环归航');await b.shot('05-choice');
    await b.click('保存外观');
    await until(async()=>(await savedLook())[id(7)]?.sceneChoice==='wall-orbit','副窗设置写回正确 ID');
    assert.deepEqual((await savedLook())[id(3)],beforeAppearance[id(3)]);
    await wait(1800);
    await a.shot('05-appearance-a');await b.shot('05-appearance-b');
    await a.click('会话外观');await a.enabled('保存外观');
    await a.shot('05-choice-synced');
    await a.click('雨幕列车');await a.click('保存外观');
    await until(async()=>(await savedLook())[id(7)]?.sceneChoice==='wall-train','同会话另一窗口更改外观');
    assert.deepEqual((await savedLook())[id(3)],beforeAppearance[id(3)]);
    await assertMain();
    assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
    assert.equal(await b.value('输入消息'),'工作区乙 · 独立输入');
    note('appearance',{correctSession:true,retained:true,selection:['wall-orbit','wall-train']});
    await b.click('在主窗打开设置');
    const prefs=page.locator('.lm-settings:visible').first();
    await prefs.waitFor();
    for(const enabled of [false,true]){
      const control=prefs.getByRole('switch',{name:'多窗口',exact:true});
      assert.equal(await control.getAttribute('aria-checked'),String(!enabled));
      await control.click();
      await until(async()=>await control.getAttribute('aria-checked')===String(enabled),'保存多窗口开关');
      for(const w of [a,b]){
        await until(async()=>await w.has('在新窗口中打开')===enabled,'所有副窗同步设置');
      }
      assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
      assert.equal(await b.value('输入消息'),'工作区乙 · 独立输入');
      await b.shot(enabled?'05-restored':'05-disabled');
    }
    await page.keyboard.press('Escape');
    await prefs.waitFor({state:'hidden'});
    await assertMain();
    note('preferences',{bothWindows:true,visibility:'off-on',draftsAndNavigation:true});
    if(!process.argv.includes('--skip-move')){
      const probe=async(w,label,action='inspect',extra=[])=>{
        const script=fs.realpathSync.native(join(box.home,'profiles/desktop/node_modules/@lumi-ember/dsh-lumina/suite/dsh-webview.ps1'));
        const shell=join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
        const proc=spawn(shell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-File',
          join(here,'dsh-webview-monitors.ps1'),'-LabParent',String(initial.pid),'-Action',action,
          '-OwnerPid',String(w.pid),'-WindowHandle',String(w.handle),'-ScriptPath',script,'-OwnedName',profileName,'-SampleMs','1750',...extra],
          {stdio:'pipe',env:{...box.env,TEMP:fs.realpathSync.native(process.env.TEMP)},cwd:here,windowsHide:true});
        const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
        proc.stdin.end();
        proc.stderr.on('data',d=>console.warn(d.toString().slice(0,200)));
        const answer=await lines.next();
        if(answer.done)throw Error('no monitor data');
        const v=JSON.parse(answer.value);
        if(!v.ok)throw Error('display test '+v.error+' '+v.line);
        fs.writeFileSync(join(proof,'W-display-'+label+'.json'),JSON.stringify(v,null,2));
        note('display',{label,action,monitors:v.monitorCount,after:v.after,
          processes:v.metrics.stableProcessCount,cpuMs:v.metrics.cpuDeltaMs,ms:v.metrics.elapsedWithQueriesMs,
          privateMiB:Math.round(v.metrics.privateWorkingSetPeakSampleBytes/1048576),complete:v.metrics.complete});
        return v;
      };
      const baseline=await probe(a,'A');
      const second=await probe(b,'B');
      const parts=[baseline,second].flatMap(p=>p.metrics.end.processes);
      const dedup=new Map(parts.map(row=>[row.pid,row]));
      note('shared-sample',{processes:dedup.size,privateMiB:+([...dedup.values()].reduce((a,n)=>a+n.privateWorkingSetBytes,0)/1048576).toFixed(2),
        startEndStable:[baseline,second].every(p=>p.metrics.start.count===p.metrics.stableProcessCount&&p.metrics.end.count===p.metrics.stableProcessCount&&!p.metrics.start.unknownPids.length&&!p.metrics.end.unknownPids.length),
        note:'sequential process-tree samples, including a shared browser attributed to first root'});
      for(const m of baseline.monitors) {
        const v=await probe(a,'move-'+m.index,'move',['-Monitor',String(m.index)]);
        assert.equal(v.after.monitor,m.index);assert.equal(v.after.fullyVisible,true);
        assert.equal(await a.value('输入消息'),'工作区甲 · 我的草稿');
      }
      await a.shot('06-moved');
      for(const w of [a,b]) {
        await w.call('minimize');
        await until(async()=>(await w.inspect()).state==='Minimized','最小化工作区');
        await w.call('restore');
        await until(async()=>(await w.inspect()).state==='Normal','还原工作区');
      }
      note('displays-complete',{count:baseline.monitors.length});
    }
    await a.fill('W1 关闭窗口后继续运行');
    await a.click('发送消息');
    await waitPhase(1,'started');
    await until(async()=>await a.value('输入消息')==='','收到回复后清空甲草稿');
    await b.showing('W1 关闭窗口后继续运行');
    assert.equal(await b.value('输入消息'),'工作区乙 · 独立输入');
    await b.shot('07-synced-running');
    await assertMain();
    await a.call('close');
    await until(async()=>!(await windows()).some(w=>w.pid===a.pid),'关窗甲');
    assert.equal(hasPhase(1,'completed'),false);
    await waitPhase(1,'completed');await waitMessage(b,1);
    assert.equal(await b.value('输入消息'),'工作区乙 · 独立输入');
    await b.shot('08-synced-done');
    note('continuedAfterClose',{run:1,mainUnchanged:true});
    const c=await open(2);
    await c.fill('W2 会话二并行');
    await b.fill('W3 会话七并行');
    await c.click('发送消息');await waitPhase(2,'started');
    await b.click('发送消息');await waitPhase(3,'started');
    assert.equal(hasPhase(2,'completed'),false);
    await c.shot('09-parallel-A');await b.shot('10-parallel-B');
    await waitPhase(2,'completed');await waitPhase(3,'completed');
    await waitMessage(c,2);await waitMessage(b,3);
    assert.ok(!await c.has('W3 会话七并行')&&!await b.has('W2 会话二并行'));
    await assertMain();
    note('parallel',{runs:phases().filter(x=>x.run===2||x.run===3),separate:true});
    await c.click('新会话');await c.shot('11-projects');
    await c.click('创建会话');await until(()=>seen.find(s=>s.created),'创建新会话');
    const created=seen.find(s=>s.created).created;
    await until(async()=> (await c.inspect()).title.includes(created.slice(-8)),'新会话定位');
    await c.enabled('输入消息');
    await c.fill('W4 新会话任务');await c.click('发送消息');
    await waitPhase(4,'started');await waitMessage(c,4);
    await c.shot('12-created');
    await assertMain();
    note('created',{created,run:4,mainUnchanged:true});
    await c.fill('W5 手动停止这次合成演示');await c.click('发送消息');
    await waitPhase(5,'started');await c.enabled('停止任务');
    await c.click('停止任务');await c.shot('13-stop');
    await c.click('确认停止');
    await waitPhase(5,'cancelled',20000);
    await until(async()=>!(await c.has('停止任务')),'停止后恢复输入框');
    await c.shot('14-stopped');
    assert.equal(hasPhase(5,'completed'),false);
    note('stop',{run:5,cancelled:true});
    await c.call('close');
    await until(async()=>(await windows()).length===1,'关闭 C 后独立 B');
    await b.fill('C3 合成审批样本');
    await page.clock.install({time:Date.now()});
    await page.clock.pauseAt(Date.now()+500);
    try {
      await b.showing('等待重连',21000);
      assert.ok(!(await b.inspect()).items.find(n=>n.name==='发送消息')?.enabled);
      await b.shot('15-offline');
    } finally { await page.clock.resume(); }
    await b.enabled('发送消息');
    assert.equal(await b.value('输入消息'),'C3 合成审批样本');
    note('reconnect',{test:'pause isolated main renderer clock',retained:true});
    await b.click('发送消息');
    await waitPhase(6,'started');
    await b.showing('去主窗处理');await b.shot('16-approval');
    const d=await open(7);
    await d.showing('去主窗处理');
    await d.shot('17-approval-mirror');
    await b.click('去主窗处理');
    await until(()=>seen.some(s=>s.kind==='main'&&s.target===id(7)),'主窗定位');
    const reject=page.getByRole('button',{name:/拒绝|不允许/}).first();
    await reject.waitFor({timeout:11000});
    await capture('18-main-approval');
    await reject.click();
    await until(()=>model().approval==='rejected','审批唯一拒绝');
    assert.deepEqual(model().audit,{asked:1,decided:1});
    await until(async()=>!(await b.has('去主窗处理'))&&!(await d.has('去主窗处理')),'两窗审批撤回');
    await waitPhase(6,'completed');
    assert.equal(model().count,6);
    note('approval',{approval:model().approval,audit:model().audit});
    await d.call('close');
    await b.click('在主窗管理会话');
    await page.locator('.lm-manager:visible').first().waitFor({timeout:10000});
    await capture('19-manager');await page.keyboard.press('Escape');
    await b.call('close');await until(async()=>!(await windows()).length,'末窗释放');
    await wait(1400);
    const released=join(box.local,'LuminaDSH/WebView2');
    if(fs.existsSync(released))await until(()=>!fs.readdirSync(released).length,'InPrivate释放');
    const again=await open(7);
    await waitMessage(again,6);await again.shot('20-reopened');
    await again.call('close');await until(async()=>!(await windows()).length,'再次关闭');
    await until(()=>!fs.readdirSync(released).length,'再次启动后释放末窗');
    note('passed',{realDSH:true,model:'local-synthetic',runs:6,allClosed:true});

  }catch(e){
    try{
      await capture('error-main');
      const views=await ui.list();
      for(const v of views){
        try{
          const w=ui.connect(v);await w.shot('error-'+w.pid);
          const s=await w.inspect();
          note('state',{title:s.title,size:s.size,prompt:s.prompt,items:s.items.filter(x=>x.kind==='Button'||x.kind==='Edit'||x.kind==='TabItem').map(x=>[x.name,x.enabled,x.offscreen])});
        }catch{}
      }
    }catch{}
    note('failure',{message:String(e).slice(0,350)});
    throw e;
  } finally {
    ui?.close();await session.finish();
  }
}
if(process.argv.includes('--isolated-desktop')){
  assert.equal(process.platform,'win32');
  const {runtime}=await import('../tools/lab/environment.mjs');
  assert.ok(fs.existsSync(join(runtime,'lib/main.js')));
  await exercise();
}