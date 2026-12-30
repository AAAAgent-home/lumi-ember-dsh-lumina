// Unit-only synthetic owner storage. There is no Desktop, session store, token guard or delete endpoint.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewSelection} from '../suite/review-selection.js';

const day=86400000, start=1800000000000;
const A='session-10000000-0000-4000-8000-000000000001', B='session-10000000-0000-4000-8000-000000000002';
const C='session-10000000-0000-4000-8000-000000000003', child='session-10000000-0000-4000-8000-000000000004';
const empty={format:1,selection:null};
const error=(status,code)=>e=>e.status===status&&e.code===code;
const stale=error(409,'review/stale'),closed=error(503,'review/closed');
const ioFailure=type=>e=>error(503,'review/'+type)(e)&&!String(e.message).includes('FAKE-PRIVATE-PATH');
const expected=(row,ids,time=start)=>({format:1,selection:{ids,key:row.key,savedAt:time}});

// Model one DSH storageDomain. A name is reserved while opened. Writes are durable only
// after set() resolves. Failure injection uses local variables and never accesses a real backend.
function owner(value){
  let disk=structuredClone(value),held=false;
  const f={opens:0,closes:0,writes:[],unexpected:[],time:start,read:()=>structuredClone(disk)};
  const storage={
    async open(spec){
      f.opens++;f.spec=spec;
      if(held)throw Error('already-open');
      held=true;
      try {
        await f.onOpen?.();
        const schema=spec.global.schema;
        let current=schema.parse(structuredClone(disk===undefined?spec.global.initial:disk)),disposal;
        return {global:{
          get(){f.onGet?.();return structuredClone(current);},
          async set(next){
            const saved=structuredClone(schema.parse(next));
            await f.onSet?.(saved);
            disk=saved;current=structuredClone(saved);f.writes.push(structuredClone(saved));
          }},
          close(){
            disposal??=(async()=>{f.closes++;try{await f.onClose?.();}finally{held=false;}})();
            return disposal;
          }};
      }catch(e){held=false;throw e;}
    },
  };
  const ctx={get(name){if(name==='storageDomain')return storage;f.unexpected.push(name);throw Error('unexpected service');}};
  f.service=()=>createReviewSelection(ctx,()=>f.time);
  return f;
}
const assertNoEffects=f=>assert.deepEqual(f.unexpected,[],'no session, classification or delete service may be requested');

test('暂存核对 · 独立惰性域，空清单不写入，接口不暴露执行能力',async()=>{
  const f=owner(),m=f.service();
  assert.equal(f.opens,0);
  assert.deepEqual(Object.keys(m).sort(),['clear','close','forgetRemoved','load','peek','save']);
  assert.equal(await m.peek(),null);assert.equal(f.opens,1);
  assert.equal(f.spec.name,'lumina_review');assert.equal(f.spec.version,1);
  assert.deepEqual(f.spec.tables,{});assert.deepEqual(f.spec.global.initial,empty);
  assert.deepEqual(f.writes,[]);assert.equal(f.read(),undefined);
  await assert.rejects(m.load(undefined),stale);await assert.rejects(m.clear(null),stale);
  await m.close();assert.equal(f.closes,1);assertNoEffects(f);
});

test('暂存核对 · 只保存原勾选 ID、时间和键，无标题、授权、推导父子或正文',async()=>{
  const f=owner(),m=f.service();
  const ids=[B,A],extra={approved:true,confirmed:true,token:'approval-secret',title:'临时私密标题',targets:[C,child]};
  const pending=m.save(ids,extra);ids[0]=C;ids.push(child);
  const info=await pending;
  assert.match(info.key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.deepEqual(info,{key:info.key,count:2,expiresAt:start+day});
  assert.deepEqual(f.read(),expected(info,[B,A]));assert.deepEqual(f.writes,[expected(info,[B,A])]);
  const original=await m.load(info.key);
  assert.deepEqual(original,{ids:[B,A]});original.ids.splice(0,2,child);
  const view=await m.peek();view.key='changed';info.count=99;
  assert.deepEqual(await m.load(info.key),{ids:[B,A]});assert.equal((await m.peek()).count,2);
  await m.close();const next=f.service();assert.deepEqual(await next.load(info.key),{ids:[B,A]});
  assert.equal(f.writes.length,1);await next.close();assertNoEffects(f);
});

test('暂存核对 · 不同存储互不读取，相同域重开可回读，双开冲突后能恢复',async()=>{
  const x=owner(),y=owner(),a=x.service(),b=y.service();
  const saved=await a.save([A]);assert.equal(await b.peek(),null);await assert.rejects(b.load(saved.key),stale);
  const other=await b.save([B]);assert.notEqual(saved.key,other.key);
  await assert.rejects(a.clear(other.key),stale);await assert.rejects(b.clear(saved.key),stale);
  const duplicate=x.service();await assert.rejects(duplicate.peek(),error(503,'review/read'));
  await a.close();assert.deepEqual(await duplicate.load(saved.key),{ids:[A]});
  assert.deepEqual(await b.load(other.key),{ids:[B]});await Promise.all([duplicate.close(),b.close()]);
  assertNoEffects(x);assertNoEffects(y);
});

test('暂存核对 · 1 至 500 个互异 ID，拒绝无效输入且不触发存储',async()=>{
  const f=owner(),m=f.service();
  for(const ids of [null,{},'x',[],[A,A],[''],['.'],['..'],['__proto__'],['prototype'],['constructor'],
    ['a/b'],['a\\b'],[' spaced'],['中文'],['x'.repeat(161)],[1],[{id:A}],Array.from({length:501},(_,i)=>'s'+i)]){
    assert.throws(()=>m.save(ids),error(400,'review/ids'));
  }
  assert.equal(f.opens,0);
  const ids=['x'.repeat(160),...Array.from({length:499},(_,i)=>'s.'+i+'-_')];
  const info=await m.save(ids);assert.equal(info.count,500);assert.deepEqual(await m.load(info.key),{ids});
  await m.close();assertNoEffects(f);
});

test('暂存核对 · 持久 schema 拒绝附带确认、标题、重复 ID、非法时间和错误版本',async()=>{
  const f=owner(),m=f.service(),s=await m.save([A]);await m.close();
  const valid=expected(s,[A]),selection=valid.selection;
  const malformed=[null,false,{},[],{format:2,selection:null},{format:1},{...valid,approval:true},
    ...[null,0,true,[],{},{...selection,title:'不可保存'},{...selection,token:'ignored'},
      {...selection,confirmed:true},{...selection,ids:[A,A]},{...selection,key:42},{...selection,key:'invalid-key'},
      {...selection,ids:[{id:A}]},{...selection,savedAt:1.5},{...selection,savedAt:0},
      {...selection,savedAt:Number.MAX_SAFE_INTEGER+1}].filter(x=>x!==null).map(selection=>({format:1,selection}))];
  assert.deepEqual(f.spec.global.schema.parse(valid),valid);assert.deepEqual(f.spec.global.schema.parse(empty),empty);
  for(const raw of malformed){
    assert.throws(()=>f.spec.global.schema.parse(raw),error(409,'review/format'));
    const broken=owner(raw),check=broken.service();
    await assert.rejects(check.peek());assert.deepEqual(broken.read(),raw);assert.deepEqual(broken.writes,[]);
    await check.close();assertNoEffects(broken);
  }
});

test('暂存核对 · 并发存入串行化，同一原选幂等，冲突和乱序不得覆盖',async()=>{
  const f=owner(),m=f.service(),gate=Promise.withResolvers(),started=Promise.withResolvers();
  f.onSet=async()=>{started.resolve();await gate.promise;};
  const first=m.save([A,B]);await started.promise;
  const same=m.save([A,B]),reverse=m.save([B,A]),other=m.save([C]),peek=m.peek();
  const conflicts=[assert.rejects(reverse,error(409,'review/exists')),assert.rejects(other,error(409,'review/exists'))];
  assert.equal(f.read(),undefined);assert.equal(f.opens,1);
  gate.resolve();const info=await first;
  await Promise.all(conflicts);assert.deepEqual(await same,info);assert.deepEqual(await peek,info);
  assert.equal(f.writes.length,1);assert.deepEqual(await m.load(info.key),{ids:[A,B]});
  f.time+=day-1;assert.deepEqual(await m.save([A,B]),info);assert.equal(f.writes.length,1);
  await m.close();assertNoEffects(f);
});

test('暂存核对 · 清空、重新暂存、旧键载入和旧键放弃按入队顺序执行',async()=>{
  const f=owner(),m=f.service(),first=await m.save([A]);
  const clear=m.clear(first.key),save=m.save([B]),oldLoad=m.load(first.key),oldClear=m.clear(first.key);
  await Promise.all([assert.rejects(oldLoad,stale),assert.rejects(oldClear,stale)]);
  assert.equal(await clear,null);const fresh=await save;assert.notEqual(first.key,fresh.key);
  assert.deepEqual(f.read(),expected(fresh,[B]));assert.deepEqual(await m.load(fresh.key),{ids:[B]});
  assert.equal(f.writes.length,3);await m.close();assertNoEffects(f);
});

for(const [name,offset] of [['恰好一天',day],['超过一天',day+1],['回拨至保存前',-1]]){
  test('暂存核对 · '+name+'在下次访问失效，清空失败不得泄露旧选择',async()=>{
    const f=owner(),m=f.service(),info=await m.save([B]);
    f.time+=offset;f.onSet=()=>{throw Error('FAKE-PRIVATE-PATH');};
    await assert.rejects(m.load(info.key),ioFailure('write'));assert.deepEqual(f.read(),expected(info,[B]));
    f.onSet=null;await assert.rejects(m.load(info.key),stale);assert.deepEqual(f.read(),empty);
    assert.equal(await m.peek(),null);assert.equal(f.writes.length,2);
    const next=await m.save([A]);assert.notEqual(info.key,next.key);
    await assert.rejects(m.clear(info.key),stale);
    await m.close();assertNoEffects(f);
  });
}

test('暂存核对 · 到期后新选择可存入，旧授权和上次键均不能重用',async()=>{
  const f=owner(),m=f.service(),info=await m.save([A,B]);
  f.time+=day-1;assert.deepEqual(await m.load(info.key),{ids:[A,B]});
  f.time++;const next=await m.save([A,B]);assert.notEqual(info.key,next.key);
  await assert.rejects(m.load(info.key),stale);assert.deepEqual(await m.load(next.key),{ids:[A,B]});
  assert.deepEqual(f.writes[1],empty);assert.deepEqual(f.read(),expected(next,[A,B],start+day));
  await m.close();assertNoEffects(f);
});

test('暂存核对 · 部分完成只移除实际消失的勾选项，换键保留原到期时间',async()=>{
  const f=owner(),m=f.service(),prior=await m.save([B,A,C]);f.time+=day-500;
  await m.forgetRemoved(new Set([child]));assert.deepEqual(await m.peek(),prior);assert.equal(f.writes.length,1);
  const latest=await m.forgetRemoved(new Set([A,child]));
  assert.equal(latest.expiresAt,prior.expiresAt);assert.notEqual(latest.key,prior.key);
  assert.deepEqual(f.read(),expected(latest,[B,C]));await assert.rejects(m.load(prior.key),stale);
  await assert.rejects(m.clear(prior.key),stale);assert.deepEqual(await m.load(latest.key),{ids:[B,C]});
  await m.close();const again=f.service();assert.deepEqual(await again.load(latest.key),{ids:[B,C]});
  assert.equal(await again.forgetRemoved(new Set([B,C])),null);assert.equal(await again.peek(),null);
  assert.deepEqual(f.read(),empty);await again.close();assertNoEffects(f);
});

test('暂存核对 · 部分结果写入失败则保留旧清单，后续只读不得自动重试',async()=>{
  const f=owner(),m=f.service(),prior=await m.save([B,A]);
  f.onSet=()=>{throw Error('FAKE-PRIVATE-PATH');};
  await assert.rejects(m.forgetRemoved(new Set([A])),ioFailure('write'));
  f.onSet=null;assert.deepEqual(await m.load(prior.key),{ids:[B,A]});
  assert.equal(f.writes.length,1);assert.deepEqual(f.read(),expected(prior,[B,A]));
  await m.close();assertNoEffects(f);
});

test('暂存核对 · 打开失败可由下一次显式访问恢复，关闭前未开启不建域',async()=>{
  const f=owner(),m=f.service();
  f.onOpen=()=>{throw Error('FAKE-PRIVATE-PATH');};
  await assert.rejects(m.peek(),ioFailure('read'));assert.equal(f.opens,1);assert.equal(f.writes.length,0);
  f.onOpen=null;assert.equal(await m.peek(),null);assert.equal(f.opens,2);await m.close();
  const idle=f.service();await idle.close();assert.equal(f.opens,2);
  await assert.rejects(idle.save([A]),closed);await assert.rejects(idle.peek(),closed);assertNoEffects(f);
});

test('暂存核对 · 关闭等已在写的事务结束，关闭失败上抛且不再接受请求',async()=>{
  const f=owner(),m=f.service(),gate=Promise.withResolvers(),begun=Promise.withResolvers();
  f.onSet=async()=>{begun.resolve();await gate.promise;};
  f.onClose=()=>{throw Error('synthetic close failed');};
  const pending=m.save([A]);await begun.promise;
  const closing=m.close();const rejected=assert.rejects(closing,/synthetic close failed/);
  assert.equal(f.closes,0);gate.resolve();const saved=await pending;await rejected;
  assert.equal(f.closes,1);assert.deepEqual(f.read(),expected(saved,[A]));
  for(const attempt of [()=>m.peek(),()=>m.load(saved.key),()=>m.clear(saved.key),
    ()=>m.forgetRemoved(new Set([A])),()=>m.save([C])])await assert.rejects(attempt(),closed);
  assert.equal(f.opens,1);assert.equal(f.writes.length,1);assertNoEffects(f);
});

test('暂存核对 · 尚未开始的排队操作在服务关闭时不得写入',async()=>{
  const f=owner(),m=f.service(),gate=Promise.withResolvers(),begun=Promise.withResolvers();
  f.onOpen=async()=>{begun.resolve();await gate.promise;};
  const peek=m.peek();await begun.promise;
  const save=m.save([A]),closing=m.close(),rejected=assert.rejects(save,closed);
  gate.resolve();assert.equal(await peek,null);await Promise.all([closing,rejected]);
  assert.equal(f.opens,1);assert.equal(f.closes,1);assert.equal(f.writes.length,0);
  await m.close();assert.equal(f.closes,1);assertNoEffects(f);
});

test('暂存核对 · 先挂起移除请求，再串行读旧键和清空，不得吞掉余项',async()=>{
  const f=owner(),m=f.service(),prior=await m.save([B,A]);
  const gate=Promise.withResolvers(),begun=Promise.withResolvers();
  f.onSet=async()=>{begun.resolve();await gate.promise;};
  const partial=m.forgetRemoved(new Set([A]));await begun.promise;
  const reading=assert.rejects(m.load(prior.key),stale);
  const discard=assert.rejects(m.clear(prior.key),stale);
  const peek=m.peek();gate.resolve();
  const next=await partial;await Promise.all([reading,discard]);
  assert.deepEqual(await peek,next);assert.deepEqual(await m.load(next.key),{ids:[B]});
  assert.deepEqual(f.read(),expected(next,[B]));assert.equal(f.writes.length,2);
  await m.close();assertNoEffects(f);
});

test('暂存核对 · 过期后首次访问即使是删除结果通知，也不得重建已过期的余项',async()=>{
  const f=owner(),m=f.service(),prior=await m.save([A,B]);
  f.time+=day;await m.forgetRemoved(new Set([A]));
  assert.equal(await m.peek(),null);await assert.rejects(m.load(prior.key),stale);
  assert.deepEqual(f.read(),empty);assert.equal(f.writes.length,2);await m.close();assertNoEffects(f);
});

test('暂存核对 · 任意非当前键均不能读或放弃清单，也不能充当确认令牌',async()=>{
  const f=owner(),m=f.service(),saved=await m.save([A]);
  for(const key of [null,undefined,42,'',A,saved,{key:saved.key},{confirmed:true,token:saved.key},
    ' '+saved.key,saved.key+' ',saved.key.slice(1)]){
    await assert.rejects(m.load(key),stale);await assert.rejects(m.clear(key),stale);
  }
  assert.deepEqual(await m.load(saved.key),{ids:[A]});
  assert.equal(f.writes.length,1);await m.close();assertNoEffects(f);
});

test('暂存核对 · 校验拒绝残缺 UUID、错误版本、错误变体与非连续 ID 数组',async()=>{
  const f=owner(),m=f.service(),saved=await m.save([A,B]);
  const parse=f.spec.global.schema.parse,row=expected(saved,[A,B]);
  for(const key of ['-'.repeat(36),'0'.repeat(36),'00112233-4455-1677-8899-aabbccddeeff',
    '00112233-4455-4677-0899-aabbccddeeff','00112233-4455-4677-8899-aabbccddeefg']){
    assert.throws(()=>parse({...row,selection:{...row.selection,key}}),error(409,'review/format'));
  }
  for(const ids of [Array(1),[A,,B]]){
    assert.throws(()=>parse({...row,selection:{...row.selection,ids}}),error(409,'review/format'));
    assert.throws(()=>m.save(ids),error(400,'review/ids'));
  }
  assert.deepEqual(f.read(),row);await m.close();assertNoEffects(f);
});

test('暂存核对 · 调用后改写移除集合不改变原事务，剩余原选项不可丢失',async()=>{
  const f=owner(),m=f.service(),old=await m.save([B,A]);
  const removed=new Set([A,child]);
  const pending=m.forgetRemoved(removed);removed.clear();removed.add(B);
  const next=await pending;assert.notEqual(next.key,old.key);
  assert.deepEqual(await m.load(next.key),{ids:[B]});assert.deepEqual(f.read(),expected(next,[B]));
  await assert.rejects(m.load(old.key),stale);await m.close();assertNoEffects(f);
});

test('暂存核对 · 读取、保存及放弃失败分别映射为受控的 503，原始错误不外泄',async()=>{
  const f=owner(),m=f.service(),fault=()=>{throw Error('FAKE-PRIVATE-PATH');};
  f.onGet=fault;await assert.rejects(m.peek(),ioFailure('read'));f.onGet=null;
  f.onSet=fault;await assert.rejects(m.save([A]),ioFailure('write'));assert.equal(f.read(),undefined);
  f.onSet=null;const saved=await m.save([B]);f.onGet=fault;
  await assert.rejects(m.load(saved.key),ioFailure('read'));f.onGet=null;
  f.onSet=fault;await assert.rejects(m.clear(saved.key),ioFailure('write'));
  assert.deepEqual(await m.load(saved.key),{ids:[B]});assert.equal(f.writes.length,1);
  assert.deepEqual(f.read(),expected(saved,[B]));await m.close();assertNoEffects(f);
});

test('暂存核对 · 服务查找同步抛错和存储同步打开失败均不泄露底层路径',async()=>{
  const fault=()=>{throw Error('FAKE-PRIVATE-PATH');};
  for(const get of [fault,()=>({open:fault})]){
    const m=createReviewSelection({get},()=>start);
    await assert.rejects(m.peek(),ioFailure('read'));await m.close();
  }
});

test('暂存核对 · 异常时间与到期溢出不允许读、写或清空有效的旧选择',async()=>{
  const f=owner(),m=f.service(),info=await m.save([A]);
  const parse=f.spec.global.schema.parse;
  for(const t of [NaN,Infinity,-Infinity,0,-1,1.25,'1000',Number.MAX_SAFE_INTEGER-day+1,Number.MAX_SAFE_INTEGER]){
    f.time=t;await assert.rejects(m.load(info.key));await assert.rejects(m.clear(info.key));
    await assert.rejects(m.save([B]));assert.deepEqual(f.read(),expected(info,[A]));
    assert.throws(()=>parse(expected(info,[A],t)),error(409,'review/format'));
  }
  f.time=start;assert.deepEqual(await m.load(info.key),{ids:[A]});assert.equal(f.writes.length,1);
  await m.close();assertNoEffects(f);
});
