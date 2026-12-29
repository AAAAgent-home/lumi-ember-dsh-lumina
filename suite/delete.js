// 流眄 DSH 综合增强套件 · 批量永久删除（任务书 05）
// 任一选中会话或被连带删除的任务在运行 → 暂停整批，删除调用为零，保留勾选。
// 不静默跳过、不自动停止、不自动续删。确认后复查影响范围，变化时停止并重新确认。
// 宿主不能整批回滚时报告部分成功。

import { collectDeleteTargets, precheckDelete } from './archive-safety.js';

function normalizeId(raw) {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (raw && typeof raw === 'object' && typeof raw.id === 'string' && raw.id.trim()) return raw.id.trim();
  return null;
}

function dedupeIds(list) {
  const ids = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const id = normalizeId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * 批量删除计划（预检，不发起任何删除调用）。
 * @returns {{status:'paused'|'ready', deleteCalls, targets, runningIds, missingIds,
 *            confirmCount, blockedReason, sideConversationIds, selectedIds}}
 */
export function planBatchDelete(host, selectedIds) {
  const collected = collectDeleteTargets(host, selectedIds);
  const pre = precheckDelete(host, collected.targets);
  return {
    status: pre.canDelete ? 'ready' : 'paused',
    deleteCalls: 0, // 预检阶段删除调用为零。
    targets: collected.targets,
    runningIds: pre.runningIds,
    missingIds: collected.missingIds,
    confirmCount: collected.targets.length, // 需确认的条数（含连带侧对话）。
    blockedReason: pre.blockedReason,
    sideConversationIds: collected.sideConversationIds,
    selectedIds: collected.selectedIds,
  };
}

function readRecord(host, id) {
  try {
    return host && typeof host.record === 'function' ? (host.record(id) || null) : null;
  } catch { return null; }
}

/**
 * 执行批量删除。
 * options.confirm：确认回调（用户在确认环节可取消，返回 false 即取消）。
 * options.onBlocked：暂停/范围变化时回调（不静默跳过）。
 * @returns {object} {status, deleteCalls, deletedIds, retainedIds, ...}
 *   status：'deleted' | 'paused' | 'cancelled' | 'reconfirm' | 'partial' | 'blocked'。
 */
export async function executeBatchDelete(host, targets, options = {}) {
  const { onBlocked, confirm } = options;
  const ids = dedupeIds(targets);
  const retainedIds = [...ids]; // 暂停/取消/失败时保留勾选。
  const idSet = new Set(ids);

  // 1) 复查运行状态：任一运行则暂停整批，删除调用为零。
  const runningIds = [];
  for (const id of ids) {
    const rec = readRecord(host, id);
    if (rec && rec.running === true) runningIds.push(id);
  }
  if (runningIds.length > 0) {
    if (typeof onBlocked === 'function') {
      onBlocked({ reason: 'running', runningIds, message: `运行中任务：${runningIds.join(', ')}` });
    }
    return { status: 'paused', deleteCalls: 0, deletedIds: [], retainedIds, runningIds };
  }

  // 2) 确认环节：用户可取消；取消不删除、不续删。
  if (typeof confirm === 'function') {
    const ok = await confirm(ids);
    if (!ok) {
      return { status: 'cancelled', deleteCalls: 0, deletedIds: [], retainedIds };
    }
  }

  // 3) 确认后复查影响范围：目标缺失、新增运行或侧对话扩张 → 停止并重新确认。
  const missingIds = [];
  const scopeRunningIds = [];
  const expanded = new Set();
  const expand = (id) => {
    if (expanded.has(id)) return;
    expanded.add(id);
    const rec = readRecord(host, id);
    if (!rec) { missingIds.push(id); return; } // 缺失即停止，无论目标还是连带对象。
    if (rec.running === true) scopeRunningIds.push(id);
    for (const sid of Array.isArray(rec.sideConversations) ? rec.sideConversations : []) expand(sid);
  };
  for (const id of ids) expand(id);
  const addedIds = [...expanded].filter(id => !idSet.has(id));
  if (missingIds.length > 0 || scopeRunningIds.length > 0 || addedIds.length > 0) {
    if (typeof onBlocked === 'function') {
      onBlocked({ reason: 'scope-changed', missingIds, runningIds: scopeRunningIds, addedIds });
    }
    return { status: 'reconfirm', deleteCalls: 0, deletedIds: [], retainedIds, missingIds, runningIds: scopeRunningIds, addedIds };
  }

  // 4) 执行：一次批量调用。宿主不能整批回滚时报告部分成功，不自动续删。
  try {
    const result = await host.deleteSessions(ids);
    return { status: 'deleted', deleteCalls: 1, deletedIds: [...ids], retainedIds: [], result };
  } catch (err) {
    const message = String((err && err.message) || err);
    const partialIds = Array.isArray(err && err.partialIds) ? err.partialIds : [];
    if (partialIds.length > 0) {
      const failedIds = ids.filter(id => !partialIds.includes(id));
      return { status: 'partial', deleteCalls: 1, deletedIds: [...partialIds], failedIds, retainedIds: failedIds, error: message };
    }
    return { status: 'blocked', deleteCalls: 1, deletedIds: [], retainedIds, error: message };
  }
}
