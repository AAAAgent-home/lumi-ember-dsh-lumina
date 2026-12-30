// Shared by Desktop and the sandboxed workspace. All labels are plain text.
// snap contains only public, per-window ids. No host key is exposed to this UI.
function createLuminaWindowHub({send,canCreate,create,compact,hasSession}){
  const paths={
    compact:'M4 4h16v16H4zM4 9h16M8 13h8M8 16h5',
    tile:'M4 4h7v16H4zM14 4h6v16h-6z',
    cascade:'M4 13H2V3h13v2M9 9h12v12H9zM6 16V6h12',
    focus:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M8 12h8m-4-4v8',
    minimize:'M5 17h14',close:'M6 6l12 12M6 18 18 6',
    create:'M12 5v14M5 12h14',windows:'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M10 9v11',
  };
  function svg(key){
    const ns='http://www.w3.org/2000/svg';
    const icon=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
    p.setAttribute('d',paths[key]);icon.append(p);return icon;
  }
  const el=(tag,parent,text,cls)=>{
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text)n.textContent=text;
    parent?.append(n);return n;
  };
  function button(parent,code,name,label,action){
    const b=el('button',parent);
    b.type='button';b.dataset.windowAction=code;b.title=name;b.setAttribute('aria-label',name);
    b.append(svg(code));if(label)b.append(label);
    b.onclick=e=>{if(e.isTrusted&&!b.disabled)action(b);};
    return b;
  }
  const dialog=el('dialog',document.body,null,'lm-window-hub');
  dialog.setAttribute('aria-label','窗口管理');
  const top=el('div',dialog,null,'lm-wh-top');
  top.append(svg('windows'));const heading=el('h2',top,'窗口管理');heading.tabIndex=-1;
  const count=el('span',top,'','lm-wh-count');
  button(top,'close','关闭窗口管理','',()=>dialog.close());
  const tool=el('div',dialog,null,'lm-wh-tool');
  const launch=async(light=false)=>{
    if(!canCreate()||creating||state?.items.length>=6)return;
    const current=epoch;
    creating=true;draw();
    tell(light?'正在打开当前会话…':'正在打开空白工作区…');
    try{
      await (light?compact():create());
      if(current===epoch&&dialog.open)dialog.close();
    }catch(e){if(current===epoch)tell(e?.message||'请重试。');}
    finally{creating=false;draw();}
  };
  const add=button(tool,'create','新建工作区窗口','新建窗口',()=>launch());
  add.setAttribute('aria-keyshortcuts','Control+Shift+N');
  const light=compact&&button(tool,'compact','用轻量窗口打开当前会话','轻量打开',()=>launch(true));
  const tile=button(tool,'tile','平铺工作区窗口','平铺',()=>place('tile'));
  const cascade=button(tool,'cascade','层叠工作区窗口','层叠',()=>place('cascade'));
  const body=el('div',dialog,null,'lm-wh-body');
  const footer=el('p',dialog);footer.setAttribute('role','status');
  const statusDefault='关闭窗口会保留运行中的任务。平铺和层叠仅调整工作区窗口。';
  const tell=text=>{footer.textContent=text||statusDefault;};
  let state,rev=-1,anchor,epoch=0,creating=false;
  const slots=new Map();
  async function place(action,target){
    const n=epoch;
    try{
      const out=await send(action,target);
      if(n!==epoch||!dialog.open)return;
      if(out)update(out);
      if(['tile','cascade','focus'].includes(action)||state?.current===target&&target)dialog.close();
      else if(action==='close')tell('已请求关闭。有未发送的草稿时，请在对应窗口确认。');
      else if(action!=='refresh')tell();
    }catch(e){if(n===epoch)tell(e?.message||'请刷新窗口列表后重试。');}
  }
  function draw(){
    if(!dialog.open)return;
    const items=state?.items||[],number=items.filter(v=>v.workspace).length;
    count.textContent=state?items.length+' / 6':'…';
    add.disabled=creating||!canCreate()||items.length>=6;
    add.title=!canCreate()?'已暂停新建窗口，请检查多窗口开关和主窗连接':items.length>=6?'请先关闭一个窗口':'新建工作区窗口 · Ctrl + Shift + N';
    if(light){
      const selected=hasSession?.();
      light.disabled=add.disabled||!selected;
      light.title=selected?'用轻量窗口打开当前会话':'请先在主窗打开一条普通会话';
      dialog.dataset.lite=selected?'ready':'empty';
    }
    tile.disabled=cascade.disabled=number<2;
    // Never replace a live button between focus and activation. In particular,
    // UI Automation can wake an inactive window on the first press.
    const ids=new Set(items.map(v=>v.id));
    for(const [id,slot]of slots)if(!ids.has(id)){
      if(slot.row.contains(document.activeElement))heading.focus({preventScroll:true});
      slot.row.remove();slots.delete(id);
    }
    const blank=body.querySelector('.lm-wh-blank');
    if(!items.length){
      const empty=blank||el('div',body,null,'lm-wh-blank');
      if(!blank){
        el('strong',empty,'正在读取窗口…');
        el('p',empty,light?'新建窗口后可选择项目或会话。轻量窗口会直接打开主窗当前会话。':'打开空白工作区，再选项目或会话。主窗会停留在原处。');
      }
      empty.firstElementChild.textContent=state?'还没有独立窗口':'正在读取窗口…';
      return;
    }
    blank?.remove();
    for(const v of items){
      const current=state.current===v.id;
      let slot=slots.get(v.id);
      if(!slot){
        const row=el('div',body,null,'lm-wh-item');row.dataset.windowId=v.id;
        row.setAttribute('role','group');
        el('span',row,String(v.no).padStart(2,'0'),'lm-wh-no');
        const info=el('div',row,null,'lm-wh-info');
        const name=el('strong',info);name.dir='auto';
        const meta=el('span',info);
        slot={row,name,meta};
        for(const action of ['focus','minimize','close']){
          slot[action]=button(row,action,'','',()=>place(action,v.id));
        }
        slots.set(v.id,slot);
      }
      const {row,name,meta}=slot;
      if(name.title!==v.label){
        name.textContent=name.title=v.label;
        row.setAttribute('aria-label','窗口 '+v.no+' '+v.label);
      }
      row.dataset.self=String(current);row.dataset.live=String(!!v.running);
      const text=[current?'本窗口':v.workspace?'工作区':'轻量',v.minimized?'已最小化':v.focused?'前台':'',
        v.approval?'等待审批':v.running?'执行中':'',v.draft?'有草稿':''].filter(Boolean).join(' · ');
      if(meta.textContent!==text)meta.textContent=text;
      for(const [action,title]of [['focus',v.minimized?'还原':'定位'],['minimize','最小化'],['close','关闭']]){
        const b=slot[action],label=title+'窗口 '+v.no;
        if(b.title!==label){b.title=label;b.setAttribute('aria-label',label);}
        const disabled=action==='minimize'&&v.minimized||action==='focus'&&current;
        if(disabled&&b===document.activeElement)heading.focus({preventScroll:true});
        if(b.disabled!==disabled)b.disabled=disabled;
      }
    }
  }
  function update(next){
    if(!next||!Array.isArray(next.items)||next.version<rev)return;
    if(state&&rev===next.version&&state.items.length===next.items.length)return;
    state=next;rev=next.version;draw();
  }
  function show(){
    if(dialog.open)return;
    ++epoch;anchor=document.activeElement;dialog.showModal();tell();draw();
    heading.focus({preventScroll:true});
    void place('refresh');
  }
  dialog.onclose=()=>{++epoch;if(anchor?.isConnected)anchor.focus({preventScroll:true});anchor=null;};
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  };
  return {show,hide(){if(dialog.open)dialog.close();},update,draw,tell,refresh(){if(dialog.open)void place('refresh');},get visible(){return dialog.open;},
    dispose(){++epoch;dialog.remove();}};
}
