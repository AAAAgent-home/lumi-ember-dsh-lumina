// Use a native modal so the manager and the DSH composer become inert during review.
// An action is only committed by pressing the enabled submit button, never on close.
function createLuminaDialogs(api){
  let active=null,closed=false;
  function node(tag,cls,text){
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!=null)n.textContent=String(text);
    return n;
  }
  function button(text,fn,cls=''){
    const n=node('button','lm-control '+cls,text);n.type='button';
    if(fn)n.addEventListener('click',fn);
    return n;
  }
  function field(label,input){
    const n=node('label','lm-field');n.append(node('span','',label),input);return n;
  }
  function select(items,value){
    const n=node('select');
    for(const item of items)n.add(new Option(item.name??item.title??item.id,item.id));
    if(value!=null)n.value=value;
    return n;
  }
  function check(label,checked=false){
    const wrap=node('label','lm-dialog-check'),input=node('input');
    input.type='checkbox';input.checked=checked;wrap.append(input,node('span','',label));
    return {wrap,input};
  }
  function dialog({title,detail,submit,cancel='取消',danger=false,render}){
    if(active||closed)return Promise.reject(Error('请先完成当前操作。'));
    return new Promise((resolve,reject)=>{
      const prior=document.activeElement,box=node('dialog','lm-dialog');
      const heading=node('h2','',title);heading.id='lm-decision';
      box.setAttribute('aria-labelledby',heading.id);
      const body=node('div','lm-dialog-body'),actions=node('footer','lm-dialog-actions');
      const message=node('p','lm-dialog-message');
      message.hidden=true;message.setAttribute('role','alert');
      let settled=false;
      function finish(value,error){
        if(settled)return;
        settled=true;active=null;
        if(box.open)box.close();
        box.remove();
        if(prior?.isConnected)prior.focus({preventScroll:true});
        if(error)reject(error);else resolve(value);
      }
      function hint(text){message.textContent=text||'';message.hidden=!text;}
      const cancelButton=button(cancel,()=>finish(null));
      const accept=button(submit,null,danger?'lm-destructive':'lm-submit');
      actions.append(cancelButton);if(submit)actions.append(accept);
      const head=node('header','lm-dialog-head');head.append(heading);
      if(detail)head.append(node('p','',detail));
      box.append(head,body,message,actions);
      box.addEventListener('cancel',e=>{e.preventDefault();finish(null);});
      box.addEventListener('close',()=>finish(null));
      active=finish;
      try{
        const validate=render?.({body,actions,accept,hint,finish,cancelButton,title:heading,box})||(()=>true);
        accept.addEventListener('click',()=>{
          if(accept.disabled||settled)return;
          try{
            const value=validate();
            if(value!==false&&value!=null)finish(value);
          }catch(e){hint(e.message);}
        });
        document.body.append(box);box.showModal();
        (danger?cancelButton:body.querySelector('[autofocus],input:not(:disabled),select:not(:disabled),button:not(:disabled)')||cancelButton).focus({preventScroll:true});
      }catch(e){finish(null,e);}
    });
  }
  const activityName={turn:'对话运行中',subagent:'关联子代理运行中',job:'后台任务运行中',schedule:'有计划任务',other:'仍有活动'};
  function reviewRows(body,items,plan) {
    const list=node('ul','lm-review');
    const byId=new Map(items.map(row=>[row.id,row]));
    const parents=new Map((plan?.requiredParents||[]).map(row=>[row.id,row.title]));
    const flags=new Map();
    const mark=(ids,label)=>{for(const id of ids||[])flags.set(id,label);};
    if(plan){
      list.classList.add('lm-delete-list');
      mark(plan.attachedIds,'空闲 · 仍挂接');
      mark(plan.queuedIds,'有待处理输入');
      mark(plan.unknownIds,'状态未核实');mark(plan.readFailedIds,'读取不完整');mark(plan.missingIds,'缺失');
      mark(plan.runningIds,'运行中');
      for(const row of items)if(row.invalidAssociation)flags.set(row.id,'关联登记与会话记录不一致');
      mark(plan.blockingIds,plan.blockedReason==='reservation-failed'?'写锁占用':'需核对');
      for(const id of plan.windowIds||[])flags.set(id,[flags.get(id),'独立窗口占用'].filter(Boolean).join(' · '));
    }
    for(const row of items){
      const line=node('li');
      const title=node('strong','',row.title||row.id);
      const meta=[plan?.addedParents?.includes(row.id)?'新增父会话':row.relation==='sideConversation'?'侧对话':row.relation==='subagent'?'子代理':row.selected?'所选会话':'关联会话',
        row.archived?'已归档':'',!plan&&row.running===true?'正在运行':'',!plan&&row.missing?'缺失':'',!plan&&row.readFailed?'读取不完整':''].filter(Boolean);
      line.append(title,node('span','lm-review-type',meta.join(' · ')));
      if(plan){
        const flag=flags.get(row.id), parent=byId.get(row.via);
        if(row.via){
          const relation=parent?'父会话　'+(parent.title||parent.id):'父会话（本次未选）　'+(parents.get(row.via)||row.via);
          line.append(node('span','lm-review-parent',relation));
        }
        if(flag){
          const status=flag.startsWith('运行中')&&row.activityKinds?.length?
            flag.replace('运行中',row.activityKinds.map(key=>activityName[key]||'仍有活动').join('、')):flag;
          line.dataset.lmBlocked='';
          line.append(node('span','lm-review-blocked',status));
        }else if(row.registered&&!row.attached&&row.running===false){
          line.append(node('span','lm-review-parent','已登记 · 空闲'));
        }
      }
      line.append(node('code','',row.id));
      list.append(line);
    }
    body.append(list);
  }
  // 只发出用户明确选择的正常导航。保留管理器及勾选；切换后不自动预检、更不会执行。
  function offerSwitch(body,hint,items){
    const excluded=new Set(items.map(t=>t.id));
    const group=node('div','lm-delete-switch');
    const choose=button('切到其他会话',async()=>{
      choose.disabled=true;
      try{
        const data=await api.list({view:'active',limit:1000});
        if(!group.isConnected)return;
        const rows=(data.sessions||[]).filter(t=>!excluded.has(t.id)&&!t.archived&&!t.missing&&!t.readFailed&&
          !['subagent','side'].includes(t.origin)&&t.running===false);
        if(!rows.length){hint('未找到可切换的空闲会话。请保留选择，手动切到范围外的会话。');return;}
        const menu=select([{id:'',title:'选择待删范围外的空闲会话'},...rows.map(t=>({id:t.id,title:t.title||t.id}))],'');
        menu.setAttribute('aria-label','要切换到的会话');
        const switchTo=button('切换',async()=>{
          const id=menu.value;
          if(!id||excluded.has(id)||!rows.some(t=>t.id===id))return;
          switchTo.disabled=menu.disabled=true;
          try{
            await api.openSession(id);
            group.replaceChildren(node('p','lm-dialog-note','已请求切换。请等会话切换完成，再点“重新检查”。'));
          }catch(e){hint(e.message);switchTo.disabled=menu.disabled=false;}
        });
        switchTo.disabled=true;
        menu.addEventListener('change',()=>{switchTo.disabled=!menu.value;});
        group.replaceChildren(menu,switchTo);menu.focus();
      }catch(e){hint(e.message);}finally{choose.disabled=false;}
    });
    group.append(choose);body.append(group);
  }
  function pauseReview(plan,items,{after=false,requested=[]}={}){
    const detail=plan.message||plan.error||'无法核实全部目标。没有删除任何会话。';
    return dialog({title:after?'已停止删除':'已暂停整批删除',cancel:after?'返回核对':'保留所选会话',
      detail,submit:'重新检查',render:({body,finish,hint})=>{
        if(!after&&plan.releaseToken)body.append(button('释放空闲占用并复查',()=>finish('release')));
        if(plan.attachedIds?.length){
          if(typeof api.list==='function'&&typeof api.openSession==='function')offerSwitch(body,hint,items);
        }
        if(!after&&api.review&&api.enabled('manager')&&requested.length>0&&requested.length<=500&&
           (plan.attachedIds?.length||plan.windowIds?.length)){
          const stash=button('暂存勾选，稍后复查',async()=>{
            stash.disabled=true;
            try{
              const saved=await api.review.save(requested);
              api.report('已暂存 '+saved.count+' 条。重启后请在会话管理器中手动复查。');
              finish({status:'saved'});
            }catch(e){hint(e.message);stash.disabled=false;}
          });
          body.append(stash,node('p','lm-dialog-note','仅暂存原选的 '+requested.length+' 个会话 ID，有效期 24 小时。重启前请保存草稿，切到范围外并等待任务结束。重启后先打开会话管理器，暂不进入待删会话。'));
        }
        if((plan.windowIds?.length||plan.blockedReason==='windows/in-use'||plan.attachedIds?.length)&&
           api.desktopWindows?.()&&api.showWindowHub){
          body.append(button('打开窗口管理',()=>finish('windows')));
        }
        if(plan.requiredParentIds?.length){
          body.append(button('查看含父会话的删除范围',()=>finish('parents')));
        }
        if(plan.addedIds?.length)body.append(node('p','lm-dialog-note','新增关联　'+plan.addedIds.join('、')));
        if(plan.removedIds?.length)body.append(node('p','lm-dialog-note','已移出范围　'+plan.removedIds.join('、')));
        const shown=new Set(items.map(row=>row.id));
        const extras=[...(plan.blockingIds||[]),...(plan.runningIds||[]),...(plan.missingIds||[]),...(plan.unknownIds||[])].filter(id=>!shown.has(id));
        if(extras.length)body.append(node('p','lm-dialog-note','请核对　'+[...new Set(extras)].join('、')));
        if(items.length){
          if(after)body.append(node('p','lm-dialog-note','上次确认的清单'));
          reviewRows(body,items,plan);
        }
        body.append(node('p','lm-dialog-note','可返回取消勾选相应会话。重新检查只刷新清单，流眄不会停止任务或自动续删。'));
        return ()=>'retry';
      }});
  }
  async function remove(requested,{savedReview=false}={}){
    const original=new Set(requested);
    let ids=[...original];
    while(!closed){
      let plan;
      try{plan=await api.call('deletePlan',{ids});}
      catch(e){plan={blockedReason:e.code,message:e.message};}
      const items=plan.targets||[], count=items.length;
      const addedParents=ids.filter(id=>!original.has(id));
      if(addedParents.length){
        // 只允许补入当前仍是原选子代理祖先的记录。查看范围期间换父级也不能沿用旧父会话。
        const byId=new Map(items.map(t=>[t.id,t])), needed=new Set();
        for(const id of original){
          let row=byId.get(id);
          while(row?.relation==='subagent'&&row.via&&!needed.has(row.via)){
            needed.add(row.via);row=byId.get(row.via);
          }
        }
        if(items.length&&addedParents.some(id=>!needed.has(id))){
          if(plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
          const decision=await pauseReview({message:'父子关系已变化。请从原选会话重新检查，旧父会话不会保留在待删范围中。'},[]);
          if(decision!=='retry')return {status:'blocked'};
          ids=[...original];continue;
        }
      }
      const valid=plan.canDelete&&plan.status==='ready'&&plan.token&&count>0&&count===plan.confirmCount&&
        plan.selectedIds?.length===ids.length&&ids.every(id=>plan.selectedIds.includes(id)&&items.some(t=>t.id===id))&&
        new Set(items.map(t=>t.id)).size===count;
      if(!valid&&plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
      const result=valid?await confirmDelete({...plan,addedParents},items,savedReview):await pauseReview(plan,items,{requested:[...original]});
      if(plan.releaseToken){
        if(result==='release'){
          try{
            await api.call('releaseIdle',{token:plan.releaseToken,confirmed:true,targetIds:items.map(t=>t.id)});
          }catch(e){
            if(await pauseReview({message:e.message},items,{after:true})!=='retry')return {status:'blocked'};
          }
          continue;
        }
        api.call('cancelPlan',{token:plan.releaseToken}).catch(()=>{});
      }
      if(result==='retry'){ids=[...original];continue;}
      if(result==='parents'&&plan.requiredParentIds?.length){
        ids=[...new Set([...plan.requiredParentIds,...ids])];
        continue;
      }
      if(result==='windows')api.showWindowHub();
      return result?.status?result:{status:'blocked'};
    }
    return {status:'cancelled'};
  }
  async function confirmDelete(plan,items,savedReview){
    const count=items.length;
    const targets=items.map(t=>t.id);
    const extra=plan.addedParents.length;
    const originalCount=plan.selectedIds.length-extra;
    const source=savedReview?'本次复查暂存的 '+originalCount+' 条，未合并当前勾选。':
      (extra?'原选 ':'已选择 ')+originalCount+' 条，';
    const detail=source+(extra?'新增 '+extra+' 条父会话，':'')+'另含 ';
    const ask={title:'永久删除 '+count+' 条会话？',detail:detail+(count-plan.selectedIds.length)+' 条关联会话。请逐项核对。'};
    let submitted=false;
    try{
      const agreed=await dialog({...ask,danger:true,submit:'永久删除 '+count+' 条',render:({body,accept})=>{
        reviewRows(body,items,plan);
        const checkBox=check('我已核对完整清单。内容将直接删除，不经过回收站，无法撤销。');
        checkBox.input.addEventListener('change',()=>{accept.disabled=!checkBox.input.checked;});
        accept.disabled=true;
        const kept=plan.excludedForkIds?.length?'本次保留 '+plan.excludedForkIds.length+' 条未勾选的分叉。':'未勾选的普通分叉会保留。';
        body.append(node('p','lm-dialog-note',kept+'不删除工作目录、Git 工作树或分支。宿主逐组执行，遇到错误会停止，已完成的部分无法回滚。'),checkBox.wrap);
        return ()=>checkBox.input.checked;
      }});
      if(!agreed)return {status:'cancelled'};
      submitted=true;
      let result;
      try{
        result=await api.call('deleteExecute',{token:plan.token,confirmed:true,targetIds:targets});
      }catch(e){
        if(['windows/in-use','suite/busy','confirmation/invalid'].includes(e.code)){
          return pauseReview({blockedReason:e.code,message:e.message,windowIds:e.windowIds||[],
            blockingIds:e.sessionId&&!e.windowIds?.length?[e.sessionId]:[]},items,{after:true});
        }
        throw Error('未能核实删除结果，请刷新后核对清单。不会自动重试。'+e.message);
      }
      const completedIds=Array.isArray(result.deletedIds)?result.deletedIds:[];
      const ok=result.status==='deleted'&&completedIds.length===targets.length&&targets.every(id=>completedIds.includes(id));
      if(ok)api.report('已永久删除 '+completedIds.length+' 条会话。'+(result.warning||''));
      else if(!completedIds.length&&result.deleteCalls===0&&!result.unverifiedIds?.length&&!result.releaseFailedIds?.length)
        return pauseReview(result,items,{after:true});
      else await dialog({title:completedIds.length?'仅完成部分删除':'已停止删除',cancel:'返回核对',
        detail:result.message||result.error||'记录或状态有变化。请核对清单并重新确认。',render:({body,hint})=>{
          if(result.warning)hint(result.warning);
          for(const [label,rows] of [['正文已删除',completedIds],['保留或仍需核对',targets.filter(id=>!completedIds.includes(id))]]){
            if(rows.length){
              body.append(node('p','lm-dialog-note',label+'　'+rows.length+' 条'));
              reviewRows(body,items.filter(t=>rows.includes(t.id)),result);
            }
          }
        }});
      return {status:result.status,changed:completedIds.length>0,completedIds};
    }finally{
      if(!submitted&&plan.token)api.call('cancelPlan',{token:plan.token}).catch(()=>{});
    }
  }
  const variants=[['title','标题'],['sessionId','会话 ID'],['workingDirectory','当前工作目录'],['sessionLink','会话链接'],
    ['markdown','Markdown'],['lastRound','最近一轮对话'],['allUserQuestions','全部用户提问'],['allVisibleConversation','全部可见对话']];
  async function copy(id,variant){
    if(!variant)variant=await dialog({title:'复制会话内容',cancel:'取消',render:({body,finish})=>{
      const grid=node('div','lm-options');
      for(const [key,label] of variants)grid.append(button(label,()=>finish(key)));
      body.append(grid);
    }});
    if(!variant)return {};
    const key=variants.find(([k])=>k===variant);
    if(!key)throw Error('无法识别的复制选项。');
    const data=await api.call('copy',{id});
    if(data.sessionId!==id)throw Error('会话已变化，已取消复制。');
    let text=data[variant];
    if(variant==='sessionLink')text=api.sessionLink(id);
    else if(Array.isArray(text))text=text.map(row=>typeof row==='string'?row:(row.role==='user'?'用户':'助手')+'　'+row.text).join('\n\n');
    if(typeof text!=='string'||!text.trim())throw Error('所选内容为空，剪贴板保持不变。');
    try{
      await navigator.clipboard.writeText(text);
      api.report('已复制'+key[1]+(variant==='sessionLink'?'。可粘贴到本机流眄管理器搜索框打开。':''));
    }catch{
      await dialog({title:'请手动复制'+key[1],detail:'宿主没有允许写入剪贴板，使用 Ctrl+C 复制下方选中文本。',cancel:'完成',render:({body})=>{
        const area=node('textarea');area.autofocus=true;area.readOnly=true;area.value=text;area.rows=7;
        area.setAttribute('aria-label','要复制的内容');body.append(area);requestAnimationFrame(()=>area.select());
      }});
    }
    return {};
  }
  return {node,button,check,field,select,dialog,reviewRows,copy,remove,get active(){return !!active;},dispose(){closed=true;active?.(null);}};
}
