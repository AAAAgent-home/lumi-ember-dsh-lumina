// In-memory DSH contracts only. No diary, files, database or live host data.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createDshData} from '../suite/dsh-data.js';
function setup(count){
 const rows=Array.from({length:count},(_,i)=>({header:{id:'perf-'+i,createdAt:i+1,cwd:'D:/synthetic'},revision:1}));
 const index=new Map(rows.map(r=>[r.header.id,r]));
 const stats={enumerations:0,registries:0,observed:0,released:0,activity:0};
 const services={
  sessions:{get:()=>null,list:()=>[]},
  workspaceRegistry:{list:()=>{stats.registries++;return [{id:'root',title:'测试',path:'D:/synthetic',sessionIds:[...index.keys()]}];}},
  sessionPersistence:{list:async()=>{stats.enumerations++;return rows;},stat:async id=>index.get(id)},
  sessionQuery:{observeSession:async id=>{
    stats.observed++;
    const raw=index.get(id);
    return {...raw,events:[{type:'session/title',data:{title:id+'/'+raw.revision}}],[Symbol.dispose](){stats.released++;}};
  }},
 };
 const ctx={get:n=>services[n],waterfall:async()=>{stats.activity++;return [];}};
 return {data:createDshData(ctx),stats,index};
}
async function readSidebar(data){
 if(data.listAll)return (await data.listAll()).sessions;
 const all=[];
 let offset=0;
 do{
  const batch=await data.list({view:'all',offset,limit:1000});
  all.push(...batch.sessions);
  offset=batch.next;
 }while(offset!=null);
 return all;
}
test('5,000 sessions, bounded host calls and no stale rows',async()=>{
 const {data,stats,index}=setup(5000);
 const started=performance.now(),cold=await readSidebar(data),hot=performance.now();
 index.get('perf-712').revision++;
 const warm=await readSidebar(data);
 const elapsed=performance.now()-hot;
 console.log('LARGE',JSON.stringify({timingsMs:[Math.round(hot-started),Math.round(elapsed)],stats}));
 for(const rows of [cold,warm]){
   assert.equal(rows.length,5000);assert.equal(new Set(rows.map(r=>r.id)).size,5000);
   assert.equal(rows[0].id,'perf-4999');
 }
 assert.equal(cold.find(s=>s.id==='perf-712').title,'perf-712/1');
 assert.equal(warm.find(s=>s.id==='perf-712').title,'perf-712/2');
 {
  assert.equal(stats.observed,5001);assert.equal(stats.enumerations,2);assert.equal(stats.registries,2);assert.equal(stats.activity,10000);
 }
 assert.equal(stats.observed,stats.released);
 const normal=await data.list({limit:100000,all:true,listAll:true,complete:true,offset:2000});
 assert.equal(normal.sessions.length,1000);assert.equal(normal.next,3000);assert.equal(normal.total,5000);
 assert.equal(normal.sessions[0].id,'perf-2999');
});
test('large lists yield, cancel promptly and release all open leases',async()=>{
 const {data,stats}=setup(5000);
 const abort=new AbortController();setImmediate(()=>abort.abort());
 await assert.rejects(data.listAll(abort.signal),{name:'AbortError'});
 assert.ok(stats.observed<5000);assert.equal(stats.observed,stats.released);
});

test('one registry snapshot for a tree check, fresh activity, no unverified session IDs',async()=>{
 const {data,stats,index}=setup(12);
 const inspection=await data.inspection();
 assert.equal(inspection.ids.length,12);
 for(const r of index.values()){
  const id=r.header.id;
  const source=await inspection.read(id,{header:r.header,events:[{type:'session/title',data:{title:'当次快照'}}]});
  assert.equal(source.title,'当次快照');
 }
 assert.equal(stats.registries,1);assert.equal(stats.observed,0);assert.equal(stats.activity,12);
 await assert.rejects(inspection.read('perf-2',{header:{id:'perf-3'},events:[]}),/不匹配/);
 const next=await data.inspection();assert.equal(next.ids.length,12);assert.equal(stats.registries,2);
});
