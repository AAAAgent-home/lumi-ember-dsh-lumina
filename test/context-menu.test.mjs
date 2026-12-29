// 右键菜单测试（子代理 B）。运行：node --test test\context-menu.test.mjs
// 覆盖：保留原生与省略号操作；按被点击行定位；复制与分叉为二级菜单；
// 动作描述符正确；依赖关闭时宿主可取得启用入口所需信息。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { buildContextMenu, SUITE_ACTION_IDS, COPY_SUBMENU, FORK_SUBMENU } from '../suite/context-menu.js';
import { createRegistry } from '../suite/registry.js';
import { MODULES } from '../suite/model.js';

let failures = 0;
const t = (name, fn) => test(name, async () => {
  try { await fn(); } catch (err) { failures++; throw err; }
});
after(() => { if (failures === 0) console.log('CONTEXT-MENU=PASS'); });

t('保留 DSH 右键与省略号现有操作', () => {
  const session = { id: 'row-1', title: '被点击行', workingDirectory: 'D:/work/a', projectId: 'pa' };
  const items = buildContextMenu(session, {
    nativeActions: ['native:rename', 'native:archive', { id: 'native:export', label: '导出', params: { format: 'md' } }],
    ellipsisActions: ['more:duplicate', { id: 'more:pin', label: '置顶' }],
  });
  // 原生操作原顺序保留。
  const nativeIds = items.filter(i => i.source === 'native').map(i => i.id);
  assert.deepEqual(nativeIds, ['native:rename', 'native:archive', 'native:export']);
  // 省略号操作原顺序保留。
  const ellipsisIds = items.filter(i => i.source === 'ellipsis').map(i => i.id);
  assert.deepEqual(ellipsisIds, ['more:duplicate', 'more:pin']);
  // 顺序：原生在前、套件居中、省略号在后。
  const sources = items.map(i => i.source);
  assert.equal(sources.slice(0, 3).every(s => s === 'native'), true);
  assert.equal(sources.slice(-2).every(s => s === 'ellipsis'), true);
  assert.ok(sources.slice(3, -2).every(s => s === 'suite'));
  // 对象形式的标签与参数保留，并绑定被点击行。
  const exportItem = items.find(i => i.id === 'native:export');
  assert.equal(exportItem.label, '导出');
  assert.deepEqual(exportItem.params, { sessionId: 'row-1', format: 'md' });
  assert.equal(exportItem.sessionId, 'row-1');
  // 空列表不抛错。
  const empty = buildContextMenu(session, { nativeActions: [], ellipsisActions: [] });
  assert.equal(empty.filter(i => i.source === 'native').length, 0);
  assert.equal(empty.filter(i => i.source === 'ellipsis').length, 0);
});

t('按被点击行定位目标，不误用前台会话', () => {
  const foreground = { id: 'fg', title: '前台会话', workingDirectory: 'D:/work/fg', projectId: 'proj-fg' };
  const clicked = { id: 'row', title: '被点击行', workingDirectory: 'D:/work/row', projectId: 'proj-row', section: '阅读' };
  const items = buildContextMenu(clicked, {});
  assert.ok(items.length > 0);
  for (const item of items) {
    assert.equal(item.sessionId, clicked.id, `顶层动作 ${item.id} 应指向被点击行`);
    if (item.children) {
      for (const child of item.children) {
        assert.equal(child.sessionId, clicked.id, `二级动作 ${child.id} 应指向被点击行`);
      }
    }
  }
  // 移至项目/移至分区携带被点击行的归属，而非前台会话。
  const moveToProject = items.find(i => i.id === 'moveToProject');
  assert.equal(moveToProject.params.sessionId, clicked.id);
  assert.equal(moveToProject.params.currentProjectId, 'proj-row');
  assert.equal(moveToProject.params.workingDirectory, 'D:/work/row');
  const moveToSection = items.find(i => i.id === 'moveToSection');
  assert.equal(moveToSection.params.currentSection, '阅读');
  // 前台会话字段不出现在任何描述符中。
  const serialized = JSON.stringify(items);
  assert.ok(!serialized.includes('proj-fg'));
  assert.ok(!serialized.includes('D:/work/fg'));
});

t('动作描述符正确；复制与分叉为二级菜单', () => {
  const session = {
    id: 's1', title: 'T', workingDirectory: 'D:/work/a', projectId: 'pa',
    model: 'm-X', agentPreset: 'p-A', section: '阅读',
  };
  const items = buildContextMenu(session, {});
  const suiteIds = items.filter(i => i.source === 'suite').map(i => i.id);
  assert.deepEqual(suiteIds, [...SUITE_ACTION_IDS]);
  // 复制：二级菜单。
  const copy = items.find(i => i.id === 'copy');
  assert.ok(Array.isArray(copy.children), '复制应为二级菜单');
  assert.deepEqual(copy.children.map(c => c.id), COPY_SUBMENU.map(c => c.id));
  // 分叉：二级菜单，携带源模型与 Agent 预设（默认继承）。
  const fork = items.find(i => i.id === 'fork');
  assert.ok(Array.isArray(fork.children), '分叉应为二级菜单');
  assert.deepEqual(fork.children.map(c => c.id), FORK_SUBMENU.map(c => c.id));
  assert.equal(fork.params.model, 'm-X');
  assert.equal(fork.params.agentPreset, 'p-A');
  const worktreeChild = fork.children.find(c => c.id === 'fork:newWorktree');
  assert.deepEqual([...worktreeChild.requires], ['worktree']);
  // 在新窗口中打开：依赖 multiWindow 模块。
  const newWindow = items.find(i => i.id === 'openInNewWindow');
  assert.deepEqual([...newWindow.requires], ['multiWindow']);
  // 删除：破坏性请求描述符（B 只发请求，A 实现预检与执行）。
  const del = items.find(i => i.id === 'delete');
  assert.equal(del.params.destructive, true);
  assert.equal(del.params.requiresConfirm, true);
  // 描述符为纯数据：JSON 往返一致，无函数引用。
  assert.deepEqual(JSON.parse(JSON.stringify(items)), items);
});

t('enabledActions 门控；缺省全部', () => {
  const session = { id: 's1', title: 'T', workingDirectory: 'D:/work/a', projectId: 'pa' };
  const all = buildContextMenu(session, {});
  assert.deepEqual(all.filter(i => i.source === 'suite').map(i => i.id), [...SUITE_ACTION_IDS]);
  const gated = buildContextMenu(session, { enabledActions: ['copy', 'fork'] });
  assert.deepEqual(gated.filter(i => i.source === 'suite').map(i => i.id), ['copy', 'fork']);
  // 门控不影响原生与省略号保留。
  const withPreserved = buildContextMenu(session, {
    enabledActions: ['copy'],
    nativeActions: ['n1'],
    ellipsisActions: ['e1'],
  });
  assert.deepEqual(withPreserved.filter(i => i.source === 'suite').map(i => i.id), ['copy']);
  assert.ok(withPreserved.some(i => i.source === 'native' && i.id === 'n1'));
  assert.ok(withPreserved.some(i => i.source === 'ellipsis' && i.id === 'e1'));
  // 未知动作 id 忽略；非数组抛错。
  const unknown = buildContextMenu(session, { enabledActions: ['copy', 'bogus'] });
  assert.deepEqual(unknown.filter(i => i.source === 'suite').map(i => i.id), ['copy']);
  assert.throws(() => buildContextMenu(session, { enabledActions: 'copy' }), TypeError);
});

t('空会话：保留菜单结构，目标为空', () => {
  const items = buildContextMenu(null, { nativeActions: ['n1'] });
  assert.ok(items.some(i => i.source === 'native' && i.id === 'n1'));
  assert.ok(items.every(i => i.sessionId === null));
  const suite = items.find(i => i.source === 'suite');
  assert.equal(suite.sessionId, null);
  assert.equal(suite.params.sessionId, null);
});

t('跨模块：原生侧栏下仍可用；多窗口关闭时启用入口信息完整', () => {
  const r = createRegistry({ initial: { [MODULES.sidebar]: false, [MODULES.multiWindow]: false } });
  // 切回原生侧栏：右键增强仍可用。
  assert.equal(r.requireModule(MODULES.contextMenu).ok, true);
  const items = buildContextMenu({ id: 's1', title: 'T', workingDirectory: 'D:/work/a', projectId: 'pa' }, {});
  assert.ok(items.some(i => i.id === 'openInNewWindow'));
  // 多窗口关闭：描述符携带 requires，注册表给出启用入口（宿主据此渲染）。
  const req = r.requireModule(MODULES.multiWindow);
  assert.equal(req.ok, false);
  assert.equal(req.reason, 'module-off');
  assert.equal(req.enable[0].moduleId, MODULES.multiWindow);
  const newWindow = items.find(i => i.id === 'openInNewWindow');
  assert.deepEqual([...newWindow.requires], ['multiWindow']);
  assert.equal(newWindow.requires[0], req.enable[0].moduleId);
});
