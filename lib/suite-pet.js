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
