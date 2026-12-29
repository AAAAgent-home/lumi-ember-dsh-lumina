// 归档删除安全测试（任务书 05 固定用例）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import { collectDeleteTargets, precheckDelete } from '../suite/archive-safety.js';
import { createMockHost } from './mock-host.js';
import { allFixtures, userMessage, assistantMessage } from './fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

t('固定用例：A 带 2 空闲侧对话、B 空闲、C 运行，递归展开并按 ID 去重', () => {
  const host = createMockHost(allFixtures());
  const collected = collectDeleteTargets(host, ['session-A', 'session-B', 'session-C']);
  const ids = collected.targets.map(x => x.id);
  assert.deepEqual(ids.sort(), ['session-A', 'session-A-side1', 'session-A-side2', 'session-B', 'session-C']);
  assert.equal(new Set(ids).size, ids.length, '按 ID 去重');
  assert.deepEqual(collected.sideConversationIds.sort(), ['session-A-side1', 'session-A-side2'], '列出关联子代理与侧对话');

  const a = collected.targets.find(x => x.id === 'session-A');
  assert.equal(a.relation, 'selected');
  const side1 = collected.targets.find(x => x.id === 'session-A-side1');
  assert.equal(side1.relation, 'sideConversation');
  assert.equal(side1.via, 'session-A');
  assert.equal(side1.running, false, '空闲侧对话');
  const c = collected.targets.find(x => x.id === 'session-C');
  assert.equal(c.running, true, 'C 运行中');
});

t('侧对话递归展开与跨父去重', () => {
  const fixtures = {
    deleteSafetySessions: [
      { id: 'P', title: '父', workingDirectory: 'D:/p', projectId: 'p', archived: false,
        sideConversations: ['S1', 'S2'], running: false,
        events: [userMessage(0, 'p 问'), assistantMessage(1, 'p 答')] },
      { id: 'S1', title: '侧 1', workingDirectory: 'D:/p', projectId: 'p', archived: false,
        sideConversations: ['S11'], running: false, forkedFrom: 'P',
        events: [] },
      { id: 'S2', title: '侧 2', workingDirectory: 'D:/p', projectId: 'p', archived: false,
        sideConversations: ['S1'], running: false, forkedFrom: 'P', // 与 S1 重复列出
        events: [] },
      { id: 'S11', title: '侧 1 的侧', workingDirectory: 'D:/p', projectId: 'p', archived: false,
        sideConversations: [], running: false, forkedFrom: 'S1',
        events: [] },
      // 普通分叉：forkedFrom 指向 P，但未列入任何 sideConversations。
      { id: 'FORK', title: '普通分叉', workingDirectory: 'D:/p', projectId: 'p', archived: false,
        sideConversations: [], running: false, forkedFrom: 'P',
        events: [] },
    ],
  };
  const host = createMockHost(fixtures);
  const collected = collectDeleteTargets(host, ['P']);
  const ids = collected.targets.map(x => x.id);
  assert.deepEqual(ids.sort(), ['P', 'S1', 'S11', 'S2'], '递归展开且去重');
  assert.equal(ids.includes('FORK'), false, '普通分叉不作为连带删除对象');
  assert.deepEqual(collected.excludedForkIds, ['FORK'], '普通分叉单独列出');
  assert.deepEqual(collected.sideConversationIds.sort(), ['S1', 'S11', 'S2']);
});

t('预检：运行中、缺失、读取失败、活动状态不明', () => {
  const host = createMockHost(allFixtures());

  // 固定用例预检：C 运行 → 阻止。
  const collected = collectDeleteTargets(host, ['session-A', 'session-B', 'session-C']);
  const pre = precheckDelete(host, collected.targets);
  assert.equal(pre.canDelete, false);
  assert.deepEqual(pre.runningIds, ['session-C']);
  assert.equal(pre.count, 5);

  // 移除 C 后全部空闲。
  const preIdle = precheckDelete(host, ['session-A', 'session-A-side1', 'session-A-side2', 'session-B']);
  assert.equal(preIdle.canDelete, true);
  assert.equal(preIdle.blockedReason, null);
  assert.deepEqual(preIdle.runningIds, []);

  // 关联任务运行：侧对话运行中也阻止整批。
  host.sessions.setRunning('session-A-side1', true);
  const preSide = precheckDelete(host, ['session-A', 'session-A-side1', 'session-A-side2']);
  assert.equal(preSide.canDelete, false);
  assert.deepEqual(preSide.runningIds, ['session-A-side1']);
  host.sessions.setRunning('session-A-side1', false);

  // 缺失。
  const preMissing = precheckDelete(host, ['session-A', 'no-such-id']);
  assert.equal(preMissing.canDelete, false);
  assert.match(preMissing.blockedReason, /missing/);
  assert.deepEqual(preMissing.missingIds, ['no-such-id']);

  // 读取失败。
  const failHost = { record: () => { throw new Error('磁盘读取失败'); }, sessions: { list: () => [] } };
  const preRead = precheckDelete(failHost, ['X']);
  assert.equal(preRead.canDelete, false);
  assert.match(preRead.blockedReason, /read-failed/);
  const collectedFail = collectDeleteTargets(failHost, ['X']);
  assert.deepEqual(collectedFail.readFailedIds, ['X']);

  // 活动状态不明：record 无 running 字段、宿主无 isLive → 拒绝直接删除。
  const unknownHost = { record: (id) => ({ id, sideConversations: [] }), sessions: {} };
  const preUnknown = precheckDelete(unknownHost, ['U']);
  assert.equal(preUnknown.canDelete, false);
  assert.match(preUnknown.blockedReason, /unknown-state/);
  assert.deepEqual(preUnknown.unknownIds, ['U']);
});

after(() => {
  if (failures > 0) throw new Error(`archive-safety: ${failures} test(s) failed`);
  console.log('ARCHIVE-SAFETY=PASS');
});
