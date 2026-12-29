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
