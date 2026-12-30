// 删除只接受原始状态，不能用 normalizeSession 的显示默认值把未知活动状态变成空闲。
function idOf(value) {
  const id = typeof value === 'string' ? value : value?.id;
  return typeof id === 'string' && /^[A-Za-z0-9._-]{1,160}$/.test(id) && id !== '.' && id !== '..' ? id : null;
}

export function readDeleteRecord(host, id) {
  try {
    const record = typeof host.record === 'function' ? host.record(id) : host.sessions.get(id);
    if (record == null) return { missing: true };
    if (record.id !== id || record.readFailed || record.error || record.then) return { readFailed: true };
    return record.missing ? { missing: true } : { record };
  } catch {
    return { readFailed: true };
  }
}

// 提供列表的 Host 必须返回完整、一致的快照。读取失败与空列表严格区分。
export function deleteInventory(host) {
  const map = new Map();
  for (const record of host.sessions.list()) {
    const id = idOf(record);
    if (!id || map.has(id)) throw new Error('会话清单存在无效或重复 ID');
    map.set(id, record);
  }
  return map;
}

function activity(host, id, record) {
  let live;
  try { live = host.sessions.isLive(id); } catch { /* 由下方标为活动性不明 */ }
  if (record.running === true || live === true) return true;
  return record.running === false && live === false ? false : null;
}

const associated = new Map([['subagent', 'subagent'], ['side', 'sideConversation']]);

// 对于仅由子会话头记录的关联，必须核对显式 origin。单有 parentSession 也可能是普通分叉。
export function collectDeleteTargets(host, selectedIds) {
  const selected = new Set(), targets = [], missing = new Set(), failed = new Set();
  const side = new Set(), agents = new Set(), issues = new Set(), requiredParents = new Set();
  if (!Array.isArray(selectedIds)) issues.add('invalid-selection');
  else for (const raw of selectedIds) {
    const id = idOf(raw);
    if (!id) { issues.add('invalid-selection'); continue; }
    selected.add(id);
    if (raw.readFailed) failed.add(id);
    else if (raw.missing) missing.add(id);
  }
  if (!selected.size) issues.add('empty-selection');

  let inventory;
  try { inventory = deleteInventory(host); }
  catch { issues.add('list-unavailable'); }
  const byParent = new Map();
  for (const rec of inventory?.values() || []) {
    const parent = rec.parentSession ?? rec.forkedFrom;
    const relation = associated.get(rec.origin);
    if (!parent || !relation) continue;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push({id: rec.id, relation});
  }

  // 迭代 DFS，避免长链栈溢出。已访问的子项去重，但保留所有父边以发现确认后的归属变化。
  const seen = new Set(), visiting = new Set();
  const stack = [...selected].reverse().map(id => ({id, relation: 'selected', via: null}));
  while (stack.length) {
    const {id, relation, via, leave} = stack.pop();
    if (leave) { visiting.delete(id); continue; }
    if (visiting.has(id)) issues.add('cyclic-association');
    if (seen.has(id)) continue;
    seen.add(id);
    const listed = inventory?.get(id);
    const parent = listed?.parentSession ?? listed?.forkedFrom;
    const origin = associated.get(listed?.origin);
    // 先勾选了子项也必须显示它的真实关系。普通分叉仅有 parentSession，不会因此成为关联。
    const target = { id, relation: origin || relation, via: (origin && idOf(parent)) || via,
      selected: selected.has(id), children: [] };
    if (listed?.title) target.title = listed.title;
    targets.push(target);
    const read = readDeleteRecord(host, id);
    if (!read.record) {
      if (read.readFailed) { failed.add(id); target.readFailed = true; }
      else { missing.add(id); target.missing = true; }
      if (listed?.running === true) {
        target.running = true;
        target.activityKinds = listed.activityKinds || [];
      }
      // 读取失败也保留清单中已知的下层关系，帮助定位整批阻塞项。此快照始终不能执行。
      target.children = byParent.get(id) || [];
      for (const child of target.children) (child.relation === 'subagent' ? agents : side).add(child.id);
      visiting.add(id);
      stack.push({id, leave: true});
      for (const child of [...target.children].reverse()) stack.push({...child, via: id});
      continue;
    }
    const rec = read.record;
    if (rec.invalidAssociation === true) {
      target.invalidAssociation = true;
      issues.add('invalid-association');
    }
    if (inventory && !inventory.has(id)) issues.add('inconsistent-inventory');
    if (listed?.readFailed || listed?.missing || listed?.running === true && rec.running !== true) {
      issues.add('inconsistent-inventory');
    }
    Object.assign(target, {
      title: rec.title ?? '', projectId: rec.projectId ?? null,
      workingDirectory: rec.workingDirectory ?? '', archived: rec.archived === true,
      forkedFrom: rec.forkedFrom ?? rec.parentSession ?? null,
      createdAt: rec.createdAt ?? null, revision: rec.revision ?? rec.createdAt ?? null, running: activity(host, id, rec),
      attached: rec.attached === true, registered: rec.registered === true, queued: rec.queued === true,
      activityKinds: rec.activityKinds || [],
    });
    const links = new Map();
    const link = (raw, kind) => {
      const child = idOf(raw);
      if (!child) { issues.add('invalid-association'); return; }
      if (kind === 'subagent') agents.add(child);
      else side.add(child);
      if (!links.has(child) || kind === 'subagent') links.set(child, kind);
    };
    for (const key of ['sideConversations', 'subagentIds', 'subagents']) {
      if (rec[key] === undefined) continue;
      if (!Array.isArray(rec[key])) { issues.add('invalid-association'); continue; }
      for (const child of rec[key]) link(child, key === 'sideConversations' ? 'sideConversation' : 'subagent');
    }
    for (const child of byParent.get(id) || []) link(child.id, child.relation);
    target.children = Array.from(links, ([id, relation]) => ({id, relation}));
    visiting.add(id);
    stack.push({id, leave: true});
    for (const child of [...target.children].reverse()) stack.push({...child, via: id});
  }

  const excludedForkIds = [];
  for (const rec of inventory?.values() || []) {
    const parent = rec.parentSession ?? rec.forkedFrom;
    if (!seen.has(rec.id) && seen.has(parent)) excludedForkIds.push(rec.id);
    if (rec.origin === 'subagent' && seen.has(rec.id) && inventory.has(parent) && !seen.has(parent)) {
      issues.add('subagent-requires-parent');
      requiredParents.add(parent);
    }
  }
  return {
    targets, selectedIds: [...selected], sideConversationIds: [...side], subagentIds: [...agents],
    missingIds: [...missing], readFailedIds: [...failed], excludedForkIds, issues: [...issues],
    requiredParentIds: [...requiredParents],
  };
}

export function assessDeleteTargets(collected) {
  const { targets, selectedIds, issues = [] } = collected;
  const missing = new Set(collected.missingIds), failed = new Set(collected.readFailedIds);
  const runningIds = [], unknownIds = [], attachedIds = [], queuedIds = [];
  for (const target of targets) {
    if (target.readFailed) failed.add(target.id);
    else if (target.missing) missing.add(target.id);
    if (target.running === true) runningIds.push(target.id);
    else if (target.readFailed || target.missing) continue;
    else if (target.running !== false) unknownIds.push(target.id);
    else if (target.queued) queuedIds.push(target.id);
    else if (target.attached) attachedIds.push(target.id);
  }
  let blockedReason = null;
  if (runningIds.length) blockedReason = 'running';
  else if (failed.size) blockedReason = 'read-failed:' + [...failed][0];
  else if (missing.size) blockedReason = 'missing:' + [...missing][0];
  else if (unknownIds.length) blockedReason = 'unknown-state:' + unknownIds[0];
  else if (queuedIds.length) blockedReason = 'pending-input';
  else if (attachedIds.length) blockedReason = 'idle-attached';
  else if (!targets.length || !selectedIds.length) blockedReason = 'empty-selection';
  else if (issues.length) blockedReason = issues[0];
  return {
    canDelete: blockedReason === null, blockedReason, count: targets.length,
    runningIds, unknownIds, attachedIds, queuedIds, missingIds: [...missing], readFailedIds: [...failed],
  };
}

// 关联顺序、勾选顺序不构成变化，同数替换、跨父移动、会话内容版本变化均需重新确认。
const sorted = values => [...values].sort();
export function deleteScopeKey(targets) {
  return JSON.stringify(sorted(targets.map(t => JSON.stringify([
    t.id, t.createdAt, t.revision, t.forkedFrom, t.archived, t.projectId, t.workingDirectory, t.title, t.relation, t.via,
    sorted((t.children || []).map(c => c.id + ':' + c.relation)),
  ]))));
}

// 完整快照仍需实时重查，但不能借重查掩盖第一次收集时的读取异常。
export function precheckDelete(host, selection) {
  if (!Array.isArray(selection?.targets) || !Array.isArray(selection?.selectedIds)) {
    return assessDeleteTargets(collectDeleteTargets(host, selection));
  }
  const before = assessDeleteTargets(selection);
  if (!before.canDelete) return before;
  const latest = collectDeleteTargets(host, selection.selectedIds);
  const checked = assessDeleteTargets(latest);
  if (checked.canDelete && deleteScopeKey(selection.targets) !== deleteScopeKey(latest.targets)) {
    return {...checked, canDelete: false, blockedReason: 'scope-changed'};
  }
  return checked;
}
