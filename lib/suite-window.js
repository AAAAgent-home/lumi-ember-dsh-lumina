// Private WinForms views never receive an address or authentication material.
// Only the authenticated local Desktop client owns the generated Remote API.
function createLuminaWindows(ctx, api) {
  const active = new Map(), tickets = new WeakSet(), sent = new Set();
  let disposed = false, repair = null;

  function showRepair(error) {
    if (disposed || !['windows/missing','windows/version','windows/policy','windows/launch','windows/timeout'].includes(error?.code)) return;
    repair?.remove();
    const box = document.createElement('dialog');
    repair = box;
    box.className = 'lm-dialog';
    box.dataset.lmWindowRepair = '';
    box.setAttribute('aria-label','修复独立窗口');
    const append = (parent,tag,cls,text) => {
      const el=document.createElement(tag); el.className=cls;
      if (text) el.textContent=text;
      parent.append(el); return el;
    };
    const head=append(box,'header','lm-dialog-head');
    append(head,'h2','','独立窗口暂时不可用');
    append(head,'p','',error.message);
    const body=append(box,'div','lm-dialog-body');
    append(body,'p','',error.code==='windows/policy'
      ? '请保留 Windows 现有执行策略。可联系管理员核对受信任的发行包，或暂时只使用主窗。'
      : '请核对安装包中的 suite/dsh-window.ps1 与当前插件版本。修复后重新打开副窗即可。');
    const actions=append(box,'footer','lm-dialog-actions');
    const dismiss=append(actions,'button','lm-control','继续使用主窗');
    const settings=append(actions,'button','lm-control lm-submit','打开多窗口设置');
    dismiss.onclick=()=>box.close();
    settings.onclick=()=>{box.close();api.openSettings({feature:'multiWindow'});};
    box.onclose=()=>{box.remove();if(repair===box)repair=null;};
    document.body.append(box);
    box.showModal();
  }

  function requireDesktop() {
    if (window !== window.top || location.protocol !== 'dsh-app:' || location.hostname !== 'app' ||
        window.dshDesktop?.protocolVersion !== 1 || !window.dshDesktop?.fileActions) {
      throw Error('独立窗口仅支持本机 Windows 版 DSH Desktop，请在桌面应用中重试。');
    }
  }
  // Capture once on the explicit menu click, before an optional async fork.
  function intent() {
    requireDesktop();
    if (disposed || navigator.userActivation?.isActive !== true) throw Error('请在会话菜单中点击“在新窗口中打开”。');
    const ticket = Object.freeze({ until:Date.now() + 120000 });
    tickets.add(ticket);
    return ticket;
  }
  async function perform(command) {
    const { kind, id, requestId } = command;
    const ack = { requestId, ok:false };
    if (!requestId || !id || sent.has(requestId) || disposed) return ack;
    sent.add(requestId);
    if (sent.size > 512) sent.delete(sent.values().next().value);
    try {
      requireDesktop();
      if (kind === 'main') {
        await api.openSession(id);
        window.focus();
        ack.ok = true;
      } else if (kind === 'send' && typeof command.text === 'string' && command.text.trim() && command.text.length <= 12000) {
        const sessions = ctx.get('sessions');
        if (!sessions?.retain) { ack.reason='windows/client-sessions-unavailable'; return ack; }
        const signal = AbortSignal.timeout(15000);
        const ref = sessions.retain(id,{source:'controllerOperation',signal});
        try {
          const binding = await ref.ready;
          if (binding.sessionId !== id) { ack.reason='windows/session-mismatch'; return ack; }
          const result = await binding.session.prompt([{type:'text',text:command.text}], 'queue',signal,requestId);
          ack.ok = result?.ok === true && result.value?.accepted === true;
          if(!ack.ok) ack.reason=result?.error?.code || 'windows/receipt';
        } finally { ref.release(); }
      } else if (kind === 'create' && command.projectId) {
        const sessions = ctx.get('sessions');
        if (!sessions?.create) throw Error('宿主会话创建接口不可用');
        // ISessions.create returns a SessionId. The lower-level generated
        // remote returns a result envelope instead.
        const sessionId = await sessions.create({ workspaceId:command.projectId });
        if (typeof sessionId === 'string' && sessionId) {
          ack.ok = true;
          ack.sessionId = sessionId;
        } else ack.reason='windows/create';
      }
    } catch (e) {
      ack.reason=e?.code || e?.name || 'windows/transport';
      // No retry of a write after a lost response. The Host may already have
      // accepted it. The native draft remains intact until a positive receipt.
    }
    if (typeof ack.reason !== 'string' || !/^[a-z0-9_/-]{1,70}$/i.test(ack.reason)) delete ack.reason;
    if (!ack.ok && !disposed) api.report('副窗操作未确认，请在主窗核对会话状态后再试。');
    return ack;
  }
  async function poll(view) {
    if (disposed || !active.has(view.key)) return;
    let delay = 620;
    try {
      const result = await api.call('windowSync', { key:view.key, ack:view.ack },
        AbortSignal.any([view.controller.signal, AbortSignal.timeout(6500)]));
      view.last = Date.now(); view.ack = undefined;
      if (result?.closed || disposed) {
        active.delete(view.key);
        return;
      }
      if (result?.command) {
        view.ack = await perform(result.command);
        delay = 0;
      }
    } catch {
      if (Date.now()-view.last > 95000) {
        active.delete(view.key);
        if (!disposed) api.report('副窗连接已超时。请检查主窗连接后重新打开。');
        return;
      }
      delay = 1250;
    }
    if (!disposed && active.has(view.key)) view.timer = setTimeout(() => poll(view), delay);
  }
  async function open(id, ticket=intent()) {
    requireDesktop();
    if (disposed || !tickets.delete(ticket) || Date.now() > ticket.until) throw Error('打开窗口请求已过期，请重新点击。');
    let result;
    try { result = await api.call('windowOpen',{ id }); }
    catch (error) { showRepair(error); throw error; }
    if (disposed) return;
    if (!result?.key || result.sessionId !== id) throw Error('独立窗口未确认目标会话，请检查插件版本。');
    const view = { key:result.key, controller:new AbortController(), last:Date.now() };
    active.set(view.key,view);
    void poll(view);
    return { sessionId:id };
  }
  function dispose() {
    disposed = true;
    repair?.remove(); repair=null;
    for (const view of active.values()) { clearTimeout(view.timer); view.controller.abort(); }
    active.clear(); sent.clear();
  }
  return { intent, open, dispose };
}

