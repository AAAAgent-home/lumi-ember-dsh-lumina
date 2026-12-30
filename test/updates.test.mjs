import test from 'node:test';
import {EventEmitter} from 'node:events';
import {windowRetirement} from '../suite/dsh-window.js';
import assert from 'node:assert/strict';
import {BUNDLE,REPO,compareVersions,candidates,discover,ownGit,createUpdater,updateService} from '../suite/updates.js';
import {SUITE_VERSION} from '../suite/model.js';
const sha='1'.repeat(40), commit='b'.repeat(40), target={version:'0.0.2-beta',commit};
const spec='github:'+REPO+'#'+sha;
const release=(version,other={})=>({tag_name:'v'+version,draft:false,prerelease:version.includes('-'),published_at:'2026-12-30',
 assets:[{state:'uploaded',size:1024,name:'Lumina-DSH-'+version+'-Windows.zip',digest:'sha256:'+'f'.repeat(64)}],...other});
function fixture(extra={}){
  const operations=[],sources=[],state={mode:'check',revision:0};
  let calls=0;
  const item={name:BUNDLE,source:spec,update:'git',enabled:true,installed:true,version:SUITE_VERSION,availability:'profile',official:false};
  const pm={
    async listBundles(){return [item];},
    async updateBundle(name,version,args){
      operations.push({name,version,args});
      return {from:SUITE_VERSION,to:version,step:'install',result:{application:'restart-required',version}};
    },
  };
  const sessions={list:()=>[]};
  const svcs={pluginManager:pm,sessions,agents:{get:()=>null},pluginPackages:{packageOf:()=>({version:'0.4.0-rc.1'})},
    storageDomain:{open:async()=>({global:{get:()=>state,set:async s=>Object.assign(state,s)},close:async()=>{}})}};
  const ctx={profileContext:{name:'desktop'},get:k=>svcs[k]};
  const engine=createUpdater(ctx,{mode:async()=>state.mode,busy:()=>'',lookup:async()=>{calls++;return target;},...extra});
  return {operations,sources,pm,state,item,ctx,sessions,engine,calls:()=>calls};
}
test('semantic order and preview channel never accept alpha, draft or malformed releases',()=>{
 assert.ok(compareVersions('0.0.1-beta.10','0.0.1-beta.2')>0);
 assert.ok(compareVersions('0.0.1','0.0.1-rc.1')>0);
 assert.ok(compareVersions('0.0.1-beta.1','0.0.1-beta')>0);
 const rows=[release('9.0.0-alpha'),release('1.0.1',{draft:true}),release('2.0.0',{assets:[]}),release('1.0.1-rc.1'),release('01.0.1'),release('0.0.3')];
 assert.deepEqual(candidates(rows,'0.0.2').map(x=>x.version),['0.0.3']);
 assert.deepEqual(candidates(rows,'0.0.2-beta').map(x=>x.version),['1.0.1-rc.1','0.0.3']);
});
test('only the pinned repository and matching full commits are supported',()=>{
 assert.ok(ownGit(spec));
 for(const v of ['link:d:/dev','file:bundle.tgz',spec+'#x',spec.slice(0,-2),spec.replace(REPO,'other/project'),'https://github.com.evil/'+REPO+'#'+sha])assert.equal(ownGit(v),false);
});
test('discovery verifies the release, ref, bundle identity and host before offering a target',async()=>{
 const meta={version:target.version,name:BUNDLE,engines:{dsh:'0.4.0-rc.1'},peerDependencies:{'@deepseek-ai/dsh':'0.4.0-rc.1'},dsh:{bundle:{patch:'./cordis.patch.yml'}}};
 const get=async path=>{
   if(path.startsWith('/releases?'))return [release(target.version)];
   if(path==='/git/ref/tags/v'+target.version)return {ref:'refs/tags/v'+target.version,object:{type:'commit',sha:commit}};
   assert.equal(path,'/contents/package.json?ref='+commit);
   return {type:'file',encoding:'base64',path:'package.json',content:Buffer.from(JSON.stringify(meta)).toString('base64')};
 };
 assert.deepEqual(await discover(SUITE_VERSION,get),target);
 const rc2='0.4.0-rc.2', both='0.4.0-rc.1 || 0.4.0-rc.2';
 await assert.rejects(discover(SUITE_VERSION,get,undefined,rc2),/安装要求/);
 meta.engines.dsh=meta.peerDependencies['@deepseek-ai/dsh']=both;
 for(const host of both.split(' || '))assert.deepEqual(await discover(SUITE_VERSION,get,undefined,host),target);
 await assert.rejects(discover(SUITE_VERSION,get,undefined,'0.4.0-rc.3'),/安装要求/);
 meta.scripts={prepare:'unexpected'};await assert.rejects(discover(SUITE_VERSION,get),/安装要求/);
 delete meta.scripts;meta.engines.dsh='1.1';await assert.rejects(discover(SUITE_VERSION,get),/安装要求/);
 meta.name='other';await assert.rejects(discover(SUITE_VERSION,get),/不一致/);
});
test('manual mode makes zero automatic requests and check-only never installs',async()=>{
 const f=fixture();f.state.mode='off';await f.engine.tick();assert.equal(f.calls(),0);
 f.state.mode='check';await f.engine.tick();assert.equal(f.calls(),1);assert.equal(f.operations.length,0);
 assert.deepEqual((await f.engine.status()).candidate,target);
});
test('automatic installation delegates an exact spec only to the DSH package manager',async()=>{
 const f=fixture(); f.state.mode='auto';await f.engine.tick();await f.engine.tick();
 assert.deepEqual(f.operations,[{name:BUNDLE,version:target.version,args:{spec:'git+https://github.com/'+REPO+'.git#'+commit}}]);
 assert.ok((await f.engine.status()).restart);
});
test('automatic installation pauses for windows, active tasks, or uncertain activity',async()=>{
 let window=true;const f=fixture({busy:()=>window?'窗口占用':''});
 f.state.mode='auto';await f.engine.tick();assert.equal(f.operations.length,0);window=false;
 f.sessions.list=()=>[{id:'synthetic'}];f.sessions.isLive=()=>true;await f.engine.tick();
 f.sessions.isLive=()=>false;await f.engine.tick();assert.equal(f.operations.length,0);
 f.ctx.waterfall=async()=>[];await f.engine.tick();assert.equal(f.operations.length,1);
});
test('file and linked profiles can check but cannot silently switch to GitHub',async()=>{
 for(const source of ['link:local','file:old.tgz','other:git']){
   const f=fixture();f.state.mode='auto';f.item.source=source;await f.engine.tick();assert.equal(f.calls(),0);
   await f.engine.check();await f.engine.install(target);assert.equal(f.operations.length,0);
 }
});
test('changed upstream tag, invalid renderer target and disposed owner never install',async()=>{
 let candidate=target;const f=fixture({lookup:async()=>candidate});
 await f.engine.check();await f.engine.install({...target,commit:sha});
 candidate={...target,commit:sha};await f.engine.install(target);
 await f.engine.check();f.engine.dispose();await f.engine.install(candidate);assert.equal(f.operations.length,0);
});
test('network errors and HMR recovery are reported without leaking diagnostics or reissuing',async()=>{
 const f=fixture({lookup:async()=>{throw new Error('secret local detail');}});
 assert.doesNotMatch((await f.engine.check()).message,/secret/);
 const x=fixture();x.pm.updateBundle=async()=>({step:'install',result:{application:'failed'},restore:{application:'applied'}});
 await x.engine.check();const r=await x.engine.install(target);
 assert.match(r.message,/旧版/);assert.equal(r.restart,false);
});
test('automatic consent changes are revision guarded and independent of presets',async()=>{
 const f=fixture(),service=updateService(f.ctx,()=>'');
 const set={action:'set',mode:'auto',revision:0};
 await assert.rejects(service.call(set),/确认/);
 assert.equal((await service.call({...set,confirmed:true})).mode,'auto');
 await assert.rejects(service.call({...set,confirmed:true}),/偏好已变化/);
 await assert.rejects(service.call({action:'install',...target}),/确认/);
 await service.dispose();
});
test('an automatic retry guard blocks repeated HMR reinstallation and leaves manual retry available',async()=>{
 const f=fixture({reserve:async()=>false});f.state.mode='auto';
 await f.engine.tick();assert.equal(f.operations.length,0);
 await f.engine.install(target);assert.equal(f.operations.length,1);
});

test('an exiting renderer still blocks manual and automatic installation until its streams close',async()=>{
  const group=windowRetirement(),child=new EventEmitter();
  group.track(child);
  const f=fixture({busy:()=>group.active()?'请等副窗进程退出。':''});
  await f.engine.check();
  child.emit('exit',0);
  const pending=await f.engine.install(target);
  assert.match(pending.message,/进程退出/);
  f.state.mode='auto';
  await f.engine.tick();
  assert.equal(f.operations.length,0);
  child.emit('close',0);
  await f.engine.tick();
  assert.equal(f.operations.length,1);
  f.engine.dispose();
});
