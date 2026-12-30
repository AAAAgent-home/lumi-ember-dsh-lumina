// DSH owner 中的项目移动。路径只从已注册的项目和经核实的宿主会话读取。
import {access,constants,opendir,realpath,stat} from 'node:fs/promises';
import {isAbsolute,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {planMove} from './move.js';

const fail=(reason,message)=>Object.assign(new Error(message),{safeReason:reason});
const stale=()=>fail('scope-changed','原会话、项目或目录已变化，请刷新后重新确认。');
const check=signal=>{if(signal?.aborted)throw fail('cancelled','移动已取消。');};
const valid=id=>typeof id==='string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && !['.','..','__proto__','constructor','prototype'].includes(id);
const same=(a,b)=>typeof a==='string' && typeof b==='string' && isAbsolute(a) && isAbsolute(b) && relative(a,b)==='';
const has=(o,...fields)=>fields.every(key=>typeof o?.[key]==='function');
const methods=(o,...keys)=>{if(!has(o,...keys))throw fail('unavailable','当前宿主缺少安全移动所需的服务。');};

function describe(error) {
  if (error?.safeReason) return {reason:error.safeReason,message:error.message};
  const name=String(error?.code||error?.name||'unknown');
  const suffix=/^[A-Za-z0-9_./-]{1,70}$/.test(name)?'（'+name+'）':'';
  if (/EACCES|EPERM|DENIED|FORBIDDEN|NOT_ALLOWED|PERMISSION/i.test(name)) return {reason:'denied',message:'权限不足，宿主拒绝移动。'+suffix};
  if (/owned|busy|writer-held/i.test(name)) return {reason:'busy',message:'会话正被其他操作占用，请稍后重新检查。'+suffix};
  return {reason:'host-error',message:'宿主操作未完成。'+suffix};
}

async function directory(path,writable,which) {
  if (!path || !isAbsolute(path)) throw fail('invalid-path',which+'不是可核验的本地绝对路径。');
  try {
    const canonical=await realpath(path);
    const info=await stat(canonical,{bigint:true});
    if (!info.isDirectory()) throw fail('unreachable',which+'不是目录。');
    await access(canonical,constants.R_OK | constants.X_OK | (writable ? constants.W_OK : 0));
    // Windows 的 access 并不检查全部 ACL。额外打开目录、关闭句柄，不创建探针文件。
    const handle=await opendir(canonical);
    await handle.close();
    return {path:canonical,device:String(info.dev),inode:String(info.ino)};
  } catch (error) {
    if (error?.safeReason) throw error;
    if (['EPERM','EACCES'].includes(error?.code)) throw fail('denied',which+'访问权限不足。');
    throw fail('unreachable',which+'不可达，请确认目录仍然存在。');
  }
}

function services(ctx) {
  const registry=ctx.get('workspaceRegistry'), storage=ctx.get('sessionPersistence');
  const sessions=ctx.get('sessions'), agents=ctx.get('agents');
  methods(ctx,'waterfall');
  methods(registry,'get','list');
  methods(registry.environments,'mainDirectory');
  methods(storage,'stat','open');
  methods(sessions,'get');
  methods(agents,'get');
  return {registry,storage,sessions,agents,wd:ctx.get('workingDirectory'),controller:ctx.get('sessionController')};
}
function ownership(registry,id) {
  const owners=registry.list().filter(ws=>ws.accounts(id));
  if (owners.length>1) throw fail('ownership','会话登记到多个项目，无法安全移动。');
  return owners[0]?.id??null;
}
function destination(registry,projectId) {
  const target=registry.get(projectId);
  if (!target || target.id!==projectId) throw fail('target-unreachable','目标项目已不存在，请重新选择。');
  methods(target,'attachSession','detachSession','accounts');
  return {target,path:registry.environments.mainDirectory(target.defaultEnvironmentId)};
}
async function idle(ctx,svc,id,signal) {
  check(signal);
  let activity;
  try {activity=await ctx.waterfall('workspace/session-activity',{sessionId:id},async()=>[]);}
  catch {throw fail('unknown','无法核实会话活动，请稍后重新检查。');}
  check(signal);
  const agent=svc.agents.get(id), live=svc.sessions.get(id);
  if (!Array.isArray(activity)) throw fail('unknown','无法核实会话活动。');
  if (activity.length || agent && agent.status!=='idle') throw fail('busy','会话或关联任务仍在运行，请在空闲后移动。');
  if (live || agent) {
    if (!agent || !live || agent.id!==id || agent.session!==live || !has(agent,'runMaintenance')) {
      throw fail('busy','会话正在打开或被其他操作占用，请稍后重试。');
    }
  }
  return agent;
}

// 独立打开只读句柄核对真正落盘的前缀与生效目录，不能用内存中已切换的值代替。
async function history(storage,id) {
  const reader=await storage.open(id,'read');
  try {
    if (reader.header?.id!==id) throw stale();
    const {events}=await reader.read(0,Number.MAX_SAFE_INTEGER);
    if (!Array.isArray(events) || events.some((e,i)=>e?.seq!==i)) throw fail('history','无法核对会话历史。');
    return {header:reader.header,events};
  } finally {await reader.close();}
}

async function verifyHistory(svc,base,expectedPath,mayAppend) {
  const current=await history(svc.storage,base.header.id);
  const n=base.events.length;
  if (!isDeepStrictEqual(current.header,base.header) || !isDeepStrictEqual(current.events.slice(0,n),base.events) ||
      (!mayAppend && current.events.length!==n)) throw fail('history-changed','原始会话历史发生变化，请核对。');
  if (mayAppend) {
    const change=current.events.findLast(e=>e.type==='workspace-root/change')?.data;
    const stored=change?.cwd || current.header.cwd || svc.wd.defaultDirectory;
    if (change?.host || !same(stored,expectedPath)) throw fail('directory-unverified','持久化记录中的工作目录与预期不符。');
  }
}

async function snapshot(ctx,svc,sourceFor,id,request,signal) {
  check(signal);
  const {registry,storage,wd,sessions,controller}=svc;
  const row=await sourceFor(id,signal);
  if (!row || row.id!==id || row.missing || row.readFailed) throw fail('missing','会话缺失或无法完整读取，未执行移动。');
  if (row.running!==false) throw fail('busy','会话仍在运行或活动状态未知，已暂停移动。');
  const agent=await idle(ctx,svc,id,signal);
  const stored=await storage.stat(id,{signal});
  if (stored?.header?.id!==id || !stored.revision || stored.formatStatus!=='current') {
    throw fail('storage','会话尚未完整保存或存储格式不受支持。');
  }
  if (stored.header.origin==='subagent') throw fail('subagent','该会话由父任务管理，不能单独移动。');
  const original=ownership(registry,id);
  if (original!==(row.projectId??null) || registry.archivedSessionIds.includes(id)!==row.archived) throw stale();
  const source=original===null?null:registry.get(original);
  if (original!==null) methods(source,'detachSession','attachSession','insertSessionBefore');
  const {target,path}=destination(registry,request.projectId);
  const sync=request.switchDirectory;
  const intent=planMove(row,target.id,path,{syncWorkingDirectory:sync});
  if (!intent.originalPath || !isAbsolute(intent.originalPath)) throw fail('source-path','无法确定原执行目录。');
  if (sync) {
    if (row.archived) throw fail('archived','归档会话可仅改归属。若要同步切换执行目录，请先恢复。');
    if (row.workingDirectoryHost || agent && wd?.host?.(agent.session)) throw fail('remote','远程执行会话不能自动切换到本地目录。');
    methods(wd,'get','set','host');
    methods(sessions,'flush');
    if (!agent) methods(controller,'resolveAgent');
  }
  const dest=await directory(path,sync,'目标项目目录');
  if (!same(dest.path,path)) throw fail('target-replaced','目标登记路径已重定向，请重新注册项目后再试。');
  const previous=sync?await directory(intent.originalPath,true,'原执行目录'):null;
  // The host compares canonical paths and keeps the recorded spelling for a no-op.
  const redirected=sync && !same(previous.path,intent.originalPath);
  const change=sync && !same(previous.path,dest.path);
  if (original===target.id && !change) throw fail('unchanged','会话已经位于目标项目和所选目录，无需移动。');
  const index=source?.sessionIds.indexOf(id)??-1;
  if (source && index<0) throw stale();
  check(signal);
  return {
    view:{status:'ready',canMove:true,sessionId:id,title:row.title,sourceProjectId:original,targetProjectId:target.id,
      sourcePath:intent.originalPath,...(redirected?{resolvedSource:previous.path}:{}),targetPath:dest.path,switchDirectory:sync,keepId:true,
      message:change?'将同步切换执行目录，已打开的终端不会自动切换。':'只改变项目归属，保留原执行目录和历史，不移动项目文件。'},
    revision:stored.revision,archived:row.archived,createdAt:row.createdAt,originalHost:row.workingDirectoryHost??null,
    pinned:registry.pinnedSessionIds.includes(id),dest,previous,change,index,next:source?.sessionIds[index+1],
  };
}

async function setDirectory(svc,agent,path,signal) {
  await svc.wd.set(agent,path,signal);
  if (!same(svc.wd.get(agent.session),path) || svc.wd.host(agent.session)) {
    throw fail('directory-mismatch','宿主未切换到预期的本地目录。');
  }
  if (await svc.sessions.flush(agent.session)!==true) throw fail('flush','宿主未确认目录变更已写盘。');
}

function verifyRegistry(svc,intent,projectId) {
  const {registry}=svc, id=intent.view.sessionId;
  if (ownership(registry,id)!==projectId ||
      projectId!==null && !registry.get(projectId)?.sessionIds.includes(id) ||
      registry.archivedSessionIds.includes(id)!==intent.archived ||
      registry.pinnedSessionIds.includes(id)!==intent.pinned) throw stale();
}

async function readState(svc,sourceFor,id) {
  const row=await sourceFor(id);
  if (row?.id!==id || row.missing || row.readFailed || (row.projectId??null)!==ownership(svc.registry,id)) {
    throw fail('unverified','无法确认会话的实际项目和工作目录。');
  }
  return {projectId:row.projectId??null,workingDirectory:row.workingDirectory};
}

async function verify(svc,sourceFor,intent,base,projectId,path) {
  verifyRegistry(svc,intent,projectId);
  const actual=await readState(svc,sourceFor,intent.view.sessionId);
  if (actual.projectId!==projectId || !same(actual.workingDirectory,path)) throw stale();
  await verifyHistory(svc,base,path,intent.change);
  verifyRegistry(svc,intent,projectId);
  return actual;
}

// 不使用源请求的取消信号做补偿。禁止从第三方项目抢回会话，或改写其他操作刚设置的工作目录。
async function recover(svc,sourceFor,agent,intent,base,attempt,error) {
  const {registry,wd}=svc;
  const {sessionId:id,sourceProjectId:from,targetProjectId:to,sourcePath,targetPath}=intent.view;
  const failures=[];
  let changed=false;
  if (attempt.detach) {
    try {
      const owner=ownership(registry,id);
      if (owner===to && attempt.attach) {
        changed=true;
        await registry.get(to).detachSession(id);
      } else if (owner!==from && owner!==null) throw stale();
      if (from!==null && !ownership(registry,id)) {
        changed=true;
        const source=registry.get(from);
        if (!source) throw stale();
        await source.attachSession(id);
        if (intent.next && !source.accounts(intent.next)) throw fail('order','原排序锚点已不存在，请核对会话位置。');
        await source.insertSessionBefore(id,intent.next);
        if (source.sessionIds.indexOf(id)!==intent.index) throw fail('order','未能恢复原会话顺序。');
      }
    } catch (problem) {failures.push('项目归属或顺序回退失败。'+describe(problem).message);}
  }
  if (attempt.directory) {
    try {
      const current=wd.get(agent.session);
      if (!same(current,sourcePath)) {
        changed=true;
        if (!same(current,targetPath) || wd.host(agent.session)) throw stale();
        if (!isDeepStrictEqual(await directory(sourcePath,true,'原执行目录'),intent.previous)) throw stale();
        await setDirectory(svc,agent,intent.previous.path);
      }
    } catch (problem) {failures.push('执行目录回退失败。'+describe(problem).message);}
  }
  let actual;
  try {
    const restoredPath=attempt.directory && same(wd.get(agent.session),intent.previous.path)?intent.previous.path:sourcePath;
    actual=await verify(svc,sourceFor,intent,base,from,restoredPath);
  }
  catch (problem) {
    failures.push('回退结果未通过核对。'+describe(problem).message);
    try {actual=await readState(svc,sourceFor,id);} catch {actual={projectId:null,workingDirectory:null};}
  }
  const failure=describe(error), restored=failures.length===0;
  const status=!restored?'partial':changed?'restored':failure.reason==='scope-changed'?'reconfirm':'blocked';
  const message=[failure.message,restored?(changed?'已恢复原项目、顺序和执行目录。':'原项目和执行目录未变。')
    :'未能确认完整回退，请核对当前项目和执行目录。',...failures].join(' ');
  return {ok:false,status,sessionId:id,...actual,reason:failure.reason,message,restored,restoreError:failures.join(' ')||null};
}

async function commit(ctx,svc,sourceFor,agent,intent,base,signal) {
  const {registry}=svc;
  const {sessionId:id,sourceProjectId:from,targetProjectId:to,sourcePath,targetPath}=intent.view;
  const attempt={directory:false,detach:false,attach:false};
  try {
    const {path}=destination(registry,to);
    const source=from===null?null:registry.get(from);
    if (await idle(ctx,svc,id,signal)!==agent || !isDeepStrictEqual(await directory(path,intent.view.switchDirectory,'目标项目目录'),intent.dest)) throw stale();
    verifyRegistry(svc,intent,from);
    if (source && (source.sessionIds.indexOf(id)!==intent.index || source.sessionIds[intent.index+1]!==intent.next)) throw stale();
    const current=await readState(svc,sourceFor,id);
    if (!same(current.workingDirectory,sourcePath)) throw stale();
    if (intent.previous && !isDeepStrictEqual(await directory(sourcePath,true,'原执行目录'),intent.previous)) throw stale();
    if (intent.change) {
      if (svc.wd.host(agent.session)) throw stale();
      // 恢复 Agent 可以追加 DSH 自身的初始化事件。原历史必须保留。
      await verifyHistory(svc,base,sourcePath,true);
      if (!isDeepStrictEqual(await directory(sourcePath,true,'原执行目录'),intent.previous)) throw stale();
      check(signal);
      attempt.directory=true;
      await setDirectory(svc,agent,targetPath,signal);
      await verifyHistory(svc,base,targetPath,true);
    }
    if (await idle(ctx,svc,id,signal)!==agent) throw stale();
    const now=destination(registry,to);
    if (!same(now.path,targetPath) || !isDeepStrictEqual(await directory(now.path,intent.view.switchDirectory,'目标项目目录'),intent.dest)) throw stale();
    verifyRegistry(svc,intent,from);
    check(signal);
    if (from!==to) {
      if (source) {
        if (source.sessionIds.indexOf(id)!==intent.index || source.sessionIds[intent.index+1]!==intent.next) throw stale();
        attempt.detach=true;
        await source.detachSession(id);
      }
      check(signal);
      if (ownership(registry,id)!==null || !registry.get(to)) throw stale();
      attempt.detach=true;
      // attach 报错时归属不明，不得把其他窗口完成的登记当成自己的写入再撤销。
      await now.target.attachSession(id);
      attempt.attach=true;
    }
    const actual=await verify(svc,sourceFor,intent,base,to,intent.change?targetPath:sourcePath);
    return {ok:true,status:'done',sessionId:id,...actual,keepId:true,
      message:intent.change?'已切换归属与执行目录。现有终端仍使用原目录。':'已变更项目归属，执行目录和原会话历史保持不变。'};
  } catch (error) {
    return recover(svc,sourceFor,agent,intent,base,attempt,error);
  }
}

export function createDshMove(ctx,{sourceFor}) {
  const reviewed=new WeakMap(), moving=new Set();
  async function plan(id,options,signal) {
    try {
      if (!valid(id) || !options || !valid(options.projectId) ||
          Object.keys(options).some(key=>!['projectId','switchDirectory'].includes(key)) ||
          options.switchDirectory!==undefined && typeof options.switchDirectory!=='boolean') {
        throw fail('invalid','请选择有效的会话和已注册的目标项目。');
      }
      const request={projectId:options.projectId,switchDirectory:options.switchDirectory===true};
      const intent=await snapshot(ctx,services(ctx),sourceFor,id,request,signal);
      const candidate=structuredClone(intent.view);
      reviewed.set(candidate,{intent,request});
      return candidate;
    } catch (error) {
      return {status:'blocked',canMove:false,sessionId:valid(id)?id:null,...describe(error)};
    }
  }
  async function execute(candidate,signal) {
    const accepted=reviewed.get(candidate);
    reviewed.delete(candidate);
    if (!accepted || !isDeepStrictEqual(accepted.intent.view,candidate)) {
      return {status:'blocked',ok:false,reason:'invalid-plan',message:'移动计划无效、已修改或已使用，请重新确认。'};
    }
    const {intent,request}=accepted, id=intent.view.sessionId;
    if (moving.has(id)) return {status:'blocked',ok:false,sessionId:id,reason:'busy',message:'此会话正在移动，请稍后核对。'};
    moving.add(id);
    let claim,result;
    try {
      const svc=services(ctx);
      if (!isDeepStrictEqual(intent,await snapshot(ctx,svc,sourceFor,id,request,signal))) throw stale();
      const base=await history(svc.storage,id);
      if ((await svc.storage.stat(id,{signal}))?.revision!==intent.revision) throw stale();
      check(signal);
      let agent=svc.agents.get(id);
      if (intent.change && !agent) {
        // 采用 Host 自己的会话路由，复用原有 Agent 预设及生命周期。不启动模型轮次，不自行结束 Agent。
        const found=await svc.controller.resolveAgent(id);
        if (found?.error) throw found.error;
        agent=found?.agent;
        if (!agent || agent.id!==id || agent.session?.id!==id) throw stale();
      }
      if (agent) {
        methods(agent,'runMaintenance');
        result=await agent.runMaintenance(async control=>{
          const combined=control&&signal?AbortSignal.any([control,signal]):control||signal;
          return commit(ctx,svc,sourceFor,agent,intent,base,combined);
        });
      } else {
        // 未打开的会话仅改归属时不唤起 Agent。原生写句柄阻止其他写者和删除竞争，不追加任何事件。
        claim=await svc.storage.open(id,'write',{signal});
        if (claim.header?.id!==id || claim.access!=='write' ||
            (await svc.storage.stat(id,{signal}))?.revision!==intent.revision) throw stale();
        result=await commit(ctx,svc,sourceFor,undefined,intent,base,signal);
      }
    } catch (error) {
      const detail=describe(error);
      result={ok:false,sessionId:id,status:detail.reason==='scope-changed'?'reconfirm':'blocked',...detail};
    } finally {
      try {await claim?.close();}
      catch {
        result={...result,ok:false,status:'partial',reason:'release',message:'独占写句柄释放异常，请核对会话状态。 '+(result?.message||'')};
      }
      moving.delete(id);
    }
    return result;
  }
  return {plan,execute};
}
