import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { checkWindowScript, createDshWindows, windowTranscript, windowAppearance, windowCatalog, windowChoices } from '../suite/dsh-window.js';

const front=await readFile(new URL('../lib/suite-window.js',import.meta.url),'utf8');
const message=text=>({type:'user/message',data:{role:'user',source:{kind:'user'},content:[{type:'text',text}]}});

test('只有正式 Desktop 入口能够打开或同步，即使模拟普通 Web owner 也不读取目标',async()=>{
  let touched=0;
  const service=createDshWindows({}, {sourceFor(){touched++;}});
  for (const attempt of [()=>service.open('fake',{}),()=>service.sync({key:'fake'})]) {
    await assert.rejects(attempt,e=>['windows/desktop','windows/platform'].includes(e.code));
  }
  assert.throws(()=>service.watch({items:[]}),e=>['windows/desktop','windows/platform'].includes(e.code));
  service.dispose();service.dispose();
  assert.equal(touched,0);
});
test('组件随附版本、编码和独立错误提示',async()=>{
  await checkWindowScript();
  const parent=await realpath(tmpdir());
  const tmp=await mkdtemp(join(parent,'lm-window-test-'));
  try {
    const path=join(tmp,'dsh-window.js');
    const source=await readFile(new URL('../suite/dsh-window.js',import.meta.url),'utf8');
    await writeFile(path,source.replace("'./window-layout.js'",JSON.stringify(new URL('../suite/window-layout.js',import.meta.url).href))
      .replace("'./window-watch.js'",JSON.stringify(new URL('../suite/window-watch.js',import.meta.url).href))
      .replace("'./model.js'",JSON.stringify(new URL('../suite/model.js',import.meta.url).href))
      .replace("'../lib/media.js'",JSON.stringify(new URL('../lib/media.js',import.meta.url).href))
      .replace("'./copy.js'",JSON.stringify(new URL('../suite/copy.js',import.meta.url).href)));
    await writeFile(join(tmp,'package.json'),'{"type":"module"}');
    const service=await import(pathToFileURL(path));
    await assert.rejects(service.checkWindowScript(),{code:'windows/missing'});
    await writeFile(join(tmp,'dsh-window.ps1'),'\ufeff# Lumina Native Window/99\n');
    await assert.rejects(service.checkWindowScript(),{code:'windows/version'});
    await writeFile(join(tmp,'dsh-window.ps1'),'# Lumina Native Window/1\n');
    await assert.rejects(service.checkWindowScript(),{code:'windows/version'});
  } finally {
    assert.equal(await realpath(tmp),tmp);
    await rm(tmp,{recursive:true});
  }
});
test('历史页连续、超长消息明确截断，隐藏内部事件和审批内容',()=>{
  const events=Array.from({length:46},(_,i)=>message('题目 '+i));
  events.push({type:'approval/asked',data:{id:'one',reason:'hidden-approval-data'}});
  events.push({type:'approval/asked',data:{id:'two'}});
  events.push({type:'approval/decided',data:{id:'one'}});
  events.push({type:'tool/result',data:{text:'hidden-tool-data'}});
  events.push({type:'user/message',data:{role:'user',source:{kind:'reminder'},content:[{type:'text',text:'hidden-system-text'}]}});
  const newest=windowTranscript(events);
  assert.equal(newest.pending,1);
  assert.equal(newest.earlier,6);
  assert.match(newest.body,/题目 45$/);
  assert.doesNotMatch(newest.body,/hidden/);
  const earlier=windowTranscript(events,newest.earlier);
  assert.match(earlier.body,/题目 0/);
  assert.doesNotMatch(earlier.body,/题目 6/);
  assert.equal(earlier.earlier,0);
  assert.equal(earlier.history,true);
  events.push({type:'turn/end',data:{}});
  assert.equal(windowTranscript(events).pending,0);
  assert.match(windowTranscript([message('文'.repeat(17000))]).body,/长消息已截断/);
});
function desktop(active=true) {
  const window={dshDesktop:{protocolVersion:1,fileActions:{}}};
  window.top=window;
  const sandbox={window,navigator:{userActivation:{isActive:active}},location:{protocol:'dsh-app:',hostname:'app'},
    AbortSignal,AbortController,setTimeout,clearTimeout};
  const calls=[];
  const create=vm.runInNewContext(front+'\ncreateLuminaWindows',sandbox);
  const client=create({}, {call:async(op,args)=>{
    calls.push({op,args});
    return op==='windowOpen'?{sessionId:args.id,key:'synthetic'}:{closed:true};
  }});
  return {client,calls,sandbox};
}
test('网页、内嵌框架、无明确点击均不能启动，分叉票据只能使用一次',async()=>{
  const {client,calls,sandbox}=desktop(false);
  await assert.rejects(()=>client.open('a'),/点击/);
  sandbox.navigator.userActivation.isActive=true;
  sandbox.location.protocol='https:';
  await assert.rejects(()=>client.open('a'),/桌面应用/);
  sandbox.location.protocol='dsh-app:';
  sandbox.window.top={};
  await assert.rejects(()=>client.open('a'),/桌面应用/);
  assert.deepEqual(calls,[]);
  sandbox.window.top=sandbox.window;
  const ticket=client.intent();
  sandbox.navigator.userActivation.isActive=false;
  await client.open('a',ticket);
  await assert.rejects(()=>client.open('b',ticket),/过期/);
  await assert.rejects(()=>client.open('b',{until:Date.now()+2000}),/过期/);
  assert.deepEqual(calls.map(c=>c.op),['windowOpen','windowSync']);
  assert.equal(calls[0].args.id,'a');
  client.dispose();
});
test('主窗只提交一次，失败时释放会话引用，不重发不代替审批', {timeout:3000},async()=>{
  const {sandbox}=desktop();
  const create=vm.runInNewContext(front+'\ncreateLuminaWindows',sandbox);
  const submitted=[],closed=[],acks=[];
  const queue=[
    {kind:'send',id:'s1',requestId:'r1',text:'会话甲'},
    {kind:'send',id:'s1',requestId:'r1',text:'重复反馈'},
    {kind:'send',id:'s2',requestId:'r2',text:'会话乙'},
    {kind:'approve',id:'s2',requestId:'r3'},
    {kind:'create',id:'s2',requestId:'r4',projectId:'p1'},
  ];
  const gate=Promise.withResolvers();
  const client=create({get:()=>({
    retain(id){
      return {ready:Promise.resolve({sessionId:id,session:{prompt:async(content,mode,signal,requestId)=>{
        submitted.push([id,content[0].text,mode,requestId]);
        if (id==='s2') throw Error('response lost');
        return {ok:true,value:{accepted:true}};
      }}}),release:()=>closed.push(id)};
    },
    async create({workspaceId}) { return workspaceId==='p1'?'new-session':null; },
  })},{report(){},call:async(op,args)=>{
    if(op==='windowOpen')return {key:'fixture',sessionId:'s1'};
    if(args.ack)acks.push(args.ack);
    if(!queue.length){gate.resolve();return {closed:true};}
    return {command:queue.shift()};
  }});
  await client.open('s1');
  await gate.promise;
  assert.deepEqual(submitted,[['s1','会话甲','queue','r1'],['s2','会话乙','queue','r2']]);
  assert.deepEqual(closed,['s1','s2']);
  assert.deepEqual(acks.map(a=>a.ok),[true,false,false,false,true]);
  assert.equal(acks[4].sessionId,'new-session');
  client.dispose();
});

test('工作区不接收任意资源路径或模型凭据，脚本附带版本和依赖校验',async()=>{
  const value=windowAppearance({theme:'bad',skin:true,wall:'https://example.invalid/path',opacity:-900,
    canOpen:'false',modelProvider:{apiKey:'no'},rawSource:'private',style:'url(file://private)'});
  assert.deepEqual(value.defaults,{outfit:'everyday',sceneChoice:'auto'});
  assert.deepEqual(windowAppearance({defaults:{outfit:'field',sceneChoice:'wall-orbit',noise:'x'}}).defaults,
    {outfit:'field',sceneChoice:'wall-orbit'});
  assert.deepEqual(windowAppearance({defaults:{outfit:'inherit',sceneChoice:'inherit'}}).defaults,
    {outfit:'everyday',sceneChoice:'auto'});
  assert.equal(value.wall,'none');assert.equal(value.canOpen,false);
  assert.equal(value.opacity,12);assert.equal(value.theme,'dark');
  assert.doesNotMatch(JSON.stringify(value),/example|private|modelProvider|apiKey|style/);
  assert.equal(windowAppearance({theme:'light',skin:false,wall:'wall-orbit'}).wall,'none');
  assert.equal(windowAppearance({skin:true,wall:'wall-orbit'}).wall,'wall-orbit');
  if(process.arch==='x64')assert.match(await checkWindowScript('workspace'),/dsh-webview\.ps1$/);
  const ui=await readFile(new URL('../assets/workspace.js',import.meta.url),'utf8');
  assert.doesNotMatch(ui,/innerHTML|eval\(|new Function|localStorage|sessionStorage|fetch\(|WebSocket\(|XMLHttpRequest/);
  const html=await readFile(new URL('../assets/workspace.html',import.meta.url),'utf8');
  assert.ok(html.includes("script-src 'self';")&&html.includes("connect-src 'none';"));
});
test('工作区结构化消息保留可见文字、当前轮次和非敏感状态，隐藏审批参数与内部输入',()=>{
  const hidden={type:'user/message',data:{role:'user',source:{kind:'reminder'},content:[{type:'text',text:'secret-reminder'}]}};
  const events=[
    {type:'turn/start',seq:0},message('甲'),hidden,{type:'turn/end',data:{reason:{kind:'completed'}}},
    {type:'turn/start',seq:72},message('乙'),
    {type:'approval/asked',data:{id:'k',description:'secret-arguments'}},
    {type:'tool/result',data:{text:'secret-tool'}},
  ];
  const state=windowTranscript(events,null,true);
  assert.equal(state.activeTurn,72);assert.equal(state.pending,1);
  assert.deepEqual(state.messages.map(x=>x.text),['甲','乙']);
  assert.equal(state.activity.at(-1).label,'请求审批');
  assert.equal(state.body,undefined);assert.doesNotMatch(JSON.stringify(state),/secret/);
  events.push({type:'approval/decided',data:{id:'k'}});
  assert.equal(windowTranscript(events,null,true).pending,0);
  events.push({type:'turn/end',data:{reason:{kind:'cancelled'}}});
  assert.equal(windowTranscript(events,null,true).activeTurn,null);
  assert.equal(windowTranscript(events,null,true).activity.at(-1).label,'任务已停止');
});

test('独立工作区只传递最近注册祖先、分区和标签，过滤子代理与路径',()=>{
  const projects=[
    {id:'r',title:'项目',path:'D:\\parent\\Root\\'},
    {id:'s',title:'子项',path:'d:/PARENT/ROOT/deeper/child'},
    {id:'x',title:'隔壁',path:'D:/parent/root2/other'},
    {id:'z',title:'D:\\parent\\Root\\deeper\\child\\notes',path:'D:\\parent\\ROOT\\deeper\\child\\notes'},
  ];
  const packet=windowCatalog({workspaces:projects,sections:[{id:'sample',name:'访谈'}],sessions:[
    {id:'a',title:'随记',projectId:'r',sectionId:'sample',tags:['甲','乙'],pinned:true},
    {id:'b',title:'不显示',origin:'side'}, {id:'c',title:'不显示',origin:'subagent'},
    {id:'d',title:'不显示',archived:true}, {id:'f',title:'不显示',missing:true},
    {id:'e',title:'独立',projectId:'z',sectionId:'deleted',snippet:'不显示',tags:['内容'.repeat(44)]},
  ]});
  assert.deepEqual(packet.projects.map(p=>p.parentId),[null,'r',null,'s']);
  assert.equal(packet.projects[3].title,'notes');
  assert.doesNotMatch(JSON.stringify(packet),/D:|PARENT|deeper|不显示/);
  assert.deepEqual(packet.items.map(x=>x.id),['a','e']);
  assert.equal(packet.items[0].sectionId,'sample');
  assert.equal(packet.items[0].pinned,true);
  assert.equal(packet.items[1].sectionId,null);
  assert.equal(packet.items[1].tags[0].length,36);
  assert.deepEqual(packet.sections,[{id:'sample',name:'访谈'}]);
});

test('独立会话外观只写当前 ID，拒绝过期选择、额外键与路径', {timeout:4000},async()=>{
  const {sandbox}=desktop(),events=[],acks=[];
  const key='lumina:session-appearance:v2';
  const seed={s1:{outfit:'field',tone:'day'},s2:{sceneChoice:'wide'}};
  const db=new Map([[key,JSON.stringify(seed)]]);
  sandbox.localStorage={getItem:k=>db.get(k)||null,setItem:(k,v)=>{assert.equal(k,key);db.set(k,v);}};
  sandbox.CustomEvent=class {constructor(type,opts){this.type=type;this.detail=opts.detail;}};
  sandbox.window.dispatchEvent=e=>events.push([e.type,e.detail.id]);
  sandbox.document={body:{hasAttribute:()=>false}};sandbox.matchMedia=()=>({matches:false});
  const create=vm.runInNewContext(front+'\ncreateLuminaWindows',sandbox);
  const previous={outfit:'field',sceneChoice:'inherit'};
  const choice={outfit:'everyday',sceneChoice:'wall-orbit'};
  assert.equal(windowChoices({...choice,sceneChoice:'file:///x'}),null);
  assert.deepEqual(windowChoices({...choice,src:'extra'}),choice);
  const queue=[
    {kind:'appearance',id:'s1',previous,choice:{...choice,tone:'night'},requestId:'a'},
    {kind:'appearance',id:'s1',previous,choice:{...choice,sceneChoice:'circuit'},requestId:'b'},
    {kind:'appearance',id:'s1',previous:choice,choice:{...choice,sceneChoice:'../path'},requestId:'c'},
    {kind:'appearance',id:'s2',previous:choice,choice,requestId:'d'},
  ];
  const gate=Promise.withResolvers();
  const client=create({},{enabled:()=>true,getSettings:()=>({modules:{appearance:true}}),call:async(op,args)=>{
    if(op==='windowOpen')return {key:'fixture',sessionId:'s1'};
    if(args.ack)acks.push(args.ack);
    if(!queue.length){gate.resolve();return {closed:true};}
    return {sessionId:'s1',command:queue.shift()};
  }});
  await client.open('s1');
  await gate.promise;
  assert.deepEqual(acks.map(a=>a.ok),[true,false,false,false]);
  assert.equal(acks[1].reason,'windows/appearance-changed');
  assert.deepEqual(events,[['lumina:window-appearance','s1']]);
  assert.deepEqual(JSON.parse(db.get(key)),{...seed,s1:{...choice,tone:'day'}});
  client.dispose();
});
