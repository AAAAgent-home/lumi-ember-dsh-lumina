/*
 * 先确定来源、截止点和新会话设置，再核对目标目录与文件。仅最后的确认可以创建分叉。
 * 沿用主线 dialog、--lm-tone 和 --lm-br。文件按页展开，用户标签与路径只写 textContent。
 */
function createLuminaFork(api,ui) {
  const {node,button,field,select,check,dialog}=ui;
  const pageSize=60;
  const valid=s=>typeof s==='string' && !!s.trim();
  const seq=n=>Number.isSafeInteger(n) && n>=0;
  const role=m=>m.role==='user' ? '用户' : '助手';
  const text=e=>String(e?.message || e || '宿主没有返回详细信息。');
  const note=s=>node('p','lm-dialog-note',s);
  const enabled=key=>api.enabled(key)===true;
  const cancelled=()=>({status:'cancelled',changed:false});
  const destinationLabels={current:'当前工作区',project:'其他项目',worktree:'新 Git 工作树'};
  const openingLabels={current:'在当前窗口打开',new:'在新窗口打开',later:'仅创建，稍后打开'};
  const presetName=row=>row?.name && row.name!==row.id ? row.name+' · '+row.id : row?.id;
  const modelName=row=>(row?.name && row.name!==row.model ? row.name+' · ' : '')+row.provider+' / '+row.model;
  const labels=map=>Object.entries(map).map(([id,name])=>({id,name}));
  const route=items=>new Map(items.map(item=>[item.id,item]));
  function mark(body,step) {
    body.dataset.lmFork=step;
    body.parentElement.classList.add('lm-fork-dialog');
  }
  function facts(body,entries) {
    const list=node('dl','lm-fork-facts');
    for(const [key,value] of entries) {
      if(value==null || value==='')continue;
      const dd=node('dd','',value);
      dd.dir='auto';
      list.append(node('dt','',key),dd);
    }
    body.append(list);
  }
  function warnings(body,lines) {
    const unique=[...new Set((lines || []).filter(valid))];
    if(!unique.length)return;
    const list=node('div','lm-fork-warnings');
    for(const warning of unique)list.append(node('p','',warning));
    body.append(list);
  }
  function pair(first,second) {
    const box=node('div','lm-fork-pair');
    box.append(first,second);
    return box;
  }
  function back(actions,finish,save) {
    const edit=button('返回修改',()=>{save();finish({back:true});},'lm-fork-back');
    actions.prepend(edit);
  }
  function choices(items,selected,placeholder) {
    const list=select([{id:'',name:placeholder},...items],selected || '');
    list.options[0].disabled=true;
    if(list.selectedIndex<0)list.value='';
    return list;
  }
  function featureLink(feature,buttonText,finish) {
    return button(buttonText,()=>finish({feature}),'lm-fork-link');
  }
  async function configuration(id,data,draft) {
    const {source,models,presets,workspaces,messages,defaultCutoffSeq}=data;
    const others=workspaces.filter(w=>w.id!==source.projectId && valid(w.path));
    const workspace=workspaces.find(w=>w.id===source.projectId);
    const presetMap=route(presets);
    const gitEnabled=enabled('worktree'),windowEnabled=enabled('multiWindow');
    const gitAvailable=gitEnabled && data.gitAvailable===true;
    return dialog({title:'分叉会话',detail:'为新会话选择历史和配置。源会话、模型默认值和原工作目录保持不变。',
      submit:'核对分叉',render:({body,hint,accept,finish})=>{
        mark(body,'options');
        const origin=node('div','lm-fork-source');
        origin.append(node('strong','',draft.title || workspace?.title || '源会话'),node('code','',id));
        body.append(origin);
        warnings(body,data.warnings);

        const history=choices([],null,'选择要包含的截止消息');
        const search=node('input');search.type='search';search.placeholder='搜索消息内容或事件编号';
        search.setAttribute('aria-label','搜索截止消息');
        const snippet=note('');
        const searchLine=node('div','lm-fork-find');
        let offset=0;
        const newer=button('较新消息',()=>{offset-=pageSize;renderHistory(history.value);});
        const earlier=button('更早消息',()=>{offset+=pageSize;renderHistory(history.value);});
        const searchStatus=note('');
        searchStatus.setAttribute('role','status');
        searchLine.append(search,newer,earlier);
        searchLine.hidden=messages.length<=pageSize;
        searchStatus.hidden=searchLine.hidden;
        const historyBox=node('div','lm-fork-history');
        historyBox.append(searchLine,searchStatus,field('历史截止位置',history),snippet);
        body.append(historyBox);
        const messagesBySeq=new Map(messages.map(item=>[String(item.seq),item]));
        const newest=[...messages].reverse();
        function renderHistory(value) {
          history.replaceChildren(new Option('选择要包含的截止消息',''));
          history.options[0].disabled=true;
          if(seq(defaultCutoffSeq))history.add(new Option('最近已完成轮次 · 事件 #'+defaultCutoffSeq,'latest'));
          const query=search.value.trim().toLowerCase();
          const matched=query ? newest.filter(m=>('#'+m.seq+' '+role(m)+' '+m.text).toLowerCase().includes(query)) : newest;
          const visible=matched.slice(offset,offset+pageSize);
          const pinned=messagesBySeq.get(value);
          const extra=pinned && !visible.includes(pinned);
          if(extra)visible.unshift(pinned);
          for(const m of visible) {
            const line='#'+m.seq+' · '+role(m)+' · '+String(m.text || '[非文本消息]').slice(0,68);
            history.add(new Option(line,String(m.seq)));
          }
          history.value=value;
          if(history.selectedIndex<0)history.value='';
          earlier.disabled=matched.length<=offset+pageSize;
          newer.disabled=offset===0;
          searchStatus.textContent=(matched.length ? '从新到旧　'+(offset+1)+'–'+Math.min(offset+pageSize,matched.length)+' / '+matched.length :
            '没有匹配的消息。')+(extra ? '　已保留所选消息。' : '');
        }
        renderHistory(draft.history);
        search.addEventListener('input',()=>{offset=0;renderHistory(history.value);refresh();});

        const model=choices(models.map((row,index)=>({id:String(index),name:modelName(row)})),draft.model,'请选择可用模型');
        const preset=choices(presets.map(p=>({id:p.id,name:presetName(p)})),draft.preset,'请选择 Agent 预设');
        body.append(pair(field('新会话模型',model),field('Agent 预设',preset)));
        const dest=select(labels(destinationLabels),draft.destination);
        const opening=select(labels(openingLabels),draft.opening);
        body.append(pair(field('分叉位置',dest),field('创建后',opening)));
        const project=choices(others.map(w=>({id:w.id,name:w.title || w.path})),draft.project,'请选择已注册项目');
        const projectField=field('目标项目',project);
        const path=note('');
        const base=node('input');base.type='text';base.value=draft.base; base.autocomplete='off';
        base.placeholder='HEAD 或本地提交哈希';
        const baseField=field('起始提交',base);
        const settingsGit=featureLink('worktree','前往设置启用 Git 工作树',finish);
        const settingsWindow=featureLink('multiWindow','前往设置启用多窗口',finish);
        body.append(projectField,path,baseField,settingsGit,settingsWindow);

        function refresh(){
          const target=others.find(w=>w.id===project.value);
          const git=dest.value==='worktree',other=dest.value==='project';
          const selected=messagesBySeq.get(history.value);
          const cutoff=history.value==='latest' ? defaultCutoffSeq : selected?.seq;
          const message=selected || (seq(cutoff) ? newest.find(m=>m.seq<=cutoff) : null);
          snippet.textContent=message ? '包含 #'+message.seq+' '+role(message)+'　'+message.text :
            !messages.length ? '源会话没有可继承的消息。' :
            defaultCutoffSeq==null ? '暂无已完成轮次，请明确选择一条消息。' : '包含所选消息，之后的对话不会继承。';
          projectField.hidden=!other;
          baseField.hidden=!git || !gitAvailable;
          settingsGit.hidden=!git || gitEnabled;
          settingsWindow.hidden=opening.value!=='new' || windowEnabled;
          path.textContent=git ? '源仓库　'+source.workingDirectory+'。下一步核对新分支、目录和文件。' :
            '工作目录　'+(other ? target?.path || '请先选择目标项目' : source.workingDirectory);
          const disabledGit=git && !gitAvailable;
          const disabledWindow=opening.value==='new' && !windowEnabled;
          let reason='';
          if(disabledGit)reason=!gitEnabled ? 'Git 工作树已关闭，可前往设置启用。' : '宿主未挂载工作树服务，请改选普通工作区。';
          else if(disabledWindow)reason='多窗口已关闭，可前往设置启用。';
          else if(other && !others.length)reason='没有其他已注册且有本地目录的项目。';
          else if(git && !/^(?:HEAD|[0-9a-fA-F]{7,64})$/.test(base.value.trim()))reason='请输入 HEAD 或 7 至 64 位本地提交哈希。';
          else if(!models.length || !presets.length)reason='缺少可用模型或 Agent 预设，无法创建分叉。';
          hint(reason);
          accept.textContent=git ? '预览工作树' : '核对分叉';
          accept.disabled=!!reason || !seq(cutoff) || !message || !model.value ||
            !presetMap.has(preset.value) || (other && !target);
        }
        for(const el of [history,model,preset,dest,opening,project])el.addEventListener('change',refresh);
        base.addEventListener('input',refresh);
        refresh();
        return ()=>{
          refresh();
          if(accept.disabled)return false;
          const selected=models[Number(model.value)];
          if(!selected || !valid(selected.provider) || !valid(selected.model))return false;
          Object.assign(draft,{history:history.value,model:model.value,preset:preset.value,
            destination:dest.value,project:project.value,opening:opening.value,base:base.value.trim()});
          const target=dest.value==='project' ? others.find(w=>w.id===project.value) : workspace;
          const cutoff=history.value==='latest' ? defaultCutoffSeq : messagesBySeq.get(history.value).seq;
          const request={model:selected.model,provider:selected.provider,agentPreset:preset.value,
            targetProjectId:target?.id || source.projectId};
          if(history.value!=='latest')request.cutoffSeq=cutoff;
          return {request,cutoff,message:newest.find(m=>m.seq<=cutoff),
            target:target?.title || request.targetProjectId,
            directory:dest.value==='project' ? target.path : source.workingDirectory,
            preset:presetName(presetMap.get(preset.value)),model:modelName(selected)};
        };
      }});
  }

  // Keep large snapshots bounded. Page changes only rebuild this small list, retaining exact file names in a Set.
  function files(body,label,list,selected,onChange) {
    const details=node('details','lm-fork-files');
    const summary=node('summary'),content=node('div','lm-fork-content');
    const nav=node('div','lm-fork-find'),filter=node('input');
    const rows=node('div','lm-fork-paths');
    filter.type='search';filter.placeholder='按路径筛选';filter.setAttribute('aria-label','筛选'+label);
    let start=0,view=list;
    const previous=button('上一页',()=>{start-=pageSize;render();});
    const next=button('下一页',()=>{start+=pageSize;render();});
    const status=node('span','lm-dialog-note');
    nav.append(previous,status,next);
    function caption(){
      summary.textContent=label+' · '+(selected ? '已选 '+selected.size+' / ' : '')+list.length;
    }
    function render(){
      const fragment=document.createDocumentFragment();
      for(const path of view.slice(start,start+pageSize)){
        if(selected) {
          const option=check(path,selected.has(path));
          option.input.addEventListener('change',()=>{
            if(option.input.checked)selected.add(path);else selected.delete(path);
            caption();
            onChange();
          });
          fragment.append(option.wrap);
        } else fragment.append(node('code','',path));
      }
      if(!view.length)fragment.append(note('没有匹配的路径。'));
      previous.disabled=start===0;
      next.disabled=start+pageSize>=view.length;
      status.textContent=(start+1)+'–'+Math.min(start+pageSize,view.length)+' / '+view.length;
      nav.hidden=view.length<=pageSize;
      rows.replaceChildren(fragment);
      rows.scrollTop=0;
    }
    filter.addEventListener('input',()=>{
      const q=filter.value.toLowerCase();
      view=list.filter(s=>s.toLowerCase().includes(q));
      start=0;render();
    });
    if(list.length>12)content.append(filter);
    content.append(rows,nav);
    details.append(summary,content);body.append(details);caption();
    if(selected && list.length<=10){details.open=true;render();}
    else details.addEventListener('toggle',render,{once:true});
  }
  function transfer(body,git,prior) {
    const staged=check('带入已暂存修改（'+git.staged.length+'）',prior?.includeStaged ?? true);
    const unstaged=check('带入未暂存修改（'+git.unstaged.length+'）',prior?.includeUnstaged ?? true);
    const selected=new Set();
    const summary=note('');
    const update=()=>{
      const a=staged.input.checked ? git.staged.length : 0;
      const b=unstaged.input.checked ? git.unstaged.length : 0;
      summary.textContent='将带入　已暂存 '+a+' 项 · 未暂存 '+b+' 项 · 未跟踪 '+selected.size+' 项';
    };
    body.append(node('strong','lm-fork-heading','带入本地改动'),pair(staged.wrap,unstaged.wrap));
    staged.input.addEventListener('change',update);
    unstaged.input.addEventListener('change',update);
    if(git.staged.length)files(body,'已暂存文件',git.staged);
    if(git.unstaged.length)files(body,'未暂存文件',git.unstaged);
    if(git.untracked.length){
      body.append(note(prior?.untrackedSelected.length ? '已更新文件预览。请重新勾选需要的未跟踪文件。' :
        '未跟踪文件默认不带入。请逐项选择需要的文件。'));
      files(body,'未跟踪文件',git.untracked,selected,update);
    }
    body.append(summary);update();
    return ()=>({token:git.token,includeStaged:staged.input.checked,includeUnstaged:unstaged.input.checked,
      untrackedSelected:[...selected]});
  }
  function review(id,draft,plan,git) {
    return dialog({title:git ? '核对独立工作树' : '核对分叉',submit:'创建分叉',
      detail:'只为新会话设置工作目录和模型。请确认历史范围和目标项目。',
      render:({body,actions,hint,finish})=>{
        mark(body,'review');
        let readTransfer;
        back(actions,finish,()=>{if(readTransfer)draft.transfer=readTransfer();});
        facts(body,[['源会话',draft.title || id],['截止位置','事件 #'+plan.cutoff+' · 含 #'+plan.message.seq+' '+role(plan.message)+'　'+plan.message.text],
          ['目标项目',plan.target],['工作目录',git?.directory || plan.directory],['模型',plan.model],['Agent 预设',plan.preset],
          ['创建后',openingLabels[draft.opening]]]);
        if(git){
          facts(body,[['源仓库',git.workingDirectory],['原分支',git.sourceBranch || '分离的 HEAD'],['新分支',git.branch],
            ['起始提交',git.baseCommit],['当前 HEAD',git.headCommit]]);
          warnings(body,git.warnings);
          readTransfer=transfer(body,git,draft.transfer);
          body.append(note('仅更改新会话的工作目录。预览到 '+new Date(git.expiresAt).toLocaleTimeString('zh-CN')+' 有效。'));
        }
        return ()=>{
          if(git && !enabled('worktree')){hint('Git 工作树已关闭。请返回修改分叉方式。');return false;}
          if(git && git.expiresAt<=Date.now()){hint('文件预览已过期。请返回修改并重新预览。');return false;}
          if(draft.opening==='new' && !enabled('multiWindow')){hint('多窗口已关闭。请返回修改打开方式。');return false;}
          // A window ticket must be captured in this input event, before any await or RPC.
          const ticket=draft.opening==='new' ? api.windowIntent() : undefined;
          return {ticket,request:{...plan.request,...(readTransfer ? {git:readTransfer()} : {})}};
        };
      }});
  }
  async function blocked(error,preview=false) {
    const partial=!!error?.partial || !!error?.sessionId;
    await dialog({title:partial ? '分叉未全部完成' : preview ? '无法预览分叉' : '分叉未完成',
      cancel:'返回核对',render:({body})=>{
        mark(body,'error');
        warnings(body,[text(error)]);
        facts(body,[['新记录 ID',error?.sessionId],['工作目录',error?.directory],
          ['计划分支',error?.branch],['残留分支',error?.residualBranch===null ? '宿主未检测到' : error?.residualBranch]]);
        if(!preview)body.append(note('请核对会话列表和工作树的实际状态。不会自动重试、清理文件或切换到源目录。'));
      }});
    return {status:partial ? 'partial' : 'blocked',changed:partial,completedIds:[]};
  }
  function inspectGit(git,id) {
    const names=['staged','unstaged','untracked'];
    if(git?.sessionId!==id || !valid(git.token) || !Number.isFinite(git.expiresAt) ||
      git.expiresAt<=Date.now() || !valid(git.directory) || !valid(git.workingDirectory) || !valid(git.baseCommit) ||
      !valid(git.headCommit) || !valid(git.branch) || names.some(key=>!Array.isArray(git[key]) || !git[key].every(valid))) {
      throw Error('工作树预览缺失、过期或与源会话不符。请重新核对。');
    }
  }
  function verify(result,id,plan,git,request) {
    const hasId=valid(result?.sessionId) && result.sessionId!==id;
    const mismatch=()=>Object.assign(Error('分叉回执与已核对的历史、模型、预设、项目或文件范围不一致。已停止自动打开。'),
      {partial:true,sessionId:hasId ? result.sessionId : null,directory:result?.workingDirectory,branch:result?.git?.branch});
    if(!hasId || result.cutoffSeq!==plan.cutoff || !Number.isSafeInteger(result.messageCount) || result.messageCount<1 ||
      result.model!==request.model || result.provider!==request.provider ||
      result.agentPreset!==request.agentPreset || result.projectId!==request.targetProjectId ||
      !valid(result.workingDirectory) || !!result.git!==!!git)throw mismatch();
    if(git){
      const actual=result.git;
      const same=(files,expected)=>{
        if(!Array.isArray(files) || files.length!==expected.length)return false;
        const returned=new Set(files);
        return expected.every(name=>returned.has(name));
      };
      if(!actual.ok || !actual.sourceUnchanged || actual.baseCommit!==git.baseCommit ||
        actual.branch!==git.branch || actual.directory!==git.directory ||
        !same(actual.staged,request.git.includeStaged ? git.staged : []) ||
        !same(actual.unstaged,request.git.includeUnstaged ? git.unstaged : []) ||
        !same(actual.untracked,request.git.untrackedSelected))throw mismatch();
    }
  }

  async function completed(result,draft,ticket) {
    const id=result.sessionId,git=result.git;
    let method=draft.opening;
    const summary='已创建分叉 '+id+'，截止事件 #'+result.cutoffSeq+'，包含 '+result.messageCount+' 条消息。';
    let seen=false;
    for(;;){
      let problem='',navigate=false;
      if(method!=='later') {
        try{
          if(method==='new')await api.openWindow(id,ticket);
          else { await api.openSession(id);navigate=true; }
        }catch(err){problem=text(err);}
        if(!problem && (!git || seen)) {
          api.report(summary);
          return {changed:true,status:'done',navigate};
        }
      }
      const canOpen=method==='later' || !!problem;
      const decision=await dialog({title:problem ? '分叉已创建，打开失败' : '分叉已创建',
        detail:'截止事件 #'+result.cutoffSeq+' · 已继承 '+result.messageCount+' 条消息',
        submit:canOpen ? '在当前窗口打开' : null,cancel:'完成',
        render:({body,actions,finish,hint,accept})=>{
          mark(body,'complete');
          if(problem)warnings(body,[problem,'新会话已保留。再次打开只使用下方 ID，不会重复创建分叉。']);
          facts(body,[['新会话 ID',id],['工作目录',result.workingDirectory],['模型',modelName(result)],
            ['Agent 预设',result.agentPreset],['目标项目',result.projectId]]);
          if(git) {
            facts(body,[['已创建分支',git.branch],['起始提交',git.baseCommit]]);
            body.append(node('strong','lm-fork-heading','实际带入范围'));
            const keys=[['staged','已暂存文件'],['unstaged','未暂存文件'],['untracked','未跟踪文件']];
            body.append(note(keys.map(([key,label])=>label+' '+git[key].length+' 项').join(' · ')));
            for(const [key,label] of keys)if(git[key].length)files(body,label,git[key]);
          }
          if(canOpen && enabled('multiWindow')) {
            const retry=button(method==='new' ? '重新打开新窗口' : '在新窗口打开',()=>{
              if(!enabled('multiWindow')){hint('多窗口已关闭。');return;}
              try{finish({opening:'new',ticket:api.windowIntent()});}catch(err){hint(text(err));}
            });
            actions.insertBefore(retry,accept);
          }
          return ()=>({opening:'current'});
        }});
      if(!decision)return {status:'done',changed:true,navigate};
      seen=true;
      method=decision.opening;
      ticket=decision.ticket;
    }
  }
  let busy=false;
  return async function fork(id,options={}) {
    if(!valid(id))throw Error('请选择要分叉的会话。');
    if(busy || ui.active)throw Error('请先完成当前分叉或对话框操作。');
    busy=true;
    try{
      let data;
      try{
        data=await api.call('forkOptions',{id});
        if(data?.source?.id!==id || !valid(data.source.workingDirectory) ||
          !['models','presets','workspaces','messages'].every(key=>Array.isArray(data[key])) ||
          !data.messages.every(m=>seq(m.seq)))throw Error('无法核实源会话、工作目录或已保存的历史。');
      }catch(err){return blocked(err,true);}
      const {source,models,presets}=data;
      const modelIndex=models.findIndex(m=>m.model===source.model && m.provider===source.provider);
      const draft={
        title:source.title || (options.session?.id===id && options.session.title) || options.displayTitle || '',
        destination:Object.hasOwn(destinationLabels,options.destination) ? options.destination : 'current',
        opening:options.newWindow ? 'new' : 'current',
        history:options.cutoffSeq!==undefined ? String(options.cutoffSeq) : options.chooseMessage ? '' : 'latest',
        model:modelIndex<0 ? '' : String(modelIndex),
        preset:presets.some(p=>p.id===source.agentPreset) ? source.agentPreset : '',
        base:'HEAD',project:'',
      };
      for(;;){
        const plan=await configuration(id,data,draft);
        if(!plan)return cancelled();
        if(plan.feature){await api.openSettings({feature:plan.feature});return cancelled();}
        let git;
        if(draft.destination==='worktree'){
          try{
            git=await api.call('gitPreview',{id,options:{baseCommit:draft.base}});
            inspectGit(git,id);
          }catch(err){return blocked(err,true);}
        }
        const approved=await review(id,draft,plan,git);
        if(!approved)return cancelled();
        if(approved.back)continue;
        let result;
        try {
          result=await api.call('fork',{id,options:approved.request,expectedCutoffSeq:plan.cutoff});
          verify(result,id,plan,git,approved.request);
        }catch(err){return blocked(err);}
        return await completed(result,draft,approved.ticket);
      }
    }finally{busy=false;}
  };
}
