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
