// 流眄 DSH 综合增强套件 · 主机集成层
// 把 A/B/C 的纯函数模块接到 DSH 宿主服务上，形成可试用的统一入口。
// host 需提供：record(id)、events(id)、sessions.list()、workspaceRegistry、
// workingDirectory.set、flush（隔离 Host 模拟即满足；真实宿主由适配层提供同一接口）。
// 真实宿主 UI（DOM 渲染、跨窗、设置服务映射）另行联调，本层只保证数据/服务接线。

import { normalizeSession } from './model.js';
import { searchSessions } from './search.js';
import { buildManagerView } from './manager.js';
import { buildEnhancedSidebar } from './sidebar.js';
import { buildContextMenu } from './context-menu.js';
import { planMove, executeMove } from './move.js';
import { buildCopyVariants } from './copy.js';
import { planFork } from './fork.js';
import { collectDeleteTargets, precheckDelete } from './archive-safety.js';
import { planBatchDelete, executeBatchDelete } from './delete.js';
import { createRegistry, moduleMenuEntries } from './registry.js';
import * as presets from './presets.js';
import { coordinateWindows } from './window.js';
import { planWorktreeCreation, listWorktrees, proposeCleanup, applyCleanup } from './worktree.js';

export function createSuite(host, options = {}) {
  const registry = createRegistry(options.registryOverrides);

  function recordOf(id) {
    if (typeof host.record === 'function') return host.record(id);
    if (host.sessions && typeof host.sessions.get === 'function') return host.sessions.get(id);
    return null;
  }

  function eventsOf(id) {
    if (typeof host.events === 'function') return host.events(id);
    return [];
  }

  // 全部会话记录（配对事件），供检索/管理器/侧栏使用。
  function sessionRecords() {
    const list = host.sessions && typeof host.sessions.list === 'function' ? host.sessions.list() : [];
    return list.map(rec => ({ ...rec, events: eventsOf(rec.id) }));
  }

  function workspaceTree() {
    return (host.workspaceRegistry && Array.isArray(host.workspaceRegistry.registeredWorkspaces))
      ? host.workspaceRegistry.registeredWorkspaces : [];
  }

  return {
    registry,
    moduleMenuEntries: () => moduleMenuEntries(registry),
    presets,

    listSessions: () => (host.sessions && typeof host.sessions.list === 'function' ? host.sessions.list() : []),

    search: (query, searchOptions = {}) => searchSessions(sessionRecords(), query, searchOptions),

    managerView: (view, filters = {}) => buildManagerView(sessionRecords(), { view, filters }),

    sidebar: (mode = 'enhanced', sidebarOptions = {}) =>
      buildEnhancedSidebar(sessionRecords(), workspaceTree(), { mode, ...sidebarOptions }),

    contextMenu: (sessionId, menuOptions = {}) => {
      const rec = recordOf(sessionId);
      if (!rec) return { sessionId, actions: [], reason: 'unknown-session' };
      return buildContextMenu({ ...rec, events: eventsOf(sessionId) }, menuOptions);
    },

    moveToProject: (sessionId, targetProjectId, moveOptions = {}) =>
      executeMove(host, sessionId, targetProjectId, moveOptions),
    planMove: (sessionId, targetProjectId, targetWorkspacePath, moveOptions = {}) => {
      const rec = recordOf(sessionId);
      return planMove(rec || {}, targetProjectId, targetWorkspacePath, moveOptions);
    },

    copyVariants: (sessionId) => {
      const rec = recordOf(sessionId);
      if (!rec) return null;
      return buildCopyVariants(rec, eventsOf(sessionId));
    },

    forkSession: (sessionId, forkOptions = {}) => {
      const rec = recordOf(sessionId);
      if (!rec) return { ok: false, reason: 'unknown-session', sessionId };
      return planFork(rec, eventsOf(sessionId), forkOptions);
    },

    deleteTargets: (selectedIds) => collectDeleteTargets(host, selectedIds),
    precheck: (selectedIds) => precheckDelete(host, collectDeleteTargets(host, selectedIds)),
    planDelete: (selectedIds) => planBatchDelete(host, selectedIds),
    executeDelete: (selectedIds, deleteOptions = {}) =>
      executeBatchDelete(host, collectDeleteTargets(host, selectedIds), deleteOptions),

    windows: (windowState = {}) => coordinateWindows(windowState),

    worktree: {
      plan: (sessionId, worktreeOptions = {}) => {
        const rec = recordOf(sessionId);
        return planWorktreeCreation(rec || {}, worktreeOptions);
      },
      list: () => listWorktrees(host),
      cleanupProposal: () => proposeCleanup(listWorktrees(host), sessionRecords(), host),
      applyCleanup: (proposal, cleanupOptions = {}) => applyCleanup(proposal, cleanupOptions),
    },

    // 供集成测试与宿主联调：规范化单条记录。
    normalizeSession,
  };
}
