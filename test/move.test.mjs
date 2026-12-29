// 移动模块测试（任务书 04 验收项）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import { planMove, executeMove } from '../suite/move.js';
import { createMockHost } from './mock-host.js';
import { allFixtures } from './fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

t('planMove 显示原/目标路径，默认只变归属', () => {
  const session = { id: 's1', title: 't', workingDirectory: 'D:/proj/a', projectId: 'proj-a', events: [] };
  const plan = planMove(session, 'soc', 'D:/work/sociology', { syncWorkingDirectory: false });
  assert.equal(plan.sessionId, 's1');
  assert.equal(plan.originalPath, 'D:/proj/a');
  assert.equal(plan.targetPath, 'D:/work/sociology');
  assert.equal(plan.syncWorkingDirectory, false);
  assert.equal(plan.keepId, true, '保持原 ID 与历史');
  // 缺省目标路径不伪造。
  const noPath = planMove(session, 'soc');
  assert.equal(noPath.targetPath, null);
  assert.equal(noPath.syncWorkingDirectory, false);
});

t('仅移归属：保持 ID 与历史，不搬项目文件', async () => {
  const host = createMockHost(allFixtures());
  const before = { ...host.record('session-title') };
  const res = await executeMove(host, 'session-title', 'soc');
  assert.equal(res.ok, true);
  assert.equal(host.record('session-title').projectId, 'soc', '归属变更');
  assert.equal(host.record('session-title').workingDirectory, before.workingDirectory, '工作目录不变');
  assert.equal(host.record('session-title').id, 'session-title', '原 ID 保持');
  assert.ok(host.events('session-title').length >= 2, '历史保留');
  assert.equal(host.calls.move, 0, '未切换工作目录');
  assert.equal(res.keepId, true);
  assert.equal(res.originalPath, before.workingDirectory);
  assert.equal(res.targetPath, 'D:/work/sociology');
});

t('同步切换到目标工作目录', async () => {
  const host = createMockHost(allFixtures());
  const res = await executeMove(host, 'session-title', 'soc', { syncWorkingDirectory: true });
  assert.equal(res.ok, true);
  assert.equal(host.record('session-title').workingDirectory, 'D:/work/sociology');
  assert.equal(host.workingDirectory.get('session-title'), 'D:/work/sociology');
  assert.equal(host.calls.move, 1, 'workingDirectory.set 调用一次');
  assert.equal(host.record('session-title').projectId, 'soc');
  // 旧目录不再使用。
  assert.notEqual(host.workingDirectory.get('session-title'), 'D:/proj/a');
});

t('目标不可达：不变更、不伪造', async () => {
  const host = createMockHost(allFixtures());
  const before = { ...host.record('session-title') };
  const res = await executeMove(host, 'session-title', 'no-such-project', { syncWorkingDirectory: true });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'target-unreachable');
  assert.equal(host.record('session-title').workingDirectory, before.workingDirectory);
  assert.equal(host.record('session-title').projectId, before.projectId);
  assert.equal(host.calls.move, 0);
});

t('切换失败恢复原位置', async () => {
  const host = createMockHost(allFixtures());
  const originalSet = host.workingDirectory.set.bind(host.workingDirectory);
  let first = true;
  host.workingDirectory.set = async (id, path) => {
    if (first) { first = false; throw new Error('EBUSY: target directory locked'); }
    return originalSet(id, path);
  };
  const res = await executeMove(host, 'session-title', 'soc', { syncWorkingDirectory: true });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'set-failed');
  assert.equal(res.restored, true, '恢复原位置成功');
  assert.equal(host.record('session-title').workingDirectory, 'D:/proj/a', '目录恢复原值');
  assert.equal(host.record('session-title').projectId, 'proj-a', '失败时归属不变');
  assert.match(res.error, /EBUSY/);
});

t('恢复也失败时如实报告', async () => {
  const host = createMockHost(allFixtures());
  host.workingDirectory.set = async () => { throw new Error('host offline'); };
  const res = await executeMove(host, 'session-title', 'soc', { syncWorkingDirectory: true });
  assert.equal(res.ok, false);
  assert.equal(res.restored, false);
  assert.equal(typeof res.restoreError, 'string');
  assert.match(res.restoreError, /host offline/);
});

t('未知会话拒绝移动', async () => {
  const host = createMockHost(allFixtures());
  const res = await executeMove(host, 'no-such-session', 'soc', { syncWorkingDirectory: true });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'unknown-session');
  assert.equal(host.calls.move, 0);
});

after(() => {
  if (failures > 0) throw new Error(`move: ${failures} test(s) failed`);
  console.log('MOVE=PASS');
});
