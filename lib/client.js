/* Pure presentation state. No message, model or persona mutations. */
(function(global){
 'use strict';
 const oneOf=(v,list,fallback)=>list.includes(v)?v:fallback;
 const moods=['energetic','normal','tired'];
 function evaluate({hour,minutes=0,fatigueMinutes=minutes,busy=false,effort='',values={}}){
  let mood=hour>=7&&hour<11?'energetic':hour>=11&&hour<22?'normal':'tired';
  if(fatigueMinutes>=50)mood=mood==='energetic'?'normal':'tired';
  if(values.mood&&values.mood!=='auto')mood=oneOf(values.mood,moods,'normal');
  const high=['high','xhigh','max','ultra'].includes(String(effort).toLowerCase());
  const ceiling=oneOf(values.compute,['auto','normal','high'],'auto');
  return {mood,compute:busy?(ceiling==='high'||ceiling==='auto'&&high?'overclock':'working'):'idle',
   tone:values.tone&&values.tone!=='auto'?oneOf(values.tone,['day','dusk','night'],'day'):hour>=7&&hour<17?'day':hour>=17&&hour<20?'dusk':'night',
   scene:values.sceneChoice&&values.sceneChoice!=='auto'?oneOf(values.sceneChoice,['observatory','wide','circuit'],'observatory'):values.progression===true?(minutes<20?'observatory':minutes<50?'wide':'circuit'):'observatory'};
 }
 class SessionClock{
  constructor(){this.sessions=new Map();this.last=null;this.key=null;this.eligible=false;}
  step({now,key,foreground,busy=false,input=false}){
   const eligible=!!key&&foreground===true;
   let s=key?this.sessions.get(key):null;
   if(key&&!s){s={sceneMs:0,fatigueMs:0,lastActivity:now};this.sessions.set(key,s);}
   const delta=this.last===null?0:now-this.last;
   // Discard suspend/debugger gaps; never charge a newly selected session for another one.
   if(s&&this.key===key&&this.eligible&&eligible&&delta>=0&&delta<=5000){s.sceneMs+=delta;s.fatigueMs+=delta;}
   if(s){if(input||busy)s.lastActivity=now;else if(now-s.lastActivity>=600000)s.fatigueMs=0;}
   this.last=now;this.key=key;this.eligible=eligible;
   return s?{minutes:s.sceneMs/60000,fatigueMinutes:s.fatigueMs/60000}:{minutes:0,fatigueMinutes:0};
  }
 }
 class Presentation{
  constructor(){this.reset(null);}
  reset(key){this.key=key;this.shown=null;this.changedAt=-Infinity;this.exitAt=null;this.wasBusy=false;this.busyCompute='working';}
  step({now,key,busy,desired,preview=null}){
   if(key!==this.key)this.reset(key);
   if(busy){this.exitAt=null;this.busyCompute=desired.compute;}
   else if(this.wasBusy)this.exitAt=now+3000;
   this.wasBusy=busy;
   const next={...desired};
   if(!busy&&this.exitAt!==null&&now<this.exitAt)next.compute=this.busyCompute;
   if(preview){next.mood=preview.mood;next.compute=preview.compute;}
   const changed=!this.shown||next.mood!==this.shown.mood||next.compute!==this.shown.compute;
   if(changed&&(!this.shown||preview||now-this.changedAt>=8000)){this.shown={mood:next.mood,compute:next.compute};this.changedAt=now;}
   return {...next,...this.shown,canChangeScene:!busy&&this.shown.compute==='idle'};
  }
 }
 global.LuminaState={evaluate,SessionClock,Presentation,oneOf,moods};
})(window);
/* Optional read-only host adapter. Missing identity never becomes a shared session. */
(function(global){
 'use strict';
 global.LuminaSignals={create(ctx,doc,onChange){
  let ui=null,binding=null,stops=[],projectionStop=null,disposed=false;
  const stop=(f)=>{try{if(typeof f==='function')f();else f?.unsubscribe?.();}catch{}};
  const subscribe=(source)=>{try{return source?.subscribe?.(()=>{if(!disposed)onChange();});}catch{return null;}};
  function release(){for(const f of stops)stop(f);stops=[];stop(projectionStop);projectionStop=null;binding=null;}
  function read(){
   let key=null,effort='',modelKey='',running,source='busy-only';
   try{
    const host=ctx.get?.('uiSession');
    if(host!==ui){release();ui=host;stops=[subscribe(ui?.current),subscribe(ui?.sessionStatus)];}
    const b=ui?.current?.getSnapshot?.();
    const id=b?.props?.sessionId||b?.key;
    if(typeof id==='string'&&id.length>0){
     key=id;
     running=ui?.sessionStatus?.getSnapshot?.()?.get?.(key)?.running;
     const p=b?.keyedHooks?.projection?.('modelSelection');
     if(p!==binding){stop(projectionStop);binding=p;projectionStop=subscribe(p);}
     const model=p?.getSnapshot?.()?.next;
     if(typeof model?.reasoningEffort==='string')effort=model.reasoningEffort;
     if(typeof model?.provider==='string'&&typeof model?.model==='string')modelKey=JSON.stringify([model.provider,model.model]);
     source=modelKey?'host-model':'host-session';
    }
   }catch{release();ui=null;}
   if(!key){const row=doc.querySelector('[data-row-key^="session:"][aria-current="page"], [data-row-key^="session:"][data-active="true"], [data-row-key^="session:"][aria-selected="true"]');const id=row?.getAttribute('data-row-key')?.slice(8);if(id)key=id;}
   const phase=doc.querySelector('[data-phase]')?.getAttribute('data-phase');
   return {key,modelKey,effort,known:typeof running==='boolean'||typeof phase==='string',busy:typeof running==='boolean'?running:['active','settling'].includes(phase),source};
  }
  return {read,dispose(){disposed=true;release();ui=null;}};
 }};
})(window);
/* Constraint brief: reading/input primary; navigation secondary; decorative character tertiary.
   Reuse --lumina-* tokens, 8/12/16 spacing, no new framework or plugin-owned panel rewrites. */
(function(global){
 'use strict';
 const {evaluate,SessionClock,Presentation,oneOf,moods}=global.LuminaState;
 global.LuminaDynamics={evaluate,mount(ctx,{scene,sceneImage,mascot,chibi,base}){
  const doc=scene.ownerDocument||document,win=doc.defaultView||window;
  const make=(tag,cls,parent)=>{const n=doc.createElement(tag);n.className=cls;parent?.append(n);return n;};
  const listeners=[];function listen(target,event,fn,options){target.addEventListener(event,fn,options);listeners.push(()=>target.removeEventListener(event,fn,options));}
  const read=(key)=>{try{const x=JSON.parse(win.localStorage.getItem(key)||'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch{return {};}};
  const write=(key,value)=>{try{win.localStorage.setItem(key,JSON.stringify(value));}catch{}};
  const settingsKey='lumina:session-appearance:v2',modelKeyStorage='lumina:model-visuals:v1';
  const saved=read(settingsKey),models=read(modelKeyStorage),clock=new SessionClock(),presentation=new Presentation();
  const video=make('video','lumina-scene-video',scene);video.muted=true;video.loop=true;video.playsInline=true;video.preload='metadata';video.hidden=true;
  const curtain=make('img','lumina-scene-transition',scene);curtain.alt='';curtain.hidden=true;
  const atmosphere=make('div','lumina-atmosphere',scene);atmosphere.setAttribute('aria-hidden','true');
  const stage=make('div','lumina-mascot-stage');chibi.before(stage);stage.append(chibi);
  const monitors=make('div','lumina-monitors',stage);monitors.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++){const n=make('span','lumina-monitor',monitors);for(let j=0;j<4;j++)make('i','',n);}
  const hair=make('div','lumina-hair-light',stage);hair.setAttribute('aria-hidden','true');
  // Two short highlights confined to the left hair mass of the 512px aligned sprites.
  // Never draw a head/body loop, an external cable silhouette or a generic surrounding glow.
  hair.innerHTML='<svg viewBox="0 0 512 512" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"><g fill="none" stroke="#c8e2ed" stroke-width="1.6" stroke-linecap="round"><path pathLength="100" d="M118 250 Q114 275 117 302"/><path pathLength="100" d="M127 335 Q129 355 136 372"/></g></svg>';
  const status=make('span','lumina-state-label',mascot);
  const panel=make('section','lumina-session-panel');panel.setAttribute('aria-label','当前会话外观');
  make('strong','',panel).textContent='当前会话 · 外观';
  let values={},enabled=true,disposed=false,input=false,signal={key:null},preview=null,previewUntil=0,rendered='',outfit='everyday',lastAnnounced='',fallbackAsset='',fadeTimer=null,inTick=false,settingsOpen=false;
  const selects={};
  function select(key,label,options){const l=make('label','',panel);make('span','',l).textContent=label;const n=make('select','',l);n.setAttribute('data-appearance-key',key);for(const [v,t]of options){const o=make('option','',n);o.value=v;o.textContent=t;}listen(n,'change',()=>{if(!signal.key)return;saved[signal.key]={...(saved[signal.key]||{}),[key]:n.value};write(settingsKey,saved);tick();});selects[key]=n;}
  select('outfit','衣装',[['inherit','跟随全局'],['everyday','常服'],['field','外勤']]);
  select('motionEdition','动效版本',[['inherit','跟随全局'],['standard','标准版'],['remotion','Remotion 动效版']]);
  select('sceneChoice','背景',[['inherit','跟随全局'],['auto','自动'],['observatory','观测室微动'],['wide','全幅观测室'],['circuit','琥珀回路']]);
  select('progression','会话前台时长渐变',[['inherit','跟随全局'],['true','开启'],['false','关闭']]);
  select('tone','背景时段',[['inherit','跟随全局'],['auto','本地时间'],['day','日间'],['dusk','暮色'],['night','夜间']]);
  select('readingVeil','阅读底',[['inherit','跟随全局'],['solid','实底'],['gradient','渐变（上浓下淡）'],['open','透明（轻雾）']]);
  select('layout','布局',[['inherit','跟随全局'],['immersive','沉浸观测室'],['focus','专注工作台'],['compact','紧凑维护台']]);
  select('mood','精神底态',[['inherit','跟随全局'],['auto','自动'],['energetic','精力充沛'],['normal','平常'],['tired','疲惫']]);
  select('compute','运算表现上限',[['inherit','跟随全局'],['auto','自动读取'],['normal','轻量运算'],['high','超频']]);
  select('motion','动画',[['inherit','跟随全局'],['true','开启'],['false','静态']]);
  const reset=make('button','lumina-state-preview',panel);reset.type='button';reset.textContent='恢复当前会话继承';listen(reset,'click',()=>{if(signal.key){delete saved[signal.key];write(settingsKey,saved);preview=null;tick();}});
  const ml=make('label','',panel);make('span','',ml).textContent='当前模型 · 视觉上限';const modelSelect=make('select','',ml);
  for(const [v,t]of [['auto','跟随思考档位'],['normal','轻量运算'],['high','超频']]){const o=make('option','',modelSelect);o.value=v;o.textContent=t;}
  listen(modelSelect,'change',()=>{if(signal.modelKey){models[signal.modelKey]=modelSelect.value;write(modelKeyStorage,models);tick();}});
  const grid=make('div','lumina-preview-grid',panel);
  for(const mood of moods)for(const compute of ['idle','working','overclock']){const b=make('button','lumina-state-preview',grid);b.type='button';b.textContent={energetic:'充沛',normal:'平常',tired:'疲惫'}[mood]+' · '+{idle:'空闲',working:'运算',overclock:'超频'}[compute];listen(b,'click',()=>{preview={mood,compute};previewUntil=performance.now()+10000;tick();});}
  const endPreview=make('button','lumina-state-preview',panel);endPreview.type='button';endPreview.textContent='结束预览';listen(endPreview,'click',()=>{preview=null;presentation.reset(signal.key);tick();});
  const note=make('small','',panel);note.textContent='状态仅为角色演出，不代表硬件负载或模型能力。';
  const diagnostics=make('small','lumina-signal-note',panel);
  // Own entry: does not depend on another plugin's settings DOM being mounted.
  const settingsLayer=make('div','lumina-appearance-layer',doc.body);settingsLayer.hidden=true;
  const backdrop=make('button','lumina-appearance-backdrop',settingsLayer);backdrop.type='button';backdrop.setAttribute('aria-label','关闭会话外观');
  const dialog=make('section','lumina-appearance-dialog',settingsLayer);dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','流眄 · 会话外观');
  const close=make('button','lumina-state-preview',dialog);close.type='button';close.textContent='关闭';dialog.append(panel);
  const trigger=make('button','lumina-scene-control',mascot);trigger.type='button';trigger.textContent='会话外观';trigger.setAttribute('aria-expanded','false');let returnFocus;
  const compactTrigger=make('button','lumina-compact-appearance-trigger',doc.body);compactTrigger.type='button';compactTrigger.setAttribute('aria-label','会话外观');compactTrigger.setAttribute('aria-expanded','false');
 const compactIcon=make('span','lumina-manager-icon',compactTrigger);compactIcon.setAttribute('aria-hidden','true');compactIcon.style.setProperty('--lumina-action-icon',`url("${base}settings.svg")`);
 const compactLabel=make('span','lumina-compact-appearance-label',compactTrigger);compactLabel.textContent='会话外观';
  function closeSettings(){settingsLayer.hidden=true;settingsOpen=false;for(const t of [trigger,compactTrigger])t.setAttribute('aria-expanded','false');returnFocus?.focus?.();}
  function openSettings(){returnFocus=doc.activeElement;settingsLayer.hidden=false;settingsOpen=true;for(const t of [trigger,compactTrigger])t.setAttribute('aria-expanded','true');close.focus();}
  listen(trigger,'click',openSettings);listen(compactTrigger,'click',openSettings);listen(close,'click',closeSettings);listen(backdrop,'click',closeSettings);
  listen(doc,'keydown',e=>{if(!settingsOpen)return;if(e.key==='Escape'){e.preventDefault();closeSettings();}if(e.key==='Tab'){const a=[...dialog.querySelectorAll('button,select')].filter(n=>!n.disabled),first=a[0],last=a.at(-1);if(e.shiftKey&&doc.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&doc.activeElement===last){e.preventDefault();first.focus();}}});
  const media=win.matchMedia?.('(prefers-reduced-motion: reduce)');
  // r1 clips are quarantined; r2 replacements passed the recorded frame-content review.
  const visualHolds=new Set();
  const signals=global.LuminaSignals.create(ctx,doc,()=>{if(!inTick)tick();});
  const foreground=()=>!doc.hidden&&doc.hasFocus();
  function fade(){curtain.style.opacity='0';win.clearTimeout(fadeTimer);fadeTimer=win.setTimeout(()=>curtain.hidden=true,1250);}
  function fallback(){video.pause();video.hidden=true;sceneImage.hidden=false;scene.setAttribute('data-video-fallback','true');fade();}
  listen(video,'error',fallback);listen(video,'loadeddata',()=>{scene.removeAttribute('data-video-fallback');fade();tick();});
  const failedMascots=new Set();
  listen(chibi,'error',()=>{failedMascots.add(chibi.getAttribute('src'));if(fallbackAsset&&!failedMascots.has(fallbackAsset))chibi.src=fallbackAsset;else{chibi.removeAttribute('src');chibi.hidden=true;}});
  for(const event of ['pointerdown','keydown','wheel'])listen(doc,event,()=>{input=true;tick();},{passive:true});
  for(const event of ['visibilitychange'])listen(doc,event,()=>tick());
  for(const event of ['focus','blur'])listen(win,event,()=>tick());
  if(media?.addEventListener)listen(media,'change',()=>tick());
  function tick(){
   if(disposed||inTick)return;inTick=true;
   try{
    const now=performance.now();signal=signals.read();const fg=foreground();
    const times=clock.step({now,key:signal.key,foreground:fg&&enabled,busy:signal.busy,input:input&&fg});input=false;
    const merged={motion:true,outfit:'everyday',compute:'auto',readingVeil:'gradient',...values};
    const local=signal.key?saved[signal.key]||{}:{};
    for(const [k,v]of Object.entries(local))if(v!=='inherit')merged[k]=['motion','progression'].includes(k)?v==='true':v;
    for(const [k,n]of Object.entries(selects)){n.disabled=!signal.key;n.value=local[k]||'inherit';}reset.disabled=!signal.key;
    modelSelect.disabled=!signal.modelKey;modelSelect.value=models[signal.modelKey]||'auto';
    if(merged.compute==='auto'&&signal.modelKey&&['normal','high'].includes(models[signal.modelKey]))merged.compute=models[signal.modelKey];
    const desired=evaluate({hour:new Date().getHours(),...times,busy:signal.busy,effort:signal.effort,values:merged});
    if(preview&&now>=previewUntil){preview=null;presentation.reset(signal.key);}
    const result=presentation.step({now,key:signal.key,busy:signal.busy,desired,preview});
    if(result.canChangeScene||!rendered){outfit=oneOf(merged.outfit,['everyday','field'],'everyday');const key=(desired.scene==='circuit'?'shared':outfit)+'-'+desired.scene;const edition=oneOf(merged.motionEdition,['standard','remotion'],'standard');
     if(rendered!==key+':'+edition){if(rendered){curtain.src=sceneImage.src;curtain.hidden=false;curtain.style.opacity=String((Number(merged.sceneStrength)||42)/100);}rendered=key+':'+edition;sceneImage.src=base+(desired.scene==='circuit'?'circuit':outfit==='everyday'&&desired.scene==='wide'?'wide':key)+'.webp';video.hidden=true;sceneImage.hidden=false;video.removeAttribute('src');video.poster=sceneImage.src;scene.setAttribute('data-wallpaper-status','placeholder');scene.setAttribute('data-scene',desired.scene);scene.setAttribute('data-motion-edition',edition);scene.removeAttribute('data-video-fallback');if(!merged.motion||media?.matches)fade();}}
    const animate=enabled&&fg&&merged.motion!==false&&!media?.matches;
    const inChat=!!doc.querySelector('[data-chat-flow]')||signal.busy;
    scene.setAttribute('data-in-chat',String(inChat));scene.setAttribute('data-tone',result.tone);
    const showScene=enabled&&merged.scene!==false&&(!inChat||merged.sceneDuringChat===true);
    scene.hidden=!showScene;
    if(false&&animate&&showScene&&!visualHolds.has(rendered.split(':')[0])&&video.readyState>=2&&scene.getAttribute('data-video-fallback')!=='true'){video.hidden=false;sceneImage.hidden=true;if(video.paused)video.play()?.catch(fallback);}else{video.pause();video.hidden=true;sceneImage.hidden=false;}
    mascot.setAttribute('data-mood',result.mood);mascot.setAttribute('data-compute',result.compute);mascot.setAttribute('data-animated',String(animate));mascot.setAttribute('data-signal-source',signal.source);mascot.setAttribute('data-outfit',outfit);
    fallbackAsset=base+outfit+'-mascot-'+result.mood+'.webp';let next=animate&&merged.mascot!==false&&doc.body.getAttribute('data-lumina-sidebar-collapsed')!=='true'?base+outfit+'-mascot-'+result.mood+'-loop.webp':fallbackAsset;if(failedMascots.has(next))next=failedMascots.has(fallbackAsset)?null:fallbackAsset;chibi.hidden=!next;if(next&&chibi.getAttribute('src')!==next)chibi.src=next;
    const portrait=doc.getElementById('lumina-portrait');const portraitAsset=base+(outfit==='field'?'field-portrait.webp':'everyday.webp');if(portrait&&portrait.getAttribute('src')!==portraitAsset)portrait.src=portraitAsset;
    status.textContent=(signal.known===false?'状态未知 · ':'')+{energetic:'精力充沛',normal:'专注陪伴',tired:'稍作休息'}[result.mood]+(result.compute==='idle'?'':result.compute==='overclock'?' · 超频中':' · 运算中');
    diagnostics.textContent=(signal.source==='host-model'?'宿主模型与思考档位':signal.source==='host-session'?'宿主会话，运算按忙闲':'忙闲回退')+(signal.key?'':' · 无会话身份，设置暂不保存')+' · 会话前台 '+Math.floor(times.minutes)+' 分钟';
    doc.body.setAttribute('data-lumina-layout',oneOf(merged.layout,['immersive','focus','compact'],'immersive'));
    doc.body.setAttribute('data-lumina-reading',oneOf(merged.readingVeil,['solid','gradient','open'],'gradient'));
    doc.body.setAttribute('data-lumina-outfit',outfit);
    const announced=JSON.stringify({outfit,edition:rendered.split(':')[1]||'standard',globalOutfit:oneOf(values.outfit,['everyday','field'],'everyday'),globalEdition:oneOf(values.motionEdition,['standard','remotion'],'standard')});
    if(announced!==lastAnnounced){lastAnnounced=announced;try{win.localStorage.setItem('lumina:global-outfit:v1',oneOf(values.outfit,['everyday','field'],'everyday'));win.localStorage.setItem('lumina:global-edition:v1',oneOf(values.motionEdition,['standard','remotion'],'standard'));}catch{}win.dispatchEvent(new CustomEvent('lumina:appearance',{detail:JSON.parse(announced)}));}
    if(!enabled&&settingsOpen)closeSettings();
   }finally{inTick=false;}
  }
  function placeCompact(pane,width){
   if(disposed)return;
   // Belong to the rail, so the entry collapses with the sidebar instead of floating over the header.
   const rail=pane||doc.body;
   if(compactTrigger.parentElement!==rail)rail.append(compactTrigger);
   compactTrigger.classList.toggle('is-fallback',!pane);
   compactTrigger.classList.toggle('is-icon-only',!!pane&&typeof width==='number'&&width<100);
  }
  const timer=win.setInterval(tick,1000);
  return {update(state){values={...state?.values};enabled=!!state&&values.quiet!==true&&state.visibility?.schedule!==false;tick();},tick,placeCompact,
   dispose(){disposed=true;signals.dispose();win.clearInterval(timer);win.clearTimeout(fadeTimer);for(const f of listeners)f();video.pause();video.removeAttribute('src');video.load();chibi.removeAttribute('src');stage.before(chibi);for(const n of [video,curtain,atmosphere,stage,status,settingsLayer,trigger,compactTrigger])n.remove();for(const a of ['data-lumina-layout','data-lumina-outfit','data-lumina-reading'])doc.body.removeAttribute(a);}
  };
 }};
})(window);
window.__ModuleLoader__.load({id:'@local/dsh-client-ui-skin-lumina-amber',factory:(require=()=>null)=>{
 const base='/skin-assets/lumina-amber/';
 const archiveEndpoint='/api/dsh/lumina-archive';
function mountBoot(ctx){
 const base='/skin-assets/lumina-boot/',key='lumina:boot:enabled:v3';
 let disposed=false,overlay=null,video=null,timeout=null,settings=null,lastFocus=null,claimRequest=null,claimTimeout=null,outfit='everyday',edition='standard';
 const listeners=[];const listen=(t,e,f)=>{t.addEventListener(e,f);listeners.push(()=>t.removeEventListener(e,f));};
 const make=(tag,parent)=>{const n=document.createElement(tag);parent?.append(n);return n;};
 const stored=(k,fallback)=>{try{return localStorage.getItem(k)||fallback;}catch{return fallback;}};
 outfit=document.body.getAttribute('data-lumina-outfit')||stored('lumina:global-outfit:v1','everyday');
 edition=stored('lumina:global-edition:v1','standard');
 let skinEnabled=true;try{skinEnabled=JSON.parse(stored('lumina:standalone:v1','{}')).enabled!==false;}catch{}
 let enabled=stored(key,'false')!=='false';const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 const style=make('style',document.head);style.textContent=`.lumina-boot-overlay{position:fixed;inset:0;z-index:2147483000;background:#11121f;display:grid;place-items:center}.lumina-boot-overlay video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.lumina-boot-title{position:relative;align-self:end;margin:0 0 10vh;text-align:center;color:#f6fbfd;font:600 28px/1.6 'Segoe UI','Microsoft YaHei',sans-serif;letter-spacing:.16em;text-shadow:0 2px 18px #000}.lumina-boot-title small{display:block;font-size:11px;color:#e4d08b;letter-spacing:.2em}.lumina-boot-skip{position:absolute;right:24px;top:24px;background:#11121f;color:#f6fbfd;border:1px solid #e4d08b;border-radius:20px;padding:10px 18px;cursor:pointer}.lumina-boot-settings-trigger{position:fixed;right:16px;bottom:12px;z-index:40;font:12px 'Segoe UI','Microsoft YaHei',sans-serif;background:var(--lumina-paper,#11121f);color:var(--lumina-accent,#e4d08b);border:1px solid var(--lumina-border,#35394c);border-radius:16px;padding:6px 12px;cursor:pointer}.lumina-boot-settings{position:fixed;right:16px;bottom:50px;z-index:100;max-width:calc(100vw - 32px);padding:16px;background:var(--lumina-paper,#11121f);color:var(--lumina-ink,#f6fbfd);border:1px solid var(--lumina-border,#35394c);border-radius:12px;box-shadow:0 8px 28px #0003;font:13px/1.7 'Segoe UI','Microsoft YaHei',sans-serif}.lumina-boot-settings[hidden]{display:none}.lumina-boot-settings label{display:block;margin:8px 0}.lumina-boot-settings button,.lumina-boot-settings select{font:inherit;color:inherit;background:transparent;border:1px solid var(--lumina-border,#b1c0c8);border-radius:6px;padding:4px 8px}.lumina-boot-settings p{max-width:260px;font-size:12px}`;
 // Native select popups require their own opaque palette and color-scheme.
 style.textContent+=`.lumina-boot-settings,.lumina-boot-settings-trigger{--lb-paper:var(--lumina-paper,#fafdff);--lb-ink:var(--lumina-ink,#222435);--lb-border:var(--lumina-border,#d3dee4);--lb-accent:var(--lumina-accent,#895027);color-scheme:light;background:var(--lb-paper);color:var(--lb-ink);border-color:var(--lb-border)}body[data-lumina-theme=dark] :is(.lumina-boot-settings,.lumina-boot-settings-trigger),body[data-ds-dark-theme]:not([data-lumina-theme=light]) :is(.lumina-boot-settings,.lumina-boot-settings-trigger){--lb-paper:var(--lumina-paper,#11121f);--lb-ink:var(--lumina-ink,#f6fbfd);--lb-border:var(--lumina-border,#35394c);--lb-accent:var(--lumina-accent,#e4d08b);color-scheme:dark}.lumina-boot-settings-trigger{color:var(--lb-accent)}.lumina-boot-settings{max-height:calc(100dvh - 100px);overflow:auto}.lumina-boot-settings select{background:var(--lb-paper);color:var(--lb-ink);border-color:var(--lb-border);max-width:100%}.lumina-boot-settings option{background:var(--lb-paper);color:var(--lb-ink)}.lumina-boot-settings :is(button,select,input):focus-visible{outline:2px solid var(--lb-accent);outline-offset:2px}`;
 const trigger=make('button',document.body);trigger.type='button';trigger.className='lumina-boot-settings-trigger';trigger.textContent='启动片头';trigger.hidden=true;trigger.setAttribute('aria-expanded','false');
 settings=make('section',document.body);settings.className='lumina-boot-settings';settings.hidden=true;settings.setAttribute('aria-label','启动片头设置');
 make('strong',settings).textContent='流眄 · 启动片头';
 const label=make('label',settings),check=make('input',label);check.type='checkbox';check.checked=enabled;label.append(document.createTextNode(' 软件启动时播放'));
 const outfitLabel=make('label',settings);outfitLabel.append(document.createTextNode('预览衣装 '));const outfitSelect=make('select',outfitLabel);for(const [v,t]of [['auto','跟随流眄衣装'],['everyday','常服'],['field','外勤']]){const o=make('option',outfitSelect);o.value=v;o.textContent=t;}
 const editionLabel=make('label',settings);editionLabel.append(document.createTextNode('动效版本 '));const editionSelect=make('select',editionLabel);for(const [v,t]of [['auto','跟随皮肤'],['standard','标准版'],['remotion','Remotion 动效版']]){const o=make('option',editionSelect);o.value=v;o.textContent=t;}
 const replay=make('button',settings);replay.type='button';replay.textContent='预览片头';const dismiss=make('button',settings);dismiss.type='button';dismiss.textContent='关闭';
 make('p',settings).textContent='每次软件进程启动播放一次。静音，可跳过；切换会话、刷新与重开窗口不重播。';
 function toggle(show){settings.hidden=!show;trigger.setAttribute('aria-expanded',String(show));if(show)check.focus();else trigger.focus();}
 listen(trigger,'click',()=>toggle(settings.hidden));listen(dismiss,'click',()=>toggle(false));
 function close(){clearTimeout(timeout);if(video){video.pause();video.removeAttribute('src');video.load();}overlay?.remove();overlay=null;video=null;lastFocus?.focus?.();lastFocus=null;}
 function play(manual=false){if(!skinEnabled||disposed||overlay||!manual&&(!enabled||reduced?.matches||document.hidden))return;
  const selected=manual&&outfitSelect.value!=='auto'?outfitSelect.value:outfit;const dress=selected==='field'?'field':'everyday';const variant=(editionSelect.value==='auto'?edition:editionSelect.value)==='remotion'?'remotion':'standard';
  lastFocus=document.activeElement;overlay=make('section',document.body);overlay.className='lumina-boot-overlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','流眄苏醒 · 启动片头');overlay.setAttribute('data-outfit',dress);
  video=make('video',overlay);video.src=base+dress+'-awakening'+(variant==='remotion'?'-remotion':'')+'.mp4';video.poster=base+dress+'-poster.webp';video.muted=true;video.playsInline=true;video.preload='auto';video.addEventListener('ended',close,{once:true});video.addEventListener('error',close,{once:true});
  const title=make('div',overlay);title.className='lumina-boot-title';title.textContent='流眄';make('small',title).textContent='LuminaEmber · AMBER CIRCUIT / 琥珀回路';if(variant==='remotion')title.hidden=true;
  const skip=make('button',overlay);skip.className='lumina-boot-skip';skip.type='button';skip.textContent='跳过 · Esc';skip.addEventListener('click',close);skip.focus();timeout=setTimeout(close,10000);video.play().catch(close);
 }
 listen(window,'lumina:boot-preview',()=>play(true));listen(window,'lumina:boot-stop',close);listen(window,'lumina:boot-setting',e=>{enabled=e.detail?.enabled===true;check.checked=enabled;try{localStorage.setItem(key,String(enabled));}catch{}if(!enabled)close();});
 listen(replay,'click',()=>play(true));listen(check,'change',()=>{enabled=check.checked;try{localStorage.setItem(key,String(enabled));}catch{}if(!enabled)close();});
 listen(window,'lumina:enabled',e=>{skinEnabled=e.detail?.enabled!==false;trigger.hidden=true;if(e.detail?.enabled===false){close();settings.hidden=true;}});
 listen(window,'lumina:appearance',e=>{if(['everyday','field'].includes(e.detail?.outfit))outfit=e.detail.outfit;if(['standard','remotion'].includes(e.detail?.edition))edition=e.detail.edition;});
 listen(document,'keydown',e=>{if(overlay&&['Escape',' ','Enter'].includes(e.key)){e.preventDefault();close();}else if(overlay&&e.key==='Tab'){e.preventDefault();overlay.querySelector('button')?.focus();}else if(!settings.hidden&&e.key==='Escape')toggle(false);});
 listen(document,'visibilitychange',()=>{if(document.hidden)close();});
 if(reduced?.addEventListener)listen(reduced,'change',()=>{if(reduced.matches)close();});
 // Claim atomically on the local server; unavailable claim API means no automatic replay.
 if(skinEnabled&&enabled&&!reduced?.matches&&!document.hidden){claimRequest=new AbortController();claimTimeout=setTimeout(()=>claimRequest.abort(),5000);fetch('/api/dsh/lumina-boot/claim',{method:'POST',credentials:'same-origin',headers:{'X-Lumina-Boot':'claim'},signal:claimRequest.signal}).then(r=>r.ok?r.json():null).then(r=>{if(r?.play&&!disposed)play();}).catch(()=>{}).finally(()=>clearTimeout(claimTimeout));}
 ctx.effect(()=>()=>{disposed=true;clearTimeout(claimTimeout);claimRequest?.abort();close();for(const f of listeners)f();trigger.remove();settings.remove();style.remove();},'Lumina independent intro cleanup');
}
/* Standalone theme controls. No dependency on a community theme manager. */
function mountStandalone(ctx,definition){
 const key='lumina:standalone:v1',listeners=[],urls=new Set();let settings={},audioContext=null,disposed=false;
 try{settings=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
 const defaults=Object.fromEntries(definition.settings.map(s=>[s.key,s.defaultValue]));
 const styleKeys=['--lumina-glass-opacity','--lumina-glass-blur'];const originalStyle=new Map(styleKeys.map(k=>[k,document.body.style.getPropertyValue(k)]));const restoreStyle=()=>{for(const [k,v]of originalStyle){if(v)document.body.style.setProperty(k,v);else document.body.style.removeProperty(k);}};
 let enabled=settings.enabled!==false,values={...defaults,...settings.values};
 const make=(tag,parent,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;parent?.append(n);return n;};
 const listen=(n,e,f)=>{n.addEventListener(e,f);listeners.push(()=>n.removeEventListener(e,f));};
 const controlStyle=make('style',document.head);controlStyle.textContent='#lumina-settings-backdrop{position:fixed;inset:0;z-index:1900;background:var(--dsw-alias-bg-mask-1,color-mix(in srgb,var(--lumina-ink) 28%,transparent));backdrop-filter:var(--dsw-mask-blur,blur(3px))}#lumina-settings{position:fixed;inset:0;z-index:2000;width:min(760px,calc(100vw - 48px));height:fit-content;max-height:calc(100dvh - 96px);margin:auto;overflow:auto;padding:24px;box-sizing:border-box;background:var(--lumina-popup,#11121f);color:var(--lumina-ink,#f6fbfd);border:1px solid var(--lumina-border,#35394c);border-radius:16px;box-shadow:0 24px 72px #0006}#lumina-settings[hidden],#lumina-settings-backdrop[hidden]{display:none}#lumina-settings label{display:flex;justify-content:space-between;gap:12px;margin-block:12px}#lumina-settings .lumina-settings-panel-actions{display:flex;justify-content:flex-end;gap:8px;align-items:center;flex-wrap:wrap}';
 const backdrop=make('div',document.body);backdrop.id='lumina-settings-backdrop';backdrop.hidden=true;
 const panel=make('section',document.body);panel.id='lumina-settings';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','流眄全局设置');
 make('h2',panel,'流眄 · 琥珀回路');make('p',panel,'全局外观 · 会话外观可在侧栏单独覆盖');
 const panelActions=make('div',panel);panelActions.className='lumina-settings-panel-actions';
 const toggle=make('button',panelActions,'停用流眄');toggle.type='button';toggle.setAttribute('aria-pressed','true');
 const close=make('button',panelActions,'关闭');close.type='button';
 let focusBefore=null;
 function hide(){panel.hidden=true;backdrop.hidden=true;focusBefore?.focus?.();}
 function openPanel(){focusBefore=document.activeElement;backdrop.hidden=false;panel.hidden=false;close.focus();}
 listen(close,'click',hide);listen(backdrop,'click',hide);
 const inputs=new Map();
 for(const s of definition.settings){
  if(s.type==='visibility-schedule')continue;
  const label=make('label',panel);make('span',label,s.label);const n=make(s.type==='select'?'select':'input',label);n.dataset.key=s.key;
  if(s.type==='select'){for(const o of s.options){const v=make('option',n,o.label);v.value=o.value;}}
  else{n.type=s.type==='boolean'?'checkbox':'range';if(s.min!==undefined)n.min=s.min;if(s.max!==undefined)n.max=s.max;if(s.step!==undefined)n.step=s.step;}
  const output=s.type==='range'?make('output',label):null;inputs.set(s.key,{n,output,s});
  listen(n,'change',()=>{values[s.key]=s.type==='boolean'?n.checked:s.type==='range'?Number(n.value):n.value;apply();});
 }
 const atmosphere=make('div',document.body);atmosphere.id='lumina-particles';atmosphere.setAttribute('aria-hidden','true');
 for(let i=0;i<12;i++){const p=make('i',atmosphere);p.style.setProperty('--x',String((i*37+11)%100));p.style.setProperty('--delay',`${-i*1.7}s`);}
 const bootSection=make('section',panel);make('h3',bootSection,'启动片头');const bootLabel=make('label',bootSection),bootAuto=make('input',bootLabel);bootAuto.type='checkbox';try{bootAuto.checked=localStorage.getItem('lumina:boot:enabled:v3')==='true';}catch{}bootLabel.append(document.createTextNode('启动时自动播放（默认关闭）'));listen(bootAuto,'change',()=>window.dispatchEvent(new CustomEvent('lumina:boot-setting',{detail:{enabled:bootAuto.checked}})));const bootPreview=make('button',bootSection,'预览片头'),bootStop=make('button',bootSection,'停止片头');bootPreview.type=bootStop.type='button';listen(bootPreview,'click',()=>window.dispatchEvent(new CustomEvent('lumina:boot-preview')));listen(bootStop,'click',()=>window.dispatchEvent(new CustomEvent('lumina:boot-stop')));
 const placeholder=make('p',panel,'动态壁纸待制作；当前仅显示静态封面。');placeholder.className='lumina-placeholder';
 const volumeLabel=make('label',panel);make('span',volumeLabel,'音乐音量');const volume=make('input',volumeLabel);volume.type='range';volume.min='0';volume.max='1';volume.step='.05';volume.value=String(settings.volume??.35);
 const file=make('input',panel);file.type='file';file.accept='audio/*';file.multiple=true;file.setAttribute('aria-label','导入本地音乐');
 const audio=make('audio',panel);audio.controls=true;audio.preload='none';audio.volume=Number(volume.value);audio.loop=settings.loop===true;
 const loopLabel=make('label',panel),loop=make('input',loopLabel);loop.type='checkbox';loop.checked=audio.loop;loopLabel.append(document.createTextNode('单曲循环'));
 const library=make('select',panel);library.setAttribute('aria-label','本地播放列表');
 const soundLabel=make('label',panel),sound=make('input',soundLabel);sound.type='checkbox';sound.checked=settings.typingSound===true;soundLabel.append(document.createTextNode('打字音效（默认关闭）'));
 const mediaStatus=make('p',panel,'音乐不会自动播放；导入文件仅留在本机。');mediaStatus.setAttribute('role','status');
 let db=null;const dbReady=typeof indexedDB==='undefined'?Promise.resolve(null):new Promise(resolve=>{const r=indexedDB.open('lumina-local-media',1);r.onupgradeneeded=()=>r.result.createObjectStore('tracks',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>resolve(null);});
 function addTrack(track){if(disposed)return;const url=URL.createObjectURL(track.blob);urls.add(url);const o=make('option',library,track.name);o.value=url;if(!audio.src)audio.src=url;}
 dbReady.then(d=>{if(disposed){d?.close();return;}db=d;if(!d)return;const r=d.transaction('tracks').objectStore('tracks').getAll();r.onsuccess=()=>r.result.forEach(addTrack);});
 listen(file,'change',async()=>{for(const f of file.files){if(!f.type.startsWith('audio/')||f.size>128*1024*1024){mediaStatus.textContent='仅支持不超过 128 MB 的音频文件。';continue;}const t={id:f.name+':'+f.size+':'+f.lastModified,name:f.name,blob:f};if(db){const tx=db.transaction('tracks','readwrite');tx.objectStore('tracks').put(t);await new Promise(resolve=>{tx.oncomplete=resolve;tx.onerror=resolve;});}addTrack(t);}mediaStatus.textContent=db?'已保存在本机音乐库；点击播放后开始。':'存储不可用：本次导入仅当前窗口有效。';file.value='';});
 listen(library,'change',()=>{audio.pause();audio.src=library.value;});listen(audio,'error',()=>mediaStatus.textContent='音频无法播放，请选择其他本地文件。');
 const persist=()=>{try{localStorage.setItem(key,JSON.stringify({enabled,values,volume:Number(volume.value),loop:loop.checked,typingSound:sound.checked}));}catch{mediaStatus.textContent='设置无法保存，本次窗口内仍可使用。';}};
 listen(volume,'input',()=>{audio.volume=Number(volume.value);persist();});listen(loop,'change',()=>{audio.loop=loop.checked;persist();});listen(sound,'change',persist);
 listen(document,'keydown',e=>{if(e.key==='Tab'&&!panel.hidden){const nodes=[...panel.querySelectorAll('button,input,select,audio')].filter(n=>!n.disabled);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}if(e.key==='Escape'&&!panel.hidden){hide();return;}if(!enabled||!sound.checked||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.key.length!==1||!e.target.closest?.('textarea,[contenteditable=true]'))return;try{audioContext??=new (window.AudioContext||window.webkitAudioContext)();audioContext.resume().catch(()=>{});const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(audioContext.destination);gain.gain.setValueAtTime(.012,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.035);osc.frequency.value=380;osc.start();osc.stop(audioContext.currentTime+.04);}catch{}});
 listen(document,'visibilitychange',()=>{if(document.hidden){audio.pause();audioContext?.suspend();}atmosphere.classList.toggle('paused',document.hidden);});
 function apply(){if(enabled){document.body.style.setProperty('--lumina-glass-opacity',Math.max(80,Math.min(100,Number(values.glassOpacity)||92))+'%');document.body.style.setProperty('--lumina-glass-blur',Math.max(0,Math.min(24,Number(values.glassBlur)||0))+'px');}else restoreStyle();for(const [i,n]of [...atmosphere.children].entries())n.hidden=i>=Number(values.particleCount??6);toggle.textContent=enabled?'停用流眄':'启用流眄';toggle.setAttribute('aria-pressed',String(enabled));window.dispatchEvent(new CustomEvent('lumina:enabled',{detail:{enabled}}));definition.apply(enabled?{values,visibility:{}}:null);atmosphere.hidden=!enabled||values.quiet||values.motion===false;for(const [k,{n,output,s}]of inputs){if(s.type==='boolean')n.checked=values[k]===true;else n.value=String(values[k]);if(output)output.textContent=n.value+(s.unit||'');}if(!enabled){audio.pause();audioContext?.suspend();}persist();}
 listen(toggle,'click',()=>{enabled=!enabled;apply();});
 const reset=make('button',panel,'恢复默认外观');reset.type='button';listen(reset,'click',()=>{values={...defaults};apply();});
 const api={get enabled(){return enabled;},setEnabled(next){enabled=next!==false;apply();},open:openPanel,close:hide};window.__luminaGlobalSettings=api;
 apply();ctx.effect(()=>()=>{disposed=true;for(const f of listeners)f();audio.pause();audio.removeAttribute('src');audio.load();audioContext?.close();db?.close();for(const u of urls)URL.revokeObjectURL(u);if(window.__luminaGlobalSettings===api)delete window.__luminaGlobalSettings;backdrop.remove();panel.remove();atmosphere.remove();controlStyle.remove();restoreStyle();},'Lumina integrated settings cleanup');
}

 const React=require('react');
 function registerLuminaSettings(ctx){
  if(!React||!ctx.slots?.inject)return;
  function LuminaSettingsSection({close}){
   const readEnabled=()=>window.__luminaGlobalSettings?.enabled!==false;
   const [enabled,setEnabled]=React.useState(readEnabled);
   const color='var(--dsw-alias-label-primary,var(--dsw-alias-label-1,#eceef8))';
   const muted='var(--dsw-alias-label-tertiary,var(--dsw-alias-label-2,#9ca3b8))';
   const border='var(--dsw-alias-border-l2,rgba(255,255,255,.12))';
   const controlBg='var(--dsw-alias-bg-module-platform,rgba(255,255,255,.06))';
   const activeBg='var(--dsw-alias-state-business-primary,#d89b4a)';
   const styles={
    section:{width:'100%',maxWidth:'760px',display:'flex',flexDirection:'column',color},
    header:{padding:'4px 0 14px'},
    title:{margin:0,color,fontSize:'16px',fontWeight:500,lineHeight:'24px'},
    lead:{maxWidth:'34em',margin:'4px 0 0',color:muted,fontSize:'13px',lineHeight:'20px'},
    row:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'24px',padding:'16px 0',borderTop:'.5px solid '+border,flexWrap:'wrap'},
    copy:{minWidth:0,display:'flex',flexDirection:'column',gap:'2px',flex:'1 1 220px'},
    label:{color,fontSize:'14px',fontWeight:500,lineHeight:'22px'},
    detail:{color:muted,fontSize:'12px',lineHeight:'18px'},
    switch:{boxSizing:'border-box',display:'inline-flex',alignItems:'center',gap:'10px',minHeight:'36px',padding:'0 14px 0 5px',border:'1px solid '+border,borderRadius:'8px',background:controlBg,color,font:'inherit',cursor:'pointer',whiteSpace:'nowrap'},
    track:{position:'relative',width:'32px',height:'18px',flex:'none',borderRadius:'999px',background:enabled?activeBg:'var(--dsw-alias-border-l3,rgba(255,255,255,.18))',transition:'background-color .16s ease'},
    thumb:{position:'absolute',left:'3px',top:'3px',width:'12px',height:'12px',borderRadius:'50%',background:enabled?'var(--dsw-alias-bg-layer-2,#fff)':'var(--dsw-alias-label-primary,#eceef8)',transform:enabled?'translateX(14px)':undefined,transition:'transform .16s ease,background-color .16s ease'},
    open:{boxSizing:'border-box',minHeight:'36px',padding:'0 14px',border:'1px solid '+border,borderRadius:'8px',background:controlBg,color,font:'inherit',cursor:'pointer',whiteSpace:'nowrap'},
   };
   React.useEffect(()=>{
    const sync=event=>setEnabled(event.detail?.enabled!==false);
    window.addEventListener('lumina:enabled',sync);
    return()=>window.removeEventListener('lumina:enabled',sync);
   },[]);
   const toggle=()=>{
    const next=!enabled;
    window.__luminaGlobalSettings?.setEnabled(next);
    setEnabled(next);
   };
   const open=()=>{
    close?.();
    window.__luminaGlobalSettings?.open();
   };
   return React.createElement('section',{className:'lumina-settings-section','aria-labelledby':'lumina-settings-section-title'},
    React.createElement('header',{className:'lumina-settings-section-header',style:styles.header},
     React.createElement('h2',{id:'lumina-settings-section-title',style:styles.title},'流眄 · 琥珀回路'),
     React.createElement('p',{style:styles.lead},'控制角色外观与全局界面设置。会话级外观仍可在侧栏“会话外观”中单独调整。')),
    React.createElement('div',{className:'lumina-settings-row',style:styles.row},
     React.createElement('div',{className:'lumina-settings-row-copy',style:styles.copy},
      React.createElement('strong',{style:styles.label},'流眄外观'),
      React.createElement('span',{style:styles.detail},enabled?'当前已启用':'当前已停用，界面恢复原生外观')),
     React.createElement('button',{
      type:'button',role:'switch','aria-checked':enabled,
      className:'lumina-settings-switch',style:styles.switch,onClick:toggle,
     },React.createElement('span',{className:'lumina-settings-switch-track','aria-hidden':'true',style:styles.track},React.createElement('i',{style:styles.thumb})),
      React.createElement('span',null,enabled?'停用流眄':'启用流眄'))),
    React.createElement('div',{className:'lumina-settings-row',style:styles.row},
     React.createElement('div',{className:'lumina-settings-row-copy',style:styles.copy},
      React.createElement('strong',{style:styles.label},'全局外观设置'),
      React.createElement('span',{style:styles.detail},'玻璃、主题、衣装、背景、角色状态与本地音乐')),
     React.createElement('button',{type:'button',className:'lumina-settings-open',style:styles.open,onClick:open},'流眄设置')));
  }
  ctx.slots.inject('settings.section',()=>ctx.slots.register({
   name:'settings.section',id:'lumina-amber',order:8,label:'流眄',
  },LuminaSettingsSection));
 }
 function mountSkin(ctx){
  const body=document.body;
  const owned=[];
  const marked=new Map();
  const attrs=['data-dsh-lumina-amber','data-lumina-theme','data-lumina-icons','data-lumina-active','data-lumina-panels','data-lumina-archive-open','data-lumina-sidebar-collapsed'];
  const originals=new Map(attrs.map(key=>[key,body.getAttribute(key)]));
  const make=(tag,id,parent)=>{const node=document.createElement(tag);if(id)node.id=id;if(parent)parent.append(node);return node;};
  const icon=(name)=>{const node=document.createElement('span');node.className='lumina-manager-icon';node.setAttribute('aria-hidden','true');node.style.setProperty('--lumina-action-icon',`url("${base}${name}.svg")`);return node;};

  const css=make('link','lumina-amber-style',document.head);
  css.rel='stylesheet';css.href=base+'skin.css';css.setAttribute('data-lumina-owned','');owned.push(css);
  const favicon=make('link','lumina-amber-favicon',document.head);
  favicon.rel='icon';favicon.type='image/png';favicon.href=base+'lumina-icon.png';favicon.setAttribute('data-lumina-owned','');owned.push(favicon);
  body.setAttribute('data-dsh-lumina-amber','');

  const scene=make('div','lumina-scene',body);scene.setAttribute('aria-hidden','true');owned.push(scene);
  const sceneImage=make('img','lumina-scene-image',scene);sceneImage.alt='';sceneImage.src=base+'everyday-observatory.webp';
  const circuitFrame=make('div','lumina-circuit-frame',body);circuitFrame.setAttribute('aria-hidden','true');owned.push(circuitFrame);
  const art=make('div','lumina-amber-art',body);art.setAttribute('aria-hidden','true');owned.push(art);
  const image=make('img','lumina-portrait',art);image.alt='';image.draggable=false;
  const brand=make('div','lumina-amber-brand',body);brand.textContent='LuminaEmber / AMBER CIRCUIT';brand.setAttribute('aria-hidden','true');owned.push(brand);

  const mascot=make('section','lumina-sidebar-mascot');mascot.setAttribute('aria-label','流眄 / LuminaEmber 外观装饰');owned.push(mascot);
  const wordmark=make('div','lumina-wordmark',mascot),mark=make('img','lumina-wordmark-icon',wordmark);mark.src=base+'lumina-icon.png';mark.alt='';
  make('span','lumina-wordmark-title',wordmark).textContent='LuminaEmber';
  make('span','lumina-wordmark-caption',mascot).textContent='AMBER CIRCUIT / 琥珀回路';
  const chibi=make('img','lumina-chibi',mascot);chibi.src=base+'everyday-mascot-normal.webp';chibi.alt='';chibi.draggable=false;
  make('div','lumina-mascot-note',mascot).textContent='一点微光，陪你把想法写完。';

  const archiveSlot=make('div','lumina-archive-slot');owned.push(archiveSlot);
  const archiveTrigger=make('button','lumina-archive-trigger',archiveSlot);
  archiveTrigger.type='button';archiveTrigger.setAttribute('aria-haspopup','dialog');archiveTrigger.setAttribute('aria-controls','lumina-archive-panel');archiveTrigger.setAttribute('aria-expanded','false');
  archiveTrigger.append(icon('archive'));
  const archiveTriggerLabel=make('span','lumina-archive-trigger-label',archiveTrigger);archiveTriggerLabel.textContent='归档与删除';
  const archiveCount=make('span','lumina-archive-count',archiveTrigger);archiveCount.textContent='0';archiveCount.hidden=true;

  const archiveLayer=make('div','lumina-archive-layer',body);archiveLayer.hidden=true;owned.push(archiveLayer);
  const archiveBackdrop=make('button','lumina-archive-backdrop',archiveLayer);archiveBackdrop.type='button';archiveBackdrop.setAttribute('aria-label','关闭归档清理');
  const archivePanel=make('section','lumina-archive-panel',archiveLayer);
  archivePanel.setAttribute('role','dialog');archivePanel.setAttribute('aria-modal','true');archivePanel.setAttribute('aria-labelledby','lumina-archive-title');
  const archiveHeader=make('header','lumina-archive-header',archivePanel);
  const archiveHeadingWrap=make('div','lumina-archive-heading-wrap',archiveHeader);
  make('span','lumina-archive-kicker',archiveHeadingWrap).textContent='AMBER CIRCUIT · ARCHIVE';
  make('h2','lumina-archive-title',archiveHeadingWrap).textContent='归档与删除';
  const archiveClose=make('button','lumina-archive-close',archiveHeader);archiveClose.type='button';archiveClose.setAttribute('aria-label','关闭归档清理');archiveClose.title='关闭';archiveClose.append(icon('close'));
  make('p','lumina-archive-lead',archivePanel).textContent='所有会话都可直接打开查看。已归档的会话可恢复或永久删除；删除只生成维护请求，退出 DSH 后才执行。';
  const archiveStatus=make('div','lumina-archive-status',archivePanel);archiveStatus.setAttribute('role','status');archiveStatus.setAttribute('aria-live','polite');
  const archiveList=make('ul','lumina-archive-list',archivePanel);
  const archiveFooter=make('footer','lumina-archive-footer',archivePanel);
  const archiveFooterNote=make('span','lumina-archive-footer-note',archiveFooter);archiveFooterNote.textContent='共享附件不会被一并删除';
  const archiveRefresh=make('button','lumina-archive-refresh',archiveFooter);archiveRefresh.type='button';archiveRefresh.textContent='刷新';

  const confirmLayer=make('div','lumina-delete-confirm',archiveLayer);confirmLayer.hidden=true;
  const confirmPanel=make('section','lumina-delete-confirm-panel',confirmLayer);
  confirmPanel.setAttribute('role','alertdialog');confirmPanel.setAttribute('aria-modal','true');confirmPanel.setAttribute('aria-labelledby','lumina-delete-confirm-title');
  make('h3','lumina-delete-confirm-title',confirmPanel).textContent='永久删除这个会话？';
  const confirmText=make('p','lumina-delete-confirm-text',confirmPanel);
  const confirmSession=make('strong','lumina-delete-confirm-session',confirmPanel);
  const confirmMeta=make('p','lumina-delete-confirm-meta',confirmPanel);
  const confirmError=make('div','lumina-delete-confirm-error',confirmPanel);confirmError.setAttribute('role','alert');confirmError.hidden=true;
  const confirmActions=make('div','lumina-delete-confirm-actions',confirmPanel);
  const confirmCancel=make('button','lumina-delete-cancel',confirmActions);confirmCancel.type='button';confirmCancel.textContent='取消';
  const confirmDelete=make('button','lumina-delete-confirm-action',confirmActions);confirmDelete.type='button';confirmDelete.textContent='永久删除';

  let dynamics=window.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base});
  let skinActive=true;
  const defaults={motion:true,mood:'auto',compute:'auto',tone:'auto',sceneChoice:'auto',progression:false,layout:'focus',outfit:'everyday',quiet:false,theme:'auto',mascot:true,mascotSize:180,scene:true,sceneStrength:42,sceneDuringChat:true,artwork:true,portrait:'everyday',size:280,opacity:55,icons:true,panels:true,archiveManager:true};
  let queued=false,disposed=false,archiveRequest,archiveItems=[],deleteTarget=null,deletePending=false,returnFocus=null;
  const iconNames=[[/^(插件市场|插件商店|plugin market)/i,'market'],[/^(插件|plugins)$/i,'plugins'],[/^(自动化任务|自动化|automations)/i,'clock'],[/^(上下文洞察|context)/i,'context'],[/^(更多|more)$/i,'more'],[/^(设置|settings)/i,'settings'],[/^(搜索|search)/i,'search'],[/^(新会话|新对话|new chat|new session)/i,'new']];

  let sidebarResize=null,observedSidebar=null;
  function sync(){
   if(disposed||!skinActive)return;
   const sidebar=document.querySelector('[data-slot="sidebar"]');
   const pane=document.querySelector("[data-slot='sidebar'] > :first-child");
   // The host's slot can be display:contents; measure/observe its real flex pane.
   const width=pane?.getBoundingClientRect?.().width??sidebar?.getBoundingClientRect?.().width;
   body.setAttribute('data-lumina-sidebar-collapsed',String(typeof width==='number'&&width<160));
   if(pane&&observedSidebar!==pane&&typeof ResizeObserver==='function'){sidebarResize?.disconnect();observedSidebar=pane;sidebarResize=new ResizeObserver(sync);sidebarResize.observe(pane);}
   if(pane){
    const anchor=pane.querySelector(":scope > [class*='logoRow'], :scope > [class*='topStrip']");
    if(mascot.parentElement!==pane){if(anchor)anchor.after(mascot);else pane.prepend(mascot);}
    if(archiveSlot.parentElement!==pane){mascot.after(archiveSlot);}
    for(const host of pane.querySelectorAll('button,a,[role="button"]')){
     if(host.closest('#lumina-sidebar-mascot,#lumina-archive-slot'))continue;
     const label=(host.getAttribute('aria-label')||host.getAttribute('title')||host.textContent||'').trim();
     const match=iconNames.find(([pattern])=>pattern.test(label));
     if(match&&host.querySelector('svg')){
      if(!marked.has(host))marked.set(host,host.getAttribute('data-lumina-icon'));
      if(host.getAttribute('data-lumina-icon')!==match[1])host.setAttribute('data-lumina-icon',match[1]);
     }
    }
   }
   dynamics?.placeCompact(pane,width);
   for(const row of document.querySelectorAll('[data-row-key^="session:"]')){
    row.setAttribute('data-lumina-session-row','');
    if(String(row.className).includes('archived'))row.setAttribute('data-lumina-archived-row','');
    else row.removeAttribute('data-lumina-archived-row');
   }
   const active=['active','settling'].includes(document.querySelector('[data-phase]')?.getAttribute('data-phase'));
   const value=String(active);
   if(body.getAttribute('data-lumina-active')!==value)body.setAttribute('data-lumina-active',value);
  }

  function setBadge(items){
   archiveCount.textContent=String(items.length);
   archiveCount.hidden=items.length===0;
   archiveTrigger.setAttribute('aria-label',items.length===0?'归档清理':'归档清理，'+items.length+' 个会话');
  }

  function formatDate(value){
   if(!Number.isFinite(value))return '时间未知';
   try{return new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(value));}
   catch{return '时间未知';}
  }

  function formatSize(value){
   if(!Number.isFinite(value))return '大小未知';
   if(value<1024)return value+' B';
   if(value<1024*1024)return (value/1024).toFixed(1)+' KiB';
   return (value/1024/1024).toFixed(1)+' MiB';
  }

  function renderArchive(items){
   archiveItems=items;
   archiveList.replaceChildren();
   setBadge(items.filter(item=>item.archived!==false));
   if(items.length===0){
    const empty=document.createElement('li');empty.id='lumina-archive-empty';empty.textContent='暂无会话';archiveList.append(empty);return;
   }
   for(const item of items){
    const archived=item.archived!==false;
    const row=document.createElement('li');row.className='lumina-archive-row';row.setAttribute('data-session-id',item.sessionId);
    if(archived)row.setAttribute('data-lumina-archived','');else row.setAttribute('data-lumina-active','');
    const copy=document.createElement('div');copy.className='lumina-archive-row-copy';
    const title=document.createElement('strong');title.className='lumina-archive-row-title';title.textContent=item.title||item.sessionId;title.title=item.title||item.sessionId;
    const meta=document.createElement('span');meta.className='lumina-archive-row-meta';meta.textContent=[archived?'已归档':'进行中',item.workspace,formatDate(item.createdAt),formatSize(item.sizeBytes),item.missing?'记录缺失':''].filter(Boolean).join(' · ');
    copy.append(title,meta);
    // Every row is readable in place; restoring and deleting stay separate affordances.
    const view=document.createElement('button');view.type='button';view.textContent='打开查看';view.addEventListener('click',()=>previewSession(item));
    const actions=document.createElement('div');actions.className='lumina-archive-row-actions';copy.append(actions);actions.append(view);
    // Reorder moves the row within the stored order; it never changes a path or a file.
    const up=document.createElement('button');up.type='button';up.className='lumina-archive-row-reorder';up.textContent='上移';up.title='上移一行';up.addEventListener('click',()=>reorderRow(item,-1));
    const down=document.createElement('button');down.type='button';down.className='lumina-archive-row-reorder';down.textContent='下移';down.title='下移一行';down.addEventListener('click',()=>reorderRow(item,1));
    const aiRenameButton=document.createElement('button');aiRenameButton.type='button';aiRenameButton.className='lumina-archive-row-ai-rename';aiRenameButton.textContent='AI 重命名';aiRenameButton.title='用会话当前模型生成 3 个候选标题';aiRenameButton.addEventListener('click',()=>aiRename(item));
    actions.append(up,down,aiRenameButton);
    if(archived){
     const restore=document.createElement('button');restore.type='button';restore.textContent='恢复会话';restore.disabled=item.missing===true;restore.addEventListener('click',async()=>{try{const r=await fetch(archiveEndpoint+'/restore',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Lumina-Delete':'confirm'},body:JSON.stringify({sessionId:item.sessionId})});if(!r.ok)throw new Error('恢复失败');await loadArchiveSessions();}catch(e){archiveStatus.textContent=e.message;}});actions.append(restore);
     const remove=document.createElement('button');remove.type='button';remove.className='lumina-archive-row-delete';remove.setAttribute('aria-label',`永久删除 ${item.title||item.sessionId}`);remove.title='永久删除';remove.append(icon('trash'));
     remove.addEventListener('click',()=>previewSession(item));
     row.append(copy,remove);
    }else{row.append(copy);}
    archiveList.append(row);
   }
  }

  let reviewed=null,previewAbort=null;const previewURLs=new Set(),mediaRequests=new Set();
  const clearPreviewMedia=()=>{for(const r of mediaRequests)r.abort();mediaRequests.clear();for(const url of previewURLs)URL.revokeObjectURL(url);previewURLs.clear();};
  const previewBox=make('section','lumina-archive-preview',archivePanel);previewBox.hidden=true;
  let previewNext=null;
  // Reading is open to every listed conversation. The delete affordance appears only when the
  // row is archived, so viewing never forces a restore and browsing never implies deletion.
  async function previewSession(item,offset=0){
   previewAbort?.abort();const controller=new AbortController();previewAbort=controller;
   if(offset===0){clearPreviewMedia();reviewed=null;previewBox.replaceChildren();previewBox.hidden=false;}
   try{const r=await fetch(archiveEndpoint+'/preview?sessionId='+encodeURIComponent(item.sessionId)+'&offset='+offset,{credentials:'same-origin',signal:controller.signal});const d=await r.json();if(!r.ok)throw new Error(d.message||'读取失败');
    if(controller.signal.aborted)return;
    if(offset===0){const h=make('h3',null,previewBox);h.textContent=item.title||item.sessionId;}
    for(const m of d.messages){const block=make('p',null,previewBox);block.textContent=(m.role==='user'?'你':'助手')+'：'+m.text+(m.attachments.length?'\n[附件类型：'+m.attachments.map(a=>typeof a==='string'?a:a.type).join('、')+']':'');}

    for(const m of d.messages)for(const a of m.attachments||[]){if(a.type!=='image')continue;const show=make('button',null,previewBox);show.type='button';show.textContent='查看图像附件';show.onclick=async()=>{show.disabled=true;const request=new AbortController();mediaRequests.add(request);try{const r=await fetch(archiveEndpoint+'/image?sessionId='+encodeURIComponent(item.sessionId)+'&seq='+m.seq+'&index='+a.index,{credentials:'same-origin',signal:request.signal});if(!r.ok)throw new Error('图像附件无法读取');const blob=await r.blob();if(request.signal.aborted)return;const url=URL.createObjectURL(blob);previewURLs.add(url);const img=make('img',null,previewBox);img.src=url;img.alt='归档会话图像附件';img.style.maxWidth='100%';show.hidden=true;}catch(e){if(e.name!=='AbortError')show.textContent=e.message;}finally{mediaRequests.delete(request);}};}
    if(d.missing){const n=make('p',null,previewBox);n.textContent='正文缺失，只能清理失效索引。';}
    reviewed=d.archived===true?{sessionId:item.sessionId,revision:d.revision}:null;previewNext=d.next;
    if(previewNext!==null){const more=make('button',null,previewBox);more.type='button';more.textContent='继续读取会话内容';more.onclick=()=>{more.remove();previewSession(item,d.next);};}
    if(d.archived===true){const confirm=make('button',null,previewBox);confirm.type='button';confirm.textContent='已查看，准备永久删除';confirm.onclick=()=>openDeleteConfirm(item);}
   }catch(e){if(e.name!=='AbortError'){const n=make('p',null,previewBox);n.textContent=String(e.message);}}
  }
  ctx.effect(()=>()=>{previewAbort?.abort();clearPreviewMedia();},'Lumina archived preview cleanup');
  // The panel lists every conversation so archived rows stay visible without a restore.
  // Falls back to the archived-only route when the host has no full listing yet.
  let archivedOnly=false;
  async function loadArchiveSessions(){
   if(disposed)return;
   archiveRequest?.abort();
   const controller=new AbortController();archiveRequest=controller;
   archiveStatus.removeAttribute('data-state');archiveStatus.textContent='正在读取会话…';archiveRefresh.disabled=true;
   try{
    const response=await fetch(archivedOnly?archiveEndpoint:archiveEndpoint+'/all',{credentials:'same-origin',headers:{Accept:'application/json'},signal:controller.signal});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){
     if(!archivedOnly&&response.status===404){archivedOnly=true;return loadArchiveSessions();}
     throw new Error(payload.message||'无法读取会话');
    }
    if(controller.signal.aborted)return;
    renderArchive(Array.isArray(payload.sessions)?payload.sessions:[]);
    const archived=archiveItems.filter(item=>item.archived!==false).length;
    archiveStatus.textContent=archiveItems.length===0?'':'已载入 '+archiveItems.length+' 个会话，其中 '+archived+' 个已归档';
   }catch(error){
    if(error?.name==='AbortError')return;
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{
    if(archiveRequest===controller)archiveRequest=undefined;
    archiveRefresh.disabled=false;
   }
  }

  // Reorder changes the stored order only; it never moves a path or a session file.
  async function reorderRow(item,direction){
   if(disposed)return;
   const index=archiveItems.findIndex(candidate=>candidate.sessionId===item.sessionId);
   if(index<0)return;
   const target=archiveItems[index+direction];
   if(!target)return;
   const body=item.workspace
    ?{kind:'session',workspaceId:item.workspaceId,sessionId:item.sessionId,beforeSessionId:target.sessionId}
    :{kind:'workspace',workspaceId:item.workspaceId,beforeWorkspaceId:target.workspaceId};
   if(!body.workspaceId){archiveStatus.textContent='该会话没有可排序的工作区归属';return;}
   archiveRefresh.disabled=true;
   try{
    const response=await fetch(archiveEndpoint+'/reorder',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'排序失败');
    await loadArchiveSessions();
   }catch(error){
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{archiveRefresh.disabled=false;}
  }

  // AI rename: ask the session's own model for three candidate titles, then let the
  // operator pick one. The candidate list is shown inline so the choice is explicit.
  let renameRequest=null;
  async function aiRename(item){
   if(disposed||renameRequest)return;
   renameRequest=new AbortController();
   archiveStatus.removeAttribute('data-state');archiveStatus.textContent='正在生成候选标题…';
   try{
    const response=await fetch(archiveEndpoint+'/ai-rename',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sessionId:item.sessionId}),signal:renameRequest.signal});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'生成失败');
    renderRenameCandidates(item,payload.candidates||[]);
   }catch(error){
    if(error?.name==='AbortError')return;
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{renameRequest=null;}
  }

  function renderRenameCandidates(item,candidates){
   const existing=document.getElementById('lumina-rename-candidates');
   if(existing)existing.remove();
   const box=document.createElement('div');box.id='lumina-rename-candidates';box.className='lumina-rename-candidates';
   const label=document.createElement('p');label.className='lumina-rename-label';label.textContent='选择一个标题：';box.append(label);
   for(const title of candidates){
    const option=document.createElement('button');option.type='button';option.className='lumina-rename-option';option.textContent=title;
    option.addEventListener('click',async()=>{
     option.disabled=true;
     try{
      const response=await fetch(archiveEndpoint+'/apply-rename',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sessionId:item.sessionId,title})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.message||'重命名失败');
      box.remove();
      await loadArchiveSessions();
      archiveStatus.setAttribute('data-state','success');archiveStatus.textContent='已重命名为：'+(payload.title||title);
     }catch(error){option.disabled=false;archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');}
    });
    box.append(option);
   }
   const cancel=document.createElement('button');cancel.type='button';cancel.className='lumina-rename-cancel';cancel.textContent='取消';
   cancel.addEventListener('click',()=>box.remove());box.append(cancel);
   archivePanel.append(box);
  }

  function openArchiveManager(){
   if(disposed||archiveLayer.hidden===false)return;
   returnFocus=document.activeElement;
   archiveLayer.hidden=false;archiveTrigger.setAttribute('aria-expanded','true');body.setAttribute('data-lumina-archive-open','');
   archiveStatus.removeAttribute('data-state');archiveClose.focus();loadArchiveSessions();
  }

  function closeDeleteConfirm(){
   if(deletePending)return;
   confirmLayer.hidden=true;deleteTarget=null;confirmError.hidden=true;confirmError.textContent='';
   archiveClose.focus();
  }

  function closeArchiveManager(){
   if(deletePending)return;
   previewAbort?.abort();clearPreviewMedia();reviewed=null;previewBox.hidden=true;
   archiveRequest?.abort();archiveRequest=undefined;
   confirmLayer.hidden=true;archiveLayer.hidden=true;archiveTrigger.setAttribute('aria-expanded','false');body.removeAttribute('data-lumina-archive-open');deleteTarget=null;
   if(returnFocus&&typeof returnFocus.focus==='function')returnFocus.focus();
   returnFocus=null;
  }

  function openDeleteConfirm(item){
   if(reviewed?.sessionId!==item.sessionId){previewSession(item);return;}
   deleteTarget=item;confirmError.hidden=true;confirmError.textContent='';
   confirmText.textContent='永久删除须在 DSH 退出后执行，避免残留索引；当前先记录已确认的维护请求。';
   confirmSession.textContent=item.title||item.sessionId;
   confirmMeta.textContent=[item.sessionId,item.workspace,formatDate(item.createdAt)].filter(Boolean).join(' · ');
   confirmLayer.hidden=false;confirmDelete.focus();
  }

  async function deleteSelectedSession(){
   if(deletePending||deleteTarget===null)return;
   deletePending=true;confirmDelete.disabled=true;confirmCancel.disabled=true;confirmDelete.textContent='正在记录确认…';confirmError.hidden=true;
   try{
    const response=await fetch(archiveEndpoint+'/delete',{
     method:'POST',credentials:'same-origin',
     headers:{'Content-Type':'application/json','Accept':'application/json','X-Lumina-Delete':'confirm'},
     body:JSON.stringify({sessionId:deleteTarget.sessionId,confirm:deleteTarget.sessionId,reviewed:true,revision:reviewed?.revision})
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'删除失败');
    const deletedTitle=deleteTarget.title||deleteTarget.sessionId;
    deletePending=false;confirmLayer.hidden=true;deleteTarget=null;
    await loadArchiveSessions();
    archiveStatus.setAttribute('data-state','success');
    archiveStatus.textContent=payload.queued?payload.message+'\n'+(payload.command||''):payload.cleanupPending?`${deletedTitle} 已移除，暂存文件仍待清理`:`${deletedTitle} 已永久删除`;
   }catch(error){
    confirmError.hidden=false;confirmError.textContent=String(error?.message||error);
   }finally{
    deletePending=false;confirmDelete.disabled=false;confirmCancel.disabled=false;confirmDelete.textContent='永久删除';
   }
  }

  function onKeyDown(event){
   if(archiveLayer.hidden)return;
   if(event.key==='Escape'){event.preventDefault();if(confirmLayer.hidden)closeArchiveManager();else closeDeleteConfirm();return;}
   if(event.key!=='Tab')return;
   const scope=confirmLayer.hidden?archivePanel:confirmPanel;
   const focusable=[...scope.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((node)=>!node.disabled&&node.hidden!==true);
   if(focusable.length===0)return;
   const first=focusable[0],last=focusable[focusable.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }

  function suspend(){
   if(!skinActive)return;skinActive=false;dynamics?.dispose();dynamics=null;observer.disconnect();sidebarResize?.disconnect();observedSidebar=null;archiveRequest?.abort();window.removeEventListener('resize',sync);window.removeEventListener('keydown',onKeyDown);
   archiveLayer.hidden=true;confirmLayer.hidden=true;
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}marked.clear();
   for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   for(const node of owned)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  }
  function resume(){
   if(skinActive)return;skinActive=true;document.head.append(css,favicon);for(const node of [scene,circuitFrame,art,brand,archiveLayer])body.append(node);body.setAttribute('data-dsh-lumina-amber','');
   dynamics=window.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base});observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});window.addEventListener('resize',sync);window.addEventListener('keydown',onKeyDown);
  }
  function update(state){
   if(!state){suspend();return;}
   resume();
   const v={...defaults,...state.values},visible=v.quiet!==true&&state.visibility?.schedule!==false;
   body.setAttribute('data-lumina-theme',['light','dark'].includes(v.theme)?v.theme:'auto');
   body.setAttribute('data-lumina-icons',String(v.icons!==false&&v.quiet!==true));body.setAttribute('data-lumina-panels',String(v.panels!==false));
   scene.hidden=!visible||v.scene===false;scene.setAttribute('data-during-chat',String(v.sceneDuringChat===true));
   circuitFrame.hidden=v.quiet===true;
   scene.style.setProperty('--lumina-scene-opacity',String(Math.max(10,Math.min(95,Number(v.sceneStrength)||42))/100));
   art.hidden=!visible||v.artwork!==true;brand.hidden=v.quiet===true;mascot.hidden=!visible||v.mascot===false;
   archiveSlot.hidden=v.archiveManager===false;
   if(archiveSlot.hidden&&!archiveLayer.hidden)closeArchiveManager();
   mascot.style.setProperty('--lumina-mascot-size',Math.max(100,Math.min(240,Number(v.mascotSize)||180))+'px');mascot.setAttribute('data-motion',String(v.motion===true));
   image.src=base+(v.outfit==='field'?'field-portrait.webp':'everyday.webp');art.style.width=Math.max(160,Math.min(400,Number(v.size)||280))+'px';art.style.opacity=String(Math.max(10,Math.min(70,Number(v.opacity)||55))/100);art.style.setProperty('--lumina-art-width',art.style.width);art.style.setProperty('--lumina-art-opacity',art.style.opacity);sync();
   dynamics?.update({values:v,visibility:state.visibility});
  }

  archiveTrigger.addEventListener('click',openArchiveManager);
  archiveClose.addEventListener('click',closeArchiveManager);
  archiveBackdrop.addEventListener('click',closeArchiveManager);
  archiveRefresh.addEventListener('click',loadArchiveSessions);
  confirmCancel.addEventListener('click',closeDeleteConfirm);
  confirmDelete.addEventListener('click',deleteSelectedSession);
  window.addEventListener('keydown',onKeyDown);

  const observer=new MutationObserver(records=>{
   if(queued||disposed||!records.some(record=>!record.target.closest?.('#lumina-sidebar-mascot,#lumina-archive-slot,#lumina-archive-layer,#lumina-scene,#lumina-amber-art,[data-chat-flow]')))return;
   queued=true;queueMicrotask(()=>{queued=false;sync();});
  });
  observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});
  window.addEventListener('resize',sync);

  const definition={protocol:2,skinId:'lumina-amber',title:'流眄 · 琥珀回路',settings:[
   {key:'glassOpacity',type:'range',label:'阅读玻璃填充',defaultValue:92,min:80,max:100,step:1,unit:'%'},
   {key:'glassBlur',type:'range',label:'玻璃模糊',defaultValue:16,min:0,max:24,step:2,unit:'px'},
   {key:'particleCount',type:'select',label:'琥珀微光粒子',defaultValue:'6',options:[{value:'0',label:'关闭'},{value:'6',label:'少量'},{value:'12',label:'轻盈'}]},
   {key:'quiet',type:'boolean',label:'简洁模式（隐藏小人、背景与立绘）',defaultValue:false},
   {key:'theme',type:'select',label:'页面配色',defaultValue:'auto',options:[{value:'auto',label:'跟随 DSH'},{value:'light',label:'银白 · 日间'},{value:'dark',label:'墨灰 · 夜间'}]},
   {key:'outfit',type:'select',label:'流眄衣装（人物、场景与片头）',defaultValue:'everyday',options:[{value:'everyday',label:'常服'},{value:'field',label:'外勤 · 夹克长裤 / 低马尾'}]},
   {key:'motionEdition',type:'select',label:'片头动效版本',defaultValue:'standard',options:[{value:'standard',label:'标准版'},{value:'remotion',label:'Remotion 动效版'}]},
   {key:'mascot',type:'boolean',label:'侧栏小流眄',defaultValue:true},
   {key:'mascotSize',type:'range',label:'小流眄 高度',defaultValue:180,min:100,max:240,step:10,unit:'px',visibleWhen:{key:'mascot',values:[true]}},
   {key:'motion',type:'boolean',label:'角色微动画',defaultValue:true},
   {key:'scene',type:'boolean',label:'主页面 · 观测室背景',defaultValue:true},
   {"key": "layout", "type": "select", "label": "实用布局", "defaultValue": "immersive", "options": [{"value": "immersive", "label": "沉浸观测室"}, {"value": "focus", "label": "专注工作台"}, {"value": "compact", "label": "紧凑维护台"}]},
   {"key": "sceneChoice", "type": "select", "label": "背景场景", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动"}, {"value": "observatory", "label": "观测室微动"}, {"value": "wide", "label": "全幅观测室"}, {"value": "circuit", "label": "琥珀回路"}]},
   {"key": "tone", "type": "select", "label": "背景时段", "defaultValue": "auto", "options": [{"value": "auto", "label": "跟随本地时间"}, {"value": "day", "label": "日间"}, {"value": "dusk", "label": "暮色"}, {"value": "night", "label": "夜间"}]},
   {"key": "mood", "type": "select", "label": "小流眄 精神底态", "defaultValue": "auto", "options": [{"value": "auto", "label": "时间与连续使用"}, {"value": "energetic", "label": "精力充沛"}, {"value": "normal", "label": "平常"}, {"value": "tired", "label": "疲惫"}]},
   {"key": "compute", "type": "select", "label": "运算效果上限", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动 · 缺失时显示未知"}, {"value": "normal", "label": "轻量运算"}, {"value": "high", "label": "超频"}]},
   {key:'progression',type:'boolean',label:'连续使用渐变（支持当前会话覆盖）',defaultValue:false},
   {key:'sceneStrength',type:'range',label:'背景可见度',defaultValue:42,min:10,max:95,step:2,unit:'%',visibleWhen:{key:'scene',values:[true]}},
   {key:'sceneDuringChat',type:'boolean',label:'对话中保留背景（文字区自动衬底）',defaultValue:true},
   {key:'icons',type:'boolean',label:'琥珀回路导航图标',defaultValue:true},
   {key:'panels',type:'boolean',label:'主题面板与输入框',defaultValue:true},
   {key:'archiveManager',type:'boolean',label:'侧栏归档清理入口',defaultValue:true},
   {key:'artwork',type:'boolean',label:'角色陪伴立绘',defaultValue:true},
   {key:'size',type:'range',label:'立绘大小',defaultValue:280,min:160,max:400,step:20,unit:'px',visibleWhen:{key:'artwork',values:[true]}},
   {key:'opacity',type:'range',label:'立绘透明度',defaultValue:55,min:10,max:70,step:2,unit:'%',visibleWhen:{key:'artwork',values:[true]}},
   {key:'schedule',type:'visibility-schedule',label:'人物与背景显示时段',defaultValue:{enabled:false,outside:'visible',ranges:[]}}
  ],apply:update};

  update({values:defaults,visibility:{}});
  mountStandalone(ctx,definition);
  if(typeof fetch==='function')loadArchiveSessions();

  ctx.effect(()=>()=>{
   dynamics?.dispose();disposed=true;observer.disconnect();sidebarResize?.disconnect();window.removeEventListener('resize',sync);archiveRequest?.abort();window.removeEventListener('keydown',onKeyDown);
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}
   marked.clear();for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   for(const node of owned)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  },'lumina complete skin cleanup');
 }
 function apply(ctx){
  // DSH may retain a discoverable client package after its server bundle is disabled.
  // Mount presentation only while this skin's own fixed asset route is actually active.
  if(typeof fetch!=='function'){mountSkin(ctx);return;}
  let cancelled=false;const request=new AbortController();
  ctx.effect(()=>()=>{cancelled=true;request.abort();},'Lumina activation probe cleanup');
  fetch(base+'skin.css',{method:'HEAD',credentials:'same-origin',cache:'no-store',signal:request.signal}).then(r=>{if(r.ok&&!cancelled){try{mountSkin(ctx);registerLuminaSettings(ctx);}finally{mountBoot(ctx);}}}).catch(()=>{});
 }
 return {inject:['layout','slots'],apply};
}});
