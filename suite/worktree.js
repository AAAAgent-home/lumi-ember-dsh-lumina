// 流眄 DSH 综合增强套件 · Git 工作树模块（任务书 05 / 接入提案与未决边界）
// 纯函数：消费普通记录与宿主替身，不依赖真实 Git，可离线测试。
//
// - planWorktreeCreation(session, {baseCommit, includeStaged=true, includeUnstaged=true, untracked=[]})
//   创建工作树计划：起始提交、带入范围、未跟踪勾选（默认不选）、基准提交冲突提示。
// - listWorktrees(host)：每个工作树只列一次（去重合并），含目录、分支、占用空间、
//   文件变更、关联会话；服务未挂载时如实返回。
// - proposeCleanup(worktrees, sessions, host)：清理提案。仅在用户单独确认后移除
//   选定的独立检出目录，保留主目录、分支、提交和会话；操作前复核路径与关联；
//   仍有会话使用、可能丢失文件或状态不明时阻止并提示原因；不得强制删除。
// - applyCleanup(proposal, {confirmedIds, force})：确认后执行；失败报告实际路径与
//   残留分支，不回退到原目录执行，不自动清理用户改动。
// - compareGitState(source, target)：比较源和目标暂存区与工作目录差异。

import { normalizeSession } from './model.js';

function pickText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizePathList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const path = pickText(item);
    if (path && !out.includes(path)) out.push(path);
  }
  return out;
}

function normalizeChanges(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => c && typeof c === 'object' && pickText(c.path))
    .map((c) => ({ path: pickText(c.path), staged: c.staged === true, unstaged: c.unstaged === true }));
}

function slugCommit(commit) {
  return String(commit).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 12);
}

function deriveTargetDirectory(workingDirectory, baseCommit) {
  if (!workingDirectory) return null;
  return `${workingDirectory}-worktrees/${slugCommit(baseCommit)}`;
}

export function planWorktreeCreation(session, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const rec = normalizeSession(session || {});
  const rawGit = session && typeof session === 'object' && session.git && typeof session.git === 'object'
    ? session.git
    : null;
  const warnings = [];
  const blocked = [];

  const baseCommit = pickText(opts.baseCommit) || 'HEAD';
  const includeStaged = opts.includeStaged !== false;     // 默认带入已暂存修改
  const includeUnstaged = opts.includeUnstaged !== false; // 默认带入未暂存修改
  const headCommit = rawGit && pickText(rawGit.head);
  const headBranch = rawGit && pickText(rawGit.branch);

  if (!rec.workingDirectory) {
    blocked.push({ reason: 'no-working-directory', message: '会话未记录工作目录，无法创建独立检出' });
  }

  const trackedChanges = normalizeChanges(rawGit ? rawGit.changes : null);
  const untrackedCandidates = opts.untracked != null
    ? normalizePathList(opts.untracked)
    : normalizePathList(rawGit ? rawGit.untracked : null);
  const untrackedSelected = normalizePathList(opts.untrackedSelected).filter((p) => untrackedCandidates.includes(p));

  const carriedTrackedPaths = [];
  for (const c of trackedChanges) {
    if ((includeStaged && c.staged) || (includeUnstaged && c.unstaged)) {
      if (!carriedTrackedPaths.includes(c.path)) carriedTrackedPaths.push(c.path);
    }
  }

  // 不同基准提交冲突：基准与当前 HEAD 不同时，带入改动需按基准提交重放，可能冲突。
  let baseDiffersFromHead = false;
  if (headCommit && baseCommit !== 'HEAD' && baseCommit !== headCommit) {
    baseDiffersFromHead = true;
    warnings.push(`基准提交 ${baseCommit} 与当前 HEAD ${headCommit} 不同：带入改动需按基准提交重放，可能与源目录状态冲突，需宿主核验`);
  }
  if (baseCommit !== 'HEAD' && !headCommit) {
    warnings.push('未提供 HEAD 信息，无法核验基准提交与当前分支的关系');
  }
  if (!includeStaged && !includeUnstaged) {
    warnings.push('已关闭已暂存与未暂存带入：新工作树仅含基准提交内容');
  }

  const targetDirectory = pickText(opts.targetDirectory) || deriveTargetDirectory(rec.workingDirectory, baseCommit);
  if (!targetDirectory) {
    blocked.push({ reason: 'no-target-directory', message: '无法派生工作树目录（会话无工作目录且未提供 targetDirectory）' });
  }

  const summary = [
    `起始提交: ${baseCommit}`,
    `带入范围: 已暂存 ${trackedChanges.filter((c) => c.staged).length} 项、未暂存 ${trackedChanges.filter((c) => c.unstaged).length} 项、未跟踪已选 ${untrackedSelected.length}/${untrackedCandidates.length} 项`,
  ].join('；');

  return {
    ok: blocked.length === 0,
    blocked,
    sessionId: rec.id,
    workingDirectory: rec.workingDirectory,
    branch: headBranch,
    baseCommit,
    headCommit,
    baseDiffersFromHead,
    includeStaged,
    includeUnstaged,
    trackedChanges,
    carriedTrackedPaths,
    untrackedCandidates,
    untrackedSelected,
    targetDirectory,
    summary,
    switchesWorkingDirectoryOnly: true, // 仅切换新会话/工作树的目录，不动主目录
    warnings,
  };
}

function normalizeWorktreeRecord(record) {
  const directory = pickText(record && record.directory);
  const branch = pickText(record && record.branch);
  return {
    id: pickText(record && record.id) || (directory && branch ? `${directory}@${branch}` : null),
    directory: directory || '',
    branch: branch || '',
    isMain: Boolean(record && record.isMain === true),
    sizeBytes: Number.isFinite(record && record.sizeBytes) ? record.sizeBytes : 0,
    fileChanges: {
      staged: normalizePathList(record && record.fileChanges && record.fileChanges.staged),
      unstaged: normalizePathList(record && record.fileChanges && record.fileChanges.unstaged),
      untracked: normalizePathList(record && record.fileChanges && record.fileChanges.untracked),
    },
    sessionIds: normalizePathList(record && record.sessionIds),
    status: pickText(record && record.status),
    originalBranch: pickText(record && record.originalBranch),
    currentBranch: pickText(record && record.currentBranch),
    preserveUserChanges: Boolean(record && record.preserveUserChanges === true),
  };
}

function mergeWorktreeEntry(target, source) {
  for (const sid of source.sessionIds) {
    if (!target.sessionIds.includes(sid)) target.sessionIds.push(sid);
  }
  for (const key of ['staged', 'unstaged', 'untracked']) {
    for (const p of source.fileChanges[key]) {
      if (!target.fileChanges[key].includes(p)) target.fileChanges[key].push(p);
    }
  }
  if (!target.directory && source.directory) target.directory = source.directory;
  if (!target.branch && source.branch) target.branch = source.branch;
  if (!target.status && source.status) target.status = source.status;
}

function dedupeWorktrees(records, warnings) {
  const byKey = new Map();
  let duplicatesRemoved = 0;
  for (const record of Array.isArray(records) ? records : []) {
    const entry = normalizeWorktreeRecord(record);
    if (!entry.id) {
      warnings.push('工作树记录缺少目录或分支，无法定位，已跳过');
      continue;
    }
    if (byKey.has(entry.id)) {
      duplicatesRemoved++;
      warnings.push(`工作树 ${entry.id} 重复出现，仅列一次`);
      mergeWorktreeEntry(byKey.get(entry.id), entry);
    } else {
      byKey.set(entry.id, entry);
    }
  }
  return { entries: [...byKey.values()], duplicatesRemoved };
}

export function listWorktrees(host) {
  const hostObj = host && typeof host === 'object' ? host : {};
  const wt = hostObj.worktrees && typeof hostObj.worktrees === 'object' ? hostObj.worktrees : null;
  const listFn = wt && typeof wt.list === 'function'
    ? () => wt.list()
    : typeof hostObj.listWorktrees === 'function'
      ? () => hostObj.listWorktrees()
      : null;
  if (!listFn) {
    return {
      entries: [],
      serviceAvailable: false,
      duplicatesRemoved: 0,
      warning: '宿主未提供工作树服务（服务未挂载），列表为空',
    };
  }
  let raw;
  try {
    raw = listFn();
  } catch (err) {
    return {
      entries: [],
      serviceAvailable: true,
      duplicatesRemoved: 0,
      warning: `工作树列表读取失败: ${err && err.message ? err.message : String(err)}`,
    };
  }
  const warnings = [];
  const { entries, duplicatesRemoved } = dedupeWorktrees(raw, warnings);
  return { entries, serviceAvailable: true, duplicatesRemoved, warning: null, notes: warnings };
}

export function compareGitState(source, target) {
  const normalizeSide = (side) => ({
    staged: normalizePathList(side && side.staged),
    unstaged: normalizePathList(side && side.unstaged),
    untracked: normalizePathList(side && side.untracked),
  });
  const a = normalizeSide(source);
  const b = normalizeSide(target);
  const diffList = (onlyA, onlyB) => ({ onlySource: onlyA, onlyTarget: onlyB });
  const listDiff = (x, y) => diffList(x.filter((p) => !y.includes(p)), y.filter((p) => !x.includes(p)));
  const stagedDiff = listDiff(a.staged, b.staged);
  const unstagedDiff = listDiff(a.unstaged, b.unstaged);
  const untrackedDiff = listDiff(a.untracked, b.untracked);
  const equal =
    stagedDiff.onlySource.length === 0 && stagedDiff.onlyTarget.length === 0 &&
    unstagedDiff.onlySource.length === 0 && unstagedDiff.onlyTarget.length === 0 &&
    untrackedDiff.onlySource.length === 0 && untrackedDiff.onlyTarget.length === 0;
  return { equal, stagedDiff, unstagedDiff, untrackedDiff };
}

function associatedSessionIds(entry, sessionsById, sessionsByDirectory) {
  const ids = new Set(entry.sessionIds);
  for (const sid of sessionsByDirectory.get(entry.directory) || []) ids.add(sid);
  return [...ids];
}

export function proposeCleanup(worktrees, sessions, host) {
  const hostObj = host && typeof host === 'object' ? host : {};
  const wt = hostObj.worktrees && typeof hostObj.worktrees === 'object' ? hostObj.worktrees : null;
  const warnings = [];

  const serviceAvailable = Boolean(wt);
  if (!serviceAvailable) {
    warnings.push('工作树服务未挂载：无法复核路径、关联与状态，全部工作树按状态不明处理');
  }

  const sessionList = Array.isArray(sessions) ? sessions : null;
  if (!sessionList) {
    warnings.push('未提供会话清单，关联复核降级：仍关联会话的工作树按状态不明处理');
  }
  const sessionsById = new Map();
  const sessionsByDirectory = new Map();
  if (sessionList) {
    for (const raw of sessionList) {
      const rec = normalizeSession(raw || {});
      if (!rec.id) continue;
      sessionsById.set(rec.id, rec);
      if (rec.workingDirectory) {
        if (!sessionsByDirectory.has(rec.workingDirectory)) sessionsByDirectory.set(rec.workingDirectory, []);
        sessionsByDirectory.get(rec.workingDirectory).push(rec.id);
      }
    }
  }

  const mainDirectory =
    (wt && pickText(wt.mainDirectory)) || pickText(hostObj.mainDirectory) || null;

  const { entries, duplicatesRemoved } = dedupeWorktrees(worktrees, warnings);

  const isLive = (id) => {
    if (wt && typeof wt.isLive === 'function') return wt.isLive(id) === true;
    if (hostObj.sessions && typeof hostObj.sessions.isLive === 'function') return hostObj.sessions.isLive(id) === true;
    const rec = sessionsById.get(id);
    return rec ? rec.running === true : false;
  };

  for (const entry of entries) {
    const blockReasons = [];
    const notes = [];
    const isMain = entry.isMain || (mainDirectory && entry.directory === mainDirectory);
    if (isMain) {
      blockReasons.push('main-directory');
      notes.push('主目录保留：不随清理移除');
    }

    // 复核路径
    if (!serviceAvailable || typeof wt.verifyPath !== 'function') {
      if (!isMain) blockReasons.push('unknown-status');
      notes.push('无法复核路径（服务或能力缺失），状态不明');
    } else if (wt.verifyPath(entry.directory) === false) {
      blockReasons.push('path-unverifiable');
      notes.push(`路径复核失败: ${entry.directory}`);
    }

    // 状态不明：非 clean/dirty 一律阻止（任务书「无法查明状态时阻止清理」）。
    if (!isMain && entry.status !== 'clean' && entry.status !== 'dirty') {
      blockReasons.push('unknown-status');
      notes.push(`状态不明（${entry.status || '缺失'}），阻止清理`);
    }

    // 原分支未动检查
    let originalBranchUnchanged = null;
    if (typeof (wt && wt.currentBranch) === 'function') {
      const current = pickText(wt.currentBranch(entry.directory));
      entry.currentBranch = current;
      const expected = entry.originalBranch || entry.branch;
      if (current && expected && current !== expected) {
        blockReasons.push('branch-changed');
        notes.push(`原分支 ${expected} 已变为 ${current}`);
      } else if (expected) {
        originalBranchUnchanged = true;
      }
    }

    // 源和目标暂存区与工作目录差异比较
    if (wt && typeof wt.diff === 'function') {
      const recorded = {
        staged: entry.fileChanges.staged,
        unstaged: entry.fileChanges.unstaged,
        untracked: entry.fileChanges.untracked,
      };
      const comparison = compareGitState(recorded, wt.diff(entry.directory));
      entry.diffComparison = comparison;
      if (!comparison.equal) {
        blockReasons.push('diff-diverged');
        notes.push('源与目标的暂存区/工作目录差异不一致，需人工核对');
      }
    }

    // 可能丢失的文件
    const allFiles = [...new Set([...entry.fileChanges.staged, ...entry.fileChanges.unstaged, ...entry.fileChanges.untracked])];
    if (allFiles.length > 0) {
      if (entry.preserveUserChanges) {
        notes.push(`存在用户改动 ${allFiles.length} 项，按约定不自动清理`);
      } else {
        blockReasons.push('possible-file-loss');
        notes.push(`可能丢失文件: ${allFiles.join(', ')}`);
      }
    }

    // 仍有会话使用
    const associated = sessionList ? associatedSessionIds(entry, sessionsById, sessionsByDirectory) : entry.sessionIds.slice();
    entry.associatedSessionIds = associated;
    let inUse = false;
    for (const sid of associated) {
      if (isLive(sid)) { inUse = true; break; }
    }
    if (inUse) {
      blockReasons.push('in-use');
      notes.push('仍有会话在使用，阻止清理');
    } else if (associated.length > 0) {
      notes.push(`关联 ${associated.length} 条会话；移除仅删除目录，分支、提交与会话保留`);
    }
    if (!sessionList && entry.sessionIds.length > 0 && !isMain) {
      blockReasons.push('association-unverified');
      notes.push('会话清单缺失，关联无法复核');
    }

    entry.isMain = isMain;
    entry.originalBranchUnchanged = originalBranchUnchanged;
    entry.blockReasons = blockReasons;
    entry.notes = notes;
    entry.canRemove = blockReasons.length === 0;
    entry.requiresConfirmation = true; // 仅在用户单独确认后移除
  }

  return {
    entries,
    duplicatesRemoved,
    serviceAvailable,
    mainDirectory,
    requiresConfirmation: true,
    forceSupported: false, // 不得强制删除
    keepOnRemoval: ['branch', 'commits', 'sessions'],
    // 执行阶段复核所需（非序列化契约字段）：
    host: hostObj,
    sessionsById,
    verification: {
      pathsRechecked: serviceAvailable && typeof (wt && wt.verifyPath) === 'function',
      associationsRechecked: Boolean(sessionList),
      originalBranchUnchanged: entries.some((e) => e.originalBranchUnchanged === true),
      diffCompared: Boolean(wt && typeof wt.diff === 'function'),
    },
    warnings,
  };
}

function reverifyEntry(entry, host, sessionsById) {
  const hostObj = host && typeof host === 'object' ? host : {};
  const wt = hostObj.worktrees && typeof hostObj.worktrees === 'object' ? hostObj.worktrees : null;
  const blockReasons = [];

  if (!wt || typeof wt.verifyPath !== 'function') {
    blockReasons.push('unknown-status');
  } else if (wt.verifyPath(entry.directory) === false) {
    blockReasons.push('path-unverifiable');
  }

  if (wt && typeof wt.currentBranch === 'function') {
    const current = pickText(wt.currentBranch(entry.directory));
    const expected = entry.originalBranch || entry.branch;
    if (current && expected && current !== expected) blockReasons.push('branch-changed');
  }

  if (wt && typeof wt.diff === 'function') {
    const recorded = {
      staged: entry.fileChanges.staged,
      unstaged: entry.fileChanges.unstaged,
      untracked: entry.fileChanges.untracked,
    };
    if (!compareGitState(recorded, wt.diff(entry.directory)).equal) blockReasons.push('diff-diverged');
  }

  const isLive = (id) => {
    if (hostObj.sessions && typeof hostObj.sessions.isLive === 'function') return hostObj.sessions.isLive(id) === true;
    const rec = sessionsById.get(id);
    return rec ? rec.running === true : false;
  };
  for (const sid of entry.associatedSessionIds || []) {
    if (isLive(sid)) { blockReasons.push('in-use'); break; }
  }

  return { ok: blockReasons.length === 0, blockReasons };
}

export function applyCleanup(proposal, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const confirmedIds = normalizePathList(opts.confirmedIds);
  const host = proposal && proposal.host ? proposal.host : {};
  const entries = Array.isArray(proposal && proposal.entries) ? proposal.entries : [];
  const sessionsById = proposal && proposal.sessionsById instanceof Map ? proposal.sessionsById : new Map();
  const hostWorktrees = host.worktrees && typeof host.worktrees === 'object' ? host.worktrees : {};

  const notes = [];
  const results = [];
  if (opts.force === true) {
    notes.push('提案不支持强制删除：force 被忽略，仍按提案条件执行');
  }

  const confirmedSet = new Set(confirmedIds);
  for (const entry of entries) {
    if (!confirmedSet.has(entry.id)) {
      results.push({ id: entry.id, ok: false, reason: 'awaiting-confirmation', directory: entry.directory, branch: entry.branch });
      notes.push(`工作树 ${entry.id} 未确认，保留等待单独确认`);
      continue;
    }
    if (!entry.canRemove) {
      results.push({ id: entry.id, ok: false, reason: 'blocked', blockReasons: entry.blockReasons, directory: entry.directory, branch: entry.branch });
      notes.push(`工作树 ${entry.id} 被提案阻止: ${entry.blockReasons.join(', ')}`);
      continue;
    }
    // 操作前复核路径与关联
    const reverified = reverifyEntry(entry, host, sessionsById);
    if (!reverified.ok) {
      results.push({ id: entry.id, ok: false, reason: 'reverify-failed', blockReasons: reverified.blockReasons, directory: entry.directory, branch: entry.branch });
      notes.push(`工作树 ${entry.id} 复核未通过: ${reverified.blockReasons.join(', ')}`);
      continue;
    }
    // 移除选定的独立检出目录：使用工作树实际路径，不回退到原目录执行。
    const directory = entry.directory;
    if (!directory) {
      results.push({ id: entry.id, ok: false, reason: 'unknown-directory', directory: '', branch: entry.branch, residualBranch: entry.branch });
      notes.push(`工作树 ${entry.id} 无实际路径，无法移除`);
      continue;
    }
    try {
      if (typeof hostWorktrees.remove !== 'function') throw new Error('宿主未提供工作树移除能力');
      hostWorktrees.remove(directory);
      results.push({
        id: entry.id,
        ok: true,
        directory,
        branch: entry.branch,
        removed: true,
        kept: ['branch', 'commits', 'sessions'],
        residualBranch: null,
      });
    } catch (err) {
      results.push({
        id: entry.id,
        ok: false,
        directory,                          // 实际路径
        branch: entry.branch,
        residualBranch: entry.branch,       // 残留分支
        error: err && err.message ? err.message : String(err),
        fallbackToMain: false,              // 未回退到原目录执行
        note: '失败后保留现场，未回退到原目录执行，未自动清理用户改动',
      });
      notes.push(`工作树 ${entry.id} 移除失败：实际路径 ${directory}，残留分支 ${entry.branch}`);
    }
    // 不自动清理用户改动：不做额外的暂存/提交/丢弃动作。
    const userFiles = [
      ...entry.fileChanges.staged,
      ...entry.fileChanges.unstaged,
      ...entry.fileChanges.untracked,
    ];
    if (userFiles.length > 0) {
      notes.push(`工作树 ${entry.id} 的用户改动 ${userFiles.length} 项未自动清理`);
    }
  }

  return {
    ok: results.length > 0 && results.every((r) => r.ok),
    results,
    notes,
    removedDirectories: results.filter((r) => r.ok).map((r) => r.directory),
    fallbackToMain: false,
    autoCleanedUserChanges: false,
  };
}
