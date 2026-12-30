/* Constraint brief: reading/input primary; navigation secondary; decorative character tertiary.
   Reuse --lumina-* tokens, 8/12/16 spacing, no new framework or plugin-owned panel rewrites. */
(function(global){
 'use strict';
 const {evaluate,SessionClock,Presentation,oneOf,moods}=global.LuminaState;
 const walls=typeof luminaMedia==='object'?[...luminaMedia.walls,...luminaMedia.stills]:[];
 const findWall=choice=>walls.find(w=>choice==='wall-'+w.id)||null;
 function plate(choice,quality,dress,scene){
  const wall=findWall(choice),outfit=oneOf(dress,['everyday','field'],'everyday');
  const size=wall?.stillOnly?(quality==='native'?'native':'lite'):'';
  const key=wall?'wall-'+wall.id:(scene==='circuit'?'shared':outfit)+'-'+scene;
  const path=wall?(size?'stills/'+size+'/':'walls/')+wall.id:scene==='circuit'?'circuit':outfit==='everyday'&&scene==='wide'?'wide':key;
  return {wall,key,quality:size,path:path+'.webp'};
 }
 const validSession=id=>typeof id==='string'&&!!id&&!['__proto__','constructor','prototype'].includes(id);
 const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 function restoring(ctx,includeActive=false){
  try{
   const sessions=(ctx.get?.('sessions')||ctx.sessions)?.list?.getSnapshot?.();
   if(includeActive){
    const active=Object.values(sessions?.byId||{}).filter(row=>row?.retainedBy?.mainView>0);
    if(active.length===1&&validSession(active[0].id))return active[0].id;
   }
   const workspace=ctx.get?.('uiWorkspace')||ctx.uiWorkspace;
   const selection=workspace?.selection?.getSnapshot?.();
   if(selection?.subagentAddress!==undefined)return;
   const id=selection?.sessionId;
   if(!validSession(id))return;
   if(sessions?.phase==='ready'&&!Object.hasOwn(sessions.byId||{},id))return;
   return id;
  }catch{}
 }
 // Resolve one fixed plate for an inert preload. A host selection can guide
 // a detached image request, but only the bound view can show an override.
 function warm(ctx,base,preload,authorized=false){
  try{
   const stored=JSON.parse(localStorage.getItem('lumina:standalone:v1')||'{}');
   if(!record(stored)||stored.enabled===false&&!authorized)return;
   const v=record(stored.values)?stored.values:{};
   if(v.quiet===true||v.scene===false||v.sceneDuringChat===false)return;
   const saved=JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}');
   const pick=(row,key)=>record(row)&&row[key]&&row[key]!=='inherit'?row[key]:v[key];
   const path=row=>{
    const sceneChoice=pick(row,'sceneChoice');
    return plate(sceneChoice,v.stillQuality,pick(row,'outfit'),evaluate({values:{sceneChoice}}).scene).path;
   };
   const fallback=path(null);
   // A new or unbound view is also a possible destination. Compare actual
   // catalogue files, since different choices can resolve to the same image.
   const differs=()=>record(saved)&&Object.values(saved).some(row=>path(row)!==fallback);
   if(!ctx){
    if(differs())return;
    return {preload:base+fallback};
   }
   const current=ctx?.get?.('uiSession')?.current?.getSnapshot?.();
   const id=current?.props?.sessionId||current?.key||(ctx&&restoring(ctx,true));
   if(!validSession(id)&&differs())return {pending:true,fallback};
   const row=validSession(id)&&record(saved)&&Object.hasOwn(saved,id)?saved[id]:null;
   const target=path(row);
   // A stale startup hint can point to a global-looking session while the
   // actual view restores a private override. It may only guide decoding.
   const pending=(target!==fallback||differs())?id:null;
   if(target===fallback&&preload===base+target)return pending?{pending,fallback}:undefined;
   const asset=new Image();asset.fetchPriority='high';asset.decoding='async';
   asset.src=base+target;
   asset.decode?.().catch(()=>{});
   return {pending,fallback,asset};
  }catch{}
 }
 global.LuminaDynamics={evaluate,warm,mount(ctx,{scene,sceneImage,mascot,chibi,base,first}){
  const doc=scene.ownerDocument||document,win=doc.defaultView||window;
  const make=(tag,cls,parent)=>{const n=doc.createElement(tag);n.className=cls;parent?.append(n);return n;};
  const listeners=[];function listen(target,event,fn,options){target.addEventListener(event,fn,options);listeners.push(()=>target.removeEventListener(event,fn,options));}
  const read=(key)=>{try{const x=JSON.parse(win.localStorage.getItem(key)||'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch{return {};}};
  function write(key,value){
   try{
    const text=JSON.stringify(value);
    win.localStorage.setItem(key,text);
    if(win.localStorage.getItem(key)!==text)return false;
    if(key===settingsKey)win.dispatchEvent(new CustomEvent('lumina:look-persisted'));
    return true;
   }catch{return false;}
  }
  const settingsKey='lumina:session-appearance:v2',modelKeyStorage='lumina:model-visuals:v1';
  const saved=read(settingsKey),models=read(modelKeyStorage),clock=new SessionClock(),presentation=new Presentation();
  const video=make('video','lumina-scene-video');video.muted=true;video.playsInline=true;video.preload='metadata';video.hidden=true;
  const curtain=make('img','lumina-scene-transition',scene);curtain.alt='';curtain.hidden=true;
  const atmosphere=make('div','lumina-atmosphere',scene);atmosphere.setAttribute('aria-hidden','true');
  const stage=make('div','lumina-mascot-stage');chibi.before(stage);stage.append(chibi);
  const hologram=typeof createLuminaHologram==='function'?createLuminaHologram(stage):null;
  const monitors=make('div','lumina-monitors',stage);monitors.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++){const n=make('span','lumina-monitor',monitors);for(let j=0;j<4;j++)make('i','',n);}
  const hair=make('div','lumina-hair-light',stage);hair.setAttribute('aria-hidden','true');
  // Two short highlights confined to the left hair mass of the 512px aligned sprites.
  // Never draw a head/body loop, an external cable silhouette or a generic surrounding glow.
  hair.innerHTML='<svg viewBox="0 0 512 512" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"><g fill="none" stroke="#c8e2ed" stroke-width="1.6" stroke-linecap="round"><path pathLength="100" d="M118 250 Q114 275 117 302"/><path pathLength="100" d="M127 335 Q129 355 136 372"/></g></svg>';
  const status=make('span','lumina-state-label',mascot);
  const panel=make('section','lumina-session-panel');panel.setAttribute('aria-label','当前会话外观');
  let values={},enabled=true,disposed=false,input=false,signal={key:null},preview=null,previewUntil=0,rendered='',outfit='everyday',lastAnnounced='',fallbackAsset='',fadeTimer=null,inTick=false;
  let editing=null,lastShown='',lastSelection='',sessionStatus='';
  let configured=false,settledAt,edition='standard',renderedFor=null;
  const selects={};
  function saveChoice(key,value){
   const id=editing;
   if(!validSession(id)||signals.read().key!==id){tick();return;}
   let all;
   try{all=JSON.parse(win.localStorage.getItem(settingsKey)||'{}');}catch{}
   const previous=record(all)&&Object.hasOwn(all,id)?all[id]:{};
   const next={...previous};
   if(key===null){for(const k of Object.keys(selects))delete next[k];}
   else if(value==='inherit')delete next[key];
   else next[key]=value;
   const hasChoice=Object.keys(next).length>0;
   if(record(all)&&record(previous)){
    if(hasChoice)all[id]=next;else delete all[id];
   }
   if(!record(all)||!record(previous)||!write(settingsKey,all)){
    sessionStatus='未保存 · 请检查本机存储后重试';
   }else{
    if(hasChoice)saved[id]=next;else delete saved[id];
    sessionStatus=key===null?'已恢复跟随全局':'已保存到本机';
   }
   tick();
  }
  function select(key,label,options){const l=make('label','',panel);make('span','',l).textContent=label;const n=make('select','',l);n.setAttribute('data-appearance-key',key);let parent=n;for(const [v,t,group]of options){
    if(!group)parent=n;
    else if(parent===n||parent.label!==group){parent=make('optgroup','',n);parent.label=group;}
    const o=make('option','',parent);o.value=v;o.textContent=t;
   }listen(n,'change',()=>saveChoice(key,n.value));selects[key]=n;}
  const reset=make('button','lm-ap-restore',panel);reset.type='button';reset.textContent='恢复跟随全局';
  listen(reset,'click',()=>{
   preview=null;saveChoice(null);
   if(reset.disabled&&selects.outfit.isConnected)selects.outfit.focus({preventScroll:true});
  });
  select('outfit','衣装',[['inherit','跟随全局'],['everyday','常服'],['field','外勤']]);
  select('sceneChoice','背景',[['inherit','跟随全局'],['auto','自动'],['observatory','原版观测室'],['wide','全幅观测室'],['circuit','琥珀回路'],...walls.map(w=>['wall-'+w.id,w.label,w.stillOnly?'静景集 01':'动态壁纸'])]);
  select('progression','会话前台时长渐变',[['inherit','跟随全局'],['true','开启'],['false','关闭']]);
  select('tone','背景时段',[['inherit','跟随全局'],['auto','本地时间'],['day','日间'],['dusk','暮色'],['night','夜间']]);
  select('readingVeil','阅读底',[['inherit','跟随全局'],['solid','实底'],['gradient','渐变（上浓下淡）'],['open','透明（轻雾）']]);
  select('layout','布局',[['inherit','跟随全局'],['immersive','沉浸观测室'],['focus','专注工作台'],['compact','紧凑维护台']]);
  select('mood','精神底态',[['inherit','跟随全局'],['auto','自动'],['energetic','精力充沛'],['normal','平常'],['tired','疲惫']]);
  select('compute','运算表现上限',[['inherit','跟随全局'],['auto','自动读取'],['normal','轻量运算'],['high','超频']]);
  select('motion','动画',[['inherit','跟随全局'],['true','开启'],['false','静态']]);
  select('motionEdition','会话片头预览版本',[['inherit','跟随全局'],['standard','标准版'],['remotion','Remotion 动效版'],...(typeof luminaMedia!=='undefined'&&luminaMedia.intros.length?[['h3','H3 · 场景片头']]:[])]);
  const previewBoot=make('button','lm-ap-preview-boot',panel);previewBoot.type='button';previewBoot.textContent='按会话衣装预览片头';
  listen(previewBoot,'click',()=>{if(editing&&signals.read().key===editing)win.__luminaGlobalSettings?.preview({outfit,edition});});
  make('small','',panel).textContent='只影响手动预览。启动时始终使用全局衣装与片头版本。';
  const extra=make('details','lm-ap-extra',panel);make('summary','',extra).textContent='角色状态预览与模型设置';
  const ml=make('label','',extra);make('span','',ml).textContent='当前模型 · 视觉上限（跨会话）';const modelSelect=make('select','',ml);
  for(const [v,t]of [['auto','跟随思考档位'],['normal','轻量运算'],['high','超频']]){const o=make('option','',modelSelect);o.value=v;o.textContent=t;}
  listen(modelSelect,'change',()=>{
   if(!signal.modelKey)return;
   const next={...models,[signal.modelKey]:modelSelect.value};
   if(write(modelKeyStorage,next)){Object.assign(models,next);sessionStatus='已保存模型设置';}
   else sessionStatus='模型设置未保存，请检查本机存储';
   tick();
  });
  const grid=make('div','lumina-preview-grid',extra);
  for(const mood of moods)for(const compute of ['idle','working','overclock']){const b=make('button','lumina-state-preview',grid);b.type='button';b.textContent={energetic:'充沛',normal:'平常',tired:'疲惫'}[mood]+' · '+{idle:'空闲',working:'运算',overclock:'超频'}[compute];listen(b,'click',()=>{preview={mood,compute};previewUntil=performance.now()+10000;tick();});}
  const endPreview=make('button','lumina-state-preview',extra);endPreview.type='button';endPreview.textContent='结束预览';listen(endPreview,'click',()=>{preview=null;presentation.reset(signal.key);tick();});
  const note=make('small','',extra);note.textContent='状态预览持续 10 秒，不代表硬件负载或模型能力。恢复会话外观不改变模型设置。';
  const diagnostics=make('small','lumina-signal-note',extra);
  // One native dialog owns both views, focus, Back and Escape.
  const trigger=make('button','lumina-scene-control',mascot);trigger.type='button';trigger.textContent='全局外观';trigger.setAttribute('aria-expanded','false');
  const compactTrigger=make('button','lumina-compact-appearance-trigger',doc.body);compactTrigger.type='button';compactTrigger.setAttribute('aria-label','全局外观');compactTrigger.setAttribute('aria-expanded','false');
 const compactIcon=make('span','lumina-manager-icon',compactTrigger);compactIcon.setAttribute('aria-hidden','true');compactIcon.style.setProperty('--lumina-action-icon',`url("${base}settings.svg")`);
 const compactLabel=make('span','lumina-compact-appearance-label',compactTrigger);compactLabel.textContent='全局外观';
  for(const t of [trigger,compactTrigger]){
   t.setAttribute('aria-haspopup','dialog');t.setAttribute('aria-controls','lumina-settings');t.title='全局外观';
   listen(t,'click',()=>win.__luminaGlobalSettings?.open(t));
  }
  listen(win,'lumina:open-session-appearance',e=>{
   if(e.detail?.from!=='global')return;
   const target=doc.querySelector('#lumina-settings[open] #lm-ap-session-controls');
   if(!target)return;
   tick();
   if(!validSession(signal.key))return;
   editing=signal.key;sessionStatus='';lastShown='';
   target.append(panel);tick();
  });
  listen(win,'lumina:global-appearance',e=>{
   const open=!!e.detail?.open;
   for(const t of [trigger,compactTrigger])t.setAttribute('aria-expanded',String(open));
   editing=null;lastShown='';sessionStatus='';panel.remove();extra.open=false;
   if(preview){preview=null;presentation.reset(signal.key);}
   tick();
  });
  const media=win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const wallpaper=typeof createLuminaWallpaper==='function'?createLuminaWallpaper({doc,win,scene,sceneImage,video,base,listen}):null;
  let activeWall=null;
  const signals=global.LuminaSignals.create(ctx,doc,()=>{if(!inTick)tick();});
  const foreground=()=>!doc.hidden&&doc.hasFocus();
  function fade(){curtain.style.opacity='0';win.clearTimeout(fadeTimer);fadeTimer=win.setTimeout(()=>curtain.hidden=true,1250);}
  const failedMascots=new Set();
  listen(sceneImage,'load',()=>tick());
  listen(chibi,'error',()=>{failedMascots.add(chibi.getAttribute('src'));if(fallbackAsset&&!failedMascots.has(fallbackAsset))chibi.src=fallbackAsset;else{chibi.removeAttribute('src');chibi.hidden=true;}});
  for(const event of ['pointerdown','keydown','wheel'])listen(doc,event,()=>{input=true;},{passive:true});
  listen(win,'lumina:overlay',()=>tick());
  listen(win,'lumina:window-appearance',event=>{
    const id=event.detail?.id;
    if(typeof id!=='string'||['__proto__','constructor','prototype'].includes(id))return;
    const current=read(settingsKey);
    if(Object.hasOwn(current,id))saved[id]=current[id];
    else delete saved[id];
    if(signal.key===id)tick();
  });
  for(const event of ['visibilitychange'])listen(doc,event,()=>tick());
  for(const event of ['focus','blur'])listen(win,event,()=>tick());
  if(media?.addEventListener)listen(media,'change',()=>tick());
  const setAttr=(node,key,value)=>{if(node.getAttribute(key)!==value)node.setAttribute(key,value);};
  function awaitingView(path,now){
   if(!first?.pending||signal.key||!enabled||values.scene===false||path!==first.fallback)return false;
   // DSH restores selection after *both* stores connect. A slow connection
   // does not mean that the selected session has disappeared. The normal
   // signal subscriptions and the foreground tick re-evaluate this guard.
   try{
    const sessions=ctx.get?.('sessions')||ctx.sessions;
    const workspace=ctx.get?.('uiWorkspace')||ctx.uiWorkspace;
    const phases=[sessions?.list?.getSnapshot?.()?.phase,workspace?.workspaces?.list?.getSnapshot?.()?.phase];
    if(phases.some(p=>p==='error'||p==='failed'))return false;
    if(phases.some(p=>p&&p!=='ready')){settledAt=undefined;return true;}
   }catch{}
   if(!restoring(ctx))return false;
   settledAt??=now;
   return now-settledAt<3000;
  }
  function tick(){
   if(!configured||disposed||inTick)return;inTick=true;
   try{
    const now=performance.now();signal=signals.read();const fg=foreground();
    // DSH can highlight the parent row while a side conversation is open.
    // A DOM hint alone cannot authorize reading or editing its private look.
    if(signal.source==='dom-row')signal={...signal,key:null};
    const times=clock.step({now,key:signal.key,foreground:fg&&enabled,busy:signal.busy,input:input&&fg});input=false;
    const merged={motion:true,outfit:'everyday',compute:'auto',readingVeil:'gradient',...values};
    const local=validSession(signal.key)&&record(saved[signal.key])?saved[signal.key]:{};
    const overrides=Object.keys(selects).filter(k=>local[k]&&local[k]!=='inherit');
    for(const k of overrides)merged[k]=['motion','progression'].includes(k)?local[k]==='true':local[k];
    const syncSelect=(n,disabled,value)=>{
      if(n.disabled!==disabled)n.disabled=disabled;
      if(n.value!==value)n.value=value;
    };
    for(const [k,n]of Object.entries(selects))syncSelect(n,!signal.key,local[k]||'inherit');
    const cannotReset=!signal.key||!overrides.length;
    if(reset.disabled!==cannotReset)reset.disabled=cannotReset;
    syncSelect(modelSelect,!signal.modelKey,models[signal.modelKey]||'auto');
    if(merged.compute==='auto'&&signal.modelKey&&['normal','high'].includes(models[signal.modelKey]))merged.compute=models[signal.modelKey];
    const desired=evaluate({hour:new Date().getHours(),...times,busy:signal.busy,effort:signal.effort,values:merged});
    if(preview&&now>=previewUntil){preview=null;presentation.reset(signal.key);}
    const result=presentation.step({now,key:signal.key,busy:signal.busy,desired,preview});
    // A manual selection and a switch of session take effect immediately.
    // Only clock-driven transitions wait for the conversation to go idle.
    outfit=oneOf(merged.outfit,['everyday','field'],'everyday');
    edition=oneOf(merged.motionEdition,['standard','remotion','h3'],'standard');
    const {wall:nextWall,key,quality,path}=plate(merged.sceneChoice,merged.stillQuality,outfit,desired.scene);
    let inChat=!!doc.querySelector('[data-chat-flow]')||signal.busy;
    if(!inChat&&merged.sceneDuringChat===false){
     // Main-view publication can precede the first chat DOM by a full frame.
     try{
      const rows=(ctx.get?.('sessions')||ctx.sessions)?.list?.getSnapshot?.();
      const id=signal.key||restoring(ctx);
      inChat=!!id&&rows?.byId?.[id]?.blank!==true;
     }catch{}
    }
    const waiting=awaitingView(path,now);
    // The selection can arrive after the first tick, before mainView is
    // bound. Use normal host notifications, with no extra polling timer.
    if(waiting&&first.pending===true&&!first.asset&&restoring(ctx)){
      first.asset=warm(ctx,base,null,true)?.asset;
    }
    const showScene=!waiting&&enabled&&merged.scene!==false&&(!inChat||merged.sceneDuringChat===true);
    if(!waiting&&first){
      if(first.asset&&first.asset.getAttribute('src')!==base+path)first.asset.removeAttribute('src');
      first=null;
    }
    const selection=JSON.stringify([signal.key,merged.outfit,merged.sceneChoice,merged.motionEdition]);
    if(!waiting&&(showScene||rendered)&&(result.canChangeScene||!rendered||selection!==lastSelection||nextWall?.stillOnly||activeWall?.stillOnly)){
      lastSelection=selection;
      const switched=!!rendered&&renderedFor!==signal.key;
      renderedFor=signal.key;
      if(switched){
        // Chromium can keep painting the previous bitmap even after src has
        // changed. Never carry an old bitmap or crossfade across identities.
        curtain.hidden=true;curtain.removeAttribute('src');win.clearTimeout(fadeTimer);
        if(sceneImage.getAttribute('src')!==base+path)sceneImage.style.visibility='hidden';
      }
      const renderKey=[key,edition,quality].join(':');
      if(rendered!==renderKey){
        if(rendered&&!switched&&!nextWall&&!activeWall&&merged.motion&&!media?.matches){
          curtain.src=sceneImage.src;curtain.hidden=false;curtain.style.opacity=String((Number(merged.sceneStrength)||42)/100);
          win.requestAnimationFrame?.(fade);
        }else{curtain.hidden=true;}
        rendered=renderKey;
        if(nextWall?.stillOnly){
          wallpaper?.update(nextWall,'still',false,true);
          if(video.parentNode)video.remove();
          video.loop=false;
          setAttr(scene,'data-still-quality',quality);
        }else{
          scene.removeAttribute('data-still-quality');
          if(!video.parentNode){video.loop=true;scene.append(video);}
        }
        activeWall=nextWall;
        scene.removeAttribute('data-poster-error');
        if(nextWall){
          setAttr(scene,'data-lm-wall',nextWall.id);
          scene.style.setProperty('--lm-safe-top',/Electron\//i.test(win.navigator?.userAgent||'')?'68px':'36px');
          scene.style.setProperty('--lm-focus-x',nextWall.x+'%');
          scene.style.setProperty('--lm-focus-y',nextWall.y+'%');
          scene.style.setProperty('--lm-narrow',(nextWall.narrow??nextWall.x)+'%');
        }else scene.removeAttribute('data-lm-wall');
        const poster=base+path;
        if(wallpaper)wallpaper.setPoster(poster);
        else if(sceneImage.getAttribute('src')!==poster)sceneImage.src=poster;
        setAttr(scene,'data-scene',nextWall?key:desired.scene);
        setAttr(scene,'data-motion-edition',edition);
      }
    }
    const animate=enabled&&fg&&merged.motion!==false&&!media?.matches&&(!doc.documentElement?.dataset?.lmMotion||doc.documentElement.dataset.lmMotion==='auto');
    if(sceneImage.style.visibility==='hidden'&&sceneImage.complete&&sceneImage.naturalWidth>0&&sceneImage.currentSrc===sceneImage.src)sceneImage.style.visibility='';
    const posterPending=waiting||showScene&&(sceneImage.complete===false||sceneImage.naturalWidth===0||sceneImage.style.visibility==='hidden');
    const visiblePet=enabled&&merged.mascot!==false&&doc.body.getAttribute('data-lumina-sidebar-collapsed')!=='true';
    setAttr(scene,'data-in-chat',String(inChat));setAttr(scene,'data-tone',result.tone);
    if(scene.hidden!==!showScene)scene.hidden=!showScene;
    if(showScene)wallpaper?.resumePoster();
    if(!activeWall?.stillOnly)wallpaper?.update(activeWall,oneOf(merged.wallpaperMode,['auto','loop','low','still'],'auto'),
      animate&&showScene&&!posterPending,merged.motion===false||media?.matches||['reduced','off'].includes(doc.documentElement?.dataset?.lmMotion));
    setAttr(mascot,'data-mood',result.mood);setAttr(mascot,'data-compute',result.compute);setAttr(mascot,'data-animated',String(animate));setAttr(mascot,'data-signal-source',signal.source);setAttr(mascot,'data-outfit',outfit);
    const useHologram=merged.displayRig==='holo';
    fallbackAsset=base+(useHologram?'everyday-mascot-normal':outfit+'-mascot-'+result.mood)+'.webp';
    let next=animate&&visiblePet&&!useHologram&&!posterPending?base+outfit+'-mascot-'+result.mood+'-loop.webp':fallbackAsset;
    if(failedMascots.has(next))next=failedMascots.has(fallbackAsset)?null:fallbackAsset;
    if(!visiblePet)next=null;
    if(chibi.hidden!==!next)chibi.hidden=!next;
    if(!next&&chibi.getAttribute('src'))chibi.removeAttribute('src');
    if(next&&chibi.getAttribute('src')!==next)chibi.src=next;
    hologram?.update({active:useHologram&&!!next,motion:animate&&visiblePet,compute:result.compute});
    const portrait=doc.getElementById('lumina-portrait');
    if(portrait){
      const portraitAsset=enabled&&merged.artwork===true&&!waiting&&!(showScene&&activeWall)?base+(outfit==='field'?'field-portrait.webp':'everyday.webp'):null;
      if(portraitAsset&&portrait.getAttribute('src')!==portraitAsset)portrait.src=portraitAsset;
      if(!portraitAsset&&portrait.getAttribute('src'))portrait.removeAttribute('src');
    }
    const statusText=(signal.known===false?'状态未知 · ':'')+{energetic:'精力充沛',normal:'专注陪伴',tired:'稍作休息'}[result.mood]+(result.compute==='idle'?'':result.compute==='overclock'?' · 超频中':' · 运算中');
    if(status.textContent!==statusText)status.textContent=statusText;
    const diagnosticsText=(signal.source==='host-model'?'宿主模型与思考档位':signal.source==='host-session'?'宿主会话，运算按忙闲':'忙闲回退')+(signal.key?'':' · 无会话身份，设置暂不保存')+' · 会话前台 '+Math.floor(times.minutes)+' 分钟';
    if(diagnostics.textContent!==diagnosticsText)diagnostics.textContent=diagnosticsText;
    setAttr(doc.body,'data-lumina-layout',oneOf(merged.layout,['immersive','focus','compact'],'immersive'));
    setAttr(doc.body,'data-lumina-reading',oneOf(merged.readingVeil,['solid','gradient','open'],'gradient'));
    setAttr(doc.body,'data-lumina-outfit',outfit);
    const announced=JSON.stringify({outfit,edition,globalOutfit:oneOf(values.outfit,['everyday','field'],'everyday'),globalEdition:oneOf(values.motionEdition,['standard','remotion','h3'],'standard')});
    if(announced!==lastAnnounced){lastAnnounced=announced;try{win.localStorage.setItem('lumina:global-outfit:v1',oneOf(values.outfit,['everyday','field'],'everyday'));win.localStorage.setItem('lumina:global-edition:v1',oneOf(values.motionEdition,['standard','remotion','h3'],'standard'));}catch{}win.dispatchEvent(new CustomEvent('lumina:appearance',{detail:JSON.parse(announced)}));}
    const settings=win.__luminaGlobalSettings;
    if(settings?.isOpen){
     if(editing&&editing!==signal.key)settings.back('会话已切换，请重新选择当前会话外观');
     const active=doc.querySelector('.lm-side [aria-current="page"].lm-side-open');
     const title=active?.closest?.('[data-lm-session-id]')?.dataset.lmSessionId===signal.key?active?.getAttribute('aria-label'):signal.title;
     const state={bound:validSession(signal.key),title:title||'',overrides,outfit,scene:merged.sceneChoice,
      pet:merged.mascot!==false,sessionStatus,hidden:!showScene};
     const mark=JSON.stringify(state);
     if(mark!==lastShown){lastShown=mark;settings.syncSession(state);}
    }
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
  const timer=win.setInterval(()=>{if(!doc.hidden&&enabled)tick();},1000);
  return {update(state){configured=true;values={...state?.values};enabled=!!state&&values.quiet!==true&&state.visibility?.schedule!==false;tick();},tick,placeCompact,
   dispose(){
    disposed=true;first?.asset?.removeAttribute('src');first=null;
    wallpaper?.dispose();hologram?.dispose();signals.dispose();win.clearInterval(timer);win.clearTimeout(fadeTimer);
    for(const f of listeners)f();
    video.pause();video.removeAttribute('src');video.load();chibi.removeAttribute('src');
    sceneImage.removeAttribute('src');sceneImage.style.visibility='';stage.before(chibi);
    for(const n of [video,curtain,atmosphere,stage,status,panel,trigger,compactTrigger])n.remove();
    for(const a of ['data-lumina-layout','data-lumina-outfit','data-lumina-reading'])doc.body.removeAttribute(a);
   }
  };
 }};
})(window);
