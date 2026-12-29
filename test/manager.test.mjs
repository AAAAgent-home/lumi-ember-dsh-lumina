// 会话管理器视图测试（子代理 B）。运行：node --test test\manager.test.mjs
// 覆盖：全部/已归档/未归档视图；项目/分区/标签筛选；父项目含后代可关闭；
// 归档预览只读；去重与稳定排序；搜索默认口径与 includeTools。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { buildManagerView, MANAGER_VIEWS } from '../suite/manager.js';
import { searchSessions, deleteSafetySessions, allFixtures, KW } from './fixtures.js';
import { createMockHost } from './mock-host.js';

let failures = 0;
const t = (name, fn) => test(name, async () => {
  try { await fn(); } catch (err) { failures++; throw err; }
});
after(() => { if (failures === 0) console.log('MANAGER=PASS'); });

const session = (over = {}) => ({
  id: 's', title: 't', workingDirectory: 'D:/work', projectId: null,
  archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null,
  sideConversations: [], running: false, events: [], ...over,
});

t('全部/已归档/未归档视图', () => {
  const all = [...searchSessions(), ...deleteSafetySessions()]; // 6 未归档 + 5 归档
  assert.equal(buildManagerView(all, { view: 'all' }).length, 11);
  assert.equal(buildManagerView(all, {}).length, 11); // 缺省 view 为 all
  const archived = buildManagerView(all, { view: 'archived' });
  assert.equal(archived.length, 5);
  assert.ok(archived.every(s => s.archived === true));
  const unarchived = buildManagerView(all, { view: 'unarchived' });
  assert.equal(unarchived.length, 6);
  assert.ok(unarchived.every(s => s.archived === false));
  assert.throws(() => buildManagerView(all, { view: 'bogus' }), TypeError);
  assert.deepEqual([...MANAGER_VIEWS], ['all', 'archived', 'unarchived']);
  // 非数组输入视为空列表。
  assert.deepEqual(buildManagerView(null), []);
  assert.deepEqual(buildManagerView(undefined, { view: 'all' }), []);
});

t('父项目默认包含全部后代，可关闭；相似前缀不误配', () => {
  const hierarchy = [
    session({ id: 'h-soc', workingDirectory: 'D:/work/sociology', projectId: 'soc' }),
    session({ id: 'h-fair', workingDirectory: 'D:/work/sociology/fairagent-polarization', projectId: 'fairagent' }),
    session({ id: 'h-deep', workingDirectory: 'D:/work/sociology/fairagent-polarization/deep-dive', projectId: 'deep' }),
    session({ id: 'h-prefix', workingDirectory: 'D:/work/sociol', projectId: 'sociol-prefix' }),
    session({ id: 'h-annex', workingDirectory: 'D:/work/sociology-annex', projectId: 'annex' }),
    session({ id: 'h-other', workingDirectory: 'D:/work/other', projectId: 'other' }),
    session({ id: 'h-nodir', projectId: 'soc' }), // 无工作目录：仅精确命中本体
  ];
  const withDesc = buildManagerView(hierarchy, { filters: { projectId: 'soc' } });
  assert.deepEqual(withDesc.map(s => s.id).sort(), ['h-deep', 'h-fair', 'h-nodir', 'h-soc']);
  // 相似前缀：D:/work/sociol 与 D:/work/sociology-annex 都不是 D:/work/sociology 的后代。
  assert.ok(!withDesc.some(s => s.id === 'h-prefix'));
  assert.ok(!withDesc.some(s => s.id === 'h-annex'));
  // 关闭后代包含：仅本体。
  const onlyExact = buildManagerView(hierarchy, { filters: { projectId: 'soc' }, includeDescendants: false });
  assert.deepEqual(onlyExact.map(s => s.id).sort(), ['h-nodir', 'h-soc']);
  const onlyExact2 = buildManagerView(hierarchy, { filters: { projectId: 'soc', includeDescendants: false } });
  assert.deepEqual(onlyExact2.map(s => s.id).sort(), ['h-nodir', 'h-soc']);
  // 相似前缀项目自身精确匹配。
  const prefix = buildManagerView(hierarchy, { filters: { projectId: 'sociol-prefix' } });
  assert.deepEqual(prefix.map(s => s.id), ['h-prefix']);
  // 无路径信息的项目：仅精确匹配，结果为空。
  const ghost = buildManagerView(hierarchy, { filters: { projectId: 'ghost' } });
  assert.deepEqual(ghost.map(s => s.id), []);
});

t('分区与标签筛选', () => {
  const list = [
    session({ id: 'x1', section: '阅读', tags: ['物理', '收藏'] }),
    session({ id: 'x2', section: '阅读', tags: [] }),
    session({ id: 'x3', section: '工作', tags: ['物理'] }),
    session({ id: 'x4', section: null, tags: ['收藏'] }),
  ];
  assert.deepEqual(buildManagerView(list, { filters: { section: '阅读' } }).map(s => s.id), ['x1', 'x2']);
  assert.deepEqual(buildManagerView(list, { filters: { section: '工作' } }).map(s => s.id), ['x3']);
  // 标签任一命中；空标签数组不过滤。
  assert.deepEqual(buildManagerView(list, { filters: { tags: ['物理'] } }).map(s => s.id).sort(), ['x1', 'x3']);
  assert.deepEqual(buildManagerView(list, { filters: { tags: ['收藏', '物理'] } }).map(s => s.id).sort(), ['x1', 'x3', 'x4']);
  assert.equal(buildManagerView(list, { filters: { tags: [] } }).length, 4);
  // 视图 + 分区 + 标签 AND 组合。
  const combo = buildManagerView([...list, session({ id: 'x5', section: '阅读', tags: ['物理'], archived: true })], {
    view: 'unarchived', filters: { section: '阅读', tags: ['物理'] },
  });
  assert.deepEqual(combo.map(s => s.id), ['x1']);
});

t('文本搜索默认查标题/消息/回复/标签；includeTools 开启工具输出', () => {
  const list = searchSessions();
  const defaults = buildManagerView(list, { filters: { query: KW } });
  assert.deepEqual(defaults.map(s => s.id).sort(), ['session-reply', 'session-tag', 'session-title', 'session-user']);
  // 仅工具输出命中的样本默认不出现。
  assert.ok(!defaults.some(s => s.id === 'session-toolonly'));
  const withTools = buildManagerView(list, { filters: { query: KW }, includeTools: true });
  assert.deepEqual(withTools.map(s => s.id).sort(), ['session-reply', 'session-tag', 'session-title', 'session-toolonly', 'session-user']);
  const toolItem = withTools.find(s => s.id === 'session-toolonly');
  assert.equal(toolItem.toolCount, 2); // 1 次工具调用 + 1 次工具结果
  // 未命中返回空。
  assert.deepEqual(buildManagerView(list, { filters: { query: '不存在的关键词' } }).map(s => s.id), []);
});

t('归档预览只读：不触发恢复或写入', () => {
  const fixtures = allFixtures();
  const host = createMockHost(fixtures);
  const list = host.sessions.list();
  const snapshot = structuredClone(list);
  const view = buildManagerView(list, { view: 'archived' });
  assert.deepEqual(list, snapshot); // 输入未变：无恢复、无写入
  assert.equal(view.length, 5);
  assert.ok(view.every(s => s.archived === true));
  // 宿主侧零调用：无恢复、无 flush、无索引维护、无归档写回。
  assert.equal(host.calls.restore, 0);
  assert.equal(host.calls.flush, 0);
  assert.equal(host.calls.indexMaintain, 0);
  assert.equal(host.calls.archive, 0);
  // 结果为副本：修改不影响输入。
  view[0].title = '改动';
  assert.equal(view[0].title, '改动');
  assert.deepEqual(list, snapshot); // 输入记录未受副本修改影响
});

t('按会话 ID 去重；稳定确定性排序', () => {
  const list = [
    session({ id: 'dup', title: '先出现', updatedAt: '2026-01-02' }),
    session({ id: 'dup', title: '后出现', updatedAt: '2026-01-01' }),
    session({ id: 'a', updatedAt: '2026-01-02' }),
    session({ id: 'b', createdAt: '2026-01-01' }),
    session({ id: 'c', createdAt: '2026-01-03' }),
  ];
  const view = buildManagerView(list);
  // updatedAt 降序 -> createdAt 降序 -> id 升序；dup 保留首次出现。
  assert.deepEqual(view.map(s => s.id), ['a', 'dup', 'c', 'b']);
  assert.equal(view.find(s => s.id === 'dup').title, '先出现');
  // 规范化：无 id 的记录被跳过。
  assert.equal(buildManagerView([session({ id: null }), session({ id: 'ok' })]).length, 1);
});
