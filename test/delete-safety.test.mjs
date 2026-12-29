// 只使用内存 Map。核验宿主调用的参数、次数和最终记录，不以成功返回值代替回读。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSuite } from '../suite/host.js';
import { executeBatchDelete, planBatchDelete } from '../suite/delete.js';
import { collectDeleteTargets, precheckDelete } from '../suite/archive-safety.js';

const yes = () => true;
function memoryHost() {
  const data = new Map(['A', 'A1', 'A2', 'B', 'C', 'fork', 'keep'].map(id => [id,
    { id, title: id, running: id === 'C', sideConversations: id === 'A' ? ['A1', 'A2'] : [] }]));
  data.get('fork').parentSession = 'A';
  data.get('B').archived = true;
  const live = new Set(), calls = [];
  const host = {
    record: id => data.get(id),
    sessions: { list: () => [...data.values()], isLive: id => live.has(id) },
    deleteSessions(ids) {
      calls.push([...ids]);
      for (const id of ids) data.delete(id);
      return {deleted: ids.length};
    }
  };
  return { host, data, live, calls, suite: createSuite(host) };
}

test('统一入口回归：运行中 ID 不能变成空数组或执行删除', async () => {
  const calls = [];
  const suite = createSuite({record: id => ({id, running: true}),
    sessions: {isLive: () => true}, deleteSessions: ids => calls.push(ids)});
  const pre = suite.precheck(['X']);
  assert.equal(pre.canDelete, false);
  assert.equal(pre.count, 1);
  assert.deepEqual(pre.runningIds, ['X']);
  const result = await suite.executeDelete(['X'], {confirm: yes});
  assert.equal(result.deleteCalls, 0);
  assert.deepEqual(calls, []);
});

test('底层回归：缺少确认回调不得调用宿主', async () => {
  let n = 0;
  const outcome = await executeBatchDelete({record: id => ({id, running: false}),
    deleteSessions: () => ++n}, ['mock']);
  assert.equal(n, 0);
  assert.equal(outcome.deleteCalls, 0);
  assert.equal(outcome.status, 'blocked');
});

test('A/B/C：暂停整批，去重后四条或五条精确提交，未勾选与普通分叉保留', async () => {
  for (const includeC of [false, true]) {
    const {suite, data, calls} = memoryHost();
    const paused = await suite.executeDelete(['A','B','C'], {confirm: () => assert.fail()});
    assert.equal(paused.status, 'paused');
    assert.deepEqual(paused.runningIds, ['C']);
    assert.equal(paused.deleteCalls, 0);
    assert.deepEqual(calls, []);
    assert.deepEqual(paused.retainedIds, ['A','A1','A2','B','C']);
    if (includeC) data.get('C').running = false;
    const selected = includeC ? ['A','A1','A','B','C'] : ['A','A','B'];
    const exact = ['A','A1','A2','B', ...(includeC ? ['C'] : [])];
    assert.equal(suite.precheck(selected).count, exact.length);
    assert.equal(suite.planDelete(selected).confirmCount, exact.length);
    let count = 0;
    const done = await suite.executeDelete(selected, {confirm(ids, plan) {
      ++count;
      assert.deepEqual(ids, exact);
      assert.deepEqual(plan.excludedForkIds, ['fork']);
      ids.push('keep'); // 回调收到独立副本，不能扩权。
      plan.targets.length = 0;
      return true;
    }});
    assert.equal(count, 1);
    assert.equal(done.status, 'deleted');
    assert.deepEqual(done.deletedIds, exact);
    assert.deepEqual(calls, [exact]);
    assert.deepEqual([...data.keys()], [...(includeC ? [] : ['C']), 'fork', 'keep']);
  }
});

test('直接入口与统一入口同保护：空数组、错误对象、混合非法入参、无效关联', async () => {
  for (const selected of [[], undefined, null, {}, {targets: []}, 'A', ['A',''], ['A',null], ['B','../keep']]) {
    const {host, suite, calls} = memoryHost();
    assert.equal(suite.precheck(selected).canDelete, false);
    for (const result of [await suite.executeDelete(selected, {confirm: yes}),
      await executeBatchDelete(host, selected, {confirm: yes})]) {
      assert.equal(result.deleteCalls, 0);
      assert.notEqual(result.status, 'deleted');
    }
    assert.deepEqual(calls, []);
  }
  for (const links of [[null], ['A1',''], 'A1', ['A']]) {
    const {data, suite, calls} = memoryHost();
    data.get('A').sideConversations = links;
    assert.equal((await suite.executeDelete(['A'], {confirm: yes})).deleteCalls, 0);
    assert.deepEqual(calls, []);
  }
});

test('确认必须由回调明确返回 true，取消、拒绝、异常不会执行或续删', async () => {
  for (const confirm of [undefined, null, true, () => 1, () => 'true', () => ({}), () => undefined,
    () => false, async () => {throw new Error('dialog closed');}]) {
    const {suite, calls} = memoryHost();
    const result = await suite.executeDelete(['A','B'], {confirm});
    assert.ok(['blocked','cancelled'].includes(result.status));
    assert.deepEqual(result.retainedIds, ['A','A1','A2','B']);
    assert.equal(result.deleteCalls, 0);
    assert.deepEqual(calls, []);
  }
});

test('任一活动信号为真、状态不明、读取异常或返回非布尔值均暂停整批', async () => {
  const changes = [
    ({data}) => data.get('A1').running = true, ({live}) => live.add('B'),
    ({data}) => delete data.get('A2').running,
    ({host}) => host.sessions.isLive = () => {throw new Error('offline');},
    ({host}) => host.sessions.isLive = () => undefined,
    ({host}) => host.sessions.isLive = async () => false,
    ({host}) => host.sessions.list = () => {throw new Error('cannot enumerate');},
    ({data}) => data.delete('A1'), ({data}) => data.get('B').missing = true,
    ({data}) => data.get('B').readFailed = true, ({data}) => data.get('A1').id = 'keep',
  ];
  for (const change of changes) {
    const state = memoryHost();
    change(state);
    assert.equal(state.suite.precheck(['A','B']).canDelete, false, String(change));
    const result = await state.suite.executeDelete(['A','B'], {confirm: () => assert.fail()});
    assert.equal(result.deleteCalls, 0);
    assert.deepEqual(state.calls, []);
  }
});

test('首次收集缺失或读取失败不能被第二次读取正常掩盖', async () => {
  for (const mode of ['missingIds','readFailedIds']) {
    const {host, suite, data, calls} = memoryHost();
    let fail = true;
    host.record = id => {
      if (id === 'A1' && fail) {
        fail = false;
        if (mode === 'readFailedIds') throw new Error('read once error');
        return null;
      }
      return data.get(id);
    };
    const collected = collectDeleteTargets(host, ['A']);
    assert.deepEqual(collected[mode], ['A1']);
    const pre = precheckDelete(host, collected);
    assert.equal(pre.canDelete, false);
    assert.deepEqual(pre[mode], ['A1']);
    for (const input of [collected, collected.targets]) {
      assert.equal((await executeBatchDelete(host, input, {confirm: yes})).deleteCalls, 0);
    }
    fail = true;
    assert.equal((await suite.executeDelete(['A'], {confirm: yes})).deleteCalls, 0);
    assert.deepEqual(calls, []);
  }
});

test('递归展开子代理及侧对话，反向父级仅对已知关联生效，普通分叉排除', async () => {
  const {suite, data, calls} = memoryHost();
  data.set('worker', {id: 'worker', origin: 'subagent', parentSession: 'A1', running: false});
  data.set('side', {id: 'side', origin: 'side', parentSession: 'worker', running: true});
  data.get('B').subagentIds = ['worker'];
  const plan = suite.planDelete(['A','B']);
  assert.deepEqual(plan.subagentIds, ['worker']);
  assert.deepEqual(plan.runningIds, ['side']);
  assert.deepEqual(plan.excludedForkIds, ['fork']);
  assert.equal(plan.confirmCount, 6);
  assert.equal((await suite.executeDelete(['A'], {confirm: yes})).deleteCalls, 0);
  assert.deepEqual(calls, []);
});

test('确认后逐项核对关联新增、移除、同数替换、同 ID 跨父变化及记录版本变化', async () => {
  for (const change of [
    ({data}) => data.get('A').sideConversations.push('keep'),
    ({data}) => data.get('A').sideConversations.pop(),
    ({data}) => data.get('A').sideConversations.splice(0,1,'keep'),
    ({data}) => data.get('B').sideConversations.push(data.get('A').sideConversations.pop()),
    ({data}) => data.get('A').revision = 'new',
  ]) {
    const state = memoryHost();
    const result = await state.suite.executeDelete(['A','B'], {confirm() { change(state); return true; }});
    assert.equal(result.status, 'reconfirm', String(change));
    assert.equal(result.deleteCalls, 0);
    assert.deepEqual(state.calls, []);
  }
});

test('旧计划在执行前缺失关联时不把原关联误认作另一个显式选中目标', async () => {
  for (const whole of [false, true]) {
    const {host, data, calls} = memoryHost();
    const plan = planBatchDelete(host, ['A','B']);
    data.get('A').sideConversations.shift();
    const out = await executeBatchDelete(host, whole ? plan : plan.targets, {confirm: yes});
    assert.equal(out.status, 'reconfirm');
    assert.deepEqual(out.removedIds, ['A1']);
    assert.deepEqual(calls, []);
  }
});

test('确认后和宿主执行前分别复查：新活动、记录消失、查询异常都零调用', async () => {
  for (const stage of ['confirmed','commit']) for (const change of [
    ({data}) => data.get('A1').running = true, ({live}) => live.add('B'),
    ({data}) => data.delete('A2'), ({host}) => host.record = () => {throw new Error('offline');},
    () => {throw new Error('refresh failed');},
  ]) {
    const state = memoryHost(), stages = [];
    state.host.refreshDeleteState = async (_ids, phase) => {
      stages.push(phase);
      if (phase === stage) change(state);
    };
    const out = await state.suite.executeDelete(['A','B'], {confirm: yes});
    assert.ok(stages.includes(stage));
    assert.equal(out.deleteCalls, 0);
    assert.deepEqual(state.calls, []);
  }
});

test('不可假报成功：无删除服务、无实际删除、仅删除部分或失败未报告 partialIds', async () => {
  for (const mode of ['unsupported','none','some','error']) {
    const {host, data, suite, calls} = memoryHost();
    if (mode === 'unsupported') delete host.deleteSessions;
    else host.deleteSessions = ids => {
      calls.push(ids);
      if (mode !== 'none') data.delete('B');
      if (mode === 'error') throw new Error('lock conflict');
      return {deleted:ids.length};
    };
    const result = await suite.executeDelete(['A','B'], {confirm: yes});
    const changed = mode === 'some' || mode === 'error';
    assert.equal(result.status, changed ? 'partial' : 'blocked');
    assert.deepEqual(result.deletedIds, changed ? ['B'] : []);
    assert.equal(result.deleteCalls, mode === 'unsupported' ? 0 : 1);
    assert.equal(calls.length, result.deleteCalls);
    assert.ok(data.has('keep') && data.has('fork'));
  }
});

test('原生级联每组只调用根 ID，子项重复勾选也不重复删除，每组核验后才继续', async () => {
  for (const mode of ['clean','fail','extra','running','partial']) {
    const {host, data, suite, calls, live} = memoryHost();
    host.deleteGroup = (root, ids) => {
      calls.push([root,...ids]);
      if (mode === 'fail') throw new Error('lock');
      for (const id of ids) if (!(mode === 'partial' && id === 'A2')) data.delete(id);
      if (mode === 'extra') data.delete('keep');
      if (mode === 'running') live.add('B');
    };
    const result = await suite.executeDelete(['A1','A','B'], {confirm: yes});
    assert.deepEqual(calls, [['A','A','A1','A2'], ...(mode === 'clean' ? [['B','B']] : [])]);
    assert.equal(result.deleteCalls, calls.length);
    assert.equal(data.has('B'), mode !== 'clean');
    assert.equal(data.has('fork'), true);
    if (mode === 'clean') assert.equal(result.status, 'deleted');
    else assert.notEqual(result.status, 'deleted');
    if (mode === 'extra') assert.deepEqual(result.unexpectedIds, ['keep']);
    if (mode === 'partial') assert.deepEqual(result.deletedIds.sort(), ['A','A1']);
  }
});

test('完整预检对象必须重新查询活动及关系，不能把旧快照当实时事实', () => {
  const {host, data, live} = memoryHost();
  const snapshot = collectDeleteTargets(host, ['A','B']);
  assert.equal(precheckDelete(host, snapshot).canDelete, true);
  live.add('A2');
  assert.deepEqual(precheckDelete(host, snapshot).runningIds, ['A2']);
  live.clear();
  data.get('A').sideConversations.pop();
  assert.equal(precheckDelete(host, snapshot).blockedReason, 'scope-changed');
});

test('DSH 0.4 子代理仍有父级不可独删，普通分叉与 rewind 保留', async () => {
  const {data, calls, suite} = memoryHost();
  data.set('child', {id: 'child', origin: 'subagent', parentSession: 'A', running: false});
  data.set('older', {id: 'older', origin: 'rewind', parentSession: 'A', running: false});
  const result = await suite.executeDelete(['child'], {confirm: yes});
  assert.equal(result.blockedReason, 'subagent-requires-parent');
  assert.deepEqual(calls, []);
  const done = await suite.executeDelete(['A','child'], {confirm: yes});
  assert.equal(done.status, 'deleted');
  assert.deepEqual(calls, [['A','A1','A2','child']]);
  assert.ok(data.has('older') && data.has('fork'));
});

test('宿主验后清单读取失败时如实标为未核验，不再尝试后续组', async () => {
  const {host, calls, suite, data} = memoryHost();
  host.deleteGroup = (id, ids) => { calls.push(id); ids.forEach(id => data.delete(id)); };
  host.refreshDeleteState = (_ids, phase) => {
    if (phase === 'verify') throw new Error('readback failed');
  };
  const out = await suite.executeDelete(['A','B'], {confirm: yes});
  assert.deepEqual(calls, ['A']);
  assert.equal(out.blockedReason, 'verification-failed');
  assert.deepEqual(out.unverifiedIds, ['A','A1','A2']);
  assert.deepEqual(out.deletedIds, []);
  assert.ok(data.has('B'));
});

test('级联根重叠或 Host 标记为不可安全删除时不调用，即便已确认', async () => {
  const {data, calls, host, suite} = memoryHost();
  data.get('B').sideConversations = ['A1'];
  host.deleteGroup = id => calls.push(id);
  const out = await suite.executeDelete(['A','B'], {confirm: yes});
  assert.equal(out.status, 'blocked');
  assert.deepEqual(calls, []);
  assert.match(out.error, /重叠/);
  delete host.deleteGroup;
  delete host.deleteSessions;
  assert.equal((await suite.executeDelete(['A','B'], {confirm: yes})).blockedReason, 'delete-unavailable');
  assert.deepEqual(calls, []);
});
