// Opt-in Desktop acceptance in a fresh isolated, user-owned directory.
// No ordinary DSH profile, browser, saved account or authorization material.
import fs from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { uiProbe } from './dsh-window-native.mjs';

const here=dirname(fileURLToPath(import.meta.url)), src=resolve(here,'..');
const repo=src;
const profileName=process.env.LM_WINDOW_LAB || 'window-main';
assert.match(profileName,/^[a-zA-Z0-9_-]{2,42}$/);
const proof=join(repo,'evidence/ASTRA/MAIN',profileName);
const records=[];
function note(kind,value) {
  const data = {kind,value};
  records.push(data);
  console.log(kind,JSON.stringify(value).slice(0,550));
  fs.writeFileSync(join(proof,'C3-desktop.json'),JSON.stringify(records,null,2));
}
const read=file=>fs.readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
async function until(action,label,timeout=15000) {
  const deadline=Date.now()+timeout;
  let reason='';
  while(Date.now()<deadline) {
    try {const result=await action(); if(result)return result;}
    catch (e) {reason=String(e);}
    await wait(260);
  }
  throw Error('等待超时 '+label+' '+reason);
}
async function exercise() {
  fs.mkdirSync(proof,{recursive:true});
  const {launch}=await import('../tools/lab/launch.mjs');
  const preserveProfile=process.argv.includes('--preinstalled');
  const session=await launch({kind:'desktop',name:profileName,source:process.env.LUMINA_PACKAGE||repo,
    options:{models:true,fixtures:true,worktrees:true,synthetic:10000,approvalTest:true,ownedTemp:true,preserveProfile}});
  const {page,box}=session;
  let ui;
  const capture=async name=>page.screenshot({path:join(proof,'C3-'+name+'.png')});
  const seen=[];
  page.on('response',async response=>{
    if(!response.url().endsWith('/api/dsh/lumina-suite'))return;
    try{
      const data=await response.json();const args=response.request().postDataJSON();
      if(args.op==='windowSync' && !data.result?.command && !args.args.ack && data.ok)return;
      if(args.op==='revisions')return;
      const info={op:args.op,id:args.args.id,status:response.status(),code:data.code,kind:data.result?.command?.kind,
        target:data.result?.command?.id,ack:args.args.ack?.ok,reason:args.args.ack?.reason,created:args.args.ack?.sessionId};
      seen.push(info);
      if(!data.ok || args.op.startsWith('window'))note('owner',info);
    }catch{}
  });
  try{
    page.setDefaultTimeout(10000);
    await page.locator('[data-lm-launch]').waitFor({timeout:105000});
    await page.evaluate(()=>localStorage.setItem('lumina:window-style:v1','compact'));
    const seed=await until(()=>json(join(box.lab,'seed.json')),'合成数据');
    const model=()=>json(join(box.lab,'model-state.json'));
    const initial=await until(()=>model(),'合成模型');
    assert.equal(initial.phase,'ready');
    note('desktop',{version:await session.app.evaluate(({app})=>app.getVersion()),model:'local-synthetic',count:seed.results.length});
    const id=n=>seed.results.find(x=>x.n===n).id;
    ui=uiProbe(initial.pid,proof,box.env);
    const windows=async()=>ui.invoke('list');
    const native=(pid,op,control,extra)=>ui.invoke(op,pid,control,extra);
    const view=pid=>({
      call:(op,control,extra)=>native(pid,op,control,extra),
      value:async control=>(await native(pid,'get',control)).value,
      click:control=>native(pid,'click',control),
      fill:(text,control='composer')=>native(pid,'fill',control,{text}),
      shot:async name=>{await wait(270);await native(pid,'capture',null,{name:'C3-'+name+'.png'});},
    });
    await wait(2800);
    for(let i=0;i<3;i++){
      const close=page.locator('.lumina-boot-skip:visible,button:visible').filter({hasText:/^(继续|跳过 · Esc|知道了|我知道了)$/}).first();
      if(await close.count()){await close.click({timeout:3000}).catch(()=>{});await wait(450);}
    }
    if(await page.getByText('开始使用',{exact:true}).isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click();
    assert.deepEqual((await windows()).ids,[]);
    note('cold',true);
    const side=n=>page.locator('[data-lm-session-id="'+id(n)+'"]:visible').first();
    const clickMenu=async n=>{
      await wait(900);
      for (let attempt=0;attempt<3;attempt++) {
        await side(n).click({button:'right'});
        const action=page.getByText('在新窗口中打开',{exact:true}).last();
        await action.waitFor();
        if(!attempt) await capture('desktop-menu');
        if(await action.isVisible()) {
          await action.click({timeout:1900});
          return;
        }
      }
      throw Error('菜单在选择前已消失');
    };
    const open=async(n,known=[])=>{
      await clickMenu(n);
      const pid=await until(async()=>{
        const p=await windows();
        return p.ids.find((item,i)=>!known.includes(item)&&p.titles[i].includes(seed.results.find(x=>x.n===n).title));
      },'副窗-'+n,21000);
      const result=view(pid);
      await until(async()=>!!(await result.call('get','refresh')).enabled,'副窗就绪');
      return {...result,pid};
    };
    await capture('desktop-home');
    await side(3).click();
    const main=page.getByText('访谈的开放编码怎么做？',{exact:false}).first();
    await main.waitFor({timeout:20000});
    const a=await open(7);
    await a.fill('副窗甲 · 保留草稿');
    await a.shot('desktop-first');
    assert.match(await a.value('transcript'),/第一轮提问/);
    assert.ok(await main.isVisible());
    note('first',{host:await a.call('frame'),mainUnchanged:true});
    const b=await open(7,[a.pid]);
    await b.fill('副窗乙 · 独立草稿');
    assert.equal(await a.value('composer'),'副窗甲 · 保留草稿');
    assert.equal(await b.value('composer'),'副窗乙 · 独立草稿');
    await b.shot('desktop-second');
    note('two-windows',{host:await b.call('frame'),independentDrafts:true});
    await a.click('toggleWorkspace');
    await until(async()=>!!(await a.call('get','newSession')).enabled,'项目列表');
    await a.shot('desktop-workspace');
    await a.call('select','sessions',{text:'走访提纲'});
    await until(async()=>(await a.value('title'))==='走访提纲','甲切换到会话二');
    assert.equal(await a.value('composer'),'');
    assert.match(await a.value('transcript'),/哪些聚落/);
    await a.call('select','sessions',{text:'整理访谈'});
    await until(async()=>(await a.value('composer'))==='副窗甲 · 保留草稿','甲恢复原草稿');
    await a.click('toggleWorkspace');
    assert.equal(await a.value('composer'),'副窗甲 · 保留草稿');
    assert.equal(await b.value('composer'),'副窗乙 · 独立草稿');
    assert.ok(await main.isVisible());
    note('navigation',{independent:true, restored:true});
    if(process.argv.includes('--mixed')){
      const hub=page.locator('dialog.lm-window-hub[open]');
      const button=(panel,name)=>panel.getByRole('button',{name,exact:true});
      const click=async name=>button(hub,name).click();
      const choose=async style=>{
        await page.locator('[data-lm-launch]').click();
        await button(page.locator('.lm-manager:visible').first(),'套件设置').click();
        const settings=page.locator('.lm-settings:visible').first();
        const radio=settings.getByRole('radiogroup',{name:'新窗口布局'}).locator('input[value="'+style+'"]');
        await radio.locator('..').click();
        assert.ok(await radio.isChecked());
        await capture('layout-'+style);
        await page.keyboard.press('Escape');await settings.waitFor({state:'hidden'});
        if(await page.locator('.lm-manager:visible').count())await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(()=>localStorage.getItem('lumina:window-style:v1')),style);
      };
      const show=async n=>{
        await page.locator('[data-lm-windows]').click();
        await hub.waitFor();
        await until(async()=>await hub.locator('.lm-wh-item').count()===n,'主窗混用窗口管理');
      };
      await choose('workspace');
      await clickMenu(2);
      const web=await until(async()=>{
        const w=await windows();
        return w.ids.find((pid,i)=>pid!==a.pid&&pid!==b.pid&&w.titles[i].includes('走访提纲'));
      },'从轻量切换到工作区后新开',30000);
      await choose('compact');
      await show(3);
      await until(async()=>await hub.getByText(/有草稿/).count()===2,'两处轻量窗口有草稿');
      assert.equal(await hub.getByText(/轻量/).count(),2);
      assert.equal(await button(hub,'平铺工作区窗口').isDisabled(),true);
      await capture('mixed-hub');
      await click('最小化窗口 1');
      await until(async()=>(await a.call('frame')).state==='Minimized','管理轻量窗口最小化');
      await button(hub,'还原窗口 1').waitFor();await capture('mixed-minimized');
      await click('还原窗口 1');
      await until(async()=>(await a.call('frame')).state==='Normal','管理轻量窗口恢复');
      assert.equal(await a.value('composer'),'副窗甲 · 保留草稿');
      await show(3);await click('关闭窗口 3');
      await until(async()=>!(await windows()).ids.includes(web),'从轻量管理关闭工作区');
      await until(async()=>await hub.locator('.lm-wh-item').count()===2,'关闭工作区保留轻量');
      await capture('mixed-after');await click('关闭窗口管理');
      assert.equal(await b.value('composer'),'副窗乙 · 独立草稿');
      assert.ok(await main.isVisible());
      note('mixed',{compact:2,workspace:1,changed:'compact-workspace-compact',minimize:true,restore:true,close:true,drafts:2,mainUnchanged:true});
    }
    const screens=await a.call('screens');
    note('displays',screens);
    for (const [index,item] of [a,b].entries()){
      const previous=await item.call('frame');
      const screen=screens.screens[index]||screens.screens[0];
      const pos={x:screen.x+48+index*120,y:screen.y+48+index*65};
      await item.call('move',null,pos);await wait(220);
      const moved=await item.call('frame');
      assert.ok(moved.x!==previous.x||moved.y!==previous.y);
      await item.call('minimize');await wait(240);
      const minimized=await item.call('frame');
      assert.equal(minimized.state,'Minimized');
      await item.call('restore');await wait(260);
      const restored=await item.call('frame');
      assert.equal(restored.state,'Normal');
      note('move',{index,moved,minimized:minimized.state,restored:restored.state});
    }
    await a.fill('C3 关闭副窗后仍应完成');
    await a.click('send');
    await until(()=>model().phase==='started','主窗接收并启动任务',20000);
    await until(async()=>(await a.value('composer'))==='','正回执后清空甲');
    await until(async()=>(await b.value('transcript')).includes('C3 关闭副窗后仍应完成'),'乙同步消息');
    await b.shot('desktop-running');
    assert.equal(await b.value('composer'),'副窗乙 · 独立草稿');
    assert.equal((await b.call('get','send')).enabled,false);
    assert.ok(await main.isVisible());
    await a.call('close');
    await until(async()=>!(await windows()).ids.includes(a.pid),'关闭副窗甲');
    note('closed-running',{beforeCompletion:model().phase==='started',mainUnchanged:await main.isVisible()});
    await until(async()=>(await b.value('transcript')).includes('本地合成答复'),'乙同步任务答复',24000);
    assert.doesNotMatch(await b.value('transcript'),/<system-reminder>|model-visible message/);
    assert.equal(model().phase,'completed');
    await b.shot('desktop-completed');
    note('continued',{turns:model().count,completed:true});
    await b.click('toggleWorkspace');
    await until(async()=>!!(await b.call('get','newSession')).enabled,'乙项目列表');
    await b.click('newSession');
    await until(()=>seen.some(s=>s.created),'乙新建会话',18000);
    const created=seen.find(s=>s.created).created;
    await until(async()=>(await b.value('activity')).includes(created.slice(-8)),'乙定位新会话');
    assert.ok(await main.isVisible());
    await b.shot('desktop-new');
    note('new',{created,mainUnchanged:true});
    await b.fill('C3 新项目会话任务');
    await b.click('send');
    await until(()=>model().count===2 && model().phase==='started','新建任务启动',18000);
    await until(async()=>(await b.value('transcript')).includes('本地合成答复 · 2'),'新建任务答复',23000);
    await b.shot('desktop-new-task');
    note('new-task',{created,turns:model().count,mainUnchanged:await main.isVisible()});
    await b.call('select','sessions',{text:'整理访谈'});
    await until(async()=>(await b.value('composer'))==='副窗乙 · 独立草稿','回原会话恢复草稿');
    await b.fill('');
    await b.call('close');
    await until(async()=>!(await windows()).ids.length,'末窗释放');
    await page.clock.install({time:Date.now()});
    const reopened=await open(7);
    await until(async()=>(await reopened.value('transcript')).includes('本地合成答复'),'重开回读');
    await reopened.fill('C3 合成审批样本');
    await page.clock.pauseAt(Date.now()+400);
    try {
      await until(async()=>(await reopened.value('status')).includes('90 秒'),'断线状态',18000);
      assert.equal((await reopened.call('get','send')).enabled,false);
      await reopened.shot('desktop-detached');
    } finally { await page.clock.resume(); }
    await until(async()=>!!(await reopened.call('get','send')).enabled,'自动重连');
    assert.equal(await reopened.value('composer'),'C3 合成审批样本');
    note('reconnect',{pausedRendererTimers:true,retained:true});
    await reopened.click('send');
    await until(async()=>(await reopened.value('status')).includes('有待审批操作'),'副窗显示待审批',18000);
    await reopened.shot('desktop-approval');
    const observer=await open(7,[reopened.pid]);
    await until(async()=>(await observer.value('status')).includes('有待审批操作'),'另一副窗同步已存在的审批');
    assert.equal((await observer.call('get','send')).enabled,false);
    await observer.shot('desktop-existing-approval');
    await reopened.click('openMain');
    await until(()=>seen.some(s=>s.kind==='main'&&s.target===id(7)),'主窗定位请求');
    await wait(1200);
    await capture('desktop-native-approval');
    const reject=page.getByRole('button',{name:/拒绝|不允许/}).first();
    await reject.waitFor({timeout:9000});
    await reject.click();
    await until(()=>model().approval==='rejected','唯一审批结果');
    await until(async()=>!(await reopened.value('status')).includes('有待审批操作'),'审批已清除');
    await until(async()=>!(await observer.value('status')).includes('有待审批操作'),'另一副窗审批已清除');
    assert.deepEqual(model().audit,{asked:1,decided:1});
    assert.equal(model().count,3);
    note('approval',{result:model().approval,via:'main',nativeOnly:true,twoWindows:true,audit:model().audit});
    await observer.call('close');
    await until(()=>model().phase==='completed','审批后合成任务完成',19000);
    await reopened.call('close');
    await until(async()=>!(await windows()).ids.length,'重开后释放');
    note('released',{reopened:true,remaining:0});
    // Never modify a package-manager store or its hardlinks for negative tests.
    if(preserveProfile){note('fault-injection','skipped on packed profile');return;}
    const manifest=json(join(repo,'package.json'));
    const installed=join(box.home,'profiles/desktop/node_modules',manifest.name,'suite/dsh-window.ps1');
    assert.equal(fs.lstatSync(installed).nlink,1);
    const original=fs.readFileSync(installed);
    assert.ok(fs.realpathSync.native(installed).startsWith(box.lab+'\\'));
    try {
      for(const [tag,body] of [['missing',null],['version','\ufeff# Lumina Native Window/99\nexit 24\n'],['launch','\ufeff# Lumina Native Window/1\nexit 25\n']]) {
        if(body===null)fs.unlinkSync(installed);else fs.writeFileSync(installed,body);
        const count=seen.length;
        await clickMenu(7);
        await until(()=>seen.slice(count).some(i=>i.code==='windows/'+tag),'故障提示 '+tag,10000);
        assert.equal((await windows()).ids.length,0);
        const repair=page.locator('[data-lm-window-repair]');
        await repair.waitFor();
        await repair.getByRole('button',{name:'打开多窗口设置'}).waitFor();
        await capture('desktop-'+tag);
        await repair.getByRole('button',{name:'继续使用主窗'}).click();
        note('failure-isolation',{code:tag,mainPresent:await page.locator('[data-lm-launch]').isVisible()});
      }
    } finally {fs.writeFileSync(installed,original);}
    await page.locator('[data-lm-launch]').click();
    await page.locator('.lm-manager .lm-read').first().waitFor();
    note('manager-after-failure',true);
  } catch(e) {
    await capture('desktop-failure').catch(()=>{});
    const log=read(join(box.logs,'startup.log')).split('\n').filter(line=>/fail|error|warn/i.test(line));
    console.error(log.slice(-8).map(l=>l.slice(0,200)));
    console.error('last ops',seen.slice(-6));
    if(ui)try{
      const ids=await ui.invoke('list');
      for(const id of ids.ids){
        const state=await ui.invoke('snapshot',id);
        console.error('native',state.items.map(s=>s.value?.slice(0,115)).filter(Boolean));
      }
    }catch{}
    note('failure',{message:String(e).slice(0,260)});
    throw e;
  } finally {
    ui?.close();await session.finish();
  }
}
if(process.argv.includes('--isolated-desktop')) {
  assert.equal(process.platform,'win32');
  assert.ok(fs.existsSync(join(repo,'.astra/runtime/lib/main.js')));
  await exercise();
}
