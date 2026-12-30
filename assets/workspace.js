// This renderer never sees a DSH endpoint, authentication material or file path.
// All values from transcripts, project names and titles are inert text.
(() => {
  'use strict';
  const bridge=window.chrome?.webview;
  const root=document.documentElement;
  const $=id=>document.getElementById(id);
  const controls=Object.fromEntries([...document.querySelectorAll('[id]')].map(n=>[n.id,n]));
  const {sidebar,catalog,search,draft,send,stop,chat,messages,tasks,newDialog,destination,stopDialog}=controls;
  const narrow=matchMedia('(max-width: 755px)');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const drafts=new Map(), collapsed=new Set(), clocks=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
  let skin={}, session=null, list=null, online=false, hold=null, foreground=true, visible=true;
  let windowNumber='';
  let lastForm='', lastMessages='', lastActivity='', lastSignal='', searchTimer, noticeTimer;
  let activeTab='chat', target=null, scrollBottom=true, listPending=false, lastDraft='';
  const node=(tag,cls,text)=>{
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!=null)n.textContent=text;
    return n;
  };
  function icon(name){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use=document.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#i-'+name);
    svg.setAttribute('aria-hidden','true');svg.append(use);return svg;
  }
  function tip(n,value){n.title=value;n.setAttribute('aria-label',value);}
  for (const el of document.querySelectorAll('button[aria-label]')) el.title=el.getAttribute('aria-label');
  for (const el of document.querySelectorAll('svg')) el.setAttribute('aria-hidden','true');
  function notify(text,sticky=false) {
    clearTimeout(noticeTimer);$('noticeText').textContent=text||'';$('notice').hidden=!text;
    if (text && !sticky) noticeTimer=setTimeout(()=>{$('notice').hidden=true;},4400);
  }
  function emit(data){
    if(!bridge)return false;
    try{bridge.postMessage(data);return true;}catch{
      online=false;notify('与窗口组件的连接中断，草稿保留在此窗口。',true);paintControls();return false;
    }
  }
  const hub=createLuminaWindowHub({
    send(action,target){
      if(!emit({type:'windows',action,target}))throw Error('窗口组件未连接。');
    },
    canCreate:()=>!!(online && session && !hold && skin.canOpen),
    create:()=>{
      if(!online||!session||hold||!skin.canOpen)throw Error('暂时无法新建工作区。');
      perform('open',{home:true});
    }
  });
  $('windows').onclick=()=>hub.show();
  $('windows').title='窗口管理 · Ctrl + Alt + L';
  $('goBack').title='返回上一会话 · Alt + ←';
  $('goForward').title='前进到下一会话 · Alt + →';
  $('goBack').onclick=()=>perform('select',{move:'back'});
  $('goForward').onclick=()=>perform('select',{move:'forward'});
  function caption(){
    if(!session)return;
    const title=windowNumber+session.title;
    const hasDraft=drafts.size>0 || hold?.kind==='send';
    const label=JSON.stringify([title,hasDraft]);
    if(label!==lastForm && emit({type:'ui',title,hasDraft}))lastForm=label;
  }
  const tooShort=matchMedia('(max-height:548px)');
  const figure=$('figure');
  function syncPet(){
    const active=skin.holo && skin.pet && root.dataset.side==='open' && !tooShort.matches;
    let panel=figure.firstElementChild;
    if(!active){
      if(panel){panel.remove();delete figure.dataset.lmHolo;}
      return;
    }
    if(!panel){
      panel=$('displayRig').content.firstElementChild.cloneNode(true);
      figure.append(panel);
      figure.dataset.lmHolo='on';
    }
    const motion=foreground&&visible&&online&&skin.motion&&!reduced.matches?'on':'still';
    const compute=session?.running?(session.effort==='high'?'overclock':'working'):'idle';
    if(panel.dataset.motion!==motion)panel.dataset.motion=motion;
    if(panel.dataset.compute!==compute)panel.dataset.compute=compute;
  }
  tooShort.addEventListener('change',syncPet);
  function side(show,focus=false) {
    root.dataset.side=show?'open':'closed';syncPet();
    sidebar.inert=!show;sidebar.setAttribute('aria-hidden',String(!show));
    $('showSide').hidden=$('quickNew').hidden=show;
    $('curtain').hidden=!show || !narrow.matches;
    document.querySelector('main').inert=show && narrow.matches;
    if(focus)(show?$('hideSide'):$('showSide')).focus();
  }
  side(!narrow.matches);
  $('hideSide').onclick=()=>side(false,true);
  $('showSide').onclick=()=>side(true,true);
  $('curtain').onclick=()=>side(false,true);
  narrow.addEventListener('change',()=>side(!narrow.matches));
  function changeMotion(){
    root.dataset.idle=String(!foreground||!visible);syncPet();
    root.dataset.lmMotion=skin.motion && !reduced.matches?'auto':'off';
  }
  function appearance(v){
    skin=v;
    root.dataset.theme=v.theme;
    root.dataset.stillQuality=v.stillQuality==='native'?'native':'lite';
    root.dataset.wall=v.wall;
    root.dataset.skin=String(v.skin);
    root.dataset.outfit=v.outfit;
    root.style.setProperty('--scene-opacity',String(v.opacity/100));
    $('mascot').hidden=!v.pet;
    updateLookAccess();
    if(lookDialog.open&&(!v.skin||v.sessionId!==editLook?.id))lookDialog.close();
    $('another').hidden=!v.canOpen;
    $('manage').hidden=!v.manager;hub.draw();
    changeMotion();
  }
  reduced.addEventListener('change',changeMotion);
  function setDraft(){
    const text=draft.value;
    if (session && text!==lastDraft) {
      if(text)drafts.set(session.id,text);else drafts.delete(session.id);
      lastDraft=text;caption();
    }
    $('count').textContent=text.length>=10800?text.length+' / 12000':'';
    send.disabled=!canWrite()||!text.trim();
    // Chromium grows via field-sizing:content. Only old runtimes need layout reads.
    if(!CSS.supports('field-sizing','content')){
      draft.style.height='auto';
      draft.style.height=Math.min(164,draft.scrollHeight)+'px';
    }
  }
  function canWrite(){
    return online && !hold && session?.canSend===true && !session.history;
  }
  function updateLookAccess(){
    const available=online&&!!session&&!hold;
    $('globalLook').disabled=$('quickGlobal').disabled=!available;
    $('quickLook').hidden=$('appearance').hidden=!skin.skin||!!session?.home;
    $('quickLook').disabled=$('appearance').disabled=!available||skin.sessionId!==session?.id||!skin.choice||!!session?.unavailable;
    if(lookDialog.open)syncLook();
  }
  function paintControls() {
    const available=!!session && online && !hold;
    const canStop=!!(session?.running && !session?.history && !session.pending && Number.isSafeInteger(session.activeTurn));
    const bound=!!session;
    $('link').textContent=online?'已连接':bound?'等待重连':'连接中';
    $('link').dataset.ok=String(online);
    $('link').title=online?'共用 DSH 主窗的授权连接':'请保持 DSH 主窗开启，等待重新连接';
    for(const id of ['main','manage','settings','appearance','another','approve','fullTask','confirmStop'])$(id).disabled=!available;
    updateLookAccess();
    $('sync').disabled=!available;
    $('goBack').disabled=!available||!session?.canBack;
    $('goForward').disabled=!available||!session?.canForward;
    for(const id of ['main','sync','composer'])$(id).hidden=!!session?.home;
    root.dataset.home=String(!!session?.home);
    $('another').title=session?.home?'新建工作区窗口':'在新窗口中打开';
    hub.draw();
    $('create').disabled=$('quickNew').disabled=$('make').disabled=!available||!list?.projects?.length;
    $('prev').disabled=!available||listPending||!list?.offset;
    $('next').disabled=!available||listPending||!list?.next;
    $('reloadList').disabled=!available||listPending;
    search.disabled=!bound||!!hold||!online;
    for(const id of ['earlier','later','latest'])$(id).disabled=!available;
    $('earlier').hidden=!session?.earlier;
    $('later').hidden=!session?.history||!session?.previous;
    $('latest').hidden=!session?.history;
    $('history').hidden=!session?.history&&!session?.earlier;
    $('permission').hidden=!session?.pending;
    $('working').hidden=!session?.running||!!session.pending||session.history;
    $('taskStatus').dataset.busy=String(!!session?.running);
    const status=session?.pending?'等待审批':session?.running?'执行中':session?.canSend||session?.history?'就绪':bound?'状态待确认':'';
    $('taskStatus').textContent=session?.home?'':status;
    syncPet();
    $('mood').textContent=session?.pending?'等你确认':session?.running?'专注陪伴 · 运算中':'随时待命';
    draft.disabled=!bound||!!hold||!!session?.home;
    if($('homeNew'))$('homeNew').disabled=!available||!list?.projects?.length;
    if($('homeFind'))$('homeFind').disabled=!available;
    send.hidden=canStop;stop.hidden=!canStop;stop.disabled=!available;
    const hint=hold?.kind==='send'?'正在等待 DSH 确认…':!online?'等待主窗连接，可先编辑草稿':
      session?.history?'当前为历史页，回到最新后可发送':session?.pending?'请在主窗处理审批，草稿已保留':
      session?.running?'可先写下一条，任务结束后发送':!session?.canSend?'暂时无法发送，请刷新会话':'Enter 发送 · Shift + Enter 换行';
    $('hintText').textContent=session?.home?'Ctrl + K 搜索会话 · Ctrl + N 新建会话':hint;
    $('hintText').title=hint;
    catalog.inert=!!hold || !online;
    setDraft();
  }
  function perform(kind,extra={}) {
    if(!session||!online||hold)return;
    const id=session.id;
    if(kind==='send' && (!canWrite()||!draft.value.trim()))return;
    const packet={type:kind,id,...extra};
    if(!emit(packet))return;
    hold={kind:kind==='select'&&extra.move?'travel':kind,id,text:kind==='send'?draft.value:undefined};
    notify('');paintControls();
  }
  function reload(move){
    if(!online||!session||hold)return;
    clearTimeout(searchTimer);
    if(listPending){listPending='repeat';return;}
    listPending=true;
    catalog.setAttribute('aria-busy','true');
    if(!emit({type:'catalog',query:search.value.trim(),move}))listPending=false;
    paintControls();
  }
  function searchNow(){clearTimeout(searchTimer);searchTimer=setTimeout(()=>reload(),280);}
  search.oninput=e=>{if(!e.isComposing)searchNow();};
  search.oncompositionend=searchNow;
  search.onkeydown=e=>{if(!e.isComposing && e.key==='Enter'){e.preventDefault();reload();}};
  $('reloadList').onclick=()=>reload();
  $('prev').onclick=()=>reload('prev');$('next').onclick=()=>reload('next');
  function highlight() {
    for(const btn of catalog.querySelectorAll('button[data-id]')){
      const current=session?.id===btn.dataset.id;
      if(current)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
      if(current){btn.dataset.busy=String(session.running);btn.querySelector('span').textContent=session.title;}
      btn.dataset.draft=String(drafts.has(btn.dataset.id));
    }
    const project=list?.projects.find(p=>p.id===session?.projectId)?.title;
    $('projectText').textContent=project||'当前工作区';
    $('projectText').title=project||'当前工作区';
  }
  let grouping='project';
  function updateRow(data) {
    const row=list?.items.find(r=>r.id===data.id);
    if(!row)return;
    row.title=data.title;row.running=data.running;
    const button=Array.from(catalog.querySelectorAll('[data-id]')).find(b=>b.dataset.id===row.id);
    if(!button)return;
    button.querySelector('span').textContent=data.title;
    button.setAttribute('aria-label','会话 '+data.title);
    button.title=rowTip(row);
    button.dataset.busy=String(data.running===true);
  }
  function rowTip(item){
    return [item.title,item.project,...(item.tags||[]).map(t=>'#'+t),item.id.slice(-6)].filter(Boolean).join(' · ');
  }
  function entry(item,depth) {
    const b=node('button','session');
    b.style.setProperty('--level',String(Math.min(depth,5)));
    b.dataset.id=item.id;b.dataset.busy=String(item.running===true);
    tip(b,'会话 '+item.title);b.title=rowTip(item);
    b.append(node('span','',item.title));
    if(item.pinned)b.append(icon('pin'));
    b.append(node('i','signal'));
    b.onclick=()=>{
      if(narrow.matches)side(false);
      if(item.id===session?.id){choose('chat');draft.focus();return;}
      if(hold||!online)return;
      if(!emit({type:'select',id:item.id}))return;
      hold={kind:'select',id:item.id};paintControls();
    };
    return b;
  }
  function renderCatalog(reset=false){
    if(!list)return;
    const data=list, byProject=grouping==='project';
    const oldScroll=reset?0:catalog.scrollTop;
    const focused=document.activeElement?.dataset;
    const fragment=document.createDocumentFragment();
    const nodes=new Map();
    const source=byProject?data.projects:data.sections||[];
    for(const v of source){
      nodes.set(v.id,{id:v.id,label:byProject?v.title:v.name,parent:byProject?v.parentId:null,children:[],rows:[]});
    }
    const other={id:'',label:byProject?'未归属项目':'未分区',rows:[],children:[]};
    for(const row of data.items)(nodes.get(byProject?row.projectId:row.sectionId)||other).rows.push(row);
    const roots=[];
    for(const branch of nodes.values()){
      const parent=branch.parent&&nodes.get(branch.parent);
      (parent&&parent!==branch?parent.children:roots).push(branch);
    }
    if(other.rows.length)roots.push(other);
    if(data.partial)fragment.append(node('p','muted incomplete','部分会话暂时无法读取。'));
    const visited=new Set();
    function draw(item,depth,target){
      if(visited.has(item)||depth>64)return 0;
      visited.add(item);
      const section=node('section','group');
      const head=node('button','folder'), entries=node('div','entries');
      const key=grouping+'|'+item.id;
      const children=document.createDocumentFragment();
      let count=item.rows.length;
      for(const child of item.children)count+=draw(child,depth+1,children);
      if(!count && (data.query||data.next||data.offset||byProject))return 0;
      head.dataset.group=key;
      head.style.setProperty('--level',String(Math.min(depth,5)));
      head.append(icon('right'),icon(byProject?'folder':'section'),node('span','',item.label),node('small','',count));
      tip(head,(byProject?'项目 ':'分区 ')+item.label);
      function fold(state) {head.setAttribute('aria-expanded',String(!state));entries.hidden=state;}
      fold(collapsed.has(key) && !data.query);
      head.onclick=()=>{
        if(!data.query){if(entries.hidden)collapsed.delete(key);else collapsed.add(key);}
        fold(!entries.hidden);
      };
      entries.append(children);
      for(const row of item.rows)entries.append(entry(row,depth));
      if(!count)entries.append(node('p','muted','暂无会话'));
      section.append(head,entries);target.append(section);
      return count;
    }
    if(!data.items.length)fragment.append(node('p','muted',data.query?'未找到匹配的会话':'此页没有可独立打开的会话'));
    else for(const branch of roots)draw(branch,0,fragment);
    catalog.setAttribute('aria-label',byProject?'按项目浏览会话':'按分区浏览会话');
    catalog.replaceChildren(fragment);
    catalog.scrollTop=oldScroll;
    if(focused?.id||focused?.group){
      Array.from(catalog.querySelectorAll('button')).find(b=>focused.id?b.dataset.id===focused.id:b.dataset.group===focused.group)?.focus({preventScroll:true});
    }
    $('pages').hidden=!data.next&&!data.offset;
    $('range').textContent=String(data.total?data.offset+1:0)+' – '+Math.min(data.total,data.offset+data.items.length)+' / '+data.total;
    highlight();paintControls();
    if(reset && !data.query)catalog.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  }
  for(const key of ['project','section']){
    $(key+'View').onclick=()=>{
      grouping=key;
      $('projectView').setAttribute('aria-pressed',String(key==='project'));
      $('sectionView').setAttribute('aria-pressed',String(key==='section'));
      renderCatalog(true);
    };
  }
  function populate(data){
    const again=listPending==='repeat';
    const previous=list;list=data;listPending=false;
    catalog.removeAttribute('aria-busy');
    renderCatalog(!previous||previous.offset!==data.offset||previous.query!==data.query);
    if(session?.home)drawHome();
    if(again && search.value.trim()!==(data.query||''))reload();
  }
  function endScroll(){chat.scrollTop=chat.scrollHeight;scrollBottom=true;$('bottom').hidden=true;}
  function choose(name){
    activeTab=name;
    for(const id of ['chat','task']){
      const chosen=id===name;
      $(id+'Tab').setAttribute('aria-selected',String(chosen));
      $(id+'Tab').tabIndex=chosen?0:-1;
    }
    chat.hidden=name!=='chat';tasks.hidden=name==='chat';
    $('bottom').hidden=name!=='chat'||scrollBottom;
    if(name==='chat'&&scrollBottom)endScroll();
  }
  $('chatTab').onclick=()=>choose('chat');$('taskTab').onclick=()=>choose('task');
  document.querySelector('[role=tablist]').onkeydown=e=>{
    if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
    e.preventDefault();choose(activeTab==='chat'?'task':'chat');$(activeTab+'Tab').focus();
  };
  $('bottom').onclick=endScroll;
  chat.onscroll=()=>{
    if(chat.hidden)return;
    scrollBottom=chat.scrollHeight-chat.scrollTop-chat.clientHeight<56;
    $('bottom').hidden=scrollBottom;
  };
  $('earlier').onclick=()=>perform('earlier');
  $('later').onclick=()=>perform('earlier',{move:'back'});
  $('latest').onclick=()=>perform('latest');
  $('sync').onclick=()=>perform('refresh');
  $('another').onclick=()=>perform('open',session?.home?{home:true}:{});
  $('main').onclick=$('approve').onclick=$('fullTask').onclick=()=>perform('main');
  const lookDialog=$('lookDialog'), pickScene=$('pickScene'), pickOutfit=$('pickOutfit');
  let editLook;
  function globalAppearance(){
    if(!online||!session||hold)return;
    if(lookDialog.open)lookDialog.close();
    perform('focusMain',{target:'globalAppearance'});
  }
  $('globalLook').onclick=$('quickGlobal').onclick=$('openDefaults').onclick=globalAppearance;
  function syncLook(){
    if(!editLook)return;
    const scene=pickScene.value==='inherit'?skin.defaults?.sceneChoice:pickScene.value;
    const selectedName=[...pickScene.options].find(o=>o.value===scene)?.textContent||'跟随全局';
    const still=scene?.startsWith('wall-lm-still-');
    const quality=skin.stillQuality==='native'?'高清':'轻量';
    const inherited=pickOutfit.value==='inherit';
    const outfit=inherited?skin.defaults?.outfit||(skin.choice?.outfit==='inherit'?skin.outfit:null):pickOutfit.value;
    const name=outfit==='field'?'外勤':outfit==='everyday'?'常服':'';
    const changed=editLook.previous.outfit!==pickOutfit.value||editLook.previous.sceneChoice!==pickScene.value;
    const stale=editLook.previous.outfit!==skin.choice?.outfit||editLook.previous.sceneChoice!==skin.choice?.sceneChoice;
    const available=online&&!hold&&session?.id===editLook.id&&!session?.unavailable;
    $('lookState').textContent=stale?'已变化，请重新打开':!available?'暂不可用':changed?'待保存':'已同步';
    $('saveLook').disabled=!available||stale;
    $('openDefaults').disabled=!available||changed;
    $('openDefaults').title=changed?'请先保存外观或取消更改':'在主窗打开全局外观';
    $('lookOutfitPreview').hidden=!name;
    $('lookOutfitPreview').dataset.dress=name?outfit:'';
    $('lookOutfitPreview').setAttribute('aria-label',name+'衣装预览');
    $('lookEffective').textContent=(name?name+' · ':'')+(inherited?'跟随全局':'会话覆盖');
    $('lookRig').textContent=(!skin.pet?'侧栏桌宠已隐藏':skin.holo?'全息四屏固定使用常服坐姿':'原版桌宠随衣装变化')+'。启动片头使用全局衣装。';
    $('lookNote').textContent=(pickScene.value==='inherit'?'跟随全局':'会话覆盖')+' · '+
      (still?'静景 · '+selectedName+' · '+quality:selectedName+(scene?.startsWith('wall-')?' · 副窗使用静态海报':''))+
      (skin.wall==='none'?' · 背景已隐藏':'');
    for(const card of $('scenes').querySelectorAll('button')){
      const selected=card.dataset.scene===scene;
      card.setAttribute('aria-current',String(selected));
      card.title=card.textContent+(selected?' · 已选择':'');
    }
  }
  for(const card of $('scenes').querySelectorAll('button')){
    // Keep the accessible name fixed when the CSS checkmark appears.
    card.setAttribute('aria-label',card.textContent);
    card.onclick=()=>{pickScene.value=card.dataset.scene;syncLook();};
  }
  pickScene.onchange=pickOutfit.onchange=syncLook;
  function changeAppearance(){
    if(!online||!session||hold||!skin.skin||!skin.choice||skin.sessionId!==session.id)return;
    editLook={id:session.id,previous:skin.choice};
    pickScene.value=skin.choice.sceneChoice;
    pickOutfit.value=skin.choice.outfit;
    $('lookName').textContent=session.title;
    $('lookName').title=session.title;
    syncLook();lookDialog.showModal();$('lookScroll').scrollTop=0;pickOutfit.focus({preventScroll:true});
  }
  $('appearance').onclick=$('quickLook').onclick=changeAppearance;
  $('inheritLook').onclick=()=>{pickScene.value='inherit';pickOutfit.value='inherit';syncLook();};
  $('cancelLook').onclick=()=>lookDialog.close();
  $('saveLook').onclick=()=>{
    const choice={outfit:pickOutfit.value,sceneChoice:pickScene.value};
    lookDialog.close();
    if(!online||!session||hold||!skin.skin||session.id!==editLook?.id||skin.sessionId!==session.id){
      notify('窗口已切换或主窗连接暂不可用，请重新选择。');return;
    }
    perform('appearance',{previous:editLook.previous,choice});
  };
  lookDialog.onclose=()=>{if(!lookDialog.open)editLook=null;};
  for(const [id,dest] of [['settings','settings'],['manage','manager']]){
    $(id).onclick=()=>perform('focusMain',{target:dest});
  }
  $('dismiss').onclick=()=>notify('');
  $('create').onclick=$('quickNew').onclick=()=>{
    if(!list?.projects.length||!session||hold)return;
    const options=list.projects.map(p=>{
      const n=node('option','',p.title);n.value=p.id;n.selected=p.id===session.projectId;return n;
    });
    destination.replaceChildren(...options);
    newDialog.showModal();
  };
  $('cancelNew').onclick=()=>newDialog.close();
  $('make').onclick=()=>{
    if(!destination.value||hold)return;
    newDialog.close();
    if(narrow.matches)side(false);
    perform('create',{projectId:destination.value});
  };
  stop.onclick=()=>{
    if(!session?.running||hold||session.pending||session.history)return;
    target={id:session.id,turn:session.activeTurn};
    $('stopName').textContent=session.title;stopDialog.showModal();
  };
  $('cancelStop').onclick=()=>stopDialog.close();
  $('confirmStop').onclick=()=>{
    stopDialog.close();
    if(!target || target.id!==session?.id || target.turn!==session.activeTurn || session.pending || !session.running) {
      notify('任务已经变化，请重新核对。');return;
    }
    perform('stop',{confirm:true,turn:target.turn});
  };
  draft.oninput=()=>{setDraft();highlight();};
  function submit(){
    if(!canWrite()||!draft.value.trim())return;
    if(draft.value.length>12000){notify('消息过长，请分段发送。');return;}
    choose('chat');scrollBottom=true;
    perform('send',{text:draft.value});
  }
  send.onclick=submit;
  draft.onkeydown=e=>{
    if(e.isComposing || e.keyCode===229 || e.key!=='Enter' || e.shiftKey || e.altKey)return;
    if(!canWrite())return;
    e.preventDefault();if(!e.repeat)submit();
  };
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.repeat||newDialog.open||stopDialog.open||lookDialog.open||hub.visible)return;
    if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.code==='KeyN'){
      e.preventDefault();if(skin.canOpen)perform('open',{home:true});else notify('请在流眄设置里启用多窗口。');return;
    }
    if(e.ctrlKey&&e.altKey&&!e.shiftKey&&e.code==='KeyL'){e.preventDefault();hub.show();return;}
    if(!e.ctrlKey&&e.altKey&&!e.shiftKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();$(e.key==='ArrowLeft'?'goBack':'goForward').click();return;
    }
    if(e.key==='Escape' && narrow.matches && root.dataset.side==='open'){e.preventDefault();side(false,true);}
    if(!e.ctrlKey||e.altKey||e.shiftKey||e.repeat)return;
    const key=e.key.toLowerCase();
    if(key==='k'){
      e.preventDefault();side(true);search.focus();search.select();
    } else if(key==='b'){
      e.preventDefault();side(root.dataset.side!=='open',true);
    } else if(key==='n'){
      e.preventDefault();$('create').click();
    }
  });
  function copy(el){
    // Copy only the user's explicit text selection in this trusted document.
    const select=window.getSelection(),range=document.createRange();
    range.selectNodeContents(el);select.removeAllRanges();select.addRange(range);
    try{
      if(document.execCommand('copy')){select.removeAllRanges();notify('已复制消息。');return;}
    }catch{}
    notify('文字已选中，请按 Ctrl + C 复制。');
  }
  function drawHome(){
    if(!session?.home)return;
    let hero=$('welcome');
    if(!hero){
      hero=node('section','home');hero.id='welcome';
      hero.append(icon('orbit'),node('h2','','从这里开始'),node('p','muted','选择一段对话，或在项目里新建会话。'));
      const actions=node('div','homeActions'),create=node('button','primary','新会话'),find=node('button','outlined','找会话');
      create.id='homeNew';create.prepend(icon('dialog'));tip(create,'选择项目新建会话');
      find.id='homeFind';find.prepend(icon('search'));tip(find,'从侧栏查找会话');
      create.onclick=()=>$('create').click();
      find.onclick=()=>{side(true);search.focus();search.select();};
      actions.append(create,find);hero.append(actions);
      const recent=node('div','homeList');recent.id='recent';hero.append(recent);
      messages.replaceChildren(hero);chat.scrollTop=0;
    }
    const box=$('recent');
    if(list && !list.query){
      const fragment=document.createDocumentFragment();
      if(list.items.length){
        fragment.append(node('h3','muted','继续工作'));
        for(const item of list.items.slice(0,3)){
          const b=node('button','recent');
          tip(b,'继续会话 '+item.title);b.title=rowTip(item);
          b.append(icon(item.running?'sync':'dialog'),node('span','',item.title),node('small','',item.project||''));
          b.onclick=()=>{
            if(hold||!online)return;
            if(!emit({type:'select',id:item.id}))return;
            hold={kind:'select',id:item.id};paintControls();
          };fragment.append(b);
        }
      }else if(!list.projects.length)fragment.append(node('p','muted','先在 DSH 主窗中添加项目，就可以新建会话。'));
      box.replaceChildren(fragment);
    }else box.replaceChildren();
    paintControls();
  }
  function renderTranscript(data,reset){
    if(data.home){lastMessages='';drawHome();return;}
    const stamp=JSON.stringify([data.id,data.messages]);
    if(stamp===lastMessages&&!reset)return;
    const bottom=reset||scrollBottom;
    let oldTop=chat.scrollTop;
    const fragment=document.createDocumentFragment();
    if(!data.messages.length){
      const empty=node('div','welcome');
      empty.append(icon('orbit'),node('h2','',data.unavailable?'会话暂不可用':data.seq?'暂时没有可见对话':'今天想做些什么？'),
        node('p','muted',data.unavailable?'请在主窗口检查归档状态。':data.seq?'完整任务信息可在主窗查看。':'输入第一条消息，开始新的任务。'));
      fragment.append(empty);
    }
    for(const m of data.messages){
      const article=node('article',m.role==='user'?'user':'assistant');
      const body=node('div','body',m.text);body.dir='auto';
      const meta=node('div','meta');
      const who=m.role==='user'?'你':'助手';
      if(m.role!=='user')meta.append(icon('orbit'));
      meta.append(node('span','who',who));
      if(m.time)meta.append(node('time','',clocks.format(new Date(m.time))));
      const action=node('button','icon small');tip(action,'复制'+who+'的消息');
      action.setAttribute('data-lm-copy','');action.append(icon('copy'));action.onclick=e=>{if(e.isTrusted)copy(body);};
      meta.append(action);article.append(body,meta);fragment.append(article);
    }
    lastMessages=stamp;
    messages.replaceChildren(fragment);
    if(bottom){scrollBottom=true;if(activeTab==='chat')endScroll();}
    else chat.scrollTop=oldTop;
  }
  function renderActivity(data){
    const next=JSON.stringify([data.id,data.activity]);
    if(next===lastActivity)return;
    lastActivity=next;
    const list=data.activity.slice().reverse().map(item=>{
      const entry=node('li');entry.append(node('span','',item.label));
      if(item.time)entry.append(node('time','',clocks.format(new Date(item.time))));
      return entry;
    });
    if(!list.length)list.push(node('li','muted','暂无可显示的步骤'));
    $('timeline').replaceChildren(...list);
  }
  function renderSession(data){
    const first=!session,changed=session?.id!==data.id;
    if(session?.unavailable)notify('');
    const navigation=['earlier','latest','select','refresh','travel'].includes(hold?.kind);
    const created=hold?.kind==='create' && changed;
    const reset=changed || session?.unavailable || ['earlier','latest'].includes(hold?.kind);
    if(changed&&lookDialog.open)lookDialog.close();
    if(stopDialog.open && (data.id!==target?.id || data.activeTurn!==target?.turn || data.pending || !data.running)){
      stopDialog.close();notify('刚才的任务已结束或改变，无需停止。');
    }
    if(changed) {
      draft.value=drafts.get(data.id)||'';
      lastDraft=draft.value;
      choose('chat');
      if(created||hold?.kind==='travel')search.value='';
    }
    if(navigation && (hold.kind==='travel'?changed:(hold.kind!=='select'||hold.id===data.id)))hold=null;
    session=data;
    const signal=JSON.stringify([data.title,data.model,data.preset,data.effort]);
    if(signal!==lastSignal){
      lastSignal=signal;
      $('title').textContent=$('title').title=data.title;
      $('preset').hidden=!data.preset;
      $('preset').textContent=String(data.preset||'').trim().toLowerCase()==='standard'?'标准模式':data.preset||'';
      $('model').textContent=[data.model,data.effort].filter(Boolean).join(' · ')||'沿用会话配置';
      $('model').title=$('model').textContent+'，可在 DSH 主窗调整';
      document.title=data.title;
    }
    paintControls();highlight();
    renderActivity(data);renderTranscript(data,reset);caption();
    if(!first && changed && !hold && !narrow.matches && foreground)draft.focus({preventScroll:true});
    if(navigation && search.value.trim()!==(list?.query||''))reload();
  }
  function receive(data){
    if(!data||typeof data!=='object')return;
    switch(data.type){
      case 'windows':{
        const self=data.items?.find(row=>row.id===data.current);
        if(Number.isSafeInteger(self?.no)){windowNumber=String(self.no).padStart(2,'0')+'  ·  ';caption();}
        hub.update(data);break;
      }
      case 'windowError':if(hub.visible)hub.tell(data.message);else notify(data.message);break;
      case 'appearance':appearance(data);break;
      case 'visibility':
        foreground=!!data.focused;visible=!!data.visible;changeMotion();
        if(visible&&scrollBottom&&activeTab==='chat')endScroll();
        break;
      case 'session':renderSession(data);break;
      case 'list':populate(data);break;
      case 'row': updateRow(data);break;
      case 'unavailable':
        if(data.id===session?.id){
          if(stopDialog.open)stopDialog.close();
          if(lookDialog.open)lookDialog.close();
          session={...session,canSend:false,history:false,earlier:0,pending:0,running:false,
            seq:0,messages:[],activity:[],unavailable:true};
          renderTranscript(session,true);renderActivity(session);paintControls();
          notify('会话已归档或暂时不可用。可切换其他会话，当前草稿会保留。',true);
        }
        break;
      case 'link':
        online=!!data.online;
        if(!online)notify('主窗暂时断开，草稿仍在。已发出的请求不会自动重发。',true);
        else if(session)notify('');
        paintControls();break;
      case 'accepted':
        if(hold?.kind==='send' && hold.id===data.id){
          if(drafts.get(data.id)===hold.text)drafts.delete(data.id);
          if(session.id===data.id && draft.value===hold.text){draft.value='';lastDraft='';}
          hold=null;session.canSend=false;paintControls();caption();highlight();draft.focus();
        }
        break;
      case 'status':
        if(data.done){
          const restored=hold?.kind==='create';
          hold=null;listPending=false;catalog.removeAttribute('aria-busy');
          paintControls();caption();
          if(restored)draft.focus();
        }
        notify(data.text);break;
    }
  }
  if(!bridge){
    notify('请从 DSH Desktop 的会话菜单打开工作区。',true);return;
  }
  bridge.addEventListener('message',e=>receive(e.data));
  new ResizeObserver(()=>{if(scrollBottom && activeTab==='chat'&&visible)endScroll();}).observe(chat);
  emit({type:'ready',version:'1'});
})();
