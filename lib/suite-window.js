// Private workspace and compact views never receive an address or authentication material.
// Only the authenticated local Desktop client owns the generated Remote API.
function createLuminaWindows(ctx, api) {
  const active = new Map(), tickets = new WeakSet(), sent = new Set();
  let disposed = false, repair = null, hub, hubRevision=-1, launching=0;
  function onDesktop(){
    try{requireDesktop();return true;}catch{return false;}
  }
  // A separate gesture can open a second window while the first WebView
  // starts. The owner atomically reserves a slot before any asynchronous work.
  async function newWindow(){
    return open(null,intent(),'workspace');
  }
  function currentSession(){
    const state=ctx.get?.('sessions')?.list?.getSnapshot?.();
    const active=Object.values(state?.byId||{}).filter(row=>row?.retainedBy?.mainView>0);
    if(active.length!==1)return null;
    return active[0].id||null;
  }
  async function compactWindow(){
    const id=currentSession();
    if(!id)throw Error('请先在主窗打开一条会话，再选择轻量窗口。');
    return open(id,intent(),'compact');
  }
  function showHub(){
    if(!onDesktop()){api.report('窗口管理可在 Windows 版 DSH Desktop 使用。');return;}
    if(disposed)return;
    if(!canOpen()&&!active.size){api.openSettings({feature:'multiWindow'});return;}
    hub??=createLuminaWindowHub({
      canCreate:()=>canOpen()&&launching<6,create:newWindow,
      compact:compactWindow,hasSession:()=>!!currentSession(),
      send:async(action,target)=>{
        requireDesktop();
        if(disposed)throw Error('请重新打开窗口管理。');
        if(action!=='refresh' && navigator.userActivation?.isActive!==true)throw Error('请再次点击窗口管理操作。');
        const owner=active.values().next().value;
        if(!owner){
          if(action!=='refresh')throw Error('独立窗口已关闭。');
          return {type:'windows',items:[],version:hubRevision,current:null};
        }
        const out=await api.call('windowManage',{key:owner.key,action,target});
        if(out?.version>hubRevision)hubRevision=out.version;
        return out;
      }
    });
    hub.show();
  }

  function showRepair(error, id, mode) {
    if (disposed || typeof document==='undefined' || error?.name==='AbortError') return;
    const code=/^windows\/[a-z-]+$/.test(error?.code)?error.code:
      error?.code==='module/disabled'?'module/disabled':'windows/connection';
    if(code==='windows/limit'){
      showHub();
      hub?.tell('最多同时打开六个独立窗口。请先关闭一个，再重新打开。');
      return;
    }
    const hints={
      'windows/policy':'请保留现有 Windows 执行策略。联系管理员核对组件的可信来源后重试。',
      'windows/desktop':'请在本机 DSH Desktop 中重试。浏览器或远程连接无法创建本地窗口。',
      'windows/platform':'当前组件支持 Windows x64 版 DSH Desktop。',
      'windows/closed':'窗口在启动完成前已关闭。确认没有待启动的窗口后再试。',
      'windows/busy':'请等待主窗操作结束，再手动重试。',
      'windows/session':'请在主窗选择一条可用的普通会话后再试。',
      'windows/connection':'请先在窗口管理中核对是否已打开。确认主窗连接恢复后，可手动重试。',
      'module/disabled':'请在流眄设置中开启多窗口，再重新打开。',
    };
    const fallback=mode==='workspace'
      ? '请核对 WebView2 运行时和流眄安装包。已有会话也可以用轻量窗口打开。'
      : '请核对安装包中的轻量窗口组件，修复后重新打开。';
    hub?.hide();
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
    append(head,'p','',code==='windows/connection'?'主窗没有收到完整的开窗回执。':String(error.message));
    box.dataset.reason=code;
    const body=append(box,'div','lm-dialog-body');
    append(body,'p','',hints[code]||fallback);
    append(body,'code','lm-window-code',code);
    const actions=append(box,'footer','lm-dialog-actions');
    const dismiss=append(actions,'button','lm-control','继续使用主窗');
    const repairable=!['windows/platform','windows/desktop','windows/policy','module/disabled','windows/session'].includes(code);
    if(mode==='workspace' && id && repairable){
      const lite=append(actions,'button','lm-control','本次使用轻量窗口');
      lite.onclick=()=>{
        box.close();
        if(!canOpen()){api.openSettings({feature:'multiWindow'});return;}
        void open(id,undefined,'compact').catch(e=>api.report(e.message));
      };
    }
    const settings=append(actions,'button','lm-control','打开多窗口设置');
    if(repairable){
      const retry=append(actions,'button','lm-control lm-submit','重新打开');
      retry.onclick=event=>{
        if(!event.isTrusted)return;
        box.close();
        void open(id,undefined,mode).catch(e=>api.report(e.message));
      };
    }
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
    if (disposed || navigator.userActivation?.isActive !== true) throw Error('请在主窗点击“新建工作区窗口”，或在会话菜单点击“在新窗口中打开”。');
    const ticket = Object.freeze({ until:Date.now() + 120000 });
    tickets.add(ticket);
    return ticket;
  }
  function canOpen(){
    return !api.enabled || api.enabled('multiWindow');
  }
  function style() {
    try { return localStorage.getItem('lumina:window-style:v1')==='compact' ? 'compact':'workspace'; }
    catch { return 'workspace'; }
  }
  // Only a few enumerated settings may pass the bridge. In particular never
  // serialize all preferences, audio files or the model catalogue into a view.
  let preferences='', overrides='', defaults={}, bySession={};
  const appearanceKey='lumina:session-appearance:v2';
  const outfits=['inherit','everyday','field'];
  const gallery=typeof luminaMedia==='object'?[...luminaMedia.walls,...luminaMedia.stills].map(w=>'wall-'+w.id):
    ['wall-observatory','wall-train','wall-aurora','wall-orbit'];
  const scenes=['inherit','auto','circuit','observatory','wide',...gallery];
  function prefPair(value){
    return {outfit:outfits.includes(value?.outfit)?value.outfit:'inherit',
      sceneChoice:scenes.includes(value?.sceneChoice)?value.sceneChoice:'inherit'};
  }
  function applyLocalLook(command,view){
    if(!view.workspace||view.id!==command.id||!api.enabled('appearance'))return 'disabled';
    const id=command.id, expected=command.previous, chosen=command.choice;
    if(!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(id)||['__proto__','constructor','prototype'].includes(id)||
        !outfits.includes(chosen?.outfit)||!scenes.includes(chosen?.sceneChoice))return 'invalid';
    const text=localStorage.getItem(appearanceKey);
    const all=text?JSON.parse(text):{};
    if(!all||typeof all!=='object'||Array.isArray(all))return 'storage';
    const previous=Object.hasOwn(all,id)?all[id]:{};
    if(!previous||typeof previous!=='object'||Array.isArray(previous))return 'storage';
    const current=prefPair(previous);
    if(current.outfit!==expected?.outfit||current.sceneChoice!==expected?.sceneChoice)return 'changed';
    const next={...previous,...prefPair(chosen)};
    for(const key of ['outfit','sceneChoice'])if(next[key]==='inherit')delete next[key];
    if(Object.keys(next).length)all[id]=next;
    else delete all[id];
    const saved=JSON.stringify(all);
    localStorage.setItem(appearanceKey,saved);
    if(localStorage.getItem(appearanceKey)!==saved)return 'storage';
    bySession=all;overrides=saved;
    window.dispatchEvent(new CustomEvent('lumina:window-appearance',{detail:{id}}));
    lookChanged();
    return '';
  }
  function readLook() {
    const state=api.getSettings?.();
    let light=false,reduce=true;
    try {
      light=document.body.hasAttribute('data-ds-light-theme') ||
        (!document.body.hasAttribute('data-ds-dark-theme') && !matchMedia('(prefers-color-scheme: dark)').matches);
      reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      const prefs=localStorage.getItem('lumina:standalone:v1')||'{}';
      const sessions=localStorage.getItem('lumina:session-appearance:v2')||'{}';
      if (preferences!==prefs) { defaults=JSON.parse(prefs)?.values||{}; preferences=prefs; }
      if (overrides!==sessions) { bySession=JSON.parse(sessions)||{}; overrides=sessions; }
    } catch { /* A malformed optional preference must not block navigation. */ }
    return {state,light,reduce};
  }
  function look(id,{state,light,reduce}=readLook()) {
    const session=Object.hasOwn(bySession,id)?bySession[id]:null;
    const read=key=>session?.[key] && session[key]!=='inherit' ? session[key]:defaults[key];
    const skin=state?.modules?.appearance===true;
    const outfit=read('outfit')==='field'?'field':'everyday';
    const scene=read('sceneChoice');
    const visible=skin && !defaults.quiet && defaults.scene!==false && defaults.sceneDuringChat!==false;
    let wall='none';
    if (visible) {
      if (gallery.includes(scene)||scene==='circuit') wall=scene;
      else if (scene==='wide') wall=outfit==='field'?'field-wide':'wide';
      else wall=outfit;
    }
    const theme=skin && ['light','dark'].includes(defaults.theme)?defaults.theme:(light?'light':'dark');
    const base=prefPair(defaults);
    return {theme,skin,wall,outfit,
      defaults:{outfit:base.outfit==='field'?'field':'everyday',sceneChoice:base.sceneChoice==='inherit'?'auto':base.sceneChoice},
      stillQuality:defaults.stillQuality==='native'?'native':'lite',choice:prefPair(session),opacity:Number(defaults.sceneStrength)||42,
      pet:state?.modules?.mascot===true && !defaults.quiet && defaults.mascot!==false,
      holo:defaults.displayRig==='holo',
      motion:!reduce && state?.motion==='auto' && ![false,'false'].includes(read('motion')),canOpen:canOpen(),manager:state?.modules?.manager===true};
  }
  async function perform(command,view) {
    const { kind, id, requestId } = command;
    const ack = { requestId, ok:false };
    const fromHome=id===null && view.id===null && view.workspace &&
      (kind==='create'||kind==='focusMain'||(kind==='open'&&command.home===true));
    if (!requestId || (!id&&!fromHome) || sent.has(requestId) || disposed) return ack;
    sent.add(requestId);
    if (sent.size > 512) sent.delete(sent.values().next().value);
    try {
      requireDesktop();
      if (kind === 'main') {
        await api.openSession(id);
        window.focus();
        ack.ok = true;
      } else if (kind==='appearance') {
        const error=applyLocalLook(command,view);
        ack.ok=!error;
        if(error)ack.reason='windows/appearance-'+error;
      } else if (kind==='focusMain' && ['manager','settings','globalAppearance'].includes(command.target)) {
        window.focus();
        if(command.target==='manager')await api.openManager({sessionId:id});
        else if(command.target==='globalAppearance')api.openAppearance();
        else api.openSettings();
        ack.ok=true;
      } else if (kind==='open' && canOpen() && view.workspace && command.id===view.id) {
        // A native button command already arrived through this owned view.
        // It may open a blank workspace or its current session with the same component.
        await start(command.home===true?null:id,'workspace');
        ack.ok=true;
      } else if (kind==='stop' && view.workspace && command.id===view.id && Number.isSafeInteger(command.turn)) {
        const signal=AbortSignal.any([view.controller.signal,AbortSignal.timeout(9000)]);
        const ref=ctx.get('sessions').retain(id,{source:'controllerOperation',signal});
        try {
          const binding=await ref.ready;
          const session=binding.session;
          if(binding.sessionId!==id || session.getSnapshot?.()?.running!==true || !session.cancel) {
            ack.reason='windows/turn-changed';return ack;
          }
          const checked=await api.call('windowSync',{key:view.key,verifyStop:requestId},signal);
          if(checked?.verified!==true || session.getSnapshot()?.running!==true || signal.aborted) {
            ack.reason='windows/turn-changed';return ack;
          }
          const result=await session.cancel();
          ack.ok=result?.ok===true;
          if(!ack.ok)ack.reason=result?.error?.code||'windows/stop';
        } finally {ref.release();}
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
    if (!ack.ok && !disposed && kind!=='appearance') api.report('副窗操作未确认，请在主窗核对会话状态后再试。');
    return ack;
  }
  // All quiet windows share one outstanding notification. A notice contains
  // indices only. Keep commands, acknowledgements and their aborts independent.
  let waiting, nextWatch, checkLook, retryWatchAt=0;
  function pendingViews(){
    return [...active.values()].filter(v=>v.parked);
  }
  function needsLook(v,source){
    return v.workspace && (v.skinFor!==v.id || JSON.stringify(look(v.id,source))!==v.skin);
  }
  function resume(v){
    if(!v.parked||disposed||!active.has(v.key))return;
    v.parked=false;
    void poll(v);
  }
  function updateLook(){
    const windows=pendingViews().filter(v=>v.workspace);
    if(!windows.length)return;
    const source=readLook();
    for(const v of windows)if(needsLook(v,source))resume(v);
  }
  function lookChanged(){
    if(!disposed&&active.size&&!checkLook)checkLook=setTimeout(()=>{
      checkLook=null;
      if(!disposed)updateLook();
    },80);
  }
  window.addEventListener?.('lumina:look-persisted',lookChanged);
  function scheduleWatch(changed=false){
    if(disposed)return;
    if(changed&&waiting){
      const old=waiting;waiting=null;old.abort();
    }
    if(!waiting&&!nextWatch)nextWatch=setTimeout(watch,12);
  }
  async function watch(){
    nextWatch=null;
    const views=pendingViews();
    if(disposed||waiting||!views.length)return;
    const controller=new AbortController();
    waiting=controller;
    const items=views.map(v=>({key:v.key,id:v.id}));
    try{
      const state=await api.call('windowWatch',{items,revision:hubRevision},
        AbortSignal.any([controller.signal,AbortSignal.timeout(4900)]));
      if(disposed||waiting!==controller)return;
      if(!Array.isArray(state?.ready)||!Number.isSafeInteger(state.windowRevision))throw Error('watch');
      if(state.windowRevision>hubRevision){hubRevision=state.windowRevision;hub?.refresh();}
      const due=new Set(state.ready),source=views.some(v=>v.workspace)?readLook():null;
      for(const [i,v] of views.entries()){
        if(!v.parked)continue;
        v.last=Date.now();
        if(due.has(i)||needsLook(v,source))resume(v);
      }
    }catch{
      if(disposed||waiting!==controller)return;
      // A transport failure carries no confirmation. Resume one checked sync
      // per view, with the existing retry and disconnect deadlines.
      retryWatchAt=Date.now()+10000;
      for(const v of views)resume(v);
    }finally{
      if(waiting===controller){
        waiting=null;
        if(!disposed&&pendingViews().length)scheduleWatch();
      }
    }
  }
  async function poll(view) {
    if (disposed || !active.has(view.key)) return;
    let delay = 620;
    try {
      const appearance=view.workspace?look(view.id):undefined;
      const next=view.workspace?JSON.stringify(appearance):'';
      const changed=view.workspace && (next!==view.skin || view.skinFor!==view.id);
      const result = await api.call('windowSync', {key:view.key,ack:view.ack,
        ...(changed?{sessionId:view.id,appearance}:{})},
        AbortSignal.any([view.controller.signal, AbortSignal.timeout(6500)]));
      view.last = Date.now(); view.ack = undefined;
      if (changed) { view.skin=next; view.skinFor=view.id; }
      if (result?.sessionId) view.id=result.sessionId;
      if(Number.isSafeInteger(result?.windowRevision)&&result.windowRevision>hubRevision){
        hubRevision=result.windowRevision;hub?.refresh();
      }
      if (result?.closed || disposed) {
        active.delete(view.key);hub?.refresh();
        return;
      }
      if (result?.command) {
        view.ack = await perform(result.command,view);
        delay = 0;
      } else if (view.notifications && Date.now()>=retryWatchAt && !needsLook(view)) {
        view.parked=true;
        scheduleWatch(true);
        return;
      } else if (view.notifications && Date.now()>=retryWatchAt) delay=0;
    } catch {
      if (Date.now()-view.last > 95000) {
        active.delete(view.key);hub?.refresh();
        if (!disposed) api.report('副窗连接已超时。请检查主窗连接后重新打开。');
        return;
      }
      delay = 1250;
    }
    if (!disposed && active.has(view.key)) view.timer = setTimeout(() => poll(view), delay);
  }
  async function open(id, ticket=intent(), mode=style()) {
    requireDesktop();
    if (disposed || !tickets.delete(ticket) || Date.now() > ticket.until) throw Error('打开窗口请求已过期，请重新点击。');
    if(!canOpen()) throw Error('请先启用多窗口。');
    return start(id,mode);
  }
  async function start(id,mode) {
    let result;
    const workspace=mode==='workspace';
    if(launching>=6)throw Error('已有六个窗口正在启动，请稍候。');
    ++launching;
    const loading=setTimeout(()=>{if(!disposed)api.report?.(workspace?'正在打开工作区窗口…':'正在打开轻量窗口…');},650);
    try { result = await api.call('windowOpen',{ id,mode,...(workspace&&id===null?{home:true}:{}),...(workspace?{appearance:look(id)}:{}) }); }
    catch (error) { showRepair(error,id,mode); throw error; }
    finally {clearTimeout(loading);--launching;hub?.draw();}
    if (disposed) return;
    if (!result?.key || result.sessionId !== id) {
      const error=Error('独立窗口未确认目标会话，请检查插件版本。');
      showRepair(error,id,mode);throw error;
    }
    const view = { id,workspace,key:result.key,notifications:result.notifications===true, controller:new AbortController(), last:Date.now() };
    active.set(view.key,view);hub?.refresh();
    if(!hub?.visible)api.report?.(workspace?'工作区窗口已打开 · Ctrl + Alt + L 可定位窗口':'已用轻量窗口打开会话');
    void poll(view);
    return { sessionId:id };
  }
  function dispose() {
    disposed = true;
    window.removeEventListener?.('lumina:look-persisted',lookChanged);
    clearTimeout(nextWatch);clearTimeout(checkLook);waiting?.abort();
    repair?.remove(); repair=null;hub?.dispose();hub=null;
    for (const view of active.values()) { clearTimeout(view.timer); view.controller.abort(); }
    active.clear(); sent.clear();
  }
  return { intent, open, showHub, onDesktop, newWindow, compactWindow, refresh:()=>{hub?.draw();updateLook();}, dispose };
}

