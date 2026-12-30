// DSH 0.4 dispatches exact connection.fetch routes only to authenticated owner peers.
// All native services stay here. Neither a file path nor a Host URL comes from the renderer.
import {createSuite} from './host.js';
import {createDshData} from './dsh-data.js';
import {createPreferences} from './preferences.js';
import {createDshClassification} from './dsh-classify.js';
import {createDshArchive} from './dsh-archive.js';
import {createDshTrees} from './dsh-trees.js';
import {createDshWindows} from './dsh-window.js';
import {createDshMove} from './dsh-move.js';
import {createDshFork} from './dsh-fork.js';
import {createDshDelete,watchDesktopHandles} from './dsh-delete.js';
import {createConfirmations} from './confirmation.js';
import {updateService} from './updates.js';
import {createReviewSelection} from './review-selection.js';
import {SUITE_VERSION} from './model.js';
export const SUITE_ROUTE='/api/dsh/lumina-suite';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const failure=(status,code,message)=>Object.assign(new Error(message),{status,code});
export async function readCommand(request){
  if(request.method!=='POST')throw failure(405,'method','仅支持 POST');
  if(!['same-origin','none',null].includes(request.headers.get('sec-fetch-site')) ||
     request.headers.get('x-lumina-suite')!==SUITE_VERSION ||
     !/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''))throw failure(403,'forbidden','需要同源且版本相符的流眄客户端');
  const size=Number(request.headers.get('content-length')||0);
  if(size>131072)throw failure(413,'too-large','请求过大，请减少选中的记录');
  const bytes=await request.arrayBuffer();
  if(bytes.byteLength>131072)throw failure(413,'too-large','请求过大，请减少选中的记录');
  let value;
  try{value=JSON.parse(new TextDecoder().decode(bytes));}catch{}
  if(!value||typeof value.op!=='string'||!value.args||typeof value.args!=='object'||Array.isArray(value.args))throw failure(400,'bad-command','命令或参数无效');
  return value;
}
export function createOwnerHandler(ctx){
  const prefs=createPreferences(ctx), guard=createConfirmations();
  const reviews=createReviewSelection(ctx);
  const data=createDshData(ctx,prefs);
  const classification=createDshClassification(ctx,{...prefs,sourceFor:data.sourceFor});
  let writing=false,opening=0;
  const trees=createDshTrees(ctx,data);
  const archive=createDshArchive(ctx,data);
  const windows=createDshWindows(ctx,{sourceFor:data.sourceFor,snapshotFor:data.windowSnapshot,list:data.windowList,isMutating:()=>writing});
  const move=createDshMove(ctx,data);
  const forks=createDshFork(ctx,data);
  const handles=new WeakMap();
  ctx.inject?.(['sessionController'],owner=>owner.effect(()=>
    watchDesktopHandles(owner.get('sessionController'),handles),'Lumina Desktop idle handles'));
  const deletion=createDshDelete(ctx,data,handles);
  const suite=createSuite({data,prefs,forks,deletion});
  async function ensure(id){
    if(!await prefs.enabled(id))throw failure(409,'module/disabled','此模块已停用，可在流眄设置中重新开启。');
  }
  const windowMessage='待删会话仍在独立窗口打开。请先保存草稿，切换会话或关闭对应窗口，再重新检查。';
  // Test the full associated group. A navigation in progress can still acquire
  // an editor. Recheck under the exclusive section after consuming the token.
  function occupied(plan){
    const ids=(plan.targets||[]).map(row=>row.id).filter(Boolean);
    return ids.length&&windows.includes(ids)?ids.filter(id=>windows.includes([id])):[];
  }
  async function sidebar(signal){
    await ensure('sidebar');
    const {sessions,sections,workspaces,coverage}=await data.listAll(signal);
    const {collapsed}=await prefs.getMeta();
    return {sessions,sections,workspaces,collapsed,coverage};
  }
  const updater=updateService(ctx,()=>writing?'其他会话操作正在进行，请稍后再试。':
    opening||windows.hasOpen()?'请保存草稿并关闭所有副窗，等窗口进程退出后再试。':'');
  updater.start();
  const ops=new Map([
    ['updates',args=>updater.call(args)],
    ['capabilities',async()=>({version:SUITE_VERSION,modules:(await prefs.settings()).modules})],
    ['settings',()=>prefs.settings()],
    ['revisions',()=>prefs.revisions()],
    ['changeSettings',args=>prefs.changeSettings(args)],
    ['classify',(args,signal)=>classification.classify(args,signal)],
    ['sidebar',(_,signal)=>sidebar(signal)],
    ['list',(args,signal)=>suite.data.list(args,signal)],
    ['source',({id},signal)=>suite.data.sourceFor(id,signal)],
    ['preview',({id,offset=0},signal)=>suite.data.preview(id,offset,signal)],
    ['trees',async(_,signal)=>{await ensure('worktree');return trees.list(signal);}],
    ['cleanupPlan',async({id},signal)=>{
      await ensure('worktree');
      const plan=await trees.plan(id,signal);
      if(!plan.canClean||plan.status!=='ready'||plan.id!==id)return plan;
      return {...plan,...guard.issue('cleanup',plan,[id])};
    }],
    ['cleanup',async(args,signal)=>{
      if(args.userClosedTools!==true){
        guard.cancel(args.token);
        throw failure(409,'cleanup/consent','请先关闭使用这个检出目录的外部工具，再重新核对。');
      }
      const plan=guard.claim('cleanup',args);
      await ensure('worktree');
      return trees.execute(plan,signal);
    }],
    ['archive',({ids},signal)=>archive.archive(ids,signal)],
    ['restore',({ids},signal)=>archive.restore(ids,signal)],
    ['windowOpen',async({id,mode,appearance,home},signal)=>{
      // The settings domain can be opening asynchronously. Reserve this
      // gap as well, before open() takes its own native slot.
      opening++;
      try{
        await ensure('multiWindow');
        return await windows.open(id,{mode,appearance,home},signal);
      }finally{opening--;}
    }],
    ['windowManage',(args,signal)=>windows.manage(args,signal)],
    ['windowWatch',(args,signal)=>windows.watch(args,signal)],
    ['windowSync',(args,signal)=>windows.sync(args,signal)],
    ['copy',({id},signal)=>suite.data.copy(id,signal)],
    ['forkOptions',({id},signal)=>suite.forkOptions(id,signal)],
    ['gitPreview',async({id,options},signal)=>{await ensure('worktree');return suite.gitPreview(id,options,signal);}],
    ['movePlan',async({id,projectId,switchDirectory=false},signal)=>{
      const plan=await move.plan(id,{projectId,switchDirectory},signal);
      if(!plan.canMove||plan.status!=='ready')return plan;
      return {...plan,...guard.issue('move',plan,[id])};
    }],
    ['moveExecute',(args,signal)=>move.execute(guard.claim('move',args),signal)],
    ['fork',async({id,options,expectedCutoffSeq},signal)=>{
      if(!Number.isSafeInteger(expectedCutoffSeq)||expectedCutoffSeq<0)throw failure(400,'fork/cut','请先核实分叉截止位置。');
      if(options?.git)await ensure('worktree');
      return suite.forkSession(id,options,signal,expectedCutoffSeq);
    }],
    // A saved selection can only be opened as a new review. No confirmation
    // token or execution route is reachable through these four commands.
    ['reviewPeek',async()=>{await ensure('manager');return reviews.peek();}],
    ['reviewSave',async({ids})=>{await ensure('manager');return reviews.save(ids);}],
    ['reviewLoad',async({key})=>{await ensure('manager');return reviews.load(key);}],
    ['reviewClear',async({key})=>{await ensure('manager');return reviews.clear(key);}],
    ['deletePlan',async({ids},signal)=>{
      const plan=await suite.planDelete(ids,signal);
      const windowIds=occupied(plan);
      if(!windowIds.length && deletion.canRelease(plan)) {
        const {token}=guard.issue('releaseIdle',plan,plan.targets.map(t=>t.id));
        return {...plan,releaseToken:token,message:'会话已空闲。请先保存草稿，释放占用后会重新核对清单，仍需你确认才会删除。'};
      }
      if(!plan.canDelete||plan.status!=='ready')return windowIds.length?{...plan,windowIds}:plan;
      if(windowIds.length)return {...plan,windowIds,status:'paused',canDelete:false,deleteCalls:0,
        confirmCount:0,retainedIds:plan.targets.map(t=>t.id),blockedReason:'window-in-use',message:windowMessage};
      return {...plan,...guard.issue('delete',plan,plan.targets.map(t=>t.id))};
    }],
    ['releaseIdle',async(args,signal)=>{
      const plan=guard.claim('releaseIdle',args);
      if(occupied(plan).length)throw failure(409,'windows/in-use',windowMessage);
      return deletion.releaseIdle(plan,signal);
    }],
    ['deleteExecute',async(args,signal)=>{
      const plan=guard.claim('delete',args);
      const windowIds=occupied(plan);
      if(windowIds.length)throw Object.assign(failure(409,'windows/in-use',windowMessage),{windowIds});
      const result=await suite.executeDelete(plan,signal);
      const removed=new Set(result.deletedIds||[]);
      if(removed.size)try{
        await prefs.updateMeta(meta=>{for(const id of removed)delete meta.sessions[id];return meta;});
      }catch{result.warning='会话已删除，流眄分类未能更新。请检查设置存储。';}
      if(removed.size)try{await reviews.forgetRemoved(removed);}
      catch{result.warning=(result.warning||'')+'暂存清单未能同步，请刷新后放弃旧清单。';}
      return result;
    }],
    ['cancelPlan',({token})=>guard.cancel(token)],
  ]);
  const exclusive=new Set(['moveExecute','deleteExecute','releaseIdle','fork','archive','restore','cleanup','classify','reviewSave','reviewClear']);
  const fetch=async request=>{
    try{
      const {op,args}=await readCommand(request);
      const run=ops.get(op);
      if(!run)throw failure(404,'unknown-command','此宿主未启用该操作');
      request.signal.throwIfAborted();
      if(updater.isInstalling() && (exclusive.has(op)||['windowOpen','changeSettings'].includes(op))){
        throw failure(409,'suite/updating','插件正在更新，请稍后再试。');
      }
      let result;
      if(exclusive.has(op)){
        // Contention fails immediately. Destructive plans cannot wait in a queue
        // then run after a different owner action changed the user's selection.
        if(writing||windows.isSubmitting()){
          guard.cancel(args.token);
          throw failure(409,'suite/busy','另一个会话操作正在执行。请稍后重新核对目标。');
        }
        writing=true;
        try{result=await run(args,request.signal);}finally{writing=false;windows.invalidate();}
      }else result=await run(args,request.signal);
      return Response.json({ok:true,result},{headers});
    }catch(e){
      const status=Number.isInteger(e.status)&&e.status>=400&&e.status<600?e.status:500;
      const detail={};
      if(e.partial===true)detail.partial=true;
      if(e.code==='windows/in-use'&&Array.isArray(e.windowIds))detail.windowIds=e.windowIds;
      for(const key of ['sessionId','directory','branch','residualBranch']){
        if(typeof e[key]==='string')detail[key]=e[key].slice(0,2048);
      }
      return Response.json({ok:false,code:e.code||'suite/error',message:String(e.message||e).slice(0,1600),...detail},{headers,status});
    }
  };
  // Cordis awaits the owner cleanup for a limited time at Desktop exit.
  // Revoke confirmations immediately, then drain window handles and storage
  // in parallel. One failed cleanup must not leave the other unobserved.
  let shutdown;
  function dispose(){
    if(!shutdown){
      guard.dispose();
      shutdown=Promise.allSettled([windows.dispose(),updater.dispose(),prefs.close(),reviews.close()]).then(outcomes=>{
        const failed=outcomes.find(value=>value.status==='rejected');
        if(failed)throw failed.reason;
      });
    }
    return shutdown;
  }
  return Object.assign(fetch,{dispose});
}
export function registerSuite(ctx){
  ctx.inject(['connection','workspaceRegistry','sessionPersistence','sessionQuery','sessionSearch','agents','sessions','pluginPackages','storageDomain'],owner=>{
    owner.effect(()=>{
      const fetch=createOwnerHandler(owner);
      const release=owner.get('connection').fetch.register({
        path:SUITE_ROUTE,methods:['POST'],requestBody:'buffered',fetch,
      });
      return async()=>{release?.();await fetch.dispose();};
    },'Lumina owner suite');
  });
}
