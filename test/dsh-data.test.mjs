// 合成 DSH 0.4 服务形态，绝不读取默认 DSH_HOME 或磁盘记录。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDshData } from '../suite/dsh-data.js';

const KW = '月白';
const text = value => ({type:'text', text:value});
const user = (value, kind = 'user') => ({type:'user/message', surfaceOp:'append',
  data:{source:{kind}, content:[text(value)]}});
const reply = value => ({type:'assistant/message', surfaceOp:'append',
  data:{message:{role:'assistant', source:{kind:'model'}, content:[text(value),{type:'reasoning',text:'隐含推理'}]}}});
const title = value => ({type:'session/title', data:{title:value}});
const call = name => ({type:'tool/call',data:{name,arguments:'{"mode":"测试参数"}'}});
const output = value => ({type:'tool/result',data:{message:{role:'tool',content:[text(value)]}}});
const frame = () => ({type:'compaction/summary', data:{summary:[text('压缩内容不等于用户输入')]}});
const target = 'D:/临时/sociology';

function harness() {
  const records = new Map(), calls = {list:0, stat:[], read:[], search:[], release:0, writes:0};
  const live = new Map(), agents = new Map(), active = new Set(), damaged = new Set();
  const workspaces = [
    {id:'parent',title:'主项目',defaultEnvironmentId:'ep',sessionIds:['title','prompt','prompt','reply']},
    {id:'child',title:'子项目',defaultEnvironmentId:'ec',sessionIds:['tag','call']},
    {id:'third',title:'三级项目',defaultEnvironmentId:'et',sessionIds:['tool','injected']},
    {id:'similar',title:'相似名',defaultEnvironmentId:'es',sessionIds:['near']},
  ];
  const paths = {ep:target,ec:'d:\\临时\\SOCIOLOGY\\fairagent-polarization',et:target + '/fairagent-polarization/deep',es:target + '-extra'};
  const meta = {sections:[{id:'research',name:'论文'}],sessions:{
    tag:{tags:['笔记',KW,'笔记'],sectionId:'research'}, prompt:{tags:['笔记'],sectionId:'research'},
  }};
  function add(id, events, header = {}) {
    records.set(id, {
      header:{id, agentPreset:'base', createdAt:records.size * 20 + 1, cwd:target, ...header},
      revision:'revision-1',
      events: events.map((event,seq) => ({...event,seq,time:100 + seq})),
    });
  }
  add('title',[title('测量' + KW)]);
  add('prompt',[title('回复前'), user(KW + '的问题'), reply('回答')], {cwd:'D:/工作树/脱离主目录'});
  add('reply',[title('回答标题'),reply('答复' + KW)]);
  add('tag',[title('档案')]);
  add('call',[call('工具名' + KW)]);
  add('tool',[frame(),output('a'.repeat(6000) + KW)]);
  add('injected',[user(KW + '系统通知','model-selection'), user('项目提示','working-directory'),
    {type:'system/reminder',data:{message:{role:'user',content:[text(KW)]}}}, {type:'other',data:{message:{role:'user',content:[text(KW)]}}}]);
  add('near',[user(KW)],{cwd:target + '/fairagent-polarization'});
  add('detached',[user('未分配')]);
  add('detached-archive',[title('归档散项')]);
  add('side',[user('侧对话')],{origin:'side',parentSession:'prompt'});
  add('childagent',[user('子代理')],{origin:'subagent',parentSession:'prompt'});
  const snapshot = record => record ? {header:record.header,revision:record.revision} : undefined;
  const observeSession = async (id, options) => {
    assert.equal(options.projectionMode, 'none');
    calls.read.push(id);
    const row = live.get(id) || records.get(id);
    if (damaged.has(id)) throw new Error('synthetic read error');
    return {header:row.header,events:row.events,revision:row.revision,[Symbol.dispose]() {calls.release++;}};
  };
  const write = () => { calls.writes++; throw new Error('unexpected mutation'); };
  const services = {
    workspaceRegistry:{list:()=>workspaces, archivedSessionIds:['prompt','tag','detached-archive'],pinnedSessionIds:['title'],
      environments:{mainDirectory:id => paths[id]},archiveSession:write,unarchiveSession:write,deleteSession:write},
    sessionPersistence:{list:async()=>{++calls.list; return [...records.values()].map(snapshot);},
      stat:async id=>{calls.stat.push(id);return snapshot(records.get(id));}, open:write,create:write},
    sessionQuery:{observeSession},
    sessionSearch:{capabilities:()=>({enabled:true,indexedFields:['title','prompt','response','tool-call','thinking'],maxLimit:2}),
      search:async request=>{
        calls.search.push(structuredClone(request));
        return {complete:false,hasMore:false,items:[
          {sessionId:'near',match:{field:'prompt'}}, {sessionId:'prompt',match:{field:'prompt'}},
          {sessionId:'injected',match:{field:'thinking'}}]};
      }},
    sessions:{get:id=>live.get(id), list:()=>[...live.values()], flush:write,create:write},
    agents:{get:id=>agents.get(id),start:write},
  };
  const ctx = {get:name=>services[name],waterfall:async (type,{sessionId}) => {
    assert.equal(type,'workspace/session-activity');
    return active.has(sessionId) ? [{kind:'job'}] : [];
  }};
  return {data:createDshData(ctx,{getMeta:async()=>meta}),records,services,ctx,calls,live,agents,active,damaged,workspaces,meta,add};
}

test('检索先限制工作区归属，排除相似前缀和 cwd 假阳性，默认只查四字段', async () => {
  const {data,calls} = harness();
  const out = await data.list({projectId:'parent', query:KW});
  assert.equal(out.total,4);
  assert.equal(calls.list,0);
  assert.equal(calls.search.length,4);
  assert.ok(calls.search.every(s=>s.limit <= 2 && !s.scope));
  assert.deepEqual(calls.search.flatMap(s=>s.includeSessionIds),['title','prompt','reply','tag','call','tool','injected']);
  for (const request of calls.search) assert.deepEqual(request.fields,['title','prompt','response']);
  assert.equal(calls.read.includes('near'),false);
  const byId = Object.fromEntries(out.sessions.map(row=>[row.id,row]));
  for (const [id,field] of Object.entries({title:'title',prompt:'user',reply:'assistant',tag:'tags'})) {
    assert.equal(byId[id].matchedFields[field],true);
    assert.ok(byId[id].snippet.includes(KW));
    assert.equal(byId[id].matchedFields.tool,false);
  }
  assert.equal(byId.prompt.workingDirectory,'D:/工作树/脱离主目录');
  assert.deepEqual(byId.tag.tags,['笔记',KW]);
  assert.equal(out.coverage.indexComplete,false);
  assert.equal(out.coverage.indexMatches,1);
  assert.equal(out.coverage.partial,false);
  assert.equal(calls.release,calls.read.length);
  assert.equal(calls.writes,0);
});

test('工具显式选择才检索工具名、参数和嵌套结果，宿主少字段、限字节和未就绪由日志补全', async () => {
  const {data,services,calls} = harness();
  const result = await data.list({projectId:'parent', query:KW, includeTools:true});
  assert.equal(result.total,6);
  assert.deepEqual(result.sessions.filter(s=>s.matchedFields.tool).map(s=>s.id).sort(),['call','tool']);
  assert.ok(result.sessions.find(s=>s.id==='tool').snippet.includes(KW));
  assert.deepEqual(result.coverage.missingFields,['tool-result']);
  assert.ok(calls.search.every(s=>s.fields.includes('tool-call') && !s.fields.includes('thinking')));
  services.sessionSearch.search=async()=>{throw new Error('index offline');};
  assert.equal((await data.list({query:'测试参数', includeTools:true})).total,1);
  assert.equal((await data.list({query:'测试参数'})).total,0);
  delete services.sessionSearch;
  assert.equal((await data.list({query:'隐含推理',includeTools:true})).total,0);
  assert.equal((await data.list({query:'项目提示',includeTools:true})).total,0);
  assert.equal(calls.writes,0);
});

test('归档、未归档、父级直属、标签和分区、无归属会话、定位分页与置顶', async () => {
  const {data} = harness();
  const all = await data.list();
  assert.equal(all.sessions[0].id,'title');
  assert.equal(all.total,10);
  assert.ok(all.sessions.some(s=>s.id==='detached' && !s.projectId));
  assert.ok(all.sessions.every(s=>s.id!=='side' && s.id!=='childagent'));
  assert.deepEqual(all.workspaces[0],{id:'parent', title:'主项目', path:target});
  assert.equal((await data.list({view:'archived'})).total,3);
  assert.equal((await data.list({view:'active'})).total,7);
  assert.equal((await data.list({projectId:'parent',includeDescendants:false})).total,3);
  assert.equal((await data.list({projectId:'child'})).total,4);
  assert.equal((await data.list({sectionId:'research',tags:[KW]})).sessions[0].id,'tag');
  const page = await data.list({limit:3,focusId:all.sessions[4].id});
  assert.equal(page.offset,3);
  assert.equal(page.next,6);
  assert.equal(page.sessions[1].id,all.sessions[4].id);
  assert.equal((await data.list({offset:9, limit:3})).next,null);
  await assert.rejects(data.list({view:'other'}), {code:'list/invalid-view'});
});

test('归档只读预览跨过压缩帧和工具页，保留图片原始 seq 和内容序号，连续翻页无重复', async () => {
  const {data,add,calls,services} = harness();
  const pic = user('归档图片');
  pic.data.content.push({type:'image',attachment:{secret:'绝不返回存储引用'}});
  const events = [...Array.from({length:205},frame),pic];
  for(let i=0;i<110;i++) events.push(user('问题'+i),frame(),reply('回答'+i));
  add('prompt',events);
  const first = await data.preview('prompt',0), second = await data.preview('prompt',first.next);
  const third = await data.preview('prompt',second.next);
  assert.equal(first.archived,true);
  assert.equal(first.messages.length,100);
  assert.deepEqual(first.messages[0],{seq:205,role:'user',text:'归档图片',attachments:[{type:'image',index:1}]});
  assert.equal(third.next,null);
  const messages = [...first.messages,...second.messages,...third.messages];
  assert.equal(messages.length,221);
  assert.equal(new Set(messages.map(m=>m.seq)).size,221);
  assert.equal(messages.at(-1).text,'回答109');
  const empty = await data.preview('tool',0);
  assert.equal(empty.messages.length,0);
  assert.equal(empty.eventCount,2);
  assert.match(empty.message,/其他记录/);
  assert.equal(calls.writes,0);
  assert.equal(calls.release,4);
  assert.ok(services.workspaceRegistry.archivedSessionIds.includes('prompt'));
});

test('八项复制均本地，用户提问不混入通知、注入、工具、重复投影、推理或未识别事件', async () => {
  const {data,add,records,calls} = harness();
  add('prompt',[title('原文'),user('本人提问'),reply('第一轮'),...records.get('injected').events,
    output('工具回执'), user('本人追问'),user('内部快照','runtime-context'),
    {...user('不能看到的替换记录'),surfaceOp:{replace:{}}},reply('最终答复')]);
  const out = await data.copy('prompt');
  assert.equal(Object.keys(out).length,8);
  assert.equal(out.title,'原文');
  assert.equal(out.sessionId,'prompt');
  assert.equal(out.workingDirectory,target);
  assert.deepEqual(out.allUserQuestions,['本人提问','本人追问']);
  assert.deepEqual(out.lastRound.map(r=>r.text),['本人追问','最终答复']);
  assert.equal(out.allVisibleConversation.length,4);
  assert.doesNotMatch(out.markdown,/系统|隐含|工具|内部|项目|替换|月白/);
  assert.equal(calls.writes,0);
});

test('刚修改的模型与 Agent 预设、目录以真实事件为准，历史请求不覆盖待用模型', async () => {
  const {data,add,calls,active} = harness();
  const events = [
    title('前标题'),
    {type:'model/selection',data:{provider:'p',model:'new',reasoningEffort:'high'}},
    {type:'request/header',data:{header:{config:{provider:'p',model:'old'}}}},
    {type:'agent-preset/selected',data:{agentPreset:'writer'}},
    {type:'workspace-root/change',data:{cwd:'D:/other'}},
    {type:'working-directory/change',data:{cwd:'D:/ignore-old'}},
    title('最后标题'),
  ];
  add('prompt',events);
  active.add('prompt');
  const rec = await data.sourceFor('prompt');
  assert.equal(rec.projectId,'parent');
  assert.equal(rec.model,'new');
  assert.equal(rec.modelProvider,'p');
  assert.equal(rec.reasoningEffort,'high');
  assert.equal(rec.agentPreset,'writer');
  assert.equal(rec.title,'最后标题');
  assert.equal(rec.workingDirectory,'D:/other');
  assert.equal(rec.live,false);
  assert.equal(rec.running,true);
  const out = await data.copy('prompt');
  assert.equal(out.workingDirectory,'D:/other');
  assert.equal(calls.writes,0);
});

test('live 会话优先读取实时模型、目录与预设，冷读不可污染已有 Agent', async () => {
  const {data,services,agents,live,calls,records} = harness();
  const session = {...records.get('prompt'), id:'prompt'};
  live.set('prompt',session);
  agents.set('prompt',{status:'running', session, model:{current:()=>({model:'live-model',provider:'live-p'})}});
  services.agentPresets={presetForSession:session => session.id==='prompt'?'real-agent':null};
  services.workingDirectory={get:session => session.id==='prompt'?'D:/live':null};
  const row = await data.sourceFor('prompt');
  assert.equal(row.live,true);
  assert.equal(row.running,true);
  assert.equal(row.agentPreset,'real-agent');
  assert.equal(row.model,'live-model');
  assert.equal(row.workingDirectory,'D:/live');
  assert.equal(calls.stat.length,0);
  assert.equal(calls.writes,0);
});

test('损坏、缺失和读取期间消失分别报告，其他命中仍可阅读，拷贝失败不伪造空对话', async () => {
  const {data,records,damaged,services} = harness();
  records.delete('prompt');
  damaged.add('title');
  const partial = await data.list({projectId:'parent'});
  const byId = Object.fromEntries(partial.sessions.map(row=>[row.id,row]));
  assert.equal(byId.prompt.missing,true);
  assert.equal(byId.title.readFailed,true);
  assert.equal(byId.title.running,null);
  assert.equal(partial.coverage.partial,true);
  assert.equal(partial.coverage.failed,2);
  assert.equal((await data.list({projectId:'parent',query:KW})).total,2);
  await assert.rejects(data.copy('title'),/读取失败/);
  assert.equal((await data.preview('title')).readFailed,true);
  assert.equal((await data.preview('prompt')).missing,true);
  services.sessionQuery.observeSession=async()=>{throw Object.assign(new Error('gone'),{code:'SESSION_QUERY_SESSION_NOT_FOUND'});};
  assert.equal((await data.preview('reply')).missing,true);
});

test('会话查询服务缺失回退只读句柄，成功和抛错都关闭，拒绝路径与错误 ID', async () => {
  const {data,services,records,calls} = harness();
  delete services.sessionQuery;
  const opens = [],closes=[];
  services.sessionPersistence.open=async(id,mode)=>{
    opens.push([id,mode]);
    return {
      header:records.get(id).header,
      read:async(offset,length)=>{
        assert.equal(offset,0);
        assert.ok(length>100);
        if(id==='reply') throw new Error('broken frame');
        return {events:records.get(id).events};
      },
      close:async()=>{closes.push(id);},
    };
  };
  assert.equal((await data.preview('prompt')).messages[0].text,KW+'的问题');
  assert.equal((await data.preview('reply')).readFailed,true);
  assert.deepEqual(opens,[['prompt','read'],['reply','read']]);
  assert.deepEqual(closes,['prompt','reply']);
  await assert.rejects(data.preview('../config'),{code:'session/invalid-id'});
  await assert.rejects(data.preview('prompt',-1),{code:'request/offset'});
  assert.equal(calls.writes,0);
});

test('预览取消释放读租约，取消不会被降级为空数据，完整索引完成标识可见', async () => {
  const {data,calls,services} = harness();
  const ac = new AbortController();
  services.sessionSearch.search=async()=>({items:[],complete:true,hasMore:false});
  const result = await data.list({query:KW,projectId:'parent'});
  assert.equal(result.coverage.indexComplete,true);
  assert.equal(result.total,4);
  const original = services.sessionQuery.observeSession;
  services.sessionQuery.observeSession=async(id,options)=>{
    const lease = await original(id,options);
    ac.abort();
    return lease;
  };
  await assert.rejects(data.preview('prompt',0,ac.signal),{name:'AbortError'});
  assert.equal(calls.release,calls.read.length);
  await assert.rejects(data.list({},ac.signal),{name:'AbortError'});
});

test('可选模型服务未配置时仍可读取正文，活动检查失败只报告未知', async () => {
  const {ctx,data,agents,live,records} = harness();
  const session = {...records.get('prompt'),id:'prompt'};
  live.set('prompt',session);
  agents.set('prompt',{session,status:'idle',model:{current(){throw new Error('provider offline');}}});
  ctx.waterfall = async()=>{throw new Error('provider unavailable');};
  const row = await data.sourceFor('prompt');
  assert.equal(row.readFailed,false);
  assert.equal(row.running,null);
  assert.equal(row.model,null);
  assert.deepEqual((await data.copy('prompt')).allUserQuestions,[KW+'的问题']);
});

test('宿主投影缓存能加快列表，冷缓存不得覆盖预览和复制的最新事实', async () => {
  const {data,services,calls} = harness();
  services.sessionProjections={getProjectionsFromCache:()=>({values:{
    title:'缓存标题',workingDirectory:'D:/缓存',agentPreset:'base',modelSelection:{next:{model:'cached',provider:'mock'}},
    sessionListMetadata:{lastPromptAt:60},
  }})};
  const all = await data.list({projectId:'parent'});
  assert.equal(all.sessions[0].model,'cached');
  assert.equal(calls.read.length,0);
  const out = await data.copy('prompt');
  assert.equal(out.title,'回复前');
  assert.equal(out.workingDirectory,'D:/工作树/脱离主目录');
  assert.ok(calls.read.includes('prompt'));
});
