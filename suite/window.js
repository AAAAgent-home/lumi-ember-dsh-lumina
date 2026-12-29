// 流眄 DSH 综合增强套件 · 多窗口协调模块（任务书 06）
// 纯状态机：消费普通窗口描述符，不依赖真实窗口；离线只能部分验证
// （真实独立窗口与完整工作区能力见 evidence/C.md，如实标注）。
//
// 约定：
// - 两个窗口共用同一授权后端，各自保存选中会话和草稿。
// - 验证同会话同步、断线重连、审批仅处理一次、关闭副窗不终止任务；
//   未具备合法审批权限时明确提示。
// - 轻量窗口组件：冷启动；只使用主窗时组件不运行；首次打开副窗才启动；
//   连续打开两个副窗分别移动/最小化/恢复/关闭；末个副窗关闭后释放组件；
//   重新打开可恢复连接。组件缺失/版本不匹配/启动失败时保留主窗口及会话
//   管理功能并给出修复入口。
// - 主窗不被抢切会话；切换布局不丢草稿；不重启执行中的任务。

const COMPONENT_VERSION = '0.1.0';
const EVENT_LOG_LIMIT = 200;

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function pickText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function coordinateWindows({ mainWindow, sideWindows = [] } = {}) {
  const listeners = new Set();
  const eventLog = [];
  const emit = (type, payload = {}) => {
    eventLog.push({ type, payload, index: eventLog.length });
    if (eventLog.length > EVENT_LOG_LIMIT) eventLog.shift();
    for (const listener of [...listeners]) {
      try { listener(type, payload); } catch { /* 监听器错误不中断协调 */ }
    }
  };

  const normalizeWindow = (raw, role, fallbackId) => {
    const source = raw && typeof raw === 'object' ? raw : {};
    return {
      id: pickText(source.id) || fallbackId,
      role,
      backend: pickText(source.backend),
      backendAuthorized: source.backendAuthorized !== false,
      permissions: source.permissions && typeof source.permissions === 'object' ? { ...source.permissions } : {},
      selectedSessionId: null,
      draft: '',
      layout: pickText(source.layout),
      minimized: false,
      position: source.position && typeof source.position === 'object' ? { ...source.position } : null,
    };
  };

  const main = normalizeWindow(mainWindow, 'main', 'main');
  const sides = (Array.isArray(sideWindows) ? sideWindows : []).map((w, i) => normalizeWindow(w, 'side', `side-${i + 1}`));

  // ---- 共用同一授权后端校验 ----
  const backendWarnings = [];
  const recheckBackend = () => {
    backendWarnings.length = 0;
    const all = [main, ...sides];
    const ids = new Set(all.map((w) => w.backend).filter(Boolean));
    sharedBackend = ids.size <= 1 && main.backend != null;
    if (!sharedBackend) backendWarnings.push('窗口未共用同一后端（或后端缺失）');
    for (const w of all) {
      if (!w.backendAuthorized) backendWarnings.push(`窗口 ${w.id} 使用未授权后端`);
    }
  };
  let sharedBackend = false;
  recheckBackend();

  // ---- 轻量窗口组件状态机 ----
  const componentDescriptor = main && mainWindow && typeof mainWindow.component === 'object' ? mainWindow.component : null;
  const requiredVersion = pickText(mainWindow && mainWindow.requiredComponentVersion) || COMPONENT_VERSION;
  const component = {
    status: 'idle',          // idle | running | released | missing | version-mismatch | failed
    version: COMPONENT_VERSION,
    requiredVersion,
    degraded: false,
    repairEntry: null,
    instances: 0,
    failure: null,
  };
  if (componentDescriptor && componentDescriptor.available === false) {
    component.status = 'missing';
    component.degraded = true;
    component.repairEntry = { available: true, kind: 'reinstall-component', label: '重新安装轻量窗口组件' };
  } else if (componentDescriptor && pickText(componentDescriptor.version) && componentDescriptor.version !== requiredVersion) {
    component.status = 'version-mismatch';
    component.failure = { expected: requiredVersion, actual: componentDescriptor.version };
    component.degraded = true;
    component.repairEntry = { available: true, kind: 'update-component', label: '升级轻量窗口组件' };
  }
  // ---- 任务（关闭副窗或切换布局不重启执行中的任务） ----
  const tasks = [];

  // ---- 审批 ----
  const pendingApprovals = new Map();
  const processedApprovals = new Map();

  let online = true;

  const findWindow = (id) => [main, ...sides].find((w) => w.id === id) || null;

  const getState = () => ({
    online,
    sharedBackend,
    backendWarnings: [...backendWarnings],
    component: clone(component),
    windows: [main, ...sides].map((w) => ({ ...w, permissions: { ...w.permissions } })),
    tasks: tasks.map((t) => ({ ...t })),
    approvals: {
      pending: [...pendingApprovals.values()].map((a) => ({ ...a })),
      processed: [...processedApprovals.values()].map((a) => ({ ...a })),
    },
  });

  const getEvents = () => eventLog.map((e) => ({ ...e }));
  const getTasks = () => tasks.map((t) => ({ ...t }));
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  // ---- 窗口管理 ----
  const openSideWindow = (descriptor = {}) => {
    const source = descriptor && typeof descriptor === 'object' ? descriptor : {};
    const id = pickText(source.id);
    if (id && findWindow(id)) {
      return { ok: false, reason: 'duplicate-window-id', id };
    }
    const win = normalizeWindow(source, 'side', `side-${sides.length + 1}`);
    sides.push(win);
    if (win.backend && main.backend && win.backend !== main.backend) {
      backendWarnings.push(`窗口 ${win.id} 后端与主窗不一致`);
    }
    recheckBackend();
    emit('window-opened', { id: win.id });

    // 组件按需启动：首次打开副窗才启动；释放后重新打开可恢复连接。
    if (component.status === 'running') {
      component.instances = sides.length;
    } else if (component.status === 'idle' || component.status === 'released') {
      const wasReleased = component.status === 'released';
      component.status = 'running';
      component.instances = sides.length;
      emit(wasReleased ? 'component-restarted' : 'component-started', { version: component.version });
      if (wasReleased) emit('reconnected', { reason: 'component-restarted' });
    } else {
      // missing / version-mismatch / failed：降级打开，主窗功能保留。
      component.degraded = true;
      emit('component-unavailable', { status: component.status });
    }
    return { ok: true, id: win.id };
  };

  const closeSideWindow = (id) => {
    const index = sides.findIndex((w) => w.id === id);
    if (index === -1) return { ok: false, reason: 'unknown-window', id };
    const [win] = sides.splice(index, 1);
    emit('window-closed', { id });
    // 关闭副窗不终止任务：其名下运行中的任务继续。
    for (const task of tasks) {
      if (task.ownerWindowId === id && task.running) {
        task.continuedAfterOwnerClosed = true;
        emit('task-continued', { id: task.id, ownerWindowId: id });
      }
    }
    // 末个副窗关闭后释放组件。
    if (sides.length === 0 && component.status === 'running') {
      component.status = 'released';
      component.instances = 0;
      emit('component-released', {});
    }
    return { ok: true, id: win.id };
  };

  const moveSideWindow = (id, position) => {
    const w = findWindow(id);
    if (!w) return { ok: false, reason: 'unknown-window', id };
    w.position = position && typeof position === 'object' ? { ...position } : null;
    emit('window-moved', { id, position: w.position ? { ...w.position } : null });
    return { ok: true, id, position: w.position ? { ...w.position } : null };
  };

  const minimizeSideWindow = (id) => {
    const w = findWindow(id);
    if (!w) return { ok: false, reason: 'unknown-window', id };
    w.minimized = true;
    emit('window-minimized', { id });
    return { ok: true, id };
  };

  const restoreSideWindow = (id) => {
    const w = findWindow(id);
    if (!w) return { ok: false, reason: 'unknown-window', id };
    w.minimized = false;
    emit('window-restored', { id });
    return { ok: true, id };
  };

  // ---- 会话与草稿：各窗口独立保存；主窗不被抢切 ----
  const selectSession = (windowId, sessionId) => {
    const w = findWindow(windowId);
    if (!w) return { ok: false, reason: 'unknown-window', windowId, prompt: `未知窗口 ${windowId}` };
    w.selectedSessionId = sessionId;
    emit('session-selected', { windowId, sessionId });
    // 同会话同步：其他窗口也选中同一会话时发出同步事件。
    const others = [main, ...sides].filter((x) => x !== w && x.selectedSessionId === sessionId);
    if (others.length > 0) {
      emit('session-synced', { sessionId, windowIds: [w.id, ...others.map((o) => o.id)] });
    }
    return { ok: true, windowId, sessionId };
  };

  const setDraft = (windowId, text) => {
    const w = findWindow(windowId);
    if (!w) return { ok: false, reason: 'unknown-window', windowId };
    w.draft = typeof text === 'string' ? text : '';
    emit('draft-changed', { windowId, draft: w.draft });
    return { ok: true, windowId };
  };

  const getDraft = (windowId) => {
    const w = findWindow(windowId);
    return w ? w.draft : null;
  };

  // ---- 审批：仅处理一次；无权限明确提示 ----
  const hasApprovalPermission = (windowId) => {
    const w = findWindow(windowId);
    return w ? w.permissions.approval === true : false;
  };

  const requestApproval = ({ approvalId, windowId } = {}) => {
    if (!approvalId) return { ok: false, reason: 'missing-approval-id' };
    if (windowId && !findWindow(windowId)) {
      return { ok: false, reason: 'unknown-window', windowId, prompt: `未知窗口 ${windowId}` };
    }
    if (pendingApprovals.has(approvalId) || processedApprovals.has(approvalId)) {
      return { ok: false, reason: 'duplicate-request', approvalId };
    }
    pendingApprovals.set(approvalId, { approvalId, windowId: windowId || null, requestedWhileOffline: !online });
    emit('approval-requested', { approvalId, windowId: windowId || null });
    return { ok: true, approvalId };
  };

  const submitApproval = ({ approvalId, windowId, decision } = {}) => {
    const w = windowId ? findWindow(windowId) : null;
    if (windowId && !w) {
      return { ok: false, reason: 'unknown-window', windowId, prompt: `未知窗口 ${windowId}` };
    }
    const entry = pendingApprovals.get(approvalId);
    if (!entry) {
      if (processedApprovals.has(approvalId)) {
        emit('approval-duplicate', { approvalId });
        return {
          ok: false,
          reason: 'already-processed',
          approvalId,
          prompt: `审批 ${approvalId} 已处理，仅处理一次，本次提交被忽略`,
        };
      }
      return { ok: false, reason: 'unknown-approval', approvalId: approvalId || null };
    }
    // 未具备合法审批权限：明确提示。
    if (w && w.permissions.approval !== true) {
      emit('approval-no-permission', { approvalId, windowId });
      return {
        ok: false,
        reason: 'no-permission',
        approvalId,
        prompt: `窗口 ${w.id} 未具备合法审批权限，审批未处理`,
      };
    }
    if (!online) {
      emit('approval-offline', { approvalId });
      return {
        ok: false,
        reason: 'disconnected',
        approvalId,
        prompt: `连接断开，审批 ${approvalId} 未处理，重连后可提交`,
      };
    }
    processedApprovals.set(approvalId, {
      approvalId,
      windowId: entry.windowId,
      decision: decision === undefined ? null : decision,
      submittedBy: windowId || null,
    });
    pendingApprovals.delete(approvalId);
    emit('approval-processed', { approvalId, decision: decision === undefined ? null : decision });
    return { ok: true, approvalId, decision: decision === undefined ? null : decision };
  };

  // ---- 连接：断线重连；重连不重启执行中的任务 ----
  const simulateDisconnect = (reason) => {
    online = false;
    emit('disconnected', { reason: reason || null });
    return getState();
  };

  const simulateReconnect = () => {
    online = true;
    emit('reconnected', {});
    return getState();
  };

  // ---- 轻量窗口组件故障模拟与修复入口 ----
  const simulateComponentFailure = ({ kind, version, message } = {}) => {
    if (kind === 'missing') {
      component.status = 'missing';
      component.degraded = true;
      component.repairEntry = { available: true, kind: 'reinstall-component', label: '重新安装轻量窗口组件' };
      emit('component-missing', {});
      return getState();
    }
    if (kind === 'version-mismatch') {
      component.status = 'version-mismatch';
      component.failure = { expected: component.requiredVersion, actual: pickText(version) };
      component.degraded = true;
      component.repairEntry = { available: true, kind: 'update-component', label: '升级轻量窗口组件' };
      emit('component-version-mismatch', { expected: component.requiredVersion, actual: pickText(version) });
      return getState();
    }
    if (kind === 'startup-failed') {
      component.status = 'failed';
      component.failure = { message: message || '启动失败' };
      component.degraded = true;
      component.repairEntry = { available: true, kind: 'retry-start', label: '重试启动组件' };
      emit('component-failed', { message: message || '启动失败' });
      return getState();
    }
    return { ok: false, reason: 'unknown-kind', kind: kind || null };
  };

  const repairComponent = () => {
    if (!component.repairEntry) return { ok: false, reason: 'no-repair-entry' };
    component.status = sides.length > 0 ? 'running' : 'idle';
    component.instances = sides.length > 0 ? sides.length : 0;
    component.degraded = false;
    component.repairEntry = null;
    component.failure = null;
    emit('component-repaired', { status: component.status });
    return { ok: true, status: component.status };
  };

  // ---- 主窗布局：切换不丢草稿、不重启执行中的任务 ----
  const switchLayout = (layoutId) => {
    main.layout = pickText(layoutId);
    emit('layout-changed', { layoutId: main.layout });
    return { ok: true, layoutId: main.layout };
  };

  // ---- 任务登记 ----
  const registerTask = (task = {}) => {
    if (!task.id) return { ok: false, reason: 'missing-id' };
    const record = {
      id: task.id,
      ownerWindowId: pickText(task.ownerWindowId) || main.id,
      running: task.running !== false,
      startedAt: Number.isFinite(task.startedAt) ? task.startedAt : Date.now(),
      restarts: 0,
      continuedAfterOwnerClosed: false,
    };
    tasks.push(record);
    emit('task-registered', { id: record.id, running: record.running, ownerWindowId: record.ownerWindowId });
    return { ok: true, id: record.id, startedAt: record.startedAt };
  };

  return {
    getState,
    getEvents,
    getTasks,
    subscribe,
    openSideWindow,
    closeSideWindow,
    moveSideWindow,
    minimizeSideWindow,
    restoreSideWindow,
    selectSession,
    setDraft,
    getDraft,
    hasApprovalPermission,
    requestApproval,
    submitApproval,
    simulateDisconnect,
    simulateReconnect,
    simulateComponentFailure,
    repairComponent,
    switchLayout,
    registerTask,
  };
}
