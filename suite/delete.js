// 同一入口负责确认前、确认后、每组提交前复核，以及提交后回读。
// host.deleteSessions 必须精确删除传入的 ID 数组；原生级联适配使用 deleteGroup(rootId, expectedIds)。
// 两种适配均不得停止任务、扩大删除范围或在失败后自动重试。
import {
  collectDeleteTargets, assessDeleteTargets, deleteInventory, readDeleteRecord, deleteScopeKey,
} from './archive-safety.js';

export function planBatchDelete(host, selectedIds) {
  const collected = collectDeleteTargets(host, selectedIds);
  const pre = assessDeleteTargets(collected);
  return {
    ...collected, ...pre, status: pre.canDelete ? 'ready' : 'paused',
    confirmCount: pre.count, deleteCalls: 0,
  };
}

// 以选中根重建范围，旧计划中的关联不能被提升为独立根，否则移除关联后仍会误删。
function requestOf(input) {
  if (Array.isArray(input) && input.length && input.every(t => t?.relation && Array.isArray(t.children))) {
    return { selectedIds: input.filter(t => t.selected).map(t => t.id), targets: input };
  }
  if (Array.isArray(input?.selectedIds) && Array.isArray(input?.targets)) return input;
  return { selectedIds: input };
}

const idsOf = targets => targets.map(t => t.id);

function differences(expected, current) {
  if (deleteScopeKey(expected) === deleteScopeKey(current)) return null;
  const before = new Set(idsOf(expected)), after = new Set(idsOf(current));
  return {
    addedIds: [...after].filter(id => !before.has(id)),
    removedIds: [...before].filter(id => !after.has(id)),
  };
}

function groupsOf(targets) {
  const byId = new Map(targets.map(t => [t.id, t]));
  const nested = new Set(targets.flatMap(t => idsOf(t.children)));
  const groups = [], visited = new Set();
  for (const target of targets) {
    if (nested.has(target.id)) continue;
    const ids = [target.id];
    for (const id of ids) {
      if (visited.has(id)) throw new Error('级联删除范围重叠，已暂停');
      visited.add(id);
      ids.push(...idsOf(byId.get(id).children));
    }
    groups.push(ids);
  }
  if (visited.size !== targets.length) throw new Error('级联关系不完整，已暂停');
  return groups;
}

/**
 * confirm(ids, plan) 必须明确返回 true。传入快照副本，确认 UI 不能修改后续执行范围。
 * refreshDeleteState(ids, phase) 供异步宿主刷新同步快照；任一异常立即停止整批。
 * 调用后只承认通过宿主清单和逐项读取双重确认的删除结果。
 */
export async function executeBatchDelete(host, selection, options = {}) {
  const { confirm, onBlocked } = options ?? {};
  let deleteCalls = 0, ids = [], selectedIds = [];
  const deleted = new Set();
  const finish = (status, details = {}) => {
    const retainedIds = ids.filter(id => !deleted.has(id));
    const outcome = {
      status, deleteCalls, deletedIds: ids.filter(id => deleted.has(id)), retainedIds,
      retainedSelectedIds: selectedIds.filter(id => !deleted.has(id)), ...details,
    };
    if (status === 'partial') outcome.failedIds = retainedIds;
    if (typeof onBlocked === 'function' && status !== 'deleted' && status !== 'cancelled') {
      try { onBlocked({ ...outcome, reason: details.blockedReason || status }); }
      catch { /* UI 通知异常不得将已提交的结果误报为执行错误。 */ }
    }
    return outcome;
  };
  const stop = (status, details) => finish(deleted.size ? 'partial' : status, details);
  const refresh = (roots, phase) => host.refreshDeleteState?.([...roots], phase);
  const check = (current, expected) => {
    const {runningIds, unknownIds, attachedIds, queuedIds, missingIds, readFailedIds, issues, blockedReason} = current;
    const reasons = {runningIds, unknownIds, attachedIds, queuedIds, missingIds, readFailedIds, issues, blockedReason};
    if (expected) {
      const changes = differences(expected, current.targets);
      if (changes) return stop('reconfirm', {...reasons, ...changes, blockedReason: 'scope-changed'});
    }
    if (!current.canDelete) {
      if (!runningIds.length && typeof confirm !== 'function') {
        return stop('blocked', {...reasons, blockedReason: 'confirmation-required'});
      }
      return stop('paused', reasons);
    }
  };
  try {
    const request = structuredClone(requestOf(selection));
    if (!Array.isArray(request.selectedIds) || !request.selectedIds.length) {
      return stop('paused', {blockedReason: 'empty-selection'});
    }
    selectedIds = [...new Set(request.selectedIds.map(raw => typeof raw === 'string' ? raw : raw?.id))];
    ids = [...selectedIds];
    if (request.targets && (!request.targets.length || request.targets.some(t => t.missing || t.readFailed)
        || request.missingIds?.length || request.readFailedIds?.length || request.issues?.length)) {
      return stop('paused', {blockedReason: 'invalid-snapshot'});
    }
    await refresh(selectedIds, 'prepare');
    const plan = planBatchDelete(host, request.selectedIds);
    ids = idsOf(plan.targets);
    selectedIds = plan.selectedIds;
    const initial = check(plan, request.targets);
    if (initial) return initial;
    if (typeof confirm !== 'function') return stop('blocked', {blockedReason: 'confirmation-required'});
    const cascade = typeof host.deleteGroup === 'function';
    if (!cascade && typeof host.deleteSessions !== 'function') {
      return stop('blocked', {blockedReason: 'delete-unavailable', error: '宿主无法保证安全删除'});
    }
    const groups = cascade ? groupsOf(plan.targets) : [ids];
    if (await confirm([...ids], structuredClone(plan)) !== true) return finish('cancelled');

    await refresh(selectedIds, 'confirmed');
    const confirmed = check(planBatchDelete(host, selectedIds), plan.targets);
    if (confirmed) return confirmed;

    for (const group of groups) {
      const roots = selectedIds.filter(id => !deleted.has(id));
      const expected = plan.targets.filter(t => !deleted.has(t.id));
      await refresh(roots, 'commit');
      const before = deleteInventory(host);
      const conflict = check(planBatchDelete(host, roots), expected);
      if (conflict) return conflict;
      let failure, detail;
      try {
        ++deleteCalls;
        if (cascade) await host.deleteGroup(group[0], [...group]);
        else await host.deleteSessions([...group]);
      } catch (error) {
        failure = String(error?.message ?? error);
        if (error?.safeCode) detail = {blockedReason:error.safeCode,
          blockingIds:ids.includes(error.blockingId)?[error.blockingId]:[]};
      }

      // 锁冲突、部分删除、返回值不可信都要重新读，不根据 partialIds 猜测。
      let after;
      try {
        await refresh(roots, 'verify');
        after = deleteInventory(host);
      } catch (error) {
        return stop('blocked', {blockedReason: 'verification-failed', unverifiedIds: [...group],
          error: [failure, String(error?.message ?? error)].filter(Boolean).join(' / ')});
      }
      const expectedGone = new Set(group), unverifiedIds = [];
      const unexpectedIds = [...before.keys()].filter(id => !after.has(id) && !expectedGone.has(id));
      for (const id of group) {
        const read = readDeleteRecord(host, id);
        if (!after.has(id) && read.missing) deleted.add(id);
        else if (read.readFailed || read.missing || !after.has(id)) unverifiedIds.push(id);
      }
      if (failure || unexpectedIds.length || group.some(id => !deleted.has(id))) {
        return stop('blocked', {unexpectedIds, unverifiedIds, blockedReason: 'delete-incomplete', ...detail,
          error: failure || '删除结果与确认范围不符，已停止后续操作'});
      }
    }
    return finish('deleted');
  } catch (error) {
    return stop('blocked', {blockedReason:error?.safeCode || 'delete-error', error:String(error?.message ?? error),
      blockingIds:ids.includes(error?.blockingId)?[error.blockingId]:[]});
  }
}
