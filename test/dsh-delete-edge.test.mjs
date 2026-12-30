// Pure in-memory DSH 0.4 shape. Reuse the production data reader and delete adapter together.
// No DSH runtime process, user profile, Git checkout, filesystem or network is used by this fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDshDelete} from '../suite/dsh-delete.js';
import {createDshData} from '../suite/dsh-data.js';

function fixture() {
  const rows=new Map(), owners=new Map(), visible=new Set(), locks=new Set(), conflict=new Set();
  const s={rows,owners,visible,locks,conflict,calls:[],notified:[],reserved:[],released:[],searches:[],activity:new Set(),
    observations:0,disposed:0,stops:0,worktreeCalls:0};
  const headers=new Map();
  function add(id,origin,parentSession,projectId='red',cwd='lab/red'){
    const header={id,origin,parentSession,createdAt:'2025-01-01T00:00:00.000Z',cwd,isSeeded:!!parentSession};
    const row={header,formatStatus:'current',revision:id+'-01',location:{path:'lab/records/'+id}};
    rows.set(id,row);owners.set(id,projectId);visible.add(id);headers.set(id,structuredClone(header));
  }
  add('P');add('C','subagent','P','blue','lab/link-branch');add('S','side','C','blue','lab/link-branch');
  add('F',undefined,'P','blue','lab/link-branch');add('FR','subagent','F','blue','lab/link-branch');
  add('R','rewind','P');add('U');add('B',undefined,undefined,'blue','lab/link-branch');
  const workspaces=['red','blue'].map(id=>({
    id,title:'同名项目',
    accounts:n=>owners.get(n)===id || conflict.has(n),
    get sessionIds(){return [...owners.keys()].filter(n=>this.accounts(n)&&visible.has(n));},
    getSessionHeaders(){return this.sessionIds.map(n=>headers.get(n));},
  }));
  const registry={
    list:()=>workspaces,pinnedSessionIds:['U','C'],archivedSessionIds:[],
    deleteSession(){s.stops++;throw Error('must not stop');},
    enqueueOperation:run=>run(),
    async forgetDeletedSessions(ids){
      const gone=ids.filter(id=>!rows.has(id));
      for(const id of gone)if(s.staleRegistry!==id){
        owners.delete(id);visible.delete(id);headers.delete(id);
        for(const key of ['pinnedSessionIds','archivedSessionIds'])registry[key]=registry[key].filter(v=>v!==id);
      }
      return {gone,remaining:ids.filter(id=>rows.has(id))};
    },
    announceDeletion:ids=>s.notified.push([...ids]),
  };
  const persistence={
    identity:Symbol('synthetic'),persistenceId:'["jsonl","synthetic"]',capabilities:()=>({delete:true}),
    list:async()=>structuredClone([...rows.values()]),stat:async id=>structuredClone(rows.get(id)),
    listCheckedGenerations:async()=>[...rows.values()].map(x=>({sourcePath:x.location.path})),
    drainFlushed(){},
    async reserveDeletion(id){
      assert.equal(locks.has(id),false);locks.add(id);s.reserved.push(id);
      s.onReserve?.(id);
      return {id,async delete(){
        assert.ok(locks.has(id));s.calls.push(id);rows.delete(id);s.afterDelete?.(id);
      },async release(){locks.delete(id);s.released.push(id);}};
    },
  };
  const services={
    pluginPackages:{packageOf:()=>({version:'0.4.0-rc.1'})},
    sessions:{list:()=>[],get:()=>undefined},agents:{get:()=>undefined},
    workspaceRegistry:registry,sessionPersistence:persistence,
    sessionSearch:{capabilities:()=>({enabled:true}),async searchSession({sessionId}){
      s.searches.push(sessionId);
      if(rows.has(sessionId)||s.staleSearch===sessionId)return {hits:[]};
      throw Object.assign(Error('absent'),{code:'SESSION_SEARCH_SESSION_NOT_FOUND'});
    }},
    sessionQuery:{async observeSession(id){
      const {header,revision}=rows.get(id);
      const values={inbox:{'next-turn':[],'next-step':[]},subagentCatalog:[]};
      const lease={source:'prepared',header:structuredClone(header),revision,inheritedEventCount:0,
        events:[{type:'session/title',data:{title:'同名任务'}}],projections:{values},
        [Symbol.dispose](){s.disposed++;}};
      s.observations++;s.onObserve?.(id,lease);return lease;
    }},
  };
  const ctx={get(name){if(name==='worktrees')s.worktreeCalls++;return services[name];},
    async waterfall(name,{sessionId},next){
      if(name!=='workspace/session-activity')s.stops++;
      return s.activity.has(sessionId)?[{kind:'turn'}]:next();
    }};
  const data=createDshData(ctx);
  return Object.assign(s,{headers,registry,add,persistence},createDshDelete(ctx,data));
}
function balanced(f){
  assert.equal(f.observations,f.disposed);assert.equal(f.worktreeCalls,0);assert.equal(f.stops,0);
  assert.deepEqual(f.released,f.reserved);assert.equal(f.locks.size,0);
}
function zero(f,r){
  assert.equal(r.deleteCalls,0,JSON.stringify({status:r.status,reason:r.blockedReason,calls:f.calls}));
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.notified,[]);balanced(f);
}

for(const archived of [[],['P'],['C'],['P','S'],['P','C','S']]) {
  test('关联删除 · 先选子或父、重复勾选，跨项目、同名、归档 '+JSON.stringify(archived),async()=>{
    for(const ids of [['P'],['P','C'],['C','P','C'],['S','P','C','P'],['C','S','P']]){
      const f=fixture();f.registry.archivedSessionIds=[...archived,'U'];
      const retained=['B','F','FR','R','U'].map(id=>structuredClone(f.rows.get(id)));
      const plan=await f.plan(ids);
      assert.equal(plan.canDelete,true,plan.blockedReason);
      assert.equal(plan.confirmCount,3);assert.deepEqual([...plan.excludedForkIds].sort(),['F','R']);
      assert.deepEqual(plan.targets.map(t=>t.id).sort(),['C','P','S']);
      for(const target of plan.targets){
        assert.equal(target.projectId,f.owners.get(target.id));
        assert.equal(target.archived,archived.includes(target.id));
        assert.equal(target.via,({C:'P',S:'C'})[target.id]??null);
      }
      const result=await f.execute(plan);
      assert.equal(result.status,'deleted',JSON.stringify(result));assert.deepEqual(f.calls,['S','C','P']);
      assert.deepEqual(f.notified,[['S','C','P']]);assert.deepEqual(f.searches,f.calls);
      assert.deepEqual(f.registry.archivedSessionIds,['U']);assert.deepEqual(f.registry.pinnedSessionIds,['U']);
      assert.deepEqual(['B','F','FR','R','U'].map(id=>f.rows.get(id)),retained);balanced(f);
    }
  });
}

for(const [label,mutate] of [
  ['正文租约的修订落后于持久化清单',f=>f.onObserve=(id,l)=>{if(id==='C')l.revision='C-00';}],
  ['正文租约将清单中的子代理标为普通分叉',f=>f.onObserve=(id,l)=>{if(id==='C')delete l.header.origin;}],
  ['正文租约指向另一个项目的父会话',f=>f.onObserve=(id,l)=>{if(id==='C')l.header.parentSession='B';}],
  ['正文租约标识同名不同代际',f=>f.onObserve=(id,l)=>{if(id==='C')l.header.createdAt='2026-01-02T00:00:00.000Z';}],
  ['持久登记存在但工作区会话索引缺项',f=>f.visible.delete('C')],
  ['同一成员被两个持久工作区认领',f=>f.conflict.add('C')],
  ['登记索引将清单中的子代理标为普通分叉',f=>delete f.headers.get('C').origin],
  ['目录出现未知本地成员',f=>f.onObserve=(id,l)=>{if(id==='P')l.projections.values.subagentCatalog=[{mode:'continuable',id:'X'}];}],
  ['子成员的任务状态不明',f=>f.onObserve=(id,l)=>{if(id==='C')delete l.projections.values.inbox;}],
  ['同名活动子项',f=>f.activity.add('C')],
]){
  test('关联删除 · 预检暂停 '+label,async()=>{
    const f=fixture();mutate(f);
    const plan=await f.plan(['C','P','B']);
    assert.equal(plan.canDelete,false,'unsafe ready '+JSON.stringify(plan.targets.map(t=>t.id)));
    zero(f,plan);
  });
}
for(const [label,mutate] of [
  ['变更父项归档',f=>f.registry.archivedSessionIds.push('P')],
  ['变更子项归档',f=>f.registry.archivedSessionIds.push('C')],
  ['跨项目迁移',f=>f.owners.set('C','red')],
  ['子项换父且同时勾选双亲',f=>{f.rows.get('C').header.parentSession='B';f.headers.get('C').parentSession='B';}],
  ['侧对话改普通分叉',f=>{delete f.rows.get('S').header.origin;delete f.headers.get('S').origin;}],
  ['新增同名侧对话',f=>f.add('new','side','C')],
  ['登记发生冲突',f=>f.conflict.add('C')],
  ['正文租约版本失配',f=>f.onObserve=(id,l)=>{if(id==='P')l.revision='wrong';}],
  ['锁齐后开始执行',f=>f.activity.add('C')],
  ['锁齐后追加待处理输入',f=>f.onObserve=(id,l)=>{if(id==='C')l.projections.values.inbox['next-turn'].push({});}],
]){
  test('关联删除 · 原确认必须失效 '+label,async()=>{
    for(const when of ['review','locked']){
      const f=fixture();const plan=await f.plan(['C','P','B']);assert.equal(plan.canDelete,true);
      if(when==='review')mutate(f);else f.onReserve=()=>{if(f.locks.size===4)mutate(f);};
      const result=await f.execute(plan);zero(f,result);assert.notEqual(result.status,'deleted');
      assert.equal((await f.execute(plan)).blockedReason,'invalid-plan');
    }
  });
}
for(const [label,field,reason] of [['搜索索引','staleSearch','index-mismatch'],['工作区登记','staleRegistry','registry-mismatch']]){
  test('关联删除 · '+label+'未同步时保留尚未执行的第二组，不重试',async()=>{
    const f=fixture();f[field]='P';const plan=await f.plan(['P','C','B']);
    const r=await f.execute(plan);assert.equal(r.status,'partial');assert.equal(r.blockedReason,reason);
    assert.deepEqual(f.calls,['S','C','P']);assert.deepEqual(r.retainedSelectedIds,['B']);
    assert.ok(f.rows.has('B'));assert.deepEqual(r.blockingIds,['P']);balanced(f);
  });
}
test('关联删除 · 组内首条写入后另一项目有活动，准确报告已删及未删',async()=>{
  const f=fixture();f.afterDelete=()=>f.activity.add('B');
  const r=await f.execute(await f.plan(['S','C','P','B']));
  assert.equal(r.status,'partial');assert.deepEqual(r.deletedIds,['S']);assert.deepEqual(r.blockingIds,['B']);
  assert.deepEqual(r.retainedSelectedIds,['C','P','B']);assert.deepEqual(f.calls,['S']);balanced(f);
});

test('关联删除 · 子代理和侧对话无独立项目、仅父项登记时仍可按真实头删除',async()=>{
  const f=fixture();
  for(const id of ['C','S']){f.owners.delete(id);f.visible.delete(id);}
  f.registry.archivedSessionIds.push('P');
  const plan=await f.plan(['C','P']);
  assert.equal(plan.canDelete,true,plan.blockedReason);
  assert.deepEqual(plan.targets.filter(t=>t.projectId===null).map(t=>t.id).sort(),['C','S']);
  const result=await f.execute(plan);
  assert.equal(result.status,'deleted');assert.deepEqual(f.calls,['S','C','P']);balanced(f);
});
test('关联删除 · 独立项目分叉及其后代不被父项的跨项目勾选波及',async()=>{
  const f=fixture();f.activity.add('FR');f.registry.archivedSessionIds.push('F','FR');
  const plan=await f.plan(['C','P','B']);
  assert.equal(plan.canDelete,true,plan.blockedReason);
  const result=await f.execute(plan);
  assert.equal(result.status,'deleted');assert.deepEqual(f.calls,['S','C','P','B']);
  assert.equal(f.owners.get('F'),'blue');assert.equal(f.owners.get('FR'),'blue');
  assert.deepEqual(f.registry.archivedSessionIds,['F','FR']);balanced(f);
});
test('关联删除 · 明确选中的普通分叉只展开自己的关联，无反向扩张',async()=>{
  const f=fixture();const plan=await f.plan(['F','FR','F']);
  assert.equal(plan.canDelete,true,plan.blockedReason);
  assert.deepEqual(plan.targets.map(t=>t.id),['F','FR']);
  const result=await f.execute(plan);
  assert.equal(result.status,'deleted');assert.deepEqual(f.calls,['FR','F']);
  for(const id of ['P','C','S','R','U','B'])assert.ok(f.rows.has(id));balanced(f);
});
for(const [label,mutate] of [
  ['只剩索引的关联',f=>f.rows.delete('S')],
  ['只在索引里关联的普通分叉',f=>f.headers.get('F').origin='side'],
  ['观察租约与实际挂接状态冲突',f=>f.onObserve=(id,l)=>{if(id==='C')l.source='live';}],
  ['观察租约没有修订',f=>f.onObserve=(id,l)=>{if(id==='C')delete l.revision;}],
  ['清单与 stat 创建时间冲突',f=>{const from=f.persistence.stat;f.persistence.stat=async id=>{
    const row=await from(id);if(id==='C')row.header.createdAt='2027-01-01T00:00:00.000Z';return row;
  };}],
  ['读到最后一条时父项归档状态变化',f=>f.onObserve=id=>{if(id==='S')f.registry.archivedSessionIds.push('P');}],
  ['读取期间跨项目迁移',f=>f.onObserve=id=>{if(id==='S')f.owners.set('P','blue');}],
]){
  test('关联删除 · 保留原选择并拒绝 '+label,async()=>{
    const f=fixture();mutate(f);const plan=await f.plan(['P','C']);
    assert.equal(plan.canDelete,false,JSON.stringify(plan));assert.deepEqual(plan.selectedIds,['P','C']);zero(f,plan);
  });
}
test('关联删除 · 同一 ID 重新生成，粗粒度修订碰巧相同也需复查',async()=>{
  const f=fixture();const plan=await f.plan(['C','P','B']);
  const createdAt='2026-12-30T00:00:00.000Z';
  f.headers.get('C').createdAt=createdAt;f.rows.get('C').header.createdAt=createdAt;
  const r=await f.execute(plan);zero(f,r);assert.equal(r.blockedReason,'scope-changed');
});
