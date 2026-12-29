import test from 'node:test';
import assert from 'node:assert/strict';
import {createDshClassification} from '../suite/dsh-classify.js';

const sections = [
  {id:'first',name:'第一分区',collapsed:false}, {id:'second',name:'第二分区',collapsed:false},
];
const initial = () => ({sections:structuredClone(sections),sessions:{a:{sectionId:'first',tags:['青石桥']}},collapsed:[]});
function fixture(options={}) {
  let meta=initial(), tail=Promise.resolve(), writes=0;
  const projects=['one','two'];
  const rows={
    a:{id:'a',projectId:'one',workingDirectory:'lab/one',archived:false,live:true,running:true},
    b:{id:'b',projectId:'two',workingDirectory:'lab/two',archived:true,live:false,running:false},
  };
  const ctx={get:key=>{
    assert.equal(key,'workspaceRegistry','不得请求任何会话写服务');
    return {list:()=>projects.map(id=>({id}))};
  }};
  const getMeta=async()=>structuredClone(meta);
  async function updateMeta(change) {
    const result=tail.then(async()=>{
      await options.before?.({projects,rows,meta});
      const edited=await change(structuredClone(meta));
      if (options.fail) throw new Error('storage failed');
      if (options.drop) return getMeta();
      meta=structuredClone(edited);writes++;
      return getMeta();
    });
    tail=result.catch(()=>{});
    return result;
  }
  const sourceFor=async id=>{
    await options.read?.(id);
    return Object.hasOwn(rows,id) ? {...rows[id]} : {id,missing:true};
  };
  const service=()=>createDshClassification(ctx,{getMeta,updateMeta,sourceFor});
  return {projects,rows,getMeta,service,...service(),state:()=>meta,writes:()=>writes};
}

const assign=(ids,sectionId)=>({op:'assign',sectionId,ids});
const tags=(ids,mode,tags)=>({op:'tags',ids,mode,tags});
const conflict=e=>e.code==='classify/conflict' && e.status===409;

test('分类 · 新建、折叠、改名、重排和移除分区，保留标签与项目目录',async()=>{
  const f=fixture();
  const before=structuredClone(f.rows);
  const {id}=await f.classify({op:'create',name:'  田野笔记 '});
  assert.ok(id);
  await f.classify({op:'reorder',id,index:0});
  await f.classify({op:'collapse',id,collapsed:true});
  await f.classify({op:'rename',id,name:'校对'});
  const result=await f.classify(assign(['a','b','a'],id));
  assert.deepEqual(result.changedIds,['a','b']);
  assert.deepEqual(result.sections[0],{id,name:'校对',collapsed:true});
  const next=f.service();
  assert.deepEqual(f.state().sessions,{a:{sectionId:id,tags:['青石桥']},b:{sectionId:id,tags:[]}});
  assert.deepEqual((await next.classify(assign(['a'],id))).changedIds,[]);
  assert.deepEqual((await next.classify({op:'remove',id})).changedIds,['a','b']);
  assert.deepEqual(f.state().sessions,{a:{sectionId:null,tags:['青石桥']}});
  assert.deepEqual(f.state().sections,sections);
  assert.deepEqual(f.rows,before);
});

test('分类 · 通过 null 或空串移出单分区，不动其他条目',async()=>{
  const f=fixture();
  await f.classify(assign(['a','b'],'second'));
  await f.classify(assign(['a'],null));
  assert.deepEqual(f.state().sessions,{a:{sectionId:null,tags:['青石桥']},b:{sectionId:'second',tags:[]}});
  await f.classify(assign(['b'],''));
  assert.equal(f.state().sessions.b,undefined);
});

test('分类 · 仅折叠注册项目，重复操作去重，取消后保留其他折叠项',async()=>{
  const f=fixture();
  for (const id of ['one','two','one']) await f.classify({op:'workspaceCollapse',id,collapsed:true});
  assert.deepEqual(f.state().collapsed,['one','two']);
  await f.classify({op:'workspaceCollapse',id:'one',collapsed:false});
  assert.deepEqual(f.state().collapsed,['two']);
  await assert.rejects(f.classify({op:'workspaceCollapse',id:'unregistered',collapsed:true}),{code:'classify/workspace-missing'});
});

test('分类 · 多标签支持替换、追加、移除和清空。批量默认保留已有标签',async()=>{
  const f=fixture();
  await f.classify({op:'tags',ids:['a','b'],tags:['  访谈 ','访谈','e\u0301','é']});
  assert.deepEqual(f.state().sessions.a.tags,['青石桥','访谈','é']);
  assert.deepEqual(f.state().sessions.b.tags,['访谈','é']);
  await f.classify(tags(['a'],'remove',['访谈','不存在']));
  assert.deepEqual(f.state().sessions.a.tags,['青石桥','é']);
  await f.classify({op:'tags',ids:['b'],tags:['新标签']});
  assert.deepEqual(f.state().sessions.b.tags,['新标签']);
  await f.classify(tags(['a','b'],'replace',[]));
  assert.deepEqual(f.state().sessions,{a:{sectionId:'first',tags:[]}});
});

for (const [label,req] of [
  ['非对象',null],['未知操作',{op:'unknown'}],['继承名',{op:'toString'}],
  ['对象参数',assign([{id:'a'}],'first')],['空记录',assign([],'first')],
  ['路径作为 ID',assign(['..'],'first')],['对象原型',assign(['__proto__'],'first')],
  ['保留键',assign(['constructor'],'first')],['缺少目标',{op:'assign',ids:['a']}],
  ['未知参数',{...assign(['a'],null),workingDirectory:'evil'}],
  ['附加归属',{...tags(['a'],'add',['x']),projectId:'two'}],
  ['附加原型',JSON.parse('{"op":"create","name":"测试","__proto__":{"polluted":true}}')],
  ['混合命令',{op:'rename',id:'first',name:'a',collapsed:false}],
  ['过长标签',tags(['a'],'add',['字'.repeat(65)])],['空标签',tags(['a'],'replace',[' '])],
  ['标签格式错误',tags(['a'],'remove',null)],['未知标签模式',tags(['a'],'unknown',['x'])],
  ['空标签数组追加',tags(['a'],'add',[])],['空白分区',{op:'create',name:'   '}],
  ['过长分区',{op:'create',name:'x'.repeat(65)}],['非法换行',{op:'create',name:'a\nb'}],
  ['非法排序',{op:'reorder',id:'first',index:-1}],['越界排序',{op:'reorder',id:'first',index:2}],
  ['非法折叠',{op:'collapse',id:'second',collapsed:1}],['错误目标',assign(['a'],'missing')],
  ['重名创建',{op:'create',name:'  第一分区 '}],['改为重名',{op:'rename',id:'first',name:'第二分区'}],
]) test('分类 · 拒绝'+label,async()=>{
  const f=fixture();
  await assert.rejects(f.classify(req),e=>e.status>=400 && e.status<500);
  assert.deepEqual(f.state(),initial());
  assert.equal(f.writes(),0);
  assert.equal({}.polluted,undefined);
});

for (const [label,change] of [
  ['目标已消失',f=>delete f.rows.b],
  ['读回其他行',f=>f.rows.b.id='c'],
  ['目标损坏',f=>f.rows.b.readFailed=true],
  ['项目已改变',f=>f.rows.b.projectId='one'],
  ['目录已改变',f=>f.rows.b.workingDirectory='lab/moved'],
  ['归档状态变化',f=>f.rows.b.archived=false],
  ['身份已替换',f=>f.rows.b.createdAt=123],
]) test('分类 · 写入前'+label+'则整批无变化',async()=>{
  const f=fixture({before:change});
  await assert.rejects(f.classify(assign(['a','b'],'second')),e=>e.status===409);
  assert.deepEqual(f.state(),initial());
  assert.equal(f.writes(),0);
});

for (const [label,damage] of [
  ['分区重名',m=>m.sections[0].name='第二分区'],
  ['分区 ID 重复',m=>m.sections[1].id='first'],
  ['缺少折叠状态',m=>delete m.sections[0].collapsed],
  ['会话非法分区',m=>m.sessions.a.sectionId='old'],
  ['会话标签格式错误',m=>m.sessions.a.tags='x'],
  ['未知会话键',m=>m.sessions.a.cwd='lab/bad'],
  ['新增未识别元数据',m=>m.extra=true],
]) test('分类 · '+label+'时停止写入并保留原记录',async()=>{
  const f=fixture();
  damage(f.state());
  const copy=structuredClone(f.state());
  await assert.rejects(f.classify(assign(['a'],null)),{code:'classify/format'});
  assert.deepEqual(f.state(),copy);
  assert.equal(f.writes(),0);
});

test('分类 · 目标项目在排队时被移除',async()=>{
  const f=fixture({before:({projects})=>projects.pop()});
  await assert.rejects(f.classify({op:'workspaceCollapse',id:'two',collapsed:true}),{code:'classify/workspace-missing'});
  assert.deepEqual(f.state().collapsed,[]);
  assert.equal(f.writes(),0);
});

test('分类 · 两个实例并发移动同一会话，拒绝过期请求覆盖新分区',async()=>{
  const f=fixture(), second=f.service();
  const results=await Promise.allSettled([
    f.classify(assign(['a'],'second')),second.classify(assign(['a'],null)),
  ]);
  assert.equal(results[0].status,'fulfilled');
  assert.equal(results[1].status,'rejected');
  assert.ok(conflict(results[1].reason));
  assert.equal(f.state().sessions.a.sectionId,'second');
  assert.equal(f.writes(),1);
});

test('分类 · 并发新增标签与分区移动各自只更新目标字段',async()=>{
  const f=fixture(),other=f.service();
  await Promise.all([
    f.classify(tags(['a'],'add',['甲'])),
    other.classify(assign(['a'],'second')),
    f.classify(tags(['a'],'add',['乙'])),
  ]);
  assert.deepEqual(f.state().sessions.a,{sectionId:'second',tags:['青石桥','甲','乙']});
});

test('分类 · 已变化的整组标签不能被过期替换覆盖',async()=>{
  const f=fixture({before:({meta})=>meta.sessions.a.tags.push('他处新增')});
  await assert.rejects(f.classify(tags(['a'],'replace',['我的标签'])),conflict);
  assert.deepEqual(f.state().sessions.a.tags,['青石桥','他处新增']);
  assert.equal(f.writes(),0);
});

test('分类 · 过期的改名、移除和重排不覆盖新数据',async()=>{
  const f=fixture({before:({meta})=>meta.sections[0].name='他处改名'});
  await assert.rejects(f.classify({op:'rename',id:'first',name:'我的修改'}),conflict);
  const renamed=fixture({before:({meta})=>meta.sections[0].name='重命名后待确认'});
  await assert.rejects(renamed.classify({op:'remove',id:'first'}),conflict);
  assert.equal(renamed.writes(),0);
  const g=fixture({before:({meta})=>meta.sessions.b={sectionId:'first',tags:[]}});
  await assert.rejects(g.classify({op:'remove',id:'first'}),conflict);
  assert.equal(g.state().sessions.b.sectionId,'first');
  const h=fixture({before:({meta})=>meta.sections.reverse()});
  await assert.rejects(h.classify({op:'reorder',id:'first',index:1}),conflict);
  assert.equal(f.writes()+g.writes()+h.writes(),0);
});

test('分类 · 取消、无法读取、存储异常和未持久化均不能报告成功',async()=>{
  const controller=new AbortController();
  const f=fixture({before:()=>controller.abort()});
  await assert.rejects(f.classify(assign(['a'],null),controller.signal),{code:'classify/cancelled'});
  const g=fixture({read:()=>{throw new Error('bad source');}});
  await assert.rejects(g.classify(assign(['a'],null)),{code:'classify/read-failed'});
  const h=fixture({fail:true});
  await assert.rejects(h.classify(assign(['a'],null)),/storage failed/);
  const i=fixture({drop:true});
  await assert.rejects(i.classify(assign(['a'],null)),{code:'classify/unverified'});
  assert.equal(f.writes()+g.writes()+h.writes()+i.writes(),0);
});
