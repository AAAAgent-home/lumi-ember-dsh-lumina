// 批量删除测试（任务书 05 固定用例与边界用例）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import { planBatchDelete, executeBatchDelete } from '../suite/delete.js';
import { createMockHost } from './mock-host.js';
import { allFixtures } from './fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

t('固定用例：选 [A,B,C]，C 运行 → paused 且删除调用为零', () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B', 'session-C']);
  assert.equal(plan.status, 'paused');
  assert.equal(plan.deleteCalls, 0, '预检删除调用为零');
  assert.equal(host.calls.delete, 0, '宿主未收到任何删除调用');
  assert.deepEqual(plan.runningIds, ['session-C']);
  assert.equal(plan.confirmCount, 5, 'A + 2 侧对话 + B + C');
});

t('移除 C → ready 且确认 4 条', () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.deleteCalls, 0);
  assert.equal(plan.confirmCount, 4, 'A + 2 侧对话 + B');
  assert.deepEqual(plan.runningIds, []);
  assert.equal(host.calls.delete, 0);
});

t('保留 C 且全部空闲 → ready 且确认 5 条', () => {
  const host = createMockHost(allFixtures());
  host.sessions.setRunning('session-C', false);
  const plan = planBatchDelete(host, ['session-A', 'session-B', 'session-C']);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.confirmCount, 5);
  assert.deepEqual(plan.runningIds, []);
  assert.equal(host.calls.delete, 0);
});

t('重复勾选去重', () => {
  const host = createMockHost(allFixtures());
  host.sessions.setRunning('session-C', false);
  const plan = planBatchDelete(host, ['session-A', 'session-A', 'session-B', 'session-B', 'session-C']);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.confirmCount, 5, '重复勾选不增加确认条数');
  assert.equal(new Set(plan.selectedIds).size, plan.selectedIds.length);
});

t('执行暂停：任一运行则整批暂停、删除调用为零、保留勾选、不静默跳过', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B', 'session-C']);
  let blocked = null;
  const res = await executeBatchDelete(host, plan.targets, { onBlocked: (b) => { blocked = b; } });
  assert.equal(res.status, 'paused');
  assert.equal(res.deleteCalls, 0);
  assert.equal(host.calls.delete, 0, '删除调用为零');
  assert.deepEqual(res.deletedIds, []);
  assert.equal(res.retainedIds.length, 5, '保留勾选');
  assert.ok(blocked, 'onBlocked 被调用，不静默跳过');
  assert.equal(blocked.reason, 'running');
  assert.deepEqual(blocked.runningIds, ['session-C']);
  // 不自动续删：再查一次仍为零。
  assert.equal(host.calls.delete, 0);
});

t('全部空闲执行：一次批量删除，宿主收到 4 条', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  assert.equal(plan.status, 'ready');
  const remove = installRemoval(host);
  host.deleteSessions = remove;
  const res = await executeBatchDelete(host, plan.targets, {confirm: () => true});
  assert.equal(res.status, 'deleted');
  assert.equal(res.deleteCalls, 1);
  assert.equal(res.deletedIds.length, 4);
  assert.equal(host.calls.delete, 4, '宿主按条计数');
  assert.deepEqual(res.retainedIds, []);
});

t('确认时取消：不删除、不续删', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  const res = await executeBatchDelete(host, plan.targets, { confirm: () => false });
  assert.equal(res.status, 'cancelled');
  assert.equal(res.deleteCalls, 0);
  assert.equal(host.calls.delete, 0);
  assert.equal(res.retainedIds.length, 4, '勾选保留');
});

t('执行中状态变化：确认后复查发现运行 → 停止并重新确认', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  assert.equal(plan.status, 'ready');
  // 计划与执行之间 B 开始运行。
  host.sessions.setRunning('session-B', true);
  let blocked = null;
  const res = await executeBatchDelete(host, plan.targets, { onBlocked: (b) => { blocked = b; } });
  assert.equal(res.status, 'paused');
  assert.equal(res.deleteCalls, 0);
  assert.equal(host.calls.delete, 0);
  assert.equal(res.retainedIds.length, 4);
  assert.ok(blocked && blocked.reason === 'running');
});

t('影响范围变化：新增侧对话 → 停止并重新确认', async () => {
  const host = createMockHost(allFixtures());
  host.sessions.setRunning('session-C', false);
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  assert.equal(plan.status, 'ready');
  // 确认后 A 新增一条侧对话（C 已空闲，仅范围扩张）。
  host.record('session-A').sideConversations.push('session-C');
  let blocked = null;
  const res = await executeBatchDelete(host, plan.targets, { onBlocked: (b) => { blocked = b; } });
  assert.equal(res.status, 'reconfirm');
  assert.equal(res.deleteCalls, 0);
  assert.equal(host.calls.delete, 0);
  assert.deepEqual(res.addedIds, ['session-C']);
  assert.ok(blocked && blocked.reason === 'scope-changed');
});

t('锁冲突：整批拒绝，如实报告，保留勾选', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  host.deleteSessions = async () => { throw new Error('lock conflict: session-A held by another window'); };
  const res = await executeBatchDelete(host, plan.targets, {confirm: () => true});
  assert.equal(res.status, 'blocked');
  assert.equal(res.deleteCalls, 1, '尝试过一次，不自动续删');
  assert.match(res.error, /lock conflict/);
  assert.deepEqual(res.deletedIds, []);
  assert.equal(res.retainedIds.length, 4, '保留勾选');
});

t('中途失败：宿主不能整批回滚时报告部分成功', async () => {
  const host = createMockHost(allFixtures());
  const plan = planBatchDelete(host, ['session-A', 'session-B']);
  const remove = installRemoval(host);
  host.deleteSessions = async (ids) => {
    const err = new Error('midway failure: disk error on third delete');
    err.partialIds = ids.slice(0, 2); // 前两条已删，第三条起失败。
    remove(err.partialIds);
    throw err;
  };
  const res = await executeBatchDelete(host, plan.targets, {confirm: () => true});
  assert.equal(res.status, 'partial');
  assert.equal(res.deleteCalls, 1);
  assert.equal(res.deletedIds.length, 2, '报告已删除部分');
  assert.equal(res.failedIds.length, 2);
  assert.equal(res.retainedIds.length, 2, '失败部分保留勾选');
  assert.match(res.error, /midway failure/);
});

after(() => {
  if (failures > 0) throw new Error(`delete: ${failures} test(s) failed`);
  console.log('DELETE=PASS');
});

// 旧 mock-host 只计数；在这两个用例中提供能回读已删内容的合成清单。
function installRemoval(host) {
  const data = new Map(host.sessions.list().map(rec => [rec.id, rec]));
  host.sessions.list = () => [...data.values()];
  host.record = id => data.get(id);
  return ids => {
    for (const id of ids) {
      assert.equal(data.delete(id), true);
      ++host.calls.delete;
    }
  };
}
