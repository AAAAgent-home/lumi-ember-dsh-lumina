/*
 * 独立 Git 检出目录清单。优先展示分支、目录、文件风险和关联会话。
 * 清单仅发起检查。独立的危险操作只能确认单个预检目标，绝不提交路径、分支或强制参数。
 * 沿用原生 .lm-dialog 的 --lm-tone / --lm-page / --lm-br 与焦点恢复。
 */
function createLuminaTrees(api,ui) {
  const {node,button,check,select,dialog}=ui;
  const pageSize=20;
  const counts=[['staged','已暂存'],['unstaged','未暂存'],['untracked','未跟踪'],['ignored','已忽略']];
  const valid=value=>typeof value==='string' && !!value.trim();
  const absolute=value=>valid(value) && /^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\|\/)/.test(value) &&
    !/[\x00-\x1f\x7f]/.test(value) && !/(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(value);
  const known=value=>Number.isSafeInteger(value) && value>=0;
  const enabled=()=>api.enabled('worktree')===true;
  const note=message=>node('p','lm-dialog-note',message);
  const errorText=err=>String(err?.message || err || '宿主没有返回错误说明。');
  function mark(body,stage) {
    body.dataset.lmTrees=stage;
    body.parentElement.classList.add('lm-trees-dialog');
  }
  function pathKey(path) {
    if(!valid(path))return '';
    const win=/^[A-Za-z]:[\\/]|^\\\\/.test(path);
    const norm=win ? path.replaceAll('\\','/').toLowerCase() : path;
    return norm.replace(/\/+$/,'') || '/';
  }
  function bytes(size) {
    if(!known(size))return '大小未知';
    const units=['B','KiB','MiB','GiB','TiB','PiB'];
    let index=0;
    while(size>=1024 && index<units.length-1){size/=1024;index++;}
    return (index ? Number(size.toFixed(1)) : size)+' '+units[index];
  }
  function blockers(tree) {
    const out=new Set();
    if(!tree || !valid(tree.id) || !absolute(tree.directory) || !absolute(tree.mainDirectory)) {
      out.add('无法核实检出目录或主目录。');
    }
    const path=pathKey(tree?.directory),main=pathKey(tree?.mainDirectory);
    if(tree?.isMain===true || path==='/' || /^[a-z]:$/i.test(path) ||
       (path && (path===main || main.startsWith(path+'/'))))out.add('主目录及其上级目录禁止移除。');
    if(!valid(tree?.branch) || !valid(tree?.headCommit))out.add('无法核实分支或当前提交。');
    if(!known(tree?.sizeBytes))out.add('无法核实目录大小。');
    if(counts.some(([key])=>!known(tree?.[key])))out.add('部分文件状态未知。');
    if(tree?.staged>0 || tree?.unstaged>0 || tree?.untracked>0)out.add('存在未提交或未跟踪的文件。');
    if(tree?.ignored>0)out.add('存在被忽略的文件，移除可能丢失内容。');
    if(!Array.isArray(tree?.sessions))out.add('无法核实关联会话。');
    else for(const session of tree.sessions){
      if(session?.using===true)out.add('仍有会话使用该目录或其子目录。归档记录也会保留引用。');
      if(session?.running===true)out.add('关联会话仍在运行。');
      if(!valid(session?.id) || typeof session.using!=='boolean' || typeof session.running!=='boolean' ||
        typeof session.archived!=='boolean')out.add('关联会话的占用或活动状态未知。');
    }
    if(tree?.locked || tree?.inUse || tree?.busy || tree?.externalInUse)out.add('工作树已锁定或仍在使用。');
    if(tree?.unknown || tree?.externalUnknown || !Array.isArray(tree?.blockers))out.add('占用情况或工作树状态未能核实。');
    if(Array.isArray(tree?.blockers))for(const why of tree.blockers)out.add(valid(why) ? why : why?.message || '宿主报告了额外风险。');
    if(tree?.canClean!==true && !out.size)out.add('宿主未允许清理此工作树。');
    return [...out];
  }
  function identity(tree) {
    return JSON.stringify([tree.id,pathKey(tree.directory),pathKey(tree.mainDirectory),tree.branch,
      tree.headCommit,tree.sizeBytes,...counts.map(([key])=>tree[key])]);
  }
  function reviewedIdentity(tree) {
    return JSON.stringify([identity(tree),tree.sessions.map(row=>
      JSON.stringify([row.id,row.using,row.running,row.archived,row.owner])).sort()]);
  }
  function uniqueTrees(list) {
    const ids=new Map(),paths=new Map(),entries=[];
    for(const row of list) {
      const tree=row || {};
      const path=pathKey(tree.directory);
      const byId=valid(tree.id) && ids.get(tree.id),byPath=path && paths.get(path);
      let item=byId || byPath;
      if(item){
        if(identity(item.tree)!==identity(tree) || (byId && byPath && byId!==byPath)){
          const reason='同一工作树的多条记录不一致，请刷新核对。';
          item.reasons.add(reason);
          if(byPath)byPath.reasons.add(reason);
        }
      }else{
        item={tree,reasons:new Set(),sessions:new Map(),sessionsKnown:true};
        entries.push(item);
      }
      for(const warning of blockers(tree))item.reasons.add(warning);
      if(!Array.isArray(tree.sessions))item.sessionsKnown=false;
      for(const row of Array.isArray(tree.sessions)?tree.sessions:[]){
        if(!valid(row?.id)){item.reasons.add('关联会话记录不完整。');item.sessionsKnown=false;continue;}
        item.sessions.set(row.id,row);
      }
      if(valid(tree.id))ids.set(tree.id,item);
      if(path)paths.set(path,item);
    }
    return entries.map(({tree,reasons,sessions,sessionsKnown})=>{
      const linked=[...sessions.values()];
      const keywords=[tree.branch,tree.directory,tree.mainDirectory,tree.headCommit,
        ...linked.flatMap(row=>[row.title,row.id])].filter(valid).join('\n').toLowerCase();
      return {...tree,sessions:linked,sessionsKnown,reasons:[...reasons],keywords};
    });
  }
  function facts(body,values) {
    const list=node('dl','lm-tree-facts');
    for(const [key,value] of values)list.append(node('dt','',key),node('dd','',value || '未知'));
    body.append(list);
  }
  function warnings(body,items) {
    if(!items?.length)return;
    const list=node('div','lm-tree-warnings');
    for(const item of new Set(items))list.append(node('p','',item));
    body.append(list);
  }
  function countLine(row) {
    const summary=node('div','lm-tree-counts');
    for(const [key,label] of counts){
      const count=row[key];
      summary.append(node('span',count===0 ? '' : 'lm-tree-risk',label+' '+(known(count) ? count : '未知')));
    }
    return summary;
  }
  function linked(target,rows,finish) {
    const details=node('details','lm-tree-sessions');
    const archived=rows.filter(row=>row.archived).length;
    details.append(node('summary','','关联会话 '+rows.length+' 条'+(archived ? ' · 已归档 '+archived+' 条' : '')));
    const list=node('div','lm-tree-links');
    const add=button('查看更多关联会话',render);
    let position=0;
    function render(){
      const lines=document.createDocumentFragment();
      for(const row of rows.slice(position,position+pageSize)){
        const line=node('div','lm-tree-session');
        const state=[row.archived===true ? '已归档' : row.archived===false ? '未归档' : '归档状态未知',
          row.using===true ? '使用中' : row.using===false ? '历史关联' : '占用未知',
          row.running===true ? '运行中' : row.running===false ? '' : '活动状态未知'].filter(Boolean).join(' · ');
        const open=button(row.title || row.id,()=>finish({openId:row.id}),'lm-tree-link');
        open.title='在管理器中查看 '+row.id;
        line.append(open,note(state),node('code','',row.id));lines.append(line);
      }
      position+=pageSize;
      list.append(lines);
      add.hidden=position>=rows.length;
    }
    details.append(list,add);
    details.addEventListener('toggle',render,{once:true});
    target.append(details);
  }
  function card(tree,finish) {
    const row=node('article','lm-tree-entry');
    row.dataset.lmTreeId=tree.id || '';
    const eligible=!tree.reasons.length;
    row.dataset.lmClean=eligible ? 'inspect' : 'blocked';
    const heading=node('div','lm-tree-heading');
    heading.append(node('strong','',tree.branch || '分支未知'),node('span','lm-tree-size',bytes(tree.sizeBytes)));
    const code=node('code','lm-tree-directory',tree.directory || '检出目录未知');
    row.append(heading,code,countLine(tree));
    const details=node('details','lm-tree-details');
    details.append(node('summary','','主目录与提交'));
    facts(details,[['主目录',tree.mainDirectory],['当前提交',tree.headCommit]]);
    row.append(details);
    if(tree.sessions.length)linked(row,tree.sessions,finish);
    else row.append(note(tree.sessionsKnown ? '无关联会话' : '关联会话未知'));
    if(eligible){
      const action=button('检查清理条件',()=>finish({tree}),'lm-tree-review');
      action.title='重新核实 '+tree.directory;
      row.append(action);
    }else{
      const reason=node('div','lm-tree-protected');
      reason.append(node('strong','','已保护'),node('span','',tree.reasons.join(' ')));
      row.append(reason);
    }
    return row;
  }

  function retention(setting) {
    const box=node('div','lm-tree-retention');
    const value=setting===true ? '已开启' : setting===false ? '未开启' : '状态未知';
    box.append(node('strong','','归档时保留工作树 · '+value));
    const description='DSH 的 retainOnArchive 对同一服务的全部会话生效。';
    box.append(note(description+(setting===true ? '流眄不会更改共享设置。' :
      '请在 DSH 中启用后刷新核验。无法保证保留时，流眄将暂停受影响的归档操作。')));
    return box;
  }
  async function browse(state) {
    const controller=new AbortController();
    try {
      return await dialog({title:'管理 Git 工作树',cancel:'完成',
        detail:'清理只移除一个独立检出目录，保留主目录、分支、提交和会话。',
        render:({body,finish})=>{
          mark(body,'list');
          const status=node('div','lm-tree-status');
          const search=node('input');search.type='search';search.autocomplete='off';
          search.placeholder='搜索分支、路径、提交或会话';search.value=state.query;
          search.setAttribute('aria-label','搜索工作树');
          const filter=select([{id:'all',name:'全部状态'},{id:'inspect',name:'可检查清理条件'},{id:'blocked',name:'已保护'}],state.filter);
          filter.setAttribute('aria-label','清理状态');
          const refresh=button('刷新',reload);
          const toolbar=node('div','lm-tree-toolbar');
          toolbar.append(search,filter,refresh);
          const statusLine=note('');statusLine.setAttribute('role','status');
          const rows=node('div','lm-tree-list');
          const nav=node('div','lm-tree-nav');
          const prev=button('上一页',()=>{state.offset-=pageSize;render();body.scrollTop=0;});
          const next=button('下一页',()=>{state.offset+=pageSize;render();body.scrollTop=0;});
          nav.append(prev,next);
          body.append(status,toolbar,statusLine,rows,nav);
          let entries=[],loaded=false;
          function render(){
            if(!loaded)return;
            const query=state.query.trim().toLowerCase();
            const view=entries.filter(row=>(!query || row.keywords.includes(query)) &&
              (state.filter==='all' || (state.filter==='blocked')===!!row.reasons.length));
            state.offset=Math.max(0,Math.min(state.offset,Math.floor((view.length-1)/pageSize)*pageSize));
            const slice=view.slice(state.offset,state.offset+pageSize);
            const fragment=document.createDocumentFragment();
            for(const row of slice)fragment.append(card(row,finish));
            rows.replaceChildren(fragment);
            statusLine.textContent=view.length ?
              '共 '+view.length+' 个工作树'+(view.length>pageSize?'　显示 '+(state.offset+1)+'–'+(state.offset+slice.length):'') :
              entries.length ? '没有匹配的工作树。' : '未发现独立工作树。';
            nav.hidden=view.length<=pageSize;
            prev.disabled=state.offset===0;next.disabled=state.offset+pageSize>=view.length;
          }
          async function reload(){
            if(refresh.disabled || controller.signal.aborted)return;
            loaded=false;refresh.disabled=true;rows.replaceChildren();nav.hidden=true;
            status.replaceChildren();statusLine.textContent='正在核实工作树、文件和关联会话…';
            try{
              if(!enabled())throw Error('Git 工作树已关闭。');
              const result=await api.call('trees',{},controller.signal);
              if(controller.signal.aborted || !body.isConnected)return;
              if(!Array.isArray(result?.trees))throw Error('未能核实工作树清单。');
              entries=uniqueTrees(result.trees);
              if(state.last){
                const residual=entries.find(row=>row.id===state.last.id || pathKey(row.directory)===pathKey(state.last.directory));
                if(residual){
                  const message='宿主回报已移除，但清单中仍有该工作树。请核对实际目录，暂勿继续清理。';
                  residual.reasons.push(message);
                  warnings(status,[message]);
                }else{
                  const receipt=note('已确认移出清单　'+state.last.directory+'。分支、提交和会话已保留。');
                  receipt.setAttribute('role','status');
                  status.append(receipt);
                }
              }
              status.append(retention(result.retainOnArchive));
              if(Array.isArray(result.warnings))warnings(status,result.warnings);
              loaded=true;render();
            }catch(err){
              if(controller.signal.aborted || !body.isConnected)return;
              statusLine.textContent='无法核实工作树。请检查服务和权限后刷新。';
              warnings(status,[errorText(err)]);
            }finally{
              if(!controller.signal.aborted)refresh.disabled=false;
            }
          }
          search.addEventListener('input',()=>{state.query=search.value;state.offset=0;render();});
          filter.addEventListener('change',()=>{state.filter=filter.value;state.offset=0;render();});
          // Keep native dialog focus stable and cancel a late list request on close.
          queueMicrotask(reload);
        }});
    }finally{controller.abort();}
  }
  function feedback(tree,message,details={},title='已暂停清理') {
    return dialog({title,cancel:'返回清单',render:({body})=>{
      mark(body,'report');
      warnings(body,[message || '无法确认工作树状态。']);
      facts(body,[['检出目录',details.directory || tree.directory],['分支',details.branch || tree.branch]]);
      body.append(note('请根据实际状态重新核对。流眄不会强制移除目录或自动重试。'));
    }});
  }
  function consent(tree,plan) {
    return dialog({title:'仅移除此独立检出目录？',danger:true,cancel:'保留工作树',submit:'移除此目录',
      detail:'目录内的工作副本将被移除。主目录、Git 分支、提交和所有会话都将保留。',
      render:({body,accept,hint})=>{
        mark(body,'confirm');
        facts(body,[['将移除的目录',tree.directory],['占用空间',bytes(tree.sizeBytes)],['保留主目录',tree.mainDirectory],
          ['保留分支',tree.branch],['当前提交',tree.headCommit]]);
        body.append(countLine(tree));
        if(tree.sessions.length){
          const group=node('details','lm-tree-sessions');
          group.append(node('summary','','保留 '+tree.sessions.length+' 条已切离的历史关联会话'));
          group.addEventListener('toggle',()=>ui.reviewRows(group,tree.sessions),{once:true});
          body.append(group);
        }
        if(plan.message)body.append(note(plan.message));
        const tools=check('我已关闭使用此目录的编辑器、终端和其他工具，并确认可移除上述目录。');
        body.append(note('宿主无法代替你核实每个外部进程。仍有程序使用此目录时，请保留工作树。'),tools.wrap);
        accept.disabled=true;
        const validate=()=>{
          let warning='';
          if(!enabled())warning='Git 工作树模块已关闭。';
          else if(plan.expiresAt!=null && (!Number.isFinite(plan.expiresAt) || plan.expiresAt<=Date.now()))warning='预检已过期，请返回清单重新检查。';
          else if(blockers(tree).length || blockers(plan.tree).length || reviewedIdentity(tree)!==reviewedIdentity(plan.tree))warning='预检状态已变化，请重新核实。';
          hint(warning);
          accept.disabled=!tools.input.checked || !!warning;
          return !accept.disabled;
        };
        tools.input.addEventListener('change',validate);
        return validate;
      }});
  }
  async function cleanup(tree) {
    if(!enabled() || tree.reasons.length || blockers(tree).length)return false;
    let plan,submitted=false;
    try{
      try{plan=await api.call('cleanupPlan',{id:tree.id});}
      catch(err){await feedback(tree,errorText(err));return false;}
      if(!enabled() || plan?.status!=='ready' || plan?.canClean!==true || !valid(plan.token)) {
        await feedback(tree,plan?.message || '未得到安全清理许可。');
        return false;
      }
      const risks=blockers(plan.tree);
      if(risks.length || reviewedIdentity(tree)!==reviewedIdentity(plan.tree)) {
        await feedback(tree,risks.join(' ') || '目录、分支、提交、文件范围或关联会话已变化。请重新检查。');
        return false;
      }
      if(!await consent(tree,plan) || !enabled())return false;
      submitted=true;
      let result;
      try{
        result=await api.call('cleanup',{token:plan.token,targetIds:[tree.id],confirmed:true,userClosedTools:true});
      }catch(err){
        await feedback(tree,errorText(err),err,'未能核实清理结果');
        return false;
      }
      if(result?.status==='done' && result.id===tree.id && pathKey(result.directory)===pathKey(tree.directory) && result.branch===tree.branch) {
        return true;
      }
      const failed=result?.status==='partial' || result?.status==='done' || !result?.status;
      await feedback(tree,result?.status==='done' ? '回执与确认的目标不符。请核对实际目录与分支。' :
        result?.message || '未核实清理结果。',result || {},failed ? '未能核实完整清理结果' : '已暂停清理');
      return false;
    }finally{
      if(!submitted && valid(plan?.token)){
        try{await api.call('cancelPlan',{token:plan.token});}catch{ /* No deletion request is sent. */ }
      }
    }
  }
  let busy=false;
  return async function manage() {
    if(busy || ui.active)throw Error('请先完成当前操作。');
    busy=true;
    let changed=false;
    try{
      const state={query:'',filter:'all',offset:0};
      if(!enabled()){await api.openSettings({feature:'worktree'});return {changed};}
      while(enabled()){
        const choice=await browse(state);
        if(!choice)break;
        if(choice.openId){
          if(api.enabled('manager'))await api.openManager({sessionId:choice.openId});
          else await api.openSettings({feature:'manager'});
          break;
        }
        if(choice.tree && await cleanup(choice.tree)){
          changed=true;
          state.last=choice.tree;
        }
      }
      return {changed,completedIds:[]};
    }finally{busy=false;}
  };
}
