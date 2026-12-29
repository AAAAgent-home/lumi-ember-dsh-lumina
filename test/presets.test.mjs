// 功能预设测试（子代理 B）。运行：node --test test\presets.test.mjs
// 覆盖：内置只读、应用前差异、手动调整标「已修改」、保存不覆盖原组合、
// 删除当前预设保留实际开关、自定义预设重启后可用（序列化往返）、预设仅保存模块开关。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_PRESETS, listPresets, resolvePreset, diffPreset, applyPreset,
  saveCustomPreset, renameCustom, updateCustom, copyCustom, deleteCustom, currentPresetState,
} from '../suite/presets.js';
import { createRegistry } from '../suite/registry.js';
import { MODULE_IDS, MODULES } from '../suite/model.js';

let failures = 0;
const t = (name, fn) => test(name, async () => {
  try { await fn(); } catch (err) { failures++; throw err; }
});
after(() => { if (failures === 0) console.log('PRESETS=PASS'); });

t('内置预设只读且内容正确', () => {
  assert.ok(Object.isFrozen(BUILTIN_PRESETS));
  assert.deepEqual(Object.keys(BUILTIN_PRESETS).sort(), ['full', 'lightweight', 'nativePlus', 'skinOnly']);
  for (const p of Object.values(BUILTIN_PRESETS)) {
    assert.ok(Object.isFrozen(p));
    assert.ok(Object.isFrozen(p.switches));
    assert.equal(p.builtin, true);
  }
  // 完整流眄：全开。
  assert.equal(BUILTIN_PRESETS.full.name, '完整流眄');
  assert.ok(MODULE_IDS.every(id => BUILTIN_PRESETS.full.switches[id] === true));
  // 原生外观＋功能增强：关外观与桌宠，其余开。
  assert.equal(BUILTIN_PRESETS.nativePlus.name, '原生外观＋功能增强');
  assert.equal(BUILTIN_PRESETS.nativePlus.switches[MODULES.appearance], false);
  assert.equal(BUILTIN_PRESETS.nativePlus.switches[MODULES.mascot], false);
  for (const id of MODULE_IDS.filter(x => x !== MODULES.appearance && x !== MODULES.mascot)) {
    assert.equal(BUILTIN_PRESETS.nativePlus.switches[id], true, `${id} 应开`);
  }
  // 仅皮肤：仅外观。
  assert.equal(BUILTIN_PRESETS.skinOnly.name, '仅皮肤');
  assert.equal(BUILTIN_PRESETS.skinOnly.switches[MODULES.appearance], true);
  for (const id of MODULE_IDS.filter(x => x !== MODULES.appearance)) {
    assert.equal(BUILTIN_PRESETS.skinOnly.switches[id], false, `${id} 应关`);
  }
  // 轻量管理：仅管理器与右键增强。
  assert.equal(BUILTIN_PRESETS.lightweight.name, '轻量管理');
  assert.equal(BUILTIN_PRESETS.lightweight.switches[MODULES.manager], true);
  assert.equal(BUILTIN_PRESETS.lightweight.switches[MODULES.contextMenu], true);
  for (const id of MODULE_IDS.filter(x => x !== MODULES.manager && x !== MODULES.contextMenu)) {
    assert.equal(BUILTIN_PRESETS.lightweight.switches[id], false, `${id} 应关`);
  }
  // 写操作在严格模式下抛错且不改值。
  assert.throws(() => { BUILTIN_PRESETS.full.switches[MODULES.appearance] = false; }, TypeError);
  assert.equal(BUILTIN_PRESETS.full.switches[MODULES.appearance], true);
  assert.throws(() => { BUILTIN_PRESETS.injected = { id: 'injected' }; }, TypeError);
  assert.equal(BUILTIN_PRESETS.injected, undefined);
});

t('resolvePreset 支持 id 与名称；未知抛错', () => {
  const r = createRegistry();
  assert.equal(resolvePreset(r, 'full').name, '完整流眄');
  assert.equal(resolvePreset(r, '完整流眄').id, 'full');
  assert.equal(resolvePreset(r, ' 轻量管理 ').id, 'lightweight');
  assert.throws(() => resolvePreset(r, ''), TypeError);
  assert.throws(() => resolvePreset(r, 42), TypeError);
  assert.throws(() => resolvePreset(r, 'nope'), TypeError);
  assert.equal(listPresets(r).length, 4);
});

t('应用前展示开关差异', () => {
  const r = createRegistry(); // 全开
  const diff = diffPreset(r, 'lightweight');
  assert.equal(diff.presetId, 'lightweight');
  assert.equal(diff.builtin, true);
  assert.deepEqual(diff.changes.map(c => c.id).sort(), [
    MODULES.appearance, MODULES.mascot, MODULES.sidebar, MODULES.multiWindow, MODULES.worktree,
  ].sort());
  for (const c of diff.changes) {
    assert.equal(c.from, true);
    assert.equal(c.to, false);
    assert.ok(typeof c.label === 'string' && c.label.length > 0);
  }
  // 应用后差异消失。
  applyPreset(r, 'lightweight');
  assert.deepEqual(diffPreset(r, 'lightweight').changes, []);
  assert.equal(r.all()[MODULES.manager], true);
  assert.equal(r.all()[MODULES.appearance], false);
});

t('应用预设后手动调整标「已修改」；重应用清除', () => {
  const r = createRegistry();
  applyPreset(r, 'lightweight');
  assert.equal(r.getActivePresetId(), 'lightweight');
  assert.equal(r.isModified(), false);
  let state = currentPresetState(r);
  assert.equal(state.name, '轻量管理');
  assert.equal(state.modified, false);
  // 手动调整。
  r.set(MODULES.sidebar, true);
  assert.equal(r.isModified(), true);
  state = currentPresetState(r);
  assert.equal(state.modified, true);
  assert.equal(state.name, '轻量管理');
  // 重新应用原组合：回到未修改。
  applyPreset(r, 'lightweight');
  assert.equal(r.isModified(), false);
  assert.equal(r.all()[MODULES.sidebar], false);
  // 未应用任何预设时不标记。
  const r2 = createRegistry();
  r2.set(MODULES.appearance, false);
  assert.equal(r2.isModified(), false);
  assert.equal(currentPresetState(r2).presetId, null);
});

t('另存自定义预设不覆盖原组合；名称规则', () => {
  const r = createRegistry();
  applyPreset(r, 'lightweight');
  r.set(MODULES.sidebar, true); // 手动调整
  const saved = saveCustomPreset(r, '我的管理');
  assert.equal(saved.saved, true);
  assert.equal(saved.preset.builtin, false);
  assert.equal(saved.preset.name, '我的管理');
  assert.equal(saved.preset.switches[MODULES.sidebar], true); // 保存当前组合
  // 原组合（内置轻量管理）不被覆盖。
  assert.equal(BUILTIN_PRESETS.lightweight.switches[MODULES.sidebar], false);
  assert.equal(r.all()[MODULES.sidebar], true);
  // 激活记账不变：仍是轻量管理且已修改。
  assert.equal(r.getActivePresetId(), 'lightweight');
  assert.equal(r.isModified(), true);
  // 名称规则：空名、重名、占用内置名。
  assert.throws(() => saveCustomPreset(r, '  '), TypeError);
  assert.throws(() => saveCustomPreset(r, '我的管理'), TypeError);
  assert.throws(() => saveCustomPreset(r, '完整流眄'), TypeError);
  assert.equal(listPresets(r).length, 5);
});

t('改名 / 更新 / 复制自定义预设', () => {
  const r = createRegistry();
  const saved = saveCustomPreset(r, '甲');
  const id = saved.preset.id;
  // 改名。
  const renamed = renameCustom(r, id, '乙');
  assert.equal(renamed.preset.name, '乙');
  assert.equal(resolvePreset(r, '乙').id, id);
  // 同 id 重命名为同名：允许。
  assert.doesNotThrow(() => renameCustom(r, id, '乙'));
  // 与其他预设重名：抛错；空名与内置名：抛错。
  saveCustomPreset(r, '丙');
  assert.throws(() => renameCustom(r, id, '丙'), TypeError);
  assert.throws(() => renameCustom(r, id, '  '), TypeError);
  assert.throws(() => renameCustom(r, id, '完整流眄'), TypeError);
  // 更新：用当前开关覆盖。
  applyPreset(r, 'full');
  r.set(MODULES.mascot, false);
  const updated = updateCustom(r, id);
  assert.equal(updated.updated, true);
  assert.equal(updated.preset.switches[MODULES.mascot], false);
  // 更新非激活预设不改激活记账。
  assert.equal(updated.active, false);
  // 更新激活预设：清除「已修改」。
  applyPreset(r, id);
  r.set(MODULES.appearance, false);
  assert.equal(r.isModified(), true);
  const updatedActive = updateCustom(r, id);
  assert.equal(updatedActive.active, true);
  assert.equal(r.isModified(), false);
  // 复制。
  const copied = copyCustom(r, 'lightweight');
  assert.equal(copied.copied, true);
  assert.equal(copied.preset.name, '轻量管理（副本）');
  assert.equal(copied.preset.builtin, false);
  assert.equal(copied.sourceId, 'lightweight');
  assert.deepEqual(copied.preset.switches, BUILTIN_PRESETS.lightweight.switches);
  const named = copyCustom(r, id, '丁');
  assert.equal(named.preset.name, '丁');
  assert.throws(() => copyCustom(r, 'lightweight', '丁'), TypeError); // 重名
  // 内置只读：改名/更新抛错。
  assert.throws(() => renameCustom(r, 'full', 'x'), TypeError);
  assert.throws(() => updateCustom(r, 'full'), TypeError);
});

t('删除当前预设保留实际开关', () => {
  const r = createRegistry();
  const saved = saveCustomPreset(r, '临时');
  const id = saved.preset.id;
  applyPreset(r, id);
  r.set(MODULES.appearance, false); // 激活状态下手动调整
  const before = r.all();
  const result = deleteCustom(r, id);
  assert.equal(result.deleted, true);
  assert.equal(result.wasActive, true);
  assert.equal(result.switchesPreserved, true);
  assert.deepEqual(r.all(), before); // 实际开关保留
  assert.equal(r.getActivePresetId(), null);
  assert.equal(r.isModified(), false); // 记账清除后不再标记
  assert.equal(r.getCustomPreset(id), null);
  // 删除非激活自定义：同样保留开关。
  const saved2 = saveCustomPreset(r, '闲置');
  const before2 = r.all();
  const result2 = deleteCustom(r, saved2.preset.id);
  assert.equal(result2.wasActive, false);
  assert.equal(result2.switchesPreserved, true);
  assert.deepEqual(r.all(), before2);
  // 内置只读。
  assert.throws(() => deleteCustom(r, 'full'), TypeError);
  // 重复删除抛错（已不存在）。
  assert.throws(() => deleteCustom(r, id), TypeError);
});

t('预设仅保存模块开关', () => {
  const r = createRegistry();
  const saved = saveCustomPreset(r, '形状检查');
  assert.deepEqual(Object.keys(saved.preset).sort(), ['builtin', 'id', 'name', 'switches']);
  assert.deepEqual(Object.keys(saved.preset.switches).sort(), [...MODULE_IDS].sort());
  for (const id of MODULE_IDS) assert.equal(typeof saved.preset.switches[id], 'boolean');
  // 应用只改变开关，不携带模型/预设/归档/保留策略/删除保护等字段。
  const forbidden = ['model', 'agentPreset', 'archived', 'retainOnArchive', 'deleteProtection'];
  for (const key of forbidden) {
    assert.equal(saved.preset[key], undefined, `预设不应携带 ${key}`);
  }
  const before = r.all();
  applyPreset(r, 'skinOnly');
  const after = r.all();
  const changed = MODULE_IDS.filter(id => before[id] !== after[id]);
  assert.deepEqual(changed.sort(), [
    MODULES.mascot, MODULES.sidebar, MODULES.manager, MODULES.contextMenu, MODULES.multiWindow, MODULES.worktree,
  ].sort());
});

t('自定义预设重启后可用（序列化往返模拟）', () => {
  const a = createRegistry();
  const saved = saveCustomPreset(a, '我的预设');
  applyPreset(a, saved.preset.id);
  a.set(MODULES.mascot, false); // 手动调整（真实变化）-> 已修改
  assert.equal(a.isModified(), true);
  // 序列化 -> JSON 往返（模拟重启持久化）。
  const data = JSON.parse(JSON.stringify(a.serialize()));
  const b = createRegistry();
  b.restore(data);
  assert.deepEqual(b.all(), a.all());
  assert.deepEqual(b.listCustomPresets(), a.listCustomPresets());
  assert.equal(b.getActivePresetId(), saved.preset.id);
  assert.equal(b.isModified(), true); // 「已修改」状态恢复
  assert.equal(currentPresetState(b).name, '我的预设');
  // 重启后自定义预设可正常应用。
  const res = applyPreset(b, saved.preset.id);
  assert.equal(res.applied, true);
  assert.equal(b.isModified(), false);
  assert.equal(b.all()[MODULES.mascot], saved.preset.switches[MODULES.mascot]);
  // 重启后内置预设同样可用。
  applyPreset(b, 'full');
  assert.ok(MODULE_IDS.every(id => b.all()[id] === true));
  // 自定义预设按名称解析亦可用。
  const saved2 = saveCustomPreset(b, '重启二号');
  applyPreset(b, '重启二号');
  assert.equal(resolvePreset(b, saved2.preset.id).id, saved2.preset.id);
});
