// 流眄 DSH 综合增强套件 · 工作区树与分类（任务书 03）
// 纯函数：按注册路径前缀识别最近父级（段边界匹配，相似前缀不误配），
// 递归构树，子工作区排在父级直属会话前，保留折叠状态，只显示已注册工作区。

import { normalizeSession } from './model.js';

function normalizePath(p) {
  if (typeof p !== 'string') return '';
  let s = p.trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s.toLowerCase();
}

// parent 是 child 的段边界前缀（含相等）。'sociol' 不匹配 'sociology'。
function isPathPrefix(parent, child) {
  if (!parent || !child) return false;
  if (child === parent) return true;
  return child.startsWith(parent + '/');
}

/**
 * 按路径前缀取最近已注册父级（含相等，即会话所在工作区本身）。
 * 相似前缀（sociology vs sociol-prefix）因段边界不误配。
 * @returns {{path: string, projectId: string|null}|null}
 */
export function findNearestParent(path, registeredWorkspaces) {
  const target = normalizePath(path);
  if (!target) return null;
  const list = Array.isArray(registeredWorkspaces) ? registeredWorkspaces : [];
  let best = null;
  for (const w of list) {
    if (!w || typeof w !== 'object') continue;
    const wp = normalizePath(w.path);
    if (!wp) continue;
    if (!isPathPrefix(wp, target)) continue;
    if (!best || wp.length > best.normalizedPath.length) {
      best = {
        path: typeof w.path === 'string' ? w.path : '',
        projectId: typeof w.projectId === 'string' && w.projectId.trim() ? w.projectId.trim() : null,
        normalizedPath: wp,
      };
    }
  }
  return best ? { path: best.path, projectId: best.projectId } : null;
}

/**
 * 递归工作区树。只显示已注册工作区；未匹配任何注册路径的会话不进入树。
 * 节点：{ path, projectId, workspace, sessions, children, collapsed }。
 * options.collapsedIds：按路径或 projectId 记住折叠状态。
 * @returns {Array} 根节点数组（按路径排序）。
 */
export function buildWorkspaceTree(registeredWorkspaces, sessions, options = {}) {
  // 折叠状态按规范化路径或 projectId 记住；入口统一规范化以兼容大小写。
  const collapsedIds = new Set(
    (Array.isArray(options.collapsedIds) ? options.collapsedIds : [])
      .filter(x => typeof x === 'string' && x.trim())
      .map(x => normalizePath(x)),
  );
  const wsList = Array.isArray(registeredWorkspaces) ? registeredWorkspaces : [];
  const sessionList = Array.isArray(sessions) ? sessions : [];

  const nodes = new Map();
  for (const w of wsList) {
    if (!w || typeof w !== 'object') continue;
    const np = normalizePath(w.path);
    if (!np || nodes.has(np)) continue;
    const projectId = typeof w.projectId === 'string' && w.projectId.trim() ? w.projectId.trim() : null;
    nodes.set(np, {
      path: typeof w.path === 'string' ? w.path : '',
      normalizedPath: np,
      projectId,
      workspace: w,
      sessions: [],
      children: [],
      collapsed: collapsedIds.has(np) || (projectId !== null && collapsedIds.has(normalizePath(projectId))),
    });
  }

  // 父子关系：最近已注册祖先；无祖先则为根。
  const roots = [];
  for (const node of nodes.values()) {
    let parent = null;
    for (const other of nodes.values()) {
      if (other === node) continue;
      if (isPathPrefix(other.normalizedPath, node.normalizedPath)) {
        if (!parent || other.normalizedPath.length > parent.normalizedPath.length) parent = other;
      }
    }
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list) => list.sort((a, b) => a.normalizedPath.localeCompare(b.normalizedPath));
  for (const node of nodes.values()) sortNodes(node.children);
  sortNodes(roots);

  // 会话归属：按工作目录找最近注册工作区；未注册的会话不显示。按 ID 去重。
  const seen = new Set();
  for (const raw of sessionList) {
    if (!raw || typeof raw !== 'object') continue;
    const s = normalizeSession(raw);
    if (!s.id || seen.has(s.id)) continue;
    const match = findNearestParent(s.workingDirectory, wsList);
    if (!match) continue; // 只显示已注册工作区
    const np = normalizePath(match.path);
    const node = nodes.get(np);
    if (!node) continue;
    seen.add(s.id);
    node.sessions.push(s);
  }
  for (const node of nodes.values()) {
    node.sessions.sort((a, b) => (a.title || '').localeCompare(b.title || '') || String(a.id).localeCompare(String(b.id)));
  }

  return roots;
}

/**
 * 展平节点为显示顺序：子工作区（含子树）排在父级直属会话前。
 * 返回 [{kind:'workspace', path, projectId, collapsed} | {kind:'session', session}]。
 */
export function flattenWorkspaceNode(node) {
  const out = [];
  const walk = (n) => {
    out.push({ kind: 'workspace', path: n.path, projectId: n.projectId, collapsed: n.collapsed === true });
    for (const child of n.children || []) walk(child);
    for (const s of n.sessions || []) out.push({ kind: 'session', session: s });
  };
  if (node) walk(node);
  return out;
}

/**
 * 搜索定位展开祖先：返回从根到会话所在工作区的路径链（含所在节点）。
 * 未找到返回 []。
 */
export function ancestorsForSession(tree, sessionId) {
  const roots = Array.isArray(tree) ? tree : [];
  const walk = (node, chain) => {
    const next = [...chain, node.path];
    if ((node.sessions || []).some(s => s.id === sessionId)) return next;
    for (const child of node.children || []) {
      const found = walk(child, next);
      if (found) return found;
    }
    return null;
  };
  for (const root of roots) {
    const found = walk(root, []);
    if (found) return found;
  }
  return [];
}

/**
 * 每会话最多一个分区；sectionId 为 null/空串时清除分区。
 * 返回新对象，不改原记录。
 */
export function applySection(session, sectionId) {
  const base = normalizeSession(session && typeof session === 'object' ? session : {});
  const next = typeof sectionId === 'string' && sectionId.trim() ? sectionId.trim() : null;
  return { ...base, section: next };
}

/**
 * 选父项目默认含全部后代会话，可关闭。
 * 后代关系来自 registeredWorkspaces 的路径层级（projectId 对应工作区）。
 * options：{ registeredWorkspaces, includeDescendants=true }。
 * 未提供注册表时只按 projectId 精确匹配（无后代信息，不伪造）。
 */
export function includeDescendantsSessions(sessions, projectId, options = {}) {
  const wsList = Array.isArray(options.registeredWorkspaces) ? options.registeredWorkspaces : [];
  const includeDescendants = options.includeDescendants !== false;
  const target = typeof projectId === 'string' ? projectId.trim() : '';

  const parent = wsList.find(w => w && typeof w.projectId === 'string' && w.projectId.trim() === target);
  const parentPath = parent ? normalizePath(parent.path) : '';

  const descendantProjectIds = new Set();
  if (parentPath && includeDescendants) {
    for (const w of wsList) {
      if (!w || typeof w !== 'object') continue;
      const wp = normalizePath(w.path);
      if (!wp || wp === parentPath || !isPathPrefix(parentPath, wp)) continue;
      if (typeof w.projectId === 'string' && w.projectId.trim()) descendantProjectIds.add(w.projectId.trim());
    }
  }

  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(sessions) ? sessions : []) {
    if (!raw || typeof raw !== 'object') continue;
    const s = normalizeSession(raw);
    if (!s.id || seen.has(s.id)) continue;
    if (s.projectId === target) { seen.add(s.id); out.push(s); continue; }
    if (includeDescendants && s.projectId && descendantProjectIds.has(s.projectId)) {
      seen.add(s.id);
      out.push(s);
    }
  }
  return out;
}
