// The real manager, menu resolver and dialog helpers exercise the organize UI in Chromium.
// Deliberately synthetic service. No filesystem, network, real session or clipboard changes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
const root=fileURLToPath(new URL('..',import.meta.url));
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.env.LM_UI_OUT;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
const errors=[],checks=[];
const pass=name=>{checks.push(name);console.log('PASS',name);};
try{
  const page=await browser.newPage({viewport:{width:1180,height:790},locale:'zh-CN'});
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><meta charset=utf-8><style>body{font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;background:#edf3f6;color:#222435}main{padding:32px}body[data-ds-dark-theme]{background:#11121f;color:#f6fbfd}</style><body data-lumina-theme=light data-dsh-lumina-amber><main><h2>会话操作 · 合成端点测试</h2><p>前台会话 · 会议安排</p><textarea>保留的编辑草稿</textarea></main></body>');
  for(const name of ['skin','suite-manager','suite-dialog','suite-organize'])
    await page.addStyleTag({path:join(root,'assets',name+'.css')});
  for(const name of ['suite-manager','suite-menu','suite-dialog','suite-organize'])
    await page.addScriptTag({path:join(root,'lib',name+'.js')});
  await page.evaluate(()=>{
    const rows=window.rows=[
      {id:'a',title:'会议安排',workingDirectory:'D:/demo/events',projectId:'p',sectionId:'S',tags:['会议'],archived:false},
      {id:'b',title:'访谈记录 · 第二轮',workingDirectory:'D:/demo/sociology',projectId:'p',sectionId:'T',tags:['资料','编码'],archived:false},
      {id:'c',title:'待复核问卷',workingDirectory:'D:/demo/forms',projectId:'p',sectionId:'S',tags:['编码'],archived:false},
    ];
    const workspaces=window.workspaces=[{id:'p',title:'社会学',path:'D:/demo/sociology'},{id:'q',title:'观点研究',path:'D:/demo/views'}];
    const sections=window.sections=[{id:'S',name:'待处理'},{id:'T',name:'研究中'}];
    const calls=window.calls=[],writes=window.writes=[],notices=window.notices=[];
    const api=window.api={
      async list(filters){calls.push(['list',filters]);return structuredClone({sessions:rows,total:rows.length,sections,workspaces,
        tags:['会议','资料','编码','归纳分析','访谈观察'],next:null,offset:0});},
      async preview(sessionId){return {sessionId,messages:[{role:'assistant',seq:1,text:'仅用于管理器浏览器联测。'}],next:null};},
      async classify(input){
        writes.push(structuredClone(input));
        const {op,sectionId,ids=[],tags,mode}=input;
        let id;
        if(op==='create'){id='S'+sections.length;sections.push({id,name:input.name});}
        if(op==='assign' && window.failAssign)throw Error('写入分区失败');
        const changedIds=[];
        for(const row of rows.filter(row=>ids.includes(row.id))){
          const old=JSON.stringify(row);
          if(op==='assign')row.sectionId=sectionId;
          if(op==='tags'){
            if(mode==='replace')row.tags=tags;
            if(mode==='add')row.tags=[...new Set([...row.tags,...tags])];
            if(mode==='remove')row.tags=row.tags.filter(t=>!tags.includes(t));
          }
          if(old!==JSON.stringify(row))changedIds.push(row.id);
        }
        return structuredClone({op,id,changedIds,sections,collapsed:[]});
      },
      async call(key,body){
        calls.push([key,structuredClone(body)]);
        const {id,ids,projectId,switchDirectory}=body;
        if(key==='source')return structuredClone(rows.find(row=>row.id===(window.wrongId ? 'a' : id)));
        if(key==='movePlan'){
          if(window.blockPlan)return {status:'blocked',canMove:false,sessionId:id,message:'目标目录不可访问。'};
          const row=rows.find(r=>r.id===id);
          const plan=window.plan={status:'ready',canMove:true,sessionId:id,title:row.title,sourceProjectId:row.projectId,
            targetProjectId:window.badPlan ? 'unrelated' : projectId,sourcePath:row.workingDirectory,
            targetPath:workspaces.find(w=>w.id===projectId).path,switchDirectory,keepId:true,token:'t-'+calls.length};
          return plan;
        }
        if(key==='cancelPlan')return {};
        writes.push({op:key,...structuredClone(body)});
        if(key==='moveExecute'){
          const p=window.plan;
          if(body.token!==p.token || body.targetIds[0]!==p.sessionId || !body.confirmed)throw Error('Invalid plan');
          if(window.failMove)return {sessionId:p.sessionId,status:'partial',ok:false,workingDirectory:'D:/demo/unexpected',projectId:'q',
            restoreError:'无法恢复原目录',message:'移动中断，请核对当前路径。'};
          const row=rows.find(r=>r.id===p.sessionId);
          row.projectId=p.targetProjectId;
          if(p.switchDirectory)row.workingDirectory=p.targetPath;
          return {ok:true,status:'done',sessionId:row.id,projectId:row.projectId,workingDirectory:row.workingDirectory};
        }
        if(key==='archive' || key==='restore'){
          if(window.noRetention)return {status:'blocked',completedIds:[],message:'尚未启用保留策略 retainOnArchive。'};
          if(window.lost)throw Error('响应中断');
          if(window.other)return {status:'done',completedIds:['not-requested']};
          const completedIds=window.partial ? [ids[0]] : ids;
          for(const row of rows)if(completedIds.includes(row.id))row.archived=key==='archive';
          return {status:window.partial ? 'partial' : 'done',completedIds,
            message:window.partial?'批次中断，一条会话正在运行。':''};
        }
        throw Error('unexpected command '+key);
      },
      enabled:()=>true,report:m=>notices.push(m),
    };
    const ui=window.ui=createLuminaDialogs(api);
    const organize=window.organize=createLuminaOrganize(api,ui);
    api.action=(name,ids,opts)=>{
      window.lastResult=undefined;
      return window.task=organize(name,ids,opts).then(value=>{window.lastResult=value;return value;});
    };
    const manager=window.manager=createLuminaManager(api);
    const menus=new Map();
    const menu=window.menu=createLuminaMenu({contextMenus:{open(){},register(spec){menus.set(spec.target,spec);return()=>menus.delete(spec.target);}}},api);
    window.runMenu=action=>{
      const entry=menus.get('session').resolve({sessionId:'b',displayTitle:'标题缓存'},new AbortController().signal)
        .find(a=>a.id===action);
      void entry.run();
    };
  });
  const openMenu=name=>page.evaluate(action=>runMenu(action),name);
  const start=(name,ids=['b'],options={})=>page.evaluate(args=>{void api.action(...args);},[name,ids,options]);
  const result=()=>page.evaluate(()=>window.task);
  const writes=()=>page.evaluate(()=>window.writes);
  const dialog=page.locator('dialog.lm-dialog');
  const button=label=>dialog.getByRole('button',{name:label,exact:true});
  const click=label=>button(label).click();
  const pick=(label,value)=>dialog.getByRole('combobox',{name:label}).selectOption(value);
  const shot=async name=>{if(out)await page.screenshot({path:join(out,'synthetic-organize-'+name+'.png')});};
  const fit=async()=>assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.querySelector('.lm-dialog-body').scrollWidth<=el.querySelector('.lm-dialog-body').clientWidth+1));
  await openMenu('section');
  await dialog.waitFor();
  assert.match(await dialog.innerText(),/访谈记录/);
  await pick('目标分区','section:S');
  await page.keyboard.press('Escape');
  assert.equal((await result()).status,'cancelled');
  assert.equal((await writes()).length,0);
  await openMenu('section');await pick('目标分区','new');
  const sectionName=dialog.getByRole('textbox',{name:'新分区名称'});
  await sectionName.fill('待处理');
  assert.ok(await button('新建并移入').isDisabled());
  await sectionName.fill('追加访谈');
  await click('新建并移入');assert.deepEqual((await result()).completedIds,['b']);
  assert.deepEqual((await writes()).slice(-2),[{op:'create',name:'追加访谈'},{op:'assign',sectionId:'S2',ids:['b']}]);
  assert.equal(await page.evaluate(()=>rows[0].sectionId),'S');
  await start('section',['b','c','b']);await pick('目标分区','none');await click('移出分区');
  assert.deepEqual((await result()).completedIds,['b','c']);
  assert.equal((await writes()).at(-1).sectionId,null);
  await start('section',['b','c']);await pick('目标分区','none');await click('移出分区');
  assert.deepEqual(await result(),{status:'done',completedIds:['b','c'],changed:false});
  pass('native resolver targets the clicked id; cancellation, duplicate name, create, assign and deduplicated batch removal');
  await page.evaluate(()=>window.failAssign=true);
  await start('section');await pick('目标分区','new');await sectionName.fill('新分区未移入');await click('新建并移入');
  await dialog.getByText(/已新建分区/).waitFor();await click('返回核对');
  assert.deepEqual((await result()).completedIds,[]);
  assert.equal(await page.evaluate(()=>sections.at(-1).name),'新分区未移入');
  await page.evaluate(()=>window.failAssign=false);
  pass('created section remains visible after failed assignment without automatic retry');
  await openMenu('tags');
  assert.equal(await dialog.getByLabel('操作方式').inputValue(),'replace');
  await click('取消选择标签 编码');
  const input=dialog.getByRole('textbox',{name:'标签名称'});
  await input.fill('  e\u0301  ');await input.press('Enter');
  await input.fill('é');await input.press('Enter');
  assert.equal(await button('取消选择标签 é').count(),1);
  await click('选择标签 访谈观察');
  await input.fill('字'.repeat(65));assert.ok(await button('保存标签').isDisabled());
  await input.fill('调查,取样');await click('保存标签');await result();
  assert.deepEqual((await writes()).at(-1),{op:'tags',mode:'replace',tags:['资料','é','访谈观察','调查,取样'],ids:['b']});
  await start('tags',['b','c'],{batch:true});
  assert.equal(await dialog.getByLabel('操作方式').inputValue(),'add');
  await click('选择标签 会议');await shot('tags');await click('保存标签');await result();
  assert.equal((await writes()).at(-1).mode,'add');
  await start('tags',['b','c'],{batch:true});await pick('操作方式','remove');
  await click('选择标签 会议');await click('保存标签');await result();
  assert.deepEqual(await page.evaluate(()=>rows[2].tags),['编码']);
  await start('tags',['b','c'],{batch:true});await pick('操作方式','replace');
  assert.ok(await button('清空标签').isDisabled());
  await dialog.getByRole('checkbox').check();await click('清空标签');await result();
  assert.deepEqual((await writes()).at(-1).tags,[]);
  pass('single and batch tags, NFC, punctuation, 64-character limit, suggestions, all modes and explicit empty confirmation');

  const chooseMove=async(id='q',sync=false)=>{
    await openMenu('move');await pick('目标项目',id);
    const change=dialog.getByRole('checkbox',{name:'同步切换到目标工作目录'});
    assert.equal(await change.isChecked(),false);
    if(sync)await change.check();
    await click('检查移动条件');
  };
  const before=(await writes()).length;
  await chooseMove();
  await button('确认移动').waitFor();
  assert.match(await dialog.innerText(),/旧终端不会自动切换目录/);
  await click('取消');assert.equal((await result()).status,'cancelled');
  assert.equal(await page.evaluate(()=>calls.at(-1)[0]),'cancelPlan');
  await page.evaluate(()=>window.badPlan=true);await chooseMove();
  await click('返回核对');assert.equal((await result()).status,'blocked');
  await page.evaluate(()=>{window.badPlan=false;window.blockPlan=true;});await chooseMove();
  await dialog.getByText('目标目录不可访问。').waitFor();await click('返回核对');await result();
  assert.equal((await writes()).length,before);
  await page.evaluate(()=>window.blockPlan=false);
  await chooseMove();await click('确认移动');assert.deepEqual((await result()).completedIds,['b']);
  assert.deepEqual(await page.evaluate(()=>[rows[1].workingDirectory,rows[1].projectId]),['D:/demo/sociology','q']);
  await page.evaluate(()=>{document.body.dataset.luminaTheme='dark';document.body.setAttribute('data-ds-dark-theme','');});
  await page.setViewportSize({width:360,height:690});
  await chooseMove('p',true);await button('确认移动').waitFor();await fit();
  await click('确认移动');await result();
  assert.equal(await page.evaluate(()=>plan.switchDirectory),true);
  await chooseMove('q',true);await button('确认移动').waitFor();await fit();await shot('move');
  await click('确认移动');await result();
  assert.deepEqual(await page.evaluate(()=>[rows[1].workingDirectory,rows[1].projectId]),['D:/demo/views','q']);
  pass('move checks target identity and availability, cancels unused plan, changes ownership only by default and optionally changes directory');
  await page.evaluate(()=>window.failMove=true);
  await chooseMove('p',true);await click('确认移动');
  await dialog.getByText(/恢复失败/).waitFor();
  assert.match(await dialog.innerText(),/D:\/demo\/unexpected/);
  await fit();await shot('restoration-failed');await click('返回核对');
  assert.deepEqual(await result(),{status:'partial',changed:true,completedIds:[]});
  pass('move rollback failure exposes actual path and retains selection at 360px');
  await page.setViewportSize({width:1180,height:790});
  await page.evaluate(()=>{window.failMove=false;window.noRetention=true;});
  await start('archive',['b','a']);await click('确认归档');
  await dialog.getByText(/retainOnArchive/).waitFor();await click('返回核对');
  assert.equal((await result()).status,'blocked');
  assert.deepEqual(await page.evaluate(()=>rows.map(row=>row.archived)),[false,false,false]);
  await page.evaluate(()=>{window.noRetention=false;window.partial=true;});
  await page.evaluate(()=>manager.open());
  await page.locator('[data-pick=b]').check();await page.locator('[data-pick=c]').check();
  await page.locator('.lm-batch').getByRole('button',{name:'批量归档'}).click();
  await click('确认归档');await button('返回核对').waitFor();await shot('partial');
  await click('返回核对');assert.deepEqual((await result()).completedIds,['b']);
  await page.locator('.lm-batch').getByText('已选 1 条',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-pick=b]').isChecked(),false);
  assert.equal(await page.locator('[data-pick=c]').isChecked(),true);
  await shot('retained');
  await page.evaluate(()=>{manager.close();window.partial=false;});
  await start('restore',['b']);await click('确认恢复');assert.equal((await result()).status,'done');
  assert.equal(await page.evaluate(()=>rows[1].archived),false);
  pass('protected worktree message, real manager batch selection retains only failed row, successful restore');
  const count=(await writes()).length;
  await page.evaluate(()=>window.lost=true);
  await start('archive',['b','c']);await click('确认归档');await click('返回核对');
  assert.deepEqual((await result()).completedIds,[]);
  assert.equal((await writes()).length,count+1);
  await page.evaluate(()=>{window.lost=false;window.other=true;});
  await start('archive',['b']);await click('确认归档');await click('返回核对');
  assert.deepEqual((await result()).completedIds,[]);
  await page.evaluate(()=>{window.wrongId=true;window.other=false;});
  for(const args of [['tags',[]],['section',['b']],['move',['a','b']],['archive',['b',null]]]) {
    const blocked=await page.evaluate(async params=>{try{await organize(...params);return false;}catch{return true;}},args);
    assert.ok(blocked);
  }
  assert.equal((await writes()).length,count+2);
  assert.equal(await page.locator('textarea').first().inputValue(),'保留的编辑草稿');
  await page.evaluate(()=>{menu.dispose();manager.dispose();ui.dispose();});
  assert.equal(await dialog.count(),0);
  assert.deepEqual(errors,[]);
  pass('lost response and unknown completion id never retried, malformed or mismatched targets rejected, external draft retained');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'actual plugin manager, menu resolver and dialogs; synthetic endpoints and sessions'}));
}finally{await browser.close();}
