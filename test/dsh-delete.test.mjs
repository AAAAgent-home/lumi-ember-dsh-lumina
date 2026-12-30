// 只使用进程内合成服务。真实临时 Host 的运行脚本与结果单独存放在 evidence/ASTRA/A。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDshDelete } from '../suite/dsh-delete.js';

function fixture(options = {}) {
  const rows = new Map(), locked = new Set(), registered = new Set();
  const reserved = [], deleted = [], released = [], announcements = [], searchQueries = [], drains = [];
  const add = (id, origin, parentSession) => {
    registered.add(id);
    rows.set(id, {
      header:{id, origin, parentSession}, revision:id+'-1', formatStatus:'current', location:{path:'lab/'+id},
    });
  };
  add('A'); add('A1','side','A'); add('A2','subagent','A1'); add('B'); add('F',undefined,'A');
  const p = {
    persistenceId:'["jsonl","lab"]', identity:Symbol('synthetic'), capabilities:()=>({delete:true}),
    list:async()=>[...rows.values()], stat:async id=>rows.get(id),
    listCheckedGenerations:async()=>[...rows.values()].map(x=>({sourcePath:x.location.path})),
    drainFlushed:()=>drains.push(deleted.slice()),
    async reserveDeletion(id) {
      if (locked.has(id)) throw Object.assign(new Error('conflict'),{code:'SESSION_BUSY'});
      locked.add(id); reserved.push(id);
      await options.reserve?.(id);
      return {
        id:options.wrongId===id?'wrong':id,
        async delete() {
          assert.ok(locked.has(id));
          deleted.push(id);
          await options.beforeDelete?.(id);
          rows.delete(id);
          await options.afterDelete?.(id);
        },
        async release() {
          locked.delete(id); released.push(id);
          if (id===options.releaseFailure) throw new Error('release failed');
        },
      };
    },
  };
  let queued=false, unsafeCalls=0;
  const workspace = {id:'ws1', accounts:id=>registered.has(id),
    getSessionHeaders:()=>[...rows.values()].filter(x=>registered.has(x.header.id)).map(x=>x.header)};
  const registry = {
    list:()=>[workspace], archivedSessionIds:['B'], pinnedSessionIds:['A'],
    deleteSession(){ unsafeCalls++; throw new Error('would stop running tasks'); },
    async enqueueOperation(fn) {
      assert.equal(queued,false);
      queued = true;
      try { return await fn(); } finally { queued = false; }
    },
    async forgetDeletedSessions(ids) {
      assert.equal(queued,true);
      const gone = ids.filter(id=>!rows.has(id));
      if (!options.staleRegistry) {
        for (const id of gone) registered.delete(id);
        for (const key of ['archivedSessionIds','pinnedSessionIds']) registry[key]=registry[key].filter(id=>!gone.includes(id));
      }
      return {gone,remaining:ids.filter(id=>rows.has(id))};
    },
    announceDeletion(ids) {
      assert.equal(queued,false);
      announcements.push([...ids]);
    },
  };
  const services = {
    workspaceRegistry:registry, sessionPersistence:p, sessions:{list:()=>[],get:()=>undefined}, agents:{get:()=>undefined},
    pluginPackages:{packageOf:()=>({version:'0.4.0-rc.1'})}, sessionQuery:{observeSession(){}},
    sessionSearch:{
      capabilities:()=>({enabled:true}),
      async searchSession({sessionId}) {
        searchQueries.push(sessionId);
        if (options.staleIndex || rows.has(sessionId)) return {};
        throw Object.assign(new Error('absent'),{code:'SESSION_SEARCH_SESSION_NOT_FOUND'});
      },
    },
  };
  const ctx = {
    get:key=>services[key],
    async waterfall(name, {sessionId}, next) {
      assert.equal(name,'workspace/session-activity');
      return options.activity ? options.activity(sessionId) : next();
    },
  };
  const state = {
    services, add, rows, locked, registered, reserved, deleted, released, announcements, searchQueries, drains,
    checkSafe(){ assert.equal(unsafeCalls,0); },
  };
  options.setup?.(state);
  const sourceFor = async id=>({
    id,title:'测试 '+id,archived:registry.archivedSessionIds.includes(id),projectId:'ws1',workingDirectory:'lab/work',
    live:false,running:false,...await options.source?.(id),
  });
  const inspection=options.projections ? async()=>({read:id=>sourceFor(id)}) : undefined;
  if(inspection)services.sessionQuery.observeSession=async id=>({
    source:'prepared',revision:rows.get(id)?.revision,header:rows.get(id)?.header,inheritedEventCount:0,
    projections:{values:{inbox:{'next-turn':[],'next-step':[]},subagentCatalog:[],...options.projections(id)}},
    [Symbol.dispose](){options.releaseObservation?.(id);},
  });
  return {...state, ...createDshDelete(ctx,{sourceFor,inspection},options.handles)};
}

const batch = ['A','B'], full = ['A','A1','A2','B'];
const zero = (f,result) => {
  assert.equal(result.deleteCalls,0);
  assert.match(result.message,/\p{Script=Han}/u);
  assert.deepEqual(f.deleted,[]);
  assert.deepEqual(f.released,f.reserved);
  f.checkSafe();
};

test('DSH 删除 · 锁住全部后再删，侧对话和子代理去重，普通分叉不级联',async()=>{
  let f;
  f=fixture({beforeDelete:()=>assert.deepEqual(f.reserved,full)});
  const candidate=await f.plan(['A1','A','B','A']);
  assert.equal(candidate.canDelete,true);
  assert.equal(candidate.confirmCount,4);
  assert.deepEqual(candidate.excludedForkIds,['F']);
  assert.deepEqual(candidate.subagentIds,['A2']);
  assert.deepEqual(candidate.sideConversationIds,['A1']);
  assert.deepEqual(f.reserved,[]);
  const result=await f.execute(candidate);
  assert.equal(result.status,'deleted',JSON.stringify(result));
  assert.equal(result.deleteCalls,4);
  assert.equal(result.groupCalls,2);
  assert.deepEqual(f.deleted,['A2','A1','A','B']);
  assert.deepEqual(f.announcements,[['A2','A1','A'],['B']]);
  assert.deepEqual(f.searchQueries,f.deleted);
  assert.equal(f.drains.length,2);
  assert.deepEqual([...f.registered],['F']);
  assert.deepEqual(f.released,full);
  f.checkSafe();
});

for (const [name,setup] of [
  ['不支持的版本',({services:s})=>s.pluginPackages.packageOf=()=>({version:'0.4.0'})],
  ['其他后端',({services:s})=>s.sessionPersistence.persistenceId='["sqlite","lab"]'],
  ['无独占写锁',({services:s})=>delete s.sessionPersistence.reserveDeletion],
  ['无受保护清理方法',({services:s})=>delete s.workspaceRegistry.forgetDeletedSessions],
  ['无清理通知',({services:s})=>delete s.workspaceRegistry.announceDeletion],
  ['无索引核验服务',({services:s})=>delete s.sessionSearch],
  ['无日志验证',({services:s})=>delete s.sessionQuery],
  ['受损头导致清单不完整',({services:s})=>s.sessionPersistence.listCheckedGenerations=async()=>[{sourcePath:'bad'}]],
  ['同一 ID 重复',({services:s,rows})=>s.sessionPersistence.list=()=>[...rows.values(),rows.get('B')]],
  ['未知活动状态',({services:s})=>s.sessions.isLive=()=>undefined],
  ['在会话列表中仍打开',({services:s,rows})=>s.sessions.list=()=>[{id:'A2',header:rows.get('A2').header}]],
  ['已挂接 Agent',({services:s})=>s.agents.get=id=>id==='A2'?{}:undefined],
  ['旧版正文',({rows})=>rows.get('A2').formatStatus='legacy'],
]) test('DSH 删除 · 预检拒绝'+name, async()=>{
  const f=fixture({setup});
  const candidate=await f.plan(batch);
  assert.equal(candidate.canDelete,false);
  zero(f,candidate);
  assert.equal((await f.execute(candidate)).blockedReason,'invalid-plan');
  assert.deepEqual(f.reserved,[]);
});

for (const [name,options] of [
  ['无法核实运行态',{activity:()=>{throw new Error('activity failed');}}],
  ['仍有活动的子代理',{activity:id=>id==='A2'?[{kind:'job'}]:[]}],
  ['记录读取失败',{source:id=>({readFailed:id==='A2'})}],
  ['未知打开状态',{source:()=>({live:null})}],
  ['关联任务运行中',{source:id=>({running:id==='A2'})}],
  ['正文查询异常',{source:()=>{throw new Error('bad log');}}],
]) test('DSH 删除 · 整批拦截'+name,async()=>{
  const f=fixture(options);
  const plan=await f.plan(batch);
  assert.equal(plan.canDelete,false);
  zero(f,plan);
});

test('DSH 删除 · 缺失、非法选择、单独子代理和不相关损坏正文分开处理',async()=>{
  const f=fixture({source:id=>({readFailed:id==='F'})});
  for (const ids of [[], null, ['..'], ['missing'],['A2'],['A','F']]) zero(f,await f.plan(ids));
  assert.equal((await f.plan(batch)).canDelete,true);
});

test('DSH 删除 · 计划不可复制、跨实例复用、变更或二次消费',async()=>{
  const f=fixture(), other=fixture();
  const plan=await f.plan(batch);
  zero(f,await f.execute(structuredClone(plan)));
  zero(other,await other.execute(plan));
  for (const edit of [p=>p.targets.push(null),p=>p.selectedIds.pop(),p=>p.confirmCount=1,p=>p.targets.push(p)]) {
    const bad=await f.plan(batch);
    edit(bad);
    zero(f,await f.execute(bad));
  }
  assert.equal((await f.execute(plan)).status,'deleted');
  assert.equal((await f.execute(plan)).blockedReason,'invalid-plan');
  assert.equal(f.deleted.length,4);
});

test('DSH 删除 · 启动能力正常，执行前丢失或更换存储也拒绝',async()=>{
  for(const change of [s=>s.sessionPersistence.identity=Symbol('other'),s=>delete s.workspaceRegistry.enqueueOperation]) {
    const f=fixture();
    const plan=await f.plan(batch);
    change(f.services);
    zero(f,await f.execute(plan));
    assert.deepEqual(f.reserved,[]);
  }
});

for (const [name,mutation] of [
  ['新增侧对话',f=>f.add('new','side','A')],
  ['移除关联',f=>f.rows.get('A1').header.origin=undefined],
  ['换父会话',f=>f.rows.get('A1').header.parentSession='B'],
  ['改写正文',f=>f.rows.get('A1').revision+='-2'],
  ['归档变化',f=>f.services.workspaceRegistry.archivedSessionIds.push('A')],
  ['打开会话',f=>f.services.sessions.get=id=>id==='A2'?{}:undefined],
  ['删除通知方法丢失',f=>delete f.services.workspaceRegistry.announceDeletion],
]) test('DSH 删除 · 全部上锁期间'+name+'则零写入',async()=>{
  let f;
  f=fixture({reserve:id=>{if(id==='B') mutation(f);}});
  const plan=await f.plan(batch);
  const result=await f.execute(plan);
  zero(f,result);
  assert.deepEqual(f.reserved,full);
  assert.equal(f.locked.size,0);
});

test('DSH 删除 · 锁冲突和句柄 ID 错误释放已取得的锁，保留外部持有的锁',async()=>{
  const f=fixture();
  f.locked.add('B');
  zero(f,await f.execute(await f.plan(batch)));
  assert.deepEqual([...f.locked],['B']);
  const g=fixture({wrongId:'A2'});
  zero(g,await g.execute(await g.plan(batch)));
  assert.equal(g.locked.size,0);
});

test('DSH 删除 · 最后一把锁取得时取消，释放全部且不删除',async()=>{
  const cancel=new AbortController();
  const f=fixture({reserve:id=>{if(id==='B') cancel.abort();}});
  const result=await f.execute(await f.plan(batch),cancel.signal);
  zero(f,result);
  assert.deepEqual(f.reserved,full);
});

test('DSH 删除 · 删除返回不确定时仅按真实读回清理，无重试',async()=>{
  const f=fixture({afterDelete:id=>{if(id==='A2') throw new Error('native failure');}});
  const result=await f.execute(await f.plan(batch));
  assert.equal(result.status,'partial');
  assert.deepEqual(result.deletedIds,['A2']);
  assert.deepEqual(f.announcements,[['A2']]);
  assert.deepEqual(f.deleted,['A2']);
  assert.deepEqual(f.released,full);
  f.checkSafe();
});

test('DSH 删除 · 子项中途失败时保留父、受阻子项和后续分组',async()=>{
  const f=fixture({beforeDelete:id=>{if(id==='A1') throw new Error('stopped');}});
  const result=await f.execute(await f.plan(batch));
  assert.equal(result.status,'partial');
  assert.deepEqual(result.deletedIds,['A2']);
  assert.deepEqual(f.deleted,['A2','A1']);
  assert.deepEqual(f.announcements,[['A2']]);
  assert.deepEqual([...f.registered],['A','A1','B','F']);
  assert.deepEqual(f.released,full);
  f.checkSafe();
});

for (const stale of ['staleRegistry','staleIndex']) test('DSH 删除 · 清理后不一致停止下组 '+stale,async()=>{
  const f=fixture({[stale]:true});
  const result=await f.execute(await f.plan(batch));
  assert.equal(result.status,'partial');
  assert.deepEqual(result.deletedIds,['A','A1','A2']);
  assert.deepEqual(result.retainedIds,['B']);
  assert.deepEqual(f.deleted,['A2','A1','A']);
  assert.deepEqual(f.released,full);
  assert.match(result.message,/登记|索引/);
});

test('DSH 删除 · 释放失败明确报告，不掩盖已完成的真实写入',async()=>{
  const f=fixture({releaseFailure:'B'});
  const result=await f.execute(await f.plan(batch));
  assert.equal(result.status,'partial');
  assert.deepEqual(result.releaseFailedIds,['B']);
  assert.deepEqual(result.deletedIds,full);
  assert.match(result.message,/释放/);
});

test('DSH 删除 · 快照后清单故障提供中文错误且不泄露原始路径',async()=>{
  const f=fixture();
  const plan=await f.plan(batch);
  f.services.sessionPersistence.list=async()=>{throw new Error('cannot read /secret/session/path');};
  const outcome=await f.execute(plan);
  zero(f,outcome);
  assert.doesNotMatch(outcome.message,/secret/);
});

test('DSH 删除 · 同一实例不并发消费两份计划',async()=>{
  let entered,release;
  const pending=new Promise(resolve=>{entered=resolve;});
  const hold=new Promise(resolve=>{release=resolve;});
  const f=fixture({reserve:async id=>{if(id==='A'){entered();await hold;}}});
  const first=await f.plan(batch),second=await f.plan(['B']);
  const executing=f.execute(first);
  await pending;
  try {
    const refused=await f.execute(second);
    assert.equal(refused.blockedReason,'busy');
    assert.equal(refused.deleteCalls,0);
  } finally {release();}
  assert.equal((await executing).status,'deleted');
  assert.equal((await f.execute(second)).blockedReason,'invalid-plan');
  f.checkSafe();
});

test('DSH 关联组 · 真实形状的空闲挂接保留名称，释放后须重新预检和确认',async()=>{
  let attached=true;
  const f=fixture({setup({services:s,rows}){
    const row={id:'A2',header:rows.get('A2').header};
    const agent={id:'A2',session:row,status:'idle',inbox:{nextTurn:[],nextStep:[]}};
    s.sessions.list=()=>attached?[row]:[];
    s.sessions.get=id=>attached&&id==='A2'?row:undefined;
    s.agents.get=id=>attached&&id==='A2'?agent:undefined;
  },source:id=>({live:attached&&id==='A2'})});
  const held=await f.plan(batch);
  zero(f,held);
  assert.equal(held.blockedReason,'idle-attached');
  assert.deepEqual(held.runningIds,[]);
  assert.deepEqual(held.attachedIds,['A2']);
  assert.equal(held.targets.find(t=>t.id==='A2').title,'测试 A2');
  attached=false;
  assert.equal((await f.execute(held)).blockedReason,'invalid-plan');
  assert.deepEqual(f.deleted,[]);
  const fresh=await f.plan(batch);
  assert.equal(fresh.confirmCount,4);
  assert.equal((await f.execute(fresh)).status,'deleted');
  assert.deepEqual(f.deleted,['A2','A1','A','B']);
});

test('DSH 关联组 · 无会话写入者的空闲登记仍须全组上锁，普通分叉保留',async()=>{
  const f=fixture({setup({services:s}){
    const registration={id:'A2',status:'idle',inbox:{nextTurn:[],nextStep:[]}};
    s.agents.get=id=>id==='A2'?registration:undefined;
  }});
  const ready=await f.plan(batch);
  assert.equal(ready.canDelete,true);
  assert.equal(ready.targets.find(t=>t.id==='A2').registered,true);
  f.locked.add('A2');
  const blocked=await f.execute(ready);
  zero(f,blocked);
  assert.equal(blocked.blockedReason,'reservation-failed');
  assert.deepEqual(blocked.blockingIds,['A2']);
  assert.deepEqual([...f.locked],['A2']);
  f.locked.delete('A2');
  assert.equal((await f.execute(ready)).blockedReason,'invalid-plan');
  assert.equal((await f.execute(await f.plan(batch))).status,'deleted');
  assert.deepEqual([...f.registered],['F']);
});

for(const [label,agent,reason] of [
  ['缺少队列',{id:'A2',status:'idle'},'unknown-state:A2'],
  ['登记身份不一致',{id:'B',status:'idle',inbox:{nextTurn:[],nextStep:[]}},'unknown-state:A2'],
  ['新一轮待处理输入',{id:'A2',status:'idle',inbox:{nextTurn:[{}],nextStep:[]}},'pending-input'],
  ['下一步待处理输入',{id:'A2',status:'idle',inbox:{nextTurn:[],nextStep:[{}]}},'pending-input'],
  ['真实活动',{id:'A2',status:'running'},'running'],
]) test('DSH 关联组 · '+label+'禁止提交',async()=>{
  const f=fixture({setup:({services:s})=>s.agents.get=id=>id==='A2'?agent:undefined});
  const paused=await f.plan(batch);
  assert.equal(paused.blockedReason,reason);
  zero(f,paused);
});

test('DSH 关联组 · 子代理先选仍显示真实父级，单选可先查看父会话标题',async()=>{
  const f=fixture();
  const solo=await f.plan(['A2']);
  assert.equal(solo.blockedReason,'subagent-requires-parent');
  assert.deepEqual(solo.requiredParents,[{id:'A1',title:'测试 A1'}]);
  const ready=await f.plan(['A2','A','A1','A2']);
  const child=ready.targets.find(t=>t.id==='A2');
  assert.equal(child.via,'A1');
  assert.equal(child.relation,'subagent');
  assert.equal(ready.confirmCount,3);
  assert.deepEqual(ready.excludedForkIds,['F']);
  assert.equal((await f.execute(ready)).status,'deleted');
  assert.deepEqual(f.deleted,['A2','A1','A']);
});

test('DSH 关联组 · 宿主目录登记配合物理头，保留外部记录，不因刚删除的子项卡死父项',async()=>{
  const released=[];
  const f=fixture({
    source:id=>({title:id==='A2'?id:'标题 '+id,origin:id==='A2'?'subagent':id==='A1'?'side':null}),
    projections:id=>id==='A1'?{subagentCatalog:[{mode:'continuable',id:'A2'},{mode:'external',id:'remote'}]}:
      id==='A2'?{subagent:{seq:1,label:'已完成的合成任务'}}:{},
    releaseObservation:id=>released.push(id),
  });
  const ready=await f.plan(batch);
  assert.equal(ready.canDelete,true);
  assert.equal(ready.targets.find(t=>t.id==='A2').title,'已完成的合成任务');
  assert.deepEqual(released,full);
  assert.equal((await f.execute(ready)).status,'deleted');
  assert.deepEqual(f.deleted,['A2','A1','A','B']);
});

for(const [label,projection,reason] of [
  ['目录与普通分叉冲突',{subagentCatalog:[{id:'F',mode:'continuable'}]},'invalid-association'],
  ['目录与物理头创建时间冲突',{subagentCatalog:[{id:'A2',mode:'continuable',createdAt:42}]},'invalid-association'],
  ['目录指向缺失子代理',{subagentCatalog:[{id:'X',mode:'continuable'}]},'missing:X'],
  ['冷记录仍有待处理输入',{inbox:{'next-turn':[],'next-step':[{}]}},'pending-input'],
  ['目录数据不可核实',{subagentCatalog:null},'read-failed:A1'],
]) test('DSH 关联组 · '+label+'阻止整批且不扩大到分叉',async()=>{
  const f=fixture({projections:id=>id==='A1'?projection:{}});
  const paused=await f.plan(batch);
  assert.equal(paused.blockedReason,reason);
  assert.equal(paused.targets.some(t=>t.id==='F'),false);
  zero(f,paused);
});

test('DSH 关联组 · 初次写日志尚未完成时仍标出活动子项及父级的活动来源',async()=>{
  const f=fixture({setup:({rows})=>delete rows.get('A2').revision,
    activity:id=>id==='A2'?[{kind:'turn'}]:id==='A1'?[{kind:'subagent'}]:[]});
  const paused=await f.plan(batch);
  assert.deepEqual(paused.runningIds,['A1','A2']);
  assert.deepEqual(paused.targets.find(t=>t.id==='A1').activityKinds,['subagent']);
  assert.deepEqual(paused.targets.find(t=>t.id==='A2').activityKinds,['turn']);
  zero(f,paused);
});

test('DSH 关联组 · 核验代际 ID 重复且总数相同也拒绝',async()=>{
  const f=fixture({setup({services:s,rows}){
    s.sessionPersistence.listCheckedGenerations=async()=>[...rows.values()].map(row=>({
      sourcePath:row.header.id==='B'?'lab/A':row.location.path,
    }));
  }});
  const paused=await f.plan(batch);
  assert.equal(paused.blockedReason,'inventory-incomplete');
  zero(f,paused);
});

test('DSH 关联组 · 组内先删子项后另一组出现活动，应指出真正的阻塞项',async()=>{
  let active=false;
  const f=fixture({afterDelete:id=>{if(id==='A2')active=true;},activity:id=>active&&id==='B'?[{kind:'job'}]:[]});
  const outcome=await f.execute(await f.plan(batch));
  assert.equal(outcome.status,'partial');
  assert.equal(outcome.blockedReason,'running');
  assert.deepEqual(outcome.blockingIds,['B']);
  assert.deepEqual(outcome.deletedIds,['A2']);
  assert.deepEqual(outcome.retainedSelectedIds,['A','B']);
  assert.deepEqual(f.deleted,['A2']);
});

for (const race of ['running','queue','maintenance','replacement','revision','none']) {
  test('空闲释放 · 复核整组与一次性句柄 '+race,async()=>{
    const handles=new WeakMap(), released=[];
    const agents=new Map();
    const f=fixture({handles,setup({services:s,rows}){
      for(const id of ['A','B']){
        const agent={id,session:{id,header:rows.get(id).header},status:'idle',phase:{kind:'idle'},
          lifetimeSignal:{aborted:false},inbox:{hasPending:false,nextTurn:[],nextStep:[]}};
        agents.set(id,agent);
        handles.set(agent,{agent,dispose(){released.push(id);agents.delete(id);}});
      }
      s.sessions.list=()=>[...agents.values()].map(a=>a.session);
      s.sessions.get=id=>agents.get(id)?.session;
      s.agents.get=id=>agents.get(id);
    },source:id=>({live:agents.has(id)})});
    const plan=await f.plan(batch);
    assert.equal(f.canRelease(plan),true);
    const b=agents.get('B');
    if(race==='running')b.status='running';
    if(race==='queue')b.inbox.nextStep.push({});
    if(race==='maintenance')b.phase.kind='maintenance';
    if(race==='replacement')agents.set('B',{...b});
    if(race==='revision')f.rows.get('A1').revision='updated';
    if(race==='none'){
      assert.equal((await f.releaseIdle(plan)).deleteCalls,0);
      assert.deepEqual(released.sort(),['A','B']);
      assert.equal((await f.plan(batch)).canDelete,true);
    }else{
      await assert.rejects(f.releaseIdle(plan));
      assert.deepEqual(released,[]);
    }
    await assert.rejects(f.releaseIdle(plan));
    assert.deepEqual(f.reserved,[]);
    assert.deepEqual(f.deleted,[]);
    f.checkSafe();
  });
}
