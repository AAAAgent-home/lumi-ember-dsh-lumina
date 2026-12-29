window.__ModuleLoader__.load({id:'@local/dsh-client-ui-skin-lumina-amber',factory:(require=()=>null)=>{
 const base='/skin-assets/lumina-amber/';
 const archiveEndpoint='/api/dsh/lumina-archive';
 const React=require('react');
 function registerLuminaSettings(ctx){
  if(!React||!ctx.slots?.inject)return;
  function LuminaSettingsSection({close}){
   const readEnabled=()=>window.__luminaGlobalSettings?.enabled!==false;
   const [enabled,setEnabled]=React.useState(readEnabled);
   const color='var(--dsw-alias-label-primary,var(--dsw-alias-label-1,#eceef8))';
   const muted='var(--dsw-alias-label-tertiary,var(--dsw-alias-label-2,#9ca3b8))';
   const border='var(--dsw-alias-border-l2,rgba(255,255,255,.12))';
   const controlBg='var(--dsw-alias-bg-module-platform,rgba(255,255,255,.06))';
   const activeBg='var(--dsw-alias-state-business-primary,#d89b4a)';
   const styles={
    section:{width:'100%',maxWidth:'760px',display:'flex',flexDirection:'column',color},
    header:{padding:'4px 0 14px'},
    title:{margin:0,color,fontSize:'16px',fontWeight:500,lineHeight:'24px'},
    lead:{maxWidth:'34em',margin:'4px 0 0',color:muted,fontSize:'13px',lineHeight:'20px'},
    row:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'24px',padding:'16px 0',borderTop:'.5px solid '+border,flexWrap:'wrap'},
    copy:{minWidth:0,display:'flex',flexDirection:'column',gap:'2px',flex:'1 1 220px'},
    label:{color,fontSize:'14px',fontWeight:500,lineHeight:'22px'},
    detail:{color:muted,fontSize:'12px',lineHeight:'18px'},
    switch:{boxSizing:'border-box',display:'inline-flex',alignItems:'center',gap:'10px',minHeight:'36px',padding:'0 14px 0 5px',border:'1px solid '+border,borderRadius:'8px',background:controlBg,color,font:'inherit',cursor:'pointer',whiteSpace:'nowrap'},
    track:{position:'relative',width:'32px',height:'18px',flex:'none',borderRadius:'999px',background:enabled?activeBg:'var(--dsw-alias-border-l3,rgba(255,255,255,.18))',transition:'background-color .16s ease'},
    thumb:{position:'absolute',left:'3px',top:'3px',width:'12px',height:'12px',borderRadius:'50%',background:enabled?'var(--dsw-alias-bg-layer-2,#fff)':'var(--dsw-alias-label-primary,#eceef8)',transform:enabled?'translateX(14px)':undefined,transition:'transform .16s ease,background-color .16s ease'},
    open:{boxSizing:'border-box',minHeight:'36px',padding:'0 14px',border:'1px solid '+border,borderRadius:'8px',background:controlBg,color,font:'inherit',cursor:'pointer',whiteSpace:'nowrap'},
   };
   React.useEffect(()=>{
    const sync=event=>setEnabled(event.detail?.enabled!==false);
    window.addEventListener('lumina:enabled',sync);
    return()=>window.removeEventListener('lumina:enabled',sync);
   },[]);
   const toggle=()=>{
    const next=!enabled;
    window.__luminaGlobalSettings?.setEnabled(next);
    setEnabled(next);
   };
   const open=()=>{
    close?.();
    window.__luminaGlobalSettings?.open();
   };
   return React.createElement('section',{className:'lumina-settings-section','aria-labelledby':'lumina-settings-section-title'},
    React.createElement('header',{className:'lumina-settings-section-header',style:styles.header},
     React.createElement('h2',{id:'lumina-settings-section-title',style:styles.title},'流眄 · 琥珀回路'),
     React.createElement('p',{style:styles.lead},'控制角色外观与全局界面设置。会话级外观仍可在侧栏“会话外观”中单独调整。')),
    React.createElement('div',{className:'lumina-settings-row',style:styles.row},
     React.createElement('div',{className:'lumina-settings-row-copy',style:styles.copy},
      React.createElement('strong',{style:styles.label},'流眄外观'),
      React.createElement('span',{style:styles.detail},enabled?'当前已启用':'当前已停用，界面恢复原生外观')),
     React.createElement('button',{
      type:'button',role:'switch','aria-checked':enabled,
      className:'lumina-settings-switch',style:styles.switch,onClick:toggle,
     },React.createElement('span',{className:'lumina-settings-switch-track','aria-hidden':'true',style:styles.track},React.createElement('i',{style:styles.thumb})),
      React.createElement('span',null,enabled?'停用流眄':'启用流眄'))),
    React.createElement('div',{className:'lumina-settings-row',style:styles.row},
     React.createElement('div',{className:'lumina-settings-row-copy',style:styles.copy},
      React.createElement('strong',{style:styles.label},'全局外观设置'),
      React.createElement('span',{style:styles.detail},'玻璃、主题、衣装、背景、角色状态与本地音乐')),
     React.createElement('button',{type:'button',className:'lumina-settings-open',style:styles.open,onClick:open},'流眄设置')));
  }
  ctx.slots.inject('settings.section',()=>ctx.slots.register({
   name:'settings.section',id:'lumina-amber',order:8,label:'流眄',
  },LuminaSettingsSection));
 }
 function mountSkin(ctx){
  const body=document.body;
  const owned=[];
  const marked=new Map();
  const attrs=['data-dsh-lumina-amber','data-lumina-theme','data-lumina-icons','data-lumina-active','data-lumina-panels','data-lumina-archive-open','data-lumina-sidebar-collapsed'];
  const originals=new Map(attrs.map(key=>[key,body.getAttribute(key)]));
  const make=(tag,id,parent)=>{const node=document.createElement(tag);if(id)node.id=id;if(parent)parent.append(node);return node;};
  const icon=(name)=>{const node=document.createElement('span');node.className='lumina-manager-icon';node.setAttribute('aria-hidden','true');node.style.setProperty('--lumina-action-icon',`url("${base}${name}.svg")`);return node;};

  const css=make('link','lumina-amber-style',document.head);
  css.rel='stylesheet';css.href=base+'skin.css';css.setAttribute('data-lumina-owned','');owned.push(css);
  const favicon=make('link','lumina-amber-favicon',document.head);
  favicon.rel='icon';favicon.type='image/png';favicon.href=base+'lumina-icon.png';favicon.setAttribute('data-lumina-owned','');owned.push(favicon);
  body.setAttribute('data-dsh-lumina-amber','');

  const scene=make('div','lumina-scene',body);scene.setAttribute('aria-hidden','true');owned.push(scene);
  const sceneImage=make('img','lumina-scene-image',scene);sceneImage.alt='';sceneImage.src=base+'everyday-observatory.webp';
  const circuitFrame=make('div','lumina-circuit-frame',body);circuitFrame.setAttribute('aria-hidden','true');owned.push(circuitFrame);
  const art=make('div','lumina-amber-art',body);art.setAttribute('aria-hidden','true');owned.push(art);
  const image=make('img','lumina-portrait',art);image.alt='';image.draggable=false;
  const brand=make('div','lumina-amber-brand',body);brand.textContent='LuminaEmber / AMBER CIRCUIT';brand.setAttribute('aria-hidden','true');owned.push(brand);

  const mascot=make('section','lumina-sidebar-mascot');mascot.setAttribute('aria-label','流眄 / LuminaEmber 外观装饰');owned.push(mascot);
  const wordmark=make('div','lumina-wordmark',mascot),mark=make('img','lumina-wordmark-icon',wordmark);mark.src=base+'lumina-icon.png';mark.alt='';
  make('span','lumina-wordmark-title',wordmark).textContent='LuminaEmber';
  make('span','lumina-wordmark-caption',mascot).textContent='AMBER CIRCUIT / 琥珀回路';
  const chibi=make('img','lumina-chibi',mascot);chibi.src=base+'everyday-mascot-normal.webp';chibi.alt='';chibi.draggable=false;
  make('div','lumina-mascot-note',mascot).textContent='一点微光，陪你把想法写完。';

  const archiveSlot=make('div','lumina-archive-slot');owned.push(archiveSlot);
  const archiveTrigger=make('button','lumina-archive-trigger',archiveSlot);
  archiveTrigger.type='button';archiveTrigger.setAttribute('aria-haspopup','dialog');archiveTrigger.setAttribute('aria-controls','lumina-archive-panel');archiveTrigger.setAttribute('aria-expanded','false');
  archiveTrigger.append(icon('archive'));
  const archiveTriggerLabel=make('span','lumina-archive-trigger-label',archiveTrigger);archiveTriggerLabel.textContent='归档与删除';
  const archiveCount=make('span','lumina-archive-count',archiveTrigger);archiveCount.textContent='0';archiveCount.hidden=true;

  const archiveLayer=make('div','lumina-archive-layer',body);archiveLayer.hidden=true;owned.push(archiveLayer);
  const archiveBackdrop=make('button','lumina-archive-backdrop',archiveLayer);archiveBackdrop.type='button';archiveBackdrop.setAttribute('aria-label','关闭归档清理');
  const archivePanel=make('section','lumina-archive-panel',archiveLayer);
  archivePanel.setAttribute('role','dialog');archivePanel.setAttribute('aria-modal','true');archivePanel.setAttribute('aria-labelledby','lumina-archive-title');
  const archiveHeader=make('header','lumina-archive-header',archivePanel);
  const archiveHeadingWrap=make('div','lumina-archive-heading-wrap',archiveHeader);
  make('span','lumina-archive-kicker',archiveHeadingWrap).textContent='AMBER CIRCUIT · ARCHIVE';
  make('h2','lumina-archive-title',archiveHeadingWrap).textContent='归档与删除';
  const archiveClose=make('button','lumina-archive-close',archiveHeader);archiveClose.type='button';archiveClose.setAttribute('aria-label','关闭归档清理');archiveClose.title='关闭';archiveClose.append(icon('close'));
  make('p','lumina-archive-lead',archivePanel).textContent='所有会话都可直接打开查看。已归档的会话可恢复或永久删除；删除只生成维护请求，退出 DSH 后才执行。';
  const archiveStatus=make('div','lumina-archive-status',archivePanel);archiveStatus.setAttribute('role','status');archiveStatus.setAttribute('aria-live','polite');
  const archiveList=make('ul','lumina-archive-list',archivePanel);
  const archiveFooter=make('footer','lumina-archive-footer',archivePanel);
  const archiveFooterNote=make('span','lumina-archive-footer-note',archiveFooter);archiveFooterNote.textContent='共享附件不会被一并删除';
  const archiveRefresh=make('button','lumina-archive-refresh',archiveFooter);archiveRefresh.type='button';archiveRefresh.textContent='刷新';

  const confirmLayer=make('div','lumina-delete-confirm',archiveLayer);confirmLayer.hidden=true;
  const confirmPanel=make('section','lumina-delete-confirm-panel',confirmLayer);
  confirmPanel.setAttribute('role','alertdialog');confirmPanel.setAttribute('aria-modal','true');confirmPanel.setAttribute('aria-labelledby','lumina-delete-confirm-title');
  make('h3','lumina-delete-confirm-title',confirmPanel).textContent='永久删除这个会话？';
  const confirmText=make('p','lumina-delete-confirm-text',confirmPanel);
  const confirmSession=make('strong','lumina-delete-confirm-session',confirmPanel);
  const confirmMeta=make('p','lumina-delete-confirm-meta',confirmPanel);
  const confirmError=make('div','lumina-delete-confirm-error',confirmPanel);confirmError.setAttribute('role','alert');confirmError.hidden=true;
  const confirmActions=make('div','lumina-delete-confirm-actions',confirmPanel);
  const confirmCancel=make('button','lumina-delete-cancel',confirmActions);confirmCancel.type='button';confirmCancel.textContent='取消';
  const confirmDelete=make('button','lumina-delete-confirm-action',confirmActions);confirmDelete.type='button';confirmDelete.textContent='永久删除';

  let dynamics=window.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base});
  let skinActive=true;
  const defaults={motion:true,mood:'auto',compute:'auto',tone:'auto',sceneChoice:'auto',progression:false,layout:'focus',outfit:'everyday',quiet:false,theme:'auto',mascot:true,mascotSize:180,scene:true,sceneStrength:42,sceneDuringChat:true,artwork:true,portrait:'everyday',size:280,opacity:55,icons:true,panels:true,archiveManager:true};
  let queued=false,disposed=false,archiveRequest,archiveItems=[],deleteTarget=null,deletePending=false,returnFocus=null;
  const iconNames=[[/^(插件市场|插件商店|plugin market)/i,'market'],[/^(插件|plugins)$/i,'plugins'],[/^(自动化任务|自动化|automations)/i,'clock'],[/^(上下文洞察|context)/i,'context'],[/^(更多|more)$/i,'more'],[/^(设置|settings)/i,'settings'],[/^(搜索|search)/i,'search'],[/^(新会话|新对话|new chat|new session)/i,'new']];

  let sidebarResize=null,observedSidebar=null;
  function sync(){
   if(disposed||!skinActive)return;
   const sidebar=document.querySelector('[data-slot="sidebar"]');
   const pane=document.querySelector("[data-slot='sidebar'] > :first-child");
   // The host's slot can be display:contents; measure/observe its real flex pane.
   const width=pane?.getBoundingClientRect?.().width??sidebar?.getBoundingClientRect?.().width;
   body.setAttribute('data-lumina-sidebar-collapsed',String(typeof width==='number'&&width<160));
   if(pane&&observedSidebar!==pane&&typeof ResizeObserver==='function'){sidebarResize?.disconnect();observedSidebar=pane;sidebarResize=new ResizeObserver(sync);sidebarResize.observe(pane);}
   if(pane){
    const anchor=pane.querySelector(":scope > [class*='logoRow'], :scope > [class*='topStrip']");
    if(mascot.parentElement!==pane){if(anchor)anchor.after(mascot);else pane.prepend(mascot);}
    if(archiveSlot.parentElement!==pane){mascot.after(archiveSlot);}
    for(const host of pane.querySelectorAll('button,a,[role="button"]')){
     if(host.closest('#lumina-sidebar-mascot,#lumina-archive-slot'))continue;
     const label=(host.getAttribute('aria-label')||host.getAttribute('title')||host.textContent||'').trim();
     const match=iconNames.find(([pattern])=>pattern.test(label));
     if(match&&host.querySelector('svg')){
      if(!marked.has(host))marked.set(host,host.getAttribute('data-lumina-icon'));
      if(host.getAttribute('data-lumina-icon')!==match[1])host.setAttribute('data-lumina-icon',match[1]);
     }
    }
   }
   dynamics?.placeCompact(pane,width);
   for(const row of document.querySelectorAll('[data-row-key^="session:"]')){
    row.setAttribute('data-lumina-session-row','');
    if(String(row.className).includes('archived'))row.setAttribute('data-lumina-archived-row','');
    else row.removeAttribute('data-lumina-archived-row');
   }
   const active=['active','settling'].includes(document.querySelector('[data-phase]')?.getAttribute('data-phase'));
   const value=String(active);
   if(body.getAttribute('data-lumina-active')!==value)body.setAttribute('data-lumina-active',value);
  }

  function setBadge(items){
   archiveCount.textContent=String(items.length);
   archiveCount.hidden=items.length===0;
   archiveTrigger.setAttribute('aria-label',items.length===0?'归档清理':'归档清理，'+items.length+' 个会话');
  }

  function formatDate(value){
   if(!Number.isFinite(value))return '时间未知';
   try{return new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(value));}
   catch{return '时间未知';}
  }

  function formatSize(value){
   if(!Number.isFinite(value))return '大小未知';
   if(value<1024)return value+' B';
   if(value<1024*1024)return (value/1024).toFixed(1)+' KiB';
   return (value/1024/1024).toFixed(1)+' MiB';
  }

  function renderArchive(items){
   archiveItems=items;
   archiveList.replaceChildren();
   setBadge(items.filter(item=>item.archived!==false));
   if(items.length===0){
    const empty=document.createElement('li');empty.id='lumina-archive-empty';empty.textContent='暂无会话';archiveList.append(empty);return;
   }
   for(const item of items){
    const archived=item.archived!==false;
    const row=document.createElement('li');row.className='lumina-archive-row';row.setAttribute('data-session-id',item.sessionId);
    if(archived)row.setAttribute('data-lumina-archived','');else row.setAttribute('data-lumina-active','');
    const copy=document.createElement('div');copy.className='lumina-archive-row-copy';
    const title=document.createElement('strong');title.className='lumina-archive-row-title';title.textContent=item.title||item.sessionId;title.title=item.title||item.sessionId;
    const meta=document.createElement('span');meta.className='lumina-archive-row-meta';meta.textContent=[archived?'已归档':'进行中',item.workspace,formatDate(item.createdAt),formatSize(item.sizeBytes),item.missing?'记录缺失':''].filter(Boolean).join(' · ');
    copy.append(title,meta);
    // Every row is readable in place; restoring and deleting stay separate affordances.
    const view=document.createElement('button');view.type='button';view.textContent='打开查看';view.addEventListener('click',()=>previewSession(item));
    const actions=document.createElement('div');actions.className='lumina-archive-row-actions';copy.append(actions);actions.append(view);
    // Reorder moves the row within the stored order; it never changes a path or a file.
    const up=document.createElement('button');up.type='button';up.className='lumina-archive-row-reorder';up.textContent='上移';up.title='上移一行';up.addEventListener('click',()=>reorderRow(item,-1));
    const down=document.createElement('button');down.type='button';down.className='lumina-archive-row-reorder';down.textContent='下移';down.title='下移一行';down.addEventListener('click',()=>reorderRow(item,1));
    const aiRenameButton=document.createElement('button');aiRenameButton.type='button';aiRenameButton.className='lumina-archive-row-ai-rename';aiRenameButton.textContent='AI 重命名';aiRenameButton.title='用会话当前模型生成 3 个候选标题';aiRenameButton.addEventListener('click',()=>aiRename(item));
    actions.append(up,down,aiRenameButton);
    if(archived){
     const restore=document.createElement('button');restore.type='button';restore.textContent='恢复会话';restore.disabled=item.missing===true;restore.addEventListener('click',async()=>{try{const r=await fetch(archiveEndpoint+'/restore',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Lumina-Delete':'confirm'},body:JSON.stringify({sessionId:item.sessionId})});if(!r.ok)throw new Error('恢复失败');await loadArchiveSessions();}catch(e){archiveStatus.textContent=e.message;}});actions.append(restore);
     const remove=document.createElement('button');remove.type='button';remove.className='lumina-archive-row-delete';remove.setAttribute('aria-label',`永久删除 ${item.title||item.sessionId}`);remove.title='永久删除';remove.append(icon('trash'));
     remove.addEventListener('click',()=>previewSession(item));
     row.append(copy,remove);
    }else{row.append(copy);}
    archiveList.append(row);
   }
  }

  let reviewed=null,previewAbort=null;const previewURLs=new Set(),mediaRequests=new Set();
  const clearPreviewMedia=()=>{for(const r of mediaRequests)r.abort();mediaRequests.clear();for(const url of previewURLs)URL.revokeObjectURL(url);previewURLs.clear();};
  const previewBox=make('section','lumina-archive-preview',archivePanel);previewBox.hidden=true;
  let previewNext=null;
  // Reading is open to every listed conversation. The delete affordance appears only when the
  // row is archived, so viewing never forces a restore and browsing never implies deletion.
  async function previewSession(item,offset=0){
   previewAbort?.abort();const controller=new AbortController();previewAbort=controller;
   if(offset===0){clearPreviewMedia();reviewed=null;previewBox.replaceChildren();previewBox.hidden=false;}
   try{const r=await fetch(archiveEndpoint+'/preview?sessionId='+encodeURIComponent(item.sessionId)+'&offset='+offset,{credentials:'same-origin',signal:controller.signal});const d=await r.json();if(!r.ok)throw new Error(d.message||'读取失败');
    if(controller.signal.aborted)return;
    if(offset===0){const h=make('h3',null,previewBox);h.textContent=item.title||item.sessionId;}
    for(const m of d.messages){const block=make('p',null,previewBox);block.textContent=(m.role==='user'?'你':'助手')+'：'+m.text+(m.attachments.length?'\n[附件类型：'+m.attachments.map(a=>typeof a==='string'?a:a.type).join('、')+']':'');}

    for(const m of d.messages)for(const a of m.attachments||[]){if(a.type!=='image')continue;const show=make('button',null,previewBox);show.type='button';show.textContent='查看图像附件';show.onclick=async()=>{show.disabled=true;const request=new AbortController();mediaRequests.add(request);try{const r=await fetch(archiveEndpoint+'/image?sessionId='+encodeURIComponent(item.sessionId)+'&seq='+m.seq+'&index='+a.index,{credentials:'same-origin',signal:request.signal});if(!r.ok)throw new Error('图像附件无法读取');const blob=await r.blob();if(request.signal.aborted)return;const url=URL.createObjectURL(blob);previewURLs.add(url);const img=make('img',null,previewBox);img.src=url;img.alt='归档会话图像附件';img.style.maxWidth='100%';show.hidden=true;}catch(e){if(e.name!=='AbortError')show.textContent=e.message;}finally{mediaRequests.delete(request);}};}
    if(d.missing){const n=make('p',null,previewBox);n.textContent='正文缺失，只能清理失效索引。';}
    reviewed=d.archived===true?{sessionId:item.sessionId,revision:d.revision}:null;previewNext=d.next;
    if(previewNext!==null){const more=make('button',null,previewBox);more.type='button';more.textContent='继续读取会话内容';more.onclick=()=>{more.remove();previewSession(item,d.next);};}
    if(d.archived===true){const confirm=make('button',null,previewBox);confirm.type='button';confirm.textContent='已查看，准备永久删除';confirm.onclick=()=>openDeleteConfirm(item);}
   }catch(e){if(e.name!=='AbortError'){const n=make('p',null,previewBox);n.textContent=String(e.message);}}
  }
  ctx.effect(()=>()=>{previewAbort?.abort();clearPreviewMedia();},'Lumina archived preview cleanup');
  // The panel lists every conversation so archived rows stay visible without a restore.
  // Falls back to the archived-only route when the host has no full listing yet.
  let archivedOnly=false;
  async function loadArchiveSessions(){
   if(disposed)return;
   archiveRequest?.abort();
   const controller=new AbortController();archiveRequest=controller;
   archiveStatus.removeAttribute('data-state');archiveStatus.textContent='正在读取会话…';archiveRefresh.disabled=true;
   try{
    const response=await fetch(archivedOnly?archiveEndpoint:archiveEndpoint+'/all',{credentials:'same-origin',headers:{Accept:'application/json'},signal:controller.signal});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){
     if(!archivedOnly&&response.status===404){archivedOnly=true;return loadArchiveSessions();}
     throw new Error(payload.message||'无法读取会话');
    }
    if(controller.signal.aborted)return;
    renderArchive(Array.isArray(payload.sessions)?payload.sessions:[]);
    const archived=archiveItems.filter(item=>item.archived!==false).length;
    archiveStatus.textContent=archiveItems.length===0?'':'已载入 '+archiveItems.length+' 个会话，其中 '+archived+' 个已归档';
   }catch(error){
    if(error?.name==='AbortError')return;
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{
    if(archiveRequest===controller)archiveRequest=undefined;
    archiveRefresh.disabled=false;
   }
  }

  // Reorder changes the stored order only; it never moves a path or a session file.
  async function reorderRow(item,direction){
   if(disposed)return;
   const index=archiveItems.findIndex(candidate=>candidate.sessionId===item.sessionId);
   if(index<0)return;
   const target=archiveItems[index+direction];
   if(!target)return;
   const body=item.workspace
    ?{kind:'session',workspaceId:item.workspaceId,sessionId:item.sessionId,beforeSessionId:target.sessionId}
    :{kind:'workspace',workspaceId:item.workspaceId,beforeWorkspaceId:target.workspaceId};
   if(!body.workspaceId){archiveStatus.textContent='该会话没有可排序的工作区归属';return;}
   archiveRefresh.disabled=true;
   try{
    const response=await fetch(archiveEndpoint+'/reorder',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'排序失败');
    await loadArchiveSessions();
   }catch(error){
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{archiveRefresh.disabled=false;}
  }

  // AI rename: ask the session's own model for three candidate titles, then let the
  // operator pick one. The candidate list is shown inline so the choice is explicit.
  let renameRequest=null;
  async function aiRename(item){
   if(disposed||renameRequest)return;
   renameRequest=new AbortController();
   archiveStatus.removeAttribute('data-state');archiveStatus.textContent='正在生成候选标题…';
   try{
    const response=await fetch(archiveEndpoint+'/ai-rename',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sessionId:item.sessionId}),signal:renameRequest.signal});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'生成失败');
    renderRenameCandidates(item,payload.candidates||[]);
   }catch(error){
    if(error?.name==='AbortError')return;
    archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');
   }finally{renameRequest=null;}
  }

  function renderRenameCandidates(item,candidates){
   const existing=document.getElementById('lumina-rename-candidates');
   if(existing)existing.remove();
   const box=document.createElement('div');box.id='lumina-rename-candidates';box.className='lumina-rename-candidates';
   const label=document.createElement('p');label.className='lumina-rename-label';label.textContent='选择一个标题：';box.append(label);
   for(const title of candidates){
    const option=document.createElement('button');option.type='button';option.className='lumina-rename-option';option.textContent=title;
    option.addEventListener('click',async()=>{
     option.disabled=true;
     try{
      const response=await fetch(archiveEndpoint+'/apply-rename',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sessionId:item.sessionId,title})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.message||'重命名失败');
      box.remove();
      await loadArchiveSessions();
      archiveStatus.setAttribute('data-state','success');archiveStatus.textContent='已重命名为：'+(payload.title||title);
     }catch(error){option.disabled=false;archiveStatus.textContent=String(error?.message||error);archiveStatus.setAttribute('data-state','error');}
    });
    box.append(option);
   }
   const cancel=document.createElement('button');cancel.type='button';cancel.className='lumina-rename-cancel';cancel.textContent='取消';
   cancel.addEventListener('click',()=>box.remove());box.append(cancel);
   archivePanel.append(box);
  }

  function openArchiveManager(){
   if(disposed||archiveLayer.hidden===false)return;
   returnFocus=document.activeElement;
   archiveLayer.hidden=false;archiveTrigger.setAttribute('aria-expanded','true');body.setAttribute('data-lumina-archive-open','');
   archiveStatus.removeAttribute('data-state');archiveClose.focus();loadArchiveSessions();
  }

  function closeDeleteConfirm(){
   if(deletePending)return;
   confirmLayer.hidden=true;deleteTarget=null;confirmError.hidden=true;confirmError.textContent='';
   archiveClose.focus();
  }

  function closeArchiveManager(){
   if(deletePending)return;
   previewAbort?.abort();clearPreviewMedia();reviewed=null;previewBox.hidden=true;
   archiveRequest?.abort();archiveRequest=undefined;
   confirmLayer.hidden=true;archiveLayer.hidden=true;archiveTrigger.setAttribute('aria-expanded','false');body.removeAttribute('data-lumina-archive-open');deleteTarget=null;
   if(returnFocus&&typeof returnFocus.focus==='function')returnFocus.focus();
   returnFocus=null;
  }

  function openDeleteConfirm(item){
   if(reviewed?.sessionId!==item.sessionId){previewSession(item);return;}
   deleteTarget=item;confirmError.hidden=true;confirmError.textContent='';
   confirmText.textContent='永久删除须在 DSH 退出后执行，避免残留索引；当前先记录已确认的维护请求。';
   confirmSession.textContent=item.title||item.sessionId;
   confirmMeta.textContent=[item.sessionId,item.workspace,formatDate(item.createdAt)].filter(Boolean).join(' · ');
   confirmLayer.hidden=false;confirmDelete.focus();
  }

  async function deleteSelectedSession(){
   if(deletePending||deleteTarget===null)return;
   deletePending=true;confirmDelete.disabled=true;confirmCancel.disabled=true;confirmDelete.textContent='正在记录确认…';confirmError.hidden=true;
   try{
    const response=await fetch(archiveEndpoint+'/delete',{
     method:'POST',credentials:'same-origin',
     headers:{'Content-Type':'application/json','Accept':'application/json','X-Lumina-Delete':'confirm'},
     body:JSON.stringify({sessionId:deleteTarget.sessionId,confirm:deleteTarget.sessionId,reviewed:true,revision:reviewed?.revision})
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.message||'删除失败');
    const deletedTitle=deleteTarget.title||deleteTarget.sessionId;
    deletePending=false;confirmLayer.hidden=true;deleteTarget=null;
    await loadArchiveSessions();
    archiveStatus.setAttribute('data-state','success');
    archiveStatus.textContent=payload.queued?payload.message+'\n'+(payload.command||''):payload.cleanupPending?`${deletedTitle} 已移除，暂存文件仍待清理`:`${deletedTitle} 已永久删除`;
   }catch(error){
    confirmError.hidden=false;confirmError.textContent=String(error?.message||error);
   }finally{
    deletePending=false;confirmDelete.disabled=false;confirmCancel.disabled=false;confirmDelete.textContent='永久删除';
   }
  }

  function onKeyDown(event){
   if(archiveLayer.hidden)return;
   if(event.key==='Escape'){event.preventDefault();if(confirmLayer.hidden)closeArchiveManager();else closeDeleteConfirm();return;}
   if(event.key!=='Tab')return;
   const scope=confirmLayer.hidden?archivePanel:confirmPanel;
   const focusable=[...scope.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((node)=>!node.disabled&&node.hidden!==true);
   if(focusable.length===0)return;
   const first=focusable[0],last=focusable[focusable.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }

  function suspend(){
   if(!skinActive)return;skinActive=false;dynamics?.dispose();dynamics=null;observer.disconnect();sidebarResize?.disconnect();observedSidebar=null;archiveRequest?.abort();window.removeEventListener('resize',sync);window.removeEventListener('keydown',onKeyDown);
   archiveLayer.hidden=true;confirmLayer.hidden=true;
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}marked.clear();
   for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   for(const node of owned)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  }
  function resume(){
   if(skinActive)return;skinActive=true;document.head.append(css,favicon);for(const node of [scene,circuitFrame,art,brand,archiveLayer])body.append(node);body.setAttribute('data-dsh-lumina-amber','');
   dynamics=window.LuminaDynamics?.mount(ctx,{scene,sceneImage,mascot,chibi,base});observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});window.addEventListener('resize',sync);window.addEventListener('keydown',onKeyDown);
  }
  function update(state){
   if(!state){suspend();return;}
   resume();
   const v={...defaults,...state.values},visible=v.quiet!==true&&state.visibility?.schedule!==false;
   body.setAttribute('data-lumina-theme',['light','dark'].includes(v.theme)?v.theme:'auto');
   body.setAttribute('data-lumina-icons',String(v.icons!==false&&v.quiet!==true));body.setAttribute('data-lumina-panels',String(v.panels!==false));
   scene.hidden=!visible||v.scene===false;scene.setAttribute('data-during-chat',String(v.sceneDuringChat===true));
   circuitFrame.hidden=v.quiet===true;
   scene.style.setProperty('--lumina-scene-opacity',String(Math.max(10,Math.min(95,Number(v.sceneStrength)||42))/100));
   art.hidden=!visible||v.artwork!==true;brand.hidden=v.quiet===true;mascot.hidden=!visible||v.mascot===false;
   archiveSlot.hidden=v.archiveManager===false;
   if(archiveSlot.hidden&&!archiveLayer.hidden)closeArchiveManager();
   mascot.style.setProperty('--lumina-mascot-size',Math.max(100,Math.min(240,Number(v.mascotSize)||180))+'px');mascot.setAttribute('data-motion',String(v.motion===true));
   image.src=base+(v.outfit==='field'?'field-portrait.webp':'everyday.webp');art.style.width=Math.max(160,Math.min(400,Number(v.size)||280))+'px';art.style.opacity=String(Math.max(10,Math.min(70,Number(v.opacity)||55))/100);art.style.setProperty('--lumina-art-width',art.style.width);art.style.setProperty('--lumina-art-opacity',art.style.opacity);sync();
   dynamics?.update({values:v,visibility:state.visibility});
  }

  archiveTrigger.addEventListener('click',openArchiveManager);
  archiveClose.addEventListener('click',closeArchiveManager);
  archiveBackdrop.addEventListener('click',closeArchiveManager);
  archiveRefresh.addEventListener('click',loadArchiveSessions);
  confirmCancel.addEventListener('click',closeDeleteConfirm);
  confirmDelete.addEventListener('click',deleteSelectedSession);
  window.addEventListener('keydown',onKeyDown);

  const observer=new MutationObserver(records=>{
   if(queued||disposed||!records.some(record=>!record.target.closest?.('#lumina-sidebar-mascot,#lumina-archive-slot,#lumina-archive-layer,#lumina-scene,#lumina-amber-art,[data-chat-flow]')))return;
   queued=true;queueMicrotask(()=>{queued=false;sync();});
  });
  observer.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});
  window.addEventListener('resize',sync);

  const definition={protocol:2,skinId:'lumina-amber',title:'流眄 · 琥珀回路',settings:[
   {key:'glassOpacity',type:'range',label:'阅读玻璃填充',defaultValue:92,min:80,max:100,step:1,unit:'%'},
   {key:'glassBlur',type:'range',label:'玻璃模糊',defaultValue:16,min:0,max:24,step:2,unit:'px'},
   {key:'particleCount',type:'select',label:'琥珀微光粒子',defaultValue:'6',options:[{value:'0',label:'关闭'},{value:'6',label:'少量'},{value:'12',label:'轻盈'}]},
   {key:'quiet',type:'boolean',label:'简洁模式（隐藏小人、背景与立绘）',defaultValue:false},
   {key:'theme',type:'select',label:'页面配色',defaultValue:'auto',options:[{value:'auto',label:'跟随 DSH'},{value:'light',label:'银白 · 日间'},{value:'dark',label:'墨灰 · 夜间'}]},
   {key:'outfit',type:'select',label:'流眄衣装（人物、场景与片头）',defaultValue:'everyday',options:[{value:'everyday',label:'常服'},{value:'field',label:'外勤 · 夹克长裤 / 低马尾'}]},
   {key:'motionEdition',type:'select',label:'片头动效版本',defaultValue:'standard',options:[{value:'standard',label:'标准版'},{value:'remotion',label:'Remotion 动效版'}]},
   {key:'mascot',type:'boolean',label:'侧栏小流眄',defaultValue:true},
   {key:'mascotSize',type:'range',label:'小流眄 高度',defaultValue:180,min:100,max:240,step:10,unit:'px',visibleWhen:{key:'mascot',values:[true]}},
   {key:'motion',type:'boolean',label:'角色微动画',defaultValue:true},
   {key:'scene',type:'boolean',label:'主页面 · 观测室背景',defaultValue:true},
   {"key": "layout", "type": "select", "label": "实用布局", "defaultValue": "immersive", "options": [{"value": "immersive", "label": "沉浸观测室"}, {"value": "focus", "label": "专注工作台"}, {"value": "compact", "label": "紧凑维护台"}]},
   {"key": "sceneChoice", "type": "select", "label": "背景场景", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动"}, {"value": "observatory", "label": "观测室微动"}, {"value": "wide", "label": "全幅观测室"}, {"value": "circuit", "label": "琥珀回路"}]},
   {"key": "tone", "type": "select", "label": "背景时段", "defaultValue": "auto", "options": [{"value": "auto", "label": "跟随本地时间"}, {"value": "day", "label": "日间"}, {"value": "dusk", "label": "暮色"}, {"value": "night", "label": "夜间"}]},
   {"key": "mood", "type": "select", "label": "小流眄 精神底态", "defaultValue": "auto", "options": [{"value": "auto", "label": "时间与连续使用"}, {"value": "energetic", "label": "精力充沛"}, {"value": "normal", "label": "平常"}, {"value": "tired", "label": "疲惫"}]},
   {"key": "compute", "type": "select", "label": "运算效果上限", "defaultValue": "auto", "options": [{"value": "auto", "label": "自动 · 缺失时显示未知"}, {"value": "normal", "label": "轻量运算"}, {"value": "high", "label": "超频"}]},
   {key:'progression',type:'boolean',label:'连续使用渐变（支持当前会话覆盖）',defaultValue:false},
   {key:'sceneStrength',type:'range',label:'背景可见度',defaultValue:42,min:10,max:95,step:2,unit:'%',visibleWhen:{key:'scene',values:[true]}},
   {key:'sceneDuringChat',type:'boolean',label:'对话中保留背景（文字区自动衬底）',defaultValue:true},
   {key:'icons',type:'boolean',label:'琥珀回路导航图标',defaultValue:true},
   {key:'panels',type:'boolean',label:'主题面板与输入框',defaultValue:true},
   {key:'archiveManager',type:'boolean',label:'侧栏归档清理入口',defaultValue:true},
   {key:'artwork',type:'boolean',label:'角色陪伴立绘',defaultValue:true},
   {key:'size',type:'range',label:'立绘大小',defaultValue:280,min:160,max:400,step:20,unit:'px',visibleWhen:{key:'artwork',values:[true]}},
   {key:'opacity',type:'range',label:'立绘透明度',defaultValue:55,min:10,max:70,step:2,unit:'%',visibleWhen:{key:'artwork',values:[true]}},
   {key:'schedule',type:'visibility-schedule',label:'人物与背景显示时段',defaultValue:{enabled:false,outside:'visible',ranges:[]}}
  ],apply:update};

  update({values:defaults,visibility:{}});
  mountStandalone(ctx,definition);
  if(typeof fetch==='function')loadArchiveSessions();

  ctx.effect(()=>()=>{
   dynamics?.dispose();disposed=true;observer.disconnect();sidebarResize?.disconnect();window.removeEventListener('resize',sync);archiveRequest?.abort();window.removeEventListener('keydown',onKeyDown);
   for(const [host,original]of marked){if(original===null)host.removeAttribute('data-lumina-icon');else host.setAttribute('data-lumina-icon',original);}
   marked.clear();for(const row of document.querySelectorAll('[data-lumina-session-row],[data-lumina-archived-row]')){row.removeAttribute('data-lumina-session-row');row.removeAttribute('data-lumina-archived-row');}
   for(const node of owned)node.remove();
   for(const [attr,value]of originals){if(value===null)body.removeAttribute(attr);else body.setAttribute(attr,value);}
  },'lumina complete skin cleanup');
 }
 function apply(ctx){
  // DSH may retain a discoverable client package after its server bundle is disabled.
  // Mount presentation only while this skin's own fixed asset route is actually active.
  if(typeof fetch!=='function'){mountSkin(ctx);return;}
  let cancelled=false;const request=new AbortController();
  ctx.effect(()=>()=>{cancelled=true;request.abort();},'Lumina activation probe cleanup');
  fetch(base+'skin.css',{method:'HEAD',credentials:'same-origin',cache:'no-store',signal:request.signal}).then(r=>{if(r.ok&&!cancelled){try{mountSkin(ctx);registerLuminaSettings(ctx);}finally{mountBoot(ctx);}}}).catch(()=>{});
 }
 return {inject:['layout','slots'],apply};
}});
