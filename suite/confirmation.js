import {randomUUID} from 'node:crypto';
const failure=()=>Object.assign(new Error('确认已失效、范围不符或未明确确认，请重新预检。'),{status:409,code:'confirmation/invalid'});

// A browser receives a copy. Only the original reviewed plan can reach the adapter.
// Consume before awaiting any I/O. Neither a replay nor a cancelled request can retry.
export function createConfirmations({ttl=90000,max=24,now=Date.now}={}){
  const entries=new Map();
  function issue(kind,plan,ids){
    const at=now(),expiresAt=at+ttl;
    for(const [key,item] of entries)if(item.expiresAt<=at)entries.delete(key);
    while(entries.size>=max)entries.delete(entries.keys().next().value);
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id))throw failure();
    const token=randomUUID();
    entries.set(token,{kind,plan,ids:[...ids],expiresAt});
    return {token,expiresAt};
  }
  function claim(kind,{token,confirmed,targetIds}={}){
    const item=entries.get(token);
    entries.delete(token);
    if(!item||item.kind!==kind||confirmed!==true||now()>=item.expiresAt||
       !Array.isArray(targetIds)||targetIds.length!==item.ids.length||item.ids.some((id,i)=>id!==targetIds[i]))throw failure();
    return item.plan;
  }
  return {issue,claim,cancel:token=>{entries.delete(token);return {cancelled:true};},dispose:()=>entries.clear()};
}
