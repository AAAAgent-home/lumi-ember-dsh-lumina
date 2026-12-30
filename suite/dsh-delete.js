// DSH 0.4.0-rc.1 / rc.2 JSONL 专用。禁止调用会自动 stop 的 workspaceRegistry.deleteSession。
// 写入只使用 persistence.reserveDeletion 返回的独占句柄。复用同版 Host 的登记清理与事件通知。
import { createSuite } from './host.js';
import { assessDeleteTargets, deleteScopeKey } from './archive-safety.js';

import { DSH_HOSTS } from './model.js';
const reason = (code, message, id) => Object.assign(new Error(message), {safeCode: code, blockingId:id});
const messageOf = error => error?.safeCode ? error.message : '宿主操作失败（' + (error?.code || error?.name || 'unknown') + '）';
const check = signal => {
  if (signal?.aborted) throw reason('cancelled', '删除请求已取消，已停止后续操作');
};
const idsOf = targets => targets.map(t => t.id);
const methods = (object, names) => names.every(name => typeof object?.[name] === 'function');
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && !['.','..'].includes(id);

function detect(ctx) {
  const packages = ctx.get('pluginPackages');
  let host;
  for (const name of ['dsh','dsh-workspace','dsh-session-persistence-jsonl']) {
    const pkg = packages?.packageOf('@deepseek-ai/' + name, ctx.baseUrl || import.meta.url);
    host ??= pkg?.version;
    if (!DSH_HOSTS.includes(host) || pkg?.version !== host) throw reason('version-unsupported', '无法核实 ' + name + ' 与受支持的宿主版本一致，已禁用永久删除');
  }
  const p = ctx.get('sessionPersistence'), w = ctx.get('workspaceRegistry');
  const sessions = ctx.get('sessions'), agents = ctx.get('agents');
  let backend;
  try { backend = JSON.parse(p?.persistenceId)[0]; } catch { /* 无法核实存储类型。 */ }
  if (p?.capabilities?.().delete !== true || typeof p.identity !== 'symbol'
      || backend !== 'jsonl'
      || !methods(p, ['list','stat','reserveDeletion','drainFlushed','listCheckedGenerations'])) {
    throw reason('storage-unsupported', '需要支持独占删除和完整清单校验的 JSONL 存储，当前存储不可安全删除');
  }
  let registryReady;
  try {
    registryReady = methods(w, ['list','enqueueOperation','forgetDeletedSessions','announceDeletion'])
      && Array.isArray(w.archivedSessionIds) && Array.isArray(w.pinnedSessionIds)
      && w.list().every(ws => typeof ws.id === 'string' && methods(ws,['accounts','getSessionHeaders']));
  } catch {
    throw reason('registry-unavailable','工作区列表暂时无法读取。请等会话列表加载完成，再点“重新检查”。');
  }
  if (!registryReady) {
    throw reason('registry-unsupported', '宿主缺少已核验的登记清理方法，无法在不停止任务的情况下删除');
  }
  if (!methods(ctx, ['waterfall']) || !methods(sessions, ['list','get']) || !methods(agents, ['get'])
      || !methods(ctx.get('sessionQuery'), ['observeSession'])) {
    throw reason('state-unsupported', '无法核验活动状态或完整日志，已禁用永久删除');
  }
  const search = ctx.get('sessionSearch');
  if (!methods(search, ['capabilities']) || typeof search.capabilities()?.enabled !== 'boolean'
      || (search.capabilities().enabled && !methods(search, ['searchSession']))) {
    throw reason('index-unsupported', '宿主无法核对检索索引，已禁用永久删除');
  }
  return {p,w,sessions,agents,search};
}

// RC1/RC2 Desktop's controller keeps only (await create/resume(...)).agent.
// Preserve the matching owner handle on this controller alone. Never acquire
// handles from the global registry, subagent factory or background jobs.
export function watchDesktopHandles(controller, handles) {
  const owner=controller?.agents, original=owner?.ctx;
  if (!original || !methods(original.agents,['create','resume'])) return;
  let watching=true;
  const scoped=new Proxy(original,{
    get(target,key) {
      if (key!=='agents') return Reflect.get(target,key,target);
      const service=target.agents;
      return new Proxy(service,{
        get(registry,method) {
          const fn=Reflect.get(registry,method,registry);
          if (method!=='create' && method!=='resume') return typeof fn==='function'?fn.bind(registry):fn;
          return async (...args)=>{
            const handle=await fn.apply(registry,args);
            if (watching && handle?.agent && typeof handle.dispose==='function') handles.set(handle.agent,handle);
            return handle;
          };
        }
      });
    }
  });
  owner.ctx=scoped;
  return ()=>{
    watching=false;
    if (owner.ctx===scoped) owner.ctx=original;
  };
}

function idleHandles(svc,plan,handles) {
  if (plan.blockedReason!=='idle-attached'||plan.issues?.length||!plan.attachedIds?.length) return;
  const found=[];
  for (const t of plan.targets) {
    const state=runtimeState(svc,t.id);
    if (state.running!==false || state.queued || state.attached!==t.attached || state.registered!==t.registered) return;
    if (!state.attached) continue;
    const agent=svc.agents.get(t.id), handle=handles.get(agent);
    if (!handle || handle.agent!==agent || agent.session!==svc.sessions.get(t.id) ||
        agent.session.header.origin==='subagent' || agent.phase?.kind!=='idle' ||
        agent.lifetimeSignal?.aborted!==false || agent.inbox.hasPending!==false) return;
    found.push(handle);
  }
  if (found.length===plan.attachedIds.length) return found;
}

// 仅有登记、无活会话且空闲的子代理保留展示，最终仍须在写入前获得全组独占锁。
function runtimeState({sessions,agents}, id) {
  try {
    const live = sessions.get(id), agent = agents.get(id);
    const explicit = typeof sessions.isLive === 'function' ? sessions.isLive(id) : false;
    const attached = live != null, registered = agent != null;
    const state = {attached, registered, queued:false, running:null};
    if (agent?.status === 'running' || explicit === true) return {...state, running:true};
    if (explicit !== false || (attached && (live.id !== id || live.header?.id !== id))) return state;
    if (registered) {
      if (agent.id !== id || agent.status !== 'idle' ||
          (agent.session != null && (!attached || agent.session?.id !== id))) return state;
      const inbox = agent.inbox;
      if (!Array.isArray(inbox?.nextStep) || !Array.isArray(inbox?.nextTurn)) return state;
      state.queued = !!(inbox.nextStep.length || inbox.nextTurn.length);
    }
    return {...state, running:false};
  } catch { return {running:null}; }
}

function runningNow(svc, id, record) {
  const now = runtimeState(svc, id);
  if (now.running === true) return true;
  // 快照后新挂接、队列变化、读取失败都不得被旧的空闲标记掩盖。
  if (now.running !== false || !record || now.attached !== record.attached ||
      now.registered !== record.registered || now.queued !== record.agentQueued) return null;
  return false;
}

function blocked(ids, error) {
  const selectedIds = Array.isArray(ids) ? [...new Set(ids.filter(validId))] : [];
  return {
    status:'blocked', canDelete:false, confirmCount:0, count:0, deleteCalls:0,
    selectedIds, targets:[], retainedIds:selectedIds, deletedIds:[], runningIds:[],
    missingIds:[], unknownIds:[], readFailedIds:[], sideConversationIds:[], subagentIds:[],
    blockingIds:validId(error?.blockingId)?[error.blockingId]:[],
    blockedReason:error?.safeCode || 'precheck-failed', message:messageOf(error), error:messageOf(error),
  };
}

function explanation(plan) {
  if (plan.runningIds?.length) return '会话或关联任务仍在运行。请等它结束，或手动处理后重新检查。';
  if (plan.missingIds?.length) return '会话或关联记录缺失。请刷新清单并核对这条记录的来源。';
  if (plan.readFailedIds?.length) return '无法验证完整记录。请等待保存完成并核对记录是否可读，再重新检查。';
  if (plan.unknownIds?.length) return '无法核实活动状态。请确认宿主连接正常，待会话状态稳定后重新检查。';
  if (plan.queuedIds?.length) return '仍有待处理输入。请先在对应会话核对队列，处理后重新检查。';
  if (plan.attachedIds?.length) return '会话已空闲，DSH 仍保留挂接。请保存草稿、切到待删范围外并关闭相关副窗，再重新检查。若仍占用，请等全部任务结束后正常重启 DSH，先别打开待删会话。';
  if (plan.blockedReason === 'subagent-requires-parent') return '子代理需随父会话删除。可先查看包含父会话及其他关联项的范围，再决定是否删除。';
  if (plan.blockedReason === 'cyclic-association') return '关联关系出现循环。请核对会话记录，修复前不能删除。';
  if (plan.blockedReason === 'invalid-association') return '无法确定关联记录归属，请核对父子关系后重新检查。';
  if (plan.blockedReason === 'scope-changed') return '会话记录或关联范围已变化，请重新检查并确认';
  if (plan.blockedReason === 'empty-selection') return '请先选择要删除的会话';
  return plan.error || '无法安全确认完整删除范围，已暂停';
}

// 只读对照官方列表与 JSONL 当前物理代。该版 list() 会省略损坏的头，可能导致级联范围不完整。
async function inventory(svc, signal) {
  const {p, sessions} = svc;
  const stored = await p.list({signal});
  const generations = await p.listCheckedGenerations(signal);
  const records = new Map(), paths = new Set();
  for (const {header, revision, location, formatStatus} of stored) {
    const id = header?.id;
    if (!validId(id) || records.has(id)) throw reason('inventory-invalid', '会话清单存在无效或重复 ID');
    if (location?.path) {
      if (paths.has(location.path)) throw reason('inventory-invalid','多个会话对应同一份日志。请核对清单。',id);
      paths.add(location.path);
    }
    records.set(id, {id, origin:header.origin, parentSession:header.parentSession, createdAt:header.createdAt,
      revision, running:null, readFailed:formatStatus !== 'current' || !location?.path || !revision});
  }
  if (generations.length !== paths.size || generations.some(g => !paths.delete(g.sourcePath))) {
    throw reason('inventory-incomplete', '存储清单与当前日志不一致，可能存在损坏或正在变化的记录，已停止删除');
  }
  for (const live of sessions.list()) {
    const {id,header} = live;
    const known = records.get(id);
    if (!validId(id) || header?.id !== id || known?.listed || known &&
        (known.parentSession !== header.parentSession || known.origin !== header.origin)) {
      throw reason('lifecycle-changed', '活动会话与存储头不一致，请等待保存完成并重新检查。', id);
    }
    records.set(id, {...known,id,origin:header.origin,parentSession:header.parentSession,createdAt:header.createdAt,listed:true,running:null});
  }
  return records;
}

// DSH 的父会话目录只投影本会话创建的子代理，不含普通分叉继承的目录。
// 目录提供核查线索和名称，绝不凭它扩大删除范围。外部执行没有本地会话。
function matchesHeader(rec, header) {
  return header?.id === rec.id && header.createdAt === rec.createdAt &&
    header.origin === rec.origin && header.parentSession === rec.parentSession;
}

// sessionIds 会隐去未编入索引的持久登记。用 accounts 核对归属，用公开索引核对关联。
// 只检查已选范围及被索引指向的直接后代。不依据单方索引扩删，也不要求子代理有项目。
function verifyRegistrations({w}, records, targets, removed) {
  const ids = new Set(idsOf(targets)), owners = new Map();
  const mismatch = id => { throw reason('registry-mismatch',
    '工作区登记、归档或会话索引与正文不一致。请刷新后核对该会话的项目与父子关系。',id); };
  for (const workspace of w.list()) {
    const indexed = new Set();
    for (const header of workspace.getSessionHeaders()) {
      const id = header.id;
      if (removed.has(id)) continue; // 同一组中刚删的子项在整组写完后统一清退登记。
      if (!ids.has(id)) {
        if (ids.has(header.parentSession) && ['side','subagent'].includes(header.origin)) mismatch(id);
        continue;
      }
      const rec = records.get(id);
      if (!rec || !matchesHeader(rec,header) || owners.has(id)) mismatch(id);
      owners.set(id,workspace.id);
      indexed.add(id);
    }
    for (const id of ids) if (workspace.accounts(id) !== indexed.has(id)) mismatch(id);
  }
  for (const id of ids) {
    const rec = records.get(id);
    if (!rec || rec.readFailed || rec.missing) continue;
    if ((rec.projectId ?? null) !== (owners.get(id) ?? null) ||
        rec.archived !== w.archivedSessionIds.includes(id)) mismatch(id);
  }
}

async function observedSource(ctx, view, rec, signal) {
  const {id} = rec;
  const lease = await ctx.get('sessionQuery').observeSession(id,{signal});
  try {
    const row = await view.read(id,lease);
    // view.read 的摘要头来自 stat。还须单独核对本次读取正文的观察租约。
    if (!matchesHeader(rec,lease.header) || lease.source !== (row.live ? 'live' : 'prepared') ||
        (!row.live && lease.revision !== rec.revision)) return {...row,readFailed:true};
    const projected = lease.projections?.values;
    const inbox = projected?.inbox, catalog = projected?.subagentCatalog;
    const identity = projected?.subagent;
    const own = row.origin === 'subagent' && identity?.seq >= lease.inheritedEventCount;
    const title = own && (!row.title || row.title === id) && identity.label ? identity.label : row.title;
    if (lease.projections?.error || !Array.isArray(inbox?.['next-turn']) || !Array.isArray(inbox?.['next-step'])
        || !Array.isArray(catalog)) return {...row,title,readFailed:true};
    return {...row,title,catalog,queued:!!(inbox['next-turn'].length || inbox['next-step'].length)};
  } finally { lease[Symbol.dispose](); }
}

async function inspect(ctx, svc, sourceFor, rec, signal, view, records, removed) {
  const {p} = svc;
  const {id} = rec;
  check(signal);
  const before = runtimeState(svc,id);
  const state = {...rec,...before, agentQueued:before.queued, running:null};
  try {
    const current = view ? await observedSource(ctx,view,rec,signal) : await sourceFor(id, signal);
    Object.assign(state, {title:current?.title, projectId:current?.projectId, archived:current?.archived,
      workingDirectory:current?.workingDirectory});
    state.queued ||= current?.queued === true;
    for (const entry of current?.catalog || []) {
      if (entry.mode === 'external') continue;
      if (!validId(entry.id) || !['one-shot','continuable','unknown'].includes(entry.mode)) {
        state.invalidAssociation = true;
        continue;
      }
      if (removed.has(entry.id)) continue; // 仅跳过当前已加锁、已成功移除且尚待清理的后代。
      const child = records.get(entry.id);
      if (!child) {
        (state.subagentIds ||= []).push(entry.id); // 缺失必须暂停，不能悄悄漏掉。
      } else if (child.origin !== 'subagent' || child.parentSession !== id ||
                 child.createdAt !== entry.createdAt) {
        state.invalidAssociation = true;
      }
    }
    let activity;
    try {
      activity = await ctx.waterfall('workspace/session-activity', {sessionId:id}, () => Promise.resolve([]));
    } catch { /* 未知状态拒绝删除 */ }
    const after = runtimeState(svc,id);
    if (Array.isArray(activity)) {
      state.activityKinds = [...new Set(activity.map(a=>['turn','job','schedule','subagent'].includes(a?.kind)?a.kind:'other'))];
    }
    if (current?.running === true || before.running === true || after.running === true || state.activityKinds?.length) {
      return {...state,running:true};
    }
    if (rec.readFailed) return state;
    const stored = await p.stat(id, {signal});
    if (!stored || current?.missing) return {...state,missing:true};
    if (current?.id !== id || current.readFailed || !matchesHeader(rec,stored.header) ||
        stored.revision !== rec.revision || stored.formatStatus !== 'current' ||
        (Object.hasOwn(current,'origin') && (current.origin ?? null) !== (rec.origin ?? null)) ||
        (Object.hasOwn(current,'parentSession') && (current.parentSession ?? null) !== (rec.parentSession ?? null))) {
      return {...state,readFailed:true};
    }
    if (before.running === false && after.running === false && current.running === false &&
        Array.isArray(activity) && current.live === before.attached && !!rec.listed === before.attached &&
        before.attached === after.attached && before.registered === after.registered && before.queued === after.queued) {
      state.running = false;
    }
    return state;
  } catch {
    check(signal);
    return {...state,readFailed:true};
  }
}

// 仅清理已经消失的记录。调用方不持有登记操作队列，避免在队列内部再次排队。
async function reconcile(svc, attempted) {
  const {p,w,search,sessions} = svc;
  const {gone,remaining} = await w.enqueueOperation(() => w.forgetDeletedSessions(attempted));
  if (gone.length) w.announceDeletion(gone);
  p.drainFlushed();
  for (const id of gone) {
    if (await p.stat(id) || sessions.get(id) || w.archivedSessionIds.includes(id) ||
        w.pinnedSessionIds.includes(id) || w.list().some(ws => ws.accounts(id))) {
      throw reason('registry-mismatch', '会话正文与登记清单未完全同步，请刷新并核对登记，暂勿重复删除。', id);
    }
    if (search?.capabilities().enabled) {
      // 对单个 ID 请求 ensure。仅接受宿主明确回复该记录不存在。
      try { await search.searchSession({sessionId:id,query:'lumina-verify',limit:1}); }
      catch (error) {
        if (error?.code === 'SESSION_SEARCH_SESSION_NOT_FOUND') continue;
        throw reason('index-read-failed', '无法核对删除后的检索索引，请检查索引状态，暂勿重复删除。', id);
      }
      throw reason('index-mismatch', '检索索引仍保留已删会话，请等待同步并核对搜索结果，暂勿重复删除。', id);
    }
  }
  if (remaining.length || gone.length !== attempted.length || attempted.some(id => !gone.includes(id))) {
    throw reason('group-incomplete', '部分记录仍在，已停止后续删除');
  }
}

// 每个服务实例只接受由自己生成、未修改且未消费的计划。HTTP 的显式确认与令牌由入口验证。
export function createDshDelete(ctx, {sourceFor, inspection}, handles=new WeakMap()) {
  const releasable=new WeakMap();
  let initial, busy = false;
  // 启动时工作区清单可能尚未生成。只锚定已有存储身份，每次手动预检重新核实服务能力。
  try {
    const identity = ctx.get('sessionPersistence')?.identity;
    if (typeof identity === 'symbol') initial = identity;
  } catch { /* 未取得可用存储时不生成计划。 */ }
  const reviewed = new WeakMap();
  function services() {
    const current = detect(ctx);
    initial ??= current.p.identity;
    if (current.p.identity !== initial) throw reason('store-changed', '会话存储已切换，请重新加载插件后检查');
    return current;
  }

  function operation(svc, removed = new Set()) {
    let records = new Map();
    const host = {
      record: id => records.get(id),
      sessions: {list: () => [...records.values()], isLive: id => runningNow(svc,id,records.get(id))},
    };
    const suite = createSuite(host);
    async function refresh(ids, signal, verifyOnly = false) {
      check(signal);
      services();
      try { records = await inventory(svc, signal); }
      catch (error) {
        check(signal);
        if (error?.safeCode) throw error;
        throw reason('inventory-unavailable', '无法读取完整会话清单，已停止删除');
      }
      if (verifyOnly) return;
      const view = inspection ? await inspection(signal) : null;
      // 先按精确的 parentSession + origin 找出递归范围，再逐条验证完整会话，拒绝读取失败。
      const targets = suite.deleteTargets(ids).targets;
      for (const {id} of targets) {
        const rec = records.get(id);
        if (rec) records.set(id, await inspect(ctx, svc, sourceFor, rec, signal, view, records, removed));
      }
      check(signal);
      verifyRegistrations(svc,records,targets,removed);
    }
    return {host, suite, refresh};
  }

  // 子代理在最后一次刷盘完成后由原持有者解绑。只在用户发起的只读预检中短暂观察；
  // 不取得句柄、不停止任务、不等待写锁。确认后的所有路径仍遇阻立即停下。
  async function reviewSettling(svc, {suite,refresh}, ids, signal) {
    await refresh(ids,signal);
    const first = suite.planDelete(ids);
    if (first.blockedReason !== 'idle-attached' || first.issues.length) return first;
    const pending = first.targets.filter(t => t.attached && (!t.registered || t.relation === 'subagent'));
    if (!pending.length) return first;
    for (let step=0;step<10;step++) {
      const states = new Map(pending.map(t => [t.id,runtimeState(svc,t.id)]));
      if ([...states.values()].some(s => s.running !== false || s.queued)) {
        // 已观察到活动、排队或未知状态，不准之后的一次空闲读覆盖它。
        const targets = first.targets.map(t => states.has(t.id) ? {...t,...states.get(t.id)} : t);
        return {...first,targets,...assessDeleteTargets({...first,targets})};
      }
      if ([...states.values()].every(s => !s.attached)) break;
      await new Promise(done=>setTimeout(done,30));
      check(signal);
    }
    // 自然解绑只意味着可以重新取证。范围变化时保留原选择，要求用户另行检查。
    await refresh(ids,signal);
    const latest = suite.planDelete(ids);
    if (latest.canDelete && deleteScopeKey(first.targets) !== deleteScopeKey(latest.targets)) {
      return {...latest,canDelete:false,blockedReason:'scope-changed'};
    }
    return latest;
  }

  async function plan(ids, signal) {
    try {
      if (!Array.isArray(ids) || !ids.length || !ids.every(validId)) throw reason('invalid-selection', '请选择有效的会话');
      const svc = services();
      const candidate = await reviewSettling(svc,operation(svc),ids,signal);
      if (candidate.requiredParentIds.length) {
        candidate.requiredParents = [];
        for (const id of candidate.requiredParentIds) {
          let title;
          try {
            const row = await sourceFor(id,signal);
            if (row?.id === id && !row.missing && !row.readFailed) title = row.title;
          } catch { check(signal); }
          candidate.requiredParents.push({id,title});
        }
      }
      candidate.liveIds = candidate.targets.filter(t => t.attached).map(t => t.id);
      if (!candidate.canDelete) {
        candidate.canDelete = false;
        candidate.status = 'paused';
        candidate.message = candidate.error = explanation(candidate);
        const group=idleHandles(svc,candidate,handles);
        if (group) releasable.set(candidate,{group,key:deleteScopeKey(candidate.targets),ids:[...candidate.selectedIds]});
      } else {
        reviewed.set(candidate, structuredClone(candidate));
      }
      return candidate;
    } catch (error) { return blocked(ids,error); }
  }

  async function execute(candidate, signal) {
    const accepted = reviewed.get(candidate);
    reviewed.delete(candidate);
    let valid = false;
    try {
      valid = !!accepted && candidate.canDelete === true && candidate.status === 'ready' &&
        candidate.confirmCount === accepted.confirmCount &&
        JSON.stringify(candidate.selectedIds) === JSON.stringify(accepted.selectedIds) &&
        JSON.stringify(candidate.targets) === JSON.stringify(accepted.targets);
    } catch { /* 计划快照格式已被破坏。 */ }
    if (!valid) {
      return blocked([], reason('invalid-plan', '删除计划无效、已变更或已使用，请重新检查并确认'));
    }
    const {selectedIds,targets} = accepted;
    if (busy) return blocked(selectedIds, reason('busy', '其他删除正在执行，请稍后重新检查'));
    busy = true;
    const locks = new Map(), attempted = [], removed = new Set(), releaseFailedIds = [];
    let result;
    try {
      const svc = services(), {host,suite,refresh} = operation(svc,removed);
      host.refreshDeleteState = async (ids, phase) => {
        if (phase === 'verify') return refresh([], undefined, true);
        if (phase === 'commit' && !locks.size) {
          // 在任何一个分组写入前，必须先持有确认范围中所有成员的写锁。
          for (const id of idsOf(targets).sort()) {
            check(signal);
            let reservation;
            try { reservation = await svc.p.reserveDeletion(id,{signal}); }
            catch (error) {
              check(signal);
              const code = error?.code || error?.name;
              const detail = /^[A-Za-z0-9_/-]{1,80}$/.test(code) ? '（'+code+'）' : '';
              throw reason('reservation-failed', '未取得整批独占写锁'+detail+'。请等待保存完成，并关闭仍占用这条记录的其他窗口或实例后重新检查。', id);
            }
            locks.set(id,reservation);
            if (reservation?.id !== id || !methods(reservation,['delete','release'])) {
              throw reason('invalid-reservation','宿主未返回匹配的独占删除句柄',id);
            }
          }
        }
        await refresh(ids, signal);
      };
      host.deleteGroup = async (_root, ids) => {
        const group = [];
        let failure, stoppedAt;
        try {
          // 先删除后代。若前一项成功、下一项失败，保留仍有后代的父记录。
          for (const id of [...ids].reverse()) {
            stoppedAt = id;
            const rest = targets.filter(t => !removed.has(t.id)).map(t =>
              ({...t, children:t.children.filter(c => !removed.has(c.id))}));
            const roots = selectedIds.filter(s => !removed.has(s));
            if (group.length) await refresh(roots,signal);
            const latest = suite.planDelete(roots);
            if (!latest.canDelete) {
              const blocking = [latest.runningIds,latest.missingIds,latest.readFailedIds,latest.unknownIds,
                latest.queuedIds,latest.attachedIds].flat().find(validId);
              throw reason(latest.blockedReason || 'scope-changed',explanation(latest),blocking);
            }
            if (deleteScopeKey(rest) !== deleteScopeKey(latest.targets)
                || !locks.has(id) || removed.has(id) || !latest.targets.some(t => t.id === id)) {
              throw reason('scope-changed','执行前状态或影响范围已发生变化，已停止后续操作');
            }
            check(signal);
            group.push(id);
            attempted.push(id);
            await locks.get(id).delete();
            removed.add(id);
          }
        } catch (error) { failure = reason(error?.safeCode || 'group-failed', messageOf(error), error?.blockingId || stoppedAt); }
        if (group.length) {
          // 即使请求被取消或持久化中途报错，也只对实际消失的 ID 清理登记并核验。
          try { await reconcile(svc,group); }
          catch (error) {
            failure = reason(error?.safeCode || 'group-failed', [failure?.message, messageOf(error)].filter(Boolean).join(' / '),
              error?.blockingId || failure?.blockingId || stoppedAt);
          }
        }
        if (failure) throw failure;
      };
      result = await suite.executeDelete(accepted, {
        confirm: (_ids, plan) => plan.canDelete && deleteScopeKey(plan.targets) === deleteScopeKey(accepted.targets),
      });
    } catch (error) { result = blocked(selectedIds,error); }
    finally {
      for (const [id,reservation] of locks) {
        try { await reservation.release(); } catch { releaseFailedIds.push(id); }
      }
      busy = false;
    }
    const outcome = {...result, groupCalls:result.deleteCalls, deleteCalls:attempted.length, attemptedIds:attempted, reservedCount:locks.size};
    if (releaseFailedIds.length) {
      outcome.status = result.deletedIds.length ? 'partial' : 'blocked';
      outcome.releaseFailedIds = releaseFailedIds;
      outcome.error = [result.error,'部分独占写锁释放失败，需检查宿主状态'].filter(Boolean).join(' / ');
    }
    if (outcome.status !== 'deleted') outcome.message = explanation(outcome);
    return outcome;
  }
  async function releaseIdle(candidate,signal) {
    const saved=releasable.get(candidate);
    releasable.delete(candidate);
    const changed=()=>reason('scope-changed','占用或会话范围已变化，请重新检查。没有删除会话。');
    if (!saved || busy) throw changed();
    busy=true;
    try {
      const svc=services();
      const latest=await reviewSettling(svc,operation(svc),saved.ids,signal);
      check(signal);
      if (deleteScopeKey(latest.targets)!==saved.key) throw changed();
      const group=idleHandles(svc,latest,handles);
      if (!group || group.length!==saved.group.length || group.some((h,i)=>h!==saved.group[i])) throw changed();
      // RC1/RC2 invalidate the lifetime signal synchronously on disposal.
      // No await between the final idle/queue checks and starting teardown.
      const results=await Promise.allSettled(group.map(async h=>h.dispose()));
      if (results.some(r=>r.status==='rejected') || group.some(h=>svc.sessions.get(h.agent.id)||svc.agents.get(h.agent.id)))
        throw reason('release-failed','空闲占用未完全释放，请重新检查。没有删除会话。');
      return {released:group.length,deleteCalls:0};
    } finally {busy=false;}
  }
  return {plan,execute,canRelease:plan=>releasable.has(plan),releaseIdle};
}
