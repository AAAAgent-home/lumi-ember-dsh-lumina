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
  function reviewRows(body,items) {
    const list=node('ul','lm-review');
    for(const row of items){
      const line=node('li');
      const title=node('strong','',row.title||row.id);
      const meta=[row.relation==='sideConversation'?'侧对话':row.relation==='subagent'?'子代理':row.selected?'所选会话':'关联会话',
        row.archived?'已归档':'',row.running===true?'正在运行或已挂接':'',row.missing?'缺失':'',row.readFailed?'读取不完整':''].filter(Boolean);
      line.append(title,node('span','lm-review-type',meta.join(' · ')),node('code','',row.id));
      list.append(line);
    }
    body.append(list);
  }
  async function remove(ids){
    const plan=await api.call('deletePlan',{ids});
    const items=plan.targets||[],count=items.length;
    if(!plan.canDelete||plan.status!=='ready'||!plan.token||count===0||count!==plan.confirmCount){
      await dialog({title:'已暂停整批删除',cancel:'保留所选会话',
        detail:plan.message||plan.error||'无法核实全部目标。没有删除任何会话。',
        render:({body})=>{
          reviewRows(body,items);
          const extra=[...(plan.liveIds||[]),...(plan.runningIds||[]),...(plan.unknownIds||[]),...(plan.readFailedIds||[]),...(plan.missingIds||[])];
          if(extra.length)body.append(node('p','lm-dialog-note','需核实的会话　'+[...new Set(extra)].join('、')));
          body.append(node('p','lm-dialog-note','请手动处理后重新检查，或取消勾选相应会话。流眄不会停止任务或自动继续删除。'));
        }});
      return {status:'blocked'};
    }
    const targets=items.map(t=>t.id);
    const ask={title:'永久删除 '+count+' 条会话？',detail:'已选择 '+plan.selectedIds.length+' 条，另含 '+(count-plan.selectedIds.length)+' 条关联会话。请逐项核对。'};
    let submitted=false;
    try{
      const agreed=await dialog({...ask,danger:true,submit:'永久删除 '+count+' 条',render:({body,accept})=>{
        reviewRows(body,items);
        const checkBox=check('我已核对完整清单。内容将直接删除，不经过回收站，无法撤销。');
        checkBox.input.addEventListener('change',()=>{accept.disabled=!checkBox.input.checked;});
        accept.disabled=true;
        body.append(node('p','lm-dialog-note','不会删除普通分叉、工作目录或 Git 分支。宿主逐组执行，遇到错误会停止，已完成的部分无法回滚。'),checkBox.wrap);
        return ()=>checkBox.input.checked;
      }});
      if(!agreed)return {status:'cancelled'};
      submitted=true;
      let result;
      try{
        result=await api.call('deleteExecute',{token:plan.token,confirmed:true,targetIds:targets});
      }catch(e){
        throw Error('未能核实删除结果，请刷新后核对清单。不会自动重试。'+e.message);
      }
      const completedIds=Array.isArray(result.deletedIds)?result.deletedIds:[];
      const ok=result.status==='deleted'&&completedIds.length===targets.length;
      if(ok)api.report('已永久删除 '+completedIds.length+' 条会话。'+(result.warning||''));
      else await dialog({title:completedIds.length?'仅完成部分删除':'已停止删除',cancel:'返回核对',
        detail:result.message||result.error||'记录或状态有变化。请核对清单并重新确认。',render:({body})=>{
          for(const [label,rows] of [['已删除',completedIds],['保留或仍需核对',targets.filter(id=>!completedIds.includes(id))]]){
            if(rows.length)body.append(node('p','lm-dialog-note',label+'　'+rows.join('、')));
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
