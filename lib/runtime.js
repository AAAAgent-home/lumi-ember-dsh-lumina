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
  const write=(key,value)=>{try{win.localStorage.setItem(key,JSON.stringify(value));if(key===settingsKey)win.dispatchEvent(new CustomEvent("lumina:look-persisted"));}catch{}};
  const settingsKey='lumina:session-appearance:v2',modelKeyStorage='lumina:model-visuals:v1';
  const saved=read(settingsKey),models=read(modelKeyStorage),clock=new SessionClock(),presentation=new Presentation();
  const video=make('video','lumina-scene-video',scene);video.muted=true;video.loop=true;video.playsInline=true;video.preload='metadata';video.hidden=true;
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
  make('strong','',panel).textContent='当前会话 · 外观';
  let values={},enabled=true,disposed=false,input=false,signal={key:null},preview=null,previewUntil=0,rendered='',outfit='everyday',lastAnnounced='',fallbackAsset='',fadeTimer=null,inTick=false,settingsOpen=false;
  const selects={};
  function select(key,label,options){const l=make('label','',panel);make('span','',l).textContent=label;const n=make('select','',l);n.setAttribute('data-appearance-key',key);let parent=n;for(const [v,t,group]of options){
    if(!group)parent=n;
    else if(parent===n||parent.label!==group){parent=make('optgroup','',n);parent.label=group;}
    const o=make('option','',parent);o.value=v;o.textContent=t;
   }listen(n,'change',()=>{if(!signal.key)return;saved[signal.key]={...(saved[signal.key]||{}),[key]:n.value};write(settingsKey,saved);tick();});selects[key]=n;}
  select('outfit','衣装',[['inherit','跟随全局'],['everyday','常服'],['field','外勤']]);
  select('motionEdition','动效版本',[['inherit','跟随全局'],['standard','标准版'],['remotion','Remotion 动效版'],...(typeof luminaMedia!=='undefined'&&luminaMedia.intros.length?[['h3','H3 · 场景片头']]:[])]);
  const walls=typeof luminaMedia==='object'?[...luminaMedia.walls,...luminaMedia.stills]:[];
  select('sceneChoice','背景',[['inherit','跟随全局'],['auto','自动'],['observatory','原版观测室'],['wide','全幅观测室'],['circuit','琥珀回路'],...walls.map(w=>['wall-'+w.id,w.label,w.stillOnly?'静景集 01':'动态壁纸'])]);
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
  const wallpaper=typeof createLuminaWallpaper==='function'?createLuminaWallpaper({doc,win,scene,sceneImage,video,base,listen}):null;
  let activeWall=null;
  const signals=global.LuminaSignals.create(ctx,doc,()=>{if(!inTick)tick();});
  const foreground=()=>!doc.hidden&&doc.hasFocus();
  function fade(){curtain.style.opacity='0';win.clearTimeout(fadeTimer);fadeTimer=win.setTimeout(()=>curtain.hidden=true,1250);}
  const failedMascots=new Set();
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
  function tick(){
   if(disposed||inTick)return;inTick=true;
   try{
    const now=performance.now();signal=signals.read();const fg=foreground();
    const times=clock.step({now,key:signal.key,foreground:fg&&enabled,busy:signal.busy,input:input&&fg});input=false;
    const merged={motion:true,outfit:'everyday',compute:'auto',readingVeil:'gradient',...values};
    const local=signal.key?saved[signal.key]||{}:{};
    for(const [k,v]of Object.entries(local))if(v!=='inherit')merged[k]=['motion','progression'].includes(k)?v==='true':v;
    const syncSelect=(n,disabled,value)=>{
      if(n.disabled!==disabled)n.disabled=disabled;
      if(n.value!==value)n.value=value;
    };
    for(const [k,n]of Object.entries(selects))syncSelect(n,!signal.key,local[k]||'inherit');
    if(reset.disabled!==!signal.key)reset.disabled=!signal.key;
    syncSelect(modelSelect,!signal.modelKey,models[signal.modelKey]||'auto');
    if(merged.compute==='auto'&&signal.modelKey&&['normal','high'].includes(models[signal.modelKey]))merged.compute=models[signal.modelKey];
    const desired=evaluate({hour:new Date().getHours(),...times,busy:signal.busy,effort:signal.effort,values:merged});
    if(preview&&now>=previewUntil){preview=null;presentation.reset(signal.key);}
    const result=presentation.step({now,key:signal.key,busy:signal.busy,desired,preview});
    // A directly selected still must release the decoder even mid-turn.
    // Keep timed outfit changes on the original, idle-only schedule.
    const nextWall=walls.find(w=>merged.sceneChoice==='wall-'+w.id)||null;
    if(result.canChangeScene||!rendered||nextWall?.stillOnly||activeWall?.stillOnly){
      if(result.canChangeScene||!rendered)outfit=oneOf(merged.outfit,['everyday','field'],'everyday');
      const quality=nextWall?.stillOnly?(merged.stillQuality==='native'?'native':'lite'):'';
      const key=nextWall?'wall-'+nextWall.id:(desired.scene==='circuit'?'shared':outfit)+'-'+desired.scene;
      const edition=oneOf(merged.motionEdition,['standard','remotion','h3'],'standard');
      const renderKey=[key,edition,quality].join(':');
      if(rendered!==renderKey){
        if(rendered&&!nextWall&&!activeWall&&merged.motion&&!media?.matches){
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
        const poster=base+(quality?'stills/'+quality+'/'+nextWall.id:nextWall?'walls/'+nextWall.id:desired.scene==='circuit'?'circuit':outfit==='everyday'&&desired.scene==='wide'?'wide':key)+'.webp';
        if(sceneImage.getAttribute('src')!==poster)sceneImage.src=poster;
        setAttr(scene,'data-scene',nextWall?key:desired.scene);
        setAttr(scene,'data-motion-edition',edition);
      }
    }
    const animate=enabled&&fg&&merged.motion!==false&&!media?.matches&&(!doc.documentElement?.dataset?.lmMotion||doc.documentElement.dataset.lmMotion==='auto');
    const visiblePet=merged.mascot!==false&&doc.body.getAttribute('data-lumina-sidebar-collapsed')!=='true';
    const inChat=!!doc.querySelector('[data-chat-flow]')||signal.busy;
    setAttr(scene,'data-in-chat',String(inChat));setAttr(scene,'data-tone',result.tone);
    const showScene=enabled&&merged.scene!==false&&(!inChat||merged.sceneDuringChat===true);
    if(scene.hidden!==!showScene)scene.hidden=!showScene;
    if(!activeWall?.stillOnly)wallpaper?.update(activeWall,oneOf(merged.wallpaperMode,['auto','loop','low','still'],'auto'),
      animate&&showScene,merged.motion===false||media?.matches||['reduced','off'].includes(doc.documentElement?.dataset?.lmMotion));
    setAttr(mascot,'data-mood',result.mood);setAttr(mascot,'data-compute',result.compute);setAttr(mascot,'data-animated',String(animate));setAttr(mascot,'data-signal-source',signal.source);setAttr(mascot,'data-outfit',outfit);
    const useHologram=merged.displayRig==='holo';
    fallbackAsset=base+(useHologram?'everyday-mascot-normal':outfit+'-mascot-'+result.mood)+'.webp';
    let next=animate&&visiblePet&&!useHologram?base+outfit+'-mascot-'+result.mood+'-loop.webp':fallbackAsset;
    if(failedMascots.has(next))next=failedMascots.has(fallbackAsset)?null:fallbackAsset;
    if(chibi.hidden!==!next)chibi.hidden=!next;
    if(next&&chibi.getAttribute('src')!==next)chibi.src=next;
    hologram?.update({active:useHologram&&!!next,motion:animate&&visiblePet,compute:result.compute});
    const portrait=doc.getElementById('lumina-portrait');const portraitAsset=base+(outfit==='field'?'field-portrait.webp':'everyday.webp');if(portrait&&portrait.getAttribute('src')!==portraitAsset)portrait.src=portraitAsset;
    const statusText=(signal.known===false?'状态未知 · ':'')+{energetic:'精力充沛',normal:'专注陪伴',tired:'稍作休息'}[result.mood]+(result.compute==='idle'?'':result.compute==='overclock'?' · 超频中':' · 运算中');
    if(status.textContent!==statusText)status.textContent=statusText;
    const diagnosticsText=(signal.source==='host-model'?'宿主模型与思考档位':signal.source==='host-session'?'宿主会话，运算按忙闲':'忙闲回退')+(signal.key?'':' · 无会话身份，设置暂不保存')+' · 会话前台 '+Math.floor(times.minutes)+' 分钟';
    if(diagnostics.textContent!==diagnosticsText)diagnostics.textContent=diagnosticsText;
    setAttr(doc.body,'data-lumina-layout',oneOf(merged.layout,['immersive','focus','compact'],'immersive'));
    setAttr(doc.body,'data-lumina-reading',oneOf(merged.readingVeil,['solid','gradient','open'],'gradient'));
    setAttr(doc.body,'data-lumina-outfit',outfit);
    const announced=JSON.stringify({outfit,edition:rendered.split(':')[1]||'standard',globalOutfit:oneOf(values.outfit,['everyday','field'],'everyday'),globalEdition:oneOf(values.motionEdition,['standard','remotion','h3'],'standard')});
    if(announced!==lastAnnounced){lastAnnounced=announced;try{win.localStorage.setItem('lumina:global-outfit:v1',oneOf(values.outfit,['everyday','field'],'everyday'));win.localStorage.setItem('lumina:global-edition:v1',oneOf(values.motionEdition,['standard','remotion','h3'],'standard'));}catch{}win.dispatchEvent(new CustomEvent('lumina:appearance',{detail:JSON.parse(announced)}));}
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
  const timer=win.setInterval(()=>{if(!doc.hidden&&enabled)tick();},1000);
  return {update(state){values={...state?.values};enabled=!!state&&values.quiet!==true&&state.visibility?.schedule!==false;tick();},tick,placeCompact,
   dispose(){disposed=true;wallpaper?.dispose();hologram?.dispose();signals.dispose();win.clearInterval(timer);win.clearTimeout(fadeTimer);for(const f of listeners)f();video.pause();video.removeAttribute('src');video.load();chibi.removeAttribute('src');stage.before(chibi);for(const n of [video,curtain,atmosphere,stage,status,settingsLayer,trigger,compactTrigger])n.remove();for(const a of ['data-lumina-layout','data-lumina-outfit','data-lumina-reading'])doc.body.removeAttribute(a);}
  };
 }};
})(window);
