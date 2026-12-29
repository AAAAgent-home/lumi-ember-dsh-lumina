// Chromium exercises plugin dialogs, actual menu resolver and manager. Only synthetic endpoints are used.
// No Host, repository, user session, real independent window, model or external network requests.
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
  const page=await browser.newPage({viewport:{width:1130,height:940},locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><meta charset=utf-8><style>body{font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;background:#edf3f6;color:#222435}main{padding:32px}body[data-ds-dark-theme]{background:#11121f;color:#f6fbfd}</style><body data-lumina-theme=light data-dsh-lumina-amber><main><h2>分叉 · 合成端点测试</h2><p>前台会话 · 会议安排</p><textarea>前台草稿</textarea></main></body>');
  for(const name of ['skin','suite-manager','suite-dialog','suite-fork'])
    await page.addStyleTag({path:join(root,'assets',name+'.css')});
  for(const name of ['suite-manager','suite-menu','suite-dialog','suite-fork'])
    await page.addScriptTag({path:join(root,'lib',name+'.js')});
  await page.evaluate(()=>{
    const source=window.source={id:'session-b',model:'next',provider:'model-1',agentPreset:'researcher',
      workingDirectory:'D:/demo/sociology',projectId:'social'};
    const templates=window.templates={
      source,
      models:[{provider:'model-2',model:'next',name:'同名模型'},{provider:'model-1',model:'next',name:'待用模型'},
        {provider:'model-1',model:'quick',name:'快速模型'}],
      presets:[{id:'builder',name:'开发'},{id:'researcher',name:'研究员'}],
      workspaces:[{id:'social',title:'社会学',path:'D:/demo/sociology'},
        {id:'views',title:'观点研究',path:'D:/demo/views'}],
      messages:[{seq:0,role:'user',text:'先看访谈提纲。'},{seq:3,role:'assistant',text:'这是分组后的提纲。'},
        {seq:5,role:'user',text:'继续梳理书目。'},{seq:8,role:'assistant',text:'整理了三组书目。'},
        {seq:11,role:'user',text:'下一轮尚未完成'}],
      defaultCutoffSeq:10,gitAvailable:true,warnings:[],
    };
    const calls=window.calls=[],flags=window.flags={},switches=window.switches={contextMenu:true,multiWindow:true,worktree:true};
    let serial=0,token=0;
    const api=window.api={
      enabled:key=>!!switches[key],
      async list(){return {sessions:[{...source,title:'访谈记录 · 第二轮'}],workspaces:templates.workspaces,sections:[],tags:[],total:1,offset:0,next:null};},
      async preview(id){return {sessionId:id,messages:templates.messages,next:null};},
      report(message){calls.push(['report',message]);},
      async openSettings(opts){calls.push(['settings',opts]);},
      windowIntent(){
        if(window.event?.type!=='click' || !window.event.isTrusted)throw Error('Ticket outside physical click');
        const ticket='window-'+(++serial);
        calls.push(['intent',ticket]);return ticket;
      },
      async openWindow(id,ticket){
        calls.push(['window',id,ticket]);
        if(flags.windowError)throw Error('新窗口组件连接失败');
      },
      async openSession(id){
        calls.push(['open',id]);
        if(flags.navigationError)throw Error('会话打开失败');
      },
      async call(key,body){
        calls.push([key,structuredClone(body)]);
        if(body.id!==source.id)throw Error('Wrong source id');
        if(key==='forkOptions'){
          if(flags.archived)throw Error('请先恢复已归档的会话再分叉');
          const result=structuredClone(templates);
          if(flags.bad){result.source.model='gone';result.source.agentPreset='gone';result.warnings=['源模型不可用','源 Agent 预设不可用'];}
          if(flags.noGit){result.gitAvailable=false;result.warnings.push('工作树服务未挂载');}
          if(flags.noCompleted)result.defaultCutoffSeq=null;
          if(flags.long){
            result.messages=Array.from({length:240},(_,seq)=>({seq,role:seq%2===0?'user':'assistant',text:'历史消息 '+seq}));
            result.defaultCutoffSeq=239;
          }
          return result;
        }
        if(key==='gitPreview'){
          const untracked=flags.long ? Array.from({length:123},(_,i)=>'notes/'+i+'.txt') : ['notes/访谈.md','notes/排除.txt'];
          return window.tree={sessionId:flags.wrong ? 'session-a' : source.id,token:'preview-'+(++token),
            expiresAt:Date.now()+300000,workingDirectory:source.workingDirectory,
            headCommit:'a'.repeat(40),baseCommit:body.options.baseCommit==='HEAD'?'a'.repeat(40):'b'.repeat(40),
            sourceBranch:'main',directory:'D:/demo/sociology/.agents/worktrees/lumina-synthetic',branch:'lumina-synthetic',
            staged:['src/编码表.js'],unstaged:['src/编码表.js','README.md'],untracked,
            warnings:body.options.baseCommit==='HEAD' ? [] : ['起始提交与当前 HEAD 不同，同一文件发生变化时将暂停带入']};
        }
        if(key==='fork'){
          if(flags.partial)throw Object.assign(Error('文件带入中断，已停止操作。'),{sessionId:'new-partial',partial:true,
            directory:'D:/demo/worktrees/residual',branch:'residual',residualBranch:'residual'});
          if(flags.locked)throw Error('所选历史已有 Agent 预设选择记录，请选择更早的截止点。');
          if(flags.changed)throw Error('已完成轮次变化，请重新预览。');
          const {options:o,expectedCutoffSeq}=body;
          const t=window.tree;
          const result={sessionId:'new-'+calls.filter(c=>c[0]==='fork').length,cutoffSeq:flags.wrongReturn ? 101 : expectedCutoffSeq,
            model:o.model,provider:o.provider,agentPreset:o.agentPreset,projectId:o.targetProjectId,
            messageCount:flags.long?expectedCutoffSeq+1:templates.messages.filter(m=>m.seq<=expectedCutoffSeq).length,
            workingDirectory:o.git ? t.directory : templates.workspaces.find(w=>w.id===o.targetProjectId).path};
          if(o.git){
            if(o.git.token!==t.token)throw Error('Stale git token');
            result.git={ok:true,sourceUnchanged:true,directory:t.directory,branch:t.branch,baseCommit:t.baseCommit,
              staged:o.git.includeStaged?t.staged:[],unstaged:o.git.includeUnstaged?t.unstaged:[],
              untracked:flags.badFiles?['wrong.txt']:o.git.untrackedSelected};
          }
          return result;
        }
        throw Error('Unexpected RPC '+key);
      },
    };
    const ui=window.ui=createLuminaDialogs(api);
    const fork=window.fork=createLuminaFork(api,ui);
    api.action=(key,ids,opts)=>{
      if(key!=='fork' || ids[0]!==source.id)throw Error('Wrong action or target');
      return window.task=fork(ids[0],opts);
    };
    const menus=new Map();
    window.menu=createLuminaMenu({contextMenus:{open(){},register(spec){menus.set(spec.target,spec);return()=>menus.delete(spec.target);}}},api);
    window.runMenu=action=>{
      const root=menus.get('session').resolve({sessionId:'session-b',displayTitle:'访谈记录 · 第二轮'},new AbortController().signal);
      const sub=root.find(a=>a.id==='fork');
      void sub.children.find(a=>a.id===action).run();
    };
    window.manager=createLuminaManager(api);
  });
  const flags=async values=>page.evaluate(values=>{for(const key of Object.keys(flags))delete flags[key];Object.assign(flags,values);},values);
  const switches=values=>page.evaluate(v=>{Object.assign(switches,v);},values);
  const menu=key=>page.evaluate(key=>runMenu(key),key);
  const start=opts=>page.evaluate(opts=>{void api.action('fork',['session-b'],opts);},opts);
  const result=()=>page.evaluate(()=>window.task);
  const calls=key=>page.evaluate(key=>window.calls.filter(c=>c[0]===key),key);
  const latest=async key=>(await calls(key)).at(-1);
  const dialog=page.locator('dialog.lm-fork-dialog');
  const button=name=>dialog.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const combo=name=>dialog.getByRole('combobox',{name,exact:true});
  const choose=(name,value)=>combo(name).selectOption(value);
  const phase=key=>page.locator('[data-lm-fork="'+key+'"]').waitFor();
  const shot=async n=>{if(out)await page.screenshot({path:join(out,'synthetic-fork-'+n+'.png')});};
  const fit=async()=>assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.querySelector('.lm-dialog-body').scrollWidth<=el.querySelector('.lm-dialog-body').clientWidth+1));
  const accept=async()=>{await click('核对分叉');await click('创建分叉');};
  await menu('current');await phase('options');
  assert.equal(await combo('新会话模型').inputValue(),'1');
  assert.equal(await combo('Agent 预设').inputValue(),'researcher');
  assert.equal(await combo('历史截止位置').inputValue(),'latest');
  assert.match(await dialog.innerText(),/包含 #8/);
  await shot('options');
  await click('核对分叉');await phase('review');
  assert.match(await dialog.innerText(),/事件 #10/);
  assert.doesNotMatch(await dialog.innerText(),/下一轮尚未完成/);
  await click('创建分叉');assert.equal((await result()).navigate,true);
  assert.deepEqual((await latest('fork'))[1],{id:'session-b',expectedCutoffSeq:10,options:{
    model:'next',provider:'model-1',agentPreset:'researcher',targetProjectId:'social'}});
  assert.deepEqual(await latest('open'),['open','new-1']);
  pass('clicked native menu id, model provider disambiguation, inherited next model and preset, default completed boundary excludes queued prompt');

  await page.evaluate(()=>manager.open());
  await page.getByRole('button',{name:'从此处分叉'}).nth(1).click();
  await phase('options');assert.equal(await combo('历史截止位置').inputValue(),'3');
  await choose('新会话模型','2');await accept();await result();
  assert.deepEqual((await latest('fork'))[1],{id:'session-b',expectedCutoffSeq:3,options:{
    model:'quick',provider:'model-1',agentPreset:'researcher',targetProjectId:'social',cutoffSeq:3}});
  await page.evaluate(()=>manager.close());
  await menu('project');
  assert.ok(await button('核对分叉').isDisabled());
  await choose('目标项目','views');await choose('Agent 预设','builder');
  await choose('创建后','later');await click('核对分叉');
  await phase('review');await click('返回修改');
  assert.equal(await combo('目标项目').inputValue(),'views');
  assert.equal(await combo('Agent 预设').inputValue(),'builder');
  await accept();await phase('complete');
  assert.match(await dialog.innerText(),/D:\/demo\/views/);await click('完成');await result();
  assert.deepEqual((await latest('fork'))[1].options,{model:'next',provider:'model-1',agentPreset:'builder',targetProjectId:'views'});
  assert.deepEqual(await page.evaluate(()=>[source.model,source.agentPreset,source.workingDirectory]),['next','researcher','D:/demo/sociology']);
  pass('manager explicit cutoff including message, independent model and preset changes, other project, return to edit and create without switching');
  await flags({bad:true,noCompleted:true});
  await menu('cutoff');
  assert.equal(await combo('新会话模型').inputValue(),'');
  assert.equal(await combo('Agent 预设').inputValue(),'');
  assert.equal(await combo('历史截止位置').inputValue(),'');
  assert.ok(await button('核对分叉').isDisabled());
  await choose('新会话模型','0');await choose('Agent 预设','builder');await choose('历史截止位置','0');
  await accept();await result();
  assert.equal((await latest('fork'))[1].options.cutoffSeq,0);
  await flags({noGit:true});await menu('worktree');await phase('options');
  assert.ok(await button('预览工作树').isDisabled());
  await choose('分叉位置','current');assert.equal(await button('核对分叉').isDisabled(),false);
  await click('取消');await result();
  await flags({});await switches({worktree:false});
  await start({destination:'worktree'});await click('前往设置启用 Git 工作树');await result();
  assert.deepEqual(await latest('settings'),['settings',{feature:'worktree'}]);
  await switches({worktree:true});
  pass('unavailable originals require explicit selections, seq zero, missing service, dependency guidance');
  await menu('new-window');await click('核对分叉');await click('取消');
  assert.equal((await result()).status,'cancelled');
  assert.equal((await calls('intent')).length,0);
  await menu('new-window');await click('核对分叉');await switches({multiWindow:false});await click('创建分叉');
  await dialog.getByRole('alert').filter({hasText:'多窗口已关闭'}).waitFor();await click('取消');await result();
  assert.equal((await calls('intent')).length,0);
  await switches({multiWindow:true});await flags({windowError:true});
  const prior=(await calls('fork')).length;
  await menu('new-window');await accept();await phase('complete');
  const newId='new-'+(prior+1);
  assert.match(await dialog.innerText(),new RegExp(newId));
  const reopen=button('在当前窗口打开');
  await reopen.hover();
  const contrast=await reopen.evaluate(el=>{
    const luminance=value=>value.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number).reduce((sum,channel,index)=>{
      const normalized=value.startsWith('color(srgb ') ? channel : channel/255;
      const linear=normalized<=.04045?normalized/12.92:Math.pow((normalized+.055)/1.055,2.4);
      return sum+linear*[.2126,.7152,.0722][index];
    },0);
    const style=getComputedStyle(el);
    const a=luminance(style.color),b=luminance(style.backgroundColor);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });
  await shot('window-failed');
  console.log('Hover contrast',contrast.toFixed(2));
  assert.ok(contrast>=4.5);
  await flags({});await click('重新打开新窗口');assert.equal((await result()).navigate,false);
  assert.deepEqual((await calls('window')).slice(-2),[['window',newId,'window-1'],['window',newId,'window-2']]);
  assert.equal((await calls('fork')).length,prior+1);
  assert.deepEqual(await page.evaluate(()=>calls.filter(c=>['intent','fork','window'].includes(c[0])).slice(-5).map(c=>c[0])),
    ['intent','fork','window','intent','window']);
  pass('cancel and stale switch inert, window ticket inside trusted click, failed window retries only the same new ID');

  await page.evaluate(()=>{document.body.dataset.luminaTheme='dark';document.body.setAttribute('data-ds-dark-theme','');});
  const base=dialog.getByRole('textbox',{name:'起始提交',exact:true});
  const tracked=dialog.getByRole('checkbox',{name:/带入已暂存修改/});
  const loose=dialog.getByRole('checkbox',{name:/带入未暂存修改/});
  await menu('worktree');await base.fill('origin/main');assert.ok(await button('预览工作树').isDisabled());
  await base.fill('bbbbbbb');await click('预览工作树');await phase('review');
  assert.deepEqual((await latest('gitPreview'))[1],{id:'session-b',options:{baseCommit:'bbbbbbb'}});
  assert.equal(await tracked.isChecked(),true);assert.equal(await loose.isChecked(),true);
  assert.equal(await dialog.getByLabel('notes/访谈.md').isChecked(),false);
  assert.equal(await dialog.getByLabel('notes/排除.txt').isChecked(),false);
  await dialog.getByLabel('notes/访谈.md').check();
  await fit();await shot('git');
  await click('创建分叉');await phase('complete');
  const gitPayload=(await latest('fork'))[1].options.git;
  assert.deepEqual(gitPayload,{token:'preview-1',includeStaged:true,includeUnstaged:true,untrackedSelected:['notes/访谈.md']});
  assert.match(await dialog.innerText(),/未跟踪文件 1 项/);
  await dialog.locator('summary').filter({hasText:'未跟踪文件'}).click();
  await dialog.getByText('notes/访谈.md',{exact:true}).waitFor();
  await shot('git-complete');await click('完成');assert.equal((await result()).navigate,true);
  pass('Git base hash validation, separate staged and unstaged changes, untracked opt-in and actual returned files');
  await flags({long:true});
  await page.setViewportSize({width:357,height:712});
  await start({cutoffSeq:3,destination:'worktree'});
  assert.equal(await combo('历史截止位置').inputValue(),'3');
  assert.ok(await combo('历史截止位置').locator('option').count()<70);
  await click('更早消息');await click('更早消息');
  assert.ok(await combo('历史截止位置').locator('option').count()<70);
  assert.equal(await combo('历史截止位置').inputValue(),'3');
  await dialog.getByRole('searchbox',{name:'搜索截止消息'}).fill('历史消息 77');
  await choose('历史截止位置','77');await fit();
  await click('预览工作树');await phase('review');
  await tracked.uncheck();await loose.uncheck();
  await dialog.locator('summary').filter({hasText:'未跟踪文件'}).click();
  await dialog.getByLabel('notes/2.txt',{exact:true}).check();
  await click('下一页');await dialog.getByLabel('notes/70.txt',{exact:true}).check();
  const search=dialog.getByRole('searchbox',{name:'筛选未跟踪文件'});
  await search.fill('122.txt');await dialog.getByLabel('notes/122.txt',{exact:true}).check();
  assert.equal(await dialog.locator('.lm-fork-paths label').count(),1);
  await search.fill('');
  assert.equal(await dialog.getByLabel('notes/2.txt',{exact:true}).isChecked(),true);
  await fit();await shot('paged');
  await click('创建分叉');await phase('complete');
  const picked=(await latest('fork'))[1];
  assert.equal(picked.options.cutoffSeq,77);assert.equal(picked.expectedCutoffSeq,77);
  assert.deepEqual(picked.options.git,{token:'preview-2',includeStaged:false,includeUnstaged:false,
    untrackedSelected:['notes/2.txt','notes/70.txt','notes/122.txt']});
  await click('完成');await result();
  pass('357px layout, 240-message selection, bounded list, file search and selection across 123 files, opt-out of tracked changes');
  await flags({});await menu('worktree');await click('预览工作树');await phase('review');
  await tracked.uncheck();await dialog.getByLabel('notes/访谈.md').check();await click('返回修改');
  await choose('Agent 预设','builder');await click('预览工作树');await phase('review');
  assert.equal(await tracked.isChecked(),false);
  assert.equal(await dialog.getByLabel('notes/访谈.md').isChecked(),false);
  await dialog.getByText(/请重新勾选/).waitFor();
  await click('取消');await result();
  pass('return to edit preserves tracked opt-out, asks again before transferring untracked content from a new snapshot');
  const verified=(await calls('fork')).length;
  await flags({wrong:true});await menu('worktree');await click('预览工作树');await phase('error');
  await click('返回核对');await result();
  await flags({});await menu('worktree');await click('预览工作树');await phase('review');
  await page.evaluate(()=>tree.expiresAt=1);await click('创建分叉');
  await dialog.getByRole('alert').filter({hasText:/预览已过期/}).waitFor();await click('取消');await result();
  assert.equal((await calls('fork')).length,verified);
  const opened=(await calls('open')).length;
  for(const fault of ['badFiles','wrongReturn']) {
    await flags({[fault]:true});await menu('worktree');await click('预览工作树');await click('创建分叉');
    await phase('error');await dialog.getByText(/不一致/).waitFor();await click('返回核对');assert.equal((await result()).status,'partial');
  }
  assert.equal((await calls('open')).length,opened);
  pass('stale or mismatched previews inert, mismatched actual files and cutoff never auto-open');
  await page.setViewportSize({width:1024,height:784});
  await flags({partial:true});await menu('worktree');await click('预览工作树');await click('创建分叉');await phase('error');
  assert.match(await dialog.innerText(),/new-partial/);assert.match(await dialog.innerText(),/D:\/demo\/worktrees\/residual/);
  await shot('partial');await click('返回核对');assert.equal((await result()).status,'partial');
  for(const fault of ['locked','changed']){
    await flags({[fault]:true});await menu('current');await accept();await phase('error');await click('返回核对');await result();
  }
  await flags({archived:true});await menu('current');await phase('error');await click('返回核对');await result();
  assert.equal((await calls('fork')).length,verified+5);
  assert.equal((await calls('open')).length,opened);
  assert.equal(await page.locator('textarea').first().inputValue(),'前台草稿');
  await page.evaluate(()=>{manager.dispose();menu.dispose();ui.dispose();});
  assert.equal(await dialog.count(),0);assert.deepEqual(errors,[]);
  pass('partial history records and branches surfaced, locked preset, changed default cutoff, archived source, no automatic retry or navigation');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'real manager, menu resolver and dialog scripts with synthetic fork, Git and window calls'}));
}finally{await browser.close();}
