// test/window.test.mjs — 多窗口协调模块测试（任务书 06）。
// 运行：node --test test/window.test.mjs
// 末尾输出 WINDOW=PASS 或 WINDOW=FAIL（有失败时 node --test 退出码非 0）。
// 注：本模块为纯状态机离线验证；真实独立窗口能力另见 evidence/C.md。

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { coordinateWindows } from '../suite/window.js';

let failures = 0;
const check = (name, fn) => test(name, () => {
  try { fn(); } catch (err) { failures++; throw err; }
});
after(() => { console.log(failures > 0 ? 'WINDOW=FAIL' : 'WINDOW=PASS'); });

const baseConfig = () => ({
  mainWindow: {
    id: 'main',
    backend: 'backend-1',
    backendAuthorized: true,
    permissions: { approval: true },
    layout: 'default',
  },
  sideWindows: [],
});

const eventTypes = (c) => c.getEvents().map((e) => e.type);

// ---- 后端共用与窗口独立状态 ----

check('两个窗口共用同一授权后端，各自保存选中会话和草稿', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1', backendAuthorized: true });
  const s = c.getState();
  assert.equal(s.sharedBackend, true);
  assert.equal(s.backendWarnings.length, 0);
  c.selectSession('main', 'session-main');
  c.selectSession('side-1', 'session-side');
  c.setDraft('main', '主窗草稿');
  c.setDraft('side-1', '副窗草稿');
  const windows = c.getState().windows;
  assert.equal(windows.find((w) => w.id === 'main').selectedSessionId, 'session-main');
  assert.equal(windows.find((w) => w.id === 'side-1').selectedSessionId, 'session-side');
  assert.equal(c.getDraft('main'), '主窗草稿');
  assert.equal(c.getDraft('side-1'), '副窗草稿');
});

check('后端不一致或未授权时给出警告', () => {
  const c = coordinateWindows({
    mainWindow: { id: 'main', backend: 'backend-1', backendAuthorized: true },
    sideWindows: [{ id: 'side-1', backend: 'backend-2', backendAuthorized: false }],
  });
  const s = c.getState();
  assert.equal(s.sharedBackend, false);
  assert.ok(s.backendWarnings.some((w) => w.includes('未共用同一后端') || w.includes('后端与主窗不一致')));
  assert.ok(s.backendWarnings.some((w) => w.includes('未授权后端')));
});

// ---- 同会话同步 ----

check('同会话同步：两窗选中同一会话时发出同步事件', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  c.selectSession('main', 'shared-session');
  c.selectSession('side-1', 'shared-session');
  const synced = c.getEvents().find((e) => e.type === 'session-synced');
  assert.ok(synced, '应发出 session-synced 事件');
  assert.equal(synced.payload.sessionId, 'shared-session');
  assert.deepEqual(synced.payload.windowIds.slice().sort(), ['main', 'side-1']);
});

check('主窗不被抢切会话', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  c.selectSession('main', 'session-main');
  c.selectSession('side-1', 'session-side');
  const windows = c.getState().windows;
  assert.equal(windows.find((w) => w.id === 'main').selectedSessionId, 'session-main');
  assert.equal(windows.find((w) => w.id === 'side-1').selectedSessionId, 'session-side');
  // 关闭副窗也不影响主窗选中。
  c.closeSideWindow('side-1');
  assert.equal(c.getState().windows.find((w) => w.id === 'main').selectedSessionId, 'session-main');
});

// ---- 断线重连 ----

check('断线重连：状态翻转且选中会话与草稿保留', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  c.selectSession('main', 'session-main');
  c.setDraft('main', 'keep');
  c.simulateDisconnect('network');
  assert.equal(c.getState().online, false);
  assert.ok(eventTypes(c).includes('disconnected'));
  assert.equal(c.getState().windows.find((w) => w.id === 'main').selectedSessionId, 'session-main');
  assert.equal(c.getDraft('main'), 'keep');
  c.simulateReconnect();
  assert.equal(c.getState().online, true);
  assert.ok(eventTypes(c).includes('reconnected'));
  assert.equal(c.getDraft('main'), 'keep');
});

// ---- 审批仅处理一次 ----

check('审批仅处理一次：重复提交被忽略并提示', () => {
  const c = coordinateWindows(baseConfig());
  const req = c.requestApproval({ approvalId: 'ap-1', windowId: 'main' });
  assert.equal(req.ok, true);
  const first = c.submitApproval({ approvalId: 'ap-1', windowId: 'main', decision: 'approve' });
  assert.equal(first.ok, true);
  const second = c.submitApproval({ approvalId: 'ap-1', windowId: 'main', decision: 'approve' });
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'already-processed');
  assert.ok(second.prompt.includes('仅处理一次'));
  assert.ok(eventTypes(c).includes('approval-duplicate'));
  assert.equal(c.getState().approvals.processed.length, 1);
});

check('未具备合法审批权限时明确提示', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1', permissions: { approval: false } });
  assert.equal(c.hasApprovalPermission('side-1'), false);
  c.requestApproval({ approvalId: 'ap-2', windowId: 'side-1' });
  const result = c.submitApproval({ approvalId: 'ap-2', windowId: 'side-1', decision: 'approve' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'no-permission');
  assert.ok(result.prompt.includes('未具备合法审批权限'));
  assert.ok(eventTypes(c).includes('approval-no-permission'));
  // 审批仍待处理，未被消耗。
  assert.equal(c.getState().approvals.pending.length, 1);
});

check('断线时审批未处理，重连后可提交', () => {
  const c = coordinateWindows(baseConfig());
  c.requestApproval({ approvalId: 'ap-3', windowId: 'main' });
  c.simulateDisconnect();
  const offline = c.submitApproval({ approvalId: 'ap-3', windowId: 'main', decision: 'approve' });
  assert.equal(offline.ok, false);
  assert.equal(offline.reason, 'disconnected');
  assert.ok(offline.prompt.includes('重连后可提交'));
  c.simulateReconnect();
  const online = c.submitApproval({ approvalId: 'ap-3', windowId: 'main', decision: 'approve' });
  assert.equal(online.ok, true);
});

// ---- 关闭副窗不终止任务 ----

check('关闭副窗不终止任务：名下任务继续运行', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  c.registerTask({ id: 'task-side', ownerWindowId: 'side-1', running: true });
  c.closeSideWindow('side-1');
  const task = c.getState().tasks.find((t) => t.id === 'task-side');
  assert.equal(task.running, true);
  assert.equal(task.continuedAfterOwnerClosed, true);
  assert.ok(eventTypes(c).includes('task-continued'));
});

// ---- 轻量窗口组件生命周期 ----

check('冷启动：只使用主窗时组件不运行', () => {
  const c = coordinateWindows(baseConfig());
  const s = c.getState();
  assert.equal(s.component.status, 'idle');
  assert.equal(s.component.instances, 0);
  assert.equal(c.getEvents().length, 0);
  // 会话管理功能可用。
  c.selectSession('main', 's1');
  assert.equal(c.getState().windows.find((w) => w.id === 'main').selectedSessionId, 's1');
});

check('首次打开副窗时才启动组件', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  assert.equal(c.getState().component.status, 'running');
  assert.equal(c.getState().component.instances, 1);
  assert.ok(eventTypes(c).includes('component-started'));
});

check('连续打开两个副窗：分别移动、最小化、恢复、关闭；末个关闭后释放组件', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 's1', backend: 'backend-1' });
  c.openSideWindow({ id: 's2', backend: 'backend-1' });
  assert.equal(c.getState().component.instances, 2);
  assert.equal(c.getEvents().filter((e) => e.type === 'window-opened').length, 2);

  c.moveSideWindow('s1', { x: 100, y: 200 });
  c.minimizeSideWindow('s1');
  c.restoreSideWindow('s1');
  c.closeSideWindow('s1');
  c.moveSideWindow('s2', { x: 300, y: 400 });
  c.minimizeSideWindow('s2');
  c.restoreSideWindow('s2');
  c.closeSideWindow('s2');

  const types = eventTypes(c);
  for (const t of ['window-moved', 'window-minimized', 'window-restored', 'window-closed']) {
    assert.ok(types.includes(t), `应记录 ${t} 事件`);
  }
  assert.equal(types.filter((t) => t === 'window-moved').length, 2);
  assert.equal(types.filter((t) => t === 'window-minimized').length, 2);
  assert.equal(types.filter((t) => t === 'window-restored').length, 2);
  assert.equal(types.filter((t) => t === 'window-closed').length, 2);
  // 末个副窗关闭后释放组件。
  assert.equal(c.getState().component.status, 'released');
  assert.equal(c.getState().component.instances, 0);
  assert.ok(types.includes('component-released'));
});

check('重新打开副窗可恢复连接', () => {
  const c = coordinateWindows(baseConfig());
  c.openSideWindow({ id: 's1', backend: 'backend-1' });
  c.closeSideWindow('s1');
  assert.equal(c.getState().component.status, 'released');
  c.openSideWindow({ id: 's2', backend: 'backend-1' });
  assert.equal(c.getState().component.status, 'running');
  const types = eventTypes(c);
  assert.ok(types.includes('component-restarted'));
  assert.ok(types.includes('reconnected'));
});

// ---- 组件故障降级与修复入口 ----

check('组件缺失：保留主窗口及会话管理功能，给出修复入口', () => {
  const c = coordinateWindows(baseConfig());
  c.simulateComponentFailure({ kind: 'missing' });
  const s = c.getState();
  assert.equal(s.component.status, 'missing');
  assert.equal(s.component.degraded, true);
  assert.ok(s.component.repairEntry && s.component.repairEntry.available);
  // 主窗口与会话管理功能保留。
  c.selectSession('main', 's1');
  c.setDraft('main', 'still works');
  assert.equal(c.getDraft('main'), 'still works');
  // 打开副窗仍可用（降级模式）。
  c.openSideWindow({ id: 'side-1', backend: 'backend-1' });
  assert.ok(eventTypes(c).includes('component-unavailable'));
  assert.ok(c.getState().windows.some((w) => w.id === 'side-1'));
  // 修复入口生效。
  const repaired = c.repairComponent();
  assert.equal(repaired.ok, true);
  const after = c.getState();
  assert.equal(after.component.degraded, false);
  assert.equal(after.component.repairEntry, null);
  assert.equal(after.component.status, 'running'); // 副窗仍在 → 组件恢复运行
});

check('组件版本不匹配：记录期望与实际版本并给出修复入口', () => {
  const c = coordinateWindows(baseConfig());
  c.simulateComponentFailure({ kind: 'version-mismatch', version: '0.9.0' });
  const s = c.getState();
  assert.equal(s.component.status, 'version-mismatch');
  assert.equal(s.component.failure.expected, '0.1.0');
  assert.equal(s.component.failure.actual, '0.9.0');
  assert.equal(s.component.degraded, true);
  assert.equal(s.component.repairEntry.kind, 'update-component');
  // 会话管理仍可用。
  c.selectSession('main', 's1');
  assert.equal(c.getState().windows.find((w) => w.id === 'main').selectedSessionId, 's1');
});

check('组件启动失败：降级并给出重试入口，修复后恢复', () => {
  const c = coordinateWindows(baseConfig());
  c.simulateComponentFailure({ kind: 'startup-failed', message: 'boom' });
  const s = c.getState();
  assert.equal(s.component.status, 'failed');
  assert.equal(s.component.failure.message, 'boom');
  assert.equal(s.component.repairEntry.kind, 'retry-start');
  c.selectSession('main', 's1'); // 主窗功能保留
  assert.equal(c.getDraft('main'), '');
  const repaired = c.repairComponent();
  assert.equal(repaired.ok, true);
  assert.equal(c.getState().component.status, 'idle'); // 无副窗 → 回到冷启动空闲
  assert.equal(c.getState().component.degraded, false);
});

check('初始组件描述缺失时即处于 missing 降级态', () => {
  const c = coordinateWindows({
    mainWindow: { id: 'main', backend: 'backend-1', component: { available: false } },
  });
  const s = c.getState();
  assert.equal(s.component.status, 'missing');
  assert.equal(s.component.degraded, true);
  assert.ok(s.component.repairEntry && s.component.repairEntry.available);
});

// ---- 主窗布局：不丢草稿、不重启执行中的任务 ----

check('切换布局不丢草稿、不重启执行中的任务', () => {
  const c = coordinateWindows(baseConfig());
  c.registerTask({ id: 'task-1', ownerWindowId: 'main', running: true });
  c.setDraft('main', 'keep me');
  const startedAt = c.getState().tasks[0].startedAt;
  c.switchLayout('compact');
  const s = c.getState();
  assert.equal(s.windows.find((w) => w.id === 'main').layout, 'compact');
  assert.equal(c.getDraft('main'), 'keep me');
  const task = s.tasks[0];
  assert.equal(task.startedAt, startedAt);
  assert.equal(task.restarts, 0);
  assert.equal(task.running, true);
  assert.ok(eventTypes(c).includes('layout-changed'));
});

check('重连不重启执行中的任务', () => {
  const c = coordinateWindows(baseConfig());
  c.registerTask({ id: 'task-2', ownerWindowId: 'main', running: true });
  const startedAt = c.getState().tasks[0].startedAt;
  c.simulateDisconnect();
  c.simulateReconnect();
  const task = c.getState().tasks[0];
  assert.equal(task.startedAt, startedAt);
  assert.equal(task.restarts, 0);
  assert.equal(task.running, true);
});
