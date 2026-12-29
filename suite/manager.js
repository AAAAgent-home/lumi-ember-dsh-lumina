// 流眄 DSH 综合增强套件 · 会话管理器视图（子代理 B）
// 任务书 02：全部、已归档、未归档视图；按项目、分区、标签筛选；
// 选择父项目默认包含全部后代（可关闭）；归档预览不触发恢复或写入。
// 纯函数：只读消费会话记录，不写回、不触发宿主调用。
//
// 说明：
// - 项目层级由会话的 workingDirectory 推断（projectId -> 代表路径，取首个非空）。
//   后代判定使用路径段边界（'D:/work/sociology-annex' 不算 'D:/work/sociology' 的后代）。
// - filters.query 为可选扩展：默认查标题、用户消息、AI 回复和标签；
//   includeTools 开启后工具调用与结果文本才参与匹配（任务书 02 搜索口径）。
// - 排序：updatedAt 降序 -> createdAt 降序 -> id 升序（稳定、确定性）。

import { normalizeSession, dedupeById, parseEvents } from './model.js';

export const MANAGER_VIEWS = Object.freeze(['all', 'archived', 'unarchived']);

function normalizePath(p) {
  if (typeof p !== 'string') return '';
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

// child 是否为 parent 的严格子路径（段边界匹配，排除相似前缀误配）。
function isUnder(child, parent) {
  if (!child || !parent) return false;
  return child.length > parent.length && child.startsWith(parent + '/');
}

export function buildManagerView(sessions, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const view = opts.view === undefined ? 'all' : opts.view;
  if (!MANAGER_VIEWS.includes(view)) {
    throw new TypeError(`unknown manager view: ${String(opts.view)}`);
  }
  const filters = opts.filters && typeof opts.filters === 'object' ? opts.filters : {};
  const includeTools = opts.includeTools === true;
  const includeDescendants = opts.includeDescendants === undefined
    ? (filters.includeDescendants === undefined ? true : filters.includeDescendants === true)
    : opts.includeDescendants === true;

  const rawList = Array.isArray(sessions) ? sessions : [];
  // 按归属确定会话 ID 后去重（保留首次出现）。
  const uniques = dedupeById(rawList);

  // 项目路径表：projectId -> 代表工作目录（首个非空）。
  const projectPaths = new Map();
  for (const raw of uniques) {
    const s = normalizeSession(raw);
    if (s.projectId && s.workingDirectory && !projectPaths.has(s.projectId)) {
      projectPaths.set(s.projectId, normalizePath(s.workingDirectory));
    }
  }

  const items = [];
  for (const raw of uniques) {
    const s = normalizeSession(raw);
    const parsed = parseEvents(Array.isArray(raw.events) ? raw.events : []);

    if (view === 'archived' && !s.archived) continue;
    if (view === 'unarchived' && s.archived) continue;

    if (typeof filters.projectId === 'string' && filters.projectId.trim()) {
      const pid = filters.projectId.trim();
      if (s.projectId === pid) {
        // 命中本体。
      } else if (includeDescendants) {
        const parentPath = projectPaths.get(pid);
        const ownPath = projectPaths.get(s.projectId);
        const hit = Boolean(parentPath && ownPath && isUnder(ownPath, parentPath));
        if (!hit) continue;
      } else {
        continue;
      }
    }

    if (typeof filters.section === 'string' && filters.section.trim()) {
      if (s.section !== filters.section.trim()) continue;
    }

    if (Array.isArray(filters.tags) && filters.tags.length > 0) {
      const want = filters.tags
        .filter(t => typeof t === 'string' && t.trim())
        .map(t => t.trim());
      if (want.length > 0 && !s.tags.some(t => want.includes(t))) continue;
    }

    if (typeof filters.query === 'string' && filters.query.trim()) {
      const q = filters.query.trim().toLowerCase();
      const haystack = [s.title, ...s.tags, ...parsed.messages.map(m => m.text)];
      if (includeTools) {
        haystack.push(...parsed.toolEvents.map(t => t.text));
      }
      if (!haystack.some(h => typeof h === 'string' && h.toLowerCase().includes(q))) continue;
    }

    items.push({ ...s, toolCount: parsed.toolEvents.length });
  }

  // 排序：updatedAt 降序 -> createdAt 降序 -> id 升序。
  items.sort((a, b) => {
    const au = a.updatedAt || '';
    const bu = b.updatedAt || '';
    if (au !== bu) return au < bu ? 1 : -1;
    const ac = a.createdAt || '';
    const bc = b.createdAt || '';
    if (ac !== bc) return ac < bc ? 1 : -1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });

  return items;
}
