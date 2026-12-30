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
