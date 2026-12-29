import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
function script(file,args,env) {
  return spawn(shell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-File',file,...args],
    {stdio:'pipe',env,cwd:here,windowsHide:true});
}
export function uiProbe(parent,proof,env) {
  const child = script(join(here,'dsh-window-ui.ps1'),[String(parent),proof],env);
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  child.stderr.on('data', b=>console.warn('probe',b.toString().slice(0,700)));
  async function invoke(op,id,control,extra) {
    child.stdin.write(JSON.stringify({op,id,control,...extra})+'\n');
    const answer = await lines.next();
    if (answer.done) throw Error('Isolated native probe closed');
    const value=JSON.parse(answer.value);
    if (value.error) throw Error(op+' '+(control||'')+' '+value.line+' '+value.error);
    return value;
  }
  return {invoke,close:()=>child.stdin.end()};
}

async function smoke() {
  assert.equal(process.platform,'win32');
  const proof=process.env.C3_PROOF;
  assert.ok(proof && fs.statSync(proof).isDirectory());
  const env={};
  for(const [k,v] of Object.entries(process.env))if(/^(systemroot|windir|temp|tmp|path|localappdata|appdata|programfiles|programdata|userprofile|systemdrive|public|os)$/i.test(k))env[k]=v;
  const view=script(resolve(here,'../suite/dsh-window.ps1'),[],env);
  const ui=uiProbe(process.pid,proof,env);
  try {
    const send=data=>view.stdin.write(JSON.stringify(data)+'\n');
    view.stderr.on('data',b=>console.warn('shell',b.toString().slice(0,1400)));
    view.on('exit',code=>console.log('exit',code));
    const lines=createInterface({input:view.stdout});
    let ready=false;
    lines.on('line',line=>{console.log(line);if(JSON.parse(line).type==='ready')ready=true;});
    for(let i=0;!ready && view.exitCode===null && i<100;i++)await wait(120);
    assert.ok(ready);
    send({type:'session',id:'synthetic-a',title:'测试窗口',body:'我\r\n合成提问\r\n\r\n助手\r\n合成回答',model:'示例模型',pending:0,running:false,canSend:true,earlier:0});
    send({type:'link',online:true});
    await wait(420);
    console.log(await ui.invoke('diag'));
    const windows=await ui.invoke('list');
    console.log(windows);
    assert.deepEqual(windows.ids,[view.pid]);
    const call=(op,control,extra)=>ui.invoke(op,view.pid,control,extra);
    console.log(await call('frame'));
    await call('fill','composer',{text:'独立窗口脚本测试'});
    await call('click','toggleWorkspace');
    await wait(280);
    send({type:'list',items:[{id:'synthetic-a',title:'测试窗口',project:'示例 A'},{id:'synthetic-b',title:'另一个会话',project:'示例 B'}],projects:[{id:'ws-1',title:'示例 A'}],total:2,offset:0,next:false});
    await wait(420);
    console.log(await call('get','composer'));
    await call('capture',null,{name:'C3-native-smoke.png'});
    await call('select','sessions',{text:'另一个会话'});
    await wait(250);
    await call('click','toggleWorkspace');
    await wait(180);
    await call('move',null,{x:48,y:48});
    await wait(330);
    console.log(await ui.invoke('diag'));
    console.log('moved',await call('frame'));
    await call('minimize');
    await wait(280);
    console.log('minimized',await call('frame'));
    await call('restore');
    await wait(280);
    console.log('restored',await call('frame'));
    await call('click','send');
    await wait(250);
  } finally {
    ui.close();
    if(view.exitCode===null)view.stdin.end('{"type":"quit"}\n');
    setTimeout(()=>{if(view.exitCode===null)view.kill();},3000).unref();
  }
}
if(process.argv.includes('--native-smoke'))await smoke();

