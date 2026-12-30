(function(){
const luminaSuiteVersion='0.0.1-beta.4';
const luminaScope=Object.create(null);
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
})(luminaScope);
/* Optional read-only host adapter. Missing identity never becomes a shared session. */
(function(global){
 'use strict';
 global.LuminaSignals={create(ctx,doc,onChange){
  let ui=null,binding=null,stops=[],projectionStop=null,disposed=false;
  let list=null,listStop=null;
  const stop=(f)=>{try{if(typeof f==='function')f();else f?.unsubscribe?.();}catch{}};
  const subscribe=(source)=>{try{return source?.subscribe?.(()=>{if(!disposed)onChange();});}catch{return null;}};
  function release(){for(const f of stops)stop(f);stops=[];stop(projectionStop);projectionStop=null;binding=null;}
  function read(){
   let key=null,effort='',modelKey='',running,source='busy-only',title='';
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
   // The native session row is unmounted when the rail is collapsed. Use
   // the Host's main-view retention, never a cached or merely loaded session.
   let hasMainStore=false;
   try{
    const store=(ctx.get?.('sessions')||ctx.sessions)?.list;
    if(store!==list){stop(listStop);list=store;listStop=subscribe(list);}
    const rows=list?.getSnapshot?.()?.byId;
    if(rows&&typeof rows==='object'){
     hasMainStore=true;
     if(!key){
      const active=Object.values(rows).filter(row=>row?.retainedBy?.mainView>0);
      if(active.length===1&&typeof active[0].id==='string'){
       key=active[0].id;source='host-session';
      }
     }
     if(key&&typeof rows[key]?.title==='string')title=rows[key].title;
    }
   }catch{stop(listStop);listStop=null;list=null;}
   if(!key&&!hasMainStore){const row=doc.querySelector('[data-row-key^="session:"][aria-current="page"], [data-row-key^="session:"][data-active="true"], [data-row-key^="session:"][aria-selected="true"]');const id=row?.getAttribute('data-row-key')?.slice(8);if(id){key=id;source='dom-row';}}
   const phase=doc.querySelector('[data-phase]')?.getAttribute('data-phase');
   return {key,title,modelKey,effort,known:typeof running==='boolean'||typeof phase==='string',busy:typeof running==='boolean'?running:['active','settling'].includes(phase),source};
  }
  return {read,dispose(){disposed=true;release();stop(listStop);listStop=null;list=null;ui=null;}};
 }};
})(luminaScope);
// One explicit catalogue for the asset service, settings and renderer.
// Generated by build.py from media-source.js and the eight approved stills.
const luminaMedia = {
  walls:[
    {id:'observatory', label:'琥珀天文台', x:68, y:2, narrow:72},
    {id:'train', label:'雨幕列车', x:75, y:3, narrow:78},
    {id:'aurora', label:'极光阵列', x:66, y:2, narrow:68},
    {id:'orbit', label:'星环归航', x:74, y:0, narrow:76},
  ],
  stills:[
    {
        "id": "lm-still-glasshouse",
        "label": "温室初晴",
        "number": "01",
        "description": "白蔷薇攀上玻璃穹顶，蓝蝶落在雨后的第一朵花上。",
        "x": 81,
        "y": 5,
        "narrow": 88,
        "stillOnly": true
    },
    {
        "id": "lm-still-aquarium",
        "label": "水母来信",
        "number": "02",
        "description": "隔着一层弧形玻璃，指尖碰到一封缓慢漂来的信。",
        "x": 76,
        "y": 6,
        "narrow": 83,
        "stillOnly": true
    },
    {
        "id": "lm-still-piano",
        "label": "藤花间奏",
        "number": "03",
        "description": "最后一个和弦停在湖面。紫藤垂下来，琴盖接住了晚霞。",
        "x": 77,
        "y": 7,
        "narrow": 84,
        "stillOnly": true
    },
    {
        "id": "lm-still-archives",
        "label": "书页藏秋",
        "number": "04",
        "description": "窗边的银杏落进书里。猫睡熟了，这一页晚些再翻。",
        "x": 77,
        "y": 6,
        "narrow": 84,
        "stillOnly": true
    },
    {
        "id": "lm-still-harbor",
        "label": "风往海边",
        "number": "05",
        "description": "白墙边的风吹起三角梅，她眯着眼找到了远处的灯塔。",
        "x": 71,
        "y": 7,
        "narrow": 76,
        "stillOnly": true
    },
    {
        "id": "lm-still-lanterns",
        "label": "雪落灯街",
        "number": "06",
        "description": "桥下的水还没结冰，掌心已经接住了今冬第一片雪。",
        "x": 78,
        "y": 4,
        "narrow": 85,
        "stillOnly": true
    },
    {
        "id": "lm-still-airmail",
        "label": "云港邮戳",
        "number": "07",
        "description": "开往云上的飞艇刚刚靠岸。给你的信，还带着一点日光。",
        "x": 81,
        "y": 6,
        "narrow": 88,
        "stillOnly": true
    },
    {
        "id": "lm-still-mirror",
        "label": "星坠镜湖",
        "number": "08",
        "description": "一颗流星从山脊上滑过，湖里的那一颗也同时落下。",
        "x": 79,
        "y": 11,
        "narrow": 86,
        "stillOnly": true
    }
],
  intros:['everyday','field'],
};
// One local video per active foreground document. The poster stays mounted
// until decoded playback is confirmed. Stale events cannot restart a prior clip.
function createLuminaWallpaper({doc,win,scene,sceneImage,video,base,listen}){
  let entry=null, mode='auto', path='', generation=0, playing=false, pending=false;
  let allow=false, adaptive=0, badWindows=0, seen=0, dropped=0, lastReport='', attemptTimer, releaseTimer;
  let disposed=false, unavailable=false;
  let poster='', posterTimer, retryDue=false, attempts=0;
  function clearPosterRetry(){
    win.clearTimeout(posterTimer);posterTimer=undefined;retryDue=false;
  }
  // Only the selected catalogue entry can be retried. No cache-busting
  // paths, per-frame work, video preloads or persisted preference edits.
  function setPoster(next){
    if(disposed||(poster===next&&sceneImage.getAttribute('src')===next))return;
    clearPosterRetry();poster=next;attempts=0;
    if(sceneImage.getAttribute('src')!==next)sceneImage.src=next;
  }
  function resumePoster(){
    if(!retryDue||disposed||doc.hidden||scene.hidden)return;
    retryDue=false;
    if(poster&&sceneImage.getAttribute('src')===poster)sceneImage.src=poster;
  }
  function status(value){
    if(lastReport===value&&scene.dataset.wallpaperStatus===value)return;
    lastReport=value;scene.dataset.wallpaperStatus=value;
    const details=doc.querySelector('#lumina-settings [data-lm-wall-state]');
    if(details){
      const labels={original:'原版静态背景',illustration:'静景集 01 · 纯静态',paused:'已暂停，回到前台后继续',starting:'正在加载本机循环',loop:'全动循环',low:'低动态循环',poster:'静态海报',failed:'视频不可用，已切换到海报',missing:'海报不可用，已恢复原版背景'};
      details.textContent=(entry?entry.label+' · ':'')+labels[value]+(adaptive&&value!=='failed'?' · 根据解码性能降级':'');
    }
  }
  function stop(unload=false){
    const active=playing||pending;
    if(active){generation++;playing=pending=false;}
    if(!video.paused)video.pause();
    win.clearTimeout(attemptTimer);
    if(!video.hidden)video.hidden=true;
    if(sceneImage.hidden)sceneImage.hidden=false;
    if(unload){
      win.clearTimeout(releaseTimer);releaseTimer=null;
      if(path){path='';video.removeAttribute('src');video.removeAttribute('poster');video.load();}
    }else if(path&&!releaseTimer){
      releaseTimer=win.setTimeout(()=>{releaseTimer=null;if(!allow&&!disposed)stop(true);},20000);
    }
  }
  function fail(which){
    if(disposed||!entry||!allow||!path||which!==generation)return;
    unavailable=true;stop(true);scene.dataset.videoFallback='true';status('failed');
  }
  function sample(){
    if(mode!=='auto'||!playing||!video.getVideoPlaybackQuality)return;
    const q=video.getVideoPlaybackQuality(),frames=q.totalVideoFrames-seen;
    if(frames<72)return;
    const ratio=(q.droppedVideoFrames-dropped)/frames;
    seen=q.totalVideoFrames;dropped=q.droppedVideoFrames;
    // Ignore a single decoder cold start, resize or focus restoration spike.
    badWindows=ratio>.10?badWindows+1:0;
    if(badWindows>=2){
      adaptive=path.endsWith('-low.mp4')?2:1;
      badWindows=0;
    }
  }
  function update(next,policy,canPlay,still){
    if(disposed)return;
    if(next!==entry||mode!==policy){
      stop(true);generation++;entry=next;mode=policy;lastReport='';unavailable=false;adaptive=badWindows=0;
      scene.removeAttribute('data-video-fallback');
    }
    if(!entry){allow=false;status('original');return;}
    if(entry.stillOnly){
      allow=false;stop(true);status(scene.dataset.posterError?'missing':'illustration');return;
    }
    allow=canPlay&&!still&&mode!=='still'&&!doc.hidden&&!doc.querySelector('.lumina-boot-overlay,.lm-manager,[data-rightbar-fullscreen]');
    if(unavailable){stop(true);status(scene.dataset.posterError?'missing':'failed');return;}
    if(!allow){stop(still||mode==='still');status(still||mode==='still'?'poster':'paused');return;}
    sample();
    if(adaptive>1){stop(true);status('poster');return;}
    const small=mode==='auto'&&(Number(win.navigator?.hardwareConcurrency||8)<4||Number(win.navigator?.deviceMemory||8)<4);
    const variant=adaptive||small||mode==='low'?'low':'loop';
    const nextPath=base+'walls/'+entry.id+'-'+variant+'.mp4';
    win.clearTimeout(releaseTimer);releaseTimer=null;
    if(path!==nextPath){
      stop(true);generation++;seen=dropped=0;
      path=nextPath;video.poster=sceneImage.src;video.muted=true;video.src=path;
    }
    if(playing&&!video.paused){status(variant);return;}
    if(pending)return;
    const own=++generation;
    pending=true;status('starting');
    attemptTimer=win.setTimeout(()=>fail(own),7000);
    const finish=()=>{
      if(own!==generation||!allow||disposed)return;
      win.clearTimeout(attemptTimer);
      const q=video.getVideoPlaybackQuality?.();
      if(q){seen=q.totalVideoFrames;dropped=q.droppedVideoFrames;}
      pending=false;playing=true;video.hidden=false;sceneImage.hidden=true;
      status(variant);
    };
    try{
      const promise=video.play();
      if(promise?.then)promise.then(finish,()=>fail(own));else finish();
    }catch{fail(own);}
  }
  listen(video,'error',()=>{if(video.error)fail(generation);});
  listen(sceneImage,'error',()=>{
    if(disposed||!poster||!sceneImage.complete||sceneImage.naturalWidth||
       sceneImage.getAttribute('src')!==poster||posterTimer!==undefined||retryDue)return;
    stop(true);
    sceneImage.style.visibility='hidden';
    if(attempts<2){
      // A first local asset request can fail while the Desktop transport
      // changes. Try twice, and defer when the document or scene is hidden.
      posterTimer=win.setTimeout(()=>{
        posterTimer=undefined;retryDue=true;resumePoster();
      },attempts++===0?300:900);
      return;
    }
    scene.dataset.posterError='true';unavailable=true;
    const fallback=base+'everyday-observatory.webp';
    if(poster!==fallback)sceneImage.src=fallback;
    status('missing');
  });
  return {update,setPoster,resumePoster,dispose(){
    disposed=true;generation++;clearPosterRetry();stop(true);
  }};
}
// Holographic overlay for the original 512×512 everyday seated sprite.
// Build the four named groups from layers/*.svg using compose.mjs. No external resources.
function createLuminaHologram(stage) {
  const doc = stage.ownerDocument;
  let hud, disposed = false;
  function clear() {
    if (!hud) return;
    hud.remove();
    hud = null;
    delete stage.dataset.lmHolo;
  }
  function update({ active = false, compute = 'idle', motion = true } = {}) {
    if (disposed) return;
    if (!active) { clear(); return; }
    if (!hud) {
      hud = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      hud.setAttribute('viewBox', '0 0 512 512');
      hud.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      hud.setAttribute('aria-hidden', 'true');
      hud.setAttribute('focusable', 'false');
      hud.setAttribute('class', 'lm-holo');
      hud.innerHTML = "<g class=\"lm-holo-panel\" data-holo-panel=\"astrolabe\" fill=\"none\" stroke=\"#aceff2\" stroke-linejoin=\"round\" stroke-linecap=\"round\" stroke-width=\"1.2\"><path class=\"lm-holo-glass\" d=\"M94 208Q91 207 92 212L97 251Q97 256 102 257L205 266Q211 266 210 261L207 224Q207 220 203 219Z\" fill=\"#164c5d\" fill-opacity=\".32\" stroke=\"#83e6ef\" stroke-width=\"2\"/><path d=\"M94 210L203 221Q205 221 205 224M99 251L99 252Q99 254 102 254L204 264\" opacity=\".83\" stroke=\"#dcffff\"/><path d=\"M93 217Q89 207 101 209M207 228Q208 219 199 219M97 249Q96 257 106 257M210 258Q212 267 201 265\" stroke=\"#ffd075\" stroke-width=\"2.8\"/><g transform=\"matrix(.96 .10 .09 .94 143 237)\"><path class=\"lm-holo-subtle\" d=\"M-2 -22A22 22 0 0 0 -3 22M4 22A22 22 0 0 0 21 6M-21 0H21M0 -21V21\" opacity=\".62\"/><path d=\"M-7 -16A17.5 17.5 0 0 0 3 17M4 -17A17.5 17.5 0 0 1 16 6\" stroke=\"#daffff\"/><g class=\"lm-holo-orbit\"><path d=\"M12 -12A17 17 0 0 1 6 16\" stroke=\"#ffd281\" stroke-width=\"1.6\"/><circle r=\"1.8\" cx=\"6\" cy=\"16\" fill=\"#ffdfaa\"/></g><path class=\"lm-holo-glint\" d=\"M0 -13 Q1 -1 12 0 Q1 1 0 13 Q-1 1 -12 0 Q-1 -1 0 -13\" fill=\"#fff2c5\" stroke=\"#ffce70\"/></g><path class=\"lm-holo-subtle\" d=\"M102 218l17 2m-16 2 12 1m-12 2 9 1M179 245l19 2m-19 2 15 2m-14 2 17 2m-17 2 9 1\" stroke-width=\"1.65\"/><path d=\"M170 237l8-7 7 3 6 -6 7 6\" stroke=\"#ffe4b5\" stroke-width=\"1.5\"/><path d=\"M170 237h.1M178 230h.1M185 233h.1M191 227h.1M198 233h.1\" stroke=\"#ffbe60\" stroke-width=\"3.6\"/></g><g class=\"lm-holo-panel\" data-holo-panel=\"phase\" fill=\"none\" stroke=\"#cefbff\" stroke-linejoin=\"round\" stroke-linecap=\"round\" stroke-width=\"1.2\"><path class=\"lm-holo-glass\" d=\"M220 218L352 213Q357 213 357 217L355 257Q355 261 350 261L221 264Q216 264 216 260L215 223Q215 218 220 218Z\" fill=\"#164c5d\" fill-opacity=\".32\" stroke=\"#83e6ef\" stroke-width=\"2\"/><path d=\"M217 226Q216 220 221 220L351 215M218 258Q218 262 222 262L350 259\" opacity=\".82\"/><path d=\"M215 227Q214 217 224 218M357 221Q358 211 347 213M216 256Q215 265 225 264M355 253Q356 262 346 261\" stroke=\"#ffd075\" stroke-width=\"2.8\"/><path class=\"lm-holo-subtle\" d=\"M225 225l21-1m-21 5 16-1m-16 5 10-1M331 251l15-.5m-15 5 13-.5\" stroke-width=\"1.6\"/><g class=\"lm-holo-bars\" stroke=\"#ffd57f\" stroke-width=\"2.3\"><path d=\"M291 229v-2M295 229v-4M299 229v-6M303 229v-3M307 229v-7M311 229v-9M315 229v-5M319 229v-3M323 229v-6M327 229v-2\"/></g><g class=\"lm-holo-wave\"><path d=\"M225 254C245 251 263 225 277 232S298 261 314 246S334 233 349 243\" stroke=\"#8bdee5\" stroke-width=\"1.4\"/><path d=\"M225 251C251 250 252 233 269 238S292 260 312 244S335 246 349 231\" opacity=\".76\"/><path d=\"M225 255C249 254 267 222 281 234S301 262 321 243T349 240\" stroke=\"#c9ffff\" stroke-width=\"2.1\"/><path d=\"M225 242C237 243 243 229 256 234S284 252 304 241S328 247 349 235\" stroke=\"#ffcc76\" stroke-width=\"2.2\"/><path d=\"M225 242C237 243 243 229 256 234S284 252 304 241S328 247 349 235\" stroke=\"#fff9df\" stroke-width=\".85\"/></g><path d=\"M261 254l13-1m0-2 3 2-3 2\" stroke=\"#ffebb8\"/></g><g class=\"lm-holo-panel\" data-holo-panel=\"cell\" fill=\"none\" stroke=\"#b5f5f8\" stroke-linejoin=\"round\" stroke-linecap=\"round\" stroke-width=\"1.25\"><path class=\"lm-holo-glass\" d=\"M369 217L455 205Q460 204 459 210L454 248Q453 253 449 253L368 260Q362 261 362 256L364 223Q364 218 369 217Z\" fill=\"#164c5d\" fill-opacity=\".32\" stroke=\"#83e6ef\" stroke-width=\"2\"/><path d=\"M366 225Q366 219 370 219L454 207M365 253Q364 258 369 258L446 251\" stroke=\"#dcffff\" opacity=\".84\"/><path d=\"M364 226Q362 217 374 216M459 213Q461 204 451 205M362 252Q361 261 371 260M455 245Q454 253 445 254\" stroke=\"#ffd075\" stroke-width=\"2.8\"/><path d=\"M374 225l19 -3m-20 7 12 -2m-13 6 14 -2m-15 20 10-1m-10 4 11-1\" stroke-width=\"1.7\"/><path d=\"M373 238l18 -2m-18 6 12-1\" stroke=\"#ffdc95\" stroke-width=\"1.8\"/><g transform=\"matrix(.98 -.1 -.13 .92 409 226)\"><path d=\"M-9 0l4 -7h9l4 7-4 7h-9Z M4 -7l4 -7h9l4 7-4 7H8\" stroke=\"#d5ffff\"/><path d=\"M17 0l4 -7h9l4 7-4 7h-9Z\" stroke=\"#ffda81\"/></g><g transform=\"rotate(-17 416 242)\"><ellipse cx=\"416\" cy=\"242\" rx=\"28\" ry=\"5.6\" stroke=\"#d7fbfb\"/><path class=\"lm-holo-glint\" d=\"M444 242h.1M405 247h.1M388 242h.1M428 237h.1\" stroke=\"#ffdd88\" stroke-width=\"4.5\"/><path class=\"lm-holo-subtle\" d=\"M401 242h29\" stroke=\"#ffdc94\"/><circle class=\"lm-holo-comet\" cx=\"406\" cy=\"242\" r=\"2.3\" fill=\"#d9ffff\"/></g></g><g class=\"lm-holo-panel\" data-holo-panel=\"cadence\" fill=\"none\" stroke=\"#c6f8fd\" stroke-linejoin=\"round\" stroke-linecap=\"round\" stroke-width=\"1.15\"><path class=\"lm-holo-glass\" d=\"M216 270L366 267Q371 267 370 272L368 296Q367 300 362 300L217 303Q211 303 211 299L210 275Q210 270 216 270Z\" fill=\"#164c5d\" fill-opacity=\".30\" stroke=\"#83e6ef\" stroke-width=\"2\"/><path d=\"M212 278Q212 272 217 272L363 269M213 296Q213 301 218 301L360 298\" opacity=\".83\"/><path d=\"M210 278Q209 270 220 270M370 275Q372 266 361 267M211 295Q210 304 220 303M368 292Q369 301 359 300\" stroke=\"#ffd075\" stroke-width=\"2.8\"/><g transform=\"matrix(1 -.02 0 1 222 276)\"><path d=\"M0 2h.1M5 2h.1M10 2h.1\" stroke-width=\"3.1\" stroke=\"#ffdc87\"/><path class=\"lm-holo-bars\" d=\"M0 18v-5M4 18V9M8 18V7M12 18v-7M16 18v-4M126 18v-4M130 18V9M134 18v-6M138 18v-5\" stroke-width=\"2.6\"/><path class=\"lm-holo-subtle\" opacity=\".46\" d=\"M24 3h96M24 8h96M24 13h96M24 18h96M26 0v16M38 0v16M50 0v16M62 0v16M74 0v16M86 0v16M98 0v16M110 0v16\"/><path d=\"M25 12h9m2 -4h8m3 4h9m2 -8h12m4 0h7m4 8h7m4 -4h9m4 -5h10\" stroke=\"#ffce71\" stroke-width=\"3\" opacity=\".92\"/><path d=\"M25 17q6-2 12 1t12 0t12 0t12 0t12 0t12 0t12 0t10 0\" stroke=\"#d8ffff\" stroke-width=\"1.6\"/><path class=\"lm-holo-cursor\" d=\"M24 0v16m-1 -16h2l-1 2Z\" stroke=\"#f9ffff\" stroke-width=\"1.9\"/><path d=\"M127 3h11\" stroke=\"#ffcf7d\" stroke-width=\"2\"/></g></g>";
      stage.append(hud);
      stage.dataset.lmHolo = 'on';
    }
    const status = compute === 'overclock' ? 'overclock' :
      compute === 'working' || compute === 'normal' ? 'working' : 'idle';
    const movement = motion === true || motion === 'auto' ? 'on' : 'still';
    if (hud.dataset.compute !== status) hud.dataset.compute = status;
    if (hud.dataset.motion !== movement) hud.dataset.motion = movement;
  }
  return { update, dispose() { clear(); disposed = true; } };
}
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
})(luminaScope);
const luminaAssetBase='/skin-assets/lumina-amber/';
// A successful HEAD says the bundle is active. Desktop can still replace its
// transport before either stylesheet finishes. Keep native controls usable
// until a same-origin stylesheet has actually loaded. Only retry this read.
async function loadLuminaSheet(file,signal){
 const href=luminaAssetBase+file;
 for(const [attempt,delay]of [0,260,900].entries()){
  if(signal.aborted)return null;
  if(delay)await new Promise(done=>{
   const timer=setTimeout(finish,delay);
   function finish(){clearTimeout(timer);signal.removeEventListener('abort',finish);done();}
   signal.addEventListener('abort',finish,{once:true});
  });
  if(signal.aborted)return null;
  const link=document.createElement('link');
  // A removed <link> can still own a pending Chromium request. A bounded
  // retry key avoids joining that request again. The path stays allowlisted.
  link.rel='stylesheet';link.fetchPriority='high';
  link.href=attempt?href+'?retry='+attempt:href;
  if(file==='skin.css')link.media='not all';
  const loaded=await new Promise(resolve=>{
   const stop=()=>finish(false);
   const timer=setTimeout(stop,attempt===0?1800:4000);
   function finish(ok){
    clearTimeout(timer);link.onload=link.onerror=null;
    signal.removeEventListener('abort',stop);
    if(!ok)link.remove();
    resolve(ok);
   }
   link.onload=()=>{
    let valid=!!link.sheet;
    // A proxy can return an empty success. An opaque Desktop origin can
    // allow application of a stylesheet without exposing its rules to JS.
    try{valid=valid&&link.sheet.cssRules.length>0;}catch{}
    finish(valid);
   };
   link.onerror=stop;
   signal.addEventListener('abort',stop,{once:true});
   document.head.append(link);
  });
  if(loaded){
   if(!signal.aborted)return link;
   link.remove();return null;
  }
 }
 return null;
}
function probeLuminaSkin(signal){
 return boundedLuminaRead(signal,2000,async scoped=>{
  try{return await fetch(luminaAssetBase+'skin.css',{method:'HEAD',credentials:'same-origin',cache:'no-store',signal:scoped});}
  catch{return null;}
 });
}
async function readLuminaStartSettings(signal){
 // This versioned same-origin call is read-only. Its result never authorizes
 // a mount. The independent activation probe must also succeed.
 try{
  const response=await fetch('/api/dsh/lumina-suite',{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json','X-Lumina-Suite':luminaSuiteVersion},body:JSON.stringify({op:'settings',args:{}}),signal});
  if(!response.ok)return null;
  const data=await response.json(),state=data?.ok&&data.result;
  if(typeof state?.modules?.appearance!=='boolean'||!state.active||!Number.isSafeInteger(state.revision))return null;
  return state;
 }catch{return null;}
}
function boundedLuminaRead(signal,limit,readOnce){
 // Desktop can leave a fetch pending during a transport change. Each read
 // has its own abort signal and deadline. A timeout never grants activation.
 if(signal.aborted)return Promise.resolve(null);
 const read=new AbortController();
 let cancel;
 const expired=new Promise(resolve=>{cancel=()=>{read.abort();resolve(null);};});
 const timer=setTimeout(cancel,limit);
 signal.addEventListener('abort',cancel,{once:true});
 return Promise.race([readOnce(read.signal),expired]).finally(()=>{
  clearTimeout(timer);signal.removeEventListener('abort',cancel);
 });
}
// The loader evaluates the client before it starts connecting the workspace.
// Queue the read-only guard and inert, same-origin asset hints in the same task.
// Waiting for the JS callback misses the host's early network window. Nothing
// here applies CSS, displays an image or authorizes a session.
function prepareLuminaSkin(){
 const controller=new AbortController(),hints=[];
 let channel;
 const start={controller,probe:probeLuminaSkin(controller.signal),release(){
  channel?.close();channel=null;
  for(const link of hints.splice(0))link.remove();
 }};
 // Invalidate an in-flight snapshot if an existing window changes a preset
 // before the normal settings subscription can take over.
 if(typeof BroadcastChannel==='function'){
  try{
   channel=new BroadcastChannel('lumina-suite-v1');
   channel.onmessage=e=>{if(e.data?.type==='settings')start.invalid=true;};
  }catch{}
 }
 start.settings=boundedLuminaRead(controller.signal,1500,readLuminaStartSettings);
 function hint(as,href){
  const link=document.createElement('link');
  link.rel='preload';link.as=as;link.fetchPriority='high';link.href=href;
  document.head.append(link);hints.push(link);
 }
 if(document.head){
  // Both links remain inert until the host probe and each stylesheet
  // have succeeded. Avoid a second Desktop transport round trip at mount.
  hint('style',luminaAssetBase+'suite.css');
  hint('style',luminaAssetBase+'skin.css');
  const asset=luminaScope.LuminaDynamics?.warm(null,luminaAssetBase);
  if(asset?.preload){hint('image',asset.preload);start.plate=asset.preload;}
 }
 // An evaluated but unused module must not keep a stale activation or image.
 start.timer=setTimeout(()=>{
  if(start.claimed)return;
  controller.abort();start.release();
 },3000);
 return start;
}
let luminaStart=typeof fetch==='function'?prepareLuminaSkin():null;
window.__ModuleLoader__.load({id:'@lumi-ember/dsh-lumina',factory:(require=()=>null)=>{
 const base=luminaAssetBase;
 const archiveEndpoint='/api/dsh/lumina-archive';
// Shared by Desktop and the sandboxed workspace. All labels are plain text.
// snap contains only public, per-window ids. No host key is exposed to this UI.
function createLuminaWindowHub({send,canCreate,create,compact,hasSession}){
  const paths={
    compact:'M4 4h16v16H4zM4 9h16M8 13h8M8 16h5',
    tile:'M4 4h7v16H4zM14 4h6v16h-6z',
    cascade:'M4 13H2V3h13v2M9 9h12v12H9zM6 16V6h12',
    focus:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M8 12h8m-4-4v8',
    minimize:'M5 17h14',close:'M6 6l12 12M6 18 18 6',
    create:'M12 5v14M5 12h14',windows:'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M10 9v11',
  };
  function svg(key){
    const ns='http://www.w3.org/2000/svg';
    const icon=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
    p.setAttribute('d',paths[key]);icon.append(p);return icon;
  }
  const el=(tag,parent,text,cls)=>{
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text)n.textContent=text;
    parent?.append(n);return n;
  };
  function button(parent,code,name,label,action){
    const b=el('button',parent);
    b.type='button';b.dataset.windowAction=code;b.title=name;b.setAttribute('aria-label',name);
    b.append(svg(code));if(label)b.append(label);
    b.onclick=e=>{if(e.isTrusted&&!b.disabled)action(b);};
    return b;
  }
  const dialog=el('dialog',document.body,null,'lm-window-hub');
  dialog.setAttribute('aria-label','窗口管理');
  const top=el('div',dialog,null,'lm-wh-top');
  top.append(svg('windows'));const heading=el('h2',top,'窗口管理');heading.tabIndex=-1;
  const count=el('span',top,'','lm-wh-count');
  button(top,'close','关闭窗口管理','',()=>dialog.close());
  const tool=el('div',dialog,null,'lm-wh-tool');
  const launch=async(light=false)=>{
    if(!canCreate()||creating||state?.items.length>=6)return;
    const current=epoch;
    creating=true;draw();
    tell(light?'正在打开当前会话…':'正在打开空白工作区…');
    try{
      await (light?compact():create());
      if(current===epoch&&dialog.open)dialog.close();
    }catch(e){if(current===epoch)tell(e?.message||'请重试。');}
    finally{creating=false;draw();}
  };
  const add=button(tool,'create','新建工作区窗口','新建窗口',()=>launch());
  add.setAttribute('aria-keyshortcuts','Control+Shift+N');
  const light=compact&&button(tool,'compact','用轻量窗口打开当前会话','轻量打开',()=>launch(true));
  const tile=button(tool,'tile','平铺工作区窗口','平铺',()=>place('tile'));
  const cascade=button(tool,'cascade','层叠工作区窗口','层叠',()=>place('cascade'));
  const body=el('div',dialog,null,'lm-wh-body');
  const footer=el('p',dialog);footer.setAttribute('role','status');
  const statusDefault='关闭窗口会保留运行中的任务。平铺和层叠仅调整工作区窗口。';
  const tell=text=>{footer.textContent=text||statusDefault;};
  let state,rev=-1,anchor,epoch=0,creating=false;
  const slots=new Map();
  async function place(action,target){
    const n=epoch;
    try{
      const out=await send(action,target);
      if(n!==epoch||!dialog.open)return;
      if(out)update(out);
      if(['tile','cascade','focus'].includes(action)||state?.current===target&&target)dialog.close();
      else if(action==='close')tell('已请求关闭。有未发送的草稿时，请在对应窗口确认。');
      else if(action!=='refresh')tell();
    }catch(e){if(n===epoch)tell(e?.message||'请刷新窗口列表后重试。');}
  }
  function draw(){
    if(!dialog.open)return;
    const items=state?.items||[],number=items.filter(v=>v.workspace).length;
    count.textContent=state?items.length+' / 6':'…';
    add.disabled=creating||!canCreate()||items.length>=6;
    add.title=!canCreate()?'已暂停新建窗口，请检查多窗口开关和主窗连接':items.length>=6?'请先关闭一个窗口':'新建工作区窗口 · Ctrl + Shift + N';
    if(light){
      const selected=hasSession?.();
      light.disabled=add.disabled||!selected;
      light.title=selected?'用轻量窗口打开当前会话':'请先在主窗打开一条普通会话';
      dialog.dataset.lite=selected?'ready':'empty';
    }
    tile.disabled=cascade.disabled=number<2;
    // Never replace a live button between focus and activation. In particular,
    // UI Automation can wake an inactive window on the first press.
    const ids=new Set(items.map(v=>v.id));
    for(const [id,slot]of slots)if(!ids.has(id)){
      if(slot.row.contains(document.activeElement))heading.focus({preventScroll:true});
      slot.row.remove();slots.delete(id);
    }
    const blank=body.querySelector('.lm-wh-blank');
    if(!items.length){
      const empty=blank||el('div',body,null,'lm-wh-blank');
      if(!blank){
        el('strong',empty,'正在读取窗口…');
        el('p',empty,light?'新建窗口后可选择项目或会话。轻量窗口会直接打开主窗当前会话。':'打开空白工作区，再选项目或会话。主窗会停留在原处。');
      }
      empty.firstElementChild.textContent=state?'还没有独立窗口':'正在读取窗口…';
      return;
    }
    blank?.remove();
    for(const v of items){
      const current=state.current===v.id;
      let slot=slots.get(v.id);
      if(!slot){
        const row=el('div',body,null,'lm-wh-item');row.dataset.windowId=v.id;
        row.setAttribute('role','group');
        el('span',row,String(v.no).padStart(2,'0'),'lm-wh-no');
        const info=el('div',row,null,'lm-wh-info');
        const name=el('strong',info);name.dir='auto';
        const meta=el('span',info);
        slot={row,name,meta};
        for(const action of ['focus','minimize','close']){
          slot[action]=button(row,action,'','',()=>place(action,v.id));
        }
        slots.set(v.id,slot);
      }
      const {row,name,meta}=slot;
      if(name.title!==v.label){
        name.textContent=name.title=v.label;
        row.setAttribute('aria-label','窗口 '+v.no+' '+v.label);
      }
      row.dataset.self=String(current);row.dataset.live=String(!!v.running);
      const text=[current?'本窗口':v.workspace?'工作区':'轻量',v.minimized?'已最小化':v.focused?'前台':'',
        v.approval?'等待审批':v.running?'执行中':'',v.draft?'有草稿':''].filter(Boolean).join(' · ');
      if(meta.textContent!==text)meta.textContent=text;
      for(const [action,title]of [['focus',v.minimized?'还原':'定位'],['minimize','最小化'],['close','关闭']]){
        const b=slot[action],label=title+'窗口 '+v.no;
        if(b.title!==label){b.title=label;b.setAttribute('aria-label',label);}
        const disabled=action==='minimize'&&v.minimized||action==='focus'&&current;
        if(disabled&&b===document.activeElement)heading.focus({preventScroll:true});
        if(b.disabled!==disabled)b.disabled=disabled;
      }
    }
  }
  function update(next){
    if(!next||!Array.isArray(next.items)||next.version<rev)return;
    if(state&&rev===next.version&&state.items.length===next.items.length)return;
    state=next;rev=next.version;draw();
  }
  function show(){
    if(dialog.open)return;
    ++epoch;anchor=document.activeElement;dialog.showModal();tell();draw();
    heading.focus({preventScroll:true});
    void place('refresh');
  }
  dialog.onclose=()=>{++epoch;if(anchor?.isConnected)anchor.focus({preventScroll:true});anchor=null;};
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  };
  return {show,hide(){if(dialog.open)dialog.close();},update,draw,tell,refresh(){if(dialog.open)void place('refresh');},get visible(){return dialog.open;},
    dispose(){++epoch;dialog.remove();}};
}
// When only the mascot is on, use the native pane without mounting skin styles,
// changing the host theme or scheduling any wallpaper work.
function createLuminaPet(ctx,base){
  const node=document.createElement('div'),img=document.createElement('img');
  node.className='lm-pet';node.setAttribute('aria-hidden','true');
  img.alt='';img.draggable=false;node.append(img);
  const hologram=createLuminaHologram(node);
  let values={},pane,frame,disposed=false;
  const events=new AbortController(),signal=events.signal;
  const reduce=window.matchMedia('(prefers-reduced-motion:reduce)');
  const queue=()=>{if(!disposed&&!frame)frame=requestAnimationFrame(render);};
  const signals=luminaScope.LuminaSignals.create(ctx,document,queue);
  const resize=new ResizeObserver(queue);
  const observer=new MutationObserver(()=>{
    if(!node.isConnected||pane!==node.parentElement)queue();
  });
  function render(){
    frame=0;if(disposed)return;
    const host=document.querySelector('[data-slot="sidebar"] > :first-child');
    if(pane!==host){
      resize.disconnect();pane=host;
      if(!host){node.remove();return;}
      resize.observe(pane);
    }
    if(!pane)return;
    if(node.parentNode!==pane){
      const anchor=pane.querySelector(':scope > [class*="logoRow"], :scope > [class*="topStrip"]');
      if(anchor)anchor.after(node);else pane.prepend(node);
    }
    const hidden=pane.clientWidth<160||values.quiet;
    node.hidden=!!hidden;
    node.style.setProperty('--lm-pet-height',Math.min(240,Math.max(100,Number(values.mascotSize)||180))+'px');
    const current=signals.read();
    const r=luminaScope.LuminaState.evaluate({hour:new Date().getHours(),busy:current.busy,effort:current.effort,values});
    const holo=values.displayRig==='holo';
    const motion=!hidden&&values.motion!==false&&!reduce.matches&&!document.hidden&&document.hasFocus();
    const asset=base+(holo?'everyday-mascot-normal':(values.outfit==='field'?'field':'everyday')+'-mascot-'+r.mood+(motion?'-loop':''))+'.webp';
    if(asset!==img.getAttribute('src'))img.src=asset;
    hologram.update({active:holo,compute:r.compute,motion});
  }
  for(const type of ['focus','blur'])window.addEventListener(type,queue,{signal});
  document.addEventListener('visibilitychange',queue,{signal});
  reduce.addEventListener('change',queue,{signal});
  img.addEventListener('error',()=>{if(!img.src.endsWith('everyday-mascot-normal.webp'))img.src=base+'everyday-mascot-normal.webp';},{signal});
  observer.observe(document.body,{childList:true,subtree:true});
  return {
    update(next){values=next;queue();},
    dispose(){
      disposed=true;events.abort();cancelAnimationFrame(frame);
      resize.disconnect();observer.disconnect();signals.dispose();hologram.dispose();
      img.removeAttribute('src');node.remove();
    }
  };
}
/*
 * 流眄会话管理器。首层为检索结果和可见对话，次层为项目、分区和标签，时间与覆盖状态作为辅助。
 * 预览只读，主操作为打开当前会话（已归档时为恢复）。批量操作只接受显式勾选的 ID。
 * 复用 --lumina-{paper,ink,muted,border,accent,danger}，间距 4/8/12/16/24，字号 12/14/18。
 * 插件构建时将此函数拼入客户端。所有数据由 owner 连接提供，不访问主机文件系统。
 */
function createLuminaManager(api) {
  const views = [['all', '全部'], ['active', '未归档'], ['archived', '已归档']];
  const limit = 40;
  const emptyFilters = () => ({
    view: 'all', projectId: '', includeDescendants: true, sectionId: '', tags: [],
    query: '', includeTools: false, offset: 0, limit,
  });
  const picked = new Map();
  let filters = emptyFilters();
  let data = {sessions: [], workspaces: [], sections: [], tags: [], total: 0, next: null};
  let current = null, layer, refs, previousFocus, searchTimer, popover, anchor;
  let listSerial = 0, previewSerial = 0, reviewSerial = 0, lifecycle = 0;
  let listRequest,previewRequest;
  let previewObserver,highlightQuery,highlightPattern;
  const choiceKeys=new WeakMap();
  let pending = false, disposed = false;
  const narrow = () => window.matchMedia('(max-width: 760px)').matches;
  const titleOf = row => row.title?.trim() && row.title.trim()!==row.id ?
    row.title.trim() : '未命名会话 · '+row.id.slice(-6);
  const glyphs={
    copy:'M8 11a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3zM4 16V6a3 3 0 0 1 3-3h9',
    tags:'M3 5a2 2 0 0 1 2-2h7l9 9-9 9-9-9ZM8 8h.01',
    section:'M4 5a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v4M4 5v13a2 2 0 0 0 2 2h6m2-4h7m-3-3 3 3-3 3',
    move:'M3 9V6a2 2 0 0 1 2-2h5l2.5 3h6.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9h18',
    fork:'M6 8v8m0-4c7 0 12 0 12-4M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    window:'M8 3h13v13H8zM3 8v13h13m-1-8V6m-3 3.5h6',
    archive:'M3 4h18v5H3zM5 9v11h14V9m-9 5h4',
    delete:'M3 6h18M9 6V3h6v3m-9 0 1 14h10l1-14m-8 4v6m4-6v6',
    orbit:'M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM2.5 18.5C.3 15 18.5 2 21.5 5.5 24 9 5.5 22 2.5 18.5ZM12 10v4m-2-2h4',
  };
  const fieldLabels = {title: '标题', user: '提问', assistant: '回复', tags: '标签', tool: '工具'};
  const dateFormat = new Intl.DateTimeFormat('zh-CN', {year: 'numeric', month: '2-digit', day: '2-digit'});
  const clockFormat = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const dateOf = value => {
    if (value == null || value === '') return '';
    const d = new Date(value);
    if(!Number.isFinite(d.getTime()))return '';
    const today=new Date();
    if(d.toDateString()===today.toDateString())return clockFormat.format(d);
    today.setDate(today.getDate()-1);
    return d.toDateString()===today.toDateString()?'昨天':dateFormat.format(d);
  };
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(label, click, cls = '') {
    const el = node('button', 'lm-button ' + cls, label);
    el.type = 'button';
    el.addEventListener('click', click);
    return el;
  }
  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS(svg.namespaceURI, 'path');
    stroke.setAttribute('d', path);
    svg.append(stroke);
    return svg;
  }
  function iconButton(label, path, click) {
    const el = button('', click, 'lm-icon');
    el.append(icon(path));
    el.title = label;
    el.setAttribute('aria-label', label);
    return el;
  }
  function checkbox(label, changed) {
    const wrap = node('label', 'lm-check');
    const input = node('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => changed(input.checked));
    wrap.append(input, node('span', '', label));
    return {wrap, input};
  }
  function selector(label, changed) {
    const el = node('select', 'lm-selector');
    el.setAttribute('aria-label', label);
    el.addEventListener('change', () => changed(el.value));
    return el;
  }
  function choices(el, all, items, value) {
    const option = (id, name, hint) => {
      const opt = node('option', '', name);
      opt.value = id;
      if (hint) opt.title = hint;
      return opt;
    };
    const missing=value && !items.some(([id]) => id === value) ? value : '';
    const key=JSON.stringify([items,missing]);
    if (choiceKeys.get(el)!==key) {
      el.replaceChildren(option('', all), ...items.map(item => option(...item)));
      if (missing) el.append(option(value, '已失效 · ' + value));
      choiceKeys.set(el,key);
    }
    el.value = value;
    el.title = el.selectedOptions[0]?.title || el.selectedOptions[0]?.textContent || all;
  }
  function highlight(el, raw, query=filters.query.trim()) {
    const text = String(raw ?? '');
    if (!query) { el.textContent = text; return; }
    // 只生成文本节点，正文、命中片段和标题中的标记都不执行。
    if (highlightQuery!==query) {
      highlightQuery=query;
      highlightPattern=new RegExp(query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'giu');
    }
    let start = 0, count = 0;
    for (const match of text.matchAll(highlightPattern)) {
      if (++count > 100) break;
      el.append(text.slice(start, match.index), node('mark', '', match[0]));
      start = match.index + match[0].length;
    }
    el.append(text.slice(start));
  }
  function notice(message, warning = false) {
    if (!layer) return;
    refs.notice.textContent = message || '';
    refs.notice.hidden = !message;
    refs.notice.classList.toggle('lm-warning', warning);
  }
  function errorText(e) { return String(e?.message || e || '未知错误'); }
  function closePopover(restore = false) {
    if (!popover) return;
    popover.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restore && anchor.isConnected) anchor.focus();
    anchor = popover = null;
  }
  function togglePopover(target, name, render) {
    if (target === anchor) return closePopover(true);
    closePopover();
    anchor = target;
    anchor.setAttribute('aria-expanded', 'true');
    popover = node('div', 'lm-popover');
    popover.setAttribute('role', 'group');
    popover.setAttribute('aria-label', name);
    render(popover);
    layer.append(popover);
    const box = target.getBoundingClientRect();
    const width = popover.offsetWidth, height = popover.offsetHeight;
    popover.style.left = Math.max(8, Math.min(box.left, innerWidth - width - 8)) + 'px';
    popover.style.top = Math.max(8, Math.min(
      box.bottom + 4 + height > innerHeight - 8 ? box.top - height - 4 : box.bottom + 4,
      innerHeight - height - 8,
    )) + 'px';
    popover.querySelector('button:not(:disabled),input')?.focus();
  }
  function tagPicker() {
    togglePopover(refs.tags, '按标签筛选', menu => {
      const checked = new Set(filters.tags);
      menu.append(node('strong', '', '包含任一标签'));
      const list = node('div', 'lm-options');
      for (const tag of new Set([...data.tags, ...filters.tags])) {
        const c = checkbox(tag, value => value ? checked.add(tag) : checked.delete(tag));
        c.input.checked = checked.has(tag);
        list.append(c.wrap);
      }
      if (!list.children.length) list.append(node('p', 'lm-muted', '在会话预览中点“标签”即可添加。'));
      const actions = node('div', 'lm-group');
      actions.append(
        button('清空', () => { closePopover(true); update({tags: []}); }),
        button('应用', () => { closePopover(true); update({tags: [...checked]}); }, 'lm-primary'),
      );
      menu.append(list, actions);
    });
  }
  function renderControls() {
    for (const [key, tab] of refs.views) tab.setAttribute('aria-pressed', String(filters.view === key));
    if (refs.query.value !== filters.query) refs.query.value = filters.query;
    refs.tools.input.checked = filters.includeTools;
    refs.descendants.input.checked = filters.includeDescendants;
    refs.descendants.input.disabled = !filters.projectId;
    const normal = path => String(path || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const workspaces = data.workspaces.map(w => ({...w, key: normal(w.path)}));
    workspaces.sort((a, b) => a.key.localeCompare(b.key));
    const paths=new Set(workspaces.map(w=>w.key));
    choices(refs.project, '全部项目', workspaces.map(w => {
      let depth=0;
      for (let end=w.key.lastIndexOf('/');end>0;end=w.key.lastIndexOf('/',end-1)) {
        if (paths.has(w.key.slice(0,end))) ++depth;
      }
      return [w.id, '\u00a0\u00a0'.repeat(Math.min(depth, 8)) + (depth ? '↳ ' : '') +
        (w.title || w.path || w.id), w.path];
    }), filters.projectId);
    choices(refs.section, '全部分区', data.sections.map(s => [s.id, s.name]), filters.sectionId);
    refs.tags.replaceChildren(filters.tags.length ? '标签 (' + filters.tags.length + ')' : '全部标签',icon('m6 9 6 6 6-6'));
    refs.tags.title = filters.tags.join('、') || '按多个标签筛选';
    const changed = Boolean(filters.projectId || filters.sectionId || filters.tags.length ||
      filters.includeTools || !filters.includeDescendants);
    refs.filterButton.textContent = changed ? '筛选 · 已选' : '筛选';
    refs.reset.hidden = !changed && !filters.query && filters.view === 'all';
  }
  function update(change, delay = 0) {
    clearTimeout(searchTimer);
    filters = {...filters, offset: 0, ...change};
    ++listSerial;
    listRequest?.abort();
    if (delay) searchTimer = setTimeout(() => load(), delay);
    else return load();
  }
  function reset() {
    closePopover();
    return update(emptyFilters());
  }
  function build() {
    layer = node('div', 'lm-manager');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '会话管理器');
    const panel = node('section', 'lm-panel');
    const header = node('header', 'lm-header');
    const queryBox = node('label', 'lm-search');
    const query = node('input');
    query.type = 'search';
    query.placeholder = '搜索标题、提问、回复和标签';
    query.setAttribute('aria-label', '搜索会话');
    query.maxLength = 512;
    query.autocomplete = 'off';
    query.addEventListener('paste', event=>{
      const sessionId=api.linkId?.(event.clipboardData?.getData('text/plain')?.trim()||'');
      if(sessionId){event.preventDefault();open({sessionId});}
    });
    query.addEventListener('input', e => { if (!e.isComposing) update({query: query.value}, 240); });
    query.addEventListener('compositionend', () => update({query: query.value}, 240));
    query.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); update({query: query.value}); }
    });
    queryBox.append(icon('M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z'), query);
    const refreshButton = iconButton('刷新会话', 'M4 10a8 8 0 1 1 1 6M4 4v6h6', () => refresh());
    const closeButton = iconButton('关闭会话管理器', 'M6 6l12 12M6 18 18 6', close);
    const worktrees = button('工作树', () => act('worktrees', []), 'lm-quiet');
    const settings = iconButton('套件设置', 'M4 7h3m4 0h9M4 17h9m4 0h3M7 4h4v6H7zM13 14h4v6h-4z', () => act('settings', []));
    const heading=node('h2','lm-manager-name','会话管理器');
    heading.prepend(icon(glyphs.orbit));
    worktrees.prepend(icon(glyphs.fork));
    header.append(heading, queryBox, worktrees);
    if(api.desktopWindows?.()){
      const windows=iconButton('窗口管理',glyphs.window,()=>api.showWindowHub());
      windows.title='窗口管理 · Ctrl + Alt + L';
      header.append(windows);
    }
    header.append(refreshButton,settings,closeButton);
    const filterRow = node('div', 'lm-filters');
    const viewGroup = node('div', 'lm-views');
    const tabMap = new Map();
    for (const [key, label] of views) {
      const tab = button(label, () => update({view: key}));
      tabMap.set(key, tab);
      viewGroup.append(tab);
    }
    const project = selector('所属项目', projectId => update({projectId}));
    const section = selector('所属分区', sectionId => update({sectionId}));
    const tags = button('全部标签', tagPicker);
    tags.setAttribute('aria-expanded', 'false');
    const tools = checkbox('含工具记录', includeTools => update({includeTools}));
    tools.wrap.title = '同时检索工具调用与结果';
    const descendants = checkbox('含子项目', includeDescendants => update({includeDescendants}));
    const filterButton = button('筛选', () => {
      const expanded = filterRow.classList.toggle('lm-expanded');
      filterButton.setAttribute('aria-expanded', String(expanded));
    }, 'lm-toggle');
    filterButton.setAttribute('aria-expanded', 'false');
    const resetButton = button('重置', reset, 'lm-quiet');
    const filterDetails = node('div', 'lm-filter-details');
    filterDetails.append(project, descendants.wrap, section, tags, tools.wrap);
    filterRow.append(viewGroup, filterButton, filterDetails, resetButton);
    const savedReview = node('div', 'lm-saved-review');
    savedReview.setAttribute('role','group');
    savedReview.setAttribute('aria-label','暂存的删除复查清单');
    savedReview.hidden = true;
    const alert = node('div', 'lm-notice');
    alert.hidden = true;
    alert.setAttribute('role', 'status');
    const layout = node('div', 'lm-layout');
    const left = node('section', 'lm-results');
    left.setAttribute('aria-label', '会话列表');
    const listHeader = node('div', 'lm-list-header');
    const checkAll = checkbox('本页全选', checked => {
      for (const s of data.sessions) checked ? picked.set(s.id, s) : picked.delete(s.id);
      renderPicked();
    });
    const total = node('span', 'lm-total');
    total.setAttribute('aria-live', 'polite');
    listHeader.append(checkAll.wrap, total);
    const list = node('ul', 'lm-list');
    list.setAttribute('aria-label', '匹配的会话');
    const paging = node('footer', 'lm-paging');
    const previous = button('上一页', () => update({offset: Math.max(0, filters.offset - limit)}));
    const next = button('下一页', () => update({offset: data.next}));
    const position = node('span', 'lm-muted');
    paging.append(previous, position, next);
    const coverage = node('div', 'lm-coverage');
    left.append(listHeader, list, paging, coverage);
    const preview = node('section', 'lm-preview');
    preview.setAttribute('aria-label', '会话预览');
    layout.append(left, preview);
    const batch = node('footer', 'lm-batch');
    batch.hidden = true;
    panel.append(header, filterRow, savedReview, alert, layout, batch);
    layer.append(panel);
    refs = {
      header, query, refreshButton, views: tabMap, filterRow, filterButton, project, section, tags,
      tools, descendants, reset: resetButton, notice: alert, savedReview, layout, checkAll, total, list,
      paging, previous, next, position, coverage, preview, batch,
    };
    layer.addEventListener('keydown', onKey);
    layer.addEventListener('pointerdown', event => {
      if (popover && !popover.contains(event.target) && !anchor.contains(event.target)) closePopover();
    });
    layer.addEventListener('click', event => { if (event.target === layer && !pending) close(); });
    document.body.append(layer);window.dispatchEvent(new CustomEvent('lumina:overlay'));
    window.addEventListener('resize', onResize);
  }
  function projectName(row) {
    return data.workspaces.find(w => w.id === row.projectId)?.title || row.projectId || '未归属项目';
  }
  function sectionName(row) {
    return data.sections.find(s => s.id === row.sectionId)?.name || '';
  }
  function renderPicked() {
    const {batch, list, checkAll} = refs;
    let pageCount = 0;
    for (const input of list.querySelectorAll('[data-pick]')) {
      input.checked = picked.has(input.dataset.pick);
      if (input.checked) ++pageCount;
    }
    checkAll.input.disabled = !data.sessions.length;
    checkAll.input.checked = pageCount > 0 && pageCount === data.sessions.length;
    checkAll.input.indeterminate = pageCount > 0 && pageCount < data.sessions.length;
    batch.replaceChildren();
    batch.hidden = !picked.size;
    if (!picked.size) return;
    const rows = [...picked.values()];
    const elsewhere = picked.size - pageCount;
    const summary = button('已选 ' + picked.size + ' 条' + (elsewhere ? '（另有 ' + elsewhere + ' 条不在本页）' : ''),
      () => togglePopover(summary, '已选会话', menu => {
        menu.append(node('strong', '', '已选会话'));
        const options = node('div', 'lm-options');
        for (const row of rows) {
          const item = checkbox(titleOf(row), () => {
            picked.delete(row.id);
            closePopover();
            renderPicked();
          });
          item.input.checked = true;
          item.wrap.title = row.id;
          options.append(item.wrap);
        }
        menu.append(options);
      }), 'lm-summary');
    summary.setAttribute('aria-expanded', 'false');
    const clear = button('取消选择', () => { picked.clear(); renderPicked(); }, 'lm-quiet');
    const actions = node('div', 'lm-group');
    const run = (text, name, cls) => button(text, () => act(name, rows, {batch: true}), cls);
    if (rows.every(r => !r.archived)) actions.append(run('批量归档', 'archive'));
    if (rows.every(r => r.archived)) actions.append(run('批量恢复', 'restore'));
    actions.append(run('批量标签', 'tags'), run('移至分区', 'section'), run('永久删除', 'delete', 'lm-danger'));
    batch.append(summary, clear, actions);
  }
  function renderList() {
    const {list, total, previous, next, position, paging, coverage} = refs;
    const sessions = data.sessions;
    const count = data.total;
    total.textContent = (filters.query ? '匹配 ' : '共 ') + count + ' 条';
    paging.hidden = !filters.offset && data.next == null;
    position.textContent = (filters.offset + 1) + '–' + (filters.offset + sessions.length) + ' / ' + count;
    previous.disabled = filters.offset === 0;
    next.disabled = data.next == null;
    coverage.textContent = data.coverage?.message || '';
    coverage.hidden = !coverage.textContent;
    coverage.classList.toggle('lm-warning', !!data.coverage?.partial);
    list.replaceChildren();
    if (!sessions.length) {
      const filtered = filters.query || filters.projectId || filters.sectionId || filters.tags.length || filters.view !== 'all';
      const entry = node('li', 'lm-empty');
      entry.append(node('strong', '', filtered ? '没有匹配的会话' : '暂无可显示的会话'));
      if (filtered) entry.append(button('清除筛选条件', reset));
      else entry.append(button('重新读取', refresh));
      list.append(entry);
    }
    for (const row of sessions) {
      if (picked.has(row.id)) picked.set(row.id, row);
      const item = node('li', 'lm-row');
      item.dataset.lmSessionId = row.id;
      const check = checkbox('选择 ' + titleOf(row), checked => {
        checked ? picked.set(row.id, row) : picked.delete(row.id);
        renderPicked();
      });
      check.input.dataset.pick = row.id;
      const read = button('', () => show(row, true), 'lm-read');
      read.setAttribute('aria-current','false');
      read.setAttribute('aria-label', '预览 ' + titleOf(row));
      read.title = titleOf(row) + '\n' + row.id;
      const head = node('span', 'lm-row-head');
      const title = node('strong', 'lm-clip');
      highlight(title, titleOf(row));
      head.append(title);
      if (row.missing) head.append(node('span', 'lm-status lm-warning', '记录缺失'));
      else if (row.running) head.append(node('span', 'lm-status', '运行中'));
      else if (row.archived) head.append(node('span', 'lm-status', '已归档'));
      const meta = node('span', 'lm-meta');
      const info = [projectName(row), sectionName(row), ...(row.tags || []).map(tag => '#' + tag)].filter(Boolean).join(' · ');
      const infoText = node('span', 'lm-clip', info);
      infoText.title = info;
      const stamp=row.updatedAt ?? row.createdAt;
      const time=node('time','',dateOf(stamp));
      if(time.textContent){const date=new Date(stamp);time.dateTime=date.toISOString();time.title=dateFormat.format(date)+' '+clockFormat.format(date);}
      meta.append(infoText,time);
      read.append(head, meta);
      if (filters.query) {
        const fields = Array.isArray(row.matchedFields) ? row.matchedFields :
          Object.keys(row.matchedFields || {}).filter(key => row.matchedFields[key]);
        const matches = fields.map(key => fieldLabels[key]).filter(Boolean).join('、');
        if (matches || row.snippet) {
          const snippet = node('span', 'lm-snippet lm-clip');
          if (matches) snippet.append(node('span', 'lm-highlight', matches + ' '));
          const excerpt = node('span');
          highlight(excerpt, row.snippet);
          snippet.append(excerpt);
          read.append(snippet);
        }
      }
      item.append(check.wrap, read);
      list.append(item);
    }
    renderPicked();
  }
  async function renderImage(parent, row, message, index, token) {
    const image = node('img', 'lm-image');
    image.alt = '第 ' + message.seq + ' 条消息的图片附件';
    image.loading = 'lazy';
    image.decoding = 'async';
    const toggle = button('', () => {
      const expanded = toggle.classList.toggle('lm-enlarged');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.title = expanded ? '缩小图片' : '放大图片';
    }, 'lm-image-button');
    toggle.title = '放大图片';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(image);
    parent.append(toggle);
    const failed = () => {
      if (token === previewSerial) toggle.replaceWith(node('span', 'lm-warning', '图片暂时无法读取'));
    };
    image.addEventListener('error', failed, {once: true});
    try {
      const url = await api.imageURL(row.id, message.seq, index);
      if (token !== previewSerial || !image.isConnected) return;
      if (typeof url !== 'string' || !url) return failed();
      image.src = url;
    } catch { failed(); }
  }
  async function readPage(row, offset, content, token) {
    const status = node('div', 'lm-reading lm-muted', '正在读取消息…');
    status.setAttribute('role', 'status');
    content.append(status);
    try {
      const result = await api.preview(row.id, offset, previewRequest.signal);
      if (token !== previewSerial || !content.isConnected) return;
      if (result?.sessionId !== row.id) throw new Error('返回的会话 ID 不匹配，请重试。');
      if (result.readFailed) {
        status.textContent=result.message||'记录读取失败，无法判断内容是否为空。';
        status.classList.add('lm-warning');return;
      }
      if (result.missing) {
        status.textContent = '宿主未找到这条记录，请刷新后核对。';
        status.classList.add('lm-warning');
        return;
      }
      if (!Array.isArray(result.messages)) throw new Error('消息数据异常，请刷新后重试。');
      const fragment=document.createDocumentFragment();
      const query=filters.query.trim();
      if (query && result.messages.length>15 && !previewObserver && typeof IntersectionObserver==='function') {
        // Unseen messages retain their complete selectable text. Add highlight nodes
        // only as a message approaches the viewport, and never in a stale preview.
        previewObserver=new IntersectionObserver((entries,observer)=>{
          if (token!==previewSerial) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const text=entry.target;
            observer.unobserve(text);
            if (!text.isConnected || window.getSelection()?.containsNode(text,true)) continue;
            const marked=document.createDocumentFragment();
            highlight(marked,text.textContent,query);
            text.replaceChildren(marked);
          }
        },{root:content,rootMargin:'640px 0px'});
      }
      let count = 0;
      for (const msg of result.messages) {
        if (!msg || !['user', 'assistant'].includes(msg.role)) continue;
        const block = node('article', 'lm-message');
        const who = node('div', 'lm-author');
        block.dataset.lmRole=msg.role;
        who.append(node('strong', '', msg.role === 'user' ? '你' : '助手'));
        if (Number.isSafeInteger(msg.seq) && msg.seq >= 0) {
          const from = button('从此处分叉', () => act('fork', [row], {cutoffSeq: msg.seq}), 'lm-quiet');
          from.title = '分叉历史将包含本条消息';
          who.append(from);
        }
        block.append(who);
        if (typeof msg.text === 'string' && msg.text) {
          const text = node('div', 'lm-message-text');
          if (previewObserver && count>=3) {
            text.textContent=msg.text;
            previewObserver.observe(text);
          } else highlight(text,msg.text,query);
          if (msg.text.length>160) {
            const lines=Math.max(Math.ceil(msg.text.length/44),msg.text.split('\n',300).length);
            block.style.setProperty('--lm-text-estimate',Math.min(300,lines)*1.8+'em');
          }
          block.append(text);
        }
        const images = (Array.isArray(msg.attachments) ? msg.attachments : [])
          .filter(a => a?.type === 'image' && Number.isSafeInteger(a.index) && a.index >= 0);
        if (!msg.text && !images.length) block.append(node('span', 'lm-muted', '这条消息没有可预览的文字或图片。'));
        fragment.append(block);
        for (const image of images) renderImage(block, row, msg, image.index, token);
        ++count;
      }
      content.insertBefore(fragment,status);
      status.replaceChildren();
      if (!count && !offset && !result.next && !result.message && result.eventCount===0) {
        status.classList.add('lm-blank-preview');
        status.append(icon(glyphs.orbit),node('strong','','尚无对话内容'),node('p','','打开会话后可以开始第一轮任务。'));
      } else if (!count && !offset && !result.next) {
        status.classList.add('lm-blank-preview');
        status.append(icon(glyphs.orbit),node('strong','','暂无可预览的对话'),node('p','',result.message||'记录中可能还有工具调用或压缩内容。'));
      } else if (!count) status.append(node('p','',result.message||'本页暂无可预览的消息，仍可能包含工具记录或压缩内容。'));
      if (Number.isSafeInteger(result.next) && result.next > offset) {
        status.append(button('加载更多消息', () => {
          status.remove();
          readPage(row, result.next, content, token);
        }));
      } else if (count) status.remove();
    } catch (err) {
      if (token !== previewSerial || !content.isConnected) return;
      status.classList.add('lm-warning');
      status.replaceChildren(node('span', '', '预览失败 · ' + errorText(err)), button('重试', () => {
        status.remove();
        readPage(row, offset, content, token);
      }));
    }
  }
  function backToList() {
    layer.classList.remove('lm-detail');
    refs.list.querySelector('[aria-current="true"]')?.focus();
  }
  function show(row, explicit = false) {
    const token = ++previewSerial;
    previewObserver?.disconnect();
    previewObserver=null;
    previewRequest?.abort();
    previewRequest=new AbortController();
    current = row;
    const target = refs.preview;
    target.replaceChildren();
    const previous=refs.list.querySelector('.lm-read[aria-current=true]');
    previous?.setAttribute('aria-current','false');
    const selected=row && [...refs.list.children].find(item=>item.dataset.lmSessionId===row.id)?.querySelector('.lm-read');
    selected?.setAttribute('aria-current','true');
    if (!row) {
      layer.classList.remove('lm-detail');
      target.append(node('p', 'lm-empty', '选择一条会话查看内容'));
      return;
    }
    if (explicit) {
      layer.classList.add('lm-detail');
      selected?.scrollIntoView({block: 'nearest'});
    }
    // A narrow list should not make unrequested image calls for an invisible pane.
    if (narrow() && !layer.classList.contains('lm-detail')) return;
    const header = node('div', 'lm-preview-head');
    const back = button('返回列表', backToList, 'lm-back');
    const top = node('div', 'lm-preview-top');
    const title = node('h3', '', titleOf(row));
    title.title = titleOf(row);
    const primary = row.archived ?
      button('恢复会话', () => act('restore', [row]), 'lm-primary') :
      button('打开会话', () => openSession(row.id), 'lm-primary');
    primary.disabled = !!row.missing;
    top.append(title, primary);
    const info = node('details', 'lm-info');
    const summary = node('summary', 'lm-clip', [
      row.archived ? '已归档 · 只读预览' : '只读预览', projectName(row),
      sectionName(row), ...(row.tags || []).map(t => '#' + t),
    ].filter(Boolean).join(' · '));
    summary.title = '展开查看会话 ID、模型与执行目录';
    const meta = node('dl', 'lm-properties');
    for (const [key, value] of [
      ['会话 ID', row.id], ['工作目录', row.workingDirectory], ['项目', projectName(row)],
      ['分区', sectionName(row)], ['标签', (row.tags || []).join('、')],
      ['模型', row.model], ['Agent 预设', row.agentPreset],
    ]) if (value) meta.append(node('dt', '', key), node('dd', '', value));
    info.append(summary, meta);
    const actions = node('div', 'lm-actions');
    const item = (label,name,cls='lm-quiet') => {
      const action=button(label,()=>act(name,[row]),cls);
      if(glyphs[name])action.prepend(icon(glyphs[name]));
      action.dataset.lmOperation=name;
      if (name==='window' && (row.archived || row.readFailed || row.missing || ['side','subagent'].includes(row.origin))) {
        action.disabled=true;action.title=row.archived?'恢复后可在新窗口打开':'此记录无法单独打开';
      }
      return action;
    };
    actions.append(item('复制', 'copy'), item('标签', 'tags'), item('移至分区', 'section'),
      item('移至项目', 'move'), item('分叉', 'fork'), item('新窗口', 'window'));
    if (!row.archived) actions.append(item('归档', 'archive'));
    actions.append(item('永久删除', 'delete', 'lm-danger lm-quiet'));
    header.append(back, top, info, actions);
    const body = node('div', 'lm-messages');
    body.tabIndex = 0;
    body.setAttribute('aria-label', '可见对话内容');
    target.append(header, body);
    if (explicit && narrow()) back.focus();
    if (row.missing) body.append(node('p', 'lm-warning', '宿主未找到这条记录。'));
    else return readPage(row, 0, body, token);
  }
  async function act(name, rows, options = {}) {
    if (pending || !layer) return;
    const token = lifecycle;
    const ids = rows.map(row => row.id);
    pending = true;
    closePopover();
    notice('');
    try {
      const result = await api.action(name, ids, {
        ...options, session: rows.length === 1 ? rows[0] : undefined, sessions: rows,
        workspaces: data.workspaces, sections: data.sections, tags:data.tags,
      });
      if (token !== lifecycle) return;
      // A blocked operation, a cancellation or a partial failure never silently drops the failed selection.
      const completed = Array.isArray(result?.completedIds) ? result.completedIds :
        result?.changed === true && result.status !== 'partial' && !result.partial ? ids : [];
      // 永久删除也可能带走另一页已勾选的关联项。仅撤销宿主回读确认已删除的那些勾选。
      for (const id of completed) if (name === 'delete' || ids.includes(id)) picked.delete(id);
      if (result?.navigate) return close();
      if (result?.openId) await open({sessionId: result.openId});
      else if (result?.changed || completed.length) await refresh();
    } catch (err) {
      if (token === lifecycle) notice('操作未完成 · ' + errorText(err), true);
    } finally {
      if (token === lifecycle) pending = false;
    }
  }
  async function openSession(id) {
    if (pending || !layer) return;
    pending = true;
    const token = lifecycle;
    try {
      await api.openSession(id);
      if (token === lifecycle) close();
    } catch (error) {
      if (token === lifecycle) notice('无法打开会话 · ' + errorText(error), true);
    } finally {
      if (token === lifecycle) pending = false;
    }
  }
  async function load(focusId, keepScroll = false) {
    if (!layer || disposed) return;
    const serial = ++listSerial;
    listRequest?.abort();listRequest=new AbortController();
    const query = {...filters, tags: [...filters.tags], ...(focusId ? {focusId} : {})};
    const scroll = keepScroll ? refs.list.scrollTop : 0;
    const restoreFocus = refs.layout.contains(document.activeElement);
    notice('');
    closePopover();
    renderControls();
    refs.layout.setAttribute('aria-busy', 'true');
    refs.layout.inert = true;
    refs.batch.inert = true;
    refs.total.textContent = '正在读取…';
    try {
      const result = await api.list(query,listRequest.signal);
      if (serial !== listSerial) return;
      if (!Array.isArray(result?.sessions)) throw new Error('宿主未返回会话列表');
      if (Number.isSafeInteger(result.offset) && result.offset >= 0) filters.offset = result.offset;
      if (!result.sessions.length && query.offset && filters.offset && !focusId) {
        return update({offset: Math.max(0, Math.min(query.offset, filters.offset) - limit)});
      }
      data = {...result, workspaces: result.workspaces || [], sections: result.sections || [], tags: result.tags || []};
      renderControls();
      renderList();
      refs.list.scrollTop = scroll;
      const preferred = data.sessions.find(r => r.id === (focusId || current?.id));
      if (focusId && !preferred) notice('找不到指定会话，请检查归属和筛选条件。', true);
      const row = preferred || (focusId ? null : data.sessions[0]);
      if (!preferred && keepScroll && narrow()) layer.classList.remove('lm-detail');
      refs.layout.inert = refs.batch.inert = false;
      const preview = show(row, !!focusId);
      if (restoreFocus && document.activeElement === document.body) {
        (refs.list.querySelector('[aria-current="true"]') || refs.query).focus({preventScroll: true});
      }
      await preview;
    } catch (e) {
      if (serial !== listSerial) return;
      data = {...data, sessions: [], total: 0, next: null, coverage: undefined};
      renderList();
      show(null);
      refs.list.replaceChildren();
      const error = node('li', 'lm-empty');
      error.append(node('strong', '', '无法读取会话列表'), button('重试', () => load(focusId)));
      refs.list.append(error);
      refs.total.textContent = '读取失败';
      notice(errorText(e), true);
    } finally {
      if (serial === listSerial && layer) {
        refs.layout.inert = false;
        refs.batch.inert = false;
        refs.layout.removeAttribute('aria-busy');
      }
    }
  }
  function onResize() {
    closePopover();
    if (!narrow() && current && !refs.preview.childElementCount) show(current);
  }
  function onKey(event) {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (popover) closePopover(true);
      else if (narrow() && layer.classList.contains('lm-detail')) backToList();
      else if (!pending) close();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      closePopover();
      layer.classList.remove('lm-detail');
      refs.query.select();
      return;
    }
    if (event.key !== 'Tab') return;
    const scope = popover || layer;
    // Avoid forcing layout of every off-screen message merely to test a Tab boundary.
    const targets = [...scope.querySelectorAll('button,input,select,summary,[tabindex="0"]')];
    const reachable=el=>!el.disabled && !el.closest('[inert]') && el.getClientRects().length;
    if (!event.shiftKey) targets.reverse();
    const edge=targets.find(reachable);
    if (edge && document.activeElement === edge) {
      event.preventDefault();
      targets.reverse().find(reachable)?.focus();
    }
  }
  // A saved selection lives separately from the checkboxes on the current
  // page. Opening a manager never requests a delete plan or opens a session.
  async function refreshReview() {
    if (!layer || !api.review) return;
    const serial = ++reviewSerial;
    const slot = refs.savedReview;
    try {
      const info = await api.review.peek();
      if (serial !== reviewSerial || !slot.isConnected) return;
      if (!info) { slot.hidden = true; slot.replaceChildren(); return; }
      if (slot.dataset.key === info.key && !slot.hidden) return;
      slot.dataset.key = info.key;
      const expiry = new Date(info.expiresAt);
      const label = node('span','','已暂存 '+info.count+' 条勾选');
      label.append(node('small','lm-muted', (new Date().toDateString() === expiry.toDateString()?'今天':'明天')+clockFormat.format(expiry)+' 前有效'));
      const review = button('复查删除范围', () => handle(false));
      const clear = button('放弃暂存', () => handle(true), 'lm-quiet');
      clear.title = '仅清除暂存的勾选，保留会话';
      slot.replaceChildren(label, review, clear);
      slot.hidden = false;
      async function handle(discard) {
        if (pending || !slot.isConnected || slot.dataset.key !== info.key) return;
        const token = lifecycle;
        pending = true;
        review.disabled = clear.disabled = true;
        try {
          if (discard) {
            await api.review.clear(info.key);
            if (token === lifecycle) {
              notice('已放弃暂存，所有会话和本页勾选都已保留。');
              refs.query.focus();
            }
          } else {
            const {ids} = await api.review.load(info.key);
            if (token !== lifecycle) return;
            if (!Array.isArray(ids) || ids.length !== info.count || !ids.length || new Set(ids).size !== ids.length ||
                !slot.isConnected || slot.dataset.key !== info.key) throw Error('清单已经变化，请刷新后核对。');
            pending = false;
            await act('delete',ids.map(id=>({id})),{savedReview:true});
          }
        } catch (error) {
          if (token === lifecycle) notice(errorText(error), true);
        } finally {
          if (token === lifecycle) {
            pending = false;
            review.disabled = clear.disabled = false;
            // Disabling the initiating button blurs it. A modal cannot give
            // focus back until the button is enabled, or the draft replaced.
            await refreshReview();
            if (token === lifecycle && document.activeElement === document.body) {
              const ready = !slot.hidden && review.isConnected;
              (ready ? (discard ? clear : review) : refs.query).focus({preventScroll:true});
            }
          }
        }
      }
    } catch (error) {
      if (serial === reviewSerial && slot.isConnected) {
        delete slot.dataset.key;
        slot.replaceChildren(node('span','lm-warning',errorText(error)));
        slot.hidden = false;
      }
    }
  }
  async function open(options = {}) {
    if (disposed) return;
    if (!layer) {
      previousFocus = document.activeElement;
      build();
    }
    clearTimeout(searchTimer);
    if (options.sessionId || options.query != null || options.view) {
      filters = emptyFilters();
      if (views.some(([key]) => options.view === key)) filters.view = options.view;
      if (typeof options.query === 'string') filters.query = options.query;
    }
    layer.classList.remove('lm-detail');
    refs.query.focus();
    void refreshReview();
    await load(options.sessionId);
  }
  function refresh() {
    if (!layer) return;
    clearTimeout(searchTimer);
    void refreshReview();
    return load(undefined, true);
  }
  function close() {
    if (!layer) return;
    ++listSerial;
    ++previewSerial;
    ++lifecycle;
    ++reviewSerial;
    listRequest?.abort();previewRequest?.abort();
    previewObserver?.disconnect();previewObserver=null;
    clearTimeout(searchTimer);
    closePopover();
    window.removeEventListener('resize', onResize);
    layer.remove();window.dispatchEvent(new CustomEvent('lumina:overlay'));
    layer = current = refs = null;
    picked.clear();
    pending = false;
    if (previousFocus?.isConnected) previousFocus.focus({preventScroll: true});
    previousFocus = null;
  }
  function dispose() { disposed = true; close(); }
  return {open, close, refresh, refreshReview, dispose};
}
/*
 * 项目与会话是主层级，分区作为另一种组织方式，数量、路径和状态辅助识别。
 * 主操作为打开指定会话。使用 --lumina-*、--dsw-alias-* 和宿主 32px 行、12px 缩进。
 * sidebar.workspaces 由原生浏览器独占。只向其标题操作 list 注册一项，在明确的
 * data-sidebar-list-area 内挂载本插件节点；不搬移、改写或注销原生组件。
 */
function createLuminaSidebar(ctx, api) {
  const React = api.React;
  const seat = 'sidebar.workspaces.header.action';
  const service = name => ctx.get?.(name) || ctx[name];
  const workspaceStore = service('workspaces')?.list;
  const sessionStore = service('sessions')?.list;
  const contextMenus = service('contextMenus');
  const cleanups = [];
  const rowLimit = 15;
  const expandedLists = new Set();
  const searchFolds = new Set();
  let view = 'tree', beforeNative = 'tree', term = '', includeArchived = false;
  let root, mount, refs, data, headerButton, hostSearch, nativeSearch = false;
  let serial = 0, pending = false, disposed = false, reloadTimer;
  let detach = () => {};
  let menuDeferred=false, renderedKey=null, requestController;
  let entries=[], windowed=false, rowHeight=32, frame=0, selectedId;
  const mountedRows=new Map();
  const menuActive=()=>!!contextMenus?.active?.getSnapshot?.();
  function keyOf(next){
    return JSON.stringify([next.sections,next.workspaces,next.collapsed,workspaceStore?.getSnapshot?.()?.pinnedSessionIds,
      next.sessions.map(row=>[row.id,row.title,row.workingDirectory,row.tags,row.missing,row.archived,row.running,row.pinned,row.sectionId,row.projectId])]);
  }
  const textOf = item => item.title?.trim() && item.title.trim()!==item.id ?
    item.title.trim() : '未命名会话 · '+item.id.slice(-6);
  const lower = text => String(text || '').trim().toLowerCase();
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, click, cls = '', title = label) {
    const el = node('button', 'lm-side-button ' + cls, label);
    el.type = 'button';
    el.title = title;
    el.setAttribute('aria-label', title);
    el.addEventListener('click', event => {
      event.stopPropagation();
      try { Promise.resolve(click(event)).catch(failure); } catch (e) { failure(e); }
    });
    return el;
  }
  function icon(name) {
    const paths = {
      dots: 'M5 12h.1M12 12h.1M19 12h.1',
      plus: 'M12 5v14M5 12h14',
      more: 'M9 6l6 6-6 6',
      folder: 'M3 6V4h7l3 3h8v12H3V6Z',
      section: 'M5 5h14v14H5zM5 10h14',
      pin: 'M8 4h8l-1 7 3 3v1H6v-1l3-3zM12 15v6',
      rotate: 'M4 10a8 8 0 1 1 1 6M4 4v6h6',
      archive: 'M4 9h16v11H4zM3 4h18v5H3zM10 13h4',
      assign: 'M5 4h14v16l-7-5-7 5z',
      close: 'M6 6l12 12M6 18 18 6',
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    if (name === 'dots') path.setAttribute('stroke-width', '4');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function symbol(name, label, click, cls = '') {
    const control = button('', click, 'lm-side-icon ' + cls, label);
    control.append(icon(name));
    return control;
  }
  function failure(err) {
    if (!root || disposed) return;
    refs.note.hidden = false;
    refs.note.textContent = String(err?.message || err || '侧栏操作失败，请重试。');
  }
  function updateMode(next) {
    if (!['tree','sections','native'].includes(next)) return;
    const previous=view;
    view = next;
    if (next !== 'native') beforeNative = next;
    if (refs) {
      refs.editor.hidden = true;
      refs.editor.replaceChildren();
      refs.note.hidden = true;
    }
    syncMode();
    // Changing presentation must not depend on a different server revision.
    if (data && previous !== next) render();
    if (view !== 'native' && (!data || previous === 'native')) refresh();
  }
  function syncMode() {
    if (!root) return;
    const label = view === 'native' ? '返回增强侧栏' : '显示原生列表';
    headerButton.title = label;
    headerButton.setAttribute('aria-label', label);
    headerButton.setAttribute('aria-pressed', String(view !== 'native'));
    root.hidden = nativeSearch;
    root.dataset.view = view;
    root.toggleAttribute('data-show-lumina', !!data && !nativeSearch && view !== 'native');
    refs.tools.hidden = refs.body.hidden = view === 'native';
    refs.create.hidden = view !== 'sections';
    for (const [key, el] of refs.tabs) el.setAttribute('aria-pressed', String(view === key));
  }
  function editor(title) {
    refs.note.hidden = true;
    const form = node('form', 'lm-side-form');
    const heading = node('div', 'lm-side-heading');
    heading.append(node('strong','lm-side-text',title), symbol('close', '取消编辑', () => {
      refs.editor.hidden = true;
      refs.editor.replaceChildren();
      refs.search.focus();
    }));
    form.addEventListener('submit', event => event.preventDefault());
    form.append(heading);
    refs.editor.replaceChildren(form);
    refs.editor.hidden = false;
    refs.editor.scrollIntoView({block:'nearest'});
    return form;
  }
  function submit(form, text, operation, danger = false) {
    const save = node('button', 'lm-side-button lm-side-save' + (danger ? ' lm-side-danger' : ''), text);
    save.type = 'submit';
    form.append(save);
    form.addEventListener('submit', () => {
      try { mutate(operation(), form).catch(failure); } catch (err) { failure(err); }
    });
  }
  function changeSection(section) {
    const form = editor(section ? '编辑分区' : '新建分区');
    const name = node('input');
    name.type = 'text';
    name.placeholder = '输入分区名称';
    name.setAttribute('aria-label','分区名称');
    name.required = true;
    name.maxLength = 64;
    name.value = section?.name || '';
    form.append(name);
    submit(form, section ? '保存' : '创建', () => {
      const next = name.value.trim();
      if (!next) throw new Error('请填写分区名称。');
      if (data.sections.some(s => s.name === next && s.id !== section?.id)) throw new Error('已有同名分区。');
      return section ? {op:'rename', id:section.id, name:next} : {op:'create', name:next};
    });
    if (section) {
      const tools = node('div', 'lm-side-inline');
      const index = data.sections.findIndex(s => s.id === section.id);
      for (const [label, delta] of [['上移',-1],['下移',1]]) {
        const next = index + delta;
        const control = button(label, () => mutate({op:'reorder',id:section.id,index:next}, form));
        control.disabled = next < 0 || next >= data.sections.length;
        tools.append(control);
      }
      tools.append(button('移除分区', () => {
        const confirm = editor('移除分区');
        confirm.append(node('p','', '移除“' + section.name + '”后，其中的会话会回到未分区，项目和文件保持原样。'));
        submit(confirm, '确认移除分区', () => ({op:'remove',id:section.id}), true);
      }, 'lm-side-danger'));
      form.append(tools);
    }
    name.select();
  }
  function assign(row) {
    const form = editor('移至分区');
    const title = node('p', 'lm-side-text', textOf(row));
    title.title = textOf(row);
    const select = node('select');
    select.setAttribute('aria-label', '目标分区');
    for (const target of [{id:'',name:'未分区'}, ...data.sections]) {
      const item = node('option', '', target.name);
      item.value = target.id;
      select.append(item);
    }
    select.value = row.sectionId || '';
    form.append(title, select);
    submit(form,'确认移动',() => ({op:'assign',ids:[row.id],sectionId:select.value || null}));
    if (!data.sections.length) form.append(button('新建分区', () => { view='sections'; syncMode(); render(); changeSection(); }));
    select.focus();
  }
  async function mutate(payload, form) {
    if (!root || pending) return;
    pending = true;
    refs.note.hidden = true;
    root.setAttribute('aria-busy','true');
    try {
      await api.classify(payload);
      if (!root) return;
      if (form && refs.editor.contains(form)) {
        refs.editor.hidden = true;
        refs.editor.replaceChildren();
      }
      await refresh();
    } finally {
      pending = false;
      root?.removeAttribute('aria-busy');
    }
  }
  function currentId() {
    const snap = sessionStore?.getSnapshot?.();
    if (selectedId && snap?.byId?.[selectedId]?.retainedBy?.mainView > 0) return selectedId;
    const selected = Object.values(snap?.byId || {}).find(s => s?.retainedBy?.mainView > 0);
    return selected?.id || mount?.querySelector('[data-row-key^="session:"][aria-selected=true]')?.dataset.rowKey.slice(8);
  }
  function syncCurrent() {
    if (!root) return;
    const id = currentId();
    if (id === selectedId) return;
    selectedId=id;
    for (const el of refs.body.querySelectorAll('[data-lm-session-id]')) {
      const primary=el.querySelector('.lm-side-open');
      const state=el.dataset.lmSessionId === id ? 'page' : 'false';
      if (primary.getAttribute('aria-current') !== state) primary.setAttribute('aria-current',state);
    }
  }
  function nativeMenu(event, target) {
    const frame = event.currentTarget.getBoundingClientRect();
    if (!contextMenus?.open) throw new Error('宿主菜单服务不可用，请切换至原生列表。');
    const point = event.type === 'contextmenu' && (event.clientX || event.clientY)
      ? {x:event.clientX,y:event.clientY} : {x:frame.left,y:frame.bottom};
    contextMenus.open(target,point);
  }
  function bindMenu(line, title, action) {
    const display = event => {
      event.stopPropagation();
      event.preventDefault();
      try { Promise.resolve(action(event)).catch(failure); } catch (err) { failure(err); }
    };
    line.addEventListener('contextmenu',display);
    line.addEventListener('keydown', event => {
      if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) display(event);
    });
    line.append(symbol('dots',title,display,'lm-side-row-action'));
  }
  function renderSession(row, depth) {
    const title = textOf(row);
    const line = node('div','lm-side-line lm-side-session');
    line.style.setProperty('--lm-side-level',Math.min(6,depth));
    line.dataset.lmSessionId = row.id;
    const primary = button('', () => row.archived || row.missing ?
      api.openManager({sessionId:row.id}) : api.openSession(row.id), 'lm-side-open', title);
    primary.append(node('span','lm-side-text',title));
    primary.setAttribute('aria-current',selectedId===row.id?'page':'false');
    primary.title = [title, row.workingDirectory, ...(row.tags || []).map(tag=>'#'+tag)].filter(Boolean).join('\n');
    if (row.archived || row.missing || row.running) {
      primary.append(node('span','lm-side-state',row.missing?'缺失':row.archived?'归档':'运行中'));
    } else if (row.pinned) {
      const pin = node('span','lm-side-state');
      pin.setAttribute('aria-label','已置顶');
      pin.title = '已置顶';
      pin.append(icon('pin'));
      primary.append(pin);
    }
    line.append(primary, symbol('assign','移至分区 · ' + title,() => assign(row),'lm-side-row-action'));
    bindMenu(line,'会话操作 · ' + title, event => {
      if (api.context) {
        const used = api.context(event,row);
        if (used !== false) return used;
      }
      return nativeMenu(event,{kind:'session',value:{sessionId:row.id,displayTitle:row.title || ''}});
    });
    return line;
  }
  function renderSessions(rows, key, depth) {
    const showAll = expandedLists.has(key) || term.trim();
    for (const row of showAll ? rows : rows.slice(0,rowLimit)) entries.push(() => renderSession(row,depth));
    if (rows.length > rowLimit && !term.trim()) {
      entries.push(()=>{
        const more = button(showAll ? '收起会话' : '显示其余 ' + (rows.length - rowLimit) + ' 条', () => {
          if (showAll) expandedLists.delete(key); else expandedLists.add(key);
          render();
        }, 'lm-side-more');
        more.style.setProperty('--lm-side-level',Math.min(6,depth));
        return more;
      });
    }
  }
  function group(label, count, depth, collapsed, toggle, kind, id) {
    const line = node('div','lm-side-line lm-side-group');
    line.style.setProperty('--lm-side-level',Math.min(6,depth));
    line.dataset.lmGroup = id;
    line.dataset.lmKind = kind;
    const header = button('', () => {
      if (!term.trim()) return toggle();
      // Query-time folds are temporary so locating a session never changes saved preferences.
      const key = kind + ':' + id;
      if (collapsed) searchFolds.delete(key); else searchFolds.add(key);
      render();
    },'lm-side-open',label);
    header.setAttribute('aria-expanded',String(!collapsed));
    header.append(icon('more'),icon(kind),node('span','lm-side-text',label),node('span','lm-side-total',count));
    line.append(header);
    return line;
  }
  // Keep the host's own scrollport and the full logical height. Small lists retain
  // their normal DOM. Large ones reuse the overlapping rows and keep focus alive.
  function materialize(index,before) {
    if (mountedRows.has(index)) return mountedRows.get(index);
    const el=entries[index]();
    el.dataset.lmIndex=String(index);
    el.style.top=index*rowHeight+'px';
    refs.body.insertBefore(el,before || null);
    mountedRows.set(index,el);
    return el;
  }
  function updateWindow() {
    if (!root || !windowed || root.hidden || view==='native' || menuActive()) return;
    const {body,viewport}=refs;
    const box=viewport.getBoundingClientRect();
    const top=body.getBoundingClientRect().top;
    const start=Math.max(0,Math.min(entries.length-1,Math.floor((Math.max(0,box.top)-top)/rowHeight)-10));
    const end=Math.max(start+1,Math.min(entries.length,Math.ceil((Math.min(innerHeight,box.bottom)-top)/rowHeight)+10));
    let before=null;
    for (const [index,el] of mountedRows) {
      if (index>=start && index<end) continue;
      if (el.contains(document.activeElement)) {
        if (index>=end) before=el;
      } else {
        el.remove();
        mountedRows.delete(index);
      }
    }
    for (let i=end-1;i>=start;i--) before=materialize(i,before);
  }
  function scheduleWindow() {
    if (!windowed || frame || !root) return;
    frame=requestAnimationFrame(()=>{frame=0;updateWindow();});
  }
  function moveFocus(event) {
    if (!windowed || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    const index=Number(event.target.closest('[data-lm-index]')?.dataset.lmIndex);
    if (!Number.isInteger(index)) return;
    const next=event.key==='Home'?0:event.key==='End'?entries.length-1:index+(event.key==='ArrowUp'?-1:1);
    event.preventDefault();event.stopPropagation();
    for (let i=next;i>=0 && i<entries.length;i+=next>index?1:-1) {
      const before=[...refs.body.children].find(el=>Number(el.dataset.lmIndex)>i);
      const line=materialize(i,before);
      const target=line.matches('button')?line:line.querySelector('.lm-side-open');
      if (!target) continue;
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest'});
      scheduleWindow();
      break;
    }
  }
  function render() {
    if (!root || !data) return;
    entries=[];
    mountedRows.clear();
    windowed=false;
    refs.body.replaceChildren();
    refs.body.removeAttribute('data-lm-window');
    refs.body.style.removeProperty('height');
    if (view==='native') return;
    selectedId=currentId();
    const q = lower(term);
    const matches = row => !q || [textOf(row), ...(row.tags || [])].some(value => lower(value).includes(q));
    const pins = new Set(workspaceStore?.getSnapshot?.()?.pinnedSessionIds || []);
    const rows = data.sessions
      .filter(row => !row.archived || includeArchived)
      .map(row => pins.has(row.id) && !row.pinned ? {...row,pinned:true} : row)
      .sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned));
    if (view === 'sections') {
      const bySection = new Map(data.sections.map(s=>[s.id,[]]));
      const unassigned = [];
      for (const row of rows) (bySection.get(row.sectionId) || unassigned).push(row);
      for (const s of data.sections) {
        const members = bySection.get(s.id);
        const items = q && !lower(s.name).includes(q) ? members.filter(matches) : members;
        if (q && !items.length && !lower(s.name).includes(q)) continue;
        const collapsed = q ? searchFolds.has('section:' + s.id) : s.collapsed === true;
        entries.push(()=>{
          const line = group(s.name,items.length,0,collapsed, () =>
            mutate({op:'collapse',id:s.id,collapsed:!collapsed}),'section',s.id);
          line.append(symbol('dots','编辑分区 · ' + s.name,() => changeSection(s),'lm-side-row-action'));
          return line;
        });
        if (!collapsed) renderSessions(items,'s:'+s.id,1);
      }
      const other = unassigned.filter(matches);
      if (other.length) {
        const closed = q ? searchFolds.has('section:') : expandedLists.has('unassigned:collapsed');
        entries.push(()=>group('未分区',other.length,0,closed,() => {
          if (closed) expandedLists.delete('unassigned:collapsed'); else expandedLists.add('unassigned:collapsed');
          render();
        },'section',''));
        if (!closed) renderSessions(other,'s:',1);
      }
    } else if (view === 'tree') {
      // Windows workspaces compare by segment, including drive roots, mixed separators and case.
      // Membership always follows the registered project ID. Moving ownership may leave cwd unchanged.
      const normalize = path => {
        const value = String(path || '').replace(/\\/g,'/').replace(/\/+$/,'');
        return /^(?:[A-Za-z]:|\/\/)/.test(value) ? value.toLowerCase() : value;
      };
      const nodes = new Map();
      const paths = new Map();
      const roots = [];
      for (const w of data.workspaces) {
        if (!w.id || nodes.has(w.id)) continue;
        const item={...w,key:normalize(w.path),children:[],rows:[]};
        nodes.set(w.id,item);
        if (item.key && !paths.has(item.key)) paths.set(item.key,item);
      }
      for (const w of nodes.values()) {
        let parent;
        for (let end=w.key.lastIndexOf('/');end>0;end=w.key.lastIndexOf('/',end-1)) {
          parent=paths.get(w.key.slice(0,end));
          if (parent) break;
        }
        (parent ? parent.children : roots).push(w);
      }
      const ungrouped = [];
      for (const row of rows) {
        if (nodes.has(row.projectId)) nodes.get(row.projectId).rows.push(row);
        else if (!row.projectId) ungrouped.push(row);
      }
      const prepare = w => {
        const nameHit = q && [w.title,w.path].some(name=>lower(name).includes(q));
        w.items = nameHit ? w.rows : w.rows.filter(matches);
        w.shown = w.children.filter(prepare);
        w.count = w.shown.reduce((sum,c)=>sum+c.count,w.items.length);
        return !q || nameHit || w.count || w.shown.length;
      };
      const collapsedIds = new Set(data.collapsed || []);
      const show = (w,depth) => {
        const collapsed = q ? searchFolds.has('folder:' + w.id) : collapsedIds.has(w.id);
        const label = w.title || w.key.split('/').at(-1) || w.id;
        entries.push(()=>{
          const line = group(label,w.count,depth,collapsed, () =>
            mutate({op:'workspaceCollapse',id:w.id,collapsed:!collapsed}), 'folder', w.id);
          line.querySelector('button').title = [label,w.path].filter(Boolean).join('\n');
          if (w.path) bindMenu(line,'项目操作 · ' + label,event =>
            nativeMenu(event,{kind:'workspace',value:{workspaceId:w.id,path:w.path,displayTitle:label}}));
          return line;
        });
        if (!collapsed) {
          for (const child of w.shown) show(child,depth+1);
          renderSessions(w.items,'w:'+w.id,depth+1);
        }
      };
      for (const w of roots.filter(prepare)) show(w,0);
      const other = ungrouped.filter(matches);
      if (other.length) {
        entries.push(()=>node('p','lm-side-label','未归属项目'));
        renderSessions(other,'ungrouped',1);
      }
    }
    if (!entries.length) {
      refs.body.append(node('p','lm-side-label',q ? '没有匹配的项目或会话' :
        view === 'sections' ? '新建分区后即可整理会话。' : '暂无已注册项目'));
    } else if (entries.length<=100) {
      refs.body.append(...entries.map(make=>make()));
    } else {
      windowed=true;
      rowHeight=matchMedia('(pointer:coarse)').matches?36:32;
      refs.body.dataset.lmWindow=String(entries.length);
      refs.body.style.height=entries.length*rowHeight+'px';
      refs.body.style.setProperty('--lm-side-step',rowHeight+'px');
      updateWindow();
      scheduleWindow();
    }
  }
  async function refresh() {
    if (disposed || !root) return;
    clearTimeout(reloadTimer);
    reloadTimer = null;
    if(menuActive()){menuDeferred=true;return;}
    const turn = ++serial;
    requestController?.abort();requestController=new AbortController();
    try {
      const next = await api.sidebar(requestController.signal);
      if (disposed || !root || turn !== serial) return;
      if (![next?.sessions,next?.workspaces,next?.sections].every(Array.isArray)) throw new Error('宿主侧栏数据不完整。');
      // Do not detach the menu's anchor while the DSH overlay is active.
      if(menuActive()){menuDeferred=true;return;}
      const key=keyOf(next),changed=!data||renderedKey!==key;
      data = next;renderedKey=key;
      refs.note.hidden = true;
      if(changed)render();else syncCurrent();
      syncMode();
    } catch (err) {
      if (disposed || !root || turn !== serial) return;
      data = null;
      windowed=false;
      entries=[];
      mountedRows.clear();
      refs.body.replaceChildren();
      refs.body.removeAttribute('data-lm-window');
      refs.body.style.removeProperty('height');
      syncMode();
      failure('暂时无法加载增强侧栏，已显示原生列表。' + (err?.message || err));
    }
  }
  function schedule() {
    if (!root || disposed) return;
    syncCurrent();
    if (!reloadTimer) reloadTimer = setTimeout(() => { reloadTimer = null; refresh(); },350);
  }
  function attach(buttonEl) {
    if (!buttonEl || disposed) return;
    detach();
    const header = buttonEl.closest('[data-sidebar-workspace-header]');
    const area = header?.parentElement?.querySelector(':scope > [data-sidebar-list-area]');
    if (!area) {
      buttonEl.disabled = true;
      buttonEl.title = '宿主未提供工作区列表容器。';
      return;
    }
    mount = area;
    headerButton = buttonEl;
    root = node('section','lm-side');
    root.setAttribute('aria-label','流眄增强侧栏');
    const tabs = new Map();
    const nav = node('div','lm-side-tabs');
    for (const [key,label] of [['tree','项目树'],['sections','分区'],['native','原生']]) {
      const control = button(label,() => updateMode(key));
      tabs.set(key,control);
      nav.append(control);
    }
    const create = symbol('plus','新建分区',() => changeSection());
    const refreshButton = symbol('rotate','刷新侧栏',refresh);
    nav.append(create,refreshButton);
    const tools = node('div','lm-side-tools');
    const search = node('input');
    search.type = 'search';
    search.placeholder = '定位项目、标题或标签';
    search.value = term;
    search.setAttribute('aria-label','定位项目、标题或标签');
    const find=()=>{
      if (term===search.value) return;
      term=search.value;
      searchFolds.clear();
      render();
    };
    search.addEventListener('input',event => {if (!event.isComposing) find();});
    search.addEventListener('compositionend',find);
    search.addEventListener('keydown',event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && search.value) {
        event.preventDefault();
        search.value = term = '';
        searchFolds.clear();
        render();
      }
      event.stopPropagation();
    });
    const archived = symbol('archive','显示已归档会话',() => {
      includeArchived = !includeArchived;
      archived.setAttribute('aria-pressed',String(includeArchived));
      render();
    });
    archived.setAttribute('aria-pressed',String(includeArchived));
    tools.append(search,archived);
    const edit = node('div','lm-side-editor');
    edit.hidden = true;
    const note = node('div','lm-side-error');
    note.hidden = true;
    note.setAttribute('role','alert');
    const body = node('div','lm-side-body');
    const viewport=mount.closest('[data-sidebar-scrollport]') || mount;
    refs = {tabs,tools,search,create,editor:edit,body,note,viewport};
    root.append(nav,tools,edit,note,body);
    mount.prepend(root);
    body.addEventListener('keydown',moveFocus);
    viewport.addEventListener('scroll',scheduleWindow,{capture:true,passive:true});
    const resize=new ResizeObserver(scheduleWindow);
    resize.observe(viewport);
    resize.observe(root);
    hostSearch = () => {
      const input = header.querySelector('input[type=text]');
      nativeSearch = !!input && input.tabIndex >= 0;
      syncMode();
      scheduleWindow();
    };
    const observer = new MutationObserver(hostSearch);
    const showOptions = event => {
      if (event.target.closest('button[aria-haspopup=menu]') && view !== 'native') updateMode('native');
    };
    header.addEventListener('click',showOptions,true);
    observer.observe(header,{attributes:true,attributeFilter:['tabindex'],childList:true,subtree:true});
    hostSearch();
    if (data) render();
    refresh();
    const mounted = root;
    const cleanup = () => {
      observer.disconnect();
      resize.disconnect();
      viewport.removeEventListener('scroll',scheduleWindow,true);
      header.removeEventListener('click',showOptions,true);
      mounted.remove();
      if (mounted === root) {
        cancelAnimationFrame(frame);frame=0;
        entries=[];mountedRows.clear();windowed=false;selectedId=undefined;
        ++serial;
        menuDeferred=false;renderedKey=null;requestController?.abort();
        root = refs = mount = headerButton = null;
        clearTimeout(reloadTimer);
        reloadTimer = null;
      }
    };
    detach = cleanup;
    return cleanup;
  }
  function HeaderAction() {
    const ref = React.useRef(null);
    React.useLayoutEffect(() => attach(ref.current), []);
    return React.createElement('button',{
      type:'button',ref,'aria-label':'显示原生列表',title:'显示原生列表',
      onClick:() => updateMode(view === 'native' ? beforeNative : 'native'),
    },React.createElement('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
      strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':'true'},
      React.createElement('path',{d:'M4 5h6v5H4zM14 14h6v5h-6zM7 10v7h7'})));
  }
  if (!React?.useLayoutEffect || !ctx.slots?.inject) throw new Error('增强侧栏需要 DSH 工作区标题操作插槽和 React。');
  cleanups.push(ctx.slots.inject(seat,() => ctx.slots.register({name:seat,id:'lumina-sidebar',order:900},HeaderAction)));
  if(contextMenus?.active?.subscribe)cleanups.push(contextMenus.active.subscribe(()=>{
    if(!menuActive())scheduleWindow();
    if(!menuActive()&&menuDeferred){menuDeferred=false;schedule();}
  }));
  for (const source of [workspaceStore,sessionStore]) {
    if (source?.subscribe) cleanups.push(source.subscribe(schedule));
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    detach();
    for (const release of cleanups.reverse()) release?.();
    data = null;
    expandedLists.clear();
    searchFolds.clear();
  }
  return {refresh,dispose};
}
/*
 * 原生 DSH 菜单。优先级为打开与复制、分类与分叉、独立确认的删除。
 * 字号、间距、主题、焦点、弹出定位和过渡均由 ContextMenus 持有。
 * 仅提供 16px 线性图标，图标标记 data-lm-menu-icon 供宿主侧检查。
 */
function createLuminaMenu(ctx, api) {
  const menus = ctx.get?.('contextMenus') || ctx.contextMenus;
  if (!menus?.register || !menus?.open) throw new Error('当前宿主未提供会话菜单服务。');
  const enabled = id => api.enabled(id) === true;
  const releases = [];
  let disposed = false;
  const paths = {
    preview:'M3 5h18v14H3zM9 5v14M12 9h6M12 13h4',
    copy:'M8 8h12v13H8zM4 16H3V3h12v1',
    move:'M3 18V5h6l3 3h9v4M12 17h9m-3-3 3 3-3 3',
    section:'M4 5h16v14H4zM4 10h16M9 10v9',
    tags:'M4 4h8l9 9-8 8-9-9zM9 9h.1',
    fork:'M6 4v16M6 13c0-5 12-1 12-8M15 8l3-3 3 3',
    window:'M11 5H4v15h15v-7M14 4h6v6M20 4l-9 9',
    delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  };
  const glyphKey = id => 'lumina.suite.' + id;
  const copies = [
    ['title','复制标题'], ['sessionId','复制会话 ID'], ['workingDirectory','复制当前工作目录'],
    ['sessionLink','复制会话链接'], ['markdown','复制为 Markdown'], ['lastRound','复制最近一轮对话'],
    ['allUserQuestions','复制全部用户提问'], ['allVisibleConversation','复制全部可见对话'],
  ];
  const requires = {manager:'会话管理器',multiWindow:'多窗口',worktree:' Git 工作树'};

  // The framework aborts the preparation signal before invoking a selected callback.
  // Capture primitive identity here; recheck feature ownership at execution instead.
  function resolve(target, signal) {
    const id = target?.sessionId;
    if (disposed || signal?.aborted || !enabled('contextMenu') || typeof id !== 'string' || !id.trim()) return [];
    const displayTitle = typeof target.displayTitle === 'string' ? target.displayTitle : '';
    function action(key, label, name, options = {}, feature) {
      const blocked = feature && !enabled(feature);
      return {
        id:key,
        label:blocked ? '去设置启用' + requires[feature] : label,
        failureLabel:'“' + label + '”未完成，请核对会话和宿主权限。',
        async run() {
          if (disposed || !enabled('contextMenu')) return;
          try {
            // A stale "enable" entry must never execute a write, even if another window enabled it.
            if (feature && (blocked || !enabled(feature))) {
              await api.openSettings({feature});
            } else if (name === 'preview') {
              await api.openManager({sessionId:id});
            } else {
              await api.action(name,[id],{...options,displayTitle});
            }
          } catch (err) {
            if (disposed) return;
            const message = String(err?.message || err || '操作未完成。');
            if (api.report) api.report(message);
            else if (menus.notify) menus.notify(message,false);
            else throw err;
          }
        },
      };
    }
    function row(item) {
      return {...item,icon:{key:glyphKey(item.id)}};
    }
    const forkChoices = [
      action('current','在当前工作区分叉','fork',{destination:'current'}),
      action('project','分叉到其他项目','fork',{destination:'project'}),
      action('worktree','分叉到新 Git 工作树','fork',{destination:'worktree'},'worktree'),
      action('cutoff','指定消息截止位置','fork',{destination:'current',chooseMessage:true}),
      action('new-window','分叉并在新窗口打开','fork',{destination:'current',newWindow:true},'multiWindow'),
    ];
    return [
      {...row(action('preview','在管理器中查看','preview',{},'manager')),separatorBefore:true},
      row({id:'copy',label:'复制',children:copies.map(([variant,label])=>action(variant,label,'copy',{variant}))}),
      row(action('move','移至项目…','move')),
      row(action('section','移至分区…','section')),
      row(action('tags','管理标签…','tags')),
      row({id:'fork',label:'分叉选项',children:forkChoices}),
      row(action('window','在新窗口中打开','window',{},'multiWindow')),
      // Only the uniform action router may preflight, confirm, re-check and execute this request.
      {...row(action('delete','永久删除…','delete')),danger:true,separatorBefore:true,afterContent:true},
    ];
  }

  function context(event, session) {
    if (disposed || !enabled('contextMenu') || !event || typeof session?.id !== 'string' || !session.id.trim()) return false;
    const target = {kind:'session',value:{sessionId:session.id,displayTitle:String(session.title || '')}};
    const el = event.currentTarget;
    const rect = el?.getBoundingClientRect?.();
    const keyboard = event.type !== 'contextmenu' || !(event.clientX || event.clientY);
    const point = keyboard ? {x:rect?.left ?? 0,y:rect?.bottom ?? 0} : {x:event.clientX,y:event.clientY};
    event.preventDefault();
    event.stopPropagation();
    const focus = el?.matches?.('button') ? el : el?.querySelector?.('button');
    focus?.focus({preventScroll:true});
    menus.open(target,point);
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    // Unregister only our providers. DSH also withdraws their active occurrence callbacks.
    for (const release of releases.splice(0).reverse()) release();
  }
  try {
    if (ctx.slots?.inject && api.React?.createElement) {
      const h = api.React.createElement;
      releases.push(ctx.slots.inject('contextMenu.icon',function* () {
        for (const [name,path] of Object.entries(paths)) {
          yield ctx.slots.register({name:'contextMenu.icon',key:glyphKey(name)},() =>
            h('svg',{'data-lm-menu-icon':name,width:16,height:16,viewBox:'0 0 24 24',
              fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round',
              'aria-hidden':true}, h('path',{d:path})));
        }
      }));
    }
    // A single provider per target keeps internal grouping stable and leaves built-in actions untouched.
    for (const target of ['session','sessionHeader']) {
      releases.push(menus.register({id:'lumina.suite',target,order:700,resolve}));
    }
  } catch (err) {
    dispose();
    throw err;
  }
  return {context,dispose};
}
// Use a native modal so the manager and the DSH composer become inert during review.
// An action is only committed by pressing the enabled submit button, never on close.
function createLuminaDialogs(api){
  let active=null,closed=false;
  function node(tag,cls,text){
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!=null)n.textContent=String(text);
    return n;
  }
  function button(text,fn,cls=''){
    const n=node('button','lm-control '+cls,text);n.type='button';
    if(fn)n.addEventListener('click',fn);
    return n;
  }
  function field(label,input){
    const n=node('label','lm-field');n.append(node('span','',label),input);return n;
  }
  function select(items,value){
    const n=node('select');
    for(const item of items)n.add(new Option(item.name??item.title??item.id,item.id));
    if(value!=null)n.value=value;
    return n;
  }
  function check(label,checked=false){
    const wrap=node('label','lm-dialog-check'),input=node('input');
    input.type='checkbox';input.checked=checked;wrap.append(input,node('span','',label));
    return {wrap,input};
  }
  function dialog({title,detail,submit,cancel='取消',danger=false,render}){
    if(active||closed)return Promise.reject(Error('请先完成当前操作。'));
    return new Promise((resolve,reject)=>{
      const prior=document.activeElement,box=node('dialog','lm-dialog');
      const heading=node('h2','',title);heading.id='lm-decision';
      box.setAttribute('aria-labelledby',heading.id);
      const body=node('div','lm-dialog-body'),actions=node('footer','lm-dialog-actions');
      const message=node('p','lm-dialog-message');
      message.hidden=true;message.setAttribute('role','alert');
      let settled=false;
      function finish(value,error){
        if(settled)return;
        settled=true;active=null;
        if(box.open)box.close();
        box.remove();
        if(prior?.isConnected)prior.focus({preventScroll:true});
        if(error)reject(error);else resolve(value);
      }
      function hint(text){message.textContent=text||'';message.hidden=!text;}
      const cancelButton=button(cancel,()=>finish(null));
      const accept=button(submit,null,danger?'lm-destructive':'lm-submit');
      actions.append(cancelButton);if(submit)actions.append(accept);
      const head=node('header','lm-dialog-head');head.append(heading);
      if(detail)head.append(node('p','',detail));
      box.append(head,body,message,actions);
      box.addEventListener('cancel',e=>{e.preventDefault();finish(null);});
      box.addEventListener('close',()=>finish(null));
      active=finish;
      try{
        const validate=render?.({body,actions,accept,hint,finish,cancelButton,title:heading,box})||(()=>true);
        accept.addEventListener('click',()=>{
          if(accept.disabled||settled)return;
          try{
            const value=validate();
            if(value!==false&&value!=null)finish(value);
          }catch(e){hint(e.message);}
        });
        document.body.append(box);box.showModal();
        (danger?cancelButton:body.querySelector('[autofocus],input:not(:disabled),select:not(:disabled),button:not(:disabled)')||cancelButton).focus({preventScroll:true});
      }catch(e){finish(null,e);}
    });
  }
  const activityName={turn:'对话运行中',subagent:'关联子代理运行中',job:'后台任务运行中',schedule:'有计划任务',other:'仍有活动'};
  function reviewRows(body,items,plan) {
    const list=node('ul','lm-review');
    const byId=new Map(items.map(row=>[row.id,row]));
    const parents=new Map((plan?.requiredParents||[]).map(row=>[row.id,row.title]));
    const flags=new Map();
    const mark=(ids,label)=>{for(const id of ids||[])flags.set(id,label);};
    if(plan){
      list.classList.add('lm-delete-list');
      mark(plan.attachedIds,'空闲 · 仍挂接');
      mark(plan.queuedIds,'有待处理输入');
      mark(plan.unknownIds,'状态未核实');mark(plan.readFailedIds,'读取不完整');mark(plan.missingIds,'缺失');
      mark(plan.runningIds,'运行中');
      for(const row of items)if(row.invalidAssociation)flags.set(row.id,'关联登记与会话记录不一致');
      mark(plan.blockingIds,plan.blockedReason==='reservation-failed'?'写锁占用':'需核对');
      for(const id of plan.windowIds||[])flags.set(id,[flags.get(id),'独立窗口占用'].filter(Boolean).join(' · '));
    }
    for(const row of items){
      const line=node('li');
      const title=node('strong','',row.title||row.id);
      const meta=[plan?.addedParents?.includes(row.id)?'新增父会话':row.relation==='sideConversation'?'侧对话':row.relation==='subagent'?'子代理':row.selected?'所选会话':'关联会话',
        row.archived?'已归档':'',!plan&&row.running===true?'正在运行':'',!plan&&row.missing?'缺失':'',!plan&&row.readFailed?'读取不完整':''].filter(Boolean);
      line.append(title,node('span','lm-review-type',meta.join(' · ')));
      if(plan){
        const flag=flags.get(row.id), parent=byId.get(row.via);
        if(row.via){
          const relation=parent?'父会话　'+(parent.title||parent.id):'父会话（本次未选）　'+(parents.get(row.via)||row.via);
          line.append(node('span','lm-review-parent',relation));
        }
        if(flag){
          const status=flag.startsWith('运行中')&&row.activityKinds?.length?
            flag.replace('运行中',row.activityKinds.map(key=>activityName[key]||'仍有活动').join('、')):flag;
          line.dataset.lmBlocked='';
          line.append(node('span','lm-review-blocked',status));
        }else if(row.registered&&!row.attached&&row.running===false){
          line.append(node('span','lm-review-parent','已登记 · 空闲'));
        }
      }
      line.append(node('code','',row.id));
      list.append(line);
    }
    body.append(list);
  }
  // 只发出用户明确选择的正常导航。保留管理器及勾选；切换后不自动预检、更不会执行。
  function offerSwitch(body,hint,items){
    const excluded=new Set(items.map(t=>t.id));
    const group=node('div','lm-delete-switch');
    const choose=button('切到其他会话',async()=>{
      choose.disabled=true;
      try{
        const data=await api.list({view:'active',limit:1000});
        if(!group.isConnected)return;
        const rows=(data.sessions||[]).filter(t=>!excluded.has(t.id)&&!t.archived&&!t.missing&&!t.readFailed&&
          !['subagent','side'].includes(t.origin)&&t.running===false);
        if(!rows.length){hint('未找到可切换的空闲会话。请保留选择，手动切到范围外的会话。');return;}
        const menu=select([{id:'',title:'选择待删范围外的空闲会话'},...rows.map(t=>({id:t.id,title:t.title||t.id}))],'');
        menu.setAttribute('aria-label','要切换到的会话');
        const switchTo=button('切换',async()=>{
          const id=menu.value;
          if(!id||excluded.has(id)||!rows.some(t=>t.id===id))return;
          switchTo.disabled=menu.disabled=true;
          try{
            await api.openSession(id);
            group.replaceChildren(node('p','lm-dialog-note','已请求切换。请等会话切换完成，再点“重新检查”。'));
          }catch(e){hint(e.message);switchTo.disabled=menu.disabled=false;}
        });
        switchTo.disabled=true;
        menu.addEventListener('change',()=>{switchTo.disabled=!menu.value;});
        group.replaceChildren(menu,switchTo);menu.focus();
      }catch(e){hint(e.message);}finally{choose.disabled=false;}
    });
    group.append(choose);body.append(group);
  }
  function pauseReview(plan,items,{after=false,requested=[]}={}){
    const detail=plan.message||plan.error||'无法核实全部目标。没有删除任何会话。';
    return dialog({title:after?'已停止删除':'已暂停整批删除',cancel:after?'返回核对':'保留所选会话',
      detail,submit:'重新检查',render:({body,finish,hint})=>{
        if(!after&&plan.releaseToken)body.append(button('释放空闲占用并复查',()=>finish('release')));
        if(plan.attachedIds?.length){
          if(typeof api.list==='function'&&typeof api.openSession==='function')offerSwitch(body,hint,items);
        }
        if(!after&&api.review&&api.enabled('manager')&&requested.length>0&&requested.length<=500&&
           (plan.attachedIds?.length||plan.windowIds?.length)){
          const stash=button('暂存勾选，稍后复查',async()=>{
            stash.disabled=true;
            try{
              const saved=await api.review.save(requested);
              api.report('已暂存 '+saved.count+' 条。重启后请在会话管理器中手动复查。');
              finish({status:'saved'});
            }catch(e){hint(e.message);stash.disabled=false;}
          });
          body.append(stash,node('p','lm-dialog-note','仅暂存原选的 '+requested.length+' 个会话 ID，有效期 24 小时。重启前请保存草稿，切到范围外并等待任务结束。重启后先打开会话管理器，暂不进入待删会话。'));
        }
        if((plan.windowIds?.length||plan.blockedReason==='windows/in-use'||plan.attachedIds?.length)&&
           api.desktopWindows?.()&&api.showWindowHub){
          body.append(button('打开窗口管理',()=>finish('windows')));
        }
        if(plan.requiredParentIds?.length){
          body.append(button('查看含父会话的删除范围',()=>finish('parents')));
        }
        if(plan.addedIds?.length)body.append(node('p','lm-dialog-note','新增关联　'+plan.addedIds.join('、')));
        if(plan.removedIds?.length)body.append(node('p','lm-dialog-note','已移出范围　'+plan.removedIds.join('、')));
        const shown=new Set(items.map(row=>row.id));
        const extras=[...(plan.blockingIds||[]),...(plan.runningIds||[]),...(plan.missingIds||[]),...(plan.unknownIds||[])].filter(id=>!shown.has(id));
        if(extras.length)body.append(node('p','lm-dialog-note','请核对　'+[...new Set(extras)].join('、')));
        if(items.length){
          if(after)body.append(node('p','lm-dialog-note','上次确认的清单'));
          reviewRows(body,items,plan);
        }
        body.append(node('p','lm-dialog-note','可返回取消勾选相应会话。重新检查只刷新清单，流眄不会停止任务或自动续删。'));
        return ()=>'retry';
      }});
  }
  async function remove(requested,{savedReview=false}={}){
    const original=new Set(requested);
    let ids=[...original];
    while(!closed){
      let plan;
      try{plan=await api.call('deletePlan',{ids});}
      catch(e){plan={blockedReason:e.code,message:e.message};}
      const items=plan.targets||[], count=items.length;
      const addedParents=ids.filter(id=>!original.has(id));
      if(addedParents.length){
        // 只允许补入当前仍是原选子代理祖先的记录。查看范围期间换父级也不能沿用旧父会话。
        const byId=new Map(items.map(t=>[t.id,t])), needed=new Set();
        for(const id of original){
          let row=byId.get(id);
          while(row?.relation==='subagent'&&row.via&&!needed.has(row.via)){
            needed.add(row.via);row=byId.get(row.via);
          }
        }
        if(items.length&&addedParents.some(id=>!needed.has(id))){
          if(plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
          const decision=await pauseReview({message:'父子关系已变化。请从原选会话重新检查，旧父会话不会保留在待删范围中。'},[]);
          if(decision!=='retry')return {status:'blocked'};
          ids=[...original];continue;
        }
      }
      const valid=plan.canDelete&&plan.status==='ready'&&plan.token&&count>0&&count===plan.confirmCount&&
        plan.selectedIds?.length===ids.length&&ids.every(id=>plan.selectedIds.includes(id)&&items.some(t=>t.id===id))&&
        new Set(items.map(t=>t.id)).size===count;
      if(!valid&&plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
      const result=valid?await confirmDelete({...plan,addedParents},items,savedReview):await pauseReview(plan,items,{requested:[...original]});
      if(plan.releaseToken){
        if(result==='release'){
          try{
            await api.call('releaseIdle',{token:plan.releaseToken,confirmed:true,targetIds:items.map(t=>t.id)});
          }catch(e){
            if(await pauseReview({message:e.message},items,{after:true})!=='retry')return {status:'blocked'};
          }
          continue;
        }
        api.call('cancelPlan',{token:plan.releaseToken}).catch(()=>{});
      }
      if(result==='retry'){ids=[...original];continue;}
      if(result==='parents'&&plan.requiredParentIds?.length){
        ids=[...new Set([...plan.requiredParentIds,...ids])];
        continue;
      }
      if(result==='windows')api.showWindowHub();
      return result?.status?result:{status:'blocked'};
    }
    return {status:'cancelled'};
  }
  async function confirmDelete(plan,items,savedReview){
    const count=items.length;
    const targets=items.map(t=>t.id);
    const extra=plan.addedParents.length;
    const originalCount=plan.selectedIds.length-extra;
    const source=savedReview?'本次复查暂存的 '+originalCount+' 条，未合并当前勾选。':
      (extra?'原选 ':'已选择 ')+originalCount+' 条，';
    const detail=source+(extra?'新增 '+extra+' 条父会话，':'')+'另含 ';
    const ask={title:'永久删除 '+count+' 条会话？',detail:detail+(count-plan.selectedIds.length)+' 条关联会话。请逐项核对。'};
    let submitted=false;
    try{
      const agreed=await dialog({...ask,danger:true,submit:'永久删除 '+count+' 条',render:({body,accept})=>{
        reviewRows(body,items,plan);
        const checkBox=check('我已核对完整清单。内容将直接删除，不经过回收站，无法撤销。');
        checkBox.input.addEventListener('change',()=>{accept.disabled=!checkBox.input.checked;});
        accept.disabled=true;
        const kept=plan.excludedForkIds?.length?'本次保留 '+plan.excludedForkIds.length+' 条未勾选的分叉。':'未勾选的普通分叉会保留。';
        body.append(node('p','lm-dialog-note',kept+'不删除工作目录、Git 工作树或分支。宿主逐组执行，遇到错误会停止，已完成的部分无法回滚。'),checkBox.wrap);
        return ()=>checkBox.input.checked;
      }});
      if(!agreed)return {status:'cancelled'};
      submitted=true;
      let result;
      try{
        result=await api.call('deleteExecute',{token:plan.token,confirmed:true,targetIds:targets});
      }catch(e){
        if(['windows/in-use','suite/busy','confirmation/invalid'].includes(e.code)){
          return pauseReview({blockedReason:e.code,message:e.message,windowIds:e.windowIds||[],
            blockingIds:e.sessionId&&!e.windowIds?.length?[e.sessionId]:[]},items,{after:true});
        }
        throw Error('未能核实删除结果，请刷新后核对清单。不会自动重试。'+e.message);
      }
      const completedIds=Array.isArray(result.deletedIds)?result.deletedIds:[];
      const ok=result.status==='deleted'&&completedIds.length===targets.length&&targets.every(id=>completedIds.includes(id));
      if(ok)api.report('已永久删除 '+completedIds.length+' 条会话。'+(result.warning||''));
      else if(!completedIds.length&&result.deleteCalls===0&&!result.unverifiedIds?.length&&!result.releaseFailedIds?.length)
        return pauseReview(result,items,{after:true});
      else await dialog({title:completedIds.length?'仅完成部分删除':'已停止删除',cancel:'返回核对',
        detail:result.message||result.error||'记录或状态有变化。请核对清单并重新确认。',render:({body,hint})=>{
          if(result.warning)hint(result.warning);
          for(const [label,rows] of [['正文已删除',completedIds],['保留或仍需核对',targets.filter(id=>!completedIds.includes(id))]]){
            if(rows.length){
              body.append(node('p','lm-dialog-note',label+'　'+rows.length+' 条'));
              reviewRows(body,items.filter(t=>rows.includes(t.id)),result);
            }
          }
        }});
      return {status:result.status,changed:completedIds.length>0,completedIds};
    }finally{
      if(!submitted&&plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
    }
  }
  const variants=[['title','标题'],['sessionId','会话 ID'],['workingDirectory','当前工作目录'],['sessionLink','会话链接'],
    ['markdown','Markdown'],['lastRound','最近一轮对话'],['allUserQuestions','全部用户提问'],['allVisibleConversation','全部可见对话']];
  async function copy(id,variant){
    if(!variant)variant=await dialog({title:'复制会话内容',cancel:'取消',render:({body,finish})=>{
      const grid=node('div','lm-options');
      for(const [key,label] of variants)grid.append(button(label,()=>finish(key)));
      body.append(grid);
    }});
    if(!variant)return {};
    const key=variants.find(([k])=>k===variant);
    if(!key)throw Error('无法识别的复制选项。');
    const data=await api.call('copy',{id});
    if(data.sessionId!==id)throw Error('会话已变化，已取消复制。');
    let text=data[variant];
    if(variant==='sessionLink')text=api.sessionLink(id);
    else if(Array.isArray(text))text=text.map(row=>typeof row==='string'?row:(row.role==='user'?'用户':'助手')+'　'+row.text).join('\n\n');
    if(typeof text!=='string'||!text.trim())throw Error('所选内容为空，剪贴板保持不变。');
    try{
      await navigator.clipboard.writeText(text);
      api.report('已复制'+key[1]+(variant==='sessionLink'?'。可粘贴到本机流眄管理器搜索框打开。':''));
    }catch{
      await dialog({title:'请手动复制'+key[1],detail:'宿主没有允许写入剪贴板，使用 Ctrl+C 复制下方选中文本。',cancel:'完成',render:({body})=>{
        const area=node('textarea');area.autofocus=true;area.readOnly=true;area.value=text;area.rows=7;
        area.setAttribute('aria-label','要复制的内容');body.append(area);requestAnimationFrame(()=>area.select());
      }});
    }
    return {};
  }
  return {node,button,check,field,select,dialog,reviewRows,copy,remove,get active(){return !!active;},dispose(){closed=true;active?.(null);}};
}
/*
 * 共用原生 dialog 处理单条行与管理器批量操作。主信息为被选会话、影响范围和目标。
 * 仅主线的确认按钮允许写入。沿用 --lm-page / --lm-tone / --lm-br 和宿主焦点恢复。
 */
function createLuminaOrganize(api,ui) {
  const {node,button,check,field,select,dialog,reviewRows} = ui;
  const labels = {section:'移至分区',tags:'管理标签',move:'移至项目',archive:'归档',restore:'恢复'};
  const validId = value => typeof value === 'string' && !!value.trim() && value === value.trim();
  const clean = value => String(value || '').trim().normalize('NFC');
  const validName = name => !!name && name.length <= 64 && !/[\x00-\x1f\x7f]/.test(name);
  const errorText = err => String(err?.message || err || '宿主没有返回错误说明。');
  const cancelled = () => ({status:'cancelled',changed:false,completedIds:[]});
  const note = text => node('p','lm-dialog-note',text);
  const rowTitle = row => row.title || row.id;
  function review(body,rows,label='核对会话') {
    body.dataset.lmOrganize='';
    if (!rows.length) return;
    if (rows.length === 1 && label === '核对会话') {
      const row=rows[0],head=node('div','lm-org-target');
      head.append(node('strong','',rowTitle(row)),node('code','',row.id));
      body.append(head);
      return;
    }
    const details=node('details','lm-org-list');
    details.append(node('summary','',label+' · '+rows.length+' 条'));
    const render=()=>reviewRows(details,rows.map(row=>({...row,selected:true})));
    if(rows.length<=4){details.open=true;render();}
    else details.addEventListener('toggle',render,{once:true});
    body.append(details);
  }
  function pair(body,entries) {
    const meta=node('dl','lm-org-meta');
    for(const [label,value] of entries)meta.append(node('dt','',label),node('dd','',value || '未提供'));
    body.append(meta);
  }
  async function reportIncomplete(rows,reason,completedIds=[],status='blocked',changed=false) {
    const done = new Set(completedIds);
    await dialog({
      title:done.size ? '已完成 '+done.size+' 条，仍需核对 '+(rows.length-done.size)+' 条' : '操作未完成',
      detail:reason || '请刷新后核对会话状态。',cancel:'返回核对',
      render:({body})=>{
        review(body,rows.filter(row=>!done.has(row.id)),'保留选择');
        review(body,rows.filter(row=>done.has(row.id)),'已完成');
        body.append(note('不会自动重试。请核对实际状态后再决定是否继续。'));
      },
    });
    return {status,changed:changed || done.size>0,completedIds:[...done]};
  }
  function uncertain(rows,err) {
    // Refresh the data, retaining every unverified selection. Never resubmit a write.
    return reportIncomplete(rows,'未能核实写入结果。'+errorText(err),[],'partial',true);
  }
  async function targets(ids,opts) {
    const map = new Map();
    for(const row of [...(opts.sessions || []),opts.session])if(row?.id)map.set(row.id,row);
    const result=[];
    for(const id of ids) {
      const row=map.get(id) || await api.call('source',{id});
      if(row?.id!==id)throw Error('宿主返回的会话 ID 与所选目标不一致，已停止操作。');
      result.push({...row,title:row.title || (ids.length===1 ? opts.displayTitle : '')});
    }
    return result;
  }
  async function classify(rows,payload,message,noChange,created='') {
    const ids=rows.map(row=>row.id);
    let result;
    try { result=await api.classify({...payload,ids}); }
    catch(err) { return uncertain(rows,(created ? '已新建分区「'+created+'」，请核对会话归属。' : '')+errorText(err)); }
    const changed=result?.changedIds;
    // classify is atomic. No-op rows are intentionally absent from changedIds.
    const requests=new Set(ids);
    if(result?.op!==payload.op || !Array.isArray(changed) || changed.some(id=>!requests.has(id))) {
      return uncertain(rows,'分类回执与提交的会话不一致。');
    }
    api.report(changed.length ? message+' · '+changed.length+' 条' : noChange);
    return {status:'done',completedIds:ids,changed:!!created || !!changed.length};
  }
  async function section(rows,sections) {
    const same=rows.every(row=>row.sectionId===rows[0].sectionId);
    const present=sections.find(item=>item.id===rows[0].sectionId);
    const choice=await dialog({title:'移至分区',detail:'每条会话只能属于一个分区。项目、执行目录和标签保持不变。',
      submit:'确认移动',render:({body,hint,accept})=>{
        review(body,rows);
        const list=select([
          {id:'',name:'请选择目标分区'},
          ...sections.map(item=>({id:'section:'+item.id,name:item.name})),
          {id:'none',name:'移出分区'},{id:'new',name:'新建分区…'},
        ],'');
        list.options[0].disabled=true;
        const input=node('input');
        input.type='text';input.placeholder='输入 1 至 64 个字符';input.autocomplete='off';
        const editor=field('新分区名称',input);
        const update=()=>{
          const value=clean(input.value);
          let warning='';
          editor.hidden=list.value!=='new';
          if(list.value==='new') {
            if(value && !validName(value))warning='分区名最多 64 个字符，不能包含控制字符。';
            else if(sections.some(item=>clean(item.name)===value))warning='此分区已存在，请直接选择。';
          }
          hint(warning);
          accept.disabled=!list.value || !!warning || (list.value==='new' && !value);
          accept.textContent=list.value==='new' ? '新建并移入' : list.value==='none' ? '移出分区' : '确认移动';
        };
        body.append(note('当前分区　'+(same ? present?.name || (rows[0].sectionId ? '原分区不可用' : '未分区') : '所选会话分属不同分区')),
          field('目标分区',list),editor);
        list.addEventListener('change',()=>{update();if(!editor.hidden)input.focus();});
        input.addEventListener('input',update);
        update();
        return ()=>{
          update();
          if(accept.disabled)return false;
          if(list.value==='new')return {name:clean(input.value)};
          if(list.value==='none')return {sectionId:null};
          const target=sections.find(item=>'section:'+item.id===list.value);
          return target ? {sectionId:target.id} : false;
        };
      }});
    if(!choice)return cancelled();
    let sectionId=choice.sectionId;
    if(choice.name){
      let created;
      try{ created=await api.classify({op:'create',name:choice.name}); }
      catch(err){return uncertain(rows,err);}
      if(created?.op!=='create' || !validId(created.id) ||
        !created.sections?.some(item=>item.id===created.id && clean(item.name)===choice.name)) {
        return uncertain(rows,'无法核实新分区，已暂停移入。');
      }
      sectionId=created.id;
    }
    return classify(rows,{op:'assign',sectionId},sectionId ? '已移至分区' : '已移出分区',
      '所选会话的分区无需更改。',choice.name);
  }

  async function tags(rows,catalog,batch) {
    const many=rows.length>1 || !!batch;
    const assigned=[...new Set(rows.flatMap(row=>row.tags || []).map(clean).filter(Boolean))];
    const known=[...new Set([...assigned,...catalog.map(clean).filter(Boolean)])];
    const payload=await dialog({title:many ? '批量管理标签' : '管理标签',detail:'输入一个标签后按 Enter 添加，也可以点选已有标签。',
      submit:'保存标签',render:({body,hint,accept})=>{
        review(body,rows);
        const mode=select([{id:'add',name:'添加标签'},{id:'remove',name:'移除标签'},{id:'replace',name:'替换全部标签'}],
          many ? 'add' : 'replace');
        const selected=node('div','lm-org-chips'),available=node('div','lm-org-chips');
        const input=node('input');input.type='text';input.placeholder='每个标签最多 64 个字符';
        input.setAttribute('aria-label','标签名称');input.autocomplete='off';
        const add=button('添加',()=>append(clean(input.value)));
        const line=node('div','lm-org-entry');line.append(input,add);
        const legend=note('已有标签');
        const clear=check('确认清空当前标签');
        const description=note('');
        const chips=new Map([['replace',new Set(many ? [] : assigned)],['add',new Set()],['remove',new Set()]]);
        const current=()=>chips.get(mode.value);
        const pending=()=>new Set([...current(),...(clean(input.value) ? [clean(input.value)] : [])]);
        function append(name) {
          if(!validName(name))return;
          current().add(name);
          input.value='';
          clear.input.checked=false;
          renderChips();
          input.focus();
        }
        function update(){
          const typed=clean(input.value),values=pending();
          const bad=Array.from(values).some(value=>!validName(value));
          const replacing=mode.value==='replace',empty=values.size===0;
          const needsConsent=replacing && (many || empty);
          hint(bad ? '每个标签限 1 至 64 个字符，不能包含控制字符。' : '');
          add.disabled=!typed || bad;
          clear.wrap.hidden=!needsConsent;
          clear.wrap.lastElementChild.textContent=empty ? '确认清空所选会话的所有标签' : '确认用同一组标签替换所选会话的原有标签';
          description.textContent=replacing ?
            '保存后只保留这里列出的标签。' : mode.value==='add' ?
            '保留原标签，已存在的标签不会重复添加。' : '只移除列出的标签，其余标签保持不变。';
          accept.textContent=replacing && empty ? '清空标签' : '保存标签';
          accept.disabled=bad || (!replacing && empty) || (needsConsent && !clear.input.checked);
          available.replaceChildren();
          const names=mode.value==='remove' ? assigned : known;
          const prefix=typed.toLowerCase();
          for(const name of names){
            if(current().has(name) || !name.toLowerCase().includes(prefix))continue;
            const option=button(name,()=>append(name),'lm-org-chip');
            option.setAttribute('aria-label','选择标签 '+name);
            available.append(option);
            if(available.childElementCount===12)break;
          }
          legend.hidden=available.hidden=!available.childElementCount;
        }
        function renderChips(){
          selected.replaceChildren();
          for(const value of current()){
            const chip=button(value+' ×',()=>{
              current().delete(value);
              clear.input.checked=false;
              renderChips();
              input.focus();
            },'lm-org-chip lm-org-picked');
            chip.setAttribute('aria-label','取消选择标签 '+value);
            selected.append(chip);
          }
          selected.hidden=!selected.childElementCount;
          update();
        }
        input.addEventListener('input',()=>{clear.input.checked=false;update();});
        input.addEventListener('keydown',event=>{
          if(event.key!=='Enter' || event.isComposing || event.keyCode===229)return;
          event.preventDefault();
          if(!add.disabled)append(clean(input.value));
        });
        mode.addEventListener('change',()=>{clear.input.checked=false;renderChips();});
        clear.input.addEventListener('change',update);
        body.append(field('操作方式',mode),description,selected,line,legend,available,clear.wrap);
        renderChips();
        return ()=>{
          update();
          return accept.disabled ? false : {op:'tags',mode:mode.value,tags:[...pending()]};
        };
      }});
    if(!payload)return cancelled();
    return classify(rows,payload,'已更新标签','所选会话的标签无需更改。');
  }

  async function archive(rows,name) {
    const ids=rows.map(row=>row.id),restoring=name==='restore',label=labels[name];
    const approved=await dialog({title:label+' '+rows.length+' 条会话？',submit:'确认'+label,
      detail:restoring ? '会话将回到未归档列表。' : '归档后仍可在管理器中预览和恢复。',
      render:({body})=>{
        review(body,rows);
        if(!restoring)body.append(note('独立 Git 工作树及本地修改需要保留。若无法确认保留策略，将暂停归档。清理工作树需要单独确认。'));
        if(ids.length>1)body.append(note('遇到错误时停止，已完成的操作不会自动回滚。'));
        return ()=>true;
      }});
    if(!approved)return cancelled();
    let result;
    try{ result=await api.call(name,{ids}); }
    catch(err){return uncertain(rows,err);}
    const wanted=new Set(ids);
    if(result?.status==='blocked' && !result.completedIds?.length)return reportIncomplete(rows,result.message || result.error);
    if(!Array.isArray(result?.completedIds) || result.completedIds.some(id=>!wanted.has(id))) {
      return uncertain(rows,result?.message || '完成清单与所选目标不一致。');
    }
    const completed=[...new Set(result.completedIds)];
    if(result.status==='done' && completed.length===ids.length) {
      api.report(result.message || '已'+label+' '+completed.length+' 条会话。');
      return {status:'done',changed:true,completedIds:completed};
    }
    if(completed.length===ids.length)return uncertain(rows,result.message || '请核对实际会话状态。');
    return reportIncomplete(rows,result.message || result.error,completed,completed.length ? 'partial' : 'blocked');
  }

  async function move(row,workspaces) {
    const here=workspaces.find(w=>w.id===row.projectId);
    const options=workspaces.filter(w=>validId(w.id) && w.path && (w.id!==row.projectId ||
      (row.workingDirectory && w.path!==row.workingDirectory)));
    if(!options.length)return reportIncomplete([row],'没有其他可用项目。请先在 DSH 中注册目标工作区。');
    const choice=await dialog({title:'移至项目',detail:'默认只更改项目归属。会话 ID 和历史保持不变，不搬动项目文件。',
      submit:'检查移动条件',render:({body,accept})=>{
        review(body,[row]);
        pair(body,[['原项目',here?.title || row.projectId || '未归属项目'],['原工作目录',row.workingDirectory]]);
        const list=select([{id:'',name:'请选择目标项目'},...options.map(w=>({id:w.id,name:(w.title || w.path)+(w.id===row.projectId?' · 返回本项目主目录':'')}))],'');
        list.options[0].disabled=true;
        const target=note('');
        const sync=check('同步切换到目标工作目录');
        const notice=note('');
        const update=()=>{
          const ws=options.find(w=>w.id===list.value);
          target.textContent=ws ? '目标路径　'+ws.path : '';
          target.hidden=!ws;
          const back=!!ws && ws.id===row.projectId;
          accept.disabled=!ws||(back&&!sync.input.checked);
          notice.textContent=sync.input.checked ? '后续会话使用目标目录。旧终端不会自动切换目录。' : back ? '请勾选切换目录。当前项目归属不变，原工作树会保留。' : '会话将继续使用原工作目录。';
        };
        list.addEventListener('change',update);sync.input.addEventListener('change',update);
        body.append(field('目标项目',list),target,sync.wrap,notice);update();
        return ()=>list.value ? {projectId:list.value,switchDirectory:sync.input.checked} : false;
      }});
    if(!choice)return cancelled();
    const id=row.id;
    const plan=await api.call('movePlan',{id,...choice});
    let submitted=false;
    try{
      if(!plan || plan.status!=='ready' || plan.canMove!==true || !validId(plan.token)) {
        return await reportIncomplete([row],plan?.message || plan?.reason || '宿主无法核实会话活动、权限或目标路径。');
      }
      if(plan.sessionId!==id || plan.targetProjectId!==choice.projectId ||
        plan.switchDirectory!==choice.switchDirectory || plan.keepId!==true || !plan.targetPath) {
        return await reportIncomplete([row],'预检结果与所选会话、项目或目录选项不一致，已停止移动。');
      }
      const target=options.find(w=>w.id===choice.projectId);
      const confirmed=await dialog({title:choice.switchDirectory ? '确认移动并切换目录' : '确认仅更改项目归属',
        detail:plan.message || '请核对预检后返回的路径。',submit:'确认移动',
        render:({body})=>{
          review(body,[{...row,title:plan.title || row.title}]);
          pair(body,[['原工作目录',plan.sourcePath],...(plan.resolvedSource?[[ '原目录实际指向',plan.resolvedSource ]]:[]),['目标项目',target?.title || choice.projectId],
            ['目标路径',plan.targetPath],['移动后工作目录',choice.switchDirectory ? plan.targetPath : plan.sourcePath]]);
          body.append(note('会话 ID 和历史保持不变。旧终端不会自动切换目录。'));
          return ()=>true;
        }});
      if(!confirmed)return cancelled();
      submitted=true;
      let result;
      try{ result=await api.call('moveExecute',{token:plan.token,targetIds:[id],confirmed:true}); }
      catch(err){return uncertain([row],err);}
      if(result?.sessionId && result.sessionId!==id)return uncertain([row],'宿主返回了其他会话的移动结果。');
      if(result?.status==='done' && result.ok===true && result.sessionId===id && result.projectId===choice.projectId) {
        api.report(result.message || (choice.switchDirectory ? '已移动并切换会话工作目录。旧终端不会自动切换目录。' : '已更改项目归属，工作目录保持不变。'));
        return {status:'done',changed:true,completedIds:[id]};
      }
      const status=result?.status;
      const details=[result?.message || result?.reason || '无法确认移动结果。',
        result?.restored===true ? '宿主已恢复原位置。' : '',
        result?.restoreError ? '恢复失败。'+result.restoreError : '',
        result?.projectId ? '当前项目　'+result.projectId : '',
        result?.workingDirectory ? '当前工作目录　'+result.workingDirectory : ''];
      return reportIncomplete([row],details.filter(Boolean).join('\n'),[],status || 'partial',status!=='blocked');
    }finally{
      if(!submitted && plan?.token){
        try{ await api.call('cancelPlan',{token:plan.token}); }catch{ /* An unused plan expires server-side. */ }
      }
    }
  }

  return async function organize(name,ids,options={}) {
    if(!Object.hasOwn(labels,name))throw Error('无法识别会话操作。');
    if(!Array.isArray(ids) || !ids.length || !ids.every(validId))throw Error('请先选择明确的会话。');
    const unique=[...new Set(ids)];
    if(name==='move' && unique.length!==1)throw Error('请逐条移动会话，以便核对原目录和目标路径。');
    const rows=await targets(unique,options);
    if(rows.some(row=>row.missing || row.readFailed))return reportIncomplete(rows,'部分会话缺失或读取不完整，请刷新后核对。');
    if(name==='archive' || name==='restore')return archive(rows,name);
    const fieldName={tags:'tags',section:'sections',move:'workspaces'}[name];
    let catalog=options[fieldName];
    if(!Array.isArray(catalog)){
      const data=await api.list({limit:1});
      catalog=data?.[fieldName];
    }
    if(!Array.isArray(catalog))throw Error('无法读取'+({tags:'标签',section:'分区',move:'工作区'})[name]+'清单。');
    if(name==='section')return section(rows,catalog);
    if(name==='tags')return tags(rows,catalog,options.batch);
    return move(rows[0],catalog);
  };
}
/*
 * 先确定来源、截止点和新会话设置，再核对目标目录与文件。仅最后的确认可以创建分叉。
 * 沿用主线 dialog、--lm-tone 和 --lm-br。文件按页展开，用户标签与路径只写 textContent。
 */
function createLuminaFork(api,ui) {
  const {node,button,field,select,check,dialog}=ui;
  const pageSize=60;
  const valid=s=>typeof s==='string' && !!s.trim();
  const seq=n=>Number.isSafeInteger(n) && n>=0;
  const role=m=>m.role==='user' ? '用户' : '助手';
  const text=e=>String(e?.message || e || '宿主没有返回详细信息。');
  const note=s=>node('p','lm-dialog-note',s);
  const enabled=key=>api.enabled(key)===true;
  const cancelled=()=>({status:'cancelled',changed:false});
  const destinationLabels={current:'当前工作区',project:'其他项目',worktree:'新 Git 工作树'};
  const openingLabels={current:'在当前窗口打开',new:'在新窗口打开',later:'仅创建，稍后打开'};
  const presetName=row=>row?.name && row.name!==row.id ? row.name+' · '+row.id : row?.id;
  const modelName=row=>(row?.name && row.name!==row.model ? row.name+' · ' : '')+row.provider+' / '+row.model;
  const labels=map=>Object.entries(map).map(([id,name])=>({id,name}));
  const route=items=>new Map(items.map(item=>[item.id,item]));
  function mark(body,step) {
    body.dataset.lmFork=step;
    body.parentElement.classList.add('lm-fork-dialog');
  }
  function facts(body,entries) {
    const list=node('dl','lm-fork-facts');
    for(const [key,value] of entries) {
      if(value==null || value==='')continue;
      const dd=node('dd','',value);
      dd.dir='auto';
      list.append(node('dt','',key),dd);
    }
    body.append(list);
  }
  function warnings(body,lines) {
    const unique=[...new Set((lines || []).filter(valid))];
    if(!unique.length)return;
    const list=node('div','lm-fork-warnings');
    for(const warning of unique)list.append(node('p','',warning));
    body.append(list);
  }
  function pair(first,second) {
    const box=node('div','lm-fork-pair');
    box.append(first,second);
    return box;
  }
  function back(actions,finish,save) {
    const edit=button('返回修改',()=>{save();finish({back:true});},'lm-fork-back');
    actions.prepend(edit);
  }
  function choices(items,selected,placeholder) {
    const list=select([{id:'',name:placeholder},...items],selected || '');
    list.options[0].disabled=true;
    if(list.selectedIndex<0)list.value='';
    return list;
  }
  function featureLink(feature,buttonText,finish) {
    return button(buttonText,()=>finish({feature}),'lm-fork-link');
  }
  async function configuration(id,data,draft) {
    const {source,models,presets,workspaces,messages,defaultCutoffSeq}=data;
    const others=workspaces.filter(w=>w.id!==source.projectId && valid(w.path));
    const workspace=workspaces.find(w=>w.id===source.projectId);
    const presetMap=route(presets);
    const gitEnabled=enabled('worktree'),windowEnabled=enabled('multiWindow');
    const gitAvailable=gitEnabled && data.gitAvailable===true;
    return dialog({title:'分叉会话',detail:'为新会话选择历史和配置。源会话、模型默认值和原工作目录保持不变。',
      submit:'核对分叉',render:({body,hint,accept,finish})=>{
        mark(body,'options');
        const origin=node('div','lm-fork-source');
        origin.append(node('strong','',draft.title || workspace?.title || '源会话'),node('code','',id));
        body.append(origin);
        warnings(body,data.warnings);

        const history=choices([],null,'选择要包含的截止消息');
        const search=node('input');search.type='search';search.placeholder='搜索消息内容或事件编号';
        search.setAttribute('aria-label','搜索截止消息');
        const snippet=note('');
        const searchLine=node('div','lm-fork-find');
        let offset=0;
        const newer=button('较新消息',()=>{offset-=pageSize;renderHistory(history.value);});
        const earlier=button('更早消息',()=>{offset+=pageSize;renderHistory(history.value);});
        const searchStatus=note('');
        searchStatus.setAttribute('role','status');
        searchLine.append(search,newer,earlier);
        searchLine.hidden=messages.length<=pageSize;
        searchStatus.hidden=searchLine.hidden;
        const historyBox=node('div','lm-fork-history');
        historyBox.append(searchLine,searchStatus,field('历史截止位置',history),snippet);
        body.append(historyBox);
        const messagesBySeq=new Map(messages.map(item=>[String(item.seq),item]));
        const newest=[...messages].reverse();
        function renderHistory(value) {
          history.replaceChildren(new Option('选择要包含的截止消息',''));
          history.options[0].disabled=true;
          if(seq(defaultCutoffSeq))history.add(new Option('最近已完成轮次 · 事件 #'+defaultCutoffSeq,'latest'));
          const query=search.value.trim().toLowerCase();
          const matched=query ? newest.filter(m=>('#'+m.seq+' '+role(m)+' '+m.text).toLowerCase().includes(query)) : newest;
          const visible=matched.slice(offset,offset+pageSize);
          const pinned=messagesBySeq.get(value);
          const extra=pinned && !visible.includes(pinned);
          if(extra)visible.unshift(pinned);
          for(const m of visible) {
            const line='#'+m.seq+' · '+role(m)+' · '+String(m.text || '[非文本消息]').slice(0,68);
            history.add(new Option(line,String(m.seq)));
          }
          history.value=value;
          if(history.selectedIndex<0)history.value='';
          earlier.disabled=matched.length<=offset+pageSize;
          newer.disabled=offset===0;
          searchStatus.textContent=(matched.length ? '从新到旧　'+(offset+1)+'–'+Math.min(offset+pageSize,matched.length)+' / '+matched.length :
            '没有匹配的消息。')+(extra ? '　已保留所选消息。' : '');
        }
        renderHistory(draft.history);
        search.addEventListener('input',()=>{offset=0;renderHistory(history.value);refresh();});

        const model=choices(models.map((row,index)=>({id:String(index),name:modelName(row)})),draft.model,'请选择可用模型');
        const preset=choices(presets.map(p=>({id:p.id,name:presetName(p)})),draft.preset,'请选择 Agent 预设');
        body.append(pair(field('新会话模型',model),field('Agent 预设',preset)));
        const dest=select(labels(destinationLabels),draft.destination);
        const opening=select(labels(openingLabels),draft.opening);
        body.append(pair(field('分叉位置',dest),field('创建后',opening)));
        const project=choices(others.map(w=>({id:w.id,name:w.title || w.path})),draft.project,'请选择已注册项目');
        const projectField=field('目标项目',project);
        const path=note('');
        const base=node('input');base.type='text';base.value=draft.base; base.autocomplete='off';
        base.placeholder='HEAD 或本地提交哈希';
        const baseField=field('起始提交',base);
        const settingsGit=featureLink('worktree','前往设置启用 Git 工作树',finish);
        const settingsWindow=featureLink('multiWindow','前往设置启用多窗口',finish);
        body.append(projectField,path,baseField,settingsGit,settingsWindow);

        function refresh(){
          const target=others.find(w=>w.id===project.value);
          const git=dest.value==='worktree',other=dest.value==='project';
          const selected=messagesBySeq.get(history.value);
          const cutoff=history.value==='latest' ? defaultCutoffSeq : selected?.seq;
          const message=selected || (seq(cutoff) ? newest.find(m=>m.seq<=cutoff) : null);
          snippet.textContent=message ? '包含 #'+message.seq+' '+role(message)+'　'+message.text :
            !messages.length ? '源会话没有可继承的消息。' :
            defaultCutoffSeq==null ? '暂无已完成轮次，请明确选择一条消息。' : '包含所选消息，之后的对话不会继承。';
          projectField.hidden=!other;
          baseField.hidden=!git || !gitAvailable;
          settingsGit.hidden=!git || gitEnabled;
          settingsWindow.hidden=opening.value!=='new' || windowEnabled;
          path.textContent=git ? '源仓库　'+source.workingDirectory+'。下一步核对新分支、目录和文件。' :
            '工作目录　'+(other ? target?.path || '请先选择目标项目' : source.workingDirectory);
          const disabledGit=git && !gitAvailable;
          const disabledWindow=opening.value==='new' && !windowEnabled;
          let reason='';
          if(disabledGit)reason=!gitEnabled ? 'Git 工作树已关闭，可前往设置启用。' : '宿主未挂载工作树服务，请改选普通工作区。';
          else if(disabledWindow)reason='多窗口已关闭，可前往设置启用。';
          else if(other && !others.length)reason='没有其他已注册且有本地目录的项目。';
          else if(git && !/^(?:HEAD|[0-9a-fA-F]{7,64})$/.test(base.value.trim()))reason='请输入 HEAD 或 7 至 64 位本地提交哈希。';
          else if(!models.length || !presets.length)reason='缺少可用模型或 Agent 预设，无法创建分叉。';
          hint(reason);
          accept.textContent=git ? '预览工作树' : '核对分叉';
          accept.disabled=!!reason || !seq(cutoff) || !message || !model.value ||
            !presetMap.has(preset.value) || (other && !target);
        }
        for(const el of [history,model,preset,dest,opening,project])el.addEventListener('change',refresh);
        base.addEventListener('input',refresh);
        refresh();
        return ()=>{
          refresh();
          if(accept.disabled)return false;
          const selected=models[Number(model.value)];
          if(!selected || !valid(selected.provider) || !valid(selected.model))return false;
          Object.assign(draft,{history:history.value,model:model.value,preset:preset.value,
            destination:dest.value,project:project.value,opening:opening.value,base:base.value.trim()});
          const target=dest.value==='project' ? others.find(w=>w.id===project.value) : workspace;
          const cutoff=history.value==='latest' ? defaultCutoffSeq : messagesBySeq.get(history.value).seq;
          const request={model:selected.model,provider:selected.provider,agentPreset:preset.value,
            targetProjectId:target?.id || source.projectId};
          if(history.value!=='latest')request.cutoffSeq=cutoff;
          return {request,cutoff,message:newest.find(m=>m.seq<=cutoff),
            target:target?.title || request.targetProjectId,
            directory:dest.value==='project' ? target.path : source.workingDirectory,
            preset:presetName(presetMap.get(preset.value)),model:modelName(selected)};
        };
      }});
  }

  // Keep large snapshots bounded. Page changes only rebuild this small list, retaining exact file names in a Set.
  function files(body,label,list,selected,onChange) {
    const details=node('details','lm-fork-files');
    const summary=node('summary'),content=node('div','lm-fork-content');
    const nav=node('div','lm-fork-find'),filter=node('input');
    const rows=node('div','lm-fork-paths');
    filter.type='search';filter.placeholder='按路径筛选';filter.setAttribute('aria-label','筛选'+label);
    let start=0,view=list;
    const previous=button('上一页',()=>{start-=pageSize;render();});
    const next=button('下一页',()=>{start+=pageSize;render();});
    const status=node('span','lm-dialog-note');
    nav.append(previous,status,next);
    function caption(){
      summary.textContent=label+' · '+(selected ? '已选 '+selected.size+' / ' : '')+list.length;
    }
    function render(){
      const fragment=document.createDocumentFragment();
      for(const path of view.slice(start,start+pageSize)){
        if(selected) {
          const option=check(path,selected.has(path));
          option.input.addEventListener('change',()=>{
            if(option.input.checked)selected.add(path);else selected.delete(path);
            caption();
            onChange();
          });
          fragment.append(option.wrap);
        } else fragment.append(node('code','',path));
      }
      if(!view.length)fragment.append(note('没有匹配的路径。'));
      previous.disabled=start===0;
      next.disabled=start+pageSize>=view.length;
      status.textContent=(start+1)+'–'+Math.min(start+pageSize,view.length)+' / '+view.length;
      nav.hidden=view.length<=pageSize;
      rows.replaceChildren(fragment);
      rows.scrollTop=0;
    }
    filter.addEventListener('input',()=>{
      const q=filter.value.toLowerCase();
      view=list.filter(s=>s.toLowerCase().includes(q));
      start=0;render();
    });
    if(list.length>12)content.append(filter);
    content.append(rows,nav);
    details.append(summary,content);body.append(details);caption();
    if(selected && list.length<=10){details.open=true;render();}
    else details.addEventListener('toggle',render,{once:true});
  }
  function transfer(body,git,prior) {
    const staged=check('带入已暂存修改（'+git.staged.length+'）',prior?.includeStaged ?? true);
    const unstaged=check('带入未暂存修改（'+git.unstaged.length+'）',prior?.includeUnstaged ?? true);
    const selected=new Set();
    const summary=note('');
    const update=()=>{
      const a=staged.input.checked ? git.staged.length : 0;
      const b=unstaged.input.checked ? git.unstaged.length : 0;
      summary.textContent='将带入　已暂存 '+a+' 项 · 未暂存 '+b+' 项 · 未跟踪 '+selected.size+' 项';
    };
    body.append(node('strong','lm-fork-heading','带入本地改动'),pair(staged.wrap,unstaged.wrap));
    staged.input.addEventListener('change',update);
    unstaged.input.addEventListener('change',update);
    if(git.staged.length)files(body,'已暂存文件',git.staged);
    if(git.unstaged.length)files(body,'未暂存文件',git.unstaged);
    if(git.untracked.length){
      body.append(note(prior?.untrackedSelected.length ? '已更新文件预览。请重新勾选需要的未跟踪文件。' :
        '未跟踪文件默认不带入。请逐项选择需要的文件。'));
      files(body,'未跟踪文件',git.untracked,selected,update);
    }
    body.append(summary);update();
    return ()=>({token:git.token,includeStaged:staged.input.checked,includeUnstaged:unstaged.input.checked,
      untrackedSelected:[...selected]});
  }
  function review(id,draft,plan,git) {
    return dialog({title:git ? '核对独立工作树' : '核对分叉',submit:'创建分叉',
      detail:'只为新会话设置工作目录和模型。请确认历史范围和目标项目。',
      render:({body,actions,hint,finish})=>{
        mark(body,'review');
        let readTransfer;
        back(actions,finish,()=>{if(readTransfer)draft.transfer=readTransfer();});
        facts(body,[['源会话',draft.title || id],['截止位置','事件 #'+plan.cutoff+' · 含 #'+plan.message.seq+' '+role(plan.message)+'　'+plan.message.text],
          ['目标项目',plan.target],['工作目录',git?.directory || plan.directory],['模型',plan.model],['Agent 预设',plan.preset],
          ['创建后',openingLabels[draft.opening]]]);
        if(git){
          facts(body,[['源仓库',git.workingDirectory],['原分支',git.sourceBranch || '分离的 HEAD'],['新分支',git.branch],
            ['起始提交',git.baseCommit],['当前 HEAD',git.headCommit]]);
          warnings(body,git.warnings);
          readTransfer=transfer(body,git,draft.transfer);
          body.append(note('仅更改新会话的工作目录。预览到 '+new Date(git.expiresAt).toLocaleTimeString('zh-CN')+' 有效。'));
        }
        return ()=>{
          if(git && !enabled('worktree')){hint('Git 工作树已关闭。请返回修改分叉方式。');return false;}
          if(git && git.expiresAt<=Date.now()){hint('文件预览已过期。请返回修改并重新预览。');return false;}
          if(draft.opening==='new' && !enabled('multiWindow')){hint('多窗口已关闭。请返回修改打开方式。');return false;}
          // A window ticket must be captured in this input event, before any await or RPC.
          const ticket=draft.opening==='new' ? api.windowIntent() : undefined;
          return {ticket,request:{...plan.request,...(readTransfer ? {git:readTransfer()} : {})}};
        };
      }});
  }
  async function blocked(error,preview=false) {
    const partial=!!error?.partial || !!error?.sessionId;
    await dialog({title:partial ? '分叉未全部完成' : preview ? '无法预览分叉' : '分叉未完成',
      cancel:'返回核对',render:({body})=>{
        mark(body,'error');
        warnings(body,[text(error)]);
        facts(body,[['新记录 ID',error?.sessionId],['工作目录',error?.directory],
          ['计划分支',error?.branch],['残留分支',error?.residualBranch===null ? '宿主未检测到' : error?.residualBranch]]);
        if(!preview)body.append(note('请核对会话列表和工作树的实际状态。不会自动重试、清理文件或切换到源目录。'));
      }});
    return {status:partial ? 'partial' : 'blocked',changed:partial,completedIds:[]};
  }
  function inspectGit(git,id) {
    const names=['staged','unstaged','untracked'];
    if(git?.sessionId!==id || !valid(git.token) || !Number.isFinite(git.expiresAt) ||
      git.expiresAt<=Date.now() || !valid(git.directory) || !valid(git.workingDirectory) || !valid(git.baseCommit) ||
      !valid(git.headCommit) || !valid(git.branch) || names.some(key=>!Array.isArray(git[key]) || !git[key].every(valid))) {
      throw Error('工作树预览缺失、过期或与源会话不符。请重新核对。');
    }
  }
  function verify(result,id,plan,git,request) {
    const hasId=valid(result?.sessionId) && result.sessionId!==id;
    const mismatch=()=>Object.assign(Error('分叉回执与已核对的历史、模型、预设、项目或文件范围不一致。已停止自动打开。'),
      {partial:true,sessionId:hasId ? result.sessionId : null,directory:result?.workingDirectory,branch:result?.git?.branch});
    if(!hasId || result.cutoffSeq!==plan.cutoff || !Number.isSafeInteger(result.messageCount) || result.messageCount<1 ||
      result.model!==request.model || result.provider!==request.provider ||
      result.agentPreset!==request.agentPreset || result.projectId!==request.targetProjectId ||
      !valid(result.workingDirectory) || !!result.git!==!!git)throw mismatch();
    if(git){
      const actual=result.git;
      const same=(files,expected)=>{
        if(!Array.isArray(files) || files.length!==expected.length)return false;
        const returned=new Set(files);
        return expected.every(name=>returned.has(name));
      };
      if(!actual.ok || !actual.sourceUnchanged || actual.baseCommit!==git.baseCommit ||
        actual.branch!==git.branch || actual.directory!==git.directory ||
        !same(actual.staged,request.git.includeStaged ? git.staged : []) ||
        !same(actual.unstaged,request.git.includeUnstaged ? git.unstaged : []) ||
        !same(actual.untracked,request.git.untrackedSelected))throw mismatch();
    }
  }

  async function completed(result,draft,ticket) {
    const id=result.sessionId,git=result.git;
    let method=draft.opening;
    const summary='已创建分叉 '+id+'，截止事件 #'+result.cutoffSeq+'，包含 '+result.messageCount+' 条消息。';
    let seen=false;
    for(;;){
      let problem='',navigate=false;
      if(method!=='later') {
        try{
          if(method==='new')await api.openWindow(id,ticket);
          else { await api.openSession(id);navigate=true; }
        }catch(err){problem=text(err);}
        if(!problem && (!git || seen)) {
          api.report(summary);
          return {changed:true,status:'done',navigate};
        }
      }
      const canOpen=method==='later' || !!problem;
      const decision=await dialog({title:problem ? '分叉已创建，打开失败' : '分叉已创建',
        detail:'截止事件 #'+result.cutoffSeq+' · 已继承 '+result.messageCount+' 条消息',
        submit:canOpen ? '在当前窗口打开' : null,cancel:'完成',
        render:({body,actions,finish,hint,accept})=>{
          mark(body,'complete');
          if(problem)warnings(body,[problem,'新会话已保留。再次打开只使用下方 ID，不会重复创建分叉。']);
          facts(body,[['新会话 ID',id],['工作目录',result.workingDirectory],['模型',modelName(result)],
            ['Agent 预设',result.agentPreset],['目标项目',result.projectId]]);
          if(git) {
            facts(body,[['已创建分支',git.branch],['起始提交',git.baseCommit]]);
            body.append(node('strong','lm-fork-heading','实际带入范围'));
            const keys=[['staged','已暂存文件'],['unstaged','未暂存文件'],['untracked','未跟踪文件']];
            body.append(note(keys.map(([key,label])=>label+' '+git[key].length+' 项').join(' · ')));
            for(const [key,label] of keys)if(git[key].length)files(body,label,git[key]);
          }
          if(canOpen && enabled('multiWindow')) {
            const retry=button(method==='new' ? '重新打开新窗口' : '在新窗口打开',()=>{
              if(!enabled('multiWindow')){hint('多窗口已关闭。');return;}
              try{finish({opening:'new',ticket:api.windowIntent()});}catch(err){hint(text(err));}
            });
            actions.insertBefore(retry,accept);
          }
          return ()=>({opening:'current'});
        }});
      if(!decision)return {status:'done',changed:true,navigate};
      seen=true;
      method=decision.opening;
      ticket=decision.ticket;
    }
  }
  let busy=false;
  return async function fork(id,options={}) {
    if(!valid(id))throw Error('请选择要分叉的会话。');
    if(busy || ui.active)throw Error('请先完成当前分叉或对话框操作。');
    busy=true;
    try{
      let data;
      try{
        data=await api.call('forkOptions',{id});
        if(data?.source?.id!==id || !valid(data.source.workingDirectory) ||
          !['models','presets','workspaces','messages'].every(key=>Array.isArray(data[key])) ||
          !data.messages.every(m=>seq(m.seq)))throw Error('无法核实源会话、工作目录或已保存的历史。');
      }catch(err){return blocked(err,true);}
      const {source,models,presets}=data;
      const modelIndex=models.findIndex(m=>m.model===source.model && m.provider===source.provider);
      const draft={
        title:source.title || (options.session?.id===id && options.session.title) || options.displayTitle || '',
        destination:Object.hasOwn(destinationLabels,options.destination) ? options.destination : 'current',
        opening:options.newWindow ? 'new' : 'current',
        history:options.cutoffSeq!==undefined ? String(options.cutoffSeq) : options.chooseMessage ? '' : 'latest',
        model:modelIndex<0 ? '' : String(modelIndex),
        preset:presets.some(p=>p.id===source.agentPreset) ? source.agentPreset : '',
        base:'HEAD',project:'',
      };
      for(;;){
        const plan=await configuration(id,data,draft);
        if(!plan)return cancelled();
        if(plan.feature){await api.openSettings({feature:plan.feature});return cancelled();}
        let git;
        if(draft.destination==='worktree'){
          try{
            git=await api.call('gitPreview',{id,options:{baseCommit:draft.base}});
            inspectGit(git,id);
          }catch(err){return blocked(err,true);}
        }
        const approved=await review(id,draft,plan,git);
        if(!approved)return cancelled();
        if(approved.back)continue;
        let result;
        try {
          result=await api.call('fork',{id,options:approved.request,expectedCutoffSeq:plan.cutoff});
          verify(result,id,plan,git,approved.request);
        }catch(err){return blocked(err);}
        return await completed(result,draft,approved.ticket);
      }
    }finally{busy=false;}
  };
}
/*
 * DSH settings.section 内容，由宿主负责导航、滚动、关闭和弹层。
 * 先展示当前组合和应用差异，再列实际开关，末尾提供动效与旧工具入口。
 * 主操作只留给应用或编辑确认。使用 --lumina-*、--dsw-alias-* 和原生设置行尺寸。
 */
function createLuminaSettings(api) {
  const {createElement:h,useId,useState,useRef,useEffect,useLayoutEffect} = api.React;
  const hints = {
    appearance:'切换琥珀皮肤与 DSH 原生外观。',
    mascot:'显示桌宠，保留原有衣装和角色设置。',
    sidebar:'按项目层级和自定义分区整理会话。关闭后恢复原生侧栏。',
    manager:'检索、预览并批量整理会话，包括归档记录。',
    contextMenu:'为右键和省略号菜单添加复制、分类、分叉等操作。',
    multiWindow:'按需开启独立工作区。关掉此项不会关闭现有窗口。',
    worktree:'在独立的 Git 工作树中分叉会话和迁移改动。',
  };
  const motionChoices = [['auto','跟随系统'],['reduced','减弱'],['off','关闭']];
  const confirmNames = {save:'保存预设',copy:'保存副本',rename:'确认改名',update:'确认更新',delete:'确认删除'};
  const isNaming = op => ['save','copy','rename'].includes(op);
  const text = err => String(err?.message || err || '设置未能保存，请重试。');
  const fingerprint = p => p ? JSON.stringify([p.id,p.name,p.builtin,p.switches]) : '';

  function UpdatePanel(){
    const [data,setData]=useState(null),[running,setRunning]=useState('');
    const [confirm,setConfirm]=useState(null),[error,setError]=useState('');
    const active=useRef(false),serial=useRef(0);
    async function send(action='status',fields={}){
      const id=++serial.current;
      setRunning(action); setError(''); setConfirm(null);
      try{
        const next=await api.updates({action,...fields});
        if(active.current&&id===serial.current)setData(next);
      }catch(e){
        if(active.current&&id===serial.current)setError(action==='install'
          ?'插件可能正在重新加载。请在 DSH 插件页核对已安装的版本。':text(e));
      }finally{if(active.current&&id===serial.current)setRunning('');}
    }
    useEffect(()=>{
      active.current=true; send();
      return ()=>{active.current=false;serial.current++;};
    },[]);
    useEffect(()=>{
      if(!data?.installing&&!data?.checking)return;
      const timer=setTimeout(()=>send(),2500);return ()=>clearTimeout(timer);
    },[data]);
    const remote=data?.source==='github';
    const labels={github:'GitHub 固定提交',local:'本地或其他来源',unavailable:'等待插件重新加载',unsupported:'当前宿主不支持更新'};
    const busy=!!running||data?.checking||data?.installing, locked=busy||data?.restart;
    const control=(label,click,disabled=false,more={})=>h('button',{type:'button',className:'lm-set-button',onClick:click,disabled:!!disabled,...more},label);
    const sourceMsg=!remote&&data?.source==='local'?'当前为离线包或开发目录。可检查版本，切换到 GitHub 固定提交后才能自动安装。':'';
    const choice=mode=>mode==='auto'?setConfirm({mode}):send('set',{mode,revision:data.revision});
    return h('section',{className:'lm-set-group lm-release','aria-label':'版本与更新'},
      h('div',{className:'lm-set-heading'},h('h3',null,'版本与更新'),
        data&&h('span',{className:'lm-set-muted'},labels[data.source])),
      h('div',{className:'lm-set-pane'},
        h('div',{className:'lm-set-row'},
          h('div',{className:'lm-set-caption'},
            h('strong',null,'流眄 '+(data?.current||luminaSuiteVersion)),
            h('p',{className:'lm-set-muted'},data?.checkedAt?'上次成功检查 '+new Date(data.checkedAt).toLocaleString():'从 GitHub 检查兼容的正式版和 Beta 版本。'),
            sourceMsg&&h('p',{className:'lm-set-muted'},sourceMsg)),
          control(running==='check'?'检查中…':'检查更新',()=>send('check'),locked||!!confirm)),
        remote && h('div',{className:'lm-set-row lm-set-motion'},
          h('div',{className:'lm-set-caption'},h('strong',null,'自动更新'),
            h('p',{className:'lm-set-muted'},'启动约一分钟后检查，之后每 12 小时检查。只向 GitHub 请求公开版本信息，不上传会话。')),
          h('div',{className:'lm-set-segments',role:'group','aria-label':'更新方式'},
            [['off','手动'],['check','仅检查'],['auto','自动安装']].map(([v,label])=>
              control(label,()=>choice(v),locked||!!confirm,{key:v,'aria-pressed':data.mode===v})))),
        (busy||data?.message||error||data?.candidate||confirm) && h('div',{className:'lm-set-row lm-release-message'},
          h('div',{className:'lm-set-caption'},
            data?.candidate&&h('strong',null,'可更新到 '+data.candidate.version+' · '+data.candidate.commit.slice(0,7)),
            h('p',{className:error?'lm-set-error':'lm-set-muted',role:error?'alert':'status'},
              error||(running==='install'||data?.installing?'正在更新，请保持 DSH 开启…':running==='check'?'正在核对发布标签和兼容性…':data?.message||'')),
            confirm&&h('p',{className:'lm-set-muted'},confirm.mode
              ?'确认后将允许流眄在空闲时自动安装此仓库的兼容版本。更新时插件可能重新加载，不会强制重启 DSH。'
              :'请先保存草稿并关闭副窗。DSH 将从 GitHub 安装此版本，期间可能重新加载插件。')),
          h('div',{className:'lm-set-actions'},
            confirm?[
              control('取消',()=>setConfirm(null),busy,{key:'cancel'}),
              control(confirm.mode?'允许自动安装':'确认更新',()=>confirm.mode
                ?send('set',{mode:'auto',revision:data.revision,confirmed:true})
                :send('install',{...confirm,confirmed:true}),locked,{key:'ok'})
            ]:remote&&data.candidate&&control('安装更新',()=>setConfirm(data.candidate),locked)))));
  }

  return function LuminaSettings({close,feature} = {}) {
    const uid = useId();
    const [state,setState] = useState(() => api.getSettings());
    const [windowStyle,setWindowStyle]=useState(()=>{
      try { return localStorage.getItem('lumina:window-style:v1')==='compact'?'compact':'workspace'; }
      catch {return 'workspace';}
    });
    const [selected,setSelected] = useState('');
    const [draft,setDraft] = useState(null);
    const [notice,setNotice] = useState(null);
    const [saving,setSaving] = useState(false);
    const root = useRef(null), nameInput = useRef(null), selector = useRef(null);
    const editorFocus = useRef(null), busy = useRef(false), mounted = useRef(false);
    const ready = !!state?.modules && !state.error;
    useEffect(() => {
      mounted.current = true;
      const sync = () => {
        if (mounted.current) {
          setState(api.getSettings());
          setNotice(null);
        }
      };
      const unsubscribe = api.subscribeSettings(sync);
      sync(); // Catch changes between initial render and subscription.
      return () => { mounted.current = false; unsubscribe?.(); };
    },[]);
    useLayoutEffect(() => {
      if (!feature || !ready) return;
      // The host sets panel focus during mount. Position after its initial autofocus.
      const id = requestAnimationFrame(() => {
        const rows = root.current?.querySelectorAll('[data-lm-feature]') || [];
        const row = Array.from(rows).find(item=>item.dataset.lmFeature === feature);
        row?.querySelector('[role=switch]')?.focus({preventScroll:true});
        row?.scrollIntoView({block:'nearest',inline:'nearest'});
      });
      return () => cancelAnimationFrame(id);
    },[feature,ready]);
    useLayoutEffect(() => {
      if (!draft) return;
      const focus = isNaming(draft.op) ? nameInput.current : editorFocus.current;
      focus?.focus();
      nameInput.current?.select();
    },[draft?.op,draft?.id]);
    if (!ready) {
      async function retry(){
        if(busy.current)return;
        busy.current=true;setSaving(true);setNotice(null);
        try{await api.retrySettings();}
        catch(error){if(mounted.current)setNotice({text:text(error)});}
        finally{busy.current=false;if(mounted.current)setSaving(false);}
      }
      // Update preferences live in a separate domain. An unreadable preset
      // must not hide the means to check for a compatible repair.
      return h('section',{className:'lm-settings','aria-busy':saving},
        h('p',{className:state?.error ? 'lm-set-error' : 'lm-set-muted',role:state?.error ? 'alert' : 'status'},
          notice?.text || state?.error || '正在读取流眄设置…'),
        state?.error&&api.retrySettings&&h('button',{className:'lm-set-button',type:'button',disabled:saving,onClick:retry},
          saving?'正在重试…':'重新读取设置'),
        state?.error&&api.updates&&h(UpdatePanel));
    }

    const {modules,definitions,presets,active,motion,revision} = state;
    const byId = id => presets.find(p=>p.id===id);
    const choice = draft?.id || selected ? byId(draft?.id || selected) : byId(active?.presetId) || presets[0];
    const source = draft?.id ? byId(draft.id) : null;
    const changedSource = !!draft?.id && fingerprint(source) !== draft.original;
    const changes = choice ? definitions.filter(d=>modules[d.id] !== choice.switches[d.id]) : [];
    const count = definitions.filter(d=>modules[d.id]).length;
    const hasName = draft && isNaming(draft.op);
    const name = draft?.name?.trim() || '';
    const duplicate = hasName && presets.some(p=>p.name === name && !(draft.op === 'rename' && p.id === draft.id));
    const blocked = changedSource || (hasName && (!name || duplicate || (draft.op === 'rename' && source?.name === name)));
    const stale = '设置已在其他窗口更新。请核对当前状态后再操作。';

    function report(where,message,error=false) {
      if (mounted.current) setNotice({where,message,error});
    }
    function message(where) {
      if (notice?.where !== where) return null;
      return h('p',{role:notice.error ? 'alert' : 'status',className:notice.error ? 'lm-set-error' : 'lm-set-feedback'},notice.message);
    }
    function button(label,click,cls='',options={}) {
      return h('button',{type:'button',className:'lm-set-button '+cls,'aria-disabled':saving || undefined,
        onClick:e=>{ if (!busy.current) click(e); },...options},label);
    }
    function restoreFocus() {
      requestAnimationFrame(()=>{ if (mounted.current) selector.current?.focus({preventScroll:true}); });
    }
    async function change(payload,where,success,finish) {
      if (busy.current) return;
      const current = api.getSettings();
      if (!current?.modules || current.revision !== revision) {
        setState(current);
        report(where,stale,true);
        return;
      }
      busy.current = true;
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.changeSettings({...payload,revision});
        if (!mounted.current) return;
        const next = api.getSettings() || result;
        setState(next);
        if (result?.error || next?.error) throw new Error(result?.error || next.error);
        finish?.(next);
        if (success) report(where,success);
      } catch (err) {
        if (mounted.current) {
          const latest = api.getSettings();
          if (latest?.modules) setState(latest);
          report(where,text(err),true);
        }
      } finally {
        busy.current = false;
        if (mounted.current) setSaving(false);
      }
    }
    function toggle(def,value,where=def.id) {
      // The host is authoritative. Keep the previous checked state until it accepts this revision.
      change({op:'set',id:def.id,value},where,null);
    }
    async function leave(open) {
      try {
        close?.();
        await open();
      } catch (err) {
        if (mounted.current) report('tools',text(err),true);
        api.report?.(text(err));
      }
    }
    function start(op) {
      if (draft || (op !== 'save' && !choice)) return;
      if (choice?.builtin && ['rename','update','delete'].includes(op)) return;
      setNotice(null);
      const target = op === 'save' ? null : choice;
      let value = op === 'rename' ? target.name : '';
      if (op === 'copy') {
        value = target.name + '（副本）';
        let k = 2;
        while (presets.some(p=>p.name===value)) value = target.name + '（副本 ' + k++ + '）';
      }
      setDraft({op,id:target?.id,original:fingerprint(target),name:value,before:JSON.stringify(modules)});
    }
    function cancel() {
      if (busy.current) return;
      setDraft(null);
      setNotice(null);
      restoreFocus();
    }
    function commit(event) {
      event.preventDefault();
      if (!draft || blocked || busy.current) return;
      const {op,id} = draft;
      const payload = {op,...(id ? {id} : {}),...(hasName ? {name} : {})};
      const response = {
        save:'已另存当前开关，应用后即可切换到新预设。',
        copy:'已创建副本，当前开关保持不变。',
        rename:'预设已改名。',update:'预设已更新。',delete:'预设已删除，当前开关保持不变。',
      };
      change(payload,'preset',response[op],next=>{
        setDraft(null);
        if (op === 'delete') setSelected('');
        else if (hasName) setSelected(next.presets.find(p=>p.name === name)?.id || '');
        restoreFocus();
      });
    }
    function editor() {
      const {op} = draft;
      const title = {
        save:'把当前开关另存为预设',copy:'复制「'+source?.name+'」',rename:'为「'+source?.name+'」改名',
        update:'用当前开关更新「'+source?.name+'」？',delete:'删除「'+source?.name+'」？',
      };
      return h('form',{className:'lm-set-editor','data-lm-edit':op,onSubmit:commit,
        onKeyDown:e=>{
          if (e.key==='Escape' && !e.nativeEvent?.isComposing) {
            e.stopPropagation();
            e.preventDefault();
            cancel();
          }
        }},
        h('strong',null,changedSource ? '原预设已变化' : title[op]),
        changedSource && h('p',{role:'alert',className:'lm-set-error'},'预设已在其他窗口改动或删除。请取消并重新选择。'),
        hasName && h('input',{type:'text',ref:nameInput,value:draft.name,'aria-label':'预设名称',
          autoComplete:'off',placeholder:'输入预设名称',readOnly:saving,'aria-invalid':duplicate || undefined,
          onChange:e=>{setDraft({...draft,name:e.target.value});setNotice(null);}}),
        duplicate && h('p',{className:'lm-set-error',role:'alert'},'此名称已被使用，请换一个名称。'),
        op === 'delete' && h('p',null,'只删除这套组合，当前开关、会话和工作树都将保留。'),
        op === 'update' && !changedSource && h('p',null,'将覆盖预设中的开关组合。'),
        ['save','update'].includes(op) && draft.before !== JSON.stringify(modules) &&
          h('p',{role:'status'},'编辑期间开关有变化，保存时使用当前开关。'),
        h('div',{className:'lm-set-actions'},
          button('取消',cancel,'',{ref:editorFocus}),
          h('button',{type:'submit',disabled:!!blocked || saving,
            className:'lm-set-button lm-set-primary'+(op==='delete' ? ' lm-set-destroy' : '')},confirmNames[op])));
    }
    function diff() {
      if (!choice || draft?.op==='delete' || draft?.op==='rename') return null;
      const savingSource = draft?.op === 'update';
      const values = savingSource || draft?.op === 'save' ? modules : choice.switches;
      const all = draft?.op === 'save' || draft?.op === 'copy';
      const items = all ? definitions : changes;
      if (!items.length) return h('p',{className:'lm-set-muted'},'与当前开关一致。');
      const labels = value => items.filter(d=>values[d.id] === value).map(d=>d.label).join('、');
      const on = labels(true), off = labels(false);
      return h('div',{className:'lm-set-diff','aria-live':'polite'},
        on && h('p',null,h('strong',null,all ? '已开启' : '将开启'),h('span',null,on)),
        off && h('p',null,h('strong',null,all ? '已关闭' : '将关闭'),h('span',null,off)));
    }

    function presetSection() {
      const options = builtin => {
        const entries = presets.filter(p=>!!p.builtin===builtin);
        return entries.length ? h('optgroup',{label:builtin ? '内置预设 · 只读' : '自定义预设'},
          entries.map(p=>h('option',{key:p.id,value:p.id},p.name))) : null;
      };
      const activeChoice = active?.presetId === choice?.id;
      return h('section',{className:'lm-set-group','aria-label':'功能预设'},
        h('div',{className:'lm-set-heading'},
          h('h3',null,'功能预设'),
          h('div',{className:'lm-set-active'},h('span',null,active?.name ? '当前使用 '+active.name : '当前为手动设置'),
            active?.modified && h('strong',null,'已修改'))),
        h('div',{className:'lm-set-pane lm-set-presets'},
          h('div',{className:'lm-set-pick'},
            h('select',{ref:selector,'aria-label':'选择功能预设',value:choice?.id || '',disabled:saving || !!draft,
              title:choice?.name,onChange:e=>{setSelected(e.target.value);setNotice(null);}},
              !choice && h('option',{value:'',disabled:true},'预设已删除，请重新选择'),
              options(true),options(false)),
            !draft && button('应用预设',()=>change({op:'apply',id:choice.id},'preset','已应用「'+choice.name+'」。',()=>setSelected('')),
              'lm-set-primary',{disabled:!choice || (activeChoice && !changes.length && !active?.modified)})),
          !changedSource && diff(),
          draft ? editor() : h('div',{className:'lm-set-actions'},
            button('另存当前开关',()=>start('save')),
            choice && button('复制预设',()=>start('copy')),
            choice && !choice.builtin && button('改名',()=>start('rename')),
            choice && !choice.builtin && button('更新预设',()=>start('update'),'',{disabled:!changes.length}),
            choice && !choice.builtin && button('删除预设',()=>start('delete'),'lm-set-danger')),
          message('preset')),
        h('p',{className:'lm-set-muted'},'仅保存模块开关。动效偏好、模型、Agent 预设及数据保护设置保持不变。'));
    }
    function row(def) {
      const {id,label,dependsOn=[]} = def;
      const on = modules[id] === true;
      const hint = uid+'-hint-'+id;
      const needs = on ? definitions.filter(d=>dependsOn.includes(d.id) && !modules[d.id]) : [];
      return h('div',{key:id,'data-lm-feature':id,'data-lm-target':id===feature ? '' : undefined,className:'lm-set-row'},
        h('div',{className:'lm-set-caption'},
          h('strong',null,label),
          h('p',{id:hint,className:'lm-set-muted'},hints[id]),
          needs.map(dep=>h('div',{key:dep.id,className:'lm-set-need'},
            h('span',null,'右键入口需要'+dep.label+'。'),
            button('启用'+dep.label,()=>toggle(dep,true,id),'lm-set-link'))),
          message(id)),
        h('button',{type:'button',role:'switch',className:'lm-set-toggle',
          'aria-label':label,'aria-checked':on,'aria-describedby':hint,'aria-disabled':saving || undefined,
          onClick:()=>toggle(def,!on)},
          h('span',{className:'lm-set-track','aria-hidden':true},h('i'))));
    }
    function otherTools() {
      return h('section',{className:'lm-set-group','aria-label':'动效与工具'},
        h('h3',null,'动效与工具'),
        h('div',{className:'lm-set-pane'},
          h('div',{className:'lm-set-row lm-set-motion'},
            h('div',{className:'lm-set-caption'},
              h('strong',null,'界面动效'),
              h('p',{className:'lm-set-muted'},'跟随系统时，读取系统的“减少动态效果”设置。'),
              message('motion')),
            h('div',{className:'lm-set-segments',role:'radiogroup','aria-label':'界面动效'},
              motionChoices.map(([key,label])=>h('label',{key},
                h('input',{type:'radio',name:uid+'-motion',checked:motion===key,value:key,
                  'aria-disabled':saving || undefined,onChange:()=>change({op:'motion',value:key},'motion',null)}),
                h('span',null,label))))),
          h('div',{className:'lm-set-row lm-set-motion'},
            h('div',{className:'lm-set-caption'},
              h('strong',null,'新窗口布局'),
              h('p',{className:'lm-set-muted'},'此偏好用于右键打开会话和分叉。工作区沿用外观并显示静态背景，轻量窗口占用更少。'),
              message('windowStyle')),
            h('div',{className:'lm-set-segments',role:'radiogroup','aria-label':'新窗口布局'},
              [['workspace','工作区'],['compact','轻量']].map(([key,label])=>h('label',{key},
                h('input',{type:'radio',name:uid+'-window',checked:windowStyle===key,value:key,
                  onChange:()=>{
                    try { localStorage.setItem('lumina:window-style:v1',key); setWindowStyle(key); }
                    catch { report('windowStyle','无法保存本机布局偏好，请检查存储权限。',true); }
                  }}),
                h('span',null,label))))),
          api.desktopWindows?.()&&h('div',{className:'lm-set-row lm-set-links'},
            h('div',{className:'lm-set-caption'},h('strong',null,'独立工作区'),
              h('p',{className:'lm-set-muted'},'Ctrl + Shift + N 新建空白工作区。Ctrl + Alt + L 打开窗口管理，可用轻量窗口打开当前会话，也可定位或排列窗口。')),
            h('div',{className:'lm-set-actions'},
              modules.multiWindow && button('新建工作区窗口',()=>void api.newWindow().catch(e=>api.report(e.message))),
              button('窗口管理',()=>api.showWindowHub()))),
          h('div',{className:'lm-set-row lm-set-links'},
            h('div',{className:'lm-set-caption'},h('strong',null,'常用入口'),
              h('p',{className:'lm-set-muted'},'全局外观可调整主题和衣装，会话工具保留排序和重命名。')),
            h('div',{className:'lm-set-actions'},
              button('全局外观设置',()=>leave(()=>api.openAppearance())),
              button('会话工具',()=>leave(()=>api.openLegacy())),
              modules.manager && button('打开会话管理器',()=>leave(()=>api.openManager())),
              modules.worktree && button('管理工作树',()=>leave(()=>api.action('worktrees',[])))),
            message('tools'))));
    }
    return h('section',{ref:root,className:'lm-settings','aria-labelledby':uid+'-title','aria-busy':saving},
      h('h2',{id:uid+'-title'},'流眄 · 增强套件'),
      presetSection(),
      h('section',{className:'lm-set-group','aria-label':'模块开关'},
        h('div',{className:'lm-set-heading'},h('h3',null,'模块开关'),
          h('span',{className:'lm-set-muted'},'已开启 '+count+' / '+definitions.length)),
        h('div',{className:'lm-set-pane'},definitions.map(row))),
      otherTools(),api.updates&&h(UpdatePanel));
  };
}
/*
 * 独立 Git 检出目录清单。优先展示分支、目录、文件风险和关联会话。
 * 清单仅发起检查。独立的危险操作只能确认单个预检目标，绝不提交路径、分支或强制参数。
 * 沿用原生 .lm-dialog 的 --lm-tone / --lm-page / --lm-br 与焦点恢复。
 */
function createLuminaTrees(api,ui) {
  const {node,button,check,select,dialog}=ui;
  const pageSize=20;
  const counts=[['staged','已暂存'],['unstaged','未暂存'],['untracked','未跟踪'],['ignored','已忽略']];
  const valid=value=>typeof value==='string' && !!value.trim();
  const absolute=value=>valid(value) && /^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\|\/)/.test(value) &&
    !/[\x00-\x1f\x7f]/.test(value) && !/(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(value);
  const known=value=>Number.isSafeInteger(value) && value>=0;
  const enabled=()=>api.enabled('worktree')===true;
  const note=message=>node('p','lm-dialog-note',message);
  const errorText=err=>String(err?.message || err || '宿主没有返回错误说明。');
  function mark(body,stage) {
    body.dataset.lmTrees=stage;
    body.parentElement.classList.add('lm-trees-dialog');
  }
  function pathKey(path) {
    if(!valid(path))return '';
    const win=/^[A-Za-z]:[\\/]|^\\\\/.test(path);
    const norm=win ? path.replaceAll('\\','/').toLowerCase() : path;
    return norm.replace(/\/+$/,'') || '/';
  }
  function bytes(size) {
    if(!known(size))return '大小未知';
    const units=['B','KiB','MiB','GiB','TiB','PiB'];
    let index=0;
    while(size>=1024 && index<units.length-1){size/=1024;index++;}
    return (index ? Number(size.toFixed(1)) : size)+' '+units[index];
  }
  function blockers(tree) {
    const out=new Set();
    if(!tree || !valid(tree.id) || !absolute(tree.directory) || !absolute(tree.mainDirectory)) {
      out.add('无法核实检出目录或主目录。');
    }
    const path=pathKey(tree?.directory),main=pathKey(tree?.mainDirectory);
    if(tree?.isMain===true || path==='/' || /^[a-z]:$/i.test(path) ||
       (path && (path===main || main.startsWith(path+'/'))))out.add('主目录及其上级目录禁止移除。');
    if(!valid(tree?.branch) || !valid(tree?.headCommit))out.add('无法核实分支或当前提交。');
    if(!known(tree?.sizeBytes))out.add('无法核实目录大小。');
    if(counts.some(([key])=>!known(tree?.[key])))out.add('部分文件状态未知。');
    if(tree?.staged>0 || tree?.unstaged>0 || tree?.untracked>0)out.add('存在未提交或未跟踪的文件。');
    if(tree?.ignored>0)out.add('存在被忽略的文件，移除可能丢失内容。');
    if(!Array.isArray(tree?.sessions))out.add('无法核实关联会话。');
    else for(const session of tree.sessions){
      if(session?.using===true)out.add('仍有会话使用该目录或其子目录。归档记录也会保留引用。');
      if(session?.running===true)out.add('关联会话仍在运行。');
      if(!valid(session?.id) || typeof session.using!=='boolean' || typeof session.running!=='boolean' ||
        typeof session.archived!=='boolean')out.add('关联会话的占用或活动状态未知。');
    }
    if(tree?.locked || tree?.inUse || tree?.busy || tree?.externalInUse)out.add('工作树已锁定或仍在使用。');
    if(tree?.unknown || tree?.externalUnknown || !Array.isArray(tree?.blockers))out.add('占用情况或工作树状态未能核实。');
    if(Array.isArray(tree?.blockers))for(const why of tree.blockers)out.add(valid(why) ? why : why?.message || '宿主报告了额外风险。');
    if(tree?.canClean!==true && !out.size)out.add('宿主未允许清理此工作树。');
    return [...out];
  }
  function identity(tree) {
    return JSON.stringify([tree.id,pathKey(tree.directory),pathKey(tree.mainDirectory),tree.branch,
      tree.headCommit,tree.sizeBytes,...counts.map(([key])=>tree[key])]);
  }
  function reviewedIdentity(tree) {
    return JSON.stringify([identity(tree),tree.sessions.map(row=>
      JSON.stringify([row.id,row.using,row.running,row.archived,row.owner])).sort()]);
  }
  function uniqueTrees(list) {
    const ids=new Map(),paths=new Map(),entries=[];
    for(const row of list) {
      const tree=row || {};
      const path=pathKey(tree.directory);
      const byId=valid(tree.id) && ids.get(tree.id),byPath=path && paths.get(path);
      let item=byId || byPath;
      if(item){
        if(identity(item.tree)!==identity(tree) || (byId && byPath && byId!==byPath)){
          const reason='同一工作树的多条记录不一致，请刷新核对。';
          item.reasons.add(reason);
          if(byPath)byPath.reasons.add(reason);
        }
      }else{
        item={tree,reasons:new Set(),sessions:new Map(),sessionsKnown:true};
        entries.push(item);
      }
      for(const warning of blockers(tree))item.reasons.add(warning);
      if(!Array.isArray(tree.sessions))item.sessionsKnown=false;
      for(const row of Array.isArray(tree.sessions)?tree.sessions:[]){
        if(!valid(row?.id)){item.reasons.add('关联会话记录不完整。');item.sessionsKnown=false;continue;}
        item.sessions.set(row.id,row);
      }
      if(valid(tree.id))ids.set(tree.id,item);
      if(path)paths.set(path,item);
    }
    return entries.map(({tree,reasons,sessions,sessionsKnown})=>{
      const linked=[...sessions.values()];
      const keywords=[tree.branch,tree.directory,tree.mainDirectory,tree.headCommit,
        ...linked.flatMap(row=>[row.title,row.id])].filter(valid).join('\n').toLowerCase();
      return {...tree,sessions:linked,sessionsKnown,reasons:[...reasons],keywords};
    });
  }
  function facts(body,values) {
    const list=node('dl','lm-tree-facts');
    for(const [key,value] of values)list.append(node('dt','',key),node('dd','',value || '未知'));
    body.append(list);
  }
  function warnings(body,items) {
    if(!items?.length)return;
    const list=node('div','lm-tree-warnings');
    for(const item of new Set(items))list.append(node('p','',item));
    body.append(list);
  }
  function countLine(row) {
    const summary=node('div','lm-tree-counts');
    for(const [key,label] of counts){
      const count=row[key];
      summary.append(node('span',count===0 ? '' : 'lm-tree-risk',label+' '+(known(count) ? count : '未知')));
    }
    return summary;
  }
  function linked(target,rows,finish) {
    const details=node('details','lm-tree-sessions');
    const archived=rows.filter(row=>row.archived).length;
    details.append(node('summary','','关联会话 '+rows.length+' 条'+(archived ? ' · 已归档 '+archived+' 条' : '')));
    const list=node('div','lm-tree-links');
    const add=button('查看更多关联会话',render);
    let position=0;
    function render(){
      const lines=document.createDocumentFragment();
      for(const row of rows.slice(position,position+pageSize)){
        const line=node('div','lm-tree-session');
        const state=[row.archived===true ? '已归档' : row.archived===false ? '未归档' : '归档状态未知',
          row.using===true ? '使用中' : row.using===false ? '历史关联' : '占用未知',
          row.running===true ? '运行中' : row.running===false ? '' : '活动状态未知'].filter(Boolean).join(' · ');
        const open=button(row.title || row.id,()=>finish({openId:row.id}),'lm-tree-link');
        open.title='在管理器中查看 '+row.id;
        line.append(open,note(state),node('code','',row.id));lines.append(line);
      }
      position+=pageSize;
      list.append(lines);
      add.hidden=position>=rows.length;
    }
    details.append(list,add);
    details.addEventListener('toggle',render,{once:true});
    target.append(details);
  }
  function card(tree,finish) {
    const row=node('article','lm-tree-entry');
    row.dataset.lmTreeId=tree.id || '';
    const eligible=!tree.reasons.length;
    row.dataset.lmClean=eligible ? 'inspect' : 'blocked';
    const heading=node('div','lm-tree-heading');
    heading.append(node('strong','',tree.branch || '分支未知'),node('span','lm-tree-size',bytes(tree.sizeBytes)));
    const code=node('code','lm-tree-directory',tree.directory || '检出目录未知');
    row.append(heading,code,countLine(tree));
    const details=node('details','lm-tree-details');
    details.append(node('summary','','主目录与提交'));
    facts(details,[['主目录',tree.mainDirectory],['当前提交',tree.headCommit]]);
    row.append(details);
    if(tree.sessions.length)linked(row,tree.sessions,finish);
    else row.append(note(tree.sessionsKnown ? '无关联会话' : '关联会话未知'));
    if(eligible){
      const action=button('检查清理条件',()=>finish({tree}),'lm-tree-review');
      action.title='重新核实 '+tree.directory;
      row.append(action);
    }else{
      const reason=node('div','lm-tree-protected');
      reason.append(node('strong','','已保护'),node('span','',tree.reasons.join(' ')));
      row.append(reason);
    }
    return row;
  }

  function retention(setting) {
    const box=node('div','lm-tree-retention');
    const value=setting===true ? '已开启' : setting===false ? '未开启' : '状态未知';
    box.append(node('strong','','归档时保留工作树 · '+value));
    const description='DSH 的 retainOnArchive 对同一服务的全部会话生效。';
    box.append(note(description+(setting===true ? '流眄不会更改共享设置。' :
      '请在 DSH 中启用后刷新核验。无法保证保留时，流眄将暂停受影响的归档操作。')));
    return box;
  }
  async function browse(state) {
    const controller=new AbortController();
    try {
      return await dialog({title:'管理 Git 工作树',cancel:'完成',
        detail:'清理只移除一个独立检出目录，保留主目录、分支、提交和会话。',
        render:({body,finish})=>{
          mark(body,'list');
          const status=node('div','lm-tree-status');
          const search=node('input');search.type='search';search.autocomplete='off';
          search.placeholder='搜索分支、路径、提交或会话';search.value=state.query;
          search.setAttribute('aria-label','搜索工作树');
          const filter=select([{id:'all',name:'全部状态'},{id:'inspect',name:'可检查清理条件'},{id:'blocked',name:'已保护'}],state.filter);
          filter.setAttribute('aria-label','清理状态');
          const refresh=button('刷新',reload);
          const toolbar=node('div','lm-tree-toolbar');
          toolbar.append(search,filter,refresh);
          const statusLine=note('');statusLine.setAttribute('role','status');
          const rows=node('div','lm-tree-list');
          const nav=node('div','lm-tree-nav');
          const prev=button('上一页',()=>{state.offset-=pageSize;render();body.scrollTop=0;});
          const next=button('下一页',()=>{state.offset+=pageSize;render();body.scrollTop=0;});
          nav.append(prev,next);
          body.append(status,toolbar,statusLine,rows,nav);
          let entries=[],loaded=false;
          function render(){
            if(!loaded)return;
            const query=state.query.trim().toLowerCase();
            const view=entries.filter(row=>(!query || row.keywords.includes(query)) &&
              (state.filter==='all' || (state.filter==='blocked')===!!row.reasons.length));
            state.offset=Math.max(0,Math.min(state.offset,Math.floor((view.length-1)/pageSize)*pageSize));
            const slice=view.slice(state.offset,state.offset+pageSize);
            const fragment=document.createDocumentFragment();
            for(const row of slice)fragment.append(card(row,finish));
            rows.replaceChildren(fragment);
            statusLine.textContent=view.length ?
              '共 '+view.length+' 个工作树'+(view.length>pageSize?'　显示 '+(state.offset+1)+'–'+(state.offset+slice.length):'') :
              entries.length ? '没有匹配的工作树。' : '未发现独立工作树。';
            nav.hidden=view.length<=pageSize;
            prev.disabled=state.offset===0;next.disabled=state.offset+pageSize>=view.length;
          }
          async function reload(){
            if(refresh.disabled || controller.signal.aborted)return;
            loaded=false;refresh.disabled=true;rows.replaceChildren();nav.hidden=true;
            status.replaceChildren();statusLine.textContent='正在核实工作树、文件和关联会话…';
            try{
              if(!enabled())throw Error('Git 工作树已关闭。');
              const result=await api.call('trees',{},controller.signal);
              if(controller.signal.aborted || !body.isConnected)return;
              if(!Array.isArray(result?.trees))throw Error('未能核实工作树清单。');
              entries=uniqueTrees(result.trees);
              if(state.last){
                const residual=entries.find(row=>row.id===state.last.id || pathKey(row.directory)===pathKey(state.last.directory));
                if(residual){
                  const message='宿主回报已移除，但清单中仍有该工作树。请核对实际目录，暂勿继续清理。';
                  residual.reasons.push(message);
                  warnings(status,[message]);
                }else{
                  const receipt=note('已确认移出清单　'+state.last.directory+'。分支、提交和会话已保留。');
                  receipt.setAttribute('role','status');
                  status.append(receipt);
                }
              }
              status.append(retention(result.retainOnArchive));
              if(Array.isArray(result.warnings))warnings(status,result.warnings);
              loaded=true;render();
            }catch(err){
              if(controller.signal.aborted || !body.isConnected)return;
              statusLine.textContent='无法核实工作树。请检查服务和权限后刷新。';
              warnings(status,[errorText(err)]);
            }finally{
              if(!controller.signal.aborted)refresh.disabled=false;
            }
          }
          search.addEventListener('input',()=>{state.query=search.value;state.offset=0;render();});
          filter.addEventListener('change',()=>{state.filter=filter.value;state.offset=0;render();});
          // Keep native dialog focus stable and cancel a late list request on close.
          queueMicrotask(reload);
        }});
    }finally{controller.abort();}
  }
  function feedback(tree,message,details={},title='已暂停清理') {
    return dialog({title,cancel:'返回清单',render:({body})=>{
      mark(body,'report');
      warnings(body,[message || '无法确认工作树状态。']);
      facts(body,[['检出目录',details.directory || tree.directory],['分支',details.branch || tree.branch]]);
      body.append(note('请根据实际状态重新核对。流眄不会强制移除目录或自动重试。'));
    }});
  }
  function consent(tree,plan) {
    return dialog({title:'仅移除此独立检出目录？',danger:true,cancel:'保留工作树',submit:'移除此目录',
      detail:'目录内的工作副本将被移除。主目录、Git 分支、提交和所有会话都将保留。',
      render:({body,accept,hint})=>{
        mark(body,'confirm');
        facts(body,[['将移除的目录',tree.directory],['占用空间',bytes(tree.sizeBytes)],['保留主目录',tree.mainDirectory],
          ['保留分支',tree.branch],['当前提交',tree.headCommit]]);
        body.append(countLine(tree));
        if(tree.sessions.length){
          const group=node('details','lm-tree-sessions');
          group.append(node('summary','','保留 '+tree.sessions.length+' 条已切离的历史关联会话'));
          group.addEventListener('toggle',()=>ui.reviewRows(group,tree.sessions),{once:true});
          body.append(group);
        }
        if(plan.message)body.append(note(plan.message));
        const tools=check('我已关闭使用此目录的编辑器、终端和其他工具，并确认可移除上述目录。');
        body.append(note('宿主无法代替你核实每个外部进程。仍有程序使用此目录时，请保留工作树。'),tools.wrap);
        accept.disabled=true;
        const validate=()=>{
          let warning='';
          if(!enabled())warning='Git 工作树模块已关闭。';
          else if(plan.expiresAt!=null && (!Number.isFinite(plan.expiresAt) || plan.expiresAt<=Date.now()))warning='预检已过期，请返回清单重新检查。';
          else if(blockers(tree).length || blockers(plan.tree).length || reviewedIdentity(tree)!==reviewedIdentity(plan.tree))warning='预检状态已变化，请重新核实。';
          hint(warning);
          accept.disabled=!tools.input.checked || !!warning;
          return !accept.disabled;
        };
        tools.input.addEventListener('change',validate);
        return validate;
      }});
  }
  async function cleanup(tree) {
    if(!enabled() || tree.reasons.length || blockers(tree).length)return false;
    let plan,submitted=false;
    try{
      try{plan=await api.call('cleanupPlan',{id:tree.id});}
      catch(err){await feedback(tree,errorText(err));return false;}
      if(!enabled() || plan?.status!=='ready' || plan?.canClean!==true || !valid(plan.token)) {
        await feedback(tree,plan?.message || '未得到安全清理许可。');
        return false;
      }
      const risks=blockers(plan.tree);
      if(risks.length || reviewedIdentity(tree)!==reviewedIdentity(plan.tree)) {
        await feedback(tree,risks.join(' ') || '目录、分支、提交、文件范围或关联会话已变化。请重新检查。');
        return false;
      }
      if(!await consent(tree,plan) || !enabled())return false;
      submitted=true;
      let result;
      try{
        result=await api.call('cleanup',{token:plan.token,targetIds:[tree.id],confirmed:true,userClosedTools:true});
      }catch(err){
        await feedback(tree,errorText(err),err,'未能核实清理结果');
        return false;
      }
      if(result?.status==='done' && result.id===tree.id && pathKey(result.directory)===pathKey(tree.directory) && result.branch===tree.branch) {
        return true;
      }
      const failed=result?.status==='partial' || result?.status==='done' || !result?.status;
      await feedback(tree,result?.status==='done' ? '回执与确认的目标不符。请核对实际目录与分支。' :
        result?.message || '未核实清理结果。',result || {},failed ? '未能核实完整清理结果' : '已暂停清理');
      return false;
    }finally{
      if(!submitted && valid(plan?.token)){
        try{await api.call('cancelPlan',{token:plan.token});}catch{ /* No deletion request is sent. */ }
      }
    }
  }
  let busy=false;
  return async function manage() {
    if(busy || ui.active)throw Error('请先完成当前操作。');
    busy=true;
    let changed=false;
    try{
      const state={query:'',filter:'all',offset:0};
      if(!enabled()){await api.openSettings({feature:'worktree'});return {changed};}
      while(enabled()){
        const choice=await browse(state);
        if(!choice)break;
        if(choice.openId){
          if(api.enabled('manager'))await api.openManager({sessionId:choice.openId});
          else await api.openSettings({feature:'manager'});
          break;
        }
        if(choice.tree && await cleanup(choice.tree)){
          changed=true;
          state.last=choice.tree;
        }
      }
      return {changed,completedIds:[]};
    }finally{busy=false;}
  };
}
// Private workspace and compact views never receive an address or authentication material.
// Only the authenticated local Desktop client owns the generated Remote API.
function createLuminaWindows(ctx, api) {
  const active = new Map(), tickets = new WeakSet(), sent = new Set();
  let disposed = false, repair = null, hub, hubRevision=-1, launching=0;
  function onDesktop(){
    try{requireDesktop();return true;}catch{return false;}
  }
  // A separate gesture can open a second window while the first WebView
  // starts. The owner atomically reserves a slot before any asynchronous work.
  async function newWindow(){
    return open(null,intent(),'workspace');
  }
  function currentSession(){
    const state=ctx.get?.('sessions')?.list?.getSnapshot?.();
    const active=Object.values(state?.byId||{}).filter(row=>row?.retainedBy?.mainView>0);
    if(active.length!==1)return null;
    return active[0].id||null;
  }
  async function compactWindow(){
    const id=currentSession();
    if(!id)throw Error('请先在主窗打开一条会话，再选择轻量窗口。');
    return open(id,intent(),'compact');
  }
  function showHub(){
    if(!onDesktop()){api.report('窗口管理可在 Windows 版 DSH Desktop 使用。');return;}
    if(disposed)return;
    if(!canOpen()&&!active.size){api.openSettings({feature:'multiWindow'});return;}
    hub??=createLuminaWindowHub({
      canCreate:()=>canOpen()&&launching<6,create:newWindow,
      compact:compactWindow,hasSession:()=>!!currentSession(),
      send:async(action,target)=>{
        requireDesktop();
        if(disposed)throw Error('请重新打开窗口管理。');
        if(action!=='refresh' && navigator.userActivation?.isActive!==true)throw Error('请再次点击窗口管理操作。');
        const owner=active.values().next().value;
        if(!owner){
          if(action!=='refresh')throw Error('独立窗口已关闭。');
          return {type:'windows',items:[],version:hubRevision,current:null};
        }
        const out=await api.call('windowManage',{key:owner.key,action,target});
        if(out?.version>hubRevision)hubRevision=out.version;
        return out;
      }
    });
    hub.show();
  }

  function showRepair(error, id, mode) {
    if (disposed || typeof document==='undefined' || error?.name==='AbortError') return;
    const code=/^windows\/[a-z-]+$/.test(error?.code)?error.code:
      error?.code==='module/disabled'?'module/disabled':'windows/connection';
    if(code==='windows/limit'){
      showHub();
      hub?.tell('最多同时打开六个独立窗口。请先关闭一个，再重新打开。');
      return;
    }
    const hints={
      'windows/policy':'请保留现有 Windows 执行策略。联系管理员核对组件的可信来源后重试。',
      'windows/desktop':'请在本机 DSH Desktop 中重试。浏览器或远程连接无法创建本地窗口。',
      'windows/platform':'当前组件支持 Windows x64 版 DSH Desktop。',
      'windows/closed':'窗口在启动完成前已关闭。确认没有待启动的窗口后再试。',
      'windows/busy':'请等待主窗操作结束，再手动重试。',
      'windows/session':'请在主窗选择一条可用的普通会话后再试。',
      'windows/connection':'请先在窗口管理中核对是否已打开。确认主窗连接恢复后，可手动重试。',
      'module/disabled':'请在流眄设置中开启多窗口，再重新打开。',
    };
    const fallback=mode==='workspace'
      ? '请核对 WebView2 运行时和流眄安装包。已有会话也可以用轻量窗口打开。'
      : '请核对安装包中的轻量窗口组件，修复后重新打开。';
    hub?.hide();
    repair?.remove();
    const box = document.createElement('dialog');
    repair = box;
    box.className = 'lm-dialog';
    box.dataset.lmWindowRepair = '';
    box.setAttribute('aria-label','修复独立窗口');
    const append = (parent,tag,cls,text) => {
      const el=document.createElement(tag); el.className=cls;
      if (text) el.textContent=text;
      parent.append(el); return el;
    };
    const head=append(box,'header','lm-dialog-head');
    append(head,'h2','','独立窗口暂时不可用');
    append(head,'p','',code==='windows/connection'?'主窗没有收到完整的开窗回执。':String(error.message));
    box.dataset.reason=code;
    const body=append(box,'div','lm-dialog-body');
    append(body,'p','',hints[code]||fallback);
    append(body,'code','lm-window-code',code);
    const actions=append(box,'footer','lm-dialog-actions');
    const dismiss=append(actions,'button','lm-control','继续使用主窗');
    const repairable=!['windows/platform','windows/desktop','windows/policy','module/disabled','windows/session'].includes(code);
    if(mode==='workspace' && id && repairable){
      const lite=append(actions,'button','lm-control','本次使用轻量窗口');
      lite.onclick=()=>{
        box.close();
        if(!canOpen()){api.openSettings({feature:'multiWindow'});return;}
        void open(id,undefined,'compact').catch(e=>api.report(e.message));
      };
    }
    const settings=append(actions,'button','lm-control','打开多窗口设置');
    if(repairable){
      const retry=append(actions,'button','lm-control lm-submit','重新打开');
      retry.onclick=event=>{
        if(!event.isTrusted)return;
        box.close();
        void open(id,undefined,mode).catch(e=>api.report(e.message));
      };
    }
    dismiss.onclick=()=>box.close();
    settings.onclick=()=>{box.close();api.openSettings({feature:'multiWindow'});};
    box.onclose=()=>{box.remove();if(repair===box)repair=null;};
    document.body.append(box);
    box.showModal();
  }

  function requireDesktop() {
    if (window !== window.top || location.protocol !== 'dsh-app:' || location.hostname !== 'app' ||
        window.dshDesktop?.protocolVersion !== 1 || !window.dshDesktop?.fileActions) {
      throw Error('独立窗口仅支持本机 Windows 版 DSH Desktop，请在桌面应用中重试。');
    }
  }
  // Capture once on the explicit menu click, before an optional async fork.
  function intent() {
    requireDesktop();
    if (disposed || navigator.userActivation?.isActive !== true) throw Error('请在主窗点击“新建工作区窗口”，或在会话菜单点击“在新窗口中打开”。');
    const ticket = Object.freeze({ until:Date.now() + 120000 });
    tickets.add(ticket);
    return ticket;
  }
  function canOpen(){
    return !api.enabled || api.enabled('multiWindow');
  }
  function style() {
    try { return localStorage.getItem('lumina:window-style:v1')==='compact' ? 'compact':'workspace'; }
    catch { return 'workspace'; }
  }
  // Only a few enumerated settings may pass the bridge. In particular never
  // serialize all preferences, audio files or the model catalogue into a view.
  let preferences='', overrides='', defaults={}, bySession={};
  const appearanceKey='lumina:session-appearance:v2';
  const outfits=['inherit','everyday','field'];
  const gallery=typeof luminaMedia==='object'?[...luminaMedia.walls,...luminaMedia.stills].map(w=>'wall-'+w.id):
    ['wall-observatory','wall-train','wall-aurora','wall-orbit'];
  const scenes=['inherit','auto','circuit','observatory','wide',...gallery];
  function prefPair(value){
    return {outfit:outfits.includes(value?.outfit)?value.outfit:'inherit',
      sceneChoice:scenes.includes(value?.sceneChoice)?value.sceneChoice:'inherit'};
  }
  function applyLocalLook(command,view){
    if(!view.workspace||view.id!==command.id||!api.enabled('appearance'))return 'disabled';
    const id=command.id, expected=command.previous, chosen=command.choice;
    if(!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(id)||['__proto__','constructor','prototype'].includes(id)||
        !outfits.includes(chosen?.outfit)||!scenes.includes(chosen?.sceneChoice))return 'invalid';
    const text=localStorage.getItem(appearanceKey);
    const all=text?JSON.parse(text):{};
    if(!all||typeof all!=='object'||Array.isArray(all))return 'storage';
    const previous=Object.hasOwn(all,id)?all[id]:{};
    if(!previous||typeof previous!=='object'||Array.isArray(previous))return 'storage';
    const current=prefPair(previous);
    if(current.outfit!==expected?.outfit||current.sceneChoice!==expected?.sceneChoice)return 'changed';
    const next={...previous,...prefPair(chosen)};
    for(const key of ['outfit','sceneChoice'])if(next[key]==='inherit')delete next[key];
    if(Object.keys(next).length)all[id]=next;
    else delete all[id];
    const saved=JSON.stringify(all);
    localStorage.setItem(appearanceKey,saved);
    if(localStorage.getItem(appearanceKey)!==saved)return 'storage';
    bySession=all;overrides=saved;
    window.dispatchEvent(new CustomEvent('lumina:window-appearance',{detail:{id}}));
    lookChanged();
    return '';
  }
  function readLook() {
    const state=api.getSettings?.();
    let light=false,reduce=true;
    try {
      light=document.body.hasAttribute('data-ds-light-theme') ||
        (!document.body.hasAttribute('data-ds-dark-theme') && !matchMedia('(prefers-color-scheme: dark)').matches);
      reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      const prefs=localStorage.getItem('lumina:standalone:v1')||'{}';
      const sessions=localStorage.getItem('lumina:session-appearance:v2')||'{}';
      if (preferences!==prefs) { defaults=JSON.parse(prefs)?.values||{}; preferences=prefs; }
      if (overrides!==sessions) { bySession=JSON.parse(sessions)||{}; overrides=sessions; }
    } catch { /* A malformed optional preference must not block navigation. */ }
    return {state,light,reduce};
  }
  function look(id,{state,light,reduce}=readLook()) {
    const session=Object.hasOwn(bySession,id)?bySession[id]:null;
    const read=key=>session?.[key] && session[key]!=='inherit' ? session[key]:defaults[key];
    const skin=state?.modules?.appearance===true;
    const outfit=read('outfit')==='field'?'field':'everyday';
    const scene=read('sceneChoice');
    const visible=skin && !defaults.quiet && defaults.scene!==false && defaults.sceneDuringChat!==false;
    let wall='none';
    if (visible) {
      if (gallery.includes(scene)||scene==='circuit') wall=scene;
      else if (scene==='wide') wall=outfit==='field'?'field-wide':'wide';
      else wall=outfit;
    }
    const theme=skin && ['light','dark'].includes(defaults.theme)?defaults.theme:(light?'light':'dark');
    const base=prefPair(defaults);
    return {theme,skin,wall,outfit,
      defaults:{outfit:base.outfit==='field'?'field':'everyday',sceneChoice:base.sceneChoice==='inherit'?'auto':base.sceneChoice},
      stillQuality:defaults.stillQuality==='native'?'native':'lite',choice:prefPair(session),opacity:Number(defaults.sceneStrength)||42,
      pet:state?.modules?.mascot===true && !defaults.quiet && defaults.mascot!==false,
      holo:defaults.displayRig==='holo',
      motion:!reduce && state?.motion==='auto' && ![false,'false'].includes(read('motion')),canOpen:canOpen(),manager:state?.modules?.manager===true};
  }
  async function perform(command,view) {
    const { kind, id, requestId } = command;
    const ack = { requestId, ok:false };
    const fromHome=id===null && view.id===null && view.workspace &&
      (kind==='create'||kind==='focusMain'||(kind==='open'&&command.home===true));
    if (!requestId || (!id&&!fromHome) || sent.has(requestId) || disposed) return ack;
    sent.add(requestId);
    if (sent.size > 512) sent.delete(sent.values().next().value);
    try {
      requireDesktop();
      if (kind === 'main') {
        await api.openSession(id);
        window.focus();
        ack.ok = true;
      } else if (kind==='appearance') {
        const error=applyLocalLook(command,view);
        ack.ok=!error;
        if(error)ack.reason='windows/appearance-'+error;
      } else if (kind==='focusMain' && ['manager','settings','globalAppearance'].includes(command.target)) {
        window.focus();
        if(command.target==='manager')await api.openManager({sessionId:id});
        else if(command.target==='globalAppearance')api.openAppearance();
        else api.openSettings();
        ack.ok=true;
      } else if (kind==='open' && canOpen() && view.workspace && command.id===view.id) {
        // A native button command already arrived through this owned view.
        // It may open a blank workspace or its current session with the same component.
        await start(command.home===true?null:id,'workspace');
        ack.ok=true;
      } else if (kind==='stop' && view.workspace && command.id===view.id && Number.isSafeInteger(command.turn)) {
        const signal=AbortSignal.any([view.controller.signal,AbortSignal.timeout(9000)]);
        const ref=ctx.get('sessions').retain(id,{source:'controllerOperation',signal});
        try {
          const binding=await ref.ready;
          const session=binding.session;
          if(binding.sessionId!==id || session.getSnapshot?.()?.running!==true || !session.cancel) {
            ack.reason='windows/turn-changed';return ack;
          }
          const checked=await api.call('windowSync',{key:view.key,verifyStop:requestId},signal);
          if(checked?.verified!==true || session.getSnapshot()?.running!==true || signal.aborted) {
            ack.reason='windows/turn-changed';return ack;
          }
          const result=await session.cancel();
          ack.ok=result?.ok===true;
          if(!ack.ok)ack.reason=result?.error?.code||'windows/stop';
        } finally {ref.release();}
      } else if (kind === 'send' && typeof command.text === 'string' && command.text.trim() && command.text.length <= 12000) {
        const sessions = ctx.get('sessions');
        if (!sessions?.retain) { ack.reason='windows/client-sessions-unavailable'; return ack; }
        const signal = AbortSignal.timeout(15000);
        const ref = sessions.retain(id,{source:'controllerOperation',signal});
        try {
          const binding = await ref.ready;
          if (binding.sessionId !== id) { ack.reason='windows/session-mismatch'; return ack; }
          const result = await binding.session.prompt([{type:'text',text:command.text}], 'queue',signal,requestId);
          ack.ok = result?.ok === true && result.value?.accepted === true;
          if(!ack.ok) ack.reason=result?.error?.code || 'windows/receipt';
        } finally { ref.release(); }
      } else if (kind === 'create' && command.projectId) {
        const sessions = ctx.get('sessions');
        if (!sessions?.create) throw Error('宿主会话创建接口不可用');
        // ISessions.create returns a SessionId. The lower-level generated
        // remote returns a result envelope instead.
        const sessionId = await sessions.create({ workspaceId:command.projectId });
        if (typeof sessionId === 'string' && sessionId) {
          ack.ok = true;
          ack.sessionId = sessionId;
        } else ack.reason='windows/create';
      }
    } catch (e) {
      ack.reason=e?.code || e?.name || 'windows/transport';
      // No retry of a write after a lost response. The Host may already have
      // accepted it. The native draft remains intact until a positive receipt.
    }
    if (typeof ack.reason !== 'string' || !/^[a-z0-9_/-]{1,70}$/i.test(ack.reason)) delete ack.reason;
    if (!ack.ok && !disposed && kind!=='appearance') api.report('副窗操作未确认，请在主窗核对会话状态后再试。');
    return ack;
  }
  // All quiet windows share one outstanding notification. A notice contains
  // indices only. Keep commands, acknowledgements and their aborts independent.
  let waiting, nextWatch, checkLook, retryWatchAt=0;
  function pendingViews(){
    return [...active.values()].filter(v=>v.parked);
  }
  function needsLook(v,source){
    return v.workspace && (v.skinFor!==v.id || JSON.stringify(look(v.id,source))!==v.skin);
  }
  function resume(v){
    if(!v.parked||disposed||!active.has(v.key))return;
    v.parked=false;
    void poll(v);
  }
  function updateLook(){
    const windows=pendingViews().filter(v=>v.workspace);
    if(!windows.length)return;
    const source=readLook();
    for(const v of windows)if(needsLook(v,source))resume(v);
  }
  function lookChanged(){
    if(!disposed&&active.size&&!checkLook)checkLook=setTimeout(()=>{
      checkLook=null;
      if(!disposed)updateLook();
    },80);
  }
  window.addEventListener?.('lumina:look-persisted',lookChanged);
  function scheduleWatch(changed=false){
    if(disposed)return;
    if(changed&&waiting){
      const old=waiting;waiting=null;old.abort();
    }
    if(!waiting&&!nextWatch)nextWatch=setTimeout(watch,12);
  }
  async function watch(){
    nextWatch=null;
    const views=pendingViews();
    if(disposed||waiting||!views.length)return;
    const controller=new AbortController();
    waiting=controller;
    const items=views.map(v=>({key:v.key,id:v.id}));
    try{
      const state=await api.call('windowWatch',{items,revision:hubRevision},
        AbortSignal.any([controller.signal,AbortSignal.timeout(4900)]));
      if(disposed||waiting!==controller)return;
      if(!Array.isArray(state?.ready)||!Number.isSafeInteger(state.windowRevision))throw Error('watch');
      if(state.windowRevision>hubRevision){hubRevision=state.windowRevision;hub?.refresh();}
      const due=new Set(state.ready),source=views.some(v=>v.workspace)?readLook():null;
      for(const [i,v] of views.entries()){
        if(!v.parked)continue;
        v.last=Date.now();
        if(due.has(i)||needsLook(v,source))resume(v);
      }
    }catch{
      if(disposed||waiting!==controller)return;
      // A transport failure carries no confirmation. Resume one checked sync
      // per view, with the existing retry and disconnect deadlines.
      retryWatchAt=Date.now()+10000;
      for(const v of views)resume(v);
    }finally{
      if(waiting===controller){
        waiting=null;
        if(!disposed&&pendingViews().length)scheduleWatch();
      }
    }
  }
  async function poll(view) {
    if (disposed || !active.has(view.key)) return;
    let delay = 620;
    try {
      const appearance=view.workspace?look(view.id):undefined;
      const next=view.workspace?JSON.stringify(appearance):'';
      const changed=view.workspace && (next!==view.skin || view.skinFor!==view.id);
      const result = await api.call('windowSync', {key:view.key,ack:view.ack,
        ...(changed?{sessionId:view.id,appearance}:{})},
        AbortSignal.any([view.controller.signal, AbortSignal.timeout(6500)]));
      view.last = Date.now(); view.ack = undefined;
      if (changed) { view.skin=next; view.skinFor=view.id; }
      if (result?.sessionId) view.id=result.sessionId;
      if(Number.isSafeInteger(result?.windowRevision)&&result.windowRevision>hubRevision){
        hubRevision=result.windowRevision;hub?.refresh();
      }
      if (result?.closed || disposed) {
        active.delete(view.key);hub?.refresh();
        return;
      }
      if (result?.command) {
        view.ack = await perform(result.command,view);
        delay = 0;
      } else if (view.notifications && Date.now()>=retryWatchAt && !needsLook(view)) {
        view.parked=true;
        scheduleWatch(true);
        return;
      } else if (view.notifications && Date.now()>=retryWatchAt) delay=0;
    } catch {
      if (Date.now()-view.last > 95000) {
        active.delete(view.key);hub?.refresh();
        if (!disposed) api.report('副窗连接已超时。请检查主窗连接后重新打开。');
        return;
      }
      delay = 1250;
    }
    if (!disposed && active.has(view.key)) view.timer = setTimeout(() => poll(view), delay);
  }
  async function open(id, ticket=intent(), mode=style()) {
    requireDesktop();
    if (disposed || !tickets.delete(ticket) || Date.now() > ticket.until) throw Error('打开窗口请求已过期，请重新点击。');
    if(!canOpen()) throw Error('请先启用多窗口。');
    return start(id,mode);
  }
  async function start(id,mode) {
    let result;
    const workspace=mode==='workspace';
    if(launching>=6)throw Error('已有六个窗口正在启动，请稍候。');
    ++launching;
    const loading=setTimeout(()=>{if(!disposed)api.report?.(workspace?'正在打开工作区窗口…':'正在打开轻量窗口…');},650);
    try { result = await api.call('windowOpen',{ id,mode,...(workspace&&id===null?{home:true}:{}),...(workspace?{appearance:look(id)}:{}) }); }
    catch (error) { showRepair(error,id,mode); throw error; }
    finally {clearTimeout(loading);--launching;hub?.draw();}
    if (disposed) return;
    if (!result?.key || result.sessionId !== id) {
      const error=Error('独立窗口未确认目标会话，请检查插件版本。');
      showRepair(error,id,mode);throw error;
    }
    const view = { id,workspace,key:result.key,notifications:result.notifications===true, controller:new AbortController(), last:Date.now() };
    active.set(view.key,view);hub?.refresh();
    if(!hub?.visible)api.report?.(workspace?'工作区窗口已打开 · Ctrl + Alt + L 可定位窗口':'已用轻量窗口打开会话');
    void poll(view);
    return { sessionId:id };
  }
  function dispose() {
    disposed = true;
    window.removeEventListener?.('lumina:look-persisted',lookChanged);
    clearTimeout(nextWatch);clearTimeout(checkLook);waiting?.abort();
    repair?.remove(); repair=null;hub?.dispose();hub=null;
    for (const view of active.values()) { clearTimeout(view.timer); view.controller.abort(); }
    active.clear(); sent.clear();
  }
  return { intent, open, showHub, onDesktop, newWindow, compactWindow, refresh:()=>{hub?.draw();updateLook();}, dispose };
}
// The manager and action services live independently of the amber skin.
// The owner persists switches. A renderer may only request a versioned edit.
function mountLuminaSuite(ctx,initialSettings,css) {
  const controller=new AbortController(),signal=controller.signal;
  css.dataset.lmSuite='';
  let state=null,timer,notice,menu,sidebar,skin,releaseLauncher,releaseDesk,checking=false,checkAgain=false;
  const subscribers=new Set();
  const localAppearance=()=>{try{return JSON.parse(localStorage.getItem('lumina:standalone:v1')||'{}').enabled!==false;}catch{return true;}};
  const skinAtInstall=localAppearance();
  async function call(op,args={},abort=signal){
    if(abort!==signal)abort=AbortSignal.any([signal,abort]);
    const response=await fetch('/api/dsh/lumina-suite',{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Lumina-Suite':luminaSuiteVersion},body:JSON.stringify({op,args}),signal:abort});
    const value=await response.json().catch(()=>null);
    if(!response.ok||!value?.ok)throw Object.assign(new Error(value?.message||('流眄服务不可用（'+response.status+'）')),{status:response.status,code:value?.code,windowIds:value?.windowIds,partial:value?.partial,sessionId:value?.sessionId,directory:value?.directory,branch:value?.branch,residualBranch:value?.residualBranch});
    return value.result;
  }
  function report(message){
    if(signal.aborted)return;
    clearTimeout(timer);
    if(!notice){notice=document.createElement('div');notice.className='lm-toast-status';notice.setAttribute('role','status');document.body.append(notice);}
    notice.textContent=String(message);
    timer=setTimeout(()=>{notice?.remove();notice=null;},4500);
  }
  function sessionLink(id){
    if(!/^[A-Za-z0-9_.-]{3,160}$/.test(id))throw Error('会话 ID 格式无效。');
    // Auth tokens, current queries and host launch fragments must not enter the clipboard.
    return location.protocol+'//'+location.host+'/#lumina/session/'+encodeURIComponent(id);
  }
  function linkId(value){
    const prefix=location.protocol+'//'+location.host+'/#lumina/session/';
    if(!value.startsWith(prefix))return null;
    const id=value.slice(prefix.length);
    return /^[A-Za-z0-9_.-]{3,160}$/.test(id)&&id!=='.'&&id!=='..'?id:null;
  }
  const api={
    React,call,report,sessionLink,linkId,
    updates:args=>call('updates',args),
    getSettings:()=>state,
    retrySettings:()=>reload(),
    review:{
      peek:()=>call('reviewPeek'),
      load:key=>call('reviewLoad',{key}),
      async save(ids){
        const saved=await call('reviewSave',{ids});
        void manager.refreshReview();broadcast('review');return saved;
      },
      async clear(key){
        await call('reviewClear',{key});broadcast('review');
      },
    },
    subscribeSettings:fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn);},
    enabled:id=>state?.modules?.[id]===true,
    async changeSettings(args){
      try{
        const next=await call('changeSettings',{...args,legacyAppearance:skinAtInstall});
        apply(next);broadcast('settings');
        return state;
      }catch(e){
        if(e.code==='settings/conflict')await reload();
        throw e;
      }
    },
    registerSkin(methods){skin=methods;if(state)skin.sync(state);},
    list:(filters,abort)=>call('list',filters,abort),
    preview:(id,offset,abort)=>call('preview',{id,offset},abort),
    sidebar:abort=>call('sidebar',{},abort),
    async classify(args){
      const result=await call('classify',args);
      manager.refresh();broadcast('meta');return result;
    },
    context:(event,row)=>menu?.context(event,row)??false,
    imageURL:(id,seq,index)=>archiveEndpoint+'/image?'+new URLSearchParams({sessionId:id,seq,index}),
    openManager:options=>api.enabled('manager')?manager.open(options):api.openSettings({feature:'manager'}),
    windowIntent:()=>windows.intent(),
    showWindowHub:()=>windows.showHub(),
    desktopWindows:()=>windows.onDesktop(),
    newWindow:()=>windows.newWindow(),
    compactWindow:()=>windows.compactWindow(),
    openWindow:(id,ticket)=>windows.open(id,ticket),
    openSession:async id=>{
      const service=ctx.get('uiWorkspace');
      if(!service?.openSession)throw Error('当前宿主没有会话导航服务。');
      if(!id)throw Error('未指定会话。');
      service.openSession(id);
    },
    openSettings({feature}={}){
      const nav=ctx.get('settingsNavigation');
      if(!nav?.open){report('请在 DSH 设置中选择“流眄”。');return;}
      manager.close();api.feature=feature;
      nav.open({section:'lumina-amber'});
    },
    openAppearance:()=>{
      if(!skin){report('未加载流眄外观服务，请检查旧版插件是否已停用。');return;}
      skin.open();
    },
    openLegacy:()=>{
      if(!skin||!api.enabled('appearance')){api.openSettings({feature:'appearance'});report('请启用流眄外观后再打开排序与重命名面板。');return;}
      return skin.legacy();
    },
    async action(name,ids=[],options={}){
      if(name==='settings'){api.openSettings();return {};}
      if(name==='window'){
        if(!api.enabled('multiWindow')){
          api.openSettings({feature:'multiWindow'});return {};
        }
        return windows.open(ids[0]);
      }
      if(name==='worktrees')return trees();
      if(name==='copy')return ui.copy(ids[0],options.variant);
      let result;
      if(name==='fork')result=await fork(ids[0],options);
      else if(name==='delete')result=await ui.remove(ids,{savedReview:options.savedReview===true});
      else if(['section','tags','archive','restore','move'].includes(name))result=await organize(name,ids,options);
      else throw Error('该操作暂时不可用。');
      if(result?.changed){
        if(name==='delete'){void manager.refreshReview();broadcast('review');}
        sidebar?.refresh();
        if(!options.sessions)manager.refresh();
        broadcast('meta');
      }
      return result;
    },
  };
  const windows=createLuminaWindows(ctx,api);
  const manager=createLuminaManager(api),ui=createLuminaDialogs(api);
  const trees=createLuminaTrees(api,ui);
  const organize=createLuminaOrganize(api,ui),fork=createLuminaFork(api,ui);
  function Launcher({children}){
    return React.createElement(React.Fragment,null,children,
      React.createElement('button',{type:'button',className:'lm-launch',title:'会话管理器 · Ctrl + Shift + L','aria-label':'会话管理器','data-lm-launch':'',
        onClick:()=>api.openManager()},
        React.createElement('svg',{viewBox:'0 0 24 24',width:17,height:17,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
          React.createElement('path',{d:'M4 5h16M4 11h6M4 17h4M20.5 21l-3.1-3.1'}),
          React.createElement('circle',{cx:15,cy:15,r:4})),
        React.createElement('span',{className:'lm-launch-label'},'管理')));
  }
  function WindowLauncher({children}){
    const h=React.createElement;
    return h(React.Fragment,null,children,
      h('button',{type:'button',className:'lm-desk-launch lm-desk-new',
        title:'新建空白工作区窗口 · Ctrl + Shift + N','aria-label':'新建工作区窗口',
        'aria-keyshortcuts':'Control+Shift+N','data-lm-new-window':'',
        onClick:e=>{if(e.isTrusted)void api.newWindow().catch(err=>report(err.message));}
      },h('svg',{viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:'M10 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5M3 9h18M17 13v8m-4-4h8'}))),
      h('button',{
      type:'button',className:'lm-desk-launch','aria-keyshortcuts':'Control+Alt+L',title:'窗口管理 · Ctrl + Alt + L\n新建工作区窗口 · Ctrl + Shift + N',
      'aria-label':'窗口管理','data-lm-windows':'',onClick:()=>windows.showHub()
    },h('svg',{viewBox:'0 0 24 24',fill:'none',width:17,height:17,stroke:'currentColor',strokeWidth:1.65,strokeLinejoin:'round','aria-hidden':true},
      h('rect',{x:3,y:4,width:18,height:16,rx:2.5}),h('path',{d:'M3 9h18M11 9v11'}))));
  }
  function onKey(e){
    if(!e.isTrusted||e.isComposing||e.repeat||e.defaultPrevented||!e.ctrlKey||e.metaKey)return;
    const create=e.shiftKey&&!e.altKey&&e.code==='KeyN';
    if([...document.querySelectorAll('dialog[open],[role=dialog][aria-modal=true]:not([hidden]):not(.lm-manager)')]
          .some(n=>n.getClientRects().length&&!(create&&n.classList.contains('lm-window-hub'))))return;
    if(!e.defaultPrevented&&e.ctrlKey&&!e.metaKey&&!ui.active&&api.enabled('multiWindow')&&windows.onDesktop()){
      if(create){
        e.preventDefault();void windows.newWindow().catch(err=>report(err.message));return;
      }
      if(e.altKey&&!e.shiftKey&&e.code==='KeyL'){
        e.preventDefault();windows.showHub();return;
      }
    }
    if(!e.defaultPrevented&&e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyL'&&api.enabled('manager')&&!ui.active){
      e.preventDefault();api.openManager();
    }
  }
  function apply(next){
    if(signal.aborted)return;
    if(state&&!state.error&&state.revision>next.revision)return;
    if(next.revision===0&&!skinAtInstall){
      next={...next,modules:{...next.modules,appearance:false},active:{...next.active,modified:true}};
    }
    state=next;windows.refresh();
    if(api.enabled('manager')){
      if(!releaseLauncher)releaseLauncher=ctx.slots.inject('sidebar.session.action',()=>ctx.slots.register({name:'sidebar.session.action',id:'lumina-manager',order:60},Launcher));
    }else{
      releaseLauncher?.();releaseLauncher=null;manager.close();
    }
    try{
      if(api.enabled('multiWindow')&&windows.onDesktop()){
        if(!releaseDesk)releaseDesk=ctx.slots.inject('sidebar.session.action',()=>ctx.slots.register({name:'sidebar.session.action',id:'lumina-workspaces',order:61},WindowLauncher));
      }else{releaseDesk?.();releaseDesk=null;}
      if(api.enabled('contextMenu'))menu??=createLuminaMenu(ctx,api);
      else{menu?.dispose();menu=null;}
      if(api.enabled('sidebar'))sidebar??=createLuminaSidebar(ctx,api);
      else{sidebar?.dispose();sidebar=null;}
    }catch(e){report('侧栏或菜单加载失败，原生界面可继续使用。'+e.message);}
    document.documentElement.dataset.lmMotion=state.motion;
    skin?.sync(state);
    for(const fn of [...subscribers])fn(state);
  }
  async function reload(starting=false){
    // Desktop may replace its transport during first connection. Only retry
    // the initial read, never an edit, a rejected schema or an access denial.
    for(const delay of starting?[0,160,440]:[0]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(signal.aborted)return;
      let settings;
      try{
        settings=await call('settings',{},AbortSignal.timeout(6000));
      }catch(e){
        const transient=!e.code&&([502,503,504].includes(e.status)||e.name==='TypeError');
        if(!starting||delay===440||!transient||signal.aborted)throw e;
        continue;
      }
      apply(settings);return;
    }
  }
  async function reconcile(){
    if(signal.aborted||checking||document.hidden)return;
    checking=true;
    try{
      if(!state&&initialSettings?.modules&&initialSettings.active&&Number.isSafeInteger(initialSettings.revision)){
        apply(initialSettings);return;
      }
      if(!state||state.error){await reload(!state);return;}
      const rev=await call('revisions');
      if(rev.metaRevision!==state.metaRevision){
        state={...state,metaRevision:rev.metaRevision};
        sidebar?.refresh();manager.refresh();
      }
      if(rev.revision!==state.revision)await reload();
    }catch(e){
      if(!state&&!signal.aborted){
        state={error:e.message,revision:-1,modules:{},presets:[],definitions:[],active:{},motion:'auto'};
        for(const fn of [...subscribers])fn(state);
        report('流眄设置加载失败。'+e.message);
      }
    }finally{
      checking=false;
      if(checkAgain){checkAgain=false;void reconcile();}
    }
  }
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('lumina-suite-v1'):null;
  const broadcast=type=>channel?.postMessage({type});
  if(channel)channel.onmessage=event=>{
    if(event.data?.type==='review'){void manager.refreshReview();return;}
    if(checking){checkAgain=true;return;}
    void reconcile();
  };
  async function follow(){
    const id=linkId(location.href);
    if(!id||!api.enabled('manager'))return;
    try{
      const source=await call('source',{id});
      if(source.missing||source.readFailed||source.id!==id)throw Error('当前 Host 找不到可读取的目标会话。');
      await manager.open({sessionId:id});
    }catch(e){report(e.message);}
  }
  window.addEventListener('hashchange',follow,{signal});
  window.addEventListener('keydown',onKey,{signal});
  window.addEventListener('focus',reconcile,{signal});
  document.addEventListener('visibilitychange',reconcile,{signal});
  // Only the synchronous first pass can consume the preflight snapshot. A
  // hidden window must read fresh settings when it becomes visible again.
  reconcile().then(follow);
  initialSettings=null;
  ctx.effect(()=>()=>{
    controller.abort();channel?.close();subscribers.clear();windows.dispose();ui.dispose();manager.dispose();sidebar?.dispose();menu?.dispose();
    releaseDesk?.();releaseLauncher?.();clearTimeout(timer);notice?.remove();css.remove();
    delete document.documentElement.dataset.lmMotion;
  },'Lumina suite lifecycle');
  return api;
}
// The only entry to these controls is the suite appearance panel. All listeners,
// modal focus and pending decoder work belong to this instance of the plugin.
function mountBoot(ctx,suite){
 const base='/skin-assets/lumina-boot/',key='lumina:boot:enabled:v3';
 const controller=new AbortController(),signal=controller.signal;
 const stored=(k,fallback)=>{try{return localStorage.getItem(k)||fallback;}catch{return fallback;}};
 const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
 let enabled=stored(key,'false')==='true',current=null,checked=false,claimTimer,claimRequest;
 let outfit=stored('lumina:global-outfit:v1','everyday'),edition=stored('lumina:global-edition:v1','standard');
 const autoAllowed=()=>suite.enabled('appearance')&&suite.getSettings()?.motion==='auto'&&!reduced?.matches;
 const changed=()=>window.dispatchEvent(new CustomEvent('lumina:overlay'));
 const listen=(target,event,fn,options={})=>target?.addEventListener(event,fn,{...options,signal});
 function close(own=current){
   if(!own||current!==own)return;
   current=null;
   clearTimeout(own.limit);
   if(own.frame!=null)own.video.cancelVideoFrameCallback?.(own.frame);
   own.abort.abort();
   for(const animation of own.video.getAnimations?.()||[])animation.cancel();
   own.video.pause();own.video.removeAttribute('poster');own.video.removeAttribute('src');own.video.load();
   if(own.layer.open)own.layer.close();
   own.layer.remove();
   if(!signal.aborted&&own.lastFocus?.isConnected)own.lastFocus.focus?.({preventScroll:true});
   if(!signal.aborted)changed();
 }
 function play(manual=false,selection={}){
   if(signal.aborted||current||document.hidden)return;
   if(!autoAllowed()){
     if(manual)suite.report(suite.enabled('appearance')?'请先在系统和套件中允许动态效果。':'请先启用流眄外观。');
     return;
   }
   if(!manual&&(!enabled||!document.hasFocus()||document.querySelector('dialog[open],.lm-manager')))return;
   const dress=(selection.outfit||outfit)==='field'?'field':'everyday';
   const version=selection.edition||edition;
   const variant=version==='h3'&&luminaMedia.intros.includes(dress)?'h3':version==='remotion'?'remotion':'standard';
   if(version==='h3'&&variant!=='h3'&&manual)suite.report('该衣装的新版片头暂不可用，已选用标准版。');
   const layer=document.createElement('dialog'),video=document.createElement('video'),skip=document.createElement('button');
   const own=current={layer,video,abort:new AbortController(),lastFocus:document.activeElement};
   const bind=(el,name,fn)=>el.addEventListener(name,fn,{signal:own.abort.signal});
   const end=()=>close(own);
   const fail=()=>{
     if(current!==own)return;
     end();if(manual)suite.report('片头未能播放，已恢复界面。');
   };
   layer.className='lumina-boot-overlay';
   layer.setAttribute('aria-label','流眄苏醒 · 启动片头');
   layer.dataset.outfit=dress;layer.dataset.edition=variant;layer.dataset.origin=manual?'preview':'startup';
   video.muted=video.defaultMuted=true;video.playsInline=true;video.preload='auto';video.disablePictureInPicture=true;
   video.poster=base+dress+(variant==='h3'?'-h3':'-poster')+'.webp';
   layer.append(video);
   if(variant==='standard'){
     const title=document.createElement('div'),sub=document.createElement('small');
     title.className='lumina-boot-title';title.textContent='流眄';sub.textContent='LuminaEmber · AMBER CIRCUIT / 琥珀回路';
     title.append(sub);layer.append(title);
   }
   skip.className='lumina-boot-skip';skip.type='button';skip.textContent='跳过 · Esc';layer.append(skip);
   document.body.append(layer);
   // Pause the background before assigning the sole foreground video source.
   changed();
   bind(layer,'cancel',e=>{e.preventDefault();end();});bind(layer,'close',end);
   bind(skip,'click',end);bind(video,'ended',end);bind(video,'error',fail);
   if(variant==='h3'){
     // Use the actual media clock for the return to the live wallpaper. The
     // field take needs a shorter overlap to avoid a second outline on the coat.
     const duration=dress==='field' ? .25 : .50;
     // The wallpaper reserves the native title bar. Frame the final shot with
     // that exact crop; otherwise the eyes jump vertically during the dissolve.
     const pair=dress==='field'?'aurora':'observatory';
     let landing,transition;
     const fit=()=>{
       if(own!==current||layer.hasAttribute('data-fading'))return;
       const scene=document.getElementById('lumina-scene');
       const wall=scene?.querySelector('#lumina-scene-image');
       if(!wall||scene.hidden||scene.dataset.lmWall!==pair||!video.videoHeight)return;
       const style=getComputedStyle(wall);
       const pos=style.objectPosition.split(' ');
       if(pos.length!==2||pos.some(p=>!/^\d+(?:\.\d+)?%$/.test(p)))return;
       const [x,y]=pos.map(s=>parseFloat(s)/100);
       const frame=layer.getBoundingClientRect(),rect=scene.getBoundingClientRect();
       const top=parseFloat(style.top);
       if(!Number.isFinite(top)||!(rect.width>0&&rect.height>top))return;
       const ratio=video.videoWidth/video.videoHeight;
       const full=Math.max(frame.width,frame.height*ratio),dest=Math.max(rect.width,(rect.height-top)*ratio);
       const left=(frame.width-full)*x, upper=(frame.height-full/ratio)*y;
       const dx=rect.left-frame.left+(rect.width-dest)*x-left;
       const dy=rect.top-frame.top+top+(rect.height-top-dest/ratio)*y-upper;
       transition?.cancel();transition=null;
       landing='translate('+dx+'px,'+dy+'px) scale('+dest/full+')';
       video.style.cssText='inset:'+upper+'px auto auto '+left+'px;width:'+full+'px;height:'+(full/ratio)+'px;transform-origin:0 0';
       layer.dataset.match=pair;
     };
     bind(video,'loadedmetadata',fit);bind(window,'resize',fit);
     const fade=()=>{
       own.frame=null;
       if(own!==current||layer.hasAttribute('data-fading'))return;
       const left=video.duration-video.currentTime;
       if(!Number.isFinite(left)||left<=0||left>1.45)return;
       if(!transition&&landing&&video.animate){
         // Animate the composited video plane only. All artwork and motion
         // come from the H3 clip. Land before the final fade is complete.
         const ms=Math.max(20,(left-duration*.72)*1000);
         transition=video.animate([{transform:'none'},{transform:landing}],{
           duration:ms,easing:'cubic-bezier(.32,0,.21,1)',fill:'forwards'});
       }
       if(left>duration+.02&&video.requestVideoFrameCallback){
         own.frame=video.requestVideoFrameCallback(fade);
         return;
       }
       if(left<=duration+.02||!video.requestVideoFrameCallback&&left<=duration+.09){
         layer.style.setProperty('--lm-exit',Math.max(.04,left-.022)+'s');
         layer.dataset.fading='true';
       }
     };
     bind(video,'timeupdate',()=>{if(own.frame==null)fade();});
   }
   try{
     layer.showModal();skip.focus({preventScroll:true});
     own.limit=setTimeout(fail,10000);
     video.src=base+dress+(variant==='h3'?'-h3':variant==='remotion'?'-awakening-remotion':'-awakening')+'.mp4';
     // Let the decoder present a ready frame before its clock starts. This
     // also gives the large asset request one paint to settle during startup.
     const start=()=>{if(current===own&&!own.abort.signal.aborted)video.play().catch(fail);};
     if(variant==='h3'){
       const ready=()=>{video.removeEventListener('canplay',ready);requestAnimationFrame(start);};
       if(video.readyState>=3)ready();else bind(video,'canplay',ready);
     }else start();
   }catch{fail();}
 }
 listen(window,'lumina:boot-preview',e=>play(true,e.detail||{}));
 listen(window,'lumina:boot-stop',()=>close());
 listen(window,'lumina:boot-setting',e=>{
   enabled=e.detail?.enabled===true;
   try{localStorage.setItem(key,String(enabled));}catch{suite.report('无法保存启动片头选项。');}
   if(!enabled)close();
 });
 listen(window,'lumina:enabled',e=>{if(e.detail?.enabled===false)close();});
 listen(window,'lumina:appearance',e=>{
   if(['everyday','field'].includes(e.detail?.globalOutfit))outfit=e.detail.globalOutfit;
   if(['standard','remotion','h3'].includes(e.detail?.globalEdition))edition=e.detail.globalEdition;
 });
 listen(window,'keydown',e=>{
   if(!current)return;
   if(['Escape',' ','Enter'].includes(e.key)){
     e.preventDefault();e.stopImmediatePropagation();close();
   }else if(e.key==='Tab'){e.preventDefault();current.layer.querySelector('button')?.focus();}
 },{capture:true});
 listen(document,'visibilitychange',()=>{if(document.hidden)close();});
 if(reduced?.addEventListener)listen(reduced,'change',()=>{if(reduced.matches)close();});
 // Wait for the current server settings. Re-enabling an appearance module
 // while already in DSH is never an implicit request to show an intro.
 async function sync(prefs){
   if(!prefs||prefs.error||signal.aborted)return;
   if(!autoAllowed())close();
   if(checked)return;checked=true;
   // Consume this process's first visible activation even if autoplay is
   // switched off. Turning it on must not make a page refresh look like boot.
   if(document.hidden||!document.hasFocus())return;
   const eligible=enabled&&autoAllowed();
   claimRequest=new AbortController();
   claimTimer=setTimeout(()=>claimRequest.abort(),5000);
   try{
     const response=await fetch('/api/dsh/lumina-boot/claim',{method:'POST',credentials:'same-origin',
       headers:{'X-Lumina-Boot':'claim'},signal:claimRequest.signal});
     if(response.ok&&(await response.json())?.play&&eligible&&!signal.aborted&&!current)play();
   }catch{/* Failure to claim leaves the host available immediately. */}
   finally{clearTimeout(claimTimer);}
 }
 const unsubscribe=suite.subscribeSettings(sync);
 void sync(suite.getSettings());
 ctx.effect(()=>()=>{controller.abort();clearTimeout(claimTimer);claimRequest?.abort();unsubscribe();close();},'Lumina intro cleanup');
}
// Local-only audio. Opening the appearance panel lists the saved keys.
// Only an explicitly selected track is loaded into a player.
function createLuminaAudio({section,make,listen,settings,save}){
 const label=(name)=>{const l=make('label',section);make('span',l,name);return l;};
 const volume=make('input',label('播放音量'));
 volume.type='range';volume.min='0';volume.max='1';volume.step='.05';
 volume.value=String(settings.volume??.35);
 const file=make('input',label('导入本地音乐'));
 file.type='file';file.accept='audio/*';file.multiple=true;
 const library=make('select',label('本地播放列表'));
 const placeholder=make('option',library,'选择一首本地音乐');placeholder.value='';
 const audio=make('audio',section);audio.controls=true;audio.preload='none';audio.volume=Number(volume.value);
 const loop=make('input',label('单曲循环'));loop.type='checkbox';loop.checked=audio.loop=settings.loop===true;
 const sound=make('input',label('输入框打字音效'));sound.type='checkbox';sound.checked=settings.typingSound===true;
 const status=make('p',section,'默认静音。音乐仅保存在本机，选择曲目后点击播放。');status.setAttribute('role','status');
 let context,db,ready,disposed=false,activeURL='',pending=0;
 const memory=new Map(),keys=new Map();
 const note=message=>{if(!disposed)status.textContent=message;};
 const add=(id,name)=>{
   if(disposed||keys.has(id))return;
   const opt=make('option',library,name);
   opt.value=id;keys.set(id,opt);
 };
 function open(){
   if(ready)return ready;
   ready=new Promise(resolve=>{
     if(typeof indexedDB==='undefined')return resolve(null);
     try{
       const req=indexedDB.open('lumina-local-media',1);
       req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'});
       req.onblocked=req.onerror=()=>resolve(null);
       req.onsuccess=()=>{
         if(disposed){req.result.close();return resolve(null);}
         db=req.result;
         db.onversionchange=()=>{db?.close();db=null;};
         try{
           const read=db.transaction('tracks','readonly').objectStore('tracks').openKeyCursor();
           read.onsuccess=()=>{
             if(disposed)return resolve(null);
             const cursor=read.result;
             if(!cursor)return resolve(db);
             const id=String(cursor.primaryKey);add(id,id.replace(/:\d+:\d+$/,''));cursor.continue();
           };
           read.onerror=()=>resolve(db);
         }catch{resolve(null);}
       };
     }catch{resolve(null);}
   });
   return ready;
 }
 const store=track=>new Promise(resolve=>{
   if(!db||disposed)return resolve(false);
   try{
     const tx=db.transaction('tracks','readwrite');
     tx.oncomplete=()=>resolve(true);tx.onerror=tx.onabort=()=>resolve(false);
     tx.objectStore('tracks').put(track);
   }catch{resolve(false);}
 });
 const get=id=>new Promise(resolve=>{
   if(memory.has(id))return resolve(memory.get(id));
   if(!db||disposed)return resolve(null);
   try{
     const req=db.transaction('tracks','readonly').objectStore('tracks').get(id);
     req.onsuccess=()=>resolve(req.result?.blob);req.onerror=()=>resolve(null);
   }catch{resolve(null);}
 });
 function release(){
   audio.pause();audio.removeAttribute('src');audio.load();
   if(activeURL)URL.revokeObjectURL(activeURL);
   activeURL='';
 }
 async function select(id){
   const ticket=++pending;
   release();
   if(!id)return;
   const blob=await get(id);
   if(disposed||ticket!==pending)return;
   if(!(blob instanceof Blob))return note('无法读取所选曲目，请重新导入。');
   activeURL=URL.createObjectURL(blob);
   audio.src=activeURL;
 }
 listen(file,'change',async()=>{
   const tracks=[...file.files];file.value='';
   await open();
   let saved=0,temporary=0,skipped=0,first;
   for(const f of tracks){
     if(disposed)return;
     if(!f.type.startsWith('audio/')||f.size>128*1024*1024){skipped++;continue;}
     const track={id:f.name+':'+f.size+':'+f.lastModified,name:f.name,blob:f};
     if(await store(track)){saved++;memory.delete(track.id);}
     else if(!disposed){memory.set(track.id,f);temporary++;}
     add(track.id,f.name);first??=track.id;
   }
   if(disposed)return;
   if(first&&!library.value){library.value=first;await select(first);}
   note(['已保存 '+saved+' 首',temporary?'限当前窗口 '+temporary+' 首':'',
     skipped?'已跳过 '+skipped+' 项，仅支持 128 MB 以内的音频':''].filter(Boolean).join(' · '));
 });
 listen(library,'change',()=>void select(library.value));
 listen(audio,'error',()=>{if(activeURL)note('音频无法播放，请选择其他本地文件。');});
 listen(volume,'input',()=>{audio.volume=Number(volume.value);save();});
 listen(loop,'change',()=>{audio.loop=loop.checked;save();});listen(sound,'change',save);
 function type(e){
   if(!sound.checked||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.key.length!==1)return;
   const target=e.target;
   if(!target.closest?.('textarea,[contenteditable=true]')||!target.closest('[class*="_composer"],[data-dsh-composer]'))return;
   try{
     context??=new (window.AudioContext||window.webkitAudioContext)();
     context.resume().catch(()=>{});
     const osc=context.createOscillator(),gain=context.createGain();
     osc.connect(gain);gain.connect(context.destination);
     gain.gain.setValueAtTime(.012,context.currentTime);
     gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+.035);
     osc.frequency.value=380;osc.start();osc.stop(context.currentTime+.04);
   }catch{}
 }
 return {
   values:()=>({volume:Number(volume.value),loop:loop.checked,typingSound:sound.checked}),
   open,note,type,pause(){audio.pause();context?.suspend().catch(()=>{});},
   dispose(){disposed=true;pending++;release();context?.close().catch(()=>{});db?.close();memory.clear();keys.clear();},
 };
}
/* Scope and the active outfit come first. Secondary choices reuse --la-* and
   the existing 8/12/16 px spacing. One close action, one native modal. */
function mountStandalone(ctx,definition,suite){
 const key='lumina:standalone:v1',listeners=[],inputs=new Map(),cards=new Map(),sections=new Map();
 let stored={},disposed=false,focusBefore=null,scrollFrame=0,dragFrame=0;
 let context=null,inSession=false,saveStatus='本机自动保存',previewFocus=null;
 try{stored=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{}
 const defaults=Object.fromEntries(definition.settings.map(s=>[s.key,s.defaultValue]));
 const styleKeys=['--lumina-glass-opacity','--lumina-glass-blur'];
 const originalStyle=new Map(styleKeys.map(k=>[k,document.body.style.getPropertyValue(k)]));
 const restoreStyle=()=>{for(const [k,v]of originalStyle){if(v)document.body.style.setProperty(k,v);else document.body.style.removeProperty(k);}};
 let enabled=stored.enabled!==false,values={...defaults,...stored.values};
 function make(tag,parent,text){
   const el=document.createElement(tag);if(text)el.textContent=text;parent?.append(el);return el;
 }
 function button(parent,name,action){
   const b=make('button',parent,name);b.type='button';listen(b,'click',action);return b;
 }
 function listen(node,event,fn,options){
   node.addEventListener(event,fn,options);listeners.push(()=>node.removeEventListener(event,fn,options));
 }
 function persist(changed=true){
   try{
     const text=JSON.stringify({enabled,values,...audio.values()});
     localStorage.setItem(key,text);
     if(localStorage.getItem(key)!==text)throw Error();
     saveStatus=changed?'已保存到本机':'本机自动保存';
   }catch{saveStatus='未保存 · 请检查本机存储';refreshScope();return;}
   refreshScope();
   window.dispatchEvent(new CustomEvent('lumina:look-persisted'));
 }
 const motionOK=()=>!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches&&(!suite||suite.getSettings()?.motion==='auto');
 const panel=make('dialog',document.body);panel.id='lumina-settings';panel.hidden=true;
 panel.setAttribute('aria-labelledby','lm-appearance-title');panel.setAttribute('aria-modal','true');
 const header=make('header',panel),heading=make('div',header);
 const title=make('h2',heading,'全局外观');title.id='lm-appearance-title';
 const feedback=make('p',heading);feedback.setAttribute('role','status');
 const actions=make('div',header);actions.className='lumina-settings-panel-actions';
 const sessionButton=button(actions,'当前会话外观',openSession);
 sessionButton.className='lm-ap-scope';sessionButton.setAttribute('aria-controls','lm-ap-session');
 const back=button(actions,'返回全局外观',()=>backToGlobal());back.className='lm-ap-scope';back.hidden=true;
 const toggle=button(actions,'停用外观',()=>{
   if(!suite){enabled=!enabled;apply();return;}
   const data=suite.getSettings();
   if(data&&!data.error)suite.changeSettings({op:'set',id:'appearance',value:!enabled,revision:data.revision}).catch(e=>feedback.textContent=e.message);
 });
 const close=button(actions,'关闭',hide);close.className='lm-ap-close';
 const region=make('div',panel);region.className='lm-ap-region';
 const nav=make('nav',region);nav.setAttribute('aria-label','外观分类');
 const body=make('div',region);body.className='lm-ap-scroll';body.tabIndex=0;
 body.setAttribute('aria-label','外观选项');
 const session=make('div',panel);session.id='lm-ap-session';session.className='lumina-appearance-dialog';session.hidden=true;
 const sessionSummary=make('div',session);sessionSummary.className='lm-ap-current';
 const sessionArt=make('img',sessionSummary);sessionArt.alt='';sessionArt.decoding='async';
 const current=make('div',sessionSummary);
 const currentTitle=make('strong',current),currentOutfit=make('p',current),currentScene=make('p',current),currentDetails=make('p',current);
 const sessionControls=make('div',session);sessionControls.id='lm-ap-session-controls';
 const notifyRuntime=open=>window.dispatchEvent(new CustomEvent('lumina:global-appearance',{detail:{open}}));
 function scope(on){
   inSession=on;
   panel.dataset.scope=on?'session':'global';
   region.hidden=toggle.hidden=sessionButton.hidden=on;
   session.hidden=back.hidden=!on;
   title.textContent=on?'当前会话外观':'全局外观';
   refreshScope();
 }
 function openSession(){
   if(!enabled||!context?.bound||inSession)return;
   window.dispatchEvent(new CustomEvent('lumina:open-session-appearance',{detail:{from:'global'}}));
   if(!sessionControls.firstElementChild){feedback.textContent='请先打开会话再调整会话外观';return;}
   scope(true);session.scrollTop=0;back.focus({preventScroll:true});
 }
 function backToGlobal(message){
   if(!inSession)return;
   scope(false);notifyRuntime(true);scrollSections();
   if(message)feedback.textContent=message;
   (sessionButton.disabled?close:sessionButton).focus({preventScroll:true});
 }
 function hide(){
   if(panel.hidden)return;
   previewFocus=null;
   if(panel.open)panel.close();
   panel.hidden=true;
   if(inSession)scope(false);
   notifyRuntime(false);
   const target=[focusBefore,document.querySelector('.lumina-scene-control'),document.querySelector('.lumina-compact-appearance-trigger'),document.querySelector('[data-lm-launch]')].find(n=>n?.isConnected&&n.getClientRects().length&&!n.disabled);
   target?.focus({preventScroll:true});focusBefore=null;
 }
 function openPanel(opener){
   if(!panel.hidden){if(inSession)backToGlobal();return;}
   if(document.querySelector('.lumina-boot-overlay'))return;
   focusBefore=opener||document.activeElement;context=null;panel.hidden=false;scope(false);
   if(!panel.open)panel.showModal();
   notifyRuntime(true);
   for(const {image,src} of cards.values())if(!image.getAttribute('src'))image.src=src;
   void audio.open();scrollSections();
   close.focus({preventScroll:true});
 }
 listen(panel,'cancel',e=>{e.preventDefault();if(inSession)backToGlobal();else hide();});
 // Handle Back before a close request so a held Escape cannot exit both scopes.
 listen(panel,'keydown',e=>{
   if(e.key!=='Escape'||e.isComposing||!panel.open||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();
   if(e.repeat)return;
   if(inSession)backToGlobal();else hide();
 });
 listen(panel,'close',()=>{if(!panel.open&&!panel.hidden&&!previewFocus)hide();});
 function resumePreview(){
   if(!previewFocus||disposed||panel.hidden||document.querySelector('.lumina-boot-overlay'))return;
   const previous=previewFocus;previewFocus=null;
   if(!panel.open)panel.showModal();
   (previous.isConnected?previous:close).focus({preventScroll:true});
 }
 listen(window,'lumina:overlay',resumePreview);
 function playPreview(selection){
   if(!enabled||!motionOK()){feedback.textContent='请启用外观，并允许系统和套件播放动态效果';return;}
   if(!panel.open||previewFocus)return;
   previewFocus=document.activeElement;panel.close();
   window.dispatchEvent(new CustomEvent('lumina:boot-preview',{detail:selection}));
   resumePreview();
 }
 listen(panel,'click',e=>{
   if(e.target!==panel)return;
   const box=panel.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)hide();
 });
 function scrollSections(){
   if(scrollFrame)return;
   scrollFrame=requestAnimationFrame(()=>{
     scrollFrame=0;if(panel.hidden||disposed)return;
     let current;
     const top=body.getBoundingClientRect().top;
     for(const {section,anchor}of sections.values()){
       if(!current||section.getBoundingClientRect().top-top<=30||body.scrollTop+body.clientHeight>=body.scrollHeight-2)current=anchor;
     }
     for(const {anchor} of sections.values())if(anchor===current)anchor.setAttribute('aria-current','location');else anchor.removeAttribute('aria-current');
   });
 }
 listen(body,'scroll',scrollSections,{passive:true});
 for(const [id,label]of [['wall','背景场景'],['boot','启动片头'],['pet','衣装与桌宠'],['read','布局与阅读'],['audio','本地音频']]){
   const section=make('section',body);section.id='lm-ap-'+id;
   const title=make('h3',section,label);
   const anchor=button(nav,label,()=>{
     const top=section.getBoundingClientRect().top-body.getBoundingClientRect().top+body.scrollTop-12;
     body.scrollTo({top,behavior:motionOK()?'smooth':'instant'});
     title.focus({preventScroll:true});
   });
   title.tabIndex=-1;anchor.setAttribute('aria-controls',section.id);
   sections.set(id,{section,anchor});
 }
 const part=id=>sections.get(id).section;
 const wallScope=make('p',part('wall'));wallScope.className='lm-ap-wall-scope';wallScope.hidden=true;
 function wallGallery(title,detail,items,kind){
   const heading=make('h4',part('wall'),title);
   make('small',heading,detail);
   const gallery=make('div',part('wall'));gallery.className='lm-ap-gallery';
   gallery.dataset.gallery=kind;gallery.setAttribute('role','group');gallery.setAttribute('aria-label',title);
   for(const wall of items){
     const id='wall-'+wall.id;
     const card=button(gallery,'',()=>{
       // Selecting a still never alters motion, outfit, intro, pet or quiet mode.
       values.scene=true;values.sceneChoice=id;
       if(!wall.stillOnly)values.quiet=false;
       apply();
     });
     if(wall.description)card.title=wall.description;
     const image=make('img',card);image.alt='';image.decoding='async';
     image.width=384;image.height=216;
     image.style.objectPosition=wall.x+'% '+wall.y+'%';
     make('span',card,wall.label);card.dataset.lmWallChoice=id;card.setAttribute('aria-label','选择'+wall.label);
     const source=wall.stillOnly?'stills/thumbs/':'walls/thumbs/';
     cards.set(id,{card,image,src:base+source+wall.id+'.webp'});
   }
 }
 wallGallery('动态壁纸','仅在前台播放',luminaMedia.walls,'motion');
 wallGallery('静景集 01','纯静态 · 8 幅插画',luminaMedia.stills,'stills');
 const wallState=make('p',part('wall'),'动态背景仅在前台播放，减少动态时使用静态海报。');
 wallState.dataset.lmWallState='';wallState.setAttribute('role','status');
 const collection=make('div',part('pet'));collection.className='lm-ap-collection';
 const portrait=make('img',collection);portrait.alt='';portrait.decoding='async';
 const wardrobe=make('div',collection);
 const outfitName=make('strong',wardrobe),effective=make('p',wardrobe),petInfo=make('p',wardrobe),portraitInfo=make('p',wardrobe);
 const companion=make('div',collection);companion.className='lm-ap-companion';
 const mascot=make('img',companion);mascot.alt='';mascot.decoding='async';
 const rig=createLuminaHologram(companion);
 const dressName=id=>id==='field'?'外勤':'常服';
 const source=id=>base+(id==='field'?'field-portrait':'everyday')+'.webp';
 const setPicture=(img,src)=>{if(img.getAttribute('src')!==src)img.src=src;};
 const sceneName=id=>inputs.get('sceneChoice').s.options.find(o=>o.value===id)?.label||'自动';
 const sceneIndependent=id=>id==='circuit'||id?.startsWith('wall-');
 const petStatus=(dress,pet)=>{
   if(values.quiet)return '简洁模式已隐藏桌宠';
   if(suite?.getSettings()?.modules?.mascot===false)return '桌宠模块已停用';
   if(!pet)return '侧栏桌宠已关闭';
   return values.displayRig==='holo'?'全息四屏固定使用常服坐姿':'原版桌宠随衣装变化 · '+dressName(dress);
 };
 function refreshScope(){
   const bound=enabled&&context?.bound;
   const local=bound?context.overrides:[];
   const currentDress=bound?context.outfit:values.outfit;
   const currentWall=bound?context.scene:values.sceneChoice;
   const dress=dressName(currentDress);
   const ownOutfit=local.includes('outfit');
   const ownWall=local.includes('sceneChoice');
   const intro=dressName(values.outfit);
   const hidden=values.quiet||!values.scene||context?.hidden;
   const pet=bound?context.pet:values.mascot;
   const previewPet=enabled?currentDress:values.outfit;
   const sessionHint=!enabled?'外观已停用':!bound?'打开会话后可单独设置':local.length?
     (ownOutfit?'会话使用'+dress+'，':'会话')+'覆盖 '+local.length+' 项':'当前会话跟随全局';
   sessionButton.disabled=!bound;
   sessionButton.title=!bound?sessionHint:'只调整当前会话的衣装、背景和阅读设置';
   const restored=!local.length&&context?.sessionStatus==='已恢复跟随全局';
   const scopeHint=!inSession?['默认'+intro,sessionHint,saveStatus]:
     restored?['仅此会话','已恢复跟随全局','已保存到本机']:
     ['仅此会话',local.length?'已覆盖 '+local.length+' 项':'跟随全局',context?.sessionStatus||'本机自动保存'];
   const text=scopeHint.join(' · ');
   if(feedback.textContent!==text)feedback.textContent=text;
   const wallHint=!enabled?'启用外观后显示背景。':values.quiet?'简洁模式已隐藏背景，选择的场景会保留。':
     !values.scene?'主页面背景已关闭。':hidden?'对话中已隐藏背景。':
     ownWall?'当前会话单独使用「'+sceneName(currentWall)+'」。在当前会话外观中将背景改为“跟随全局”即可同步。':'';
   wallScope.hidden=!wallHint;
   if(wallScope.textContent!==wallHint)wallScope.textContent=wallHint;
   if(inSession){
     currentTitle.textContent=context?.title||'本会话';
     currentTitle.title=currentTitle.textContent;
     currentOutfit.textContent='衣装 · '+dress+(ownOutfit?'（会话覆盖，全局为'+intro+'）':'（跟随全局）');
     currentScene.textContent='背景 · '+sceneName(currentWall)+(ownWall?'（会话覆盖）':'（跟随全局）')+(hidden?' · 当前隐藏':sceneIndependent(currentWall)?' · 独立画面':'');
     currentDetails.textContent=petStatus(currentDress,pet);
     setPicture(sessionArt,source(currentDress));sessionArt.alt=dress+'立绘预览';
   }
   outfitName.textContent='全局衣装 · '+intro;
   effective.textContent=!bound?'启动片头使用'+intro:ownOutfit?'当前会话使用'+dress+' · 已单独覆盖':'当前会话跟随全局 · '+dress;
   petInfo.textContent=petStatus(previewPet,pet);
   portraitInfo.textContent=!enabled?'启用外观后可见立绘':values.quiet?'简洁模式已隐藏立绘':!values.artwork?'陪伴立绘已关闭':
    !hidden&&currentWall?.startsWith('wall-')?'独立壁纸保留原画，已隐藏立绘':'立绘仅在宽屏新会话显示';
   if(!panel.hidden&&!inSession&&artVisible){
     setPicture(portrait,source(values.outfit));portrait.alt=outfitName.textContent+'预览';
     const holo=values.displayRig==='holo';
     const mascotDress=holo?'everyday':previewPet==='field'?'field':'everyday';
     setPicture(mascot,base+mascotDress+'-mascot-normal.webp');mascot.alt=dressName(mascotDress)+'桌宠预览';
     rig.update({active:holo,motion:false});
   }else rig.update({active:false});
 }
 let artVisible=typeof IntersectionObserver==='undefined';
 const view=artVisible?null:new IntersectionObserver(([entry])=>{
   if(disposed)return;
   artVisible=entry.isIntersecting;
   if(artVisible)refreshScope();else rig.update({active:false});
 },{root:body});
 view?.observe(collection);
 const layout={
   wall:['sceneChoice','stillQuality','wallpaperMode','scene','sceneStrength','sceneDuringChat','tone'],
   boot:['motionEdition'],
   pet:['outfit','mascot','displayRig','mascotSize','motion','mood','compute','progression','artwork','size','opacity'],
   read:['theme','layout','quiet','glassOpacity','glassBlur','particleCount','icons','panels','archiveManager']
 };
 for(const [group,keys] of Object.entries(layout))for(const k of keys){
   const s=definition.settings.find(x=>x.key===k);
   if(!s)continue;
   const caption=k==='outfit'?'全局衣装':s.label;
   const label=make('label',part(group));make('span',label,caption);
   const n=make(s.type==='select'?'select':'input',label);n.dataset.key=k;n.setAttribute('aria-label',caption);
   if(s.type==='select'){
     let parent=n;
     for(const o of s.options){
       if(!o.group)parent=n;
       else if(parent===n||parent.label!==o.group){parent=make('optgroup',n);parent.label=o.group;}
       const v=make('option',parent,o.label);v.value=o.value;
     }
   }else{
     n.type=s.type==='boolean'?'checkbox':'range';
     for(const key of ['min','max','step'])if(s[key]!==undefined)n[key]=s[key];
   }
   const output=s.type==='range'?make('output',label):null;inputs.set(k,{n,output,s});
   if(output)listen(n,'input',()=>{
     values[k]=Number(n.value);output.textContent=n.value+(s.unit||'');
     if(!dragFrame)dragFrame=requestAnimationFrame(()=>{dragFrame=0;if(!disposed)render();});
   });
   listen(n,'change',()=>{values[k]=s.type==='boolean'?n.checked:s.type==='range'?Number(n.value):n.value;apply();});
 }
 const bootSection=part('boot'),bootInfo=make('p',bootSection);
 const bootLabel=make('label',bootSection);make('span',bootLabel,'启动时自动播放（默认关闭）');
 const bootAuto=make('input',bootLabel);bootAuto.type='checkbox';
 try{bootAuto.checked=localStorage.getItem('lumina:boot:enabled:v3')==='true';}catch{}
 listen(bootAuto,'change',()=>{
   const next=bootAuto.checked;
   window.dispatchEvent(new CustomEvent('lumina:boot-setting',{detail:{enabled:next}}));
   try{
     if(localStorage.getItem('lumina:boot:enabled:v3')!==String(next))throw Error();
     saveStatus='已保存到本机';
   }catch{saveStatus='片头设置未保存，请检查本机存储';}
   refreshScope();
 });
 const bootActions=make('div',bootSection);bootActions.className='lm-ap-actions';
 const preview=button(bootActions,'预览片头',()=>playPreview({outfit:values.outfit,edition:values.motionEdition}));
 const match=button(bootActions,'匹配片尾场景',()=>{
   const id=pairedWall();
   if(id){values.sceneChoice=id;values.quiet=false;values.scene=true;apply();}
 });
 function pairedWall(){
   const id=values.outfit==='field'?'wall-aurora':'wall-observatory';
   return cards.has(id)&&luminaMedia.intros.includes(values.outfit)&&values.motionEdition==='h3'?id:null;
 }
 const outfitNote=make('p',part('pet'),'换装会调整原版桌宠、立绘、观测室与启动片头。琥珀回路、动态壁纸和静景保留各自的画面。');
 collection.after(outfitNote);
 const reset=button(part('read'),'恢复默认外观',()=>{values={...defaults};apply();});
 reset.className='lm-ap-reset';
 const audio=createLuminaAudio({section:part('audio'),make,listen,settings:stored,save:persist});
 const atmosphere=make('div',document.body);atmosphere.id='lumina-particles';atmosphere.setAttribute('aria-hidden','true');
 for(let i=0;i<12;i++){
   const p=make('i',atmosphere);p.style.setProperty('--x',String((i*37+11)%100));p.style.setProperty('--delay',String(-i*1.7)+'s');
 }
 listen(document,'keydown',e=>{if(enabled)audio.type(e);});
 function pause(){
   if(document.hidden)audio.pause();
   atmosphere.classList.toggle('paused',document.hidden||!document.hasFocus());
 }
 listen(document,'visibilitychange',pause);
 listen(window,'blur',pause);listen(window,'focus',pause);
 function render(){
   if(enabled){
     document.body.style.setProperty('--lumina-glass-opacity',Math.max(80,Math.min(100,Number(values.glassOpacity)||92))+'%');
     document.body.style.setProperty('--lumina-glass-blur',Math.max(0,Math.min(24,Number(values.glassBlur)||0))+'px');
   }else restoreStyle();
   definition.apply(enabled?{values,visibility:{}}:null);
   if(!enabled)definition.nativePet?.(values);
   atmosphere.hidden=!enabled||values.quiet||values.motion===false||!motionOK();
   for(const [i,n]of [...atmosphere.children].entries())n.hidden=i>=Number(values.particleCount??6);
   pause();
 }
 function apply(changed=true){
   toggle.textContent=enabled?'停用外观':'启用外观';toggle.setAttribute('aria-pressed',String(enabled));
   window.dispatchEvent(new CustomEvent('lumina:enabled',{detail:{enabled}}));
   render();
   for(const [k,{n,output,s}]of inputs){
     if(s.type==='boolean')n.checked=values[k]===true;else n.value=String(values[k]);
     if(output)output.textContent=n.value+(s.unit||'');
   }
   for(const [id,{card}] of cards)card.setAttribute('aria-pressed',String(values.scene&&values.sceneChoice===id));
   const pair=pairedWall();
   match.hidden=!pair;match.disabled=!!(pair&&values.sceneChoice===pair&&values.scene&&!values.quiet);
   preview.disabled=!enabled;
   const intro=values.outfit==='field'?'外勤':'常服';
   bootInfo.textContent='使用全局衣装「'+intro+'」，每次启动至多自动播放一次。静音，Esc 可跳过。'+
     (pair?'片尾对应「'+cards.get(pair).card.textContent+'」。手动匹配只更改全局背景。':'');
   if(!enabled)audio.pause();
   persist(changed);
 }
 const api={
   refresh(){render();refreshScope();},
   get enabled(){return enabled;},get isOpen(){return !panel.hidden;},
   setEnabled(next){
     enabled=next!==false;context=null;
     if(!enabled&&inSession)backToGlobal('外观已停用，请启用后再调整当前会话');
     apply();
     if(!panel.hidden)notifyRuntime(true);
   },
   open:openPanel,close:hide,back:backToGlobal,preview:playPreview,
   syncSession(next){context=next;refreshScope();}
 };
 if(!Object.hasOwn(window,'__luminaGlobalSettings'))window.__luminaGlobalSettings=api;
 apply(false);
 ctx.effect(()=>()=>{
   disposed=true;cancelAnimationFrame(scrollFrame);cancelAnimationFrame(dragFrame);
   for(const f of listeners)f();audio.dispose();view?.disconnect();rig.dispose();
   if(window.__luminaGlobalSettings===api)delete window.__luminaGlobalSettings;
   if(panel.open)panel.close();panel.remove();atmosphere.remove();restoreStyle();
 },'Lumina integrated settings cleanup');
 return api;
}

 const React=require('react');
 function registerLuminaSettings(ctx,suite){
  const Settings=createLuminaSettings(suite);
  function LuminaSettingsSection(props){
   return React.createElement(Settings,{...props,feature:suite.feature});
  }
  ctx.slots.inject('settings.section',()=>ctx.slots.register({
   name:'settings.section',id:'lumina-amber',order:8,label:'流眄',
  },LuminaSettingsSection));
 }
 function mountSkin(ctx,suite,first,readySheet){
  const body=document.body;
  const owned=[];
  const marked=new Map();
  const attrs=['data-dsh-lumina-amber','data-lumina-theme','data-lumina-palette-swap','data-lumina-icons','data-lumina-active','data-lumina-panels','data-lumina-archive-open','data-lumina-sidebar-collapsed'];
  const originals=new Map(attrs.map(key=>[key,body.getAttribute(key)]));
  const make=(tag,id,parent)=>{const node=document.createElement(tag);if(id)node.id=id;if(parent)parent.append(node);return node;};
  const icon=(name)=>{const node=document.createElement('span');node.className='lumina-manager-icon';node.setAttribute('aria-hidden','true');node.style.setProperty('--lumina-action-icon',`url("${base}${name}.svg")`);return node;};

  const css=readySheet||make('link','lumina-amber-style',document.head);
  if(readySheet){css.id='lumina-amber-style';css.media='all';}
  else{css.rel='stylesheet';css.fetchPriority='high';css.href=base+'skin.css';}
  css.setAttribute('data-lumina-owned','');owned.push(css);
  const favicon=make('link','lumina-amber-favicon',document.head);
  favicon.rel='icon';favicon.type='image/png';favicon.href=base+'lumina-icon.png';favicon.setAttribute('data-lumina-owned','');owned.push(favicon);
  body.setAttribute('data-dsh-lumina-amber','');

  const scene=make('div','lumina-scene',body);scene.setAttribute('aria-hidden','true');owned.push(scene);
  const sceneImage=make('img','lumina-scene-image',scene);sceneImage.alt='';sceneImage.fetchPriority='high';sceneImage.decoding='async';
  const circuitFrame=make('div','lumina-circuit-frame',body);circuitFrame.setAttribute('aria-hidden','true');owned.push(circuitFrame);
  const art=make('div','lumina-amber-art',body);art.setAttribute('aria-hidden','true');owned.push(art);
  const image=make('img','lumina-portrait',art);image.alt='';image.draggable=false;image.decoding='async';image.fetchPriority='low';image.loading='lazy';
  const brand=make('div','lumina-amber-brand',body);brand.textContent='LuminaEmber / AMBER CIRCUIT';brand.setAttribute('aria-hidden','true');owned.push(brand);

  const mascot=make('section','lumina-sidebar-mascot');mascot.setAttribute('aria-label','流眄 / LuminaEmber 外观装饰');owned.push(mascot);
  const wordmark=make('div','lumina-wordmark',mascot),mark=make('img','lumina-wordmark-icon',wordmark);mark.src=base+'lumina-icon.png';mark.alt='';
  make('span','lumina-wordmark-title',wordmark).textContent='LuminaEmber';
  make('span','lumina-wordmark-caption',mascot).textContent='AMBER CIRCUIT / 琥珀回路';
  const chibi=make('img','lumina-chibi',mascot);chibi.fetchPriority='low';chibi.decoding='async';chibi.alt='';chibi.draggable=false;
  make('div','lumina-mascot-note',mascot).textContent='一点微光，陪你把想法写完。';

  const archiveSlot=make('div','lumina-archive-slot');owned.push(archiveSlot);
  const archiveTrigger=make('button','lumina-archive-trigger',archiveSlot);
  archiveTrigger.type='button';archiveTrigger.setAttribute('aria-haspopup','dialog');archiveTrigger.setAttribute('aria-controls','lumina-archive-panel');archiveTrigger.setAttribute('aria-expanded','false');
  archiveTrigger.append(icon('archive'));
  const archiveTriggerLabel=make('span','lumina-archive-trigger-label',archiveTrigger);archiveTriggerLabel.textContent='会话管理器';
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

  let dynamics=luminaScope.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base,first});
  first=null;
  let skinActive=true,petOnly=null;
  const defaults={motion:true,mood:'auto',compute:'auto',tone:'auto',sceneChoice:'auto',progression:false,layout:'focus',outfit:'everyday',quiet:false,theme:'auto',mascot:true,mascotSize:180,scene:true,sceneStrength:42,sceneDuringChat:true,artwork:true,portrait:'everyday',size:280,opacity:55,icons:true,panels:true,archiveManager:true};
  let queued=false,disposed=false,archiveRequest,archiveItems=[],returnFocus=null;
  const iconNames=[[/^(插件市场|插件商店|plugin market)/i,'market'],[/^(插件|plugins)$/i,'plugins'],[/^(自动化任务|自动化|automations)/i,'clock'],[/^(上下文洞察|context)/i,'context'],[/^(更多|more)$/i,'more'],[/^(设置|settings)/i,'settings'],[/^(搜索|search)/i,'search'],[/^(新会话|新对话|new chat|new session)/i,'new']];

  let sidebarResize=null,observedSidebar=null;
  function sync(){
   if(disposed||!skinActive)return;
   const sidebar=document.querySelector('[data-slot="sidebar"]');
   const pane=document.querySelector("[data-slot='sidebar'] > :first-child");
   // The host's slot can be display:contents; measure/observe its real flex pane.
   const width=pane?.getBoundingClientRect?.().width??sidebar?.getBoundingClientRect?.().width;
   const collapsed=String(typeof width==='number'&&width<160);
   if(body.getAttribute('data-lumina-sidebar-collapsed')!==collapsed){body.setAttribute('data-lumina-sidebar-collapsed',collapsed);dynamics?.tick();}
   mascot.toggleAttribute?.('data-small',width<239);
   if(pane&&observedSidebar!==pane&&typeof ResizeObserver==='function'){sidebarResize?.disconnect();observedSidebar=pane;sidebarResize=new ResizeObserver(sync);sidebarResize.observe(pane);}
   if(pane){
    const anchor=pane.querySelector(":scope > [class*='logoRow'], :scope > [class*='topStrip']");
    if(mascot.parentElement!==pane){if(anchor)anchor.after(mascot);else pane.prepend(mascot);}
    if(archiveSlot.parentElement!==pane){mascot.after(archiveSlot);}
    for(const host of marked.keys())if(!host.isConnected)marked.delete(host);
    for(const host of pane.querySelectorAll('button,a,[role="button"]')){
     if(host.closest('#lumina-sidebar-mascot,#lumina-archive-slot,.lm-side,[data-lm-launch]'))continue;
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
   archiveTrigger.setAttribute('aria-label',items.length===0?'打开会话管理器':'打开会话管理器，'+items.length+' 个会话');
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

  function closeArchiveManager(){
   previewAbort?.abort();clearPreviewMedia();reviewed=null;previewBox.hidden=true;
   archiveRequest?.abort();archiveRequest=undefined;
   archiveLayer.hidden=true;archiveTrigger.setAttribute('aria-expanded','false');body.removeAttribute('data-lumina-archive-open');
   if(returnFocus&&typeof returnFocus.focus==='function')returnFocus.focus();
   returnFocus=null;
  }

  async function openDeleteConfirm(item){
   if(reviewed?.sessionId!==item.sessionId){previewSession(item);return;}
   if(!suite){archiveStatus.textContent='删除服务不可用，请重新加载插件。';return;}
   try{
    const result=await suite.action('delete',[item.sessionId]);
    if(result.changed){
     previewAbort?.abort();clearPreviewMedia();reviewed=null;previewBox.hidden=true;
     await loadArchiveSessions();
    }
   }catch(e){archiveStatus.textContent=e.message;}
  }

  function onKeyDown(event){
   if(archiveLayer.hidden||document.querySelector('.lm-dialog[open]'))return;
   if(event.key==='Escape'){event.preventDefault();closeArchiveManager();return;}
   if(event.key!=='Tab')return;
   const scope=archivePanel;
   const focusable=[...scope.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((node)=>!node.disabled&&node.hidden!==true);
   if(focusable.length===0)return;
   const first=focusable[0],last=focusable[focusable.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }

  // Theme colors must reach the panel and its controls in one paint. DSH
  // can throttle frames while an independent workspace is in front.
  let paletteFrame=0;
  function clearPalette(){
   if(paletteFrame)window.cancelAnimationFrame?.(paletteFrame);
   paletteFrame=0;
   body.removeAttribute('data-lumina-palette-swap');
  }
  function beginPalette(){
   if(!skinActive||disposed||!window.requestAnimationFrame)return;
   if(paletteFrame)window.cancelAnimationFrame?.(paletteFrame);
   body.setAttribute('data-lumina-palette-swap','');
   paletteFrame=window.requestAnimationFrame(()=>{
    paletteFrame=window.requestAnimationFrame(clearPalette);
   });
  }
  function suspend(){
   if(!skinActive)return;skinActive=false;clearPalette();document.documentElement?.removeAttribute?.('data-lm-hide-shortcut');dynamics?.dispose();dynamics=null;observer.disconnect();sidebarResize?.disconnect();observedSidebar=null;archiveRequest?.abort();window.removeEventListener('resize',sync);window.removeEventListener('keydown',onKeyDown);
   archiveLayer.hidden=true;
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}marked.clear();
   for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   // Keep the verified, inert stylesheet for re-enable. Reattaching a
   // removed link could start another network request during a handoff.
   css.media='not all';
   for(const node of owned)if(node!==css)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  }
  function resume(){
   if(skinActive)return;skinActive=true;css.media='all';document.head.append(favicon);for(const node of [scene,circuitFrame,art,brand,archiveLayer])body.append(node);body.setAttribute('data-dsh-lumina-amber','');
   const first=luminaScope.LuminaDynamics?.warm(ctx,base,undefined,true);
   dynamics=luminaScope.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base,first});observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase','data-ds-dark-theme','data-ds-light-theme']});window.addEventListener('resize',sync);window.addEventListener('keydown',onKeyDown);
  }
  function update(state){
   if(!state||suite&&!suite.enabled('appearance')){suspend();return;}
   petOnly?.dispose();petOnly=null;
   resume();
   const v={...defaults,...state.values},visible=v.quiet!==true&&state.visibility?.schedule!==false;
   if(suite?.getSettings()?.modules){
    if(!suite.enabled('mascot'))v.mascot=false;
    if(!suite.enabled('manager'))v.archiveManager=false;
    if(suite.getSettings().motion!=='auto')v.motion=false;
   }
   const theme=['light','dark'].includes(v.theme)?v.theme:'auto';
   const previous=body.getAttribute('data-lumina-theme');
   if(previous!==theme){
    if(previous)beginPalette();
    body.setAttribute('data-lumina-theme',theme);
   }
   body.setAttribute('data-lumina-icons',String(v.icons!==false&&v.quiet!==true));body.setAttribute('data-lumina-panels',String(v.panels!==false));
   scene.hidden=!visible||v.scene===false;scene.setAttribute('data-during-chat',String(v.sceneDuringChat===true));
   circuitFrame.hidden=v.quiet===true;
   scene.style.setProperty('--lumina-scene-opacity',String(Math.max(10,Math.min(95,Number(v.sceneStrength)||42))/100));
   art.hidden=!visible||v.artwork!==true;brand.hidden=v.quiet===true;mascot.hidden=!visible||v.mascot===false;
   archiveSlot.hidden=!!suite||v.archiveManager===false;
   if(suite)document.documentElement.toggleAttribute('data-lm-hide-shortcut',v.archiveManager===false);
   if(!suite&&archiveSlot.hidden&&!archiveLayer.hidden)closeArchiveManager();
   mascot.style.setProperty('--lumina-mascot-size',Math.max(100,Math.min(240,Number(v.mascotSize)||180))+'px');mascot.setAttribute('data-motion',String(v.motion===true));
   if(!dynamics){
    if(!art.hidden)image.src=base+(v.outfit==='field'?'field-portrait.webp':'everyday.webp');
    if(!mascot.hidden)chibi.src=base+'everyday-mascot-normal.webp';
   }
   art.style.width=Math.max(160,Math.min(400,Number(v.size)||280))+'px';art.style.opacity=String(Math.max(10,Math.min(70,Number(v.opacity)||55))/100);art.style.setProperty('--lumina-art-width',art.style.width);art.style.setProperty('--lumina-art-opacity',art.style.opacity);sync();
   dynamics?.update({values:v,visibility:state.visibility});
  }

  archiveTrigger.addEventListener('click',()=>suite?suite.openManager():openArchiveManager());
  archiveClose.addEventListener('click',closeArchiveManager);
  archiveBackdrop.addEventListener('click',closeArchiveManager);
  archiveRefresh.addEventListener('click',loadArchiveSessions);
  window.addEventListener('keydown',onKeyDown);

  const observer=new MutationObserver(records=>{
   if(body.getAttribute('data-lumina-theme')==='auto'&&records.some(r=>r.target===body&&
     (r.attributeName==='data-ds-dark-theme'||r.attributeName==='data-ds-light-theme')))beginPalette();
   if(queued||disposed||!records.some(record=>!record.target.closest?.('#lumina-sidebar-mascot,#lumina-archive-slot,#lumina-archive-layer,#lumina-scene,#lumina-amber-art,[data-chat-flow],.lm-side,.lm-manager,.lm-dialog,.lm-settings,.lm-toast-status,#lumina-settings')))return;
   queued=true;(window.requestAnimationFrame?.bind(window)||queueMicrotask)(()=>{queued=false;sync();});
  });
  observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase','data-ds-dark-theme','data-ds-light-theme']});
  window.addEventListener('resize',sync);

  const definition={protocol:2,skinId:'lumina-amber',title:'流眄 · 琥珀回路',settings:[
   {key:'glassOpacity',type:'range',label:'阅读玻璃填充',defaultValue:92,min:80,max:100,step:1,unit:'%'},
   {key:'glassBlur',type:'range',label:'玻璃模糊',defaultValue:16,min:0,max:24,step:2,unit:'px'},
   {key:'particleCount',type:'select',label:'琥珀微光粒子',defaultValue:'6',options:[{value:'0',label:'关闭'},{value:'6',label:'少量'},{value:'12',label:'轻盈'}]},
   {key:'quiet',type:'boolean',label:'简洁模式（隐藏小人、背景与立绘）',defaultValue:false},
   {key:'theme',type:'select',label:'页面配色',defaultValue:'auto',options:[{value:'auto',label:'跟随 DSH'},{value:'light',label:'银白 · 日间'},{value:'dark',label:'墨灰 · 夜间'}]},
   {key:'outfit',type:'select',label:'流眄衣装（人物、场景与片头）',defaultValue:'everyday',options:[{value:'everyday',label:'常服'},{value:'field',label:'外勤 · 夹克长裤 / 低马尾'}]},
   {key:'motionEdition',type:'select',label:'片头动效版本',defaultValue:'standard',options:[{value:'standard',label:'标准版'},{value:'remotion',label:'Remotion 动效版'},...(luminaMedia.intros.length?[{value:'h3',label:'H3 · 场景片头'}]:[])]},
   {key:'mascot',type:'boolean',label:'侧栏小流眄',defaultValue:true},
   {key:'displayRig',type:'select',label:'桌宠显示方式',defaultValue:'classic',options:[{value:'classic',label:'原版 · 随衣装与状态变化'},{value:'holo',label:'全息四屏 · 常服坐姿'}]},
   {key:'mascotSize',type:'range',label:'小流眄 高度',defaultValue:180,min:100,max:240,step:10,unit:'px',visibleWhen:{key:'mascot',values:[true]}},
   {key:'motion',type:'boolean',label:'角色微动画',defaultValue:true},
   {key:'scene',type:'boolean',label:'主页面背景',defaultValue:true},
   {"key": "layout", "type": "select", "label": "实用布局", "defaultValue": "immersive", "options": [{"value": "immersive", "label": "沉浸观测室"}, {"value": "focus", "label": "专注工作台"}, {"value": "compact", "label": "紧凑维护台"}]},
   {"key": "sceneChoice", "type": "select", "label": "背景场景", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动"}, {"value": "observatory", "label": "原版观测室"}, {"value": "wide", "label": "全幅观测室"}, {"value": "circuit", "label": "琥珀回路"},...luminaMedia.walls.map(w=>({value:'wall-'+w.id,label:w.label,group:'动态壁纸'})),...luminaMedia.stills.map(w=>({value:'wall-'+w.id,label:w.label,group:'静景集 01'}))]},
   {key:'stillQuality',type:'select',label:'静景集画质',defaultValue:'lite',options:[{value:'lite',label:'轻量 · 1280 × 720'},{value:'native',label:'高清 · 1672 × 941'}]},
   {key:'wallpaperMode',type:'select',label:'动态背景播放',defaultValue:'auto',options:[{value:'auto',label:'自动 · 性能调整'},{value:'loop',label:'完整循环'},{value:'low',label:'低动态循环'},{value:'still',label:'静态海报'}]},
   {"key": "tone", "type": "select", "label": "背景时段", "defaultValue": "auto", "options": [{"value": "auto", "label": "跟随本地时间"}, {"value": "day", "label": "日间"}, {"value": "dusk", "label": "暮色"}, {"value": "night", "label": "夜间"}]},
   {"key": "mood", "type": "select", "label": "小流眄 精神底态", "defaultValue": "auto", "options": [{"value": "auto", "label": "时间与连续使用"}, {"value": "energetic", "label": "精力充沛"}, {"value": "normal", "label": "平常"}, {"value": "tired", "label": "疲惫"}]},
   {"key": "compute", "type": "select", "label": "运算效果上限", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动 · 缺失时显示未知"}, {"value": "normal", "label": "轻量运算"}, {"value": "high", "label": "超频"}]},
   {key:'progression',type:'boolean',label:'连续使用渐变（支持当前会话覆盖）',defaultValue:false},
   {key:'sceneStrength',type:'range',label:'背景可见度',defaultValue:42,min:10,max:95,step:2,unit:'%',visibleWhen:{key:'scene',values:[true]}},
   {key:'sceneDuringChat',type:'boolean',label:'对话中保留背景（文字区自动衬底）',defaultValue:true},
   {key:'icons',type:'boolean',label:'琥珀回路导航图标',defaultValue:true},
   {key:'panels',type:'boolean',label:'主题面板与输入框',defaultValue:true},
   {key:'archiveManager',type:'boolean',label:'侧栏会话管理器入口',defaultValue:true},
   {key:'artwork',type:'boolean',label:'角色陪伴立绘',defaultValue:true},
   {key:'size',type:'range',label:'立绘大小',defaultValue:280,min:160,max:400,step:20,unit:'px',visibleWhen:{key:'artwork',values:[true]}},
   {key:'opacity',type:'range',label:'立绘透明度',defaultValue:55,min:10,max:70,step:1,unit:'%',visibleWhen:{key:'artwork',values:[true]}},
   {key:'schedule',type:'visibility-schedule',label:'人物与背景显示时段',defaultValue:{enabled:false,outside:'visible',ranges:[]}}
  ],apply:update,
  nativePet(values){
    if(disposed||!suite||suite.enabled('appearance')||!suite.enabled('mascot')||values.mascot===false||values.quiet){
      petOnly?.dispose();petOnly=null;return;
    }
    petOnly??=createLuminaPet(ctx,base);
    petOnly.update({...values,motion:values.motion!==false&&suite.getSettings()?.motion==='auto'});
  }};

  // The standalone settings apply synchronously, including a disabled skin.
  // Rendering defaults first would issue an unrelated background request.
  const settings=mountStandalone(ctx,definition,suite);
  if(suite){
   suite.registerSkin({
    legacy:openArchiveManager,open:()=>settings.open(),
    sync(next){
     if(!settings)return;
     if(settings.enabled!==next.modules.appearance)settings.setEnabled(next.modules.appearance);
     else settings.refresh?.();
    },
   });
  }else if(typeof fetch==='function')loadArchiveSessions();

  ctx.effect(()=>()=>{
   petOnly?.dispose();document.documentElement?.removeAttribute?.('data-lm-hide-shortcut');
   clearPalette();dynamics?.dispose();disposed=true;observer.disconnect();sidebarResize?.disconnect();window.removeEventListener('resize',sync);archiveRequest?.abort();window.removeEventListener('keydown',onKeyDown);
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}
   marked.clear();for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   for(const node of owned)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  },'lumina complete skin cleanup');
 }
 function apply(ctx){
  // DSH may retain a discoverable client package after its server bundle is disabled.
  // Mount presentation only while this skin's own fixed asset route is actually active.
  if(typeof fetch!=='function'){mountSkin(ctx,null,luminaScope.LuminaDynamics?.warm(ctx,base));return;}
  const early=luminaStart&&!luminaStart.controller.signal.aborted?luminaStart:null;
  luminaStart=null;
  if(early){early.claimed=true;clearTimeout(early.timer);}
  let cancelled=false,releaseRetry;
  const request=early?.controller||new AbortController();
  ctx.effect(()=>()=>{cancelled=true;request.abort();early?.release();releaseRetry?.();},'Lumina activation probe cleanup');
  function retrySection(){
   // No suite CSS is available. Only a native settings slot is safe here.
   const retry=()=>{
    if(cancelled||!releaseRetry)return;
    releaseRetry();releaseRetry=null;
    run(null);
   };
   function StylesUnavailable(){
    return React.createElement('section',null,
      React.createElement('p',{role:'alert'},'流眄界面样式未能加载，已保留 DSH 原生界面。请在连接稳定后重试。'),
      React.createElement('button',{type:'button',onClick:retry},'重试加载流眄'));
   }
   releaseRetry=ctx.slots.inject('settings.section',()=>ctx.slots.register({
    name:'settings.section',id:'lumina-amber',order:8,label:'流眄',
   },StylesUnavailable));
  }
  // Desktop can rebuild the first transport generation while the module is loading.
  // Mutations are never auto-replayed, including after a manual settings retry.
  async function activate(start){
   for(const delay of [0,400,1000,2000,4000,8000,12000]){
    if(delay)await new Promise(done=>setTimeout(done,delay));
    if(cancelled)return;
    const response=start&&!delay?await start.probe:await probeLuminaSkin(request.signal);
    if(cancelled||[401,403,404].includes(response?.status)){request.abort();return;}
    if(!response?.ok)continue;
    const [initial,css]=await Promise.all([
     start&&!delay?start.settings:null,loadLuminaSheet('suite.css',request.signal),
    ]);
    if(cancelled){css?.remove();return;}
    if(!css){retrySection();return;}
    const suite=mountLuminaSuite(ctx,start?.invalid?null:initial,css);
    registerLuminaSettings(ctx,suite);
    if(document.getElementById('lumina-settings')||document.body.hasAttribute('data-dsh-lumina-amber')){
     suite.report('检测到已挂载的旧版流眄外观。请停用旧版并重启，管理器仍可使用。');
     return;
    }
    let release,loading=false;
    async function present(state,open=false){
     if(cancelled||loading||!state?.modules||state.error)return;
     release?.();loading=true;
     const sheet=await loadLuminaSheet('skin.css',request.signal);
     if(cancelled){sheet?.remove();return;}
     if(!sheet){
      loading=false;
      const retry=()=>present(suite.getSettings(),true);
      suite.registerSkin({sync(){},open:retry,legacy:retry});
      suite.report('流眄外观样式加载失败。请在流眄设置中点击“全局外观设置”重试。');
      return;
     }
     const latest=suite.getSettings();
     const first=latest?.modules?.appearance?luminaScope.LuminaDynamics?.warm(ctx,base,start?.plate,true):null;
     try{
      mountSkin(ctx,suite,first,sheet);
     }catch(error){sheet.remove();console.error('[流眄] 外观加载失败',error);return;}
     // A failed optional intro must leave the working controls styled.
     try{mountBoot(ctx,suite);}catch(error){console.error('[流眄] 片头加载失败',error);}
     if(open)suite.openAppearance();
    }
    if(suite.getSettings()?.modules)await present(suite.getSettings());
    else release=suite.subscribeSettings(present);
    return;
   }
   if(!cancelled)console.warn('[流眄] 服务未就绪，请重新加载插件');
  }
  function run(start){
   activate(start).catch(error=>{if(!cancelled)console.error('[流眄] 客户端加载失败',error);})
    .finally(()=>start?.release());
  }
  run(early);
 }
 return {inject:['layout','slots','uiWorkspace'],apply};
}});
})();
