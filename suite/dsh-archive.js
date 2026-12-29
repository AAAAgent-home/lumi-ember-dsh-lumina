// 只通过 DSH 原生归档和恢复 API 写入。retainOnArchive 是服务级策略，此模块从不改变它。
import {lstat,realpath,stat} from 'node:fs/promises';
import {dirname,isAbsolute,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const fail=(reason,message)=>Object.assign(new Error(message),{safeReason:reason});
const valid=id=>typeof id==='string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && !['.','..','constructor','prototype','__proto__'].includes(id);
const check=signal=>{if(signal?.aborted)throw fail('cancelled','操作已取消，未继续处理其余会话。');};
const changed=()=>fail('changed','会话归属、目录、归档状态或关联工作树已有变化，请刷新后核对。');
const protectedError=()=>fail('retention-required',
  '会话关联独立 Git 工作树，无法确认归档后会保留。请先在 DSH 工作树服务中启用并核实 retainOnArchive，再重新操作。该设置影响同一服务下的所有会话，流眄不会代为修改。');
const treeUnavailable=()=>fail('worktree-unavailable','无法核实关联工作树及其目录，已暂停归档。请先检查工作树是否可访问。');

function describe(error) {
  if (error?.safeReason) return {reason:error.safeReason,message:error.message};
  const code=String(error?.code || error?.name || 'unknown');
  const suffix=/^[A-Za-z0-9_./-]{1,72}$/.test(code)?'（'+code+'）':'';
  if (/ACTIVE|BUSY|WRITER/i.test(code)) return {reason:'busy',message:'宿主报告会话仍在运行或被占用。'+suffix};
  return {reason:'host-error',message:'宿主操作失败，已停止后续处理。'+suffix};
}

function policy(ctx) {
  const service=ctx.get('worktrees');
  try {
    if (typeof service?.cleanupOf==='function' && service.config?.retainOnArchive?.get?.()===true) return;
  } catch { /* 不能依赖未核实的服务配置。 */ }
  throw protectedError();
}

// 同一工作树的另一个会话可能只是切换过目录，在其 worktree 投影和日志中都没有创建记录。
async function linkedRoot(cwd) {
  if (!cwd || !isAbsolute(cwd)) return null;
  let dir;
  try {dir=await realpath(cwd);}
  catch (error) {if(error?.code==='ENOENT')return null;throw treeUnavailable();}
  for (;;) {
    try {
      const marker=await lstat(join(dir,'.git'));
      if (marker.isFile() || marker.isSymbolicLink()) return dir;
    } catch (error) {if(error?.code!=='ENOENT')throw treeUnavailable();}
    const parent=dirname(dir);
    if (parent===dir) return null;
    dir=parent;
  }
}

async function checkout(path) {
  try {
    if (!isAbsolute(path)) throw treeUnavailable();
    const canonical=await realpath(path);
    if (relative(path,canonical)!=='') throw treeUnavailable();
    const root=await stat(canonical,{bigint:true});
    const git=await lstat(join(canonical,'.git'),{bigint:true});
    if (!root.isDirectory() || !git.isFile()) throw treeUnavailable();
    return {path:canonical,root:[String(root.dev),String(root.ino)],git:[String(git.dev),String(git.ino)]};
  } catch {throw treeUnavailable();}
}

async function protection(ctx,row,signal) {
  const service=ctx.get('worktrees'), query=ctx.get('sessionQuery');
  const live=ctx.get('sessions')?.get(row.id);
  if (live && service?.sessionState) {
    const state=service.sessionState(live);
    if (state.creation || state.restoration || state.waiting) throw fail('worktree-busy','工作树仍在创建、恢复或等待中，请完成后重新归档。');
  }
  if (typeof query?.observeSession!=='function') throw treeUnavailable();
  const observation=await query.observeSession(row.id,{signal});
  const paths=new Set();
  try {
    if (observation.header?.id!==row.id || !Array.isArray(observation.events)) throw treeUnavailable();
    const projections=observation.projections?.values;
    if (service && !Array.isArray(projections?.worktree)) throw treeUnavailable();
    for (const entry of projections?.worktree ?? []) {
      if (!entry?.worktree?.path || typeof entry.owned!=='boolean') throw treeUnavailable();
      paths.add(entry.worktree.path);
    }
    // 交叉核对原始记录，避免服务未启动或投影缺失时漏掉仍由本会话拥有的检出。
    for (const event of observation.events) {
      if (event.type==='plugin:worktree/created') {
        if (!event.data?.path || event.ignorable!==true) throw treeUnavailable();
        paths.add(event.data.path);
      }
    }
  } finally {observation[Symbol.dispose]();}
  check(signal);
  const linked=await linkedRoot(row.workingDirectory);
  if (linked) paths.add(linked);
  if (!paths.size) return [];
  policy(ctx);
  const byPath=new Map();
  for (const path of paths) {
    check(signal);
    const tree=await checkout(path);
    byPath.set(tree.path,tree);
  }
  return [...byPath.values()].sort((a,b)=>a.path.localeCompare(b.path));
}

async function idle(ctx,id) {
  const agent=ctx.get('agents')?.get(id);
  let list;
  try {list=await ctx.waterfall('workspace/session-activity',{sessionId:id},async()=>[]);} catch { /* 下面拒绝。 */ }
  if (!Array.isArray(list)) throw fail('unknown','无法核实会话活动，请稍后重新检查。');
  if (list.length || agent && agent.status!=='idle') throw fail('busy','会话或关联任务仍在运行，请空闲后再归档。');
}

async function current(ctx,registry,sourceFor,id,archiving,signal) {
  check(signal);
  const row=await sourceFor(id,signal);
  if (row?.id!==id || row.missing || row.readFailed) throw fail('read-failed','会话缺失或无法完整读取，请刷新后重新选择。');
  if (typeof row.archived!=='boolean' || registry.archivedSessionIds.includes(id)!==row.archived) throw changed();
  let trees=[];
  if (archiving && !row.archived) {
    if (row.running!==false) throw fail('busy','会话仍在运行或活动状态未知，请空闲后重新核对。');
    await idle(ctx,id);
    trees=await protection(ctx,row,signal);
  }
  check(signal);
  return {id,archived:row.archived,owner:row.projectId??null,cwd:row.workingDirectory,createdAt:row.createdAt,trees};
}

// DSH 在归档事件中安排异步检查。只观察 cleanupOf，不发起任何清理。
// 0.4.0-rc.1 的空候选检查完成后会直接移除 attempt，此时按 revision 等待可返回 null。
async function settled(ctx,id,protectedTree) {
  const service=ctx.get('worktrees');
  if (typeof service?.cleanupOf!=='function') {
    if (protectedTree) throw protectedError();
    return 'not-applicable';
  }
  let attempt=await service.cleanupOf(id,null);
  if (attempt?.status==='scheduled') {
    if (!Number.isSafeInteger(attempt.revision)) throw treeUnavailable();
    const revision=attempt.revision;
    attempt=await service.cleanupOf(id,revision);
    if (!attempt) attempt=await service.cleanupOf(id,null);
    if (attempt && attempt.revision!==revision) throw changed();
  }
  if (attempt===null) return 'none';
  if (attempt?.status==='retained') return 'retained';
  if (attempt?.status==='removed') throw fail('removed','宿主报告工作树已被移除，请核实当前目录与分支。');
  throw fail('cleanup-unverified','工作树异步处理未能确认保留，请核对目录和宿主日志。');
}

async function verify(ctx,registry,sourceFor,entry,archiving,checks) {
  const {id,trees}=entry;
  const status=await settled(ctx,id,trees.length>0);
  checks.push({id,status});
  if (trees.length) policy(ctx);
  for (const previous of trees) if (!isDeepStrictEqual(await checkout(previous.path),previous)) throw changed();
  const row=await current(ctx,registry,sourceFor,id,false);
  if (row.archived!==archiving || row.owner!==entry.owner || row.cwd!==entry.cwd || row.createdAt!==entry.createdAt ||
      archiving && registry.pinnedSessionIds.includes(id)) throw changed();
}

export function createDshArchive(ctx,{sourceFor}) {
  let pending=false;
  async function run(ids,archiving,signal) {
    const selected=Array.isArray(ids)?[...new Set(ids)]:[];
    const completedIds=[],attemptedIds=[],changedIds=[],cleanupChecks=[],protectedIds=[];
    const trees=new Map();
    const action=archiving?'归档':'恢复';
    const finish=error=>{
      const details=error?describe(error):null;
      const status=error?(completedIds.length || changedIds.length?'partial':'blocked'):'done';
      const failedIds=selected.filter(id=>valid(id)&&!completedIds.includes(id));
      const count=completedIds.length;
      const message=details
        ? (count?'已核实'+action+' '+count+' 条。':'')+details.message+
          (changedIds.some(id=>!completedIds.includes(id))?' 部分状态已变更但未通过核验，请刷新并核对项目和工作树。':'')
        : '已'+action+' '+count+' 条会话。'+(trees.size?'已核实保留 '+trees.size+' 个独立工作树。':'');
      return {status,completedIds,failedIds,attemptedIds,changedIds,protectedIds,worktreeCount:trees.size,cleanupChecks,message,
        ...(details?{reason:details.reason}:{})};
    };
    if (!selected.length || !selected.every(valid)) return finish(fail('invalid','请选择有效的会话。'));
    if (pending) return finish(fail('busy','其他归档或恢复仍在处理，请稍后刷新再试。'));
    pending=true;
    try {
      const registry=ctx.get('workspaceRegistry');
      if (typeof registry?.archiveSession!=='function' || typeof registry?.unarchiveSession!=='function' ||
          !Array.isArray(registry.archivedSessionIds) || !Array.isArray(registry.pinnedSessionIds)) {
        throw fail('unavailable','宿主未提供可核实的原生归档和恢复服务。');
      }
      const entries=[];
      // 先核实整批，再逐项重读。遇到一个无法保留的工作树时不先归档普通会话。
      for (const id of selected) {
        const entry=await current(ctx,registry,sourceFor,id,archiving,signal);
        entries.push(entry);
        if (entry.trees.length) protectedIds.push(id);
        for (const tree of entry.trees) trees.set(tree.path,tree);
      }
      if (trees.size) policy(ctx);
      for (const entry of entries) {
        const {id}=entry;
        const latest=await current(ctx,registry,sourceFor,id,archiving,signal);
        if (!isDeepStrictEqual(entry,latest)) throw changed();
        let error;
        if (latest.archived!==archiving) {
          check(signal);
          if (trees.size) policy(ctx);
          attemptedIds.push(id);
          try {
            if (archiving) await registry.archiveSession(id);
            else await registry.unarchiveSession(id);
          } catch (failure) {error=failure;}
          if (registry.archivedSessionIds.includes(id)===archiving) changedIds.push(id);
          else throw error || changed();
        }
        // 已提交的记录即使请求取消也要等待结果，不以宿主 Promise 成功替代回读。
        await verify(ctx,registry,sourceFor,entry,archiving,cleanupChecks);
        completedIds.push(id);
        if (error) throw error;
      }
      // 共享目录在最后一个引用归档后再核验一次。
      for (const tree of trees.values()) if (!isDeepStrictEqual(await checkout(tree.path),tree)) throw changed();
      return finish();
    } catch (error) {return finish(error);}
    finally {pending=false;}
  }
  return {archive:(ids,signal)=>run(ids,true,signal),restore:(ids,signal)=>run(ids,false,signal)};
}
