// These tests exercise the pipe and teardown control only. They do not start
// a renderer, construct a Desktop identity or open any user profile.
import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {connectWindowPipe,createDshWindows,windowRetirement} from '../suite/dsh-window.js';

test('卸载并行等待仍在退役的窗口，同一关闭通知只结算一次',async()=>{
  const owner=windowRetirement(),children=Array.from({length:6},()=>new EventEmitter());
  assert.equal(owner.active(),false);
  for(const child of children)owner.track(child);
  assert.equal(owner.active(),true);
  children[1].emit('close',0);
  const done=owner.wait();
  assert.equal(owner.wait(),done);
  let settled=false;
  done.then(()=>settled=true);
  children[1].emit('close',0);
  for(const child of children.slice(2))child.emit('close',0);
  children[0].emit('exit',0);
  await Promise.resolve();
  assert.equal(settled,false);
  assert.equal(owner.active(),true);
  children[0].emit('close',0);
  assert.equal(owner.active(),false);
  assert.equal(await done,true);
  for(const child of children)assert.equal(child.listenerCount('close'),0);
});

test('所有窗口共享 2800 毫秒卸载预算，超时不尝试杀进程',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const owner=windowRetirement();
  const children=Array.from({length:6},()=>Object.assign(new EventEmitter(),{kill(){assert.fail('must not kill');}}));
  for(const child of children)owner.track(child);
  const result=owner.wait();
  let settled=false;result.then(()=>settled=true);
  t.mock.timers.tick(2799);await Promise.resolve();
  assert.equal(settled,false);
  children[0].emit('close',0);
  t.mock.timers.tick(1);
  assert.equal(await result,false);
  assert.equal(owner.active(),true);
  children.slice(1).forEach(child=>child.emit('close',0));
  assert.equal(await owner.wait(),false);
  assert.equal(owner.active(),false);
});

test('未启窗口的宿主卸载立即完成，重复卸载共用结果，普通请求仍被拒绝',async()=>{
  const service=createDshWindows({}, {});
  const done=service.dispose();
  assert.equal(done,service.dispose());assert.equal(await done,true);
  await assert.rejects(service.open(null,{mode:'workspace',home:true}),e=>['windows/platform','windows/desktop'].includes(e.code));
});

function renderer(workspace,script){
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()});
  const ready=connectWindowPipe(child,workspace,{script,stop(){},receive(){}});
  return {child,ready};
}

test('路径过长与策略拒绝保留不同提示，不回显真实目录',async()=>{
  for(const workspace of [true,false]){
    const {child,ready}=renderer(workspace);
    child.emit('error',Object.assign(new Error('private-dir'),{code:'ENAMETOOLONG'}));
    await assert.rejects(ready,e=>e.code==='windows/path'&&!e.message.includes('private-dir')&&e.message.includes('轻量')===workspace);
  }
  const {child,ready}=renderer(true,'C:\\private-dir\\'+'x'.repeat(257)+'\\suite\\dsh-webview.ps1');
  child.stderr.write('ExecutionPolicy PSSecurityException\nLUMINA_WEBVIEW dependency-80070002');
  child.emit('close',1);
  await assert.rejects(ready,{code:'windows/policy'});
});

test('深层包在 Windows 下区分程序集加载失败与运行时、配置错误',{skip:process.platform!=='win32'},async()=>{
  const script='C:\\private-dir\\'+'x'.repeat(206)+'\\suite\\dsh-webview.ps1';
  for(const [stage,expected] of [['dependency','path'],['runtime','runtime'],['profile','runtime']]){
    const {child,ready}=renderer(true,script);
    child.stderr.write('LUMINA_WEBVIEW '+stage+'-80070002\n');
    child.emit('close',1);
    await assert.rejects(ready,e=>e.code==='windows/'+expected&&!e.message.includes('private-dir')&&e.message.includes('0x80070002'));
  }
});
