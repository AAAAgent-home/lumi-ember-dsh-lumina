// Synthetic owner lifecycle. Neither the test nor the delete adapter may ask an Agent to stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDshDelete} from '../suite/dsh-delete.js';

function fixture({version=()=> '0.4.0-rc.1',ready=true,identity=true,held,release,registered=true}={}) {
  const records=new Map(), live=new Map(), agents=new Map(), busy=new Set(), locks=new Set();
  const state={ready,records,live,agents,busy,locks,reservations:[],removed:[],forced:0,reads:0,releases:0};
  const add=(id,origin,parentSession)=>records.set(id,{header:{id,createdAt:50,origin,parentSession},
    revision:id+'-1',formatStatus:'current',location:{path:'synthetic/'+id}});
  add('P');add('A','subagent','P');add('S','side','A');add('F',undefined,'P');add('B');
  state.add=add;
  const unavailable=()=>{if(!state.ready)throw Error('workspace registry is not started yet');};
  const unsafe=()=>{state.forced++;throw Error('unexpected teardown');};
  function hold(id) {
    const session={id,header:records.get(id).header,close:unsafe,dispose:unsafe,detach:unsafe};
    live.set(id,session);
    if(registered)agents.set(id,{id,session,status:'idle',inbox:{nextTurn:[],nextStep:[]},
      cancel:unsafe,dispose:unsafe,runMaintenance:unsafe});
  }
  state.hold=hold;
  if (held) hold(held);
  const registry={
    get archivedSessionIds(){unavailable();return [];},pinnedSessionIds:[],
    list(){unavailable();return [{id:'ws',accounts:id=>records.has(id),
      getSessionHeaders:()=>[...records.values()].map(r=>r.header)}];},
    enqueueOperation:run=>run(),forgetDeletedSessions:async ids=>({gone:ids,remaining:[]}),
    announceDeletion(){},deleteSession:unsafe,archiveSession:unsafe,
  };
  const p={identity:identity?Symbol('storage'):undefined,persistenceId:'["jsonl","test"]',
    capabilities:()=>({delete:true}),list:()=>[...records.values()],
    stat:id=>records.get(id),listCheckedGenerations:()=>[...records.values()].map(r=>({sourcePath:r.location.path})),
    drainFlushed(){},async reserveDeletion(id){
      if(live.has(id)||locks.has(id))throw Object.assign(Error('held'),{name:'SessionAlreadyOwnedError'});
      locks.add(id);state.reservations.push(id);
      return {id,async delete(){assert.ok(locks.has(id));state.removed.push(id);records.delete(id);},
        async release(){locks.delete(id);}};
    }};
  state.storage=p;
  const services={workspaceRegistry:registry,sessionPersistence:p,pluginPackages:{packageOf:name=>({version:version(name)})},
    sessionSearch:{capabilities:()=>({enabled:false})},sessions:{get:id=>live.get(id),list:()=>[...live.values()]},
    agents:{get:id=>state.onLookup?.(id)??agents.get(id)},sessionQuery:{async observeSession(id){
      const row=records.get(id);
      state.reads++;
      return {header:row.header,source:live.has(id)?'live':'prepared',revision:row.revision,inheritedEventCount:0,
        projections:{values:{subagentCatalog:[],inbox:{'next-step':[],'next-turn':[]}}},
        [Symbol.dispose](){state.releases++;}};
    }}};
  state.services=services;
  const ctx={get:key=>services[key],async waterfall(name,{sessionId},next){
    if(name!=='workspace/session-activity')unsafe();
    return busy.has(sessionId)?[{kind:'turn'}]:next();
  }};
  const sourceFor=async id=>{
    if(release&&id===held&&!state.done){
      state.done=new Promise(resolve=>setTimeout(()=>{
        // Simulate the original owner finishing its own flush and leaving independently.
        live.delete(id);agents.delete(id);release(state);resolve();
      },30));
    }
    return {id,title:id,projectId:'ws',archived:false,live:live.has(id),running:false};
  };
  return Object.assign(state,createDshDelete(ctx,{sourceFor,inspection:async()=>({read:sourceFor})}));
}
test('删除预检仅接受同版 RC1 或 RC2，拒绝混装和未知版本',async()=>{
  const rc2=fixture({version:()=> '0.4.0-rc.2'});
  assert.equal((await rc2.plan(['P'])).canDelete,true);
  for(const version of [()=> '0.4.0-rc.3', n=>n.endsWith('workspace')?'0.4.0-rc.1':'0.4.0-rc.2']){
    const f=fixture({version});
    assert.equal((await f.plan(['P'])).canDelete,false);noWrites(f);
  }
});
function noWrites(f) {
  assert.equal(f.forced,0);assert.equal(f.reads,f.releases);assert.deepEqual(f.removed,[]);
  assert.deepEqual(f.reservations,[]);
}
test('删除初始化 · 工作区未就绪时给出复查指引，恢复后同一实例可重新预检',async()=>{
  const f=fixture({ready:false}),first=await f.plan(['P']);
  f.ready=true;
  const fresh=await f.plan(['P']);
  assert.equal(first.canDelete,false);
  assert.equal(fresh.canDelete,true,fresh.message);
  assert.equal(first.blockedReason,'registry-unavailable');assert.match(first.message,/重新检查/);
  assert.equal((await f.execute(first)).blockedReason,'invalid-plan');noWrites(f);
});
test('删除初始化 · 首次调用之前服务已恢复就应工作，禁止永久缓存早期异常',async()=>{
  const f=fixture({ready:false});f.ready=true;
  const ready=await f.plan(['P']);
  assert.equal(ready.status,'ready');assert.equal(ready.confirmCount,3);noWrites(f);
});
test('删除初始化 · 首次存储未挂载可补齐，首次绑定后切换存储仍需重载',async()=>{
  const f=fixture({identity:false});
  assert.equal((await f.plan(['P'])).canDelete,false);
  f.storage.identity=Symbol('loaded');
  const ok=await f.plan(['P']);assert.equal(ok.canDelete,true);
  f.storage.identity=Symbol('swapped');
  assert.equal((await f.execute(ok)).blockedReason,'store-changed');
  assert.equal((await f.plan(['P'])).blockedReason,'store-changed');noWrites(f);
});
test('删除初始化 · 清单未就绪期间原存储身份已知，换库后不能对同名 ID 确认',async()=>{
  const f=fixture({ready:false});f.ready=true;f.storage.identity=Symbol('swapped');
  assert.equal((await f.plan(['P'])).blockedReason,'store-changed');noWrites(f);
});
test('删除收尾 · 子代理自行释放写入后完整复查，明确确认前无锁无写',async()=>{
  const f=fixture({held:'A',release:()=>{}});
  const p=await f.plan(['A','P']);await f.done;
  assert.equal(p.canDelete,true,p.message);assert.equal(p.confirmCount,3);
  assert.deepEqual(p.excludedForkIds,['F']);assert.ok(f.reads>=6);noWrites(f);
  const result=await f.execute(p);assert.equal(result.status,'deleted');
  assert.deepEqual(f.removed,['S','A','P']);assert.equal(f.locks.size,0);assert.equal(f.forced,0);
  assert.equal(f.reads,f.releases);assert.ok(f.records.has('B')&&f.records.has('F'));
});
test('删除收尾 · 无代理的短暂挂接按实际持有者释放处理，插件不调用任何关闭能力',async()=>{
  const f=fixture({held:'S',registered:false,release:()=>{}});
  const p=await f.plan(['P']);await f.done;
  assert.equal(p.canDelete,true,p.message);assert.equal(p.confirmCount,3);noWrites(f);
});
for(const [label,mutate,reason] of [
  ['出现活动',s=>s.busy.add('P'),'running'],
  ['新增侧对话',s=>s.add('N','side','A'),'scope-changed'],
  ['改写正文',s=>s.records.get('A').revision='A-2','scope-changed'],
  ['换库',s=>s.storage.identity=Symbol('swap'),'store-changed'],
  ['归属变化',s=>s.records.get('S').header.parentSession='B','scope-changed'],
  ['占用转移',s=>s.hold('P'),'idle-attached'],
])test('删除收尾 · '+label+'一律暂停',async()=>{
  const f=fixture({held:'A',release:mutate});const p=await f.plan(['P']);await f.done;
  assert.equal(p.canDelete,false);assert.equal(p.blockedReason,reason);
  assert.equal((await f.execute(p)).blockedReason,'invalid-plan');noWrites(f);
});
test('删除收尾 · 已确认后出现挂接，禁止等待释放后继续执行',async()=>{
  const f=fixture();const p=await f.plan(['P']);f.hold('A');
  const r=await f.execute(p);assert.equal(r.blockedReason,'idle-attached');
  f.agents.delete('A');f.live.delete('A');
  assert.equal((await f.execute(p)).blockedReason,'invalid-plan');noWrites(f);
});
test('删除收尾 · 旧的运行阻塞不会因持有者很快离开而自动复查',async()=>{
  const f=fixture({held:'A',release:s=>s.busy.delete('A')});f.busy.add('A');
  const p=await f.plan(['P']);await f.done;assert.equal(p.blockedReason,'running');
  assert.equal((await f.execute(p)).blockedReason,'invalid-plan');noWrites(f);
});
test('删除收尾 · 普通会话已激活保留原状态，提示保存和正常冷启',async()=>{
  const f=fixture({held:'P'});const p=await f.plan(['P']);
  assert.equal(p.blockedReason,'idle-attached');assert.match(p.message,/保存/);assert.match(p.message,/重启/);
  assert.equal(f.reads,3);assert.ok(f.live.has('P'));noWrites(f);
});
test('删除收尾 · 请求取消后即使自然释放也零写入',async()=>{
  const control=new AbortController();
  const f=fixture({held:'A',release:()=>control.abort()});
  const p=await f.plan(['P'],control.signal);await f.done;
  assert.equal(p.blockedReason,'cancelled');noWrites(f);
});

for (const [label,replace,code] of [
  ['瞬时活动',{id:'A',status:'running'},'running'],
  ['瞬时状态不明',{id:'A',status:'unknown'},'unknown-state:A'],
  ['瞬时输入',{id:'A',status:'idle',inbox:{nextTurn:[{}],nextStep:[]}},'pending-input'],
])test('删除收尾 · 观察到'+label+'就暂停，不再自动重读',async()=>{
  const f=fixture({held:'A',release:s=>{
    let seen=false;
    s.onLookup=id=>{if(id==='A'&&!seen){seen=true;return replace;}};
  }});
  const p=await f.plan(['P']);await f.done;
  assert.equal(p.blockedReason,code);assert.equal(p.canDelete,false);
  assert.equal(f.reads,3);assert.equal((await f.execute(p)).blockedReason,'invalid-plan');noWrites(f);
});
test('删除收尾 · 同时有缺失父项或读取失败时不进入自然释放等待',async()=>{
  const f=fixture({held:'A',release:()=>{}});
  const p=await f.plan(['A']);await f.done;
  assert.equal(p.canDelete,false);assert.deepEqual(p.requiredParentIds,['P']);
  assert.equal(f.reads,2);noWrites(f);
});
test('删除收尾 · 独占冲突只报告一次且不可重放',async()=>{
  const f=fixture({held:'A',release:s=>s.locks.add('A')});
  const p=await f.plan(['P']);await f.done;assert.equal(p.canDelete,true);
  const r=await f.execute(p);
  assert.equal(r.blockedReason,'reservation-failed');assert.deepEqual(r.blockingIds,['A']);
  assert.ok(f.locks.has('A'));f.locks.clear();
  assert.equal((await f.execute(p)).blockedReason,'invalid-plan');noWrites(f);
});
