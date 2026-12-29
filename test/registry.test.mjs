// 模块开关注册表测试（子代理 B）。运行：node --test test\registry.test.mjs
// 覆盖：定义完整性、set 幂等、无重复菜单、无残留监听、
// 关外观/桌宠后 manager 可用、原生侧栏下 contextMenu 可用、依赖关闭给启用入口。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry, moduleMenuEntries, MODULE_DEFINITIONS } from '../suite/registry.js';
import { MODULE_IDS, MODULES } from '../suite/model.js';

let failures = 0;
const t = (name, fn) => test(name, async () => {
  try { await fn(); } catch (err) { failures++; throw err; }
});
after(() => { if (failures === 0) console.log('REGISTRY=PASS'); });

t('模块定义完整、冻结、依赖声明正确', () => {
  const r = createRegistry();
  assert.equal(r.definitions.length, MODULE_IDS.length);
  assert.deepEqual(r.definitions.map(d => d.id), [...MODULE_IDS]);
  assert.ok(Object.isFrozen(r.definitions));
  assert.equal(MODULE_DEFINITIONS, r.definitions);
  for (const d of r.definitions) {
    assert.equal(typeof d.id, 'string');
    assert.ok(d.id.length > 0);
    assert.equal(typeof d.label, 'string');
    assert.ok(d.label.length > 0);
    assert.ok(Array.isArray(d.dependsOn));
    assert.equal(typeof d.canOperateAlone, 'boolean');
    for (const dep of d.dependsOn) assert.ok(MODULE_IDS.includes(dep), `${d.id} depends on unknown ${dep}`);
  }
  // multiWindow 入口依赖右键增强；其余模块可独立工作。
  const mw = r.definitions.find(d => d.id === MODULES.multiWindow);
  assert.deepEqual([...mw.dependsOn], [MODULES.contextMenu]);
  assert.equal(mw.canOperateAlone, false);
  for (const id of MODULE_IDS.filter(x => x !== MODULES.multiWindow)) {
    const d = r.definitions.find(x => x.id === id);
    assert.deepEqual([...d.dependsOn], []);
    assert.equal(d.canOperateAlone, true);
  }
});

t('默认全开；initial 生效；非法入参抛错', () => {
  const r = createRegistry();
  for (const id of MODULE_IDS) assert.equal(r.get(id), true, `${id} 默认应为开`);
  const r2 = createRegistry({ initial: { [MODULES.appearance]: false, [MODULES.mascot]: false } });
  assert.equal(r2.get(MODULES.appearance), false);
  assert.equal(r2.get(MODULES.mascot), false);
  assert.equal(r2.get(MODULES.manager), true);
  assert.throws(() => r.get('nope'), TypeError);
  assert.throws(() => r.set('nope', true), TypeError);
  assert.throws(() => r.toggle('nope'), TypeError);
  assert.throws(() => r.set(MODULES.appearance, 'yes'), TypeError);
  assert.throws(() => r.requireModule('nope'), TypeError);
});

t('set 幂等：同值不通知、不残留监听；toggle 取反', () => {
  const r = createRegistry();
  const events = [];
  const off = r.subscribe(e => events.push(e));
  assert.equal(r.set(MODULES.appearance, true), false); // 已开，重复设置无变化
  assert.equal(events.length, 0);
  assert.equal(r.set(MODULES.appearance, false), true);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { id: MODULES.appearance, value: false, changed: true });
  assert.equal(r.set(MODULES.appearance, false), false); // 幂等重复
  assert.equal(events.length, 1);
  assert.equal(r.toggle(MODULES.appearance), true);
  assert.equal(events.length, 2);
  assert.equal(r.get(MODULES.appearance), true);
  off();
  off(); // 退订幂等
  r.set(MODULES.appearance, false);
  assert.equal(events.length, 2); // 无残留监听
});

t('同一监听函数重复订阅只登记一次', () => {
  const r = createRegistry();
  let count = 0;
  const listener = () => { count++; };
  const off1 = r.subscribe(listener);
  const off2 = r.subscribe(listener);
  assert.throws(() => r.subscribe('not-a-function'), TypeError);
  r.set(MODULES.mascot, false);
  assert.equal(count, 1);
  off1(); // 去重登记后一次退订即移除
  r.set(MODULES.mascot, true);
  assert.equal(count, 1);
  off2(); // 二次退订幂等
  r.set(MODULES.mascot, false);
  assert.equal(count, 1); // 无残留监听
  // 其他函数仍可正常订阅。
  let other = 0;
  r.subscribe(() => { other++; });
  r.set(MODULES.mascot, true);
  assert.equal(count, 1);
  assert.equal(other, 1);
});

t('逐一关闭再开启各模块：无重复菜单、通知次数精确', () => {
  const r = createRegistry();
  const events = [];
  r.subscribe(e => events.push(e));
  for (const id of MODULE_IDS) {
    const before = moduleMenuEntries(r).map(e => e.moduleId);
    assert.ok(before.includes(id));
    r.set(id, false);
    const offEntries = moduleMenuEntries(r).map(e => e.moduleId);
    assert.ok(!offEntries.includes(id), `${id} 关闭后应从菜单消失`);
    assert.equal(new Set(offEntries).size, offEntries.length);
    r.set(id, true);
    const after = moduleMenuEntries(r).map(e => e.moduleId);
    assert.deepEqual(after, before, `${id} 重开后菜单应恢复原状`);
    assert.equal(new Set(after).size, after.length, '菜单条目不得重复');
  }
  // 每模块恰好一次关 + 一次开通知，无重复、无残留。
  assert.equal(events.length, MODULE_IDS.length * 2);
  assert.ok(events.every(e => e.changed === true));
  const perModule = new Map();
  for (const e of events) perModule.set(e.id, (perModule.get(e.id) || 0) + 1);
  for (const id of MODULE_IDS) assert.equal(perModule.get(id), 2, `${id} 通知次数`);
});

t('关闭外观/桌宠后仍可管理会话（manager 无依赖）', () => {
  const r = createRegistry({ initial: { [MODULES.appearance]: false, [MODULES.mascot]: false } });
  const req = r.requireModule(MODULES.manager);
  assert.equal(req.ok, true);
  assert.equal(req.moduleId, MODULES.manager);
  const entries = moduleMenuEntries(r).map(e => e.moduleId);
  assert.ok(entries.includes(MODULES.manager));
  assert.ok(!entries.includes(MODULES.appearance));
  assert.ok(!entries.includes(MODULES.mascot));
  // all() 反映真实开关，未受其他模块关闭影响。
  assert.equal(r.all()[MODULES.manager], true);
});

t('切回原生侧栏后仍可用增强右键（contextMenu 无依赖）', () => {
  const r = createRegistry({ initial: { [MODULES.sidebar]: false } });
  const req = r.requireModule(MODULES.contextMenu);
  assert.equal(req.ok, true);
  const entries = moduleMenuEntries(r).map(e => e.moduleId);
  assert.ok(entries.includes(MODULES.contextMenu));
  assert.ok(!entries.includes(MODULES.sidebar));
});

t('依赖关闭时给出启用入口；恢复依赖后 ok', () => {
  const r = createRegistry({ initial: { [MODULES.contextMenu]: false, [MODULES.multiWindow]: true } });
  const req = r.requireModule(MODULES.multiWindow);
  assert.equal(req.ok, false);
  assert.equal(req.reason, 'dependency-off');
  assert.deepEqual(req.missingDependencies.map(d => d.id), [MODULES.contextMenu]);
  assert.equal(req.enable.length, 1);
  assert.equal(req.enable[0].moduleId, MODULES.contextMenu);
  assert.ok(req.enable[0].instruction.includes('右键增强'));
  r.set(MODULES.contextMenu, true);
  assert.equal(r.requireModule(MODULES.multiWindow).ok, true);
  // 模块自身关闭：给出自身的启用入口。
  r.set(MODULES.multiWindow, false);
  const req2 = r.requireModule(MODULES.multiWindow);
  assert.equal(req2.ok, false);
  assert.equal(req2.reason, 'module-off');
  assert.equal(req2.enable[0].moduleId, MODULES.multiWindow);
  assert.ok(req2.enable[0].instruction.includes('多窗口'));
});

t('关闭某模块只撤回自身功能，其他开关不变', () => {
  const r = createRegistry();
  const before = r.all();
  r.set(MODULES.appearance, false);
  const after = r.all();
  for (const id of MODULE_IDS) {
    if (id === MODULES.appearance) assert.equal(after[id], false);
    else assert.equal(after[id], before[id], `${id} 不应被波及`);
  }
  // 无激活预设时不标记「已修改」。
  assert.equal(r.getActivePresetId(), null);
  assert.equal(r.isModified(), false);
});
