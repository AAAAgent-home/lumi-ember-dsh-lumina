// 流眄 DSH 综合增强套件 · 分叉模块（任务书 04）
// 纯函数：消费普通会话记录与对话事件数组，不依赖宿主，可离线测试。
// planFork(sourceSession, sourceEvents, options) → 分叉计划。
//
// 约定（任务书 04 / 接入提案与未决边界）：
// - 默认继承源会话模型与 Agent 预设，options 可独立覆盖，且不反向影响源会话。
// - 历史分叉核验：指定消息包含在内（cutoffIncluded），之后的对话不继承（laterNotInherited）。
// - 四种配置情形可测：刚切换模型、只改模型、只改预设、源配置不可用。
// - 新 Git 工作树默认带入已跟踪文件的已暂存与未暂存修改（可关闭）；
//   未跟踪文件默认不选供逐项勾选；显示对话截止位置、起始提交和实际带入范围；
//   仅切换新会话的工作目录。
// - 原生 fork 请求不能指定其他预设，且带已开始轮次的历史通常锁定预设：
//   受限时在返回值中明确说明（presetLocked + warnings），不以空会话替代。

import { normalizeSession } from './model.js';

function pickText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

// 事件序号：缺失时以数组下标兜底（与 model.js parseEvents 口径一致）。
function eventSeq(event, index) {
  return event && Number.isSafeInteger(event.seq) ? event.seq : index;
}

function isUserMessage(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.type === 'user/message') return true;
  const data = event.data && typeof event.data === 'object' ? event.data : null;
  const message = data && typeof data.message === 'object' ? data.message : data;
  return Boolean(message && message.role === 'user');
}

function normalizeTrackedChanges(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => c && typeof c === 'object' && pickText(c.path))
    .map((c) => ({ path: pickText(c.path), staged: c.staged === true, unstaged: c.unstaged === true }));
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

function slugCommit(commit) {
  return String(commit).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 12);
}

// 新 Git 工作树子计划：默认带入已暂存+未暂存，未跟踪默认不选。
function buildWorktreePlan(source, spec, cutoffSeq) {
  const warnings = [];
  const baseCommit = pickText(spec.baseCommit) || 'HEAD';
  const includeStaged = spec.includeStaged !== false;    // 默认带入已暂存修改
  const includeUnstaged = spec.includeUnstaged !== false; // 默认带入未暂存修改
  const trackedChanges = normalizeTrackedChanges(spec.trackedChanges);
  const untrackedCandidates = normalizePathList(spec.untracked);
  let untrackedSelected = normalizePathList(spec.untrackedSelected);
  for (const path of untrackedSelected) {
    if (!untrackedCandidates.includes(path)) {
      warnings.push(`untrackedSelected 中的 ${path} 不在候选清单，已忽略`);
    }
  }
  untrackedSelected = untrackedSelected.filter((p) => untrackedCandidates.includes(p));

  const carriedStaged = includeStaged ? trackedChanges.filter((c) => c.staged).map((c) => c.path) : [];
  const carriedUnstaged = includeUnstaged ? trackedChanges.filter((c) => c.unstaged).map((c) => c.path) : [];
  const carriedUntracked = untrackedSelected.slice();

  const targetDirectory =
    pickText(spec.targetDirectory) ||
    (source.workingDirectory
      ? `${source.workingDirectory}-worktrees/${slugCommit(baseCommit)}`
      : null);
  if (!targetDirectory) {
    warnings.push('源会话无工作目录且未提供 targetDirectory，无法派生工作树路径');
  }

  // 显示：对话截止位置、起始提交和实际带入范围。
  const summary = [
    `对话截止: seq=${cutoffSeq}`,
    `起始提交: ${baseCommit}`,
    `带入范围: 已暂存 ${carriedStaged.length} 项、未暂存 ${carriedUnstaged.length} 项、未跟踪已选 ${carriedUntracked.length}/${untrackedCandidates.length} 项`,
  ].join('；');

  return {
    baseCommit,
    includeStaged,
    includeUnstaged,
    trackedChanges,
    untrackedCandidates,
    untrackedSelected,
    carriedStaged,
    carriedUnstaged,
    carriedUntracked,
    targetDirectory,
    summary,
    switchesWorkingDirectoryOnly: true,
    warnings,
  };
}

export function planFork(sourceSession, sourceEvents, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const warnings = [];

  const source = normalizeSession(sourceSession || {});
  const events = Array.isArray(sourceEvents) ? sourceEvents : [];
  if (!Array.isArray(sourceEvents)) {
    warnings.push('sourceEvents 不是数组，按空历史处理');
  }

  // ---- 对话截止位置：指定消息包含在内，之后的对话不继承 ----
  const maxSeq = events.length ? Math.max(...events.map((e, i) => eventSeq(e, i))) : null;
  let cutoffSeq;
  if (Number.isSafeInteger(opts.cutoffSeq)) {
    cutoffSeq = opts.cutoffSeq;
  } else if (opts.cutoffSeq != null && Number.isFinite(Number(opts.cutoffSeq))) {
    cutoffSeq = Math.trunc(Number(opts.cutoffSeq));
    warnings.push(`cutoffSeq 非整数，取整为 ${cutoffSeq}`);
  } else {
    cutoffSeq = maxSeq; // 未指定：继承全部历史
  }

  const inheritedEvents = [];
  const laterNotInherited = [];
  for (let i = 0; i < events.length; i++) {
    const seq = eventSeq(events[i], i);
    if (cutoffSeq == null || seq <= cutoffSeq) inheritedEvents.push(events[i]);
    else laterNotInherited.push(seq);
  }

  let cutoffIncluded = false;
  if (cutoffSeq != null) {
    cutoffIncluded = inheritedEvents.some((e, i) => eventSeq(e, i) === cutoffSeq);
    if (!cutoffIncluded && events.length > 0) {
      warnings.push(`未找到 seq=${cutoffSeq} 的指定消息，截止位置无法精确对齐（已继承 ${inheritedEvents.length} 条事件）`);
    }
  }
  if (events.length === 0 && Number.isSafeInteger(opts.cutoffSeq)) {
    warnings.push('源会话无历史事件，分叉为空历史起点');
  }

  // ---- 模型与 Agent 预设：默认继承，可独立覆盖，不反向影响源会话 ----
  // 上一轮实际使用的模型（事件 data.model），用于识别「刚切换模型」。
  let lastRoundModel = null;
  for (let i = events.length - 1; i >= 0; i--) {
    const data = events[i] && typeof events[i] === 'object' ? events[i].data : null;
    const model = data && pickText(data.model);
    if (model) { lastRoundModel = model; break; }
  }
  const requestedModel = pickText(opts.model);
  const requestedPreset = pickText(opts.agentPreset);
  const inheritedModel = requestedModel ?? source.model;
  const inheritedAgentPreset = requestedPreset ?? source.agentPreset;

  if (lastRoundModel && source.model && lastRoundModel !== source.model) {
    warnings.push(`源会话刚切换模型（上一轮 ${lastRoundModel} → 当前 ${source.model}）；分叉继承当前会话模型，不回改源会话`);
  }
  if (!source.model && !requestedModel) warnings.push('源会话模型不可用，分叉后需手动选择模型');
  if (!source.agentPreset && !requestedPreset) warnings.push('源会话 Agent 预设不可用，分叉后需手动选择预设');

  // ---- 原生 fork 预设限制：带已开始轮次的历史通常锁定预设 ----
  const hasStartedRounds = events.some(isUserMessage);
  const presetLocked = Boolean(
    requestedPreset && source.agentPreset && requestedPreset !== source.agentPreset && hasStartedRounds,
  );
  if (presetLocked) {
    warnings.push(
      `原生 fork 请求不能指定其他预设，且带已开始轮次的历史通常锁定预设（${source.agentPreset} → ${requestedPreset}）；` +
      '计划保留请求值并明确提示，宿主拒绝时改用新建会话显式指定预设并复制历史，不以空会话替代',
    );
  }

  // ---- 目标工作区 / 项目 ----
  const requestedWorkspace = pickText(opts.targetWorkspace);
  const targetWorkspace = requestedWorkspace ?? source.workingDirectory;
  const targetProjectId = pickText(opts.targetProjectId) ?? source.projectId;

  // ---- 新 Git 工作树 ----
  let newGitWorktree = null;
  if (opts.newGitWorktree === true) {
    newGitWorktree = buildWorktreePlan(source, {}, cutoffSeq);
  } else if (opts.newGitWorktree && typeof opts.newGitWorktree === 'object') {
    newGitWorktree = buildWorktreePlan(source, opts.newGitWorktree, cutoffSeq);
  }

  // 仅切换新会话的工作目录：工作树目录优先，其次显式目标工作区，最后源工作目录。
  let effectiveWorkspace = targetWorkspace;
  if (newGitWorktree && newGitWorktree.targetDirectory) {
    if (requestedWorkspace && requestedWorkspace !== newGitWorktree.targetDirectory) {
      warnings.push(`同时指定了 targetWorkspace 与新工作树；新会话工作目录采用工作树目录 ${newGitWorktree.targetDirectory}`);
    }
    effectiveWorkspace = newGitWorktree.targetDirectory;
    for (const w of newGitWorktree.warnings) warnings.push(w);
  }

  const newSession = {
    id: source.id ? `fork-of-${source.id}` : null,
    title: source.title,
    workingDirectory: effectiveWorkspace || '',
    projectId: targetProjectId,
    archived: false,
    forkedFrom: source.id,
    model: inheritedModel,
    agentPreset: inheritedAgentPreset,
    tags: source.tags.slice(),
    section: source.section,
    sideConversations: [],
    running: false,
    createdAt: null,
    updatedAt: null,
  };

  return {
    newSession,
    inheritedModel,
    inheritedAgentPreset,
    cutoffSeq,
    cutoffIncluded,
    laterNotInherited,
    targetWorkspace,
    targetProjectId,
    newGitWorktree,
    openInNewWindow: opts.openInNewWindow === true,
    warnings,
    // 补充信息（不替代以上约定字段）：
    inheritedEvents,
    presetLocked,
    workingDirectoryScope: 'new-session-only',
    sourceSnapshot: source, // 规范化快照，供核验源会话未被反向影响
  };
}
