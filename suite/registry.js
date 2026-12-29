// 流眄 DSH 综合增强套件 · 模块开关注册表（子代理 B）
// 任务书「模块开关与预设」：统一安装，独立启停。
// 纯函数 / 普通数据，主机无关：既可用合成夹具离线测试，
// 集成时由宿主适配层把开关映射到真实 DSH 设置服务。
//
// 规则（任务书）：
// - 关闭外观或桌宠后仍可管理会话（manager 无依赖）。
// - 切回原生侧栏仍可用增强右键（contextMenu 无依赖）。
// - 关闭某模块只撤回它提供的功能，保留原生操作、用户数据和其他模块。
// - set 幂等：同值重复设置不触发通知，无重复菜单、无残留监听。
// - 若某操作依赖关闭的模块，requireModule 给出启用入口。

import { MODULES, MODULE_IDS, SUITE_VERSION } from './model.js';

// 模块定义。dependsOn：本模块生效所需的开关（入口/能力依赖）。
// canOperateAlone：其余模块全部关闭时本模块仍可独立工作。
// multiWindow 的副窗入口由右键菜单提供（任务书 06「右键打开选中的会话」），
// 故依赖 contextMenu；其余模块彼此独立。
const DEFINITION_LIST = [
  { id: MODULES.appearance, label: '外观（琥珀皮肤）', dependsOn: [], canOperateAlone: true },
  { id: MODULES.mascot, label: '桌宠', dependsOn: [], canOperateAlone: true },
  { id: MODULES.sidebar, label: '增强侧栏', dependsOn: [], canOperateAlone: true },
  { id: MODULES.manager, label: '会话管理器', dependsOn: [], canOperateAlone: true },
  { id: MODULES.contextMenu, label: '右键增强', dependsOn: [], canOperateAlone: true },
  { id: MODULES.multiWindow, label: '多窗口', dependsOn: [MODULES.contextMenu], canOperateAlone: false },
  { id: MODULES.worktree, label: 'Git 工作树', dependsOn: [], canOperateAlone: true },
];

const DEFINITIONS = Object.freeze(DEFINITION_LIST.map(d => Object.freeze({ ...d, dependsOn: Object.freeze([...d.dependsOn]) })));

export const MODULE_DEFINITIONS = DEFINITIONS;

function defById(id) {
  return DEFINITIONS.find(d => d.id === id) || null;
}

function normalizeSwitches(input) {
  const out = {};
  for (const id of MODULE_IDS) {
    out[id] = input && typeof input === 'object' ? input[id] === true : true;
  }
  return out;
}

// 创建注册表实例。
// options.initial：各模块初始开关（缺省全开，对应「统一安装」；预设随后调整）。
// options.presets：初始自定义预设 [{id?, name, switches}]（重启恢复用）。
// options.activePresetId / options.baseline：激活预设记账（「已修改」标记用）。
export function createRegistry(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const states = new Map();
  const listeners = new Set();
  const customPresets = new Map();
  let activePresetId = null;
  let baseline = null;

  for (const def of DEFINITIONS) {
    const v = opts.initial ? opts.initial[def.id] : undefined;
    states.set(def.id, typeof v === 'boolean' ? v : true);
  }

  const snapshot = () => Object.fromEntries(DEFINITIONS.map(d => [d.id, states.get(d.id)]));

  const findPresetByName = (name) => {
    for (const p of customPresets.values()) if (p.name === name) return p;
    return null;
  };

  const nextCustomId = () => {
    let k = 1;
    while (customPresets.has(`custom-${k}`)) k++;
    return `custom-${k}`;
  };

  const clonePresets = () => [...customPresets.values()].map(p => ({
    id: p.id, name: p.name, builtin: false, switches: { ...p.switches },
  }));

  // 初始自定义预设。
  for (const p of Array.isArray(opts.presets) ? opts.presets : []) {
    if (!p || typeof p !== 'object') continue;
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name) continue;
    const switches = normalizeSwitches(p.switches);
    const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : nextCustomId();
    if (!customPresets.has(id)) customPresets.set(id, { id, name, switches });
  }

  if (typeof opts.activePresetId === 'string' && opts.activePresetId.trim()) {
    activePresetId = opts.activePresetId.trim();
  }
  baseline = opts.baseline && typeof opts.baseline === 'object'
    ? normalizeSwitches(opts.baseline)
    : snapshot();

  const notify = (event) => {
    for (const listener of [...listeners]) listener(event);
  };

  function get(id) {
    if (!defById(id)) throw new TypeError(`unknown module id: ${String(id)}`);
    return states.get(id);
  }

  // 幂等：同值重复设置返回 false 且不通知（无重复菜单、无残留监听）。
  function set(id, value) {
    if (!defById(id)) throw new TypeError(`unknown module id: ${String(id)}`);
    if (typeof value !== 'boolean') throw new TypeError(`module "${id}" value must be boolean`);
    const changed = states.get(id) !== value;
    if (changed) {
      states.set(id, value);
      notify({ id, value, changed: true });
    }
    return changed;
  }

  function toggle(id) {
    if (!defById(id)) throw new TypeError(`unknown module id: ${String(id)}`);
    const next = !states.get(id);
    set(id, next);
    return next;
  }

  function all() {
    return snapshot();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function');
    // Set 去重：同一函数重复订阅只登记一次，退订幂等。
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  // 操作依赖检查。模块关闭或其依赖关闭时返回启用入口，供宿主渲染「去开启」入口。
  function requireModule(id) {
    if (!defById(id)) throw new TypeError(`unknown module id: ${String(id)}`);
    const def = defById(id);
    if (states.get(id)) {
      const missing = def.dependsOn.filter(dep => !states.get(dep));
      if (missing.length === 0) {
        return { ok: true, moduleId: id, label: def.label };
      }
      return {
        ok: false,
        moduleId: id,
        label: def.label,
        reason: 'dependency-off',
        missingDependencies: missing.map(dep => ({ id: dep, label: defById(dep).label })),
        enable: missing.map(dep => enableEntry(defById(dep))),
      };
    }
    return { ok: false, moduleId: id, label: def.label, reason: 'module-off', enable: [enableEntry(def)] };
  }

  // ---- 激活预设记账（presets.js 使用；「已修改」由当前开关与基线差异派生）----

  function getActivePresetId() {
    return activePresetId;
  }

  function isModified() {
    if (activePresetId == null) return false;
    return MODULE_IDS.some(id => states.get(id) !== baseline[id]);
  }

  function setActivePresetState({ presetId = null, baseline: bl = null } = {}) {
    activePresetId = typeof presetId === 'string' && presetId.trim() ? presetId.trim() : null;
    baseline = bl && typeof bl === 'object' ? normalizeSwitches(bl) : snapshot();
  }

  // ---- 自定义预设存储（语义由 presets.js 管理，此处只做存取）----

  function listCustomPresets() {
    return clonePresets();
  }

  function getCustomPreset(id) {
    const p = customPresets.get(id);
    return p ? { id: p.id, name: p.name, builtin: false, switches: { ...p.switches } } : null;
  }

  function addCustomPreset({ name, switches } = {}) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) throw new TypeError('preset name must be a non-empty string');
    if (findPresetByName(trimmed)) throw new TypeError(`preset name already exists: ${trimmed}`);
    const id = nextCustomId();
    customPresets.set(id, { id, name: trimmed, switches: normalizeSwitches(switches) });
    return { id, name: trimmed, builtin: false, switches: { ...customPresets.get(id).switches } };
  }

  function renameCustomPreset(id, name) {
    const p = customPresets.get(id);
    if (!p) throw new TypeError(`custom preset not found: ${String(id)}`);
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) throw new TypeError('preset name must be a non-empty string');
    const existing = findPresetByName(trimmed);
    if (existing && existing.id !== id) throw new TypeError(`preset name already exists: ${trimmed}`);
    p.name = trimmed;
    return { id: p.id, name: p.name, builtin: false, switches: { ...p.switches } };
  }

  function updateCustomPreset(id, switches) {
    const p = customPresets.get(id);
    if (!p) throw new TypeError(`custom preset not found: ${String(id)}`);
    p.switches = normalizeSwitches(switches);
    return { id: p.id, name: p.name, builtin: false, switches: { ...p.switches } };
  }

  function deleteCustomPreset(id) {
    if (!customPresets.has(id)) return false;
    customPresets.delete(id);
    // 删除当前激活的自定义预设：保留实际开关，只清除激活记账。
    if (activePresetId === id) {
      activePresetId = null;
      baseline = snapshot();
    }
    return true;
  }

  // 序列化：开关 + 自定义预设 + 激活记账，供重启恢复与跨窗同步。
  function serialize() {
    return {
      suiteVersion: SUITE_VERSION,
      switches: snapshot(),
      activePresetId,
      baseline: { ...baseline },
      presets: clonePresets(),
    };
  }

  // 从序列化数据恢复。宽容：未知键忽略，缺失键保留当前值。
  function restore(data) {
    if (!data || typeof data !== 'object') throw new TypeError('restore data must be an object');
    if (data.switches && typeof data.switches === 'object') {
      for (const id of MODULE_IDS) {
        const v = data.switches[id];
        if (typeof v === 'boolean') states.set(id, v);
      }
    }
    if (Array.isArray(data.presets)) {
      customPresets.clear();
      for (const p of data.presets) {
        if (!p || typeof p !== 'object') continue;
        const name = typeof p.name === 'string' ? p.name.trim() : '';
        if (!name) continue;
        const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : nextCustomId();
        const switches = normalizeSwitches(p.switches);
        if (!customPresets.has(id)) customPresets.set(id, { id, name, switches });
      }
    }
    if ('activePresetId' in data) {
      activePresetId = typeof data.activePresetId === 'string' && data.activePresetId.trim()
        ? data.activePresetId.trim()
        : null;
    }
    if ('baseline' in data && data.baseline && typeof data.baseline === 'object') {
      baseline = normalizeSwitches(data.baseline);
    }
    return snapshot();
  }

  return {
    get,
    set,
    toggle,
    all,
    definitions: DEFINITIONS,
    subscribe,
    requireModule,
    getActivePresetId,
    isModified,
    setActivePresetState,
    listCustomPresets,
    getCustomPreset,
    addCustomPreset,
    renameCustomPreset,
    updateCustomPreset,
    deleteCustomPreset,
    serialize,
    restore,
  };
}

// 设置页菜单条目：仅列已开启模块，按定义顺序，天然去重。
export function moduleMenuEntries(registry) {
  return registry.definitions
    .filter(d => registry.get(d.id) === true)
    .map(d => ({ moduleId: d.id, label: d.label }));
}

// enableEntry 供 requireModule 使用（定义于函数外以便复用）。
function enableEntry(def) {
  return {
    moduleId: def.id,
    label: def.label,
    instruction: `打开 DSH 设置 → 模块开关，启用「${def.label}」`,
  };
}
