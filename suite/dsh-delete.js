// DSH 0.4.0-rc.1 JSONL 专用。禁止调用会自动 stop 的 workspaceRegistry.deleteSession。
// 写入只使用 persistence.reserveDeletion 返回的独占句柄。复用同版 Host 的登记清理与事件通知。
import { createSuite } from './host.js';
import { deleteScopeKey } from './archive-safety.js';

const VERSION = '0.4.0-rc.1';
const reason = (code, message) => Object.assign(new Error(message), {safeCode: code});
const messageOf = error => error?.safeCode ? error.message : '宿主操作失败（' + (error?.code || error?.name || 'unknown') + '）';
const check = signal => {
  if (signal?.aborted) throw reason('cancelled', '删除请求已取消，已停止后续操作');
};
const idsOf = targets => targets.map(t => t.id);
const methods = (object, names) => names.every(name => typeof object?.[name] === 'function');
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && !['.','..'].includes(id);

function detect(ctx) {
  const packages = ctx.get('pluginPackages');
  for (const name of ['dsh','dsh-workspace','dsh-session-persistence-jsonl']) {
    const pkg = packages?.packageOf('@deepseek-ai/' + name, ctx.baseUrl || import.meta.url);
    if (pkg?.version !== VERSION) throw reason('version-unsupported', '无法核实 ' + name + ' 为 ' + VERSION + '，已禁用永久删除');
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
  if (!methods(w, ['list','enqueueOperation','forgetDeletedSessions','announceDeletion'])
      || !Array.isArray(w.archivedSessionIds) || !Array.isArray(w.pinnedSessionIds)
      || !w.list().every(ws => typeof ws.accounts === 'function')) {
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

function active({sessions,agents}, id) {
  try {
    if (sessions.get(id) != null || agents.get(id) != null) return true;
    // 0.4 的 SessionStore 以 get 读取 live；同时尊重显式 isLive 的宿主。
    if (typeof sessions.isLive !== 'function') return false;
    const live = sessions.isLive(id);
    return typeof live === 'boolean' ? live : null;
  } catch { return null; }
}

function blocked(ids, error) {
  const selectedIds = Array.isArray(ids) ? [...new Set(ids.filter(validId))] : [];
  return {
    status:'blocked', canDelete:false, confirmCount:0, count:0, deleteCalls:0,
    selectedIds, targets:[], retainedIds:selectedIds, deletedIds:[], runningIds:[],
    missingIds:[], unknownIds:[], readFailedIds:[], sideConversationIds:[], subagentIds:[],
    blockedReason:error?.safeCode || 'precheck-failed', message:messageOf(error), error:messageOf(error),
  };
}

function explanation(plan) {
  if (plan.liveIds?.length) return '整批已暂停。仍有会话在使用中，请先手动结束或关闭后重新检查';
  if (plan.runningIds?.length) return '整批已暂停。会话或关联任务仍在运行，请手动停止或取消勾选后重新检查';
  if (plan.missingIds?.length) return '会话或关联记录缺失，请刷新后重新选择';
  if (plan.readFailedIds?.length) return '无法读取或验证完整记录，已拒绝删除';
  if (plan.unknownIds?.length) return '无法核实会话活动状态，已拒绝删除';
  if (plan.blockedReason === 'subagent-requires-parent') return '子代理仍有父会话，只能随父会话一并删除';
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
    if (location?.path) paths.add(location.path);
    records.set(id, {id, origin:header.origin, parentSession:header.parentSession,
      revision, running:null, readFailed:formatStatus !== 'current' || !location?.path || !revision});
  }
  if (generations.length !== paths.size || generations.some(g => !paths.has(g.sourcePath))) {
    throw reason('inventory-incomplete', '存储清单与当前日志不一致，可能存在损坏或正在变化的记录，已停止删除');
  }
  for (const live of sessions.list()) {
    const {id,header} = live;
    const known = records.get(id);
    if (!validId(id) || header?.id !== id || known &&
        (known.parentSession !== header.parentSession || known.origin !== header.origin)) {
      throw reason('lifecycle-changed', '活动会话与存储头不一致，已暂停删除');
    }
    records.set(id, {...known,id,origin:header.origin,parentSession:header.parentSession,running:true});
  }
  return records;
}

async function inspect(ctx, svc, sourceFor, rec, signal) {
  const {p} = svc;
  const {id} = rec;
  check(signal);
  if (rec.running === true || active(svc,id) === true) return {...rec,running:true,readFailed:false};
  if (rec.readFailed) return rec;
  try {
    const current = await sourceFor(id, signal);
    const stored = await p.stat(id, {signal});
    if (!stored || current?.missing) return {...rec,missing:true};
    if (current?.id !== id || current.readFailed || stored.header?.id !== id ||
        stored.revision !== rec.revision || stored.formatStatus !== 'current' ||
        stored.header.origin !== rec.origin || stored.header.parentSession !== rec.parentSession) {
      return {...rec, readFailed:true};
    }
    let running = null;
    try {
      const activity = await ctx.waterfall('workspace/session-activity', {sessionId:id}, () => Promise.resolve([]));
      if (current.running === true || current.live === true || activity?.length > 0) running = true;
      else if (current.running === false && current.live === false && Array.isArray(activity)) running = false;
    } catch { /* 未知状态拒绝删除 */ }
    return {...rec, title:current.title, projectId:current.projectId, archived:current.archived,
      workingDirectory:current.workingDirectory, running};
  } catch {
    check(signal);
    return {...rec,readFailed:true};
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
      throw reason('registry-mismatch', '会话正文与登记清单未完全同步，已停止后续删除');
    }
    if (search?.capabilities().enabled) {
      // 对单个 ID 请求 ensure。仅接受宿主明确回复该记录不存在。
      try { await search.searchSession({sessionId:id,query:'lumina-verify',limit:1}); }
      catch (error) {
        if (error?.code === 'SESSION_SEARCH_SESSION_NOT_FOUND') continue;
        throw reason('index-read-failed', '无法核对删除后的检索索引，已停止后续删除');
      }
      throw reason('index-mismatch', '检索索引仍保留已删会话，已停止后续删除');
    }
  }
  if (remaining.length || gone.length !== attempted.length || attempted.some(id => !gone.includes(id))) {
    throw reason('group-incomplete', '部分记录仍在，已停止后续删除');
  }
}

// 每个服务实例只接受由自己生成、未修改且未消费的计划。HTTP 的显式确认与令牌由入口验证。
export function createDshDelete(ctx, {sourceFor}) {
  let initial, startupError, busy = false;
  try { initial = detect(ctx).p.identity; } catch (error) { startupError = error; }
  const reviewed = new WeakMap();
  function services() {
    if (startupError) throw startupError;
    const current = detect(ctx);
    if (current.p.identity !== initial) throw reason('store-changed', '会话存储已切换，请重新加载插件后检查');
    return current;
  }

  function operation(svc) {
    let records = new Map();
    const host = {
      record: id => records.get(id),
      sessions: {list: () => [...records.values()], isLive: id => active(svc,id)},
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
      // 先按精确的 parentSession + origin 找出递归范围，再逐条验证完整会话，拒绝读取失败。
      const targets = suite.deleteTargets(ids).targets;
      for (const {id} of targets) {
        const rec = records.get(id);
        if (rec) records.set(id, await inspect(ctx, svc, sourceFor, rec, signal));
      }
      check(signal);
    }
    return {host, suite, refresh};
  }

  async function plan(ids, signal) {
    try {
      if (!Array.isArray(ids) || !ids.length || !ids.every(validId)) throw reason('invalid-selection', '请选择有效的会话');
      const svc = services(), {suite,refresh} = operation(svc);
      await refresh(ids, signal);
      const candidate = suite.planDelete(ids);
      candidate.liveIds = candidate.targets.filter(t => active(svc,t.id) === true).map(t => t.id);
      if (!candidate.canDelete || candidate.liveIds.length) {
        candidate.canDelete = false;
        candidate.status = 'paused';
        candidate.blockedReason ||= 'running';
        candidate.message = candidate.error = explanation(candidate);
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
      const svc = services(), {host,suite,refresh} = operation(svc);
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
              throw reason('reservation-failed', '无法取得整批独占写锁，未执行删除（' + (error?.code || error?.name) + '）');
            }
            locks.set(id,reservation);
            if (reservation?.id !== id || !methods(reservation,['delete','release'])) {
              throw reason('invalid-reservation','宿主未返回匹配的独占删除句柄');
            }
          }
        }
        await refresh(ids, signal);
      };
      host.deleteGroup = async (_root, ids) => {
        const group = [];
        let failure;
        try {
          // 先删除后代。若前一项成功、下一项失败，保留仍有后代的父记录。
          for (const id of [...ids].reverse()) {
            const rest = targets.filter(t => !removed.has(t.id)).map(t =>
              ({...t, children:t.children.filter(c => !removed.has(c.id))}));
            const roots = selectedIds.filter(s => !removed.has(s));
            if (group.length) await refresh(roots,signal);
            const latest = suite.planDelete(roots);
            if (!latest.canDelete || deleteScopeKey(rest) !== deleteScopeKey(latest.targets)
                || !locks.has(id) || removed.has(id) || !latest.targets.some(t => t.id === id)) {
              throw reason('scope-changed','执行前状态或影响范围已发生变化，已停止后续操作');
            }
            check(signal);
            group.push(id);
            attempted.push(id);
            await locks.get(id).delete();
            removed.add(id);
          }
        } catch (error) { failure = messageOf(error); }
        if (group.length) {
          // 即使请求被取消或持久化中途报错，也只对实际消失的 ID 清理登记并核验。
          try { await reconcile(svc,group); }
          catch (error) { failure = [failure, messageOf(error)].filter(Boolean).join(' / '); }
        }
        if (failure) throw reason('group-failed',failure);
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
  return {plan,execute};
}
