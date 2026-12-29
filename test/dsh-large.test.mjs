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
 return {data:createDshData(ctx),stats,index,ctx,services};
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

test('search paging checks revisions and hydrates visible matches only',async()=>{
 const {data,index,stats,services}=setup(350);
 const observe=services.sessionQuery.observeSession;
 services.sessionQuery.observeSession=async id=>{
   const lease=await observe(id);
   lease.events.push({type:'user/message',data:{role:'user',source:{kind:'user'},
     content:[{type:'text',text:'溪水与夜灯 '+id.slice(5)+' 完成'}]}});
   return lease;
 };
 const first=await data.list({query:'溪水',limit:20});
 assert.equal(first.total,350);assert.equal(stats.observed,350);
 assert.equal(first.sessions[0].snippet,'溪水与夜灯 349 完成');
 first.sessions[0].matchedFields.user=false;
 const next=await data.list({query:'溪水',offset:20,limit:20});
 assert.equal(next.total,350);assert.equal(stats.observed,370);
 assert.equal(next.sessions[0].snippet,'溪水与夜灯 329 完成');
 assert.equal(next.sessions[0].matchedFields.user,true);
 // Falling back to the newly-read revision for one row must not force a
 // second full scan. A stronger query cannot discard positive candidates.
 index.get('perf-210').revision++;
 const same=await data.list({query:'溪水',limit:20});
 assert.equal(stats.observed,391);
 assert.equal(same.sessions[0].matchedFields.user,true);
 const narrow=await data.list({query:'溪水与夜灯 126 完'});
 assert.equal(narrow.total,1);assert.equal(narrow.sessions[0].id,'perf-126');
 assert.equal(stats.observed,741);
 const narrower=await data.list({query:'溪水与夜灯 126 完成'});
 assert.equal(narrower.total,1);assert.equal(stats.observed,742);
 assert.equal(stats.observed,stats.released);
 const tool=await data.list({query:'溪水与夜灯 126 完成',includeTools:true});
 assert.equal(tool.total,1);assert.equal(stats.observed,1092);
});

test('cached misses are invalidated by tags, changed revisions, active sessions and absent revision tokens',async()=>{
 const {index,stats,ctx,services}=setup(14);
 const meta={sessions:{}};
 const data=createDshData(ctx,{getMeta:()=>meta});
 const query='绝密样本代号';
 assert.equal((await data.list({query})).total,0);
 assert.equal(stats.observed,14);
 meta.sessions['perf-4']={tags:[query]};
 const result=await data.list({query});
 assert.equal(result.total,1);assert.equal(result.sessions[0].matchedFields.tags,true);
 assert.equal(stats.observed,15);
 delete meta.sessions['perf-4'];
 const original=services.sessionQuery.observeSession;
 const changed=new Set(['perf-4','perf-5','perf-6','perf-7']);
 services.sessionQuery.observeSession=async id=>{
   const lease=await original(id);
   if(changed.has(id))lease.events[0].data.title=query;
   return lease;
 };
 index.get('perf-5').revision++;
 index.get('perf-6').revision=undefined;
 services.sessions.get=id=>id==='perf-7'?index.get(id):undefined;
 const fresh=await data.list({query});
 assert.equal(fresh.total,4);assert.equal(stats.observed,19);
 const live=await data.list({query});
 assert.equal(live.total,4);assert.equal(stats.observed,21);
 assert.equal(stats.observed,stats.released);
});

// A8. Same persisted-session API shape as DSH 0.4.0-rc.1 without installing
// a Host, touching a profile or retaining real session bodies.
function coldSearch(count=4){
  const {services,index,stats,ctx}=setup(count), meta={sessions:{}};
  const live=new Map(), logs=new Map(), hooks={};
  const stats8={opened:0,closed:0,read:0,stat:0,observed:0,disposed:0,handles:0,peak:0};
  for(const [id,entry] of index){
    entry.formatStatus='current';
    entry.header={...entry.header,version:4,isSeeded:false,agentPreset:'standard'};
    entry.revision='rev-'+id+'-1';
    logs.set(id,[{type:'session/title',data:{title:'会话 '+id}},{type:'user/message',
      data:{source:{kind:'user'},content:[{type:'text',text:'完整记录 '+id}]}}]);
  }
  services.sessions={get:id=>live.get(id),list:()=>[...live.values()]};
  services.agents={get:()=>undefined};
  services.sessionPersistence.identity=Symbol('fixture');
  services.sessionPersistence.list=async({signal}={})=>{
    signal?.throwIfAborted();
    ++stats.enumerations;
    return [...index.values()].map(entry=>structuredClone(entry));
  };
  services.sessionPersistence.stat=async id=>{++stats8.stat;return index.get(id);};
  services.sessionQuery.observeSession=async(id,{signal,projectionMode})=>{
    ++stats8.observed;
    assert.equal(projectionMode,'none');
    signal?.throwIfAborted();
    const source=live.get(id);
    const record=source || index.get(id);
    if(!record)throw Object.assign(new Error('missing'),{code:'SESSION_QUERY_SESSION_NOT_FOUND'});
    return {header:record.header,events:source?.events||logs.get(id),revision:record.revision,
      source:source?'live':'prepared',[Symbol.dispose](){++stats8.disposed;}};
  };
  services.sessionData={async open(id,options){
    assert.equal(options.mode,'read');
    options.signal?.throwIfAborted();
    const entry=index.get(id), events=logs.get(id);
    await hooks.open?.(id,options);
    stats8.opened++;stats8.handles++;
    stats8.peak=Math.max(stats8.peak,stats8.handles);
    return {header:structuredClone(entry.header),seq:events.length,writable:false,
      async readEvents(){stats8.read++;await hooks.read?.(id,options);return events;},
      async close(){stats8.closed++;stats8.handles--;await hooks.close?.(id);},
      ...hooks.override?.(id,entry)};
  }};
  return {data:createDshData(ctx,{getMeta:()=>meta}),stats:stats8,hooks,services,index,logs,live,meta,ctx};
}

test('cold literal search uses validated read-only SessionData with listed revision, never a second stat',async()=>{
  const f=coldSearch(41);
  const abort=new AbortController();
  f.hooks.open=(_id,{signal})=>assert.equal(signal,abort.signal);
  const first=await f.data.list({query:'完整记录',limit:9},abort.signal);
  assert.equal(first.total,41);assert.equal(first.sessions.length,9);
  assert.equal(first.sessions[0].snippet,'完整记录 perf-40');
  assert.equal(f.stats.opened,41);
  assert.equal(f.stats.read,41);
  assert.equal(f.stats.stat,0);
  assert.equal(f.stats.observed,0);
  assert.equal(f.stats.closed,41);
  assert.ok(f.stats.peak<=4);
  delete f.hooks.open;
  const page=await f.data.list({query:'完整记录',offset:9,limit:9});
  assert.equal(page.sessions[0].snippet,'完整记录 perf-31');
  assert.equal(f.stats.opened,41);
  assert.equal(f.stats.observed,9); // page hydration must compare a fresh revision
  assert.equal(f.stats.disposed,9);
  assert.equal(f.stats.handles,0);
});

test('cold scan includes archived rows, compressed history and full tool tails only on demand',async()=>{
  const f=coldSearch(3);
  f.services.workspaceRegistry.archivedSessionIds=['perf-1'];
  const suffix='末尾检验';
  f.logs.get('perf-1').push(
    {type:'compaction/summary',data:{summary:'不搜索系统摘要'}},
    {type:'user/message',data:{source:{kind:'runtime-context'},content:[{type:'text',text:'不搜索注入'}]}},
    {type:'assistant/message',data:{message:{source:{kind:'model'},content:[{type:'reasoning',text:'不搜索推理'},
      {type:'text',text:'压缩帧后'},{type:'text',text:'第二段'}]}}},
    {type:'tool/result',data:{message:{content:[{type:'text',text:'x'.repeat(82000)+suffix}]}}});
  const onlyTool=await f.data.list({query:suffix,includeTools:true});
  assert.equal(onlyTool.total,1);
  assert.equal(onlyTool.sessions[0].archived,true);
  assert.ok(onlyTool.sessions[0].matchedFields.tool);
  assert.ok(onlyTool.sessions[0].snippet.endsWith(suffix));
  assert.equal((await f.data.list({query:suffix})).total,0);
  assert.equal((await f.data.list({query:'不搜索',includeTools:true})).total,0);
  assert.equal((await f.data.list({query:'帧后\n第二段'})).total,1);
  assert.equal(f.stats.observed,0);
  assert.equal(f.stats.opened,12);
  assert.equal(f.stats.opened,f.stats.closed);
  assert.equal((await f.data.list({query:'帧后',view:'archived'})).total,1);
  assert.equal(f.stats.observed,1);
  assert.equal(f.stats.disposed,1);
});

test('extended literal excludes old body misses even for prior title or tag hits, refreshes other fields',async()=>{
  const f=coldSearch(5);
  f.logs.get('perf-0')[0].data.title='题签标题';
  f.logs.get('perf-1')[0].data.title='题签已过期';
  f.meta.sessions['perf-2']={tags:['题签标记']};
  f.logs.get('perf-3')[1].data.content[0].text='题签标记正文';
  const first=await f.data.list({query:'题签'});
  assert.equal(first.total,4);
  assert.equal(f.stats.opened,5);
  const second=await f.data.list({query:'题签标'});
  assert.deepEqual(second.sessions.map(x=>x.id),['perf-3','perf-2','perf-0']);
  assert.equal(f.stats.opened,6);
  assert.equal(second.sessions[0].matchedFields.user,true);
  assert.equal(second.sessions[1].matchedFields.tags,true);
  assert.equal(second.sessions[2].matchedFields.title,true);
  f.meta.sessions['perf-2'].tags=['题签修改'];
  f.index.get('perf-4').revision='rev-2';
  f.logs.get('perf-4')[1].data.content[0].text='题签标记新增';
  const third=await f.data.list({query:'题签标记'});
  assert.deepEqual(third.sessions.map(x=>x.id),['perf-4','perf-3']);
  assert.equal(f.stats.opened,9);
  assert.equal(f.stats.opened,f.stats.closed);
});

test('direct reader closes and switches back to the live observation on attachment during open, read or close',async()=>{
  for(const stage of ['open','read','close']){
    const f=coldSearch(1),id='perf-0';
    f.hooks[stage]=()=>f.live.set(id,{id,header:f.index.get(id).header,events:[{type:'user/message',
      data:{source:{kind:'user'},content:[{type:'text',text:'刚打开的记录'}]}}]});
    const result=await f.data.list({query:'刚打开'});
    assert.equal(result.total,1,stage);
    assert.equal(result.sessions[0].live,true);
    assert.equal(f.stats.opened,1);assert.equal(f.stats.closed,1);
    assert.equal(f.stats.observed,1);assert.equal(f.stats.disposed,1);
    assert.equal(f.stats.handles,0);
  }
});

test('read-only search closes on cancellation, damaged body or incompatible header and never caches a failed read',async()=>{
  const f=coldSearch(3);
  f.hooks.override=(id,entry)=>id==='perf-0'?{header:{...entry.header,id:'other'}}:
    id==='perf-1'?{seq:99}:{};
  f.hooks.read=id=>{if(id==='perf-2')throw Object.assign(new Error('corrupt synthetic log'),{code:'SESSION_DATA_CORRUPT'});};
  const result=await f.data.list({query:'完整记录'});
  assert.equal(result.total,0);
  assert.equal(result.coverage.failed,3);
  assert.equal(f.stats.closed,3);assert.equal(f.stats.handles,0);
  delete f.hooks.read;delete f.hooks.override;
  assert.equal((await f.data.list({query:'完整记录'})).total,3);
  assert.equal(f.stats.opened,6);
  const abort=new AbortController();
  f.hooks.read=async()=>{abort.abort();};
  await assert.rejects(f.data.list({query:'取消'},abort.signal),{name:'AbortError'});
  assert.equal(f.stats.handles,0);
  assert.equal(f.stats.opened,f.stats.closed);
});


test('live, provisional, legacy, scoped and unversioned queries keep Host observations, as do preview, inspect and copy',async()=>{
  const f=coldSearch(5);
  const id='perf-0';
  f.live.set(id,{id,header:f.index.get(id).header,events:f.logs.get(id)});
  f.index.get('perf-1').revision=undefined;
  f.index.get('perf-2').revision='memory:pending:1';
  f.index.get('perf-3').formatStatus='migration-required';
  f.services.agents.get=id=>id==='perf-4'?{status:'running'}:undefined;
  const first=await f.data.list({query:'完整记录'});
  assert.equal(first.total,5);
  assert.equal(first.sessions.find(row=>row.id==='perf-4').running,true);
  assert.equal(first.sessions.find(row=>row.id===id).live,true);
  assert.equal(f.stats.opened,0);
  assert.equal(f.stats.observed,5);
  f.live.clear();
  f.services.agents.get=()=>undefined;
  const scoped=await f.data.list({query:'新词',projectId:'root'});
  assert.equal(scoped.total,0);
  assert.equal(f.stats.observed,10);
  assert.equal((await f.data.preview(id)).messages[0].text,'完整记录 perf-0');
  assert.equal((await f.data.copy(id)).title,'会话 perf-0');
  assert.equal((await f.data.sourceFor(id)).id,id);
  assert.equal((await f.data.windowSnapshot(id)).events.length,2);
  assert.equal((await (await f.data.inspection()).read(id,{header:f.index.get(id).header,events:f.logs.get(id)})).id,id);
  assert.equal(f.stats.observed,14);
  assert.equal(f.stats.observed,f.stats.disposed);
  assert.equal(f.stats.opened,0);
});

test('search reobserves changed header, revision, running transitions or store switch and declines stale proof',async()=>{
  for(const cause of ['header','revision','activity','store']){
    const f=coldSearch(1), id='perf-0';
    f.hooks.override=(_id,entry)=>cause==='revision'?{revision:'updated'}:
      cause==='header'?{header:{...entry.header,createdAt:99}}:{};
    f.hooks.close=()=>{
      f.logs.set(id,[{type:'session/title',data:{title:'修改过了'}}]);
      if(cause==='header')f.index.get(id).header.createdAt=99;
      if(cause==='revision')f.index.get(id).revision='updated';
      if(cause==='activity')f.ctx.waterfall=async()=>[{}];
      if(cause==='store')f.services.sessionPersistence.identity=Symbol('mounted');
    };
    const fresh=await f.data.list({query:'修改'});
    assert.equal(fresh.total,1,cause);
    assert.equal(fresh.sessions[0].title,'修改过了',cause);
    assert.equal(f.stats.opened,1);assert.equal(f.stats.closed,1);
    assert.equal(f.stats.observed,1);assert.equal(f.stats.disposed,1);
    delete f.hooks.close;delete f.hooks.override;
    f.ctx.waterfall=async()=>[];
    assert.equal((await f.data.list({query:'修改'})).total,1);
    assert.equal(f.stats.opened,2,cause);
  }
  const f=coldSearch(1);
  assert.equal((await f.data.list({query:'重挂载'})).total,0);
  f.services.sessionPersistence.identity=Symbol('second store, same revision');
  f.logs.get('perf-0')[1].data.content[0].text='重挂载';
  assert.equal((await f.data.list({query:'重挂载'})).total,1);
  assert.equal(f.stats.opened,2);
});

test('standalone list skips archived, side and subagent rows, supports offsets and refreshes live records',async()=>{
  const f=coldSearch(8);
  f.services.workspaceRegistry.archivedSessionIds=['perf-1'];
  f.index.get('perf-3').header.origin='side';
  f.index.get('perf-4').header.origin='subagent';
  const filters={query:'完整记录',limit:2,offset:55};
  const page=await f.data.windowList(filters);
  assert.equal(page.total,5);
  assert.equal(page.offset,4);
  assert.deepEqual(page.sessions.map(row=>row.id),['perf-0']);
  const first=await f.data.windowList({...filters,offset:0});
  assert.deepEqual(first.sessions.map(row=>row.id),['perf-7','perf-6']);
  assert.equal(f.stats.opened,5); // excluded origins are not part of persistence.list's accepted set
  const id='perf-7';
  f.live.set(id,{id,header:f.index.get(id).header,events:[]});
  const changed=await f.data.windowList({...filters,offset:0});
  assert.equal(changed.total,4);
  assert.deepEqual(changed.sessions.map(row=>row.id),['perf-6','perf-5']);
  assert.equal(f.stats.opened,f.stats.closed);
  assert.equal(f.stats.observed,f.stats.disposed);
});

test('unavailable reader falls back after close, corruption racing a live attach reads the current session',async()=>{
  const f=coldSearch(1), id='perf-0';
  f.hooks.override=()=>({readEvents:undefined});
  assert.equal((await f.data.list({query:'完整记录'})).total,1);
  assert.equal(f.stats.closed,1);
  assert.equal(f.stats.observed,1);
  delete f.hooks.override;
  f.hooks.open=()=>{
    f.live.set(id,{id,header:f.index.get(id).header,events:[{type:'session/title',data:{title:'实时标题'}}]});
    throw Object.assign(new Error('synthetic read raced with append'),{code:'SESSION_DATA_CORRUPT'});
  };
  assert.equal((await f.data.list({query:'实时标题'})).total,1);
  assert.equal(f.stats.observed,2);
  assert.equal(f.stats.disposed,2);
  assert.equal(f.stats.opened,f.stats.closed);
});

test('confirmation of a live attach during activity never reuses a cold miss',async()=>{
  const f=coldSearch(1),id='perf-0';
  const query='开始实时写入';
  assert.equal((await f.data.list({query})).total,0);
  f.ctx.waterfall=async()=>{
    f.live.set(id,{id,header:f.index.get(id).header,events:[{type:'session/title',data:{title:query}}]});
    return [];
  };
  const now=await f.data.list({query});
  assert.equal(now.total,1);
  assert.equal(now.sessions[0].live,true);
  assert.equal(f.stats.observed,1);
  assert.equal(f.stats.opened,1);
});

test('page hydration accepts only a fresh prepared lease revision and re-runs when a displayed record changed',async()=>{
  const f=coldSearch(7);
  const observe=f.services.sessionQuery.observeSession;
  f.services.sessionQuery.observeSession=async(id,opts)=>{
    const lease=await observe(id,opts);
    await f.services.sessionPersistence.stat(id);
    return lease;
  };
  const filters={query:'完整记录',limit:2};
  await f.data.list(filters);
  const next=await f.data.list({...filters,offset:2});
  assert.deepEqual(next.sessions.map(x=>x.id),['perf-4','perf-3']);
  assert.equal(f.stats.observed,2);assert.equal(f.stats.stat,2);
  let fired=false;
  const list=f.services.sessionPersistence.list;
  f.services.sessionPersistence.list=async opts=>{
    const snapshots=await list(opts);
    if(!fired){
      fired=true;
      f.index.get('perf-6').revision='revision-2';
      f.logs.get('perf-6')[1].data.content[0].text='刚刚改变';
    }
    return snapshots;
  };
  const changed=await f.data.list(filters);
  assert.equal(changed.total,6);
  assert.deepEqual(changed.sessions.map(x=>x.id),['perf-5','perf-4']);
  assert.equal(f.stats.opened,14);
  assert.equal(f.stats.opened,f.stats.closed);
  assert.equal(f.stats.observed,f.stats.disposed);
});

test('a live lease racing page hydration cannot publish its temporary fields under a cold revision',async()=>{
  const f=coldSearch(1),filters={query:'完整记录'};
  const first=await f.data.list(filters);
  const observe=f.services.sessionQuery.observeSession;
  let raced=false;
  f.services.sessionQuery.observeSession=async(id,opts)=>{
    const lease=await observe(id,opts);
    if(raced)return lease;
    raced=true;
    return {...lease,source:'live',revision:undefined,events:[{type:'session/title',data:{title:'临时完整记录'}}]};
  };
  const fresh=await f.data.list(filters);
  assert.deepEqual(fresh,first);
  assert.equal(f.stats.opened,2);assert.equal(f.stats.observed,2);
  assert.equal(f.stats.opened,f.stats.closed);
  assert.equal(f.stats.observed,f.stats.disposed);
});

// A9. Simulate the mounted SQLite searcher's per-request excerpts and limits.
function indexedShort(count=12) {
  const f=coldSearch(count), requests=[];
  for(const [id,events] of f.logs)events[1].data.content[0].text='卷宗检索 '+String(Number(id.slice(5))+1).padStart(3,'0');
  f.services.sessionSearch={
    capabilities:()=>({enabled:true,indexedFields:['title','prompt','response'],maxLimit:5}),
    async search({query,fields,includeSessionIds:ids},{signal,continuation}){
      signal?.throwIfAborted();
      requests.push({ids,fields,continuation:!!continuation});
      const items=[];
      for(const sessionId of ids) {
        const s=f.logs.get(sessionId)[1].data.content[0].text;
        const snippet=f.hooks.snippet?.(sessionId,s)??s;
        if(snippet.includes(query))items.push({sessionId,match:{field:'prompt',snippet}});
      }
      return {items,complete:true,hasMore:false};
    }
  };
  return {...f,requests};
}

test('warm page verifies native excerpts against prior full messages, re-stats and checks activity for every visible body',async()=>{
  const f=indexedShort(12), base={query:'卷宗检索',limit:4};
  let checks=0;
  f.ctx.waterfall=async()=>{checks++;return [];};
  const first=await f.data.list(base);
  assert.equal(first.total,12);assert.equal(f.stats.opened,12);
  assert.deepEqual(f.requests.map(r=>r.continuation),[false,true,true]);
  const page=await f.data.list({...base,offset:4});
  assert.equal(page.total,12);
  assert.equal(page.sessions[0].snippet,'卷宗检索 008');
  assert.equal(page.sessions[3].snippet,'卷宗检索 005');
  assert.equal(f.stats.stat,4);
  assert.equal(f.stats.observed,0);
  assert.equal(checks,28);
  assert.deepEqual(f.requests.slice(3).map(r=>r.continuation),[true,true,true]);
  const narrowed=await f.data.list({...base,query:'卷宗检索 006'});
  assert.equal(narrowed.total,1);
  assert.equal(narrowed.sessions[0].id,'perf-5');
  assert.equal(f.stats.opened,13);
  assert.equal(f.stats.closed,13);
  assert.equal(checks,40);
  assert.deepEqual(f.requests.slice(6).map(r=>r.continuation),[false,true,true]);
});

test('a native stale, truncated or absent excerpt always reopens the current Host observation',async()=>{
  const f=indexedShort(4), base={query:'卷宗检索',limit:4};
  const first=await f.data.list(base);
  f.hooks.snippet=(id,s)=>id==='perf-0'?'卷宗检索 999':id==='perf-1'?s.slice(0,5):id==='perf-2'?'':s;
  const page=await f.data.list(base);
  assert.deepEqual(page.sessions,first.sessions);
  assert.equal(f.stats.observed,3);
  assert.equal(f.stats.disposed,3);
  assert.equal(f.stats.stat,1);
  f.services.sessionSearch.search=async()=>{throw Error('offline');};
  const offline=await f.data.list(base);
  assert.deepEqual(offline.sessions,first.sessions);
  assert.equal(f.stats.observed,7);
  assert.equal(f.stats.disposed,7);
});

test('longer needle exclusions keep title and tags, re-read ambiguous events, tool matches and changed rows',async()=>{
  const f=indexedShort(11),q='卷宗检索 777';
  const body=text=>({type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}] }});
  f.logs.get('perf-1')[0].data.title=q;
  f.meta.sessions['perf-2']={tags:[q]};
  f.logs.get('perf-3').push(body(q));
  f.logs.get('perf-4').push({type:'tool/result',data:{text:q}});
  f.logs.get('perf-5').push({type:'assistant/message',data:{message:{content:[{type:'text',text:q}]}}});
  f.logs.get('perf-6')[1]=body('Z'.repeat(45)+q);
  f.logs.get('perf-7')[1]=body('abc'+q);
  f.logs.get('perf-8')[1]=body('X'+q);
  f.logs.get('perf-9')[1]=body(q+'\n'+q);
  delete f.services.sessionSearch;
  assert.equal((await f.data.list({query:'卷宗检索',includeTools:true})).total,11);
  f.logs.get('perf-10')[1]=body(q);f.index.get('perf-10').revision='new';
  const next=await f.data.list({query:q,includeTools:true});
  assert.equal(next.total,10);
  const rows=new Map(next.sessions.map(x=>[x.id,x]));
  assert.equal(rows.get('perf-1').matchedFields.title,true);
  assert.equal(rows.get('perf-1').matchedFields.user,false);
  assert.equal(rows.get('perf-2').matchedFields.tags,true);
  assert.equal(rows.get('perf-3').matchedFields.user,true);
  assert.equal(rows.get('perf-4').matchedFields.tool,true);
  assert.equal(rows.get('perf-5').matchedFields.assistant,true);
  assert.equal(rows.get('perf-10').matchedFields.user,true);
  assert.equal(f.stats.opened,19);
});


test('cached native excerpt loses to denied access, a new revision or a live attachment during the page stat',async()=>{
  for(const race of ['denied','revision','live','uncertain']){
    const f=indexedShort(1),id='perf-0',q={query:'卷宗检索'};
    await f.data.list(q);
    const stat=f.services.sessionPersistence.stat;
    let changed=false;
    f.services.sessionPersistence.stat=async current=>{
      const record=await stat(current);
      if(race==='denied'){
        const denied=()=>{throw Object.assign(new Error('EACCES'),{code:'EACCES'});};
        f.hooks.open=denied;
        denied();
      }
      if(!changed){
        changed=true;
        if(race==='live')f.live.set(id,{id,header:record.header,events:[]});
        if(race==='revision'){
          record.revision='changed';
          f.logs.get(id)[1].data.content[0].text='已改文';
        }
        if(race==='uncertain')f.ctx.waterfall=async()=>{throw Error('unknown status')};
      }
      return record;
    };
    const page=await f.data.list(q);
    if(race==='uncertain'){
      assert.equal(page.total,1);
      assert.equal(page.sessions[0].running,null);
      assert.ok(f.stats.observed>0);
    }else{
      assert.equal(page.total,0,race);
      if(race==='denied')assert.equal(page.coverage.failed,1);
    }
    assert.equal(f.stats.opened,f.stats.closed);
    assert.equal(f.stats.observed,f.stats.disposed);
  }
});

test('short proof expires at original 45s despite page access, cannot cross stores or data adapters',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const f=indexedShort(3),q={query:'卷宗检索'};
  await f.data.list(q);
  assert.equal(f.stats.opened,3);
  now+=44000;
  await f.data.list(q);
  assert.equal(f.stats.opened,3);
  now+=1001;
  await f.data.list(q);
  assert.equal(f.stats.opened,6);
  f.services.sessionPersistence.identity=Symbol('fresh origin');
  await f.data.list(q);
  assert.equal(f.stats.opened,9);
  const other=createDshData(f.ctx,{getMeta:()=>f.meta});
  await other.list(q);
  assert.equal(f.stats.opened,12);
  assert.equal(f.stats.opened,f.stats.closed);
});

test('cancelled native snippet revalidation does not publish a stale page',async()=>{
  const f=indexedShort(3),opts={query:'卷宗检索'},abort=new AbortController();
  await f.data.list(opts);
  const stat=f.services.sessionPersistence.stat;
  f.services.sessionPersistence.stat=async id=>{abort.abort();return stat(id);};
  await assert.rejects(f.data.list(opts,abort.signal),{name:'AbortError'});
  f.services.sessionPersistence.stat=stat;
  f.index.get('perf-0').revision='new';
  f.logs.get('perf-0')[1].data.content[0].text='不会再出现';
  assert.equal((await f.data.list(opts)).total,2);
  assert.equal(f.stats.handles,0);
});

test('narrow searches match a fresh full scan across case folding, repeated messages, whitespace, tools and UTF-16',async()=>{
  const f=indexedShort(10);
  const content=['aßİ','a𝄞🐉','a\n\t two','a\0b','aςσ','abc abc 12','Abc 12','a\ud800','abc 123','a12'];
  for(const [i,value] of content.entries())f.logs.get('perf-'+i)[1].data.content[0].text=value;
  f.logs.get('perf-9').push({type:'tool/result',data:{text:'abc 123'}});
  f.logs.get('perf-6').push({type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text:'abc 123'}]}});
  f.logs.get('perf-4').push({type:'assistant/message',data:{message:{content:[{type:'text',text:'abc 123'}]}}});
  f.meta.sessions['perf-8']={tags:['ABC 123']};
  for(const includeTools of [true,false]){
    for(const query of ['a','a','abc','abc 12','abc 123','a','aßi\u0307','a','a𝄞🐉','a','a\n\t two','a','a\0b','a','aςσ','a','a\ud800']){
      const filters={query,includeTools,limit:10};
      const actual=await f.data.list(filters);
      const fresh=createDshData(f.ctx,{getMeta:()=>f.meta});
      assert.deepEqual(actual,await fresh.list(filters));
    }
  }
});


test('a provider with no stable store identity never stores or trusts short-message fingerprints',async()=>{
  const f=indexedShort(5),q={query:'卷宗检索',limit:2};
  delete f.services.sessionPersistence.identity;
  assert.equal((await f.data.list(q)).total,5);
  assert.equal((await f.data.list({...q,offset:2})).total,5);
  assert.equal(f.stats.observed,2);
  assert.equal(f.stats.stat,0);
  f.logs.get('perf-4')[1].data.content[0].text='卷宗检索 001';
  assert.equal((await f.data.list({query:'卷宗检索 001'})).total,2);
  assert.equal(f.stats.opened,10);
});
