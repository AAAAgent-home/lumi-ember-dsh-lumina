// Shared controller. Real DSH adapters return effects verified by the service.
// The standalone planning interface below remains available for logic tests only.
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
  if(host.data){
    const {data,prefs,forks,deletion}=host;
    if(!prefs||!forks||!deletion)throw new TypeError('实际宿主缺少适配器');
    return {
      data,prefs,
      forkOptions:forks.options,gitPreview:forks.gitPreview,forkSession:forks.fork,
      planDelete:deletion.plan,executeDelete:deletion.execute,
    };
  }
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
    data: host.data,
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
    precheck: (selectedIds) => precheckDelete(host, selectedIds),
    planDelete: (selectedIds) => planBatchDelete(host, selectedIds),
    executeDelete: (selectedIds, deleteOptions = {}) =>
      executeBatchDelete(host, selectedIds, deleteOptions),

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
