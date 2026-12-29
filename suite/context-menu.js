// 流眄 DSH 综合增强套件 · 右键菜单动作描述符（子代理 B）
// 任务书 04：保留 DSH 右键和省略号现有操作，扩充复制、移至项目、移至分区、
// 分叉、在新窗口中打开和删除。按被点击行定位目标，不得误用前台会话。
// 复制和分叉用二级菜单。
// 本模块只产出动作描述符（id + 参数），不直接调用 A/C 的实现，便于独立测试。
//
// 约定：
// - 描述符：{ id, label, source: 'native'|'suite'|'ellipsis', sessionId, params, children?, requires? }。
// - 顺序：原生操作（原顺序）-> 套件动作（固定顺序）-> 省略号操作（原顺序）。
// - requires 声明所需模块开关；宿主结合 registry.requireModule 渲染启用入口。
// - session 为空时保留菜单结构，sessionId 为 null（宿主据此禁用动作）。

import { normalizeSession } from './model.js';

export const SUITE_ACTION_IDS = Object.freeze([
  'copy', 'moveToProject', 'moveToSection', 'fork', 'openInNewWindow', 'delete',
]);

// 复制二级菜单（任务书 04 本地复制项；复制无需模型）。
export const COPY_SUBMENU = Object.freeze([
  { id: 'copy:title', label: '复制标题' },
  { id: 'copy:sessionId', label: '复制会话 ID' },
  { id: 'copy:workingDirectory', label: '复制当前工作目录' },
  { id: 'copy:sessionLink', label: '复制会话链接' },
  { id: 'copy:markdown', label: '复制为 Markdown' },
  { id: 'copy:lastRound', label: '复制最近一轮对话' },
  { id: 'copy:allUserQuestions', label: '复制全部用户提问' },
  { id: 'copy:allVisibleConversation', label: '复制全部可见对话' },
]);

// 分叉二级菜单：目的地与截止位置；新工作树分叉依赖 worktree 模块。
export const FORK_SUBMENU = Object.freeze([
  { id: 'fork:currentWorkspace', label: '在当前工作区分叉' },
  { id: 'fork:otherProject', label: '分叉到其他项目' },
  { id: 'fork:newWorktree', label: '分叉到新 Git 工作树', requires: ['worktree'] },
  { id: 'fork:chooseMessage', label: '指定消息截止位置' },
]);

function normalizePreserved(list, source) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ id: item.trim(), label: item.trim(), source });
    } else if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
      const normalized = {
        id: item.id.trim(),
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : item.id.trim(),
        source,
      };
      if (item.params && typeof item.params === 'object') normalized.params = { ...item.params };
      out.push(normalized);
    }
  }
  return out;
}

function normalizeEnabled(enabledActions) {
  if (enabledActions === undefined || enabledActions === null) {
    return new Set(SUITE_ACTION_IDS);
  }
  if (!Array.isArray(enabledActions)) throw new TypeError('enabledActions must be an array');
  return new Set(enabledActions.filter(id => SUITE_ACTION_IDS.includes(id)));
}

export function buildContextMenu(session, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  // 被点击行的会话；空会话时保留菜单结构，目标为 null。
  const s = normalizeSession(session || {});
  const enabled = normalizeEnabled(opts.enabledActions);
  const native = normalizePreserved(opts.nativeActions, 'native');
  const ellipsis = normalizePreserved(opts.ellipsisActions, 'ellipsis');

  const baseParams = {
    sessionId: s.id,
    workingDirectory: s.workingDirectory,
    projectId: s.projectId,
  };
  const bind = (descriptor) => ({ ...descriptor, sessionId: s.id });

  const items = [];

  // 1) 保留 DSH 原生右键操作（原顺序）。
  for (const a of native) {
    items.push({ ...a, sessionId: s.id, params: { sessionId: s.id, ...(a.params || {}) } });
  }

  // 2) 套件扩充动作（固定顺序）。
  if (enabled.has('copy')) {
    items.push(bind({
      id: 'copy',
      label: '复制',
      source: 'suite',
      params: { ...baseParams },
      children: COPY_SUBMENU.map(item => bind({
        ...item,
        source: 'suite',
        params: { ...baseParams },
      })),
    }));
  }
  if (enabled.has('moveToProject')) {
    items.push(bind({
      id: 'moveToProject',
      label: '移至项目',
      source: 'suite',
      params: { ...baseParams, currentProjectId: s.projectId },
    }));
  }
  if (enabled.has('moveToSection')) {
    items.push(bind({
      id: 'moveToSection',
      label: '移至分区',
      source: 'suite',
      params: { ...baseParams, currentSection: s.section },
    }));
  }
  if (enabled.has('fork')) {
    items.push(bind({
      id: 'fork',
      label: '分叉',
      source: 'suite',
      // 默认继承源会话模型与 Agent 预设（由 C 实现执行）。
      params: { ...baseParams, model: s.model, agentPreset: s.agentPreset },
      children: FORK_SUBMENU.map(item => bind({
        ...item,
        source: 'suite',
        params: { ...baseParams, model: s.model, agentPreset: s.agentPreset },
        ...(item.requires ? { requires: [...item.requires] } : {}),
      })),
    }));
  }
  if (enabled.has('openInNewWindow')) {
    items.push(bind({
      id: 'openInNewWindow',
      label: '在新窗口中打开',
      source: 'suite',
      requires: ['multiWindow'],
      params: { ...baseParams },
    }));
  }
  if (enabled.has('delete')) {
    // B 只发出删除请求；统一预检与执行由 A 实现。
    items.push(bind({
      id: 'delete',
      label: '删除',
      source: 'suite',
      params: { ...baseParams, destructive: true, requiresConfirm: true },
    }));
  }

  // 3) 保留省略号现有操作（原顺序）。
  for (const a of ellipsis) {
    items.push({ ...a, sessionId: s.id, params: { sessionId: s.id, ...(a.params || {}) } });
  }

  return items;
}
