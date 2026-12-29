// 流眄 DSH 综合增强套件 · 增强侧栏与工作区树（子代理 B）
// 任务书 03：
// - 默认增强侧栏，可在设置中切回原生；保留皮肤、置顶、原生菜单和其他插件入口。
// - 自定义分区支持折叠、排序、新建、改名、移入和移出；每条会话最多一个分区；
//   多标签在管理器中管理和筛选；移动分区不改项目及执行目录。
// - 工作区树：按工作区注册路径寻找最近父级，递归展示；子工作区在父级直属会话前；
//   记住折叠状态；搜索定位展开祖先；只显示已注册的工作区。
// 纯函数：消费普通会话记录与注册表，不写回。
//
// 约定：
// - 分区状态形状 { sections: [{ name, order, collapsed }] }；操作函数返回新状态，不改入参。
// - 树节点：{ path, projectId, label, collapsed, matched, children, sessions }。
//   children（子工作区）先于 sessions（父级直属会话）渲染，见 flattenWorkspaceTree。
// - 会话可同时出现在工作区节点（按位置）与分区桶（按分组覆盖）；
//   uncategorized = 无分区且未匹配任何已注册工作区。
// - 置顶：raw.pinned === true 的会话在各列表中排前，并列入 preserved.pinned。

import { normalizeSession, dedupeById } from './model.js';

function normalizePath(p) {
  if (typeof p !== 'string') return '';
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

// child 是否为 parent 的严格子路径（段边界匹配，排除相似前缀误配）。
function isUnder(child, parent) {
  if (!child || !parent) return false;
  return child.length > parent.length && child.startsWith(parent + '/');
}

function baseName(path) {
  const parts = path.split('/').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : path;
}

// 最近父级：所有注册路径中最长的严格父路径。
function nearestParentPath(path, allPaths) {
  let best = null;
  for (const candidate of allPaths) {
    if (candidate === path) continue;
    if (isUnder(path, candidate)) {
      if (!best || candidate.length > best.length) best = candidate;
    }
  }
  return best;
}

function normalizeRegistered(workspaceTree) {
  const list = workspaceTree && Array.isArray(workspaceTree.registeredWorkspaces)
    ? workspaceTree.registeredWorkspaces
    : [];
  const seen = new Set();
  const out = [];
  for (const ws of list) {
    if (!ws || typeof ws !== 'object') continue;
    const path = normalizePath(ws.path);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push({
      path,
      projectId: typeof ws.projectId === 'string' && ws.projectId.trim() ? ws.projectId.trim() : null,
    });
  }
  return out;
}

function normalizeState(state) {
  const list = Array.isArray(state)
    ? state
    : (state && Array.isArray(state.sections) ? state.sections : []);
  return list
    .map((s, i) => ({
      name: typeof s.name === 'string' ? s.name.trim() : '',
      order: Number.isFinite(s && s.order) ? s.order : i,
      collapsed: Boolean(s && s.collapsed),
    }))
    .filter(s => s.name.length > 0);
}

const pinnedFirst = (a, b) => (a.pinned === b.pinned ? 0 : (a.pinned ? -1 : 1));

// 构建侧栏视图。options:
// - mode: 'enhanced'（默认）| 'native'
// - sections: 分区状态（数组或 { sections }）
// - collapsedWorkspaces: 记忆的工作区折叠路径列表
// - searchText: 可选搜索（工作区路径/项目/标题命中；展开命中项的祖先）
// - pluginEntries: 其他插件入口（透传保留）
export function buildEnhancedSidebar(sessions, workspaceTree, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const mode = opts.mode === 'native' ? 'native' : 'enhanced';

  const records = dedupeById(Array.isArray(sessions) ? sessions : []).map(raw => {
    const s = normalizeSession(raw);
    return { ...s, pinned: raw && raw.pinned === true };
  });

  const preserved = {
    skin: true,        // 侧栏不撤皮肤（外观由 appearance 模块管理）。
    nativeMenu: true,  // 保留原生右键菜单。
    pluginEntries: Array.isArray(opts.pluginEntries)
      ? opts.pluginEntries.map(e => (typeof e === 'string' ? { id: e, label: e } : { ...e }))
      : [],
    pinned: records.filter(r => r.pinned).map(r => r.id),
  };

  if (mode === 'native') {
    return { mode: 'native', preserved };
  }

  // ---- 自定义分区 ----
  const stateSections = normalizeState(opts.sections);
  const byOrder = [...stateSections].sort((a, b) => a.order - b.order);
  const definedNames = new Set(byOrder.map(s => s.name));
  const extraNames = [...new Set(records.map(r => r.section).filter(Boolean))]
    .filter(n => !definedNames.has(n))
    .sort();
  const collapsedSet = new Set(byOrder.filter(s => s.collapsed).map(s => s.name));
  const sections = [...byOrder.map(s => s.name), ...extraNames].map(name => ({
    name,
    collapsed: collapsedSet.has(name),
    sessions: records
      .filter(r => r.section === name)
      .map(r => ({ id: r.id, title: r.title, pinned: r.pinned }))
      .sort(pinnedFirst),
  }));

  // ---- 工作区树（只显示已注册的工作区）----
  const registered = normalizeRegistered(workspaceTree);
  const registeredPaths = registered.map(ws => ws.path);
  const nodeByPath = new Map();
  for (const ws of registered) {
    nodeByPath.set(ws.path, {
      path: ws.path,
      projectId: ws.projectId,
      label: baseName(ws.path),
      collapsed: false,
      matched: false,
      children: [],
      sessions: [],
    });
  }
  const roots = [];
  for (const ws of registered) {
    const parentPath = nearestParentPath(ws.path, registeredPaths);
    const node = nodeByPath.get(ws.path);
    if (parentPath) nodeByPath.get(parentPath).children.push(node);
    else roots.push(node);
  }
  const sortByPath = (list) => list.sort((a, b) => (a.path < b.path ? -1 : (a.path > b.path ? 1 : 0)));
  sortByPath(roots);
  for (const node of nodeByPath.values()) sortByPath(node.children);

  // 会话归属：最近父级（精确等于或严格子路径）。
  const assignOf = new Map(); // sessionId -> nodePath
  for (const r of records) {
    const dir = normalizePath(r.workingDirectory);
    if (!dir) continue;
    let best = null;
    for (const ws of registered) {
      if (dir === ws.path || isUnder(dir, ws.path)) {
        if (!best || ws.path.length > best.length) best = ws.path;
      }
    }
    if (best) {
      nodeByPath.get(best).sessions.push({ id: r.id, title: r.title, pinned: r.pinned });
      assignOf.set(r.id, best);
    }
  }
  for (const node of nodeByPath.values()) node.sessions.sort(pinnedFirst);

  // 折叠状态记忆。
  const collapsedPaths = new Set(
    (Array.isArray(opts.collapsedWorkspaces) ? opts.collapsedWorkspaces : []).map(normalizePath)
  );
  for (const node of nodeByPath.values()) {
    node.collapsed = collapsedPaths.has(node.path);
  }

  // 搜索：工作区路径/项目名/标题命中；展开命中项的祖先，使目标可见。
  let search = null;
  const text = typeof opts.searchText === 'string' ? opts.searchText.trim() : '';
  if (text) {
    const q = text.toLowerCase();
    const matchedPaths = new Set();
    for (const node of nodeByPath.values()) {
      const hit = node.path.toLowerCase().includes(q)
        || node.label.toLowerCase().includes(q)
        || (node.projectId !== null && node.projectId.toLowerCase().includes(q));
      if (hit) {
        node.matched = true;
        matchedPaths.add(node.path);
      }
    }
    // 会话标题命中：标记并展开其所属节点，使命中会话可见。
    for (const r of records) {
      if (!r.title || !r.title.toLowerCase().includes(q)) continue;
      const nodePath = assignOf.get(r.id);
      if (!nodePath) continue;
      const node = nodeByPath.get(nodePath);
      node.matched = true;
      node.collapsed = false;
      matchedPaths.add(nodePath);
    }
    const expandedAncestors = [];
    for (const nodePath of matchedPaths) {
      let current = nodeByPath.get(nodePath);
      while (current) {
        const parentPath = nearestParentPath(current.path, registeredPaths);
        if (!parentPath) break;
        const parentNode = nodeByPath.get(parentPath);
        if (!expandedAncestors.includes(parentPath)) expandedAncestors.push(parentPath);
        parentNode.collapsed = false;
        current = parentNode;
      }
    }
    search = { text, matched: [...matchedPaths], expandedAncestors };
  }

  // 未分类：无分区且未匹配任何已注册工作区。
  const uncategorized = records
    .filter(r => !r.section && !assignOf.has(r.id))
    .map(r => ({ id: r.id, title: r.title, pinned: r.pinned }))
    .sort(pinnedFirst);

  return {
    mode: 'enhanced',
    preserved,
    sections,
    uncategorized,
    workspaces: roots,
    search,
  };
}

// ---- 分区操作（纯函数，返回新状态/新会话数组，不改入参）----

export function createSection(state, name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new TypeError('section name must be a non-empty string');
  const sections = normalizeState(state);
  if (sections.some(s => s.name === trimmed)) throw new TypeError(`section already exists: ${trimmed}`);
  sections.push({ name: trimmed, order: sections.length, collapsed: false });
  return { sections };
}

// 改名：同步更新分区状态与会话的 section 引用；其余字段不动。
export function renameSection(state, sessions, from, to) {
  const a = typeof from === 'string' ? from.trim() : '';
  const b = typeof to === 'string' ? to.trim() : '';
  if (!a || !b) throw new TypeError('section names must be non-empty strings');
  const sections = normalizeState(state);
  const found = sections.find(s => s.name === a);
  if (!found) throw new TypeError(`section not found: ${a}`);
  if (sections.some(s => s.name === b)) throw new TypeError(`section already exists: ${b}`);
  found.name = b;
  const nextSessions = (Array.isArray(sessions) ? sessions : []).map(s => {
    if (s && s.section === a) return { ...s, section: b };
    return s;
  });
  return { state: { sections }, sessions: nextSessions };
}

// 移入/移出：每条会话最多一个分区（section 为单值字段，替换而非追加）。
// section 传 null/undefined 为移出。仅改 section，不改项目与执行目录。
export function moveSessionToSection(sessions, sessionId, section) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!id) throw new TypeError('sessionId must be a non-empty string');
  const target = section === null || section === undefined
    ? null
    : (typeof section === 'string' ? section.trim() : String(section));
  const list = Array.isArray(sessions) ? sessions : [];
  if (!list.some(s => s && s.id === id)) throw new TypeError(`session not found: ${id}`);
  return list.map(s => (s && s.id === id ? { ...s, section: target } : s));
}

export function reorderSection(state, name, toIndex) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new TypeError('section name must be a non-empty string');
  const sections = normalizeState(state);
  const from = sections.findIndex(s => s.name === trimmed);
  if (from === -1) throw new TypeError(`section not found: ${trimmed}`);
  if (!Number.isSafeInteger(toIndex) || toIndex < 0 || toIndex >= sections.length) {
    throw new TypeError('toIndex out of range');
  }
  const [moved] = sections.splice(from, 1);
  sections.splice(toIndex, 0, moved);
  sections.forEach((s, i) => { s.order = i; });
  return { sections };
}

export function sortSectionsByName(state) {
  const sections = normalizeState(state);
  sections.sort((a, b) => (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0)));
  sections.forEach((s, i) => { s.order = i; });
  return { sections };
}

export function toggleSectionCollapsed(state, name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new TypeError('section name must be a non-empty string');
  const sections = normalizeState(state);
  const found = sections.find(s => s.name === trimmed);
  if (!found) throw new TypeError(`section not found: ${trimmed}`);
  found.collapsed = !found.collapsed;
  return { sections };
}

// 工作区折叠状态：切换并返回新列表（宿主持久化该列表即「记住折叠状态」）。
export function toggleWorkspaceCollapsed(collapsedPaths, path) {
  const p = normalizePath(path);
  if (!p) throw new TypeError('workspace path must be a non-empty string');
  const list = (Array.isArray(collapsedPaths) ? collapsedPaths : []).map(normalizePath);
  return list.includes(p) ? list.filter(x => x !== p) : [...list, p];
}

// 渲染顺序：工作区节点 -> 其子工作区（递归）-> 父级直属会话。
// 折叠节点只输出自身，隐藏后代与直属会话。
export function flattenWorkspaceTree(nodes) {
  const out = [];
  const walk = (node) => {
    out.push({
      kind: 'workspace',
      path: node.path,
      projectId: node.projectId,
      label: node.label,
      collapsed: node.collapsed === true,
      matched: node.matched === true,
    });
    if (node.collapsed === true) return;
    for (const child of Array.isArray(node.children) ? node.children : []) walk(child);
    for (const s of Array.isArray(node.sessions) ? node.sessions : []) {
      out.push({ kind: 'session', id: s.id, title: s.title, pinned: s.pinned === true, path: node.path });
    }
  };
  for (const node of Array.isArray(nodes) ? nodes : []) walk(node);
  return out;
}
