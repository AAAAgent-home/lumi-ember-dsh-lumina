// UI-only contract test. Synthetic in-memory trees and responses; there are no Git or deletion commands here.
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
  const page=await browser.newPage({viewport:{width:1080,height:922},locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><meta charset=utf-8><style>body{font:14px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;background:#edf3f6;color:#222435}main{padding:32px}body[data-ds-dark-theme]{background:#11121f;color:#f6fbfd}</style><body data-lumina-theme=light data-dsh-lumina-amber><main><h2>工作树 · 合成端点测试</h2><p>这些路径和分支仅为内存中的示例数据</p><textarea>未发送草稿</textarea></main></body>');
  for(const name of ['skin','suite-manager','suite-dialog','suite-trees'])
    await page.addStyleTag({path:join(root,'assets',name+'.css')});
  for(const name of ['suite-manager','suite-dialog','suite-trees'])
    await page.addScriptTag({path:join(root,'lib',name+'.js')});
  await page.evaluate(()=>{
    const make=window.make=(id,extra={})=>({id,directory:'D:/demo/sociology/.agents/worktrees/'+id,
      branch:'lumina-'+id,mainDirectory:'D:/demo/sociology',headCommit:'27a48df'.repeat(5)+'a34de',
      sizeBytes:12723634,staged:0,unstaged:0,untracked:0,ignored:0,sessions:[],canClean:true,blockers:[],...extra});
    const link=(id,extra={})=>({id,title:'会话 '+id,using:false,owner:true,running:false,archived:false,...extra});
    const a=make('analysis',{sessions:[link('A',{title:'访谈分析记录',using:true,archived:true})]});
    const duplicate=make('analysis',{directory:'d:\\demo\\sociology\\.agents\\worktrees\\analysis\\',sessions:[link('B',{title:'访谈复查资料',running:true})]});
    const historical=make('notes',{sessions:[link('C',{title:'已移出目录的记录',archived:true})]});
    const all=window.trees=[a,duplicate,historical,make('change',{staged:1,unstaged:1,untracked:1,ignored:2}),
      make('unknown',{sizeBytes:null,headCommit:null,unknown:true,ignored:null}),
      make('locked',{externalInUse:true}),make('unknown-owner',{sessions:[link('U',{using:null})]}),
      make('main',{directory:'d:\\DEMO\\sociology\\'}),make('host',{canClean:false,blockers:['服务拒绝此工作树。']}),
      make('race'),make('residual'),make('expired'),make('unread',{sessions:null}),make('ignored',{ignored:3}),
      make('changed-id'),make('changed-other',{directory:'D:/demo/sociology/.agents/worktrees/changed-id'}),
      make('suspicious',{externalUnknown:true}),make('no-host-status',{blockers:null}),make('empty-branch',{branch:null}),
      make('parent',{directory:'D:/demo'}),make('relative',{directory:'../some-tree'}),make('root',{directory:'D:/'})];
    for(let i=0;i<14;i++)all.push(make('item-'+i));
    const calls=window.calls=[],visit=window.visit=[],flags=window.flags={},switches=window.switches={worktree:true,manager:true};
    let serial=0;
    const api=window.api={
      enabled:key=>!!switches[key],report:text=>visit.push(['report',text]),
      async openManager(opts){visit.push(['manager',opts]);},async openSettings(opts){visit.push(['settings',opts]);},
      async list(){return {sessions:[],total:0,workspaces:[],sections:[],tags:[],offset:0,next:null};},
      async call(key,payload,signal){
        calls.push([key,structuredClone(payload)]);
        if(key==='trees'){
          if(flags.failList)throw Error('工作树服务未挂载');
          if(flags.hold)await new Promise(resolve=>{window.resume=resolve;signal?.addEventListener('abort',()=>{window.aborted=true;resolve();},{once:true});});
          const data=flags.empty ? [] : all;
          return structuredClone({trees:data,retainOnArchive:flags.noRetention ? false : flags.unknownRetention ? null : true,warnings:[]});
        }
        if(key==='cancelPlan')return {};
        if(key==='cleanupPlan'){
          const row=structuredClone(all.find(r=>r.id===payload.id));
          const plan=window.plan={status:'ready',canClean:true,tree:row,token:'plan-'+(++serial),expiresAt:Date.now()+60000};
          if(flags.badId)row.id='another';
          if(flags.newLink)row.sessions.push(link('NEW'));
          if(flags.replaced)row.directory='D:/demo/other';
          if(flags.blocked){plan.status='blocked';plan.canClean=false;plan.message='核对时发现外部进程。';}
          if(flags.ignored)row.ignored=1;
          if(flags.unknown)row.sizeBytes=null;
          if(flags.main)row.isMain=true;
          if(flags.activity)row.sessions=[link('running',{running:true})];
          return plan;
        }
        if(key==='cleanup'){
          const plan=window.plan;
          if(payload.token!==plan.token || payload.confirmed!==true || !payload.userClosedTools ||
            payload.targetIds.length!==1 || payload.targetIds[0]!==plan.tree.id || Object.hasOwn(payload,'force'))throw Error('invalid cleanup contract');
          const {id,directory,branch}=plan.tree;
          if(flags.lost)throw Error('网络响应中断');
          if(flags.partial)return {status:'partial',id,directory,branch,message:'复核时目录状态未知。'};
          if(flags.reconfirm)return {status:'reconfirm',id,directory,branch,message:'会话关联已改变。'};
          if(flags.other)return {status:'done',id:'different',directory,branch};
          if(!flags.residual)all.splice(all.findIndex(r=>r.id===id),1);
          return {status:'done',id,directory,branch};
        }
        throw Error('Unexpected call '+key);
      },
    };
    const ui=window.ui=createLuminaDialogs(api);
    window.manage=createLuminaTrees(api,ui);
    api.action=key=>{if(key!=='worktrees')throw Error('Unknown action');return window.task=manage();};
    window.manager=createLuminaManager(api);
  });
  const state=patch=>page.evaluate(patch=>{for(const k of Object.keys(flags))delete flags[k];Object.assign(flags,patch);},patch);
  const setEnabled=patch=>page.evaluate(patch=>{Object.assign(switches,patch);},patch);
  const start=()=>page.evaluate(()=>{void api.action('worktrees');});
  const result=()=>page.evaluate(()=>window.task);
  const calls=key=>page.evaluate(key=>window.calls.filter(row=>row[0]===key),key);
  const dialog=page.locator('dialog.lm-trees-dialog');
  const phase=key=>page.locator('[data-lm-trees="'+key+'"]').waitFor();
  const row=id=>dialog.locator('[data-lm-tree-id="'+id+'"]');
  const button=name=>dialog.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const inspect=async id=>{await row(id).getByRole('button',{name:'检查清理条件'}).click();};
  const filter=dialog.getByRole('combobox',{name:'清理状态'});
  const search=dialog.getByRole('searchbox',{name:'搜索工作树'});
  const ack=dialog.getByRole('checkbox',{name:/我已关闭/});
  const shot=async name=>{if(out)await page.screenshot({path:join(out,'synthetic-trees-'+name+'.png')});};
  const fit=async()=>assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.querySelector('.lm-dialog-body').scrollWidth<=el.querySelector('.lm-dialog-body').clientWidth+1));
  await page.evaluate(()=>manager.open());
  await page.getByRole('button',{name:'工作树',exact:true}).click();
  await row('analysis').waitFor();
  assert.equal(await dialog.locator('[data-lm-tree-id]').count(),20);
  assert.equal(await row('analysis').count(),1);
  assert.equal(await row('changed-id').count(),1);
  assert.equal(await row('changed-other').count(),0);
  await row('analysis').getByText(/关联会话 2 条/).click();
  await row('analysis').getByText('访谈复查资料').waitFor();
  assert.match(await row('analysis').innerText(),/已归档 · 使用中/);
  assert.match(await row('analysis').innerText(),/运行中/);
  await fit();await shot('inventory');
  for(const id of ['analysis','change','unknown','locked','unknown-owner','main','host','unread','ignored',
    'changed-id','suspicious','no-host-status','empty-branch','parent','relative','root']){
    assert.equal(await row(id).getAttribute('data-lm-clean'),'blocked',id);
    assert.equal(await row(id).getByRole('button',{name:'检查清理条件'}).count(),0);
  }
  assert.equal((await calls('cleanupPlan')).length,0);
  await click('下一页');assert.equal(await row('analysis').count(),0);await click('上一页');
  await search.fill('访谈复查');assert.equal(await dialog.locator('[data-lm-tree-id]').count(),1);
  await row('analysis').getByText(/关联会话 2 条/).click();
  await row('analysis').getByText('访谈复查资料').click();
  await result();
  assert.deepEqual(await page.evaluate(()=>visit.at(-1)),['manager',{sessionId:'B'}]);
  await page.evaluate(()=>manager.close());
  pass('manager route, normalized Windows deduplication, merged linked records, archive references, search, pagination and 16 fail-closed cases');

  await state({noRetention:true});await start();await row('notes').waitFor();
  await dialog.getByText(/归档时保留工作树 · 未开启/).waitFor();
  await filter.selectOption('blocked');assert.equal(await row('notes').count(),0);
  await filter.selectOption('inspect');assert.equal(await row('analysis').count(),0);
  await inspect('notes');await phase('confirm');
  assert.equal(await ack.isChecked(),false);assert.ok(await button('移除此目录').isDisabled());
  assert.ok(await button('保留工作树').evaluate(el=>el===document.activeElement));
  await dialog.getByText(/保留 1 条已切离/).click();
  await dialog.getByText('已移出目录的记录').waitFor();
  await shot('consent');await page.keyboard.press('Escape');
  await row('notes').waitFor();
  assert.equal((await calls('cancelPlan')).length,1);
  assert.equal((await calls('cleanup')).length,0);
  pass('retention policy displayed without mutation, state filtering, historical session shown, safe focus, unchecked consent and Escape cancellation');
  await state({});
  for(const fault of ['badId','replaced','newLink','blocked','ignored','unknown','main','activity']){
    await state({[fault]:true});await inspect('race');await phase('report');
    await click('返回清单');await row('race').waitFor();
    assert.equal((await calls('cleanup')).length,0);
  }
  await state({});await inspect('expired');await phase('confirm');
  await ack.check();await page.evaluate(()=>plan.expiresAt=0);await click('移除此目录');
  await dialog.getByRole('alert').filter({hasText:'预检已过期'}).waitFor();
  await click('保留工作树');await row('race').waitFor();
  await inspect('race');await phase('confirm');
  await ack.check();await setEnabled({worktree:false});await click('移除此目录');
  await dialog.getByRole('alert').filter({hasText:'模块已关闭'}).waitFor();
  await click('保留工作树');await result();
  assert.equal((await calls('cleanup')).length,0);
  await start();await result();
  assert.deepEqual(await page.evaluate(()=>visit.at(-1)),['settings',{feature:'worktree'}]);
  await setEnabled({worktree:true});
  pass('fresh plans re-check ID, directory, new associations, host refusal, ignored, unknown, main, active, expiry and feature switch before writes');
  await state({unknownRetention:true});await start();
  await dialog.getByText(/归档时保留工作树 · 状态未知/).waitFor();
  await page.evaluate(()=>{document.body.dataset.luminaTheme='dark';document.body.setAttribute('data-ds-dark-theme','');});
  await page.setViewportSize({width:360,height:710});
  await search.fill('lumina-notes');await inspect('notes');await phase('confirm');
  await ack.check();await fit();await shot('narrow');
  const token=await page.evaluate(()=>plan.token);
  await click('移除此目录');await phase('list');
  await dialog.getByText(/已确认移出清单/).waitFor();
  assert.deepEqual(await calls('cleanup'),[['cleanup',{token,targetIds:['notes'],confirmed:true,userClosedTools:true}]]);
  assert.equal(await row('notes').count(),0);
  assert.equal(await search.inputValue(),'lumina-notes');
  await search.fill('');await row('analysis').waitFor();
  await fit();await click('完成');
  assert.equal((await result()).changed,true);
  pass('single confirmed synthetic cleanup, exact target and one token, no force or path, post-refresh verification, 360px layout');
  await page.setViewportSize({width:1050,height:798});
  await state({});await start();
  let writes=1;
  for(const fault of ['reconfirm','partial','other','lost']){
    await state({[fault]:true});await inspect('race');await ack.check();await click('移除此目录');await phase('report');
    if(fault==='partial')await shot('incomplete');
    await click('返回清单');await row('race').waitFor();
    assert.equal((await calls('cleanup')).length,++writes);
  }
  await state({residual:true});await inspect('residual');await ack.check();await click('移除此目录');
  await dialog.getByText(/宿主回报已移除/).first().waitFor();
  assert.equal(await row('residual').getAttribute('data-lm-clean'),'blocked');
  await click('完成');await result();
  pass('reconfirm, partial result, unrelated receipt and lost response never retried; residual tree protected after conflicting readback');
  await state({failList:true});await start();
  await dialog.getByText('工作树服务未挂载',{exact:true}).waitFor();
  assert.equal(await dialog.locator('[data-lm-tree-id]').count(),0);
  await state({empty:true});await click('刷新');await dialog.getByText('未发现独立工作树。').waitFor();
  await state({hold:true});await click('刷新');await page.waitForFunction(()=>!!window.resume);
  await click('完成');await result();
  assert.equal(await page.evaluate(()=>window.aborted),true);
  assert.equal(await page.locator('textarea').first().inputValue(),'未发送草稿');
  assert.deepEqual(await page.evaluate(()=>[...new Set(calls.map(c=>c[0]))].sort()),['cancelPlan','cleanup','cleanupPlan','trees']);
  await page.evaluate(()=>{manager.dispose();ui.dispose();});
  assert.equal(await dialog.count(),0);assert.deepEqual(errors,[]);
  pass('unavailable service and empty inventory distinguishable, cancelled list request aborted, no ambient mutation or page errors');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'actual plugin manager, native dialogs, synthetic tree inventory and endpoints only'}));
}finally{await browser.close();}
