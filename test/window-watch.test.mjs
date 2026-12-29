import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {windowWatch} from '../suite/window-watch.js';
import {getEventListeners} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

function host(timeout=800){
 const items=Array.from({length:6},(_,i)=>({key:'owner'+i,id:i?'row'+i:null}));
 const views=new Map(items.map(({key,id})=>[key,{panelId:'p',selected:id,pulled:0}]));
 const state={rev:9};
 const service=windowWatch(views,()=>state.rev,timeout);
 return {...service,views,state,items,args:{items,revision:9},view:n=>views.get(items[n].key)};
}
test('六个空闲窗口共用一次等待，返回位置，不携带命令、标题或凭据',async()=>{
 const h=host();
 const signal=new AbortController().signal;
 const pending=h.watch(h.args,signal);
 assert.ok([...h.views.values()].every(v=>v.pulled>0));
 const cmd={kind:'send',id:'row2',text:'待上传草稿',requestId:'x'};
 h.view(2).command=cmd;h.view(4).selected='new';h.views.delete('owner5');
 h.notify();
 assert.deepEqual(await pending,{windowRevision:9,ready:[2,4,5]});
 assert.equal(getEventListeners(signal,'abort').length,0);
 assert.equal(h.view(2).command,cmd);
 assert.equal(h.view(2).issued,undefined);
 assert.deepEqual((await h.watch(h.args)).ready,[2,4,5]);
 h.view(2).issued=true;
 assert.deepEqual((await h.watch(h.args)).ready,[4,5]);
});
test('等待前已经改变和等待时改变的布局都能送达，未发生写操作',async()=>{
 const h=host();
 h.state.rev++;
 assert.deepEqual(await h.watch(h.args),{windowRevision:10,ready:[]});
 const pending=h.watch({...h.args,revision:10});h.state.rev++;h.notify();
 assert.deepEqual(await pending,{windowRevision:11,ready:[]});
});
test('断连、取消、重入和卸载释放监听与计时，不续发命令',async()=>{
 const h=host();
 for(let i=0;i<10;i++){
  const c=new AbortController(),p=h.watch(h.args,c.signal);c.abort();
  await assert.rejects(p,{name:'AbortError'});
  assert.equal(getEventListeners(c.signal,'abort').length,0);
  assert.throws(()=>h.watch(h.args,c.signal),{name:'AbortError'});
 }
 const pending=Array.from({length:6},()=>h.watch(h.args));
 assert.throws(()=>h.watch(h.args),{code:'windows/busy'});
 h.dispose();h.dispose();h.notify();
 assert.deepEqual(await Promise.all(pending),pending.map(()=>({windowRevision:9,ready:[]})));
});
test('空闲按时返回，拒绝重复窗口、非列表、越界条数和额外对象型 ID',async()=>{
 const h=host(20);
 for(const items of [[],[{},{}],{},[...h.items,h.items[0]],[h.items[1],h.items[1]],[{key:'id',id:{}}]]){
   assert.throws(()=>h.watch({items,revision:9}),{code:'windows/watch'});
 }
 assert.ok([...h.views.values()].every(v=>v.pulled===0));
 assert.deepEqual(await h.watch(h.args),{windowRevision:9,ready:[]});
});
const js=await readFile(new URL('../lib/suite-window.js',import.meta.url),'utf8');
const until=async fn=>{const start=Date.now();while(!fn()){if(Date.now()-start>2400)assert.fail('等待超时');await sleep(5);}};
function client(h,{failWatch=false}={}){
 const window={dshDesktop:{protocolVersion:1,fileActions:{}}};window.top=window;
 const sandbox={window,navigator:{userActivation:{isActive:true}},location:{protocol:'dsh-app:',hostname:'app'},AbortSignal,AbortController,setTimeout,clearTimeout};
 const calls=[],commands=[],receipts=[];
 const create=vm.runInNewContext(js+'\ncreateLuminaWindows',sandbox);
 const instance=create({get:()=>({retain:id=>({release(){},ready:Promise.resolve({sessionId:id,session:{
    async prompt(parts,mode,signal,req){commands.push([id,parts[0].text,req]);return {ok:true,value:{accepted:true}};}
 }})})})},{report(){},async call(op,args,signal){
   calls.push([op,args.items?.length]);
   if(op==='windowOpen')return {key:h.items.find(it=>it.id===args.id).key,sessionId:args.id,notifications:true};
   if(op==='windowWatch'){
     if(failWatch)throw Error('transport');
     return await h.watch(args,signal);
   }
   if(op!=='windowSync')throw Error(op);
   const view=h.views.get(args.key);
   if(!view)return {closed:true};
   if(args.ack){receipts.push(args.ack);view.command=null;}
   const out={sessionId:view.selected,windowRevision:h.state.rev};
   if(view.command&&!view.issued){view.issued=true;out.command=view.command;}
   return out;
 }});
 return {instance,calls,commands,receipts};
}
test('空闲聚合后唤醒两个不同窗口，命令各只交付一次，关闭后不再发请求',{timeout:6000},async()=>{
 const h=host(2000),c=client(h);
 try{
   await Promise.all(h.items.map(it=>c.instance.open(it.id)));
   await until(()=>c.calls.some(([op,n])=>op==='windowWatch'&&n===6));
   const before=c.calls.length;
   await sleep(730);assert.equal(c.calls.length,before);
   for(const i of [2,4])h.view(i).command={kind:'send',id:'row'+i,text:'消息 '+i,requestId:'req'+i};
   h.notify();await until(()=>c.receipts.length===2);
   assert.deepEqual(c.commands.sort(),[['row2','消息 2','req2'],['row4','消息 4','req4']]);
   assert.ok(c.receipts.every(a=>a.ok));
   await until(()=>c.calls.at(-1)[0]==='windowWatch');
   h.views.clear();h.notify();await until(()=>c.calls.filter(([op])=>op==='windowSync').length===16);
   const stopped=c.calls.length;await sleep(90);assert.equal(c.calls.length,stopped);
 }finally{c.instance.dispose();h.dispose();}
});
test('通知连接失败后恢复低频单窗确认，不能忙循环或重复提交',{timeout:6000},async()=>{
 const h=host(2000),c=client(h,{failWatch:true});
 try{
   await c.instance.open('row1');
   await until(()=>c.calls.length>=4);await sleep(130);
   assert.equal(c.calls.filter(([op])=>op==='windowWatch').length,1);
   h.view(1).command={kind:'send',id:'row1',text:'一次',requestId:'held'};
   await until(()=>c.receipts.length===1);
   assert.deepEqual(c.commands,[['row1','一次','held']]);
   assert.ok(c.calls.length<9);
 }finally{c.instance.dispose();h.dispose();}
});
