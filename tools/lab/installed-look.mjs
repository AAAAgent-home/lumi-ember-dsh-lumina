// Opt-in instrumentation for an isolated Desktop control launch only.
// Sample actual DOM and Resource Timing. No data or code in the shipped plugin.
import assert from 'node:assert/strict';
import {wait} from './launch.mjs';
export function observeWall(){
 if(location.protocol!=='dsh-app:'||window!==window.top||window.__luminaBootTiming)return;
 const m=window.__luminaBootTiming={at:Math.round(performance.now()),timeline:[]};
 performance.setResourceTimingBufferSize(2200);
 m.startedAt=Date.now();m.events=[];m.wallPaints=[];
 if(PerformanceObserver.supportedEntryTypes.includes('element')){
   const element=new PerformanceObserver(list=>{
     for(const entry of list.getEntries())if(entry.identifier==='lumina-wall'&&m.wallPaints.length<10)
       m.wallPaints.push({src:entry.url.split('/lumina-amber/').pop().split('?')[0],at:Math.round(entry.renderTime),loaded:Math.round(entry.loadTime)});
     if(m.done)element.disconnect();
   });
   element.observe({type:'element',buffered:true});
 }
 const first=(key,t)=>{if(m[key]===undefined)m[key]=Math.round(t);};
 const record=(evt,img)=>{
   if(!m.done&&m.events.length<36)m.events.push({evt,t:Math.round(performance.now()),elapsed:Date.now()-m.startedAt,
     visibility:document.visibilityState,src:img?.getAttribute('src')?.split('/lumina-amber/').pop()});
 };
 const onLoad=e=>{if(e.target?.id==='lumina-scene-image')record('image-load',e.target);};
 const onVisibility=()=>record('visibility');
 document.addEventListener('load',onLoad,true);
 document.addEventListener('visibilitychange',onVisibility);
 let last='',shell=false,client=false;
 const changed=()=>{
   if(m.done){observer.disconnect();document.removeEventListener('load',onLoad,true);document.removeEventListener('visibilitychange',onVisibility);return;}
   if(!shell&&document.querySelector('[data-slot=sidebar]')){record('sidebar');shell=true;}
   if(!client&&document.querySelector('[data-lm-launch]')){record('entry');client=true;}
   const img=document.getElementById('lumina-scene-image');
   if(img&&!img.hasAttribute('elementtiming'))img.setAttribute('elementtiming','lumina-wall');
   if(img?.getAttribute('src')&&last!==img.getAttribute('src')){
     last=img.getAttribute('src');record('source',img);
   }
 };
 const observer=new MutationObserver(changed);
 observer.observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
 changed();
 const sample=()=>{
   const time=performance.now(),scene=document.querySelector('#lumina-scene');
   const pic=document.getElementById('lumina-scene-image');
   const src=pic?.getAttribute('src')?.split('/lumina-amber/').pop();
   if(document.querySelector('[data-slot=sidebar]'))first('shell',time);
   if(document.querySelector('[data-lm-launch]'))first('suite',time);
   if(scene)first('mounted',time);
   if(src)first('imageSet',time);
   const decoded=!!(pic?.complete&&pic.naturalWidth>0);
   const visible=!!(decoded&&!scene?.hidden&&pic.checkVisibility({opacityProperty:true,visibilityProperty:true})&&pic.clientWidth>0);
   const video=scene?.querySelector('video');
   const playing=!!(video&&!video.hidden&&!video.paused&&video.readyState>=2);
   if(visible)first('firstImage',time);
   if(playing)first('firstMotion',time);
   const item={src,decoded,visible,playing};
   const key=JSON.stringify(item);
   if(m.timeline.at(-1)?.key!==key&&m.timeline.length<50)m.timeline.push({...item,key,t:Math.round(time)});
   if(!m.done&&time-m.at<60000)requestAnimationFrame(sample);
 };
 requestAnimationFrame(sample);
}
export async function bootReport(page,note){
 const m=await page.evaluate(()=>{
  const o=window.__luminaBootTiming;
  if(!o)return {timingUnavailable:true};
  o.done=true;
  const times=performance.getEntriesByType('resource').filter(e=>/\/skin-assets\/lumina-amber\/(stills\/|walls\/|[a-z-]+\.webp|skin\.css)/.test(e.name))
    .map(e=>({file:e.name.split('/lumina-amber/').pop().split('?')[0],begin:Math.round(e.startTime),end:Math.round(e.responseEnd),bytes:e.transferSize})).slice(0,45);
  return {...o,current:Math.round(performance.now()),wall:Date.now()-o.startedAt,origin:Math.round(performance.timeOrigin),timeline:o.timeline.map(({key,...q})=>q),times,paint:performance.getEntriesByType('paint').map(x=>[x.name,Math.round(x.startTime)])};
 });
 if(Number.isFinite(m.firstImage)&&Number.isFinite(m.shell))m.imageAfterShell=m.firstImage-m.shell;
 note('first-visible',m);
 return m;
}
export async function verifyLooks({page,app,startWindow,btn,shot,ui,until,note,phase,timing,images}){
 const d=page.locator('dialog#lumina-settings[open]');
 const global=page.locator('.lumina-scene-control:visible');
 const compact=page.locator('.lumina-compact-appearance-trigger:visible');
 const g=(k,v)=>d.locator('[data-key="'+k+'"]').selectOption(v);
 const session=(k,v)=>d.locator('[data-appearance-key="'+k+'"]').selectOption(v);
 const esc=()=>page.keyboard.press('Escape');
 const scope=async()=>{await btn('当前会话外观',d).click();await d.locator('#lm-ap-session').waitFor();};
 const inspect=async(label,capture=true)=>{
  await wait(330);
  const view=await page.evaluate(()=>{
    const d=document.querySelector('dialog#lumina-settings[open]'),scene=document.querySelector('#lumina-scene'),img=document.querySelector('#lumina-scene-image');
    const nodes=d?[d,...d.querySelectorAll('.lm-ap-scroll,.lm-ap-current,.lm-ap-collection,section,label,header,#lm-ap-session')]:[];
    const prefs=JSON.parse(localStorage.getItem('lumina:standalone:v1')||'{}').values||{};
    const map=JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}');
    return {width:innerWidth,height:innerHeight,feedback:d?.querySelector('header p')?.innerText,scope:d?.dataset.scope,title:d?.querySelector('h2')?.innerText,
      focus:document.activeElement?.dataset?.appearanceKey||document.activeElement?.className,
      overflow:nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className||n.tagName),
      modal:document.querySelectorAll('dialog[open]').length,global:prefs.outfit,configured:prefs.sceneChoice,effective:document.body.dataset.luminaOutfit,
      pet:document.querySelector('#lumina-chibi')?.getAttribute('src')?.split('/').pop(),rig:prefs.displayRig,overrides:Object.values(map).map(x=>[x.outfit,x.sceneChoice]),
      portrait:document.querySelector('#lumina-portrait')?.getAttribute('src')?.split('/').pop(),wall:scene?.dataset.lmWall,
      status:scene?.dataset.wallpaperStatus,playback:[...(scene?.querySelectorAll('video')||[])].map(v=>({src:v.src.split('/lumina-amber/').pop(),ready:v.readyState,paused:v.paused,time:v.currentTime,hidden:v.hidden,error:v.error?.code})),actual:img?.getAttribute('src')?.split('/lumina-amber/').pop(),naturalWidth:img?.naturalWidth,visible:img?.checkVisibility({opacityProperty:true,visibilityProperty:true}),
      theme:document.body.dataset.luminaTheme,motion:prefs.wallpaperMode,videos:scene?.querySelectorAll('video').length,position:img?getComputedStyle(img).objectPosition:null};
  });
  note(label,view);if(capture)await shot(label);
  assert.ok(view.modal<=1);assert.deepEqual(view.overflow,[]);
  return view;
 };
 const expect=async name=>page.waitForFunction(name=>{
    const pic=document.getElementById('lumina-scene-image');
    return document.getElementById('lumina-scene')?.dataset.lmWall===name&&pic?.complete&&pic.naturalWidth>0&&pic.checkVisibility({opacityProperty:true,visibilityProperty:true});
 },name,{timeout:13000});
 const mark=async name=>{await expect(name);return inspect('check-'+name,false);};
 const still1='lm-still-glasshouse',still2='lm-still-aquarium';
 const stillVideoCheck=(from=0)=>{
    const videos=images.slice(from).filter(p=>p.startsWith('walls/')&&/\.mp4$/.test(p));
    note('still-requests',{from,videos,wallImages:[...new Set(images.slice(from).filter(p=>/^(stills|walls)\//.test(p)))]});
    assert.equal(videos.length,0);
 };
 const activeKey='wall-'+still2;
 const open=async()=>{
   await global.click();await d.waitFor();
   assert.equal(await d.locator('[data-gallery=stills] button').count(),8);
   assert.equal(await d.locator('[data-gallery=motion] button').count(),4);
   assert.equal(await d.getAttribute('data-scope'),'global');
 };
 const choose=async (id)=>{await d.locator('[data-lm-wall-choice="wall-'+id+'"]').click();};
 if(phase==='rail'){
   const toggle=page.getByRole('button',{name:/收起侧边栏|折叠侧边栏|关闭侧边栏/}).first();
   if(await toggle.isVisible())await toggle.click();
   await page.waitForFunction(()=>document.body.dataset.luminaSidebarCollapsed==='true'&&
     !!document.querySelector('.lumina-compact-appearance-trigger.is-icon-only'),undefined,{timeout:11000});
   await wait(650);
   const metric=await page.evaluate(()=>{
     const node=n=>{const {left:x,top:y,width:w,height:h}=n.getBoundingClientRect();const s=getComputedStyle(n);
       return {tag:n.tagName,role:n.getAttribute('aria-label')||n.title,slot:n.getAttribute('data-slot'),cls:n.className?.toString()?.slice(0,72),pos:s.position,overflow:s.overflow,area:[x,y,w,h].map(Math.round),z:s.zIndex,region:s.webkitAppRegion};};
     const compact=document.querySelector('.lumina-compact-appearance-trigger');
     const chain=[];for(let n=compact;n;n=n.parentElement)chain.push(node(n));
     const {x,y,width,height}=compact.getBoundingClientRect();
     return {chain,atCenter:document.elementsFromPoint(x+width/2,y+height/2).slice(0,7).map(node),
       top:[...document.querySelectorAll('button,[role=button],header,[data-window-drag]')].filter(n=>n.checkVisibility()&&n.getBoundingClientRect().top<91).slice(0,32).map(node)};
   });
   note('rail',metric);await shot('36-rail');
   assert.ok(metric.atCenter.some(v=>v.cls.includes('lumina-compact-appearance-trigger')),'compact cannot receive pointer input');
   if((await compact.count())>0){
     await compact.click({timeout:4500});await inspect('37-compact');await scope();await inspect('38-compact-session');
     await esc();await esc();assert.ok(await compact.evaluate(n=>n===document.activeElement));
   }else throw Error('missing compact trigger');
   await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(420);
   return;
 }
 if(phase==='seed'){
   await open();await inspect('30-cold-global');
   await g('theme','dark');await g('outfit','field');await g('wallpaperMode','auto');
   await choose(still1);await expect(still1);const staticStart=images.length;
   await btn('衣装与桌宠',d.locator('nav')).click();await wait(680);
   const field=await inspect('31-field');assert.equal(field.effective,'field');
   await g('displayRig','holo');
   const rig=await inspect('32-holo');assert.equal(rig.pet,'everyday-mascot-normal.webp');
   await scope();await session('outfit','everyday');await session('sceneChoice',activeKey);
   const changed=await inspect('33-session');assert.equal(changed.effective,'everyday');
   assert.equal(changed.wall,still2);assert.equal(changed.videos,0);assert.equal(changed.global,'field');
   await esc();const back=await inspect('34-global');assert.equal(back.focus,'lm-ap-scope');
   await esc();assert.ok(await global.evaluate(n=>n===document.activeElement));
   await expect(still2);await shot('35-applied');stillVideoCheck(staticStart);return;
 }
 const motion=async()=>{
   await page.waitForFunction(()=>{
     const n=document.getElementById('lumina-scene'),v=n?.querySelector('video');
     return !v?.paused&&n.dataset.wallpaperStatus==='low'&&v.currentTime>.2&&v.src.endsWith('-low.mp4');
   },undefined,{timeout:19500});
 };
 if(phase==='dynamic'||phase==='cycle'){
   if(phase==='cycle'){
     await inspect('40-dynamic-cold');await motion();await inspect('41-dynamic-boot');
     const video=await page.locator('#lumina-scene video').elementHandle();
     // The old clip is still playing while the user is browsing the picker.
     // Keep the wide observation interval and correlate it with the actual
     // selection. Do not classify pre-click loop requests as still playback.
     const trace=await page.context().newCDPSession(page),requests=[];
     trace.on('Network.requestWillBeSent',e=>{
       const file=e.request.url.split('/skin-assets/lumina-amber/')[1]?.split(/[?#]/)[0];
       if(file&&/^walls\/.+\.mp4$/.test(file)){
         const range=Object.entries(e.request.headers).find(([key])=>key.toLowerCase()==='range');
         requests.push({file,ms:e.wallTime*1000,range:range?.[1]??null,method:e.request.method});
       }
     });
     await trace.send('Network.enable');
     const from=images.length;
     await open();
     await page.evaluate(id=>{
       const pick=document.querySelector('[data-lm-wall-choice="wall-'+id+'"]');
       const el=document.querySelector('#lumina-scene');
       const stamp=()=>performance.timeOrigin+performance.now();
       const m=window.__lmReleaseTrace={picker:stamp()};
       pick.addEventListener('click',()=>{m.click=stamp();},{capture:true,once:true});
       const listener=new MutationObserver(()=>{
          if(el.dataset.lmWall===id&&!el.querySelector('video')){
            m.still=stamp();listener.disconnect();
          }
       });
       listener.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:['data-lm-wall','data-wallpaper-status']});
     },still2);
     const wide=process.argv.includes('--trace-loop');
     if(wide){
       const duration=await video.evaluate(n=>n.duration);
       assert.ok(duration>0&&duration<30);
       // Hold the gallery across a real loop, without seeking the clip.
       await wait(Math.ceil(duration*1000)+800);
     }
     await choose(still2);await esc();await expect(still2);await wait(wide?17400:1900);
     const status=await inspect('42-still-swap');
     const abandoned=await video.evaluate(n=>({connected:n.isConnected,paused:n.paused,src:n.hasAttribute('src')}));
     await video.dispose();
     const interval=await page.evaluate(()=>({...window.__lmReleaseTrace,end:performance.timeOrigin+performance.now()}));
     await trace.detach();
     const gallery=images.slice(from).filter(f=>/^walls\/.+\.mp4$/.test(f));
     const extra=requests.filter(q=>q.ms>=interval.click).map(q=>q.file);
     note('release',{...abandoned,videos:extra,mode:status.motion,interval,gallery,
       requests:requests.map(q=>({...q,afterClickMs:Math.round(q.ms-interval.click)}))});
     assert.ok(interval.picker<=interval.click&&interval.click<=interval.still&&interval.still<interval.end);
     assert.deepEqual(requests.map(q=>q.file),gallery,'both network observers must agree');
     if(wide)assert.ok(interval.end-interval.still>16000);
     assert.equal(status.motion,'low');assert.equal(status.videos,0);
     assert.ok(!abandoned.connected&&abandoned.paused&&!abandoned.src);
     assert.deepEqual(extra,[]);
   }
   await open();await g('wallpaperMode','low');await g('sceneChoice','wall-aurora');
   await esc();await inspect('42-dynamic-set',false);await motion();
   const low=await inspect('43-motion');assert.equal(low.motion,'low');assert.equal(low.wall,'aurora');return;
 }
 if(phase==='theme'){
   await open();await g('theme','dark');await choose(still1);await expect(still1);await esc();
   const [w]=await startWindow('61-night',()=>page.locator('[data-lm-new-window]').click());
   await w.enabled('收起侧栏');
   for(const theme of ['light','dark']){
     await w.click('全局外观');await d.waitFor({timeout:13000});
     const palette=async label=>{
        const probe=await page.evaluate(()=>{
          const d=document.querySelector('#lumina-settings');
          const sample=e=>{
           if(!e)return null;
           const css=getComputedStyle(e);
           return [css.backgroundColor,css.color,css.getPropertyValue('--lumina-paper'),css.getPropertyValue('--lumina-ink')];
          };
          return {visible:document.visibilityState,focus:document.hasFocus(),host:document.body.getAttributeNames().filter(n=>n.includes('theme')),
            nodes:[document.body,d,d.querySelector('nav button:not([aria-current])'),d.querySelector('[data-lm-wall-choice]:not([aria-pressed=true])'),document.querySelector('.lm-side')].map(sample),
            anim:d.getAnimations({subtree:true}).slice(0,4).map(a=>[a.transitionProperty,a.playState,a.currentTime,a.effect?.getTiming()?.duration])};
        });
        note('palette-'+theme+'-'+label,probe);
        return probe;
     };
     await g('theme',theme);
     const applied=await palette('changed');
     const ink=theme==='dark'?'rgb(246, 251, 253)':'rgb(34, 36, 53)';
     assert.equal(applied.nodes[1][1],ink);
     assert.equal(applied.nodes[2][1],ink);
     assert.equal(applied.nodes[3][1],ink);
     const state=await inspect('62-main-'+theme);assert.equal(state.theme,theme);
     await palette('capture');
     await wait(1250);
     const rest=await palette('rest');
     assert.equal(rest.nodes[2][1],ink);
     assert.equal(rest.nodes[3][1],ink);
     assert.equal(await page.locator('body[data-lumina-palette-swap]').count(),0);
     await shot('62a-settled-'+theme);
     await esc();await d.waitFor({state:'hidden'});await wait(1400);
     await w.shot('63-workspace-'+theme);
   }
   await w.call('close');await until(async()=>!(await ui.list()).length,'theme closed');
   await expect(still1);return;
 }
 if(phase==='remote'){
   const [empty]=await startWindow('51-remote-empty',()=>page.locator('[data-lm-new-window]').click());
   const proxy=async(name,tag)=>{
     await empty.enabled(name);await empty.click(name);await d.waitFor({timeout:13000});
     const snap=await inspect(tag);assert.equal(snap.scope,'global');await esc();await d.waitFor({state:'hidden'});
   };
   await proxy('全局外观','52-main-from-empty');
   await empty.click('收起侧栏');await empty.enabled('展开侧栏');await empty.shot('53-compact-global');
   await proxy('在主窗打开全局外观','54-main-from-compact');
   await empty.call('close');await until(async()=>!(await ui.list()).length,'empty closed');
   const rows=page.locator('[data-lm-session-id]:visible');
   assert.ok(await rows.count(),'expected an existing isolated conversation');
   const row=rows.filter({has:page.locator('.lm-side-open[aria-current=page]')});
   const target=await row.count()?row.first():rows.first();
   const id=await target.getAttribute('data-lm-session-id');
   const pref=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}')[id]?.sceneChoice,id);
   const [w]=await startWindow('55-remote-session',async()=>{
     await target.click({button:'right'});
     await page.getByText('在新窗口中打开',{exact:true}).last().click();
   });
   const look=async()=>{
     await wait(900);
     const available=await until(async()=>(await w.inspect()).items.find(n=>n.enabled&&!n.offscreen&&['会话外观','打开会话外观'].includes(n.name)),'appearance control');
     note('appearance-control',available);await w.click(available.name);await w.enabled('保存外观');
   };
   await look();await w.showing('跟随全局 · 静景');await w.shot('56-remote-inherited');
   await w.click('水母来信');await w.showing('静景 · 水母来信');await w.click('保存外观');
   await until(async()=>await pref()===activeKey,'session stored');
   await wait(930);await w.shot('57-remote-applied');
   await w.call('resize',{width:770,height:1152});await wait(800);const narrow=await w.inspect();
   assert.ok(narrow.size[0]<narrow.size[1]);
   await look();await w.showing('会话覆盖 · 静景 · 水母来信');
   await w.shot('58-remote-narrow');await w.click('跟随全局');await w.click('保存外观');
   await until(async()=>!(await pref()),'restored inheritance');
   await wait(850);await w.shot('59-remote-restored');
   note('remote-settings',{mainFromBlank:true,mainFromCollapsed:true,sessionSaved:true,current:!!(await row.count()),narrow:narrow.size,restored:true});
   await w.call('close');await until(async()=>!(await ui.list()).length,'selected closed');
   await expect(still1);stillVideoCheck();return;
 }
 if(phase==='watch'){
   await page.waitForFunction(()=>{
     const pic=document.getElementById('lumina-scene-image'),v=document.querySelector('#lumina-scene video');
     return pic?.naturalWidth>0&&pic.complete&&(pic.checkVisibility({opacityProperty:true,visibilityProperty:true})||(v?.readyState>=2&&!v?.paused&&!v.hidden));
   },undefined,{timeout:17000});
   const a=await inspect('30-cold-read');assert.ok(a.visible||a.playback.some(v=>!v.paused&&v.ready>=2&&!v.hidden));
   if(a.wall?.startsWith('lm-still-'))stillVideoCheck();
   return;
 }
 if(phase==='restore'){
   await expect(still2);
   const applied=await inspect('30-readback');
   assert.equal(applied.effective,'everyday');assert.equal(applied.global,'field');
   await open();await scope();await inspect('31-restored');
   await btn('恢复跟随全局',d).click();const reset=await inspect('32-reset');
   assert.equal(reset.effective,'field');assert.equal(reset.wall,still1);assert.equal(reset.focus,'outfit');
   await esc();await esc();
   await page.getByRole('button',{name:/收起侧边栏|折叠侧边栏|关闭侧边栏/}).first().click();
   await page.waitForFunction(()=>document.body.dataset.luminaSidebarCollapsed==='true'&&
     !!document.querySelector('.lumina-compact-appearance-trigger.is-icon-only'));
   await wait(540);await compact.click();await d.waitFor();await inspect('33-compact');await scope();await inspect('34-compact-session');
   await esc();await esc();
   await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(750);
   await expect(still1);stillVideoCheck();return;
 }
 throw Error('Unknown phase '+phase);
}
