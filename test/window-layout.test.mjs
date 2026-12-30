import test from 'node:test';
import assert from 'node:assert/strict';
import {windowLayout} from '../suite/window-layout.js';
import {createDshWindows,windowAppearance,windowChoices} from '../suite/dsh-window.js';
import {luminaMedia} from '../lib/media.js';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {setImmediate as tick} from 'node:timers/promises';

function fixture(){
  const views=new Map(),out=[];
  const desk=windowLayout(views,(v,data)=>out.push({n:v.windowNo,data}));
  function add(workspace=true,label='相同会话'){
    const key='secret-control-'+views.size;
    const v={key,workspace,label,selected:'private-session',command:null};
    views.set(key,v);desk.attach(v);
    return v;
  }
  return {views,desk,add,out};
}
test('管理只发操作别名和状态，主窗轮询密钥、显示器名与草稿正文始终留在 Host',async()=>{
  const {desk,out,add}=fixture();
  const v=add(),s=add();
  desk.state(v,{visible:true,focused:true,draft:true,screen:'\\\\.\\DISPLAY1',text:'UNSENT'});
  s.approval=true;desk.changed();
  await tick();
  assert.equal(out.length,2);
  const data=out[0].data;
  assert.notEqual(v.key,v.panelId);
  assert.equal(data.current,v.panelId);
  assert.notEqual(data.items[0].id,data.items[1].id);
  assert.ok(data.items[0].draft&&data.items[0].focused&&data.items[1].approval);
  assert.doesNotMatch(JSON.stringify(data),/private-session|secret-control|UNSENT|DISPLAY/);
  desk.changed();await tick();assert.equal(out.length,2);
  assert.equal(desk.version,1);
});
test('平铺只含已就绪工作区，忽略页面伪造的屏幕、句柄、坐标与总数',async()=>{
  const {desk,out,add}=fixture();
  const a=add(),b=add(),lite=add(false),closed=add();
  closed.closed=true;
  desk.state(a,{visible:true,focused:true,draft:false,screen:'\\\\.\\DISPLAY12'});
  desk.state(b,{visible:true,focused:false,draft:false,screen:'\\\\.\\DISPLAY3'});
  await tick();out.length=0;
  desk.action({action:'tile',target:'any',slot:-1,total:66,screen:'attacker',hwnd:7},a);
  assert.deepEqual(out,[{n:2,data:{type:'placement',action:'tile',slot:1,total:2,screen:'\\\\.\\DISPLAY12'}},
    {n:1,data:{type:'placement',action:'tile',slot:0,total:2,screen:'\\\\.\\DISPLAY12'}}]);
  out.length=0;
  desk.action({action:'cascade'});
  assert.equal(out.length,2);assert.ok(out.every(x=>x.data.action==='cascade'&&x.n!==lite.windowNo));
  desk.action({action:'minimize',target:lite.panelId,force:true});
  assert.deepEqual(out.at(-1),{n:3,data:{type:'placement',action:'minimize',slot:0,total:1}});
});
test('关闭动作走本机可取消流程。已关闭、未确认和非本服务窗口均拒绝',async()=>{
  const {desk,out,add}=fixture(),a=add(),b=add();
  await tick();out.length=0;
  for(const target of [null,'42',a.key,{},undefined])assert.throws(()=>desk.action({action:'close',target}),{code:'windows/layout'});
  assert.throws(()=>desk.action({action:'quit',target:a.panelId}),/选择操作/);
  a.command={kind:'send'};assert.throws(()=>desk.action({action:'close',target:a.panelId}),/确认/);
  a.command=null;
  assert.equal(out.length,0);
  const result=desk.action({action:'close',target:a.panelId},b);
  assert.equal(result.items.length,2);assert.equal(a.closed,undefined);
  assert.deepEqual(out[0],{n:1,data:{type:'placement',action:'close',slot:0,total:1}});
  a.closed=true;desk.changed();await tick();
  assert.equal(out.at(-1).data.items.length,1);
  assert.throws(()=>desk.action({action:'focus',target:a.panelId}),/关闭/);
  assert.throws(()=>desk.action({action:'tile'}),/两个/);
});
test('空白入口必须有明确桌面点击。普通网页无法调用窗口管理接口',async()=>{
  const service=createDshWindows({}, {});
  await assert.rejects(async()=>service.manage({action:'refresh'}),e=>['windows/desktop','windows/platform'].includes(e.code));
  service.dispose();
  const window={dshDesktop:{protocolVersion:1,fileActions:{}}};window.top=window;
  const env={window,location:{protocol:'dsh-app:',hostname:'app'},navigator:{userActivation:{isActive:false}},
    AbortSignal,AbortController,setTimeout,clearTimeout,luminaMedia};
  const front=await readFile(new URL('../lib/suite-window.js',import.meta.url),'utf8');
  const create=vm.runInNewContext(front+'\ncreateLuminaWindows',env),ops=[];
  const client=create({}, {enabled:flag=>flag==='multiWindow',call:async(op,args)=>{
    ops.push({op,args});return op==='windowOpen'?{key:'example',sessionId:null}:{closed:true};
  }});
  await assert.rejects(()=>client.newWindow(),/点击/);
  env.navigator.userActivation.isActive=true;await client.newWindow();
  assert.deepEqual(ops.map(x=>x.op),['windowOpen','windowSync']);
  assert.equal(ops[0].args.id,null);assert.equal(ops[0].args.mode,'workspace');assert.equal(ops[0].args.home,true);
  client.dispose();
});
test('静景集 01 唯一八个条目。传参只接受目录内编号，高清必须明确选择',async()=>{
  assert.equal(luminaMedia.walls.length,4);
  assert.equal(luminaMedia.stills.length,8);
  assert.deepEqual(luminaMedia.stills,JSON.parse(await readFile(new URL('../assets/stills/catalog.json',import.meta.url))));
  assert.equal(new Set(luminaMedia.stills.map(w=>w.id)).size,8);
  for(const w of luminaMedia.stills){
    assert.equal(w.stillOnly,true);const wall='wall-'+w.id;
    assert.equal(windowChoices({outfit:'inherit',sceneChoice:wall}).sceneChoice,wall);
    assert.equal(windowAppearance({wall,skin:true}).wall,wall);
    assert.equal(windowAppearance({wall,skin:true}).stillQuality,'lite');
    assert.equal(windowAppearance({wall,skin:true,stillQuality:'native'}).stillQuality,'native');
    assert.equal(windowAppearance({wall,skin:false}).wall,'none');
  }
  for(const fake of ['wall-lm-still-secret','../wall-lm-still-mirror','wall-lm-still-mirror-loop.mp4','https://remote.invalid']){
    assert.equal(windowChoices({outfit:'inherit',sceneChoice:fake}),null);
    assert.equal(windowAppearance({wall:fake,skin:true}).wall,'none');
  }
});
test('纯静态会立即解除正在等待的解码，迟到的 play 回调不得重新显示视频',async()=>{
  const code=await readFile(new URL('../lib/wallpaper.js',import.meta.url),'utf8');
  const init=vm.runInNewContext(code+'\ncreateLuminaWallpaper');
  const scene={dataset:{},removeAttribute(){}},sceneImage={src:'poster',hidden:false};
  let resolve,loaded=0;
  const src=[];
  const video={paused:true,hidden:true,set src(v){src.push(v);},load(){loaded++;},pause(){this.paused=true;},
    removeAttribute(){},play(){this.paused=false;return new Promise(r=>{resolve=r;});}};
  const desk=init({doc:{hidden:false,querySelector(){return null;}},scene,sceneImage,video,base:'/',listen(){},win:{setTimeout,clearTimeout}});
  desk.update(luminaMedia.walls[0],'loop',true,false);
  for(const item of luminaMedia.stills)for(const mode of ['auto','low','loop','still'])desk.update(item,mode,true,false);
  resolve();await tick();
  assert.equal(scene.dataset.wallpaperStatus,'illustration');
  assert.equal(loaded,1);assert.ok(video.hidden&&video.paused&&!sceneImage.hidden);
  assert.deepEqual(src,['/walls/observatory-loop.mp4']);
  desk.update(luminaMedia.walls[1],'low',true,false);resolve();await tick();
  assert.equal(scene.dataset.wallpaperStatus,'low');assert.equal(src[1],'/walls/train-low.mp4');
  desk.dispose();
});

test('两次明确的开窗手势无需等待第一次 WebView2 就绪，失活后不再接受新请求',async()=>{
  const window={dshDesktop:{protocolVersion:1,fileActions:{}}};window.top=window;
  const env={window,location:{protocol:'dsh-app:',hostname:'app'},navigator:{userActivation:{isActive:true}},
    AbortSignal,AbortController,setTimeout,clearTimeout,luminaMedia};
  const front=await readFile(new URL('../lib/suite-window.js',import.meta.url),'utf8');
  const create=vm.runInNewContext(front+'\ncreateLuminaWindows',env),opens=[],replies=[];
  let enabled=true,selection={};
  const client=create({get:()=>({list:{getSnapshot:()=>({byId:selection})}})}, {
    enabled:()=>enabled,call:async(op,args)=>{
      if(op!=='windowOpen')return {closed:true};
      opens.push(args);return new Promise(resolve=>replies.push(resolve));
    }
  });
  const first=client.newWindow(),second=client.newWindow();
  assert.equal(opens.length,2);
  assert.ok(opens.every(a=>a.mode==='workspace'&&a.id===null&&a.home===true));
  env.navigator.userActivation.isActive=false;
  await assert.rejects(client.newWindow(),/点击/);
  replies[1]({key:'second',sessionId:null});replies[0]({key:'first',sessionId:null});
  await Promise.all([first,second]);
  env.navigator.userActivation.isActive=true;
  enabled=false;
  await assert.rejects(client.newWindow(),/启用/);
  enabled=true;
  await assert.rejects(client.compactWindow(),/打开一条会话/);
  selection={a:{id:'first',retainedBy:{mainView:1}},b:{id:'else',retainedBy:{mainView:1}}};
  await assert.rejects(client.compactWindow(),/打开一条会话/);
  delete selection.b;
  const light=client.compactWindow();
  assert.equal(opens.length,3);
  assert.equal(opens[2].id,'first');assert.equal(opens[2].mode,'compact');
  assert.equal(opens[2].appearance,undefined);assert.equal(opens[2].home,undefined);
  replies[2]({key:'third',sessionId:'first'});await light;
  client.dispose();
});
