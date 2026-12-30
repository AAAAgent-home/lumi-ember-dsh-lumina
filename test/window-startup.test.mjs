import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {connectWindowPipe,nextWorkspaceSlot,workspaceGroup} from '../suite/dsh-window.js';

// Exercise the renderer stream parser in isolation. No process is launched,
// no Desktop identity is constructed, and no real user data is used.
const packet=event=>JSON.stringify(event)+'\n';
const ready={type:'ready',version:'1',handle:123,visible:true};
function pipe(workspace=true){
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stderr:new PassThrough(),stdout:new PassThrough()});
  const state={stops:0,received:[]},controller=new AbortController();
  const joined=connectWindowPipe(child,workspace,{
    signal:controller.signal,stop:()=>state.stops++,receive:v=>state.received.push(v),retire:()=>state.retired=(state.retired||0)+1,
  });
  return {child,joined,state,controller};
}

test('启动槽位包含正在启动的工作区，跳过轻量和已关闭的窗口，复用空位且不越过六个',()=>{
  const views=[{workspace:false,slot:0},{workspace:true,slot:0,closed:true}];
  for(let i=0;i<6;i++){
    assert.equal(nextWorkspaceSlot(views.values()),i);
    views.push({workspace:true,slot:i});
  }
  assert.throws(()=>nextWorkspaceSlot(views),{code:'windows/limit'});
  views[4].closed=true;
  assert.equal(nextWorkspaceSlot(views),2);
});

test('有效的可见性握手支持分包，后续状态只交付一次，关闭后不再交付',async()=>{
  const {child,joined,state,controller}=pipe();
  const body=packet(ready);
  child.stdout.write(body.slice(0,10));
  const report={type:'windowState',visible:true,draft:false,focused:false};
  child.stdout.write(body.slice(10)+packet(report));
  await joined;
  controller.abort();
  assert.equal(state.stops,0);
  child.stdout.write(packet({type:'closed'})+packet(report));
  child.emit('close',0);
  assert.equal(state.stops,1);
  assert.deepEqual(state.received,[report]);
});

test('启动中关闭并非版本错误，晚到的 ready 不能把窗口恢复为就绪',async()=>{
  const {child,joined,state}=pipe();
  child.stdout.write(packet({type:'closed'})+packet(ready));
  child.emit('close',0);
  await assert.rejects(joined,{code:'windows/closed'});
  assert.equal(state.stops,1);
  assert.deepEqual(state.received,[]);
});

test('退出与关闭通知先到时，保留最后的 WebView2 阶段和 HRESULT，不向界面传递路径或原始诊断',async()=>{
  const {child,joined,state}=pipe();
  child.stdout.write(packet({type:'closed'}));
  child.emit('exit',1);
  child.stderr.write('C:\\private\\example\\never-show\r\nLUMINA_WEB');
  child.stderr.write('VIEW controller-8007');
  child.stderr.write('00b7\n');
  child.emit('close',1);
  await assert.rejects(joined,e=>e.code==='windows/runtime'&&/controller 0x800700B7/.test(e.message)&&!/private|example|never-show/.test(e.message));
  assert.equal(state.stops,1);
});

test('配置目录访问问题、轻量窗依赖、未识别诊断分别处理，不能冒充脚本执行策略',async()=>{
  for (const [workspace,diagnostic,code,hint] of [
    [true,'System.UnauthorizedAccessException\nLUMINA_WEBVIEW profile-80070005','runtime','profile 0x80070005'],
    [true,'LUMINA_WEBVIEW profile-800700B7','runtime','同名文件'],
    [false,'LUMINA_NATIVE dependency-80131501','runtime','dependency 0x80131501'],
    [true,'LUMINA_WEBVIEW timeout','timeout','超时'],
    [true,'LUMINA_WEBVIEW untrusted-01010101','launch','脚本'],
    [false,'LUMINA_WEBVIEW runtime-80070002','launch','脚本'],
  ]){
    const {child,joined}=pipe(workspace);
    child.stderr.write(diagnostic+'\nprivate-info');
    child.emit('close',1);
    await assert.rejects(joined,e=>e.code==='windows/'+code && e.message.includes(hint) && !/private-info|untrusted/.test(e.message));
  }
});

test('本地化 PowerShell 分段或 UTF-16 策略错误不建议绕过策略',async()=>{
  for (const encoding of ['utf8','utf16le']){
    const {child,joined}=pipe(false);
    const bytes=Buffer.from('错误 PSSecurityException: synthetic path\n',encoding);
    child.stderr.write(bytes.subarray(0,14));
    child.stderr.write(bytes.subarray(14));
    child.emit('close',1);
    await assert.rejects(joined,e=>e.code==='windows/policy'&&/保留现有策略/.test(e.message)&&!/synthetic|Bypass|Unrestricted/.test(e.message));
  }
});

test('无可见句柄、错误协议、过长帧和解析失败均拒绝启动',async()=>{
  for(const [raw,code] of [
    [packet({...ready,visible:false}),'launch'],[packet({...ready,handle:0}),'launch'],
    [packet({...ready,version:'99'}),'version'],['not json\n','launch'],['a'.repeat(90001),'launch']
  ]){
    const {child,joined,state}=pipe();
    child.stdout.write(raw);
    child.emit('close',1);
    await assert.rejects(joined,{code:'windows/'+code});
    assert.equal(state.stops,1);
  }
});

test('启动前取消、等待中取消以及无法启动 PowerShell 都只释放一次',async()=>{
  for(const [code,expected] of [['ENOENT','未找到'],['EPERM','拒绝'],['','取消']]){
    const {child,joined,state,controller}=pipe();
    if(code)child.emit('error',Object.assign(Error('private-info'),{code}));
    else controller.abort();
    child.emit('close',1);
    await assert.rejects(joined,e=>e.message.includes(expected)&&!e.message.includes('private-info'));
    assert.equal(state.stops,1);
  }
  const source=new AbortController();
  source.abort();
  await assert.rejects(connectWindowPipe(new EventEmitter(),true,{signal:source.signal,stop(){},receive(){}}),{code:'windows/closed'});
});

test('工作区和轻量窗的握手均有界，超时后迟到的可见通知不会打开窗口',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const [workspace,limit] of [[true,18000],[false,14000]]){
    const {child,joined,state}=pipe(workspace);
    t.mock.timers.tick(limit-1);
    assert.equal(state.stops,0);
    t.mock.timers.tick(1);
    child.stdout.write(packet(ready));
    await assert.rejects(joined,{code:'windows/timeout'});
    assert.equal(state.stops,1);
    assert.deepEqual(state.received,[]);
  }
});

test('最后一窗释放过程中重开使用新组，存在其他活动成员则复用其组',()=>{
  const retiring={workspace:true,group:'old',retiring:true};
  assert.match(workspaceGroup([retiring]),/^[a-f0-9-]{36}$/);
  assert.notEqual(workspaceGroup([retiring]),workspaceGroup([retiring]));
  assert.equal(workspaceGroup([retiring,{workspace:false,group:'lite'},{workspace:true,group:'joined'}]),'joined');
  assert.notEqual(workspaceGroup([{workspace:true,closed:true,group:'old'}]),'old');
});
test('原生窗从可见进入释放阶段后不再派发业务消息，最终只结算一次',async()=>{
  const {child,joined,state}=pipe();
  child.stdout.write(packet(ready));await joined;
  child.stdout.write(packet({type:'retiring'})+packet({type:'retiring'})+packet({type:'send'}));
  assert.equal(state.retired,1);assert.equal(state.stops,0);assert.deepEqual(state.received,[]);
  child.stdout.write(packet({type:'closed'}));child.emit('close',0);
  assert.equal(state.stops,1);
});
