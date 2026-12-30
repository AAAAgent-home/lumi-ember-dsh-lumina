/*
 * 共用原生 dialog 处理单条行与管理器批量操作。主信息为被选会话、影响范围和目标。
 * 仅主线的确认按钮允许写入。沿用 --lm-page / --lm-tone / --lm-br 和宿主焦点恢复。
 */
function createLuminaOrganize(api,ui) {
  const {node,button,check,field,select,dialog,reviewRows} = ui;
  const labels = {section:'移至分区',tags:'管理标签',move:'移至项目',archive:'归档',restore:'恢复'};
  const validId = value => typeof value === 'string' && !!value.trim() && value === value.trim();
  const clean = value => String(value || '').trim().normalize('NFC');
  const validName = name => !!name && name.length <= 64 && !/[\x00-\x1f\x7f]/.test(name);
  const errorText = err => String(err?.message || err || '宿主没有返回错误说明。');
  const cancelled = () => ({status:'cancelled',changed:false,completedIds:[]});
  const note = text => node('p','lm-dialog-note',text);
  const rowTitle = row => row.title || row.id;
  function review(body,rows,label='核对会话') {
    body.dataset.lmOrganize='';
    if (!rows.length) return;
    if (rows.length === 1 && label === '核对会话') {
      const row=rows[0],head=node('div','lm-org-target');
      head.append(node('strong','',rowTitle(row)),node('code','',row.id));
      body.append(head);
      return;
    }
    const details=node('details','lm-org-list');
    details.append(node('summary','',label+' · '+rows.length+' 条'));
    const render=()=>reviewRows(details,rows.map(row=>({...row,selected:true})));
    if(rows.length<=4){details.open=true;render();}
    else details.addEventListener('toggle',render,{once:true});
    body.append(details);
  }
  function pair(body,entries) {
    const meta=node('dl','lm-org-meta');
    for(const [label,value] of entries)meta.append(node('dt','',label),node('dd','',value || '未提供'));
    body.append(meta);
  }
  async function reportIncomplete(rows,reason,completedIds=[],status='blocked',changed=false) {
    const done = new Set(completedIds);
    await dialog({
      title:done.size ? '已完成 '+done.size+' 条，仍需核对 '+(rows.length-done.size)+' 条' : '操作未完成',
      detail:reason || '请刷新后核对会话状态。',cancel:'返回核对',
      render:({body})=>{
        review(body,rows.filter(row=>!done.has(row.id)),'保留选择');
        review(body,rows.filter(row=>done.has(row.id)),'已完成');
        body.append(note('不会自动重试。请核对实际状态后再决定是否继续。'));
      },
    });
    return {status,changed:changed || done.size>0,completedIds:[...done]};
  }
  function uncertain(rows,err) {
    // Refresh the data, retaining every unverified selection. Never resubmit a write.
    return reportIncomplete(rows,'未能核实写入结果。'+errorText(err),[],'partial',true);
  }
  async function targets(ids,opts) {
    const map = new Map();
    for(const row of [...(opts.sessions || []),opts.session])if(row?.id)map.set(row.id,row);
    const result=[];
    for(const id of ids) {
      const row=map.get(id) || await api.call('source',{id});
      if(row?.id!==id)throw Error('宿主返回的会话 ID 与所选目标不一致，已停止操作。');
      result.push({...row,title:row.title || (ids.length===1 ? opts.displayTitle : '')});
    }
    return result;
  }
  async function classify(rows,payload,message,noChange,created='') {
    const ids=rows.map(row=>row.id);
    let result;
    try { result=await api.classify({...payload,ids}); }
    catch(err) { return uncertain(rows,(created ? '已新建分区「'+created+'」，请核对会话归属。' : '')+errorText(err)); }
    const changed=result?.changedIds;
    // classify is atomic. No-op rows are intentionally absent from changedIds.
    const requests=new Set(ids);
    if(result?.op!==payload.op || !Array.isArray(changed) || changed.some(id=>!requests.has(id))) {
      return uncertain(rows,'分类回执与提交的会话不一致。');
    }
    api.report(changed.length ? message+' · '+changed.length+' 条' : noChange);
    return {status:'done',completedIds:ids,changed:!!created || !!changed.length};
  }
  async function section(rows,sections) {
    const same=rows.every(row=>row.sectionId===rows[0].sectionId);
    const present=sections.find(item=>item.id===rows[0].sectionId);
    const choice=await dialog({title:'移至分区',detail:'每条会话只能属于一个分区。项目、执行目录和标签保持不变。',
      submit:'确认移动',render:({body,hint,accept})=>{
        review(body,rows);
        const list=select([
          {id:'',name:'请选择目标分区'},
          ...sections.map(item=>({id:'section:'+item.id,name:item.name})),
          {id:'none',name:'移出分区'},{id:'new',name:'新建分区…'},
        ],'');
        list.options[0].disabled=true;
        const input=node('input');
        input.type='text';input.placeholder='输入 1 至 64 个字符';input.autocomplete='off';
        const editor=field('新分区名称',input);
        const update=()=>{
          const value=clean(input.value);
          let warning='';
          editor.hidden=list.value!=='new';
          if(list.value==='new') {
            if(value && !validName(value))warning='分区名最多 64 个字符，不能包含控制字符。';
            else if(sections.some(item=>clean(item.name)===value))warning='此分区已存在，请直接选择。';
          }
          hint(warning);
          accept.disabled=!list.value || !!warning || (list.value==='new' && !value);
          accept.textContent=list.value==='new' ? '新建并移入' : list.value==='none' ? '移出分区' : '确认移动';
        };
        body.append(note('当前分区　'+(same ? present?.name || (rows[0].sectionId ? '原分区不可用' : '未分区') : '所选会话分属不同分区')),
          field('目标分区',list),editor);
        list.addEventListener('change',()=>{update();if(!editor.hidden)input.focus();});
        input.addEventListener('input',update);
        update();
        return ()=>{
          update();
          if(accept.disabled)return false;
          if(list.value==='new')return {name:clean(input.value)};
          if(list.value==='none')return {sectionId:null};
          const target=sections.find(item=>'section:'+item.id===list.value);
          return target ? {sectionId:target.id} : false;
        };
      }});
    if(!choice)return cancelled();
    let sectionId=choice.sectionId;
    if(choice.name){
      let created;
      try{ created=await api.classify({op:'create',name:choice.name}); }
      catch(err){return uncertain(rows,err);}
      if(created?.op!=='create' || !validId(created.id) ||
        !created.sections?.some(item=>item.id===created.id && clean(item.name)===choice.name)) {
        return uncertain(rows,'无法核实新分区，已暂停移入。');
      }
      sectionId=created.id;
    }
    return classify(rows,{op:'assign',sectionId},sectionId ? '已移至分区' : '已移出分区',
      '所选会话的分区无需更改。',choice.name);
  }

  async function tags(rows,catalog,batch) {
    const many=rows.length>1 || !!batch;
    const assigned=[...new Set(rows.flatMap(row=>row.tags || []).map(clean).filter(Boolean))];
    const known=[...new Set([...assigned,...catalog.map(clean).filter(Boolean)])];
    const payload=await dialog({title:many ? '批量管理标签' : '管理标签',detail:'输入一个标签后按 Enter 添加，也可以点选已有标签。',
      submit:'保存标签',render:({body,hint,accept})=>{
        review(body,rows);
        const mode=select([{id:'add',name:'添加标签'},{id:'remove',name:'移除标签'},{id:'replace',name:'替换全部标签'}],
          many ? 'add' : 'replace');
        const selected=node('div','lm-org-chips'),available=node('div','lm-org-chips');
        const input=node('input');input.type='text';input.placeholder='每个标签最多 64 个字符';
        input.setAttribute('aria-label','标签名称');input.autocomplete='off';
        const add=button('添加',()=>append(clean(input.value)));
        const line=node('div','lm-org-entry');line.append(input,add);
        const legend=note('已有标签');
        const clear=check('确认清空当前标签');
        const description=note('');
        const chips=new Map([['replace',new Set(many ? [] : assigned)],['add',new Set()],['remove',new Set()]]);
        const current=()=>chips.get(mode.value);
        const pending=()=>new Set([...current(),...(clean(input.value) ? [clean(input.value)] : [])]);
        function append(name) {
          if(!validName(name))return;
          current().add(name);
          input.value='';
          clear.input.checked=false;
          renderChips();
          input.focus();
        }
        function update(){
          const typed=clean(input.value),values=pending();
          const bad=Array.from(values).some(value=>!validName(value));
          const replacing=mode.value==='replace',empty=values.size===0;
          const needsConsent=replacing && (many || empty);
          hint(bad ? '每个标签限 1 至 64 个字符，不能包含控制字符。' : '');
          add.disabled=!typed || bad;
          clear.wrap.hidden=!needsConsent;
          clear.wrap.lastElementChild.textContent=empty ? '确认清空所选会话的所有标签' : '确认用同一组标签替换所选会话的原有标签';
          description.textContent=replacing ?
            '保存后只保留这里列出的标签。' : mode.value==='add' ?
            '保留原标签，已存在的标签不会重复添加。' : '只移除列出的标签，其余标签保持不变。';
          accept.textContent=replacing && empty ? '清空标签' : '保存标签';
          accept.disabled=bad || (!replacing && empty) || (needsConsent && !clear.input.checked);
          available.replaceChildren();
          const names=mode.value==='remove' ? assigned : known;
          const prefix=typed.toLowerCase();
          for(const name of names){
            if(current().has(name) || !name.toLowerCase().includes(prefix))continue;
            const option=button(name,()=>append(name),'lm-org-chip');
            option.setAttribute('aria-label','选择标签 '+name);
            available.append(option);
            if(available.childElementCount===12)break;
          }
          legend.hidden=available.hidden=!available.childElementCount;
        }
        function renderChips(){
          selected.replaceChildren();
          for(const value of current()){
            const chip=button(value+' ×',()=>{
              current().delete(value);
              clear.input.checked=false;
              renderChips();
              input.focus();
            },'lm-org-chip lm-org-picked');
            chip.setAttribute('aria-label','取消选择标签 '+value);
            selected.append(chip);
          }
          selected.hidden=!selected.childElementCount;
          update();
        }
        input.addEventListener('input',()=>{clear.input.checked=false;update();});
        input.addEventListener('keydown',event=>{
          if(event.key!=='Enter' || event.isComposing || event.keyCode===229)return;
          event.preventDefault();
          if(!add.disabled)append(clean(input.value));
        });
        mode.addEventListener('change',()=>{clear.input.checked=false;renderChips();});
        clear.input.addEventListener('change',update);
        body.append(field('操作方式',mode),description,selected,line,legend,available,clear.wrap);
        renderChips();
        return ()=>{
          update();
          return accept.disabled ? false : {op:'tags',mode:mode.value,tags:[...pending()]};
        };
      }});
    if(!payload)return cancelled();
    return classify(rows,payload,'已更新标签','所选会话的标签无需更改。');
  }

  async function archive(rows,name) {
    const ids=rows.map(row=>row.id),restoring=name==='restore',label=labels[name];
    const approved=await dialog({title:label+' '+rows.length+' 条会话？',submit:'确认'+label,
      detail:restoring ? '会话将回到未归档列表。' : '归档后仍可在管理器中预览和恢复。',
      render:({body})=>{
        review(body,rows);
        if(!restoring)body.append(note('独立 Git 工作树及本地修改需要保留。若无法确认保留策略，将暂停归档。清理工作树需要单独确认。'));
        if(ids.length>1)body.append(note('遇到错误时停止，已完成的操作不会自动回滚。'));
        return ()=>true;
      }});
    if(!approved)return cancelled();
    let result;
    try{ result=await api.call(name,{ids}); }
    catch(err){return uncertain(rows,err);}
    const wanted=new Set(ids);
    if(result?.status==='blocked' && !result.completedIds?.length)return reportIncomplete(rows,result.message || result.error);
    if(!Array.isArray(result?.completedIds) || result.completedIds.some(id=>!wanted.has(id))) {
      return uncertain(rows,result?.message || '完成清单与所选目标不一致。');
    }
    const completed=[...new Set(result.completedIds)];
    if(result.status==='done' && completed.length===ids.length) {
      api.report(result.message || '已'+label+' '+completed.length+' 条会话。');
      return {status:'done',changed:true,completedIds:completed};
    }
    if(completed.length===ids.length)return uncertain(rows,result.message || '请核对实际会话状态。');
    return reportIncomplete(rows,result.message || result.error,completed,completed.length ? 'partial' : 'blocked');
  }

  async function move(row,workspaces) {
    const here=workspaces.find(w=>w.id===row.projectId);
    const options=workspaces.filter(w=>validId(w.id) && w.path && (w.id!==row.projectId ||
      (row.workingDirectory && w.path!==row.workingDirectory)));
    if(!options.length)return reportIncomplete([row],'没有其他可用项目。请先在 DSH 中注册目标工作区。');
    const choice=await dialog({title:'移至项目',detail:'默认只更改项目归属。会话 ID 和历史保持不变，不搬动项目文件。',
      submit:'检查移动条件',render:({body,accept})=>{
        review(body,[row]);
        pair(body,[['原项目',here?.title || row.projectId || '未归属项目'],['原工作目录',row.workingDirectory]]);
        const list=select([{id:'',name:'请选择目标项目'},...options.map(w=>({id:w.id,name:(w.title || w.path)+(w.id===row.projectId?' · 返回本项目主目录':'')}))],'');
        list.options[0].disabled=true;
        const target=note('');
        const sync=check('同步切换到目标工作目录');
        const notice=note('');
        const update=()=>{
          const ws=options.find(w=>w.id===list.value);
          target.textContent=ws ? '目标路径　'+ws.path : '';
          target.hidden=!ws;
          const back=!!ws && ws.id===row.projectId;
          accept.disabled=!ws||(back&&!sync.input.checked);
          notice.textContent=sync.input.checked ? '后续会话使用目标目录。旧终端不会自动切换目录。' : back ? '请勾选切换目录。当前项目归属不变，原工作树会保留。' : '会话将继续使用原工作目录。';
        };
        list.addEventListener('change',update);sync.input.addEventListener('change',update);
        body.append(field('目标项目',list),target,sync.wrap,notice);update();
        return ()=>list.value ? {projectId:list.value,switchDirectory:sync.input.checked} : false;
      }});
    if(!choice)return cancelled();
    const id=row.id;
    const plan=await api.call('movePlan',{id,...choice});
    let submitted=false;
    try{
      if(!plan || plan.status!=='ready' || plan.canMove!==true || !validId(plan.token)) {
        return await reportIncomplete([row],plan?.message || plan?.reason || '宿主无法核实会话活动、权限或目标路径。');
      }
      if(plan.sessionId!==id || plan.targetProjectId!==choice.projectId ||
        plan.switchDirectory!==choice.switchDirectory || plan.keepId!==true || !plan.targetPath) {
        return await reportIncomplete([row],'预检结果与所选会话、项目或目录选项不一致，已停止移动。');
      }
      const target=options.find(w=>w.id===choice.projectId);
      const confirmed=await dialog({title:choice.switchDirectory ? '确认移动并切换目录' : '确认仅更改项目归属',
        detail:plan.message || '请核对预检后返回的路径。',submit:'确认移动',
        render:({body})=>{
          review(body,[{...row,title:plan.title || row.title}]);
          pair(body,[['原工作目录',plan.sourcePath],...(plan.resolvedSource?[[ '原目录实际指向',plan.resolvedSource ]]:[]),['目标项目',target?.title || choice.projectId],
            ['目标路径',plan.targetPath],['移动后工作目录',choice.switchDirectory ? plan.targetPath : plan.sourcePath]]);
          body.append(note('会话 ID 和历史保持不变。旧终端不会自动切换目录。'));
          return ()=>true;
        }});
      if(!confirmed)return cancelled();
      submitted=true;
      let result;
      try{ result=await api.call('moveExecute',{token:plan.token,targetIds:[id],confirmed:true}); }
      catch(err){return uncertain([row],err);}
      if(result?.sessionId && result.sessionId!==id)return uncertain([row],'宿主返回了其他会话的移动结果。');
      if(result?.status==='done' && result.ok===true && result.sessionId===id && result.projectId===choice.projectId) {
        api.report(result.message || (choice.switchDirectory ? '已移动并切换会话工作目录。旧终端不会自动切换目录。' : '已更改项目归属，工作目录保持不变。'));
        return {status:'done',changed:true,completedIds:[id]};
      }
      const status=result?.status;
      const details=[result?.message || result?.reason || '无法确认移动结果。',
        result?.restored===true ? '宿主已恢复原位置。' : '',
        result?.restoreError ? '恢复失败。'+result.restoreError : '',
        result?.projectId ? '当前项目　'+result.projectId : '',
        result?.workingDirectory ? '当前工作目录　'+result.workingDirectory : ''];
      return reportIncomplete([row],details.filter(Boolean).join('\n'),[],status || 'partial',status!=='blocked');
    }finally{
      if(!submitted && plan?.token){
        try{ await api.call('cancelPlan',{token:plan.token}); }catch{ /* An unused plan expires server-side. */ }
      }
    }
  }

  return async function organize(name,ids,options={}) {
    if(!Object.hasOwn(labels,name))throw Error('无法识别会话操作。');
    if(!Array.isArray(ids) || !ids.length || !ids.every(validId))throw Error('请先选择明确的会话。');
    const unique=[...new Set(ids)];
    if(name==='move' && unique.length!==1)throw Error('请逐条移动会话，以便核对原目录和目标路径。');
    const rows=await targets(unique,options);
    if(rows.some(row=>row.missing || row.readFailed))return reportIncomplete(rows,'部分会话缺失或读取不完整，请刷新后核对。');
    if(name==='archive' || name==='restore')return archive(rows,name);
    const fieldName={tags:'tags',section:'sections',move:'workspaces'}[name];
    let catalog=options[fieldName];
    if(!Array.isArray(catalog)){
      const data=await api.list({limit:1});
      catalog=data?.[fieldName];
    }
    if(!Array.isArray(catalog))throw Error('无法读取'+({tags:'标签',section:'分区',move:'工作区'})[name]+'清单。');
    if(name==='section')return section(rows,catalog);
    if(name==='tags')return tags(rows,catalog,options.batch);
    return move(rows[0],catalog);
  };
}
