// 仅在自建临时目录中创建一个空的 .git 标记文件，模拟共享目录检查。真实 Git 和 DSH 另见 A6 证据。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,realpath,unlink,rmdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {createDshArchive} from '../suite/dsh-archive.js';

async function linked(t) {
  const parent=await realpath(tmpdir());
  const path=await mkdtemp(join(parent,'lumina-archive-'));
  const marker=join(path,'.git'), nested=join(path,'nested');
  assert.equal(dirname(path),parent);
  assert.equal(await realpath(path),path);
  await writeFile(marker,'synthetic',{flag:'wx'});
  await mkdir(nested);
  t.after(async()=>{
    assert.equal(await realpath(path),path);
    await rmdir(nested);
    await unlink(marker).catch(e=>{if(e.code!=='ENOENT')throw e;});
    await rmdir(path);
  });
  return {path,nested,marker};
}

function fixture(flags={}) {
  const trace=[],reads=[],leases=[],disposed=[],cleanup=[];
  const config={enabled:true};
  const registry={
    archivedSessionIds:['old'],pinnedSessionIds:['pinned'],
    async archiveSession(id,options) {
      assert.notEqual(options?.stopActivity,true);
      trace.push('archive:'+id);
      await flags.before?.(id);
      if (flags.noWrite)return;
      registry.archivedSessionIds.push(id);
      registry.pinnedSessionIds=registry.pinnedSessionIds.filter(s=>s!==id);
      await flags.after?.(id);
    },
    async unarchiveSession(id) {
      trace.push('restore:'+id);
      await flags.before?.(id);
      registry.archivedSessionIds=registry.archivedSessionIds.filter(s=>s!==id);
      await flags.after?.(id);
    },
  };
  const service={
    config:{retainOnArchive:{get:()=>config.enabled,set(){assert.fail('不能修改共享保留策略');}}},
    async cleanupOf(id,revision) {
      cleanup.push([id,revision]);
      return flags.cleanup ? flags.cleanup(id,revision):null;
    },
    sessionState:()=>flags.sessionState||{},
  };
  const services={
    workspaceRegistry:registry,worktrees:service,
    sessions:{get:id=>flags.live===id?{id}:undefined}, agents:{get:()=>undefined},
    sessionQuery:{
      async observeSession(id) {
        leases.push(id);
        const projected=flags.projections?.[id]??[];
        return {header:{id},events:flags.records?.[id]??[],projections:{values:{worktree:projected}},
          [Symbol.dispose](){disposed.push(id);}};
      },
    },
  };
  const ctx={get:key=>services[key],waterfall:(name,{sessionId},next)=>{
    assert.equal(name,'workspace/session-activity');
    return flags.activity ? flags.activity(sessionId):next();
  }};
  const sourceFor=async id=>{
    reads.push(id);
    const archived=registry.archivedSessionIds.includes(id);
    return {id,archived,running:false,workingDirectory:flags.directories?.[id]||'',projectId:'workspace',createdAt:11,
      ...await flags.read?.(id,archived)};
  };
  return {registry,service,services,trace,reads,leases,disposed,cleanup,config,...createDshArchive(ctx,{sourceFor})};
}

test('归档 · 不依赖工作树组件的普通会话使用原生归档和恢复，ID 去重，不恢复旧置顶',async()=>{
  const f=fixture();delete f.services.worktrees;
  const result=await f.archive(['pinned','ordinary','pinned']);
  assert.equal(result.status,'done');assert.deepEqual(result.completedIds,['pinned','ordinary']);
  assert.equal(result.worktreeCount,0);
  assert.deepEqual(f.registry.pinnedSessionIds,[]);
  const undo=await f.restore(['pinned','ordinary','old']);
  assert.equal(undo.status,'done');
  assert.deepEqual(f.registry.archivedSessionIds,[]);
  assert.deepEqual(f.registry.pinnedSessionIds,[]);
  assert.deepEqual(f.trace,['archive:pinned','archive:ordinary','restore:pinned','restore:ordinary','restore:old']);
  assert.deepEqual(f.leases,f.disposed);
});

test('归档 · 已达到目标状态时核对回执，不重复调用原生写接口',async()=>{
  const f=fixture();
  const output=await f.archive(['old','new']);
  assert.deepEqual(output.completedIds,['old','new']);
  assert.deepEqual(output.attemptedIds,['new']);
  assert.deepEqual(output.changedIds,['new']);
  const undo=await f.restore(['active']);
  assert.equal(undo.status,'done');assert.deepEqual(undo.changedIds,[]);
});

for (const [name,flags] of [
  ['损坏记录',{read:id=>({readFailed:id==='bad'})}],
  ['记录缺失',{read:id=>({missing:id==='bad'})}],
  ['活动状态未知',{read:id=>({running:id==='bad'?null:false})}],
  ['Agent 正在执行',{read:id=>({running:id==='bad'})}],
  ['作业运行中',{activity:id=>id==='bad'?[{kind:'job'}]:[]}],
  ['活动查询不可用',{activity:()=>{throw new Error('activity failed');}}],
  ['工作树创建中',{live:'bad',sessionState:{creation:{}}}],
  ['工作树恢复中',{live:'bad',sessionState:{restoration:{}}}],
  ['工作树等待中',{live:'bad',sessionState:{waiting:true}}],
  ['投影未知',{projections:{bad:'unknown'}}],
  ['记录结构异常',{records:{bad:[{type:'plugin:worktree/created',ignorable:true,data:{}}]}}],
])test('归档 · 全批预检遇'+name+'时无写入',async()=>{
  const f=fixture(flags);
  const output=await f.archive(['ordinary','bad']);
  assert.equal(output.status,'blocked');assert.deepEqual(output.completedIds,[]);
  assert.deepEqual(f.trace,[]);
  assert.match(output.message,/\p{Script=Han}/u);
  assert.deepEqual(f.leases,f.disposed);
});

test('归档 · 禁止空、对象或损坏 ID',async()=>{
  const f=fixture();
  for(const ids of [null,{},[],['x',null],['x','..'],[{id:'x'}],['__proto__']]) {
    const result=await f.archive(ids);
    assert.equal(result.status,'blocked');assert.equal(result.reason,'invalid');
  }
  assert.deepEqual(f.trace,[]);
});

test('归档 · 一个创建者、继承者、目录引用和嵌套目录引用只保留一份检出',async t=>{
  const {path,nested}=await linked(t);
  const f=fixture({projections:{creator:[{owned:true,worktree:{path}}],inherit:[{owned:false,worktree:{path}}]},
    directories:{current:path,nested}});
  const result=await f.archive(['creator','inherit','current','nested','ordinary']);
  assert.equal(result.status,'done',JSON.stringify(result));
  assert.deepEqual(result.protectedIds,['creator','inherit','current','nested']);
  assert.equal(result.worktreeCount,1);
  assert.equal(f.config.enabled,true);
  assert.deepEqual(f.leases,f.disposed);
});

for (const mode of ['off','absent','throw','no-cleanup']) test('归档 · 无法保证工作树保留时整批暂停 '+mode,async t=>{
  const {nested}=await linked(t);
  const f=fixture({directories:{shared:nested}});
  if (mode==='off')f.config.enabled=false;
  if (mode==='absent')delete f.services.worktrees;
  if (mode==='throw')f.service.config.retainOnArchive.get=()=>{throw new Error('unavailable');};
  if (mode==='no-cleanup')delete f.service.cleanupOf;
  const output=await f.archive(['plain','shared']);
  assert.equal(output.status,'blocked');
  assert.match(output.message,/retainOnArchive/);
  assert.deepEqual(f.trace,[]);
  assert.deepEqual(f.leases,f.disposed);
});

test('归档 · 服务缺席时仍识别历史创建记录，恢复不要求启用共享策略',async t=>{
  const {path}=await linked(t);
  const f=fixture({records:{creator:[{type:'plugin:worktree/created',ignorable:true,data:{path}}]},directories:{old:path}});
  delete f.services.worktrees;
  assert.equal((await f.archive(['creator'])).reason,'retention-required');
  assert.equal((await f.restore(['old'])).status,'done');
  assert.deepEqual(f.trace,['restore:old']);
});

test('归档 · 等待 scheduled 的对应 revision 后才允许下一项与成功回执',async()=>{
  let entered,release;
  const pending=new Promise(resolve=>{entered=resolve;});
  const hold=new Promise(resolve=>{release=resolve;});
  const f=fixture({cleanup:async(id,revision)=>{
    if(id!=='a')return null;
    if(revision===null)return {revision:4,status:'scheduled'};
    assert.equal(revision,4);
    entered();await hold;return {revision:4,status:'retained'};
  }});
  const run=f.archive(['a','b']);
  await pending;
  try {
    assert.deepEqual(f.trace,['archive:a']);
    assert.equal((await f.restore(['a'])).reason,'busy');
  }finally{release();}
  const result=await run;
  assert.equal(result.status,'done');
  assert.deepEqual(f.cleanup,[['a',null],['a',4],['b',null]]);
  assert.equal(result.cleanupChecks[0].status,'retained');
});

test('归档 · 普通冷会话的空候选后台检查可返回 null',async()=>{
  let count=0;
  const f=fixture({cleanup:()=>++count===1?{revision:1,status:'scheduled'}:null});
  const result=await f.archive(['a']);
  assert.equal(result.status,'done');
  assert.deepEqual(f.cleanup,[['a',null],['a',1],['a',null]]);
});

for (const status of ['failed','removed','scheduled','unknown']) test('归档 · 不能确认工作树结果，报告部分写入 '+status,async()=>{
  const f=fixture({cleanup:()=>({status,revision:2})});
  const out=await f.archive(['a','b']);
  assert.equal(out.status,'partial');
  assert.deepEqual(out.changedIds,['a']);
  assert.deepEqual(out.completedIds,[]);
  assert.match(out.message,/未通过核验/);
  assert.deepEqual(f.trace,['archive:a']);
});

test('归档 · 方法返回但清单未变，不承认成功',async()=>{
  const f=fixture({noWrite:true});
  const result=await f.archive(['a','b']);
  assert.equal(result.status,'blocked');
  assert.deepEqual(result.completedIds,[]);
  assert.deepEqual(f.trace,['archive:a']);
});

test('归档 · 中途失败时仅纳入经验证的成功项，不跳过或重试',async()=>{
  const f=fixture({before:id=>{if(id==='b')throw new Error('write failed');}});
  const output=await f.archive(['a','b','c']);
  assert.equal(output.status,'partial');
  assert.deepEqual(output.completedIds,['a']);
  assert.deepEqual(output.failedIds,['b','c']);
  assert.deepEqual(f.trace,['archive:a','archive:b']);
});

test('归档 · 宿主已写入却抛出晚到错误，先回读，再停止',async()=>{
  const f=fixture({after:()=>{throw new Error('post-commit');}});
  const result=await f.archive(['a','b']);
  assert.equal(result.status,'partial');
  assert.deepEqual(result.completedIds,['a']);assert.deepEqual(result.changedIds,['a']);
  assert.deepEqual(result.failedIds,['b']);
});

test('归档 · 提交后取消依然核验该条并停止',async()=>{
  const stop=new AbortController();
  const f=fixture({after:()=>stop.abort()});
  const output=await f.archive(['a','b'],stop.signal);
  assert.equal(output.status,'partial');
  assert.equal(output.reason,'cancelled');
  assert.deepEqual(output.completedIds,['a']);
  assert.deepEqual(f.cleanup,[['a',null]]);
  assert.deepEqual(f.trace,['archive:a']);
});

test('归档 · 原生操作期间共享设置被其他来源改动，不应声称保留成功',async t=>{
  const {path}=await linked(t);
  let f;f=fixture({directories:{shared:path},after:()=>{f.config.enabled=false;}});
  const output=await f.archive(['shared','ordinary']);
  assert.equal(output.status,'partial');assert.equal(output.reason,'retention-required');
  assert.deepEqual(output.completedIds,[]);
  assert.deepEqual(output.changedIds,['shared']);
  assert.deepEqual(f.trace,['archive:shared']);
});

test('归档 · 先前引用的目录标记消失时返回未验证，不执行其余项',async t=>{
  const {path,marker}=await linked(t);
  const f=fixture({directories:{x:path},after:async()=>unlink(marker)});
  const output=await f.archive(['x','y']);
  assert.equal(output.status,'partial');
  assert.deepEqual(output.changedIds,['x']);
  assert.deepEqual(output.completedIds,[]);
  assert.deepEqual(f.trace,['archive:x']);
});

test('恢复 · 中途失败保持完成清单，后续项不动',async()=>{
  const f=fixture({before:id=>{if(id==='second')throw new Error('error');}});
  f.registry.archivedSessionIds.push('second','third');
  const output=await f.restore(['old','second','third']);
  assert.equal(output.status,'partial');assert.deepEqual(output.completedIds,['old']);
  assert.deepEqual(f.registry.archivedSessionIds,['second','third']);
});
