// 流眄 DSH 综合增强套件 · 功能预设（子代理 B）
// 任务书「模块开关与预设」：
// - 内置预设只读；应用前展示开关差异；手动调整后标为「已修改」，保存前不覆盖原组合。
// - 删除当前预设保留实际开关。
// - 功能预设仅保存模块开关，不改变模型、Agent 预设、归档状态、工作树保留策略或删除保护。
// 纯函数：消费注册表实例（registry.js），不接触会话数据。

import { MODULE_IDS } from './model.js';

function allOn() {
  return Object.fromEntries(MODULE_IDS.map(id => [id, true]));
}

function only(...onIds) {
  return Object.fromEntries(MODULE_IDS.map(id => [id, onIds.includes(id)]));
}

const BUILTIN_LIST = [
  { id: 'full', name: '完整流眄', switches: allOn() },
  { id: 'nativePlus', name: '原生外观＋功能增强', switches: only('sidebar', 'manager', 'contextMenu', 'multiWindow', 'worktree') },
  { id: 'skinOnly', name: '仅皮肤', switches: only('appearance') },
  { id: 'lightweight', name: '轻量管理', switches: only('manager', 'contextMenu') },
];

// 内置预设：深度冻结，只读。
export const BUILTIN_PRESETS = Object.freeze(Object.fromEntries(
  BUILTIN_LIST.map(p => [p.id, Object.freeze({
    id: p.id,
    name: p.name,
    builtin: true,
    switches: Object.freeze({ ...p.switches }),
  })])
));

function builtinList() {
  return Object.values(BUILTIN_PRESETS);
}

function assertNotBuiltinName(name) {
  const clash = builtinList().find(p => p.name === name);
  if (clash) throw new TypeError(`preset name reserved by builtin: ${name}`);
}

function assertSwitches(switches) {
  if (!switches || typeof switches !== 'object') throw new TypeError('preset switches must be an object');
  for (const id of MODULE_IDS) {
    if (typeof switches[id] !== 'boolean') {
      throw new TypeError(`preset switches missing boolean value for module "${id}"`);
    }
  }
}

// 解析预设：内置 id/name 或自定义 id/name。
export function resolvePreset(registry, presetId) {
  const key = typeof presetId === 'string' ? presetId.trim() : '';
  if (!key) throw new TypeError('presetId must be a non-empty string');
  const builtin = builtinList().find(p => p.id === key || p.name === key);
  if (builtin) return builtin;
  const custom = registry.getCustomPreset(key)
    || registry.listCustomPresets().find(p => p.name === key);
  if (custom) return custom;
  throw new TypeError(`preset not found: ${key}`);
}

// 全部预设（内置 + 自定义），供设置页列出。
export function listPresets(registry) {
  return [
    ...builtinList().map(p => ({ id: p.id, name: p.name, builtin: true, switches: { ...p.switches } })),
    ...registry.listCustomPresets(),
  ];
}

// 应用前展示开关差异：当前开关与预设开关的逐项对比。
export function diffPreset(registry, presetId) {
  const preset = resolvePreset(registry, presetId);
  assertSwitches(preset.switches);
  const current = registry.all();
  const labelOf = (id) => {
    const def = registry.definitions.find(d => d.id === id);
    return def ? def.label : id;
  };
  const changes = MODULE_IDS
    .filter(id => current[id] !== preset.switches[id])
    .map(id => ({ id, label: labelOf(id), from: current[id], to: preset.switches[id] }));
  return {
    presetId: preset.id,
    name: preset.name,
    builtin: preset.builtin === true,
    switches: { ...preset.switches },
    changes,
  };
}

// 应用预设：逐项写入开关并同步激活记账（基线 = 预设开关，清除「已修改」）。
export function applyPreset(registry, presetId) {
  const diff = diffPreset(registry, presetId);
  for (const id of MODULE_IDS) registry.set(id, diff.switches[id]);
  registry.setActivePresetState({ presetId: diff.presetId, baseline: { ...diff.switches } });
  return { applied: true, presetId: diff.presetId, name: diff.name, builtin: diff.builtin, changes: diff.changes };
}

// 当前激活预设状态（「已修改」标记）。
export function currentPresetState(registry) {
  const id = registry.getActivePresetId();
  if (!id) return { presetId: null, name: null, builtin: false, modified: false, missing: false };
  const preset = builtinList().find(p => p.id === id) || registry.getCustomPreset(id);
  return {
    presetId: id,
    name: preset ? preset.name : null,
    builtin: preset ? preset.builtin === true : false,
    modified: registry.isModified(),
    missing: !preset,
  };
}

// 把当前开关另存为自定义预设（另存语义：不改动激活预设的原组合）。
export function saveCustomPreset(registry, name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) throw new TypeError('preset name must be a non-empty string');
  assertNotBuiltinName(trimmed);
  const preset = registry.addCustomPreset({ name: trimmed, switches: registry.all() });
  return { saved: true, preset };
}

// 自定义预设改名（内置只读）。
export function renameCustom(registry, presetId, newName) {
  const preset = resolvePreset(registry, presetId);
  if (preset.builtin) throw new TypeError(`builtin preset is read-only: ${preset.id}`);
  const trimmed = typeof newName === 'string' ? newName.trim() : '';
  if (!trimmed) throw new TypeError('preset name must be a non-empty string');
  assertNotBuiltinName(trimmed);
  return { preset: registry.renameCustomPreset(preset.id, trimmed) };
}

// 用当前开关覆盖指定自定义预设；若为当前激活预设，同步基线清除「已修改」。
export function updateCustom(registry, presetId) {
  const preset = resolvePreset(registry, presetId);
  if (preset.builtin) throw new TypeError(`builtin preset is read-only: ${preset.id}`);
  const updated = registry.updateCustomPreset(preset.id, registry.all());
  const isActive = registry.getActivePresetId() === preset.id;
  if (isActive) {
    registry.setActivePresetState({ presetId: preset.id, baseline: { ...registry.all() } });
  }
  return { updated: true, preset: updated, active: isActive };
}

// 复制预设为新的自定义预设（源可为内置或自定义；内置本身保持只读）。
export function copyCustom(registry, presetId, newName) {
  const preset = resolvePreset(registry, presetId);
  assertSwitches(preset.switches);
  const trimmed = typeof newName === 'string' && newName.trim() ? newName.trim() : `${preset.name}（副本）`;
  assertNotBuiltinName(trimmed);
  const copy = registry.addCustomPreset({ name: trimmed, switches: preset.switches });
  return { copied: true, preset: copy, sourceId: preset.id };
}

// 删除自定义预设（内置只读）。删除当前激活预设时保留实际开关，只清除激活记账。
export function deleteCustom(registry, presetId) {
  const preset = resolvePreset(registry, presetId);
  if (preset.builtin) throw new TypeError(`builtin preset is read-only: ${preset.id}`);
  const wasActive = registry.getActivePresetId() === preset.id;
  const switchesBefore = registry.all();
  const deleted = registry.deleteCustomPreset(preset.id);
  const switchesAfter = registry.all();
  const switchesPreserved = MODULE_IDS.every(id => switchesBefore[id] === switchesAfter[id]);
  return { deleted, presetId: preset.id, wasActive, switchesPreserved };
}
