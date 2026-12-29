/* Local presentation only: never reads messages, credentials or changes models. */
(function(global){
 'use strict';
 const allowed=(value,values,fallback)=>values.includes(value)?value:fallback;
 function evaluate({hour,minutes=0,busy=false,effort='',values={}}){
  let mood=hour>=7&&hour<11?'energetic':hour>=11&&hour<22?'normal':'tired';
  if(minutes>=50)mood=mood==='energetic'?'normal':'tired';
  if(values.mood&&values.mood!=='auto')mood=allowed(values.mood,['energetic','normal','tired'],'normal');
  const high=['high','xhigh','max','ultra'].includes(String(effort).toLowerCase());
  const ceiling=allowed(values.compute,['auto','normal','high'],'auto');
  const compute=busy?(ceiling==='high'||(ceiling==='auto'&&high)?'overclock':'working'):'idle';
  const tone=values.tone&&values.tone!=='auto'?allowed(values.tone,['day','dusk','night'],'day'):hour>=7&&hour<17?'day':hour>=17&&hour<20?'dusk':'night';
  const scene=values.sceneChoice&&values.sceneChoice!=='auto'?allowed(values.sceneChoice,['observatory','wide','circuit'],'observatory'):values.progression===true?(minutes<20?'observatory':minutes<50?'wide':'circuit'):'observatory';
  return {mood,compute,tone,scene};
 }
 global.LuminaDynamics={evaluate,mount(ctx,{scene,sceneImage,mascot,chibi,base}){
  const doc=scene.ownerDocument||document,win=doc.defaultView||window;
  const make=(tag,cls,parent)=>{const n=doc.createElement(tag);n.className=cls;parent.append(n);return n;};
  const video=make('video','lumina-scene-video',scene);video.muted=true;video.loop=true;video.playsInline=true;video.preload='none';
  const curtain=make('img','lumina-scene-transition',scene);curtain.alt='';curtain.hidden=true;let transitionTimer;
  const atmosphere=make('div','lumina-atmosphere',scene);atmosphere.setAttribute('aria-hidden','true');
  const stage=doc.createElement('div');stage.className='lumina-mascot-stage';chibi.before(stage);stage.append(chibi);
  const monitors=make('div','lumina-monitors',stage);monitors.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++){const n=make('span','lumina-monitor',monitors);n.style.setProperty('--i',i);for(let j=0;j<4;j++)make('i','',n);}
  const hair=make('div','lumina-hair-light',stage);hair.setAttribute('aria-hidden','true');
  const status=make('span','lumina-state-label',mascot);
  const panel=doc.createElement('section');panel.className='lumina-session-panel';panel.setAttribute('aria-label','当前会话外观');
  function attachSettings(){const card=doc.querySelector('[data-skin-customization="lumina-amber"]');if(card&&panel.parentElement!==card)card.append(panel);if(!card&&panel.isConnected)panel.remove();}
  const settingsObserver=new MutationObserver(attachSettings);settingsObserver.observe(doc.body,{childList:true,subtree:true});
  let values={},enabled=true,disposed=false,last=performance.now(),lastInput=Date.now(),activeSince=0,exitAt=0,shownAt=0,shownMood='',shownCompute='',shownScene='',previewUntil=0,previewMood='',renderScene='',currentKey='local',snapshot={},signalSource='busy-only',modelKey='',oldKey='local',uiSource=null;
  const subscriptions=[];
  let modelOverrides={};try{modelOverrides=JSON.parse(win.localStorage.getItem('lumina:model-visuals:v1')||'{}');}catch{}
  const sessions=new Map();
  const read=()=>{try{return JSON.parse(win.localStorage.getItem('lumina:session-appearance:v1')||'{}');}catch{return {};}};
  let saved=read();
  const selectors={};
  function select(key,label,options){const l=make('label','',panel);make('span','',l).textContent=label;const n=make('select','',l);for(const [value,text]of options){const o=make('option','',n);o.value=value;o.textContent=text;}n.addEventListener('change',()=>{const v={...(saved[currentKey]||{}),[key]:n.value};saved[currentKey]=v;try{win.localStorage.setItem('lumina:session-appearance:v1',JSON.stringify(saved));}catch{} tick();});selectors[key]=n;}
  make('strong','',panel).textContent='当前会话 · 外观';
  select('sceneChoice','背景',[['inherit','跟随全局'],['auto','自动'],['observatory','观测室微动'],['wide','全幅观测室'],['circuit','琥珀回路']]);
  select('progression','连续使用渐变',[['inherit','跟随全局'],['true','开启'],['false','关闭']]);
  select('layout','布局',[['inherit','跟随全局'],['immersive','沉浸观测室'],['focus','专注工作台'],['compact','紧凑维护台']]);
  select('mood','精神状态',[['inherit','跟随全局'],['auto','自动'],['energetic','精力充沛'],['normal','平常'],['tired','疲惫']]);
  select('compute','运算表现上限',[['inherit','跟随全局'],['auto','自动读取思考档位'],['normal','轻量运算'],['high','超频']]);
  const ml=make('label','',panel);make('span','',ml).textContent='当前模型 · 视觉上限';const modelSelect=make('select','',ml);
  for(const [v,t]of [['auto','跟随真实思考档位'],['normal','轻量运算'],['high','超频']]){const o=make('option','',modelSelect);o.value=v;o.textContent=t;}
  modelSelect.addEventListener('change',()=>{if(!modelKey)return;modelOverrides[modelKey]=modelSelect.value;try{win.localStorage.setItem('lumina:model-visuals:v1',JSON.stringify(modelOverrides));}catch{}tick();});
  for(const mood of ['energetic','normal','tired']){const b=make('button','lumina-state-preview',panel);b.type='button';b.textContent={energetic:'预览充沛',normal:'预览平常',tired:'预览疲惫超频'}[mood];b.addEventListener('click',()=>{previewMood=mood;previewUntil=Date.now()+10000;tick(true);});}
  const note=make('small','',panel);note.textContent='状态仅为角色演出，不代表硬件负载。';
  attachSettings();
  const resetIdle=()=>{lastInput=Date.now();const s=sessions.get(currentKey);if(s)s.lastInput=lastInput;};
  for(const event of ['pointerdown','keydown','wheel'])doc.addEventListener(event,resetIdle,{passive:true});
  const motion=win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const fade=()=>{curtain.style.opacity='0';win.clearTimeout(transitionTimer);transitionTimer=win.setTimeout(()=>curtain.hidden=true,1250);};
  const fallback=()=>{video.hidden=true;sceneImage.hidden=false;scene.setAttribute('data-video-fallback','true');fade();};
  video.addEventListener('error',fallback);
  function getSignals(){
   // uiSession is optional; inspect only public snapshot fields when supplied by host.
   let running;
   snapshot={};modelKey='';signalSource='busy-only';
   try{const ui=ctx.get?.('uiSession');
    if(ui&&ui!==uiSource){for(const stop of subscriptions.splice(0))stop?.();uiSource=ui;for(const source of [ui.current,ui.sessionStatus])if(source?.subscribe)subscriptions.push(source.subscribe(()=>{last=performance.now();tick();}));}
    const b=ui?.current?.getSnapshot?.();if(b){snapshot={sessionId:b.props?.sessionId||b.key};running=ui.sessionStatus?.getSnapshot?.().get?.(snapshot.sessionId)?.running;const projected=b.keyedHooks?.projection?.('modelSelection')?.getSnapshot?.();const model=projected?.next;if(model){snapshot.reasoningEffort=model.reasoningEffort||'';modelKey=JSON.stringify([model.provider,model.model]);}signalSource='host-projection';}
   }catch{}
   const id=snapshot.sessionId;
   const selected=doc.querySelector('[data-row-key^="session:"][aria-current="page"], [data-row-key^="session:"][data-active="true"], [data-row-key^="session:"][aria-selected="true"]');
   currentKey=typeof id==='string'?id:selected?.getAttribute('data-row-key')||'local';
   const phase=doc.querySelector('[data-phase]')?.getAttribute('data-phase');
   const busy=typeof running==='boolean'?running:['active','settling'].includes(phase);
   const effort=snapshot.reasoningEffort||snapshot.reasoning?.effort||'';
   return {busy,effort};
  }
  function play(){if(disposed||!enabled||scene.hidden||doc.hidden||values.motion===false||motion?.matches||scene.getAttribute('data-in-chat')==='true'&&scene.getAttribute('data-during-chat')!=='true'){video.pause();return;}if(video.getAttribute('src')&&video.hidden!==true)video.play()?.catch(fallback);}
  function tick(force=false){
   if(disposed)return;
   const now=Date.now(),mono=performance.now();let dt=Math.max(0,Math.min(5, (mono-last)/1000));last=mono;
   const {busy,effort}=getSignals();if(oldKey!==currentKey){activeSince=0;exitAt=0;previewUntil=0;oldKey=currentKey;dt=0;}
   let s=sessions.get(currentKey);if(!s){s={seconds:0,lastInput:now};sessions.set(currentKey,s);}
   if(busy)s.lastInput=now;
   if(!busy&&now-s.lastInput>=600000)s.seconds=0;
   else if(!doc.hidden)s.seconds+=dt;
   if(busy){activeSince=activeSince||now;exitAt=0;}else if(activeSince&&!exitAt)exitAt=now+3000;
   const showingBusy=busy||!!(exitAt&&now<exitAt);if(exitAt&&now>=exitAt)activeSince=0;
   const local=saved[currentKey]||{},merged={...values};for(const [k,v]of Object.entries(local))if(v!=='inherit')merged[k]=k==='progression'?v==='true':v;
   if(modelKey&&merged.compute==='auto'&&modelOverrides[modelKey]&&modelOverrides[modelKey]!=='auto')merged.compute=modelOverrides[modelKey];modelSelect.disabled=!modelKey;modelSelect.value=modelOverrides[modelKey]||'auto';
   for(const [k,n]of Object.entries(selectors))n.value=local[k]||'inherit';
   const result=evaluate({hour:new Date().getHours(),minutes:s.seconds/60,busy:showingBusy,effort,values:merged});
   if(previewUntil>now){result.mood=previewMood;result.compute=previewMood==='tired'?'overclock':'working';}
   if(force||!shownMood||now-shownAt>=8000){if(shownMood!==result.mood||shownCompute!==result.compute){shownMood=result.mood;shownCompute=result.compute;shownAt=now;}}
   mascot.setAttribute('data-mood',shownMood);mascot.setAttribute('data-compute',shownCompute);mascot.setAttribute('data-signal-source',signalSource);mascot.setAttribute('data-animated',String(values.motion!==false&&!motion?.matches&&!doc.hidden&&enabled));
   const nextImage=base+'mascot-'+shownMood+'.webp';if(!chibi.getAttribute('data-fallback')&&chibi.getAttribute('src')!==nextImage)chibi.src=nextImage;
   status.textContent={energetic:'精力充沛',normal:'专注陪伴',tired:'稍作休息'}[shownMood]+(shownCompute==='overclock'?' · 超频中':shownCompute==='working'?' · 运算中':'');
   scene.setAttribute('data-tone',result.tone);scene.setAttribute('data-in-chat',String(busy));
   if(!busy||!shownScene)shownScene=result.scene;
   doc.body.setAttribute('data-lumina-layout',allowed(merged.layout,['immersive','focus','compact'],'immersive'));
   scene.setAttribute('data-scene',shownScene);
   if(renderScene!==shownScene){if(renderScene&&values.motion!==false&&!motion?.matches){curtain.src=sceneImage.src;curtain.hidden=false;curtain.style.opacity=String(Math.max(.1,Math.min(.7,(Number(values.sceneStrength)||42)/100)));}renderScene=shownScene;sceneImage.src=base+({observatory:'observatory.webp',wide:'wide.webp',circuit:'circuit.webp'}[shownScene]);video.hidden=false;sceneImage.hidden=false;video.src=base+shownScene+'.mp4';video.poster=sceneImage.src;video.load();if(values.motion===false||motion?.matches)fade();}
   if(!enabled||values.motion===false||motion?.matches){video.pause();video.hidden=true;sceneImage.hidden=false;}else play();

  }
  video.addEventListener('loadeddata',()=>{video.hidden=false;sceneImage.hidden=true;scene.removeAttribute('data-video-fallback');fade();play();});
  const visibility=()=>{last=performance.now();tick();};doc.addEventListener('visibilitychange',visibility);motion?.addEventListener?.('change',visibility);
  chibi.addEventListener('error',()=>{chibi.setAttribute('data-fallback','true');if(!chibi.src.endsWith('/chibi.webp'))chibi.src=base+'chibi.webp';});
  const timer=win.setInterval(tick,1000);
  const result={update(state){enabled=!!state&&state.values?.quiet!==true&&state.visibility?.schedule!==false;values={motion:true,mood:'auto',compute:'auto',tone:'auto',sceneChoice:'auto',layout:'immersive',...state?.values};if(!enabled){video.pause();}tick();},dispose(){disposed=true;settingsObserver.disconnect();win.clearInterval(timer);win.clearTimeout(transitionTimer);for(const stop of subscriptions.splice(0))stop?.();video.pause();video.removeAttribute('src');video.load();for(const event of ['pointerdown','keydown','wheel'])doc.removeEventListener(event,resetIdle);doc.removeEventListener('visibilitychange',visibility);motion?.removeEventListener?.('change',visibility);doc.body.removeAttribute('data-lumina-layout');stage.before(chibi);for(const n of [video,curtain,atmosphere,stage,status,panel])n.remove();},tick};
  return result;
 }};
})(window);
