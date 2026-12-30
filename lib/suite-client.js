// The manager and action services live independently of the amber skin.
// The owner persists switches. A renderer may only request a versioned edit.
function mountLuminaSuite(ctx,initialSettings=null) {
  const controller=new AbortController(),signal=controller.signal;
  const css=document.createElement('link');
  css.rel='stylesheet';css.href=base+'suite.css';css.dataset.lmSuite='';
  document.head.append(css);
  let state=null,timer,notice,menu,sidebar,skin,releaseLauncher,releaseDesk,checking=false,checkAgain=false;
  const subscribers=new Set();
  const localAppearance=()=>{try{return JSON.parse(localStorage.getItem('lumina:standalone:v1')||'{}').enabled!==false;}catch{return true;}};
  const skinAtInstall=localAppearance();
  async function call(op,args={},abort=signal){
    if(abort!==signal)abort=AbortSignal.any([signal,abort]);
    const response=await fetch('/api/dsh/lumina-suite',{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Lumina-Suite':luminaSuiteVersion},body:JSON.stringify({op,args}),signal:abort});
    const value=await response.json().catch(()=>null);
    if(!response.ok||!value?.ok)throw Object.assign(new Error(value?.message||('流眄服务不可用（'+response.status+'）')),{status:response.status,code:value?.code,windowIds:value?.windowIds,partial:value?.partial,sessionId:value?.sessionId,directory:value?.directory,branch:value?.branch,residualBranch:value?.residualBranch});
    return value.result;
  }
  function report(message){
    if(signal.aborted)return;
    clearTimeout(timer);
    if(!notice){notice=document.createElement('div');notice.className='lm-toast-status';notice.setAttribute('role','status');document.body.append(notice);}
    notice.textContent=String(message);
    timer=setTimeout(()=>{notice?.remove();notice=null;},4500);
  }
  function sessionLink(id){
    if(!/^[A-Za-z0-9_.-]{3,160}$/.test(id))throw Error('会话 ID 格式无效。');
    // Auth tokens, current queries and host launch fragments must not enter the clipboard.
    return location.protocol+'//'+location.host+'/#lumina/session/'+encodeURIComponent(id);
  }
  function linkId(value){
    const prefix=location.protocol+'//'+location.host+'/#lumina/session/';
    if(!value.startsWith(prefix))return null;
    const id=value.slice(prefix.length);
    return /^[A-Za-z0-9_.-]{3,160}$/.test(id)&&id!=='.'&&id!=='..'?id:null;
  }
  const api={
    React,call,report,sessionLink,linkId,
    updates:args=>call('updates',args),
    getSettings:()=>state,
    retrySettings:()=>reload(),
    review:{
      peek:()=>call('reviewPeek'),
      load:key=>call('reviewLoad',{key}),
      async save(ids){
        const saved=await call('reviewSave',{ids});
        void manager.refreshReview();broadcast('review');return saved;
      },
      async clear(key){
        await call('reviewClear',{key});broadcast('review');
      },
    },
    subscribeSettings:fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn);},
    enabled:id=>state?.modules?.[id]===true,
    async changeSettings(args){
      try{
        const next=await call('changeSettings',{...args,legacyAppearance:skinAtInstall});
        apply(next);broadcast('settings');
        return state;
      }catch(e){
        if(e.code==='settings/conflict')await reload();
        throw e;
      }
    },
    registerSkin(methods){skin=methods;if(state)skin.sync(state);},
    list:(filters,abort)=>call('list',filters,abort),
    preview:(id,offset,abort)=>call('preview',{id,offset},abort),
    sidebar:abort=>call('sidebar',{},abort),
    async classify(args){
      const result=await call('classify',args);
      manager.refresh();broadcast('meta');return result;
    },
    context:(event,row)=>menu?.context(event,row)??false,
    imageURL:(id,seq,index)=>archiveEndpoint+'/image?'+new URLSearchParams({sessionId:id,seq,index}),
    openManager:options=>api.enabled('manager')?manager.open(options):api.openSettings({feature:'manager'}),
    windowIntent:()=>windows.intent(),
    showWindowHub:()=>windows.showHub(),
    desktopWindows:()=>windows.onDesktop(),
    newWindow:()=>windows.newWindow(),
    compactWindow:()=>windows.compactWindow(),
    openWindow:(id,ticket)=>windows.open(id,ticket),
    openSession:async id=>{
      const service=ctx.get('uiWorkspace');
      if(!service?.openSession)throw Error('当前宿主没有会话导航服务。');
      if(!id)throw Error('未指定会话。');
      service.openSession(id);
    },
    openSettings({feature}={}){
      const nav=ctx.get('settingsNavigation');
      if(!nav?.open){report('请在 DSH 设置中选择“流眄”。');return;}
      manager.close();api.feature=feature;
      nav.open({section:'lumina-amber'});
    },
    openAppearance:()=>{
      if(!skin){report('未加载流眄外观服务，请检查旧版插件是否已停用。');return;}
      skin.open();
    },
    openLegacy:()=>{
      if(!skin||!api.enabled('appearance')){api.openSettings({feature:'appearance'});report('请启用流眄外观后再打开排序与重命名面板。');return;}
      return skin.legacy();
    },
    async action(name,ids=[],options={}){
      if(name==='settings'){api.openSettings();return {};}
      if(name==='window'){
        if(!api.enabled('multiWindow')){
          api.openSettings({feature:'multiWindow'});return {};
        }
        return windows.open(ids[0]);
      }
      if(name==='worktrees')return trees();
      if(name==='copy')return ui.copy(ids[0],options.variant);
      let result;
      if(name==='fork')result=await fork(ids[0],options);
      else if(name==='delete')result=await ui.remove(ids,{savedReview:options.savedReview===true});
      else if(['section','tags','archive','restore','move'].includes(name))result=await organize(name,ids,options);
      else throw Error('该操作暂时不可用。');
      if(result?.changed){
        if(name==='delete'){void manager.refreshReview();broadcast('review');}
        sidebar?.refresh();
        if(!options.sessions)manager.refresh();
        broadcast('meta');
      }
      return result;
    },
  };
  const windows=createLuminaWindows(ctx,api);
  const manager=createLuminaManager(api),ui=createLuminaDialogs(api);
  const trees=createLuminaTrees(api,ui);
  const organize=createLuminaOrganize(api,ui),fork=createLuminaFork(api,ui);
  function Launcher({children}){
    return React.createElement(React.Fragment,null,children,
      React.createElement('button',{type:'button',className:'lm-launch',title:'会话管理器 · Ctrl + Shift + L','aria-label':'会话管理器','data-lm-launch':'',
        onClick:()=>api.openManager()},
        React.createElement('svg',{viewBox:'0 0 24 24',width:17,height:17,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
          React.createElement('path',{d:'M4 5h16M4 11h6M4 17h4M20.5 21l-3.1-3.1'}),
          React.createElement('circle',{cx:15,cy:15,r:4})),
        React.createElement('span',{className:'lm-launch-label'},'管理')));
  }
  function WindowLauncher({children}){
    const h=React.createElement;
    return h(React.Fragment,null,children,
      h('button',{type:'button',className:'lm-desk-launch lm-desk-new',
        title:'新建空白工作区窗口 · Ctrl + Shift + N','aria-label':'新建工作区窗口',
        'aria-keyshortcuts':'Control+Shift+N','data-lm-new-window':'',
        onClick:e=>{if(e.isTrusted)void api.newWindow().catch(err=>report(err.message));}
      },h('svg',{viewBox:'0 0 24 24',width:18,height:18,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
        h('path',{d:'M10 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5M3 9h18M17 13v8m-4-4h8'}))),
      h('button',{
      type:'button',className:'lm-desk-launch','aria-keyshortcuts':'Control+Alt+L',title:'窗口管理 · Ctrl + Alt + L\n新建工作区窗口 · Ctrl + Shift + N',
      'aria-label':'窗口管理','data-lm-windows':'',onClick:()=>windows.showHub()
    },h('svg',{viewBox:'0 0 24 24',fill:'none',width:17,height:17,stroke:'currentColor',strokeWidth:1.65,strokeLinejoin:'round','aria-hidden':true},
      h('rect',{x:3,y:4,width:18,height:16,rx:2.5}),h('path',{d:'M3 9h18M11 9v11'}))));
  }
  function onKey(e){
    if(!e.isTrusted||e.isComposing||e.repeat||e.defaultPrevented||!e.ctrlKey||e.metaKey)return;
    const create=e.shiftKey&&!e.altKey&&e.code==='KeyN';
    if([...document.querySelectorAll('dialog[open],[role=dialog][aria-modal=true]:not([hidden]):not(.lm-manager)')]
          .some(n=>n.getClientRects().length&&!(create&&n.classList.contains('lm-window-hub'))))return;
    if(!e.defaultPrevented&&e.ctrlKey&&!e.metaKey&&!ui.active&&api.enabled('multiWindow')&&windows.onDesktop()){
      if(create){
        e.preventDefault();void windows.newWindow().catch(err=>report(err.message));return;
      }
      if(e.altKey&&!e.shiftKey&&e.code==='KeyL'){
        e.preventDefault();windows.showHub();return;
      }
    }
    if(!e.defaultPrevented&&e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyL'&&api.enabled('manager')&&!ui.active){
      e.preventDefault();api.openManager();
    }
  }
  function apply(next){
    if(signal.aborted)return;
    if(state&&!state.error&&state.revision>next.revision)return;
    if(next.revision===0&&!skinAtInstall){
      next={...next,modules:{...next.modules,appearance:false},active:{...next.active,modified:true}};
    }
    state=next;windows.refresh();
    if(api.enabled('manager')){
      if(!releaseLauncher)releaseLauncher=ctx.slots.inject('sidebar.session.action',()=>ctx.slots.register({name:'sidebar.session.action',id:'lumina-manager',order:60},Launcher));
    }else{
      releaseLauncher?.();releaseLauncher=null;manager.close();
    }
    try{
      if(api.enabled('multiWindow')&&windows.onDesktop()){
        if(!releaseDesk)releaseDesk=ctx.slots.inject('sidebar.session.action',()=>ctx.slots.register({name:'sidebar.session.action',id:'lumina-workspaces',order:61},WindowLauncher));
      }else{releaseDesk?.();releaseDesk=null;}
      if(api.enabled('contextMenu'))menu??=createLuminaMenu(ctx,api);
      else{menu?.dispose();menu=null;}
      if(api.enabled('sidebar'))sidebar??=createLuminaSidebar(ctx,api);
      else{sidebar?.dispose();sidebar=null;}
    }catch(e){report('侧栏或菜单加载失败，原生界面可继续使用。'+e.message);}
    document.documentElement.dataset.lmMotion=state.motion;
    skin?.sync(state);
    for(const fn of [...subscribers])fn(state);
  }
  async function reload(starting=false){
    // Desktop may replace its transport during first connection. Only retry
    // the initial read, never an edit, a rejected schema or an access denial.
    for(const delay of starting?[0,160,440]:[0]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(signal.aborted)return;
      let settings;
      try{
        settings=await call('settings',{},AbortSignal.timeout(6000));
      }catch(e){
        const transient=!e.code&&([502,503,504].includes(e.status)||e.name==='TypeError');
        if(!starting||delay===440||!transient||signal.aborted)throw e;
        continue;
      }
      apply(settings);return;
    }
  }
  async function reconcile(){
    if(signal.aborted||checking||document.hidden)return;
    checking=true;
    try{
      if(!state&&initialSettings?.modules&&initialSettings.active&&Number.isSafeInteger(initialSettings.revision)){
        apply(initialSettings);return;
      }
      if(!state||state.error){await reload(!state);return;}
      const rev=await call('revisions');
      if(rev.metaRevision!==state.metaRevision){
        state={...state,metaRevision:rev.metaRevision};
        sidebar?.refresh();manager.refresh();
      }
      if(rev.revision!==state.revision)await reload();
    }catch(e){
      if(!state&&!signal.aborted){
        state={error:e.message,revision:-1,modules:{},presets:[],definitions:[],active:{},motion:'auto'};
        for(const fn of [...subscribers])fn(state);
        report('流眄设置加载失败。'+e.message);
      }
    }finally{
      checking=false;
      if(checkAgain){checkAgain=false;void reconcile();}
    }
  }
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('lumina-suite-v1'):null;
  const broadcast=type=>channel?.postMessage({type});
  if(channel)channel.onmessage=event=>{
    if(event.data?.type==='review'){void manager.refreshReview();return;}
    if(checking){checkAgain=true;return;}
    void reconcile();
  };
  async function follow(){
    const id=linkId(location.href);
    if(!id||!api.enabled('manager'))return;
    try{
      const source=await call('source',{id});
      if(source.missing||source.readFailed||source.id!==id)throw Error('当前 Host 找不到可读取的目标会话。');
      await manager.open({sessionId:id});
    }catch(e){report(e.message);}
  }
  window.addEventListener('hashchange',follow,{signal});
  window.addEventListener('keydown',onKey,{signal});
  window.addEventListener('focus',reconcile,{signal});
  document.addEventListener('visibilitychange',reconcile,{signal});
  // Only the synchronous first pass can consume the preflight snapshot. A
  // hidden window must read fresh settings when it becomes visible again.
  reconcile().then(follow);
  initialSettings=null;
  ctx.effect(()=>()=>{
    controller.abort();channel?.close();subscribers.clear();windows.dispose();ui.dispose();manager.dispose();sidebar?.dispose();menu?.dispose();
    releaseDesk?.();releaseLauncher?.();clearTimeout(timer);notice?.remove();css.remove();
    delete document.documentElement.dataset.lmMotion;
  },'Lumina suite lifecycle');
  return api;
}
