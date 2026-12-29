// 流眄 DSH 综合增强套件 · 归档与删除安全（任务书 05）
// collectDeleteTargets：展开 sideConversations（递归）并按 ID 去重；
//   普通分叉（forkedFrom 且未列入任何 sideConversations）不作为连带删除对象；
//   列出关联子代理与侧对话。
// precheckDelete：缺失/读取失败/活动状态不明时拒绝直接删除。

import { normalizeSession } from './model.js';

function normalizeId(raw) {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (raw && typeof raw === 'object' && typeof raw.id === 'string' && raw.id.trim()) return raw.id.trim();
  return null;
}

function listAllSessions(host) {
  try {
    if (host && host.sessions && typeof host.sessions.list === 'function') {
      const list = host.sessions.list();
      return Array.isArray(list) ? list : [];
    }
  } catch { /* 宿主不可枚举时按空处理 */ }
  return [];
}

function readRecord(host, id) {
  try {
    if (host && typeof host.record === 'function') return { rec: host.record(id) || null, error: null };
    if (host && host.sessions && typeof host.sessions.get === 'function') {
      return { rec: host.sessions.get(id) || null, error: null };
    }
    return { rec: null, error: 'no-reader' };
  } catch (err) {
    return { rec: null, error: String((err && err.message) || err) };
  }
}

/**
 * 收集删除对象：选中会话 + 递归展开的 sideConversations，按 ID 去重。
 * @returns {{targets, sideConversationIds, missingIds, readFailedIds, excludedForkIds, selectedIds}}
 *   targets 项：{ id, title, workingDirectory, projectId, archived, running,
 *                forkedFrom, relation:'selected'|'sideConversation', via, missing, readFailed }
 */
export function collectDeleteTargets(host, selectedIds) {
  const selected = [];
  const seenSelect = new Set();
  for (const raw of Array.isArray(selectedIds) ? selectedIds : []) {
    const id = normalizeId(raw);
    if (!id || seenSelect.has(id)) continue; // 重复勾选去重
    seenSelect.add(id);
    selected.push(id);
  }

  const targets = [];
  const seen = new Set();
  const sideConversationIds = [];
  const missingIds = [];
  const readFailedIds = [];

  const addTarget = (id, relation, via) => {
    if (seen.has(id)) return; // 按 ID 去重
    seen.add(id);
    const { rec, error } = readRecord(host, id);
    if (error) {
      readFailedIds.push(id);
      targets.push({ id, relation, via, missing: true, readFailed: true, error });
      return;
    }
    if (!rec) {
      missingIds.push(id);
      targets.push({ id, relation, via, missing: true, readFailed: false });
      return;
    }
    const s = normalizeSession(rec);
    targets.push({
      id: s.id,
      title: s.title,
      workingDirectory: s.workingDirectory,
      projectId: s.projectId,
      archived: s.archived,
      running: s.running === true,
      forkedFrom: s.forkedFrom,
      relation,
      via,
      missing: false,
      readFailed: false,
    });
    if (relation === 'sideConversation' && !sideConversationIds.includes(s.id)) {
      sideConversationIds.push(s.id); // 列出关联子代理与侧对话
    }
    // 递归展开侧对话。
    for (const sideId of s.sideConversations) addTarget(sideId, 'sideConversation', s.id);
  };

  for (const id of selected) addTarget(id, 'selected', null);

  // 普通分叉：forkedFrom 指向本批目标、且未列入任何 sideConversations → 不连带删除。
  const all = listAllSessions(host).map(s => normalizeSession(s));
  const listedSideIds = new Set();
  for (const s of all) for (const sid of s.sideConversations) listedSideIds.add(sid);
  const excludedForkIds = [];
  for (const s of all) {
    if (!s.forkedFrom) continue;
    if (!seen.has(s.forkedFrom)) continue; // 分叉源不在本批，无关。
    if (listedSideIds.has(s.id)) continue; // 已作为侧对话处理。
    if (seen.has(s.id)) continue;
    excludedForkIds.push(s.id);
  }

  return { targets, sideConversationIds, missingIds, readFailedIds, excludedForkIds, selectedIds: selected };
}

/**
 * 删除预检。任一目标缺失、读取失败或活动状态不明 → canDelete=false。
 * 运行中 → 列入 runningIds 并阻止。
 * @returns {{canDelete, blockedReason, runningIds, count, missingIds, readFailedIds, unknownIds}}
 */
export function precheckDelete(host, targets) {
  const ids = [];
  const seen = new Set();
  for (const raw of Array.isArray(targets) ? targets : []) {
    const id = normalizeId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  const runningIds = [];
  const missingIds = [];
  const readFailedIds = [];
  const unknownIds = [];
  let blockedReason = null;
  const block = (reason) => { if (blockedReason === null) blockedReason = reason; };

  for (const id of ids) {
    const { rec, error } = readRecord(host, id);
    if (error) { readFailedIds.push(id); block(`read-failed:${id}`); continue; }
    if (!rec) { missingIds.push(id); block(`missing:${id}`); continue; }

    // 活动状态：record.running 与 host.sessions.isLive 双来源；两者皆不明则拒绝。
    let liveFlag = null;
    try {
      if (host && host.sessions && typeof host.sessions.isLive === 'function') {
        const v = host.sessions.isLive(id);
        liveFlag = v === true || v === false ? v : null;
      }
    } catch { liveFlag = null; }

    const recRunning = rec.running === true ? true : rec.running === false ? false : null;
    let running = false;
    let known = false;
    if (recRunning === true) { running = true; known = true; }
    else if (recRunning === false) { known = true; }
    if (liveFlag === true) { running = true; known = true; }
    else if (liveFlag === false && !known) { known = true; }

    if (running) { runningIds.push(id); block('running'); }
    else if (!known) { unknownIds.push(id); block(`unknown-state:${id}`); }
  }

  return {
    canDelete: missingIds.length === 0 && readFailedIds.length === 0 && runningIds.length === 0 && unknownIds.length === 0,
    blockedReason,
    runningIds,
    count: ids.length,
    missingIds,
    readFailedIds,
    unknownIds,
  };
}
