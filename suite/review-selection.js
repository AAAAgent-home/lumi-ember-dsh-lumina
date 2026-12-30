// The owner keeps at most one explicitly saved, short-lived selection. There
// is no approval, execution plan, message content or inferred relation here.
import {randomUUID} from 'node:crypto';

const day=24*60*60*1000;
const failure=(status,code,message)=>Object.assign(new Error(message),{status,code});
const invalid=()=>failure(409,'review/format','暂存清单格式无法识别。已保留原记录，请重新勾选要核对的会话。');
const stale=()=>failure(409,'review/stale','暂存清单已变化或过期，请刷新会话管理器后再核对。');
const empty=()=>({format:1,selection:null});
function validIds(ids){
  return Array.isArray(ids)&&ids.length>0&&ids.length<=500&&new Set(ids).size===ids.length&&
    [...ids].every(id=>typeof id==='string'&&/^[A-Za-z0-9_.-]{1,160}$/.test(id)&&
      !['.','..','__proto__','prototype','constructor'].includes(id));
}
function parse(value){
  if(value?.format!==1||Object.keys(value).length!==2)throw invalid();
  const s=value.selection;
  if(s!==null&&(!s||Object.keys(s).length!==3||!validIds(s.ids)||
      !Number.isSafeInteger(s.savedAt)||s.savedAt<=0||s.savedAt>Number.MAX_SAFE_INTEGER-day||
      typeof s.key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s.key)))throw invalid();
  return value;
}
const describe=s=>s?{key:s.key,count:s.ids.length,expiresAt:s.savedAt+day}:null;

export function createReviewSelection(ctx,now=Date.now){
  let domain,closed=false,tail=Promise.resolve();
  // Lazy and separate from general preferences. An unreadable draft must not
  // disable the manager, window launcher or skin, including during startup.
  function transaction(run){
    const result=tail.then(async()=>{
      if(closed)throw failure(503,'review/closed','暂存服务已卸载。');
      if(!domain)domain=Promise.resolve().then(()=>ctx.get('storageDomain').open({name:'lumina_review',version:1,tables:{},
        global:{initial:empty(),schema:{parse}}})).catch(()=>{
          domain=null;throw failure(503,'review/read','暂存清单暂时无法读取，请稍后刷新会话管理器。');
        });
      const handle=await domain;
      const write=async selection=>{
        const next=parse({format:1,selection});
        try{await handle.global.set(next);}
        catch{throw failure(503,'review/write','未能保存暂存清单。请刷新会话管理器后核对。');}
        return describe(selection);
      };
      let state;
      try{state=handle.global.get();}
      catch{throw failure(503,'review/read','无法读取暂存清单，请稍后刷新会话管理器。');}
      let {selection}=parse(state);
      const time=now();
      if(!Number.isSafeInteger(time)||time<=0||time>Number.MAX_SAFE_INTEGER-day)throw invalid();
      // Expire on next access, including after clock rollback. No idle timer.
      if(selection&&(time<selection.savedAt||time-selection.savedAt>=day)){
        await write(null);selection=null;
      }
      return run(selection,write,time);
    });
    tail=result.catch(()=>{});
    return result;
  }
  return {
    peek:()=>transaction(s=>describe(s)),
    save(ids){
      if(!validIds(ids))throw failure(400,'review/ids','暂存限 1 至 500 条已勾选的有效会话。');
      const selected=[...ids];
      return transaction((s,write,savedAt)=>{
        if(s){
          if(s.ids.length===selected.length&&s.ids.every((id,i)=>id===selected[i]))return describe(s);
          throw failure(409,'review/exists','已有另一份暂存清单。可到会话管理器复查或放弃旧清单后再暂存。');
        }
        return write({ids:selected,key:randomUUID(),savedAt});
      });
    },
    load:key=>transaction(s=>{
      if(!s||key!==s.key)throw stale();
      return {ids:[...s.ids]};
    }),
    clear:key=>transaction((s,write)=>{
      if(!s||key!==s.key)throw stale();
      return write(null);
    }),
    forgetRemoved(removed){
      const snapshot=new Set(removed);
      return transaction((s,write)=>{
        if(!s||!s.ids.some(id=>snapshot.has(id)))return;
        const ids=s.ids.filter(id=>!snapshot.has(id));
        return write(ids.length?{...s,ids,key:randomUUID()}:null);
      });
    },
    async close(){closed=true;await tail;if(domain)await (await domain).close();},
  };
}
