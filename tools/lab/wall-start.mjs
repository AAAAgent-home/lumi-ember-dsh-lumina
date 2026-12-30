// Restart both Web and Chromium. Use only the local fixture profile and a fixed
// loopback origin. Evidence omits credentials, query strings and session data.
import {setup,nm,root,pkg} from './environment.mjs';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {join} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const [name='b3w-start',label='sample',...modes]=process.argv.slice(2);
assert.match(name,/^b3w-[a-z0-9-]{1,30}$/);
assert.match(label,/^[a-z0-9-]{1,32}$/);
const port=35853,origin='http://127.0.0.1:'+port;
const out=join(process.env.LM_EVIDENCE_B3||join(root,'evidence','R3','B','boot-wall'),label);
fs.mkdirSync(out,{recursive:true});
const fixtures=process.env.LM_NO_FIXTURES!=='1';
const box=setup(name,'web',process.env.LUMINA_PACKAGE||root,{models:false,fixtures});
const still='lm-still-glasshouse';
const sessionStill='lm-still-aquarium';
function observe({origin,probe,version}){
 if(location.origin!==origin||top!==self)return;
 const events=[],media=[],seen=new Set(),paints=[];
 const time=()=>Math.round(performance.now());
 const note=(kind,fields={})=>events.push({at:time(),kind,...fields});
 const once=(kind,fields)=>{if(!seen.has(kind)){seen.add(kind);note(kind,fields);}};
 const file=src=>String(src||'').split('/skin-assets/lumina-amber/')[1]?.split(/[?#]/)[0]||'';
 const getItem=Storage.prototype.getItem;
 if(probe){
   const nativeFetch=window.fetch;
   window.fetch=function(input,init){
     const response=nativeFetch.call(this,input,init);
     if(init?.method==='HEAD'&&file(input)==='skin.css'&&!seen.has('parallel')){
       once('parallel');
       const css=document.createElement('link');css.rel='preload';css.as='style';
       css.href='/skin-assets/lumina-amber/suite.css';css.fetchPriority='high';document.head.append(css);
       const img=new Image();img.fetchPriority='high';img.src='/skin-assets/lumina-amber/stills/native/lm-still-glasshouse.webp';
       img.onload=()=>once('parallelImage');
       nativeFetch('/api/dsh/lumina-suite',{method:'POST',credentials:'same-origin',cache:'no-store',
          headers:{'Content-Type':'application/json','X-Lumina-Suite':version},body:JSON.stringify({op:'settings',args:{}})})
        .then(r=>once('settingsRead',{status:r.status}),()=>once('settingsError'));
     }
     return response;
   };
 }
 Storage.prototype.getItem=function(key){
   if(key==='dsh.sessions.current')once('hostSelection');
   if(key==='lumina:standalone:v1')once('readGlobal');
   if(key==='lumina:session-appearance:v2')once('readSession');
   return getItem.call(this,key);
 };
 const dom=new MutationObserver(records=>{
   const image=document.getElementById('lumina-scene-image');
   if(!seen.has('sidebar')&&document.querySelector('[data-slot="sidebar"]'))once('sidebar');
   if(image&&!seen.has('mounted')){
     once('mounted');
     image.setAttribute('elementtiming','lm-wall');
   }
   for(const r of records){
     if(r.target!==image||r.attributeName!=='src')continue;
     note('setImage',{from:file(r.oldValue),src:file(image.src)});
   }
 });
 dom.observe(document,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:['src']});
 for(const kind of ['load','error','loadeddata','playing']){
   document.addEventListener(kind,e=>{
     const t=e.target;
     if(t.id==='lumina-scene-image'||t.id==='lumina-amber-style'||t.classList?.contains('lumina-scene-video'))
       note(kind,{target:t.id||'video',src:file(t.src||t.href)});
   },true);
 }
 if(PerformanceObserver.supportedEntryTypes.includes('element')){
   new PerformanceObserver(list=>{
     for(const e of list.getEntries())if(e.identifier==='lm-wall')
       paints.push({src:file(e.url),at:Math.round(e.renderTime),loaded:Math.round(e.loadTime),size:[e.naturalWidth,e.naturalHeight]});
   }).observe({type:'element',buffered:true});
 }
 let last='';
 function frame(){
   const scene=document.getElementById('lumina-scene'),img=document.getElementById('lumina-scene-image');
   if(img?.isConnected&&scene){
     const video=scene.querySelector('video');
     const v=video&&!video.hidden&&video.readyState>=2;
     const node=v?video:img,style=getComputedStyle(node),rect=node.getBoundingClientRect();
     const ready=!!(v||img.complete&&img.naturalWidth);
     const styled=!!document.getElementById('lumina-amber-style')?.sheet;
     const shown=styled&&ready&&node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect.width>=innerWidth*.9&&rect.height>=innerHeight*.75;
     const overlay=!!document.querySelector('.lumina-boot-overlay');
     const state={wall:scene.dataset.lmWall||'',src:file(node.currentSrc||node.src),ready,styled,shown,overlay,
       type:v?'video':'image',status:scene.dataset.wallpaperStatus,opacity:style.opacity,transition:style.transitionDuration};
     const next=JSON.stringify(state);
     if(next!==last&&media.length<100){media.push({at:time(),...state});last=next;}
     if(shown)once(v?'videoVisible':'imageVisible',{src:state.src,overlay});
     if(shown&&!overlay)once('uncovered',{src:state.src});
   }
   if(performance.now()<60000)requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
 window.wallProbe={events,media,paints,finish(){
   dom.disconnect();Storage.prototype.getItem=getItem;
   const resources=performance.getEntriesByType('resource').filter(e=>/lumina|client\.js/.test(new URL(e.name).pathname))
    .map(e=>({file:file(e.name)||new URL(e.name).pathname.split('/').pop().slice(-80),type:e.initiatorType,start:Math.round(e.startTime),
      sent:Math.round(e.requestStart),response:Math.round(e.responseStart),end:Math.round(e.responseEnd),status:e.responseStatus,size:e.transferSize}));
   if(probe)for(const e of performance.getEntriesByType('resource')){
     if(e.initiatorType==='script'||e.initiatorType==='fetch')resources.push({file:'[host]',type:e.initiatorType,
       start:Math.round(e.startTime),sent:Math.round(e.requestStart),response:Math.round(e.responseStart),end:Math.round(e.responseEnd),size:e.transferSize});
   }
   return {events,media,paints,resources,paint:performance.getEntriesByType('paint').map(e=>({name:e.name,at:Math.round(e.startTime)}))};
 }};
}
async function run(mode,i){
 assert.ok(['seed','still','session','low','slow-video','disabled'].includes(mode));
 const folder=join(out,String(i).padStart(2,'0')+'-'+mode);
 fs.mkdirSync(folder,{recursive:true});
 const start=Date.now();
 let child,browser,page,address,errors=0,metrics;
 try{
   child=spawn(process.execPath,[join(nm,'dsh','lib','bin.js'),'--profile','web','--no-open','--host','127.0.0.1','--port',String(port)],
     {cwd:box.cwd,env:box.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
   const read=b=>{const line=b.toString().replace(/\x1b\[[\d;]*m/g,'');
     const match=line.match(/http:\/\/127\.0\.0\.1:35853\/[^\s]+/);
     if(match)address=match[0];};
   child.stdout.on('data',read);child.stderr.on('data',read);
   while(!address&&child.exitCode===null&&Date.now()-start<65000)await wait(40);
   assert.equal(new URL(address).origin,origin);
   const hostReady=Date.now()-start;
   browser=await chromium.launchPersistentContext(box.userData,{headless:true,chromiumSandbox:true,executablePath:process.env.CHROME_PATH,locale:'zh-CN',viewport:{width:1360,height:860}});
   page=browser.pages()[0]||await browser.newPage();
   page.setDefaultTimeout(16000);
   page.on('pageerror',()=>errors++);
   await page.addInitScript(observe,{origin,probe:mode==='still'&&process.env.LM_PARALLEL_PROBE==='1',version:pkg.version});
   if(mode==='slow-video')await page.route('**/skin-assets/lumina-amber/walls/*.mp4',async route=>{await wait(1600);await route.continue().catch(()=>{});});
   const navigation=Date.now()-start;
   await page.goto(address,{waitUntil:'domcontentloaded'});
   if(mode!=='disabled'){
     await page.waitForFunction(()=>window.wallProbe?.events.some(e=>e.kind==='imageVisible'||e.kind==='videoVisible'),null,{timeout:55000});
     await page.screenshot({path:join(folder,'first-observed.png')});
   }
   await page.locator('[data-lm-launch]').waitFor({timeout:55000});
   await wait(mode==='slow-video'?3400:1600);
   metrics={mode,name,fixtures,hostReady,navigation,hostPID:child.pid,chromium:browser.browser().version(),errors,
     ...await page.evaluate(()=>window.wallProbe.finish())};
   const at=k=>metrics.events.find(e=>e.kind===k)?.at;
   const css=metrics.resources.filter(e=>e.file==='skin.css');
   const art=metrics.resources.find(e=>/^(walls|stills)\/.*\.webp$/.test(e.file));
   metrics.summary={hostReady,navigation,fcp:metrics.paint.at(-1)?.at,sidebar:at('sidebar'),probe:css[0]?.start,probeEnd:css[0]?.end,
     readGlobal:at('readGlobal'),readSession:at('readSession'),mounted:at('mounted'),cssEnd:css.at(-1)?.end,
     src:art?.file,request:art?.start,received:art?.end,imageVisible:at('imageVisible'),imagePaint:metrics.paints[0]?.at,videoVisible:at('videoVisible'),
     uncovered:at('uncovered'),correct:metrics.media.find(e=>e.shown&&e.wall===metrics.media.at(-1)?.wall)?.at};
   fs.writeFileSync(join(folder,'trace.json'),JSON.stringify(metrics,null,2)+'\n');
   console.log(mode,JSON.stringify(metrics.summary));
   await page.screenshot({path:join(folder,'settled.png')});
   if(mode==='still'||mode==='session'){
     assert.equal(metrics.media.at(-1)?.wall,mode==='still'?still:sessionStill);
     assert.ok(metrics.media.at(-1)?.shown);
     assert.ok(!metrics.resources.some(e=>/\.mp4$/.test(e.file)));
   }
   if(mode==='low'||mode==='slow-video'){
     assert.equal(metrics.media.at(-1)?.wall,'aurora');
     assert.equal(metrics.media.at(-1)?.status,'low');
   }
   if(mode==='disabled')assert.equal(metrics.media.some(e=>e.shown),false);
   if(!process.env.LUMINA_PACKAGE){
     const full=metrics.resources.filter(e=>/^(?:walls|stills)\/.*\.webp$|^(?:everyday|field)-observatory\.webp$/.test(e.file));
     assert.equal(full.length,mode==='disabled'?0:1);
     assert.ok(!metrics.resources.some(e=>e.file.includes('/thumbs/')));
     if(!['seed','disabled'].includes(mode)){
       const first=metrics.media.find(e=>e.shown);
       assert.equal(first.wall,metrics.media.at(-1).wall);
       assert.equal(first.type,'image');
       assert.equal(first.src,full[0].file);
       if(mode==='session')assert.ok(metrics.summary.request<metrics.summary.correct);
       else assert.ok(metrics.summary.request<metrics.summary.mounted);
     }
   }
   assert.equal(errors,0);
   const target=modes[i+1];
   if(!target||target===mode||target==='slow-video'&&mode==='low')return;
   // Resolve initial host onboarding before opening the settings dialog.
   // A locator handler during a modal could try to click the inert host.
   for(let attempt=0;attempt<(mode==='seed'?12:3);attempt++){
     const skip=page.locator('.lumina-boot-skip:visible').first();
     const ok=page.getByRole('button',{name:'继续',exact:true}).last();
     const start=page.getByText('开始使用',{exact:true}).first();
     if(await skip.isVisible())await skip.click({timeout:1300}).catch(()=>{});
     if(await ok.isVisible())await ok.click({timeout:1300}).catch(()=>{});
     if(await start.isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click({timeout:1300}).catch(()=>{});
     await wait(230);
   }
   const open=()=>page.locator('.lumina-scene-control:visible,.lumina-compact-appearance-trigger:visible').first().click();
   await open();
   const panel=page.locator('#lumina-settings:visible');
   const set=(k,v)=>panel.locator('[data-key="'+k+'"]').selectOption(v);
   if(target==='disabled')await panel.getByRole('button',{name:'停用外观',exact:true}).click();
   else{
     if(mode==='session'){
       await panel.getByRole('button',{name:'当前会话外观',exact:true}).click();
       await panel.locator('[data-appearance-key="sceneChoice"]').selectOption('inherit');
       await panel.getByRole('button',{name:'返回全局外观',exact:true}).click();
     }
     await set('wallpaperMode','low');
     await set('stillQuality','native');
     await set('sceneChoice','wall-'+(['still','session'].includes(target)?still:'aurora'));
     await panel.getByRole('button',{name:'关闭',exact:true}).click();
     if(target==='session'){
       const fixture=JSON.parse(fs.readFileSync(join(box.lab,'seed.json')));
       const id=fixture.results.find(r=>r.n===2).id;
       await page.locator('.lm-side [data-lm-session-id="'+id+'"] .lm-side-open').click();
       await page.getByText('按距离和交通方式记录。',{exact:false}).first().waitFor();
       await open();
       await panel.getByRole('button',{name:'当前会话外观',exact:true}).click();
       await panel.locator('[data-appearance-key="sceneChoice"]').selectOption('wall-'+sessionStill);
       await panel.getByRole('button',{name:'关闭',exact:true}).click();
     }
   }
   await wait(700);
 }catch(e){
   await page?.screenshot({path:join(folder,'failure.png')}).catch(()=>{});
   throw Error(String(e.stack).replace(/https?:\/\/\S+/g,'<address>').slice(0,650));
 }finally{
   await browser?.close();
   if(child&&child.exitCode===null&&child.signalCode===null){
     child.kill('SIGTERM');
     for(let i=0;i<80&&child.exitCode===null&&child.signalCode===null;i++)await wait(40);
   }
   if(child)fs.appendFileSync(join(out,'processes.jsonl'),JSON.stringify({mode,name,host:child.pid,exit:child.exitCode,signal:child.signalCode,time:new Date().toISOString()})+'\n');
 }
}
if(!modes.length)modes.push('seed','still','low','slow-video');
for(const [i,mode] of modes.entries())await run(mode,i);
