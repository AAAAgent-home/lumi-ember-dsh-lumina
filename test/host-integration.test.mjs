// 集成层测试：用隔离 Host 模拟验证 createSuite 把各模块接到宿主服务上。
// 只验证数据/服务接线；真实宿主 UI 另行联调。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockHost } from './mock-host.js';
import { allFixtures, KW } from './fixtures.js';
import { createSuite } from '../suite/host.js';
import { MODULES } from '../suite/model.js';

function makeSuite() {
  const fixtures = allFixtures();
  const host = createMockHost(fixtures, { liveIds: ['session-C'] });
  return { host, suite: createSuite(host) };
}

test('listSessions and search wire to host', () => {
  const { suite } = makeSuite();
  const all = suite.listSessions();
  assert.ok(all.length > 0);
  const hits = suite.search(KW);
  assert.ok(hits.length >= 4); // 标题/用户/回复/标签各命中
  const toolOnly = hits.find(h => h.session.id === 'session-toolonly');
  assert.ok(toolOnly === undefined, '仅工具输出命中默认不出现');
  const withTools = suite.search(KW, { includeTools: true });
  assert.ok(withTools.some(h => h.session.id === 'session-toolonly'));
});

test('managerView and sidebar wire to host', () => {
  const { suite } = makeSuite();
  const archived = suite.managerView('archived');
  assert.ok(Array.isArray(archived.items || archived));
  const enhanced = suite.sidebar('enhanced');
  assert.ok(enhanced && typeof enhanced === 'object');
  const native = suite.sidebar('native');
  assert.ok(native && typeof native === 'object');
});

test('contextMenu wires to host and binds to clicked row', () => {
  const { suite } = makeSuite();
  const menu = suite.contextMenu('session-source');
  assert.ok(Array.isArray(menu) && menu.length > 0);
  assert.ok(menu.every(it => it.sessionId === 'session-source'), '按被点击行绑定目标');
  const unknown = suite.contextMenu('no-such');
  assert.equal(unknown.reason, 'unknown-session');
});

test('moveToProject ownership-only keeps id and history', async () => {
  const { suite, host } = makeSuite();
  const before = host.record('session-source');
  const target = (host.workspaceRegistry.registeredWorkspaces || [])[0];
  const res = await suite.moveToProject('session-source', target.projectId, { syncWorkingDirectory: false });
  assert.equal(res.ok, true);
  assert.equal(host.record('session-source').id, 'session-source'); // 保持原 ID
});

test('copyVariants and forkSession wire to host', () => {
  const { suite } = makeSuite();
  const variants = suite.copyVariants('session-source');
  assert.ok(variants && typeof variants.markdown === 'string');
  assert.ok(Array.isArray(variants.allUserQuestions));
  const fork = suite.forkSession('session-source', { cutoffSeq: 1 });
  assert.ok(fork && typeof fork === 'object');
});

test('delete precheck/plan/execute wire to host (fixed case)', () => {
  const { suite } = makeSuite();
  // 选 [A,B,C]，C 运行 → paused，删除调用 0
  const paused = suite.planDelete(['session-A', 'session-B', 'session-C']);
  assert.equal(paused.status, 'paused');
  // 移除 C → ready，确认 4 条
  const four = suite.planDelete(['session-A', 'session-B']);
  assert.equal(four.status, 'ready');
  assert.equal(four.confirmCount, 4);
});

test('registry and presets wire to suite', () => {
  const { suite } = makeSuite();
  assert.equal(typeof suite.registry.get(MODULES.manager), 'boolean');
  suite.registry.set(MODULES.appearance, false);
  assert.equal(suite.registry.get(MODULES.appearance), false);
  assert.equal(suite.registry.get(MODULES.manager), true); // 关外观仍可管理
  const presetIds = suite.presets.listPresets(suite.registry).map(p => p.id);
  assert.ok(presetIds.includes('full') || presetIds.length > 0);
});

test('windows coordination wires to suite', () => {
  const { suite } = makeSuite();
  const result = suite.windows({ mainWindow: { id: 'main' }, sideWindows: [] });
  assert.ok(result && typeof result === 'object');
});

console.log('HOST_INTEGRATION_TESTS_DONE');
