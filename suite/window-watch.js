// A single read-only request can wait for up to six windows. It never issues
// a command or a receipt. Only the normal per-window sync can do that.
export function windowWatch(views,version,timeout=2200){
  const waiting=new Set();
  function notify(){
    for(const check of waiting)check();
  }
  function watch({items,revision},signal){
    signal?.throwIfAborted();
    if(!Array.isArray(items)||items.length<1||items.length>6||
        items.some(o=>typeof o?.key!=='string'||o.key.length>80||
          !(o.id===null||typeof o.id==='string'&&o.id.length<=160))||
        new Set(items.map(row=>row.key)).size!==items.length||!Number.isSafeInteger(revision))
      throw Object.assign(Error('请刷新窗口列表。'),{status:400,code:'windows/watch'});
    if(waiting.size>=6)throw Object.assign(Error('窗口连接正忙。'),{status:409,code:'windows/busy'});
    const now=Date.now();
    for(const {key} of items){
      const view=views.get(key);
      if(view?.panelId&&!view.closed)view.pulled=now;
    }
    return new Promise((resolve,reject)=>{
      let timer;
      function done(){
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        waiting.delete(check);
      }
      function abort(){done();reject(signal.reason);}
      function check(elapsed=false){
        const ready=[],windowRevision=version();
        for(let i=0;i<items.length;i++){
          const {key,id}=items[i],v=views.get(key);
          if(!v?.panelId||v.closed||v.selected!==id||(v.command&&!v.issued))ready.push(i);
        }
        if(!elapsed&&!ready.length&&windowRevision===revision)return;
        done();resolve({ready,windowRevision});
      }
      waiting.add(check);
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>check(true),timeout);
      check();
    });
  }
  function dispose(){for(const check of waiting)check(true);}
  return {watch,notify,dispose};
}
