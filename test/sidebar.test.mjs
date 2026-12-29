// 增强侧栏与工作区树测试（子代理 B）。运行：node --test test\sidebar.test.mjs
// 覆盖：增强/原生切换；分区折叠/排序/新建/改名/移入/移出；每会话最多一个分区；
// 移动分区不改项目与执行目录；工作区树最近父级/递归/相似前缀/折叠状态/搜索展开祖先。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEnhancedSidebar, createSection, renameSection, moveSessionToSection,
  reorderSection, sortSectionsByName, toggleSectionCollapsed,
  toggleWorkspaceCollapsed, flattenWorkspaceTree,
} from '../suite/sidebar.js';
import { workspaceTree } from './fixtures.js';

let failures = 0;
const t = (name, fn) => test(name, async () => {
  try { await fn(); } catch (err) { failures++; throw err; }
});
after(() => { if (failures === 0) console.log('SIDEBAR=PASS'); });

t('增强/原生切换：原生保留皮肤、原生菜单与插件入口', () => {
  const sessions = [
    { id: 'n1', title: 'N', workingDirectory: 'D:/work/other', projectId: 'other', pinned: true },
  ];
  const tree = { registeredWorkspaces: [{ path: 'D:/work/other', projectId: 'other' }] };
  const native = buildEnhancedSidebar(sessions, tree, {
    mode: 'native',
    pluginEntries: ['market', { id: 'clock', label: '时钟' }],
  });
  assert.equal(native.mode, 'native');
  assert.equal(native.sections, undefined);
  assert.equal(native.workspaces, undefined);
  assert.equal(native.preserved.skin, true);
  assert.equal(native.preserved.nativeMenu, true);
  assert.deepEqual(native.preserved.pluginEntries, [{ id: 'market', label: 'market' }, { id: 'clock', label: '时钟' }]);
  assert.deepEqual(native.preserved.pinned, ['n1']);
  // 缺省为增强模式。
  const enhanced = buildEnhancedSidebar(sessions, tree);
  assert.equal(enhanced.mode, 'enhanced');
  assert.ok(Array.isArray(enhanced.workspaces));
  assert.equal(enhanced.workspaces[0].sessions.length, 1);
  assert.equal(enhanced.preserved.skin, true);
});

t('分区操作：新建、改名、排序、折叠', () => {
  let state = { sections: [] };
  state = createSection(state, '阅读');
  state = createSection(state, '工作');
  assert.deepEqual(state.sections.map(s => s.name), ['阅读', '工作']);
  assert.deepEqual(state.sections.map(s => s.order), [0, 1]);
  assert.throws(() => createSection(state, '阅读'), TypeError); // 重名
  assert.throws(() => createSection(state, '  '), TypeError);   // 空名
  const renamed = renameSection(state, [], '阅读', '书籍');
  assert.deepEqual(renamed.state.sections.map(s => s.name), ['书籍', '工作']);
  const reordered = reorderSection(renamed.state, '工作', 0);
  assert.deepEqual(reordered.sections.map(s => s.name), ['工作', '书籍']);
  assert.deepEqual(reordered.sections.map(s => s.order), [0, 1]);
  const collapsed = toggleSectionCollapsed(reordered, '工作');
  assert.equal(collapsed.sections.find(s => s.name === '工作').collapsed, true);
  const expanded = toggleSectionCollapsed(collapsed, '工作');
  assert.equal(expanded.sections.find(s => s.name === '工作').collapsed, false);
  const sorted = sortSectionsByName(expanded);
  assert.deepEqual(sorted.sections.map(s => s.name), ['书籍', '工作']);
  assert.throws(() => reorderSection(sorted, '书籍', 5), TypeError); // 越界
  assert.throws(() => reorderSection(sorted, '缺失', 0), TypeError); // 不存在
});

t('改名同步会话分区引用；其余字段不动', () => {
  const sessions = [
    { id: 's1', title: '一', workingDirectory: 'D:/work/sociology', projectId: 'soc', section: '阅读', model: 'm1' },
    { id: 's2', title: '二', section: '工作' },
  ];
  const state = { sections: [{ name: '阅读', order: 0, collapsed: false }, { name: '工作', order: 1, collapsed: false }] };
  const result = renameSection(state, sessions, '阅读', '书籍');
  const r1 = result.sessions.find(s => s.id === 's1');
  assert.equal(r1.section, '书籍');
  assert.equal(r1.projectId, 'soc');
  assert.equal(r1.workingDirectory, 'D:/work/sociology');
  assert.equal(r1.model, 'm1');
  assert.equal(result.sessions.find(s => s.id === 's2').section, '工作');
  assert.ok(result.state.sections.some(s => s.name === '书籍'));
  assert.equal(result.state.sections.some(s => s.name === '阅读'), false);
  assert.throws(() => renameSection(state, sessions, '阅读', '工作'), TypeError); // 目标重名
  assert.throws(() => renameSection(state, sessions, '缺失', 'X'), TypeError);
});

t('移入/移出：每会话最多一个分区；项目与执行目录不变', () => {
  const sessions = [
    { id: 's1', title: '一', workingDirectory: 'D:/work/sociology', projectId: 'soc', section: null, model: 'm1', agentPreset: 'p1', archived: false },
    { id: 's2', title: '二', workingDirectory: 'D:/work/other', projectId: 'other', section: '阅读' },
  ];
  const snapshot = structuredClone(sessions);
  const moved = moveSessionToSection(sessions, 's1', '阅读');
  const rec = moved.find(s => s.id === 's1');
  assert.equal(rec.section, '阅读');
  assert.equal(rec.projectId, 'soc'); // 项目不变
  assert.equal(rec.workingDirectory, 'D:/work/sociology'); // 执行目录不变
  assert.equal(rec.model, 'm1');
  assert.deepEqual(sessions, snapshot); // 原数组不被修改
  // 移出。
  const out = moveSessionToSection(moved, 's1', null);
  assert.equal(out.find(s => s.id === 's1').section, null);
  // 每会话最多一个分区：从一个分区移到另一个为替换。
  const again = moveSessionToSection(moved, 's1', '工作');
  assert.equal(again.find(s => s.id === 's1').section, '工作');
  assert.throws(() => moveSessionToSection(sessions, 'missing', '阅读'), TypeError);
  assert.throws(() => moveSessionToSection(sessions, '', '阅读'), TypeError);
});

t('构建器展示分区并归桶会话', () => {
  const sessions = [
    { id: 's1', title: '一', workingDirectory: 'D:/work/other', projectId: 'other', section: '阅读' },
    { id: 's2', title: '二', workingDirectory: 'D:/work/other', projectId: 'other', section: '阅读' },
    { id: 's3', title: '三', workingDirectory: 'D:/work/other', projectId: 'other', section: null },
    { id: 's4', title: '四', workingDirectory: 'D:/work/other', projectId: 'other', section: '未定义分区' },
  ];
  const view = buildEnhancedSidebar(sessions, { registeredWorkspaces: [] }, {
    sections: [{ name: '阅读', order: 0, collapsed: true }],
  });
  // 定义分区 + 会话引用但未定义的分区，均展示（不丢会话）。
  assert.equal(view.sections.length, 2);
  const reading = view.sections.find(s => s.name === '阅读');
  assert.equal(reading.collapsed, true);
  assert.deepEqual(reading.sessions.map(s => s.id), ['s1', 's2']);
  const undef = view.sections.find(s => s.name === '未定义分区');
  assert.deepEqual(undef.sessions.map(s => s.id), ['s4']);
  // s3 无分区且未匹配工作区 -> uncategorized。
  assert.deepEqual(view.uncategorized.map(s => s.id), ['s3']);
});

t('工作区树：最近父级、递归、相似前缀、未注册不显示', () => {
  const tree = workspaceTree();
  const sessions = [
    { id: 'w-deep', title: '深', workingDirectory: 'D:/work/sociology/fairagent-polarization/deep-dive', projectId: 'deep' },
    { id: 'w-fair', title: '公平', workingDirectory: 'D:/work/sociology/fairagent-polarization', projectId: 'fairagent' },
    { id: 'w-soc', title: '社会学', workingDirectory: 'D:/work/sociology', projectId: 'soc' },
    { id: 'w-prefix', title: '前缀', workingDirectory: 'D:/work/sociol', projectId: 'sociol-prefix' },
    { id: 'w-out', title: '未注册', workingDirectory: 'D:/work/unregistered', projectId: 'unreg' },
    { id: 'w-nodir', title: '无目录', projectId: 'nodir' },
  ];
  const treeSnapshot = structuredClone(tree);
  const sessionsSnapshot = structuredClone(sessions);
  const view = buildEnhancedSidebar(sessions, tree);
  const rootPaths = view.workspaces.map(n => n.path);
  assert.deepEqual(rootPaths, ['D:/work/other', 'D:/work/sociol', 'D:/work/sociology']);
  const soc = view.workspaces.find(n => n.path === 'D:/work/sociology');
  assert.equal(soc.projectId, 'soc');
  assert.equal(soc.label, 'sociology');
  assert.deepEqual(soc.children.map(c => c.path), ['D:/work/sociology/fairagent-polarization']);
  const fair = soc.children[0];
  assert.deepEqual(fair.children.map(c => c.path), ['D:/work/sociology/fairagent-polarization/deep-dive']);
  // 会话挂在最近父级节点。
  assert.deepEqual(soc.sessions.map(s => s.id), ['w-soc']);
  assert.deepEqual(fair.sessions.map(s => s.id), ['w-fair']);
  assert.deepEqual(fair.children[0].sessions.map(s => s.id), ['w-deep']);
  // 相似前缀：D:/work/sociol 为独立根，w-prefix 挂其下，不误配 sociology。
  const sociol = view.workspaces.find(n => n.path === 'D:/work/sociol');
  assert.deepEqual(sociol.sessions.map(s => s.id), ['w-prefix']);
  // 未注册路径与工作目录缺失：不建节点，落入 uncategorized。
  assert.ok(!rootPaths.includes('D:/work/unregistered'));
  assert.deepEqual(view.uncategorized.map(s => s.id).sort(), ['w-nodir', 'w-out']);
  // 输入不被修改。
  assert.deepEqual(tree, treeSnapshot);
  assert.deepEqual(sessions, sessionsSnapshot);
});

t('展开顺序：子工作区在父级直属会话前', () => {
  const tree = workspaceTree();
  const sessions = [
    { id: 'w-deep', title: '深', workingDirectory: 'D:/work/sociology/fairagent-polarization/deep-dive', projectId: 'deep' },
    { id: 'w-fair', title: '公平', workingDirectory: 'D:/work/sociology/fairagent-polarization', projectId: 'fairagent' },
    { id: 'w-soc', title: '社会学', workingDirectory: 'D:/work/sociology', projectId: 'soc' },
  ];
  const view = buildEnhancedSidebar(sessions, tree);
  const soc = view.workspaces.find(n => n.path === 'D:/work/sociology');
  const kinds = flattenWorkspaceTree([soc]).map(f => (f.kind === 'workspace' ? `ws:${f.path}` : `ss:${f.id}`));
  assert.deepEqual(kinds, [
    'ws:D:/work/sociology',
    'ws:D:/work/sociology/fairagent-polarization',
    'ws:D:/work/sociology/fairagent-polarization/deep-dive',
    'ss:w-deep',
    'ss:w-fair',
    'ss:w-soc',
  ]);
});

t('折叠状态记忆：切换、持久化往返与展开隐藏', () => {
  const tree = workspaceTree();
  const sessions = [
    { id: 'w-soc', title: '社会学', workingDirectory: 'D:/work/sociology', projectId: 'soc' },
  ];
  let collapsed = [];
  collapsed = toggleWorkspaceCollapsed(collapsed, 'D:/work/sociology');
  assert.deepEqual(collapsed, ['D:/work/sociology']);
  // 模拟持久化往返（重启恢复）。
  collapsed = JSON.parse(JSON.stringify(collapsed));
  const view = buildEnhancedSidebar(sessions, tree, { collapsedWorkspaces: collapsed });
  const soc = view.workspaces.find(n => n.path === 'D:/work/sociology');
  assert.equal(soc.collapsed, true);
  // 折叠时展开只输出自身。
  const kinds = flattenWorkspaceTree([soc]).map(f => (f.kind === 'workspace' ? f.path : `ss:${f.id}`));
  assert.deepEqual(kinds, ['D:/work/sociology']);
  // 再展开。
  collapsed = toggleWorkspaceCollapsed(collapsed, 'D:/work/sociology');
  assert.deepEqual(collapsed, []);
  const view2 = buildEnhancedSidebar(sessions, tree, { collapsedWorkspaces: collapsed });
  assert.equal(view2.workspaces.find(n => n.path === 'D:/work/sociology').collapsed, false);
  assert.throws(() => toggleWorkspaceCollapsed([], ''), TypeError);
});

t('搜索定位展开祖先', () => {
  const tree = workspaceTree();
  const sessions = [
    { id: 'w-deep', title: '深入', workingDirectory: 'D:/work/sociology/fairagent-polarization/deep-dive', projectId: 'deep' },
    { id: 'w-soc', title: '社会学主会话', workingDirectory: 'D:/work/sociology', projectId: 'soc' },
  ];
  // 祖先折叠时，搜索展开祖先使目标可见。
  const view = buildEnhancedSidebar(sessions, tree, {
    collapsedWorkspaces: ['D:/work/sociology', 'D:/work/sociology/fairagent-polarization'],
    searchText: 'deep-dive',
  });
  assert.ok(view.search !== null);
  assert.equal(view.search.text, 'deep-dive');
  assert.ok(view.search.matched.includes('D:/work/sociology/fairagent-polarization/deep-dive'));
  assert.ok(view.search.expandedAncestors.includes('D:/work/sociology'));
  assert.ok(view.search.expandedAncestors.includes('D:/work/sociology/fairagent-polarization'));
  const soc = view.workspaces.find(n => n.path === 'D:/work/sociology');
  assert.equal(soc.collapsed, false); // 祖先已展开
  assert.equal(soc.children[0].collapsed, false);
  // 会话标题命中：展开其所属节点。
  const view2 = buildEnhancedSidebar(sessions, tree, {
    collapsedWorkspaces: ['D:/work/sociology/fairagent-polarization/deep-dive'],
    searchText: '深入',
  });
  const deep = view2.workspaces.find(n => n.path === 'D:/work/sociology').children[0].children[0];
  assert.equal(deep.path, 'D:/work/sociology/fairagent-polarization/deep-dive');
  assert.equal(deep.collapsed, false);
  assert.ok(view2.search.matched.includes('D:/work/sociology/fairagent-polarization/deep-dive'));
  // 无搜索：search 为 null。
  const view3 = buildEnhancedSidebar(sessions, tree);
  assert.equal(view3.search, null);
});

t('置顶保留：置顶会话排前', () => {
  const sessions = [
    { id: 'p1', title: '普通', workingDirectory: 'D:/work/other', projectId: 'other', pinned: false },
    { id: 'p2', title: '置顶', workingDirectory: 'D:/work/other', projectId: 'other', pinned: true },
    { id: 'p3', title: '置顶二', section: '阅读', pinned: true },
    { id: 'p4', title: '分区普通', section: '阅读', pinned: false },
  ];
  const view = buildEnhancedSidebar(sessions, { registeredWorkspaces: [] }, {
    sections: [{ name: '阅读', order: 0 }],
  });
  assert.deepEqual(view.preserved.pinned, ['p2', 'p3']);
  assert.deepEqual(view.uncategorized.map(s => s.id), ['p2', 'p1']);
  const reading = view.sections.find(s => s.name === '阅读');
  assert.deepEqual(reading.sessions.map(s => s.id), ['p3', 'p4']);
});
