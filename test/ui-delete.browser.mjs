// Isolated renderer with synthetic responses only. The Web Host runs are recorded separately.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
const root=fileURLToPath(new URL('..',import.meta.url));
const {chromium}=createRequire(import.meta.url)('playwright');
const out=process.env.LM_UI_OUT;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROME_PATH||undefined});
try{
  const page=await browser.newPage({viewport:{width:1024,height:760},locale:'zh-CN'});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html lang="zh-CN"><body><button id="origin">返回原会话</button><textarea>原始草稿</textarea></body></html>');
  await page.addStyleTag({path:join(root,'assets','suite-dialog.css')});
  await page.addScriptTag({path:join(root,'lib','suite-dialog.js')});
  await page.evaluate(()=>{
    window.events=[];
    window.ui=createLuminaDialogs({
      call:async(op,args)=>{
        events.push([op,args]);
        if(op==='cancelPlan')return {};
        const item=window.responses.shift();
        if(!item)throw Error('多余请求');
        if(item.throw)throw Object.assign(new Error(item.message),item);
        return item;
      },
      desktopWindows:()=>true,
      enabled:key=>key==='manager'&&!window.noManager,
      review:{save:async ids=>{
        events.push(['saved',ids]);
        if(window.saveFailure)throw Error('请先核对已有清单。');
        return {count:ids.length};
      }},
      showWindowHub:()=>events.push(['hub']),
      openSession:id=>events.push(['open',id]),
      list:async()=>({sessions:['A','B','C','keep'].map(id=>({id,running:false}))}),
      report:text=>events.push(['report',text]),
    });
  });
  const a={id:'A',selected:true,title:'主会话 · 独立样本',relation:'selected'};
  const b={id:'B',title:'阶段一 · 资料整理',relation:'subagent',via:'A'};
  const c={id:'C',title:'备注 · <label>合成侧对话</label>',relation:'sideConversation',via:'B'};
  const ready={status:'ready',canDelete:true,token:'first',targets:[a,b,c],selectedIds:['A'],confirmCount:3};
  const blocked={status:'paused',canDelete:false,targets:[a,b,c],selectedIds:['A'],confirmCount:3};
  const parent={...blocked,targets:[b,c],selectedIds:['B'],requiredParentIds:['A'],requiredParents:[{id:'A',title:a.title}]};
  const modal=page.locator('dialog[open]');
  const button=name=>modal.getByRole('button',{name,exact:true});
  const events=async op=>(await page.evaluate(()=>window.events)).filter(([name])=>name===op);
  const start=async(responses,ids=['A'],savedReview=false)=>{
    await page.evaluate(({responses,ids,savedReview})=>{
      document.querySelector('#origin').focus();
      window.events=[];window.responses=responses;
      window.done=ui.remove(ids,{savedReview});
    },{responses,ids,savedReview});
    await modal.waitFor();
  };
  const end=async()=>{
    const result=await page.evaluate(()=>window.done);
    assert.equal(await modal.count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'origin');
    assert.equal(await page.locator('textarea').inputValue(),'原始草稿');
    return result;
  };
  const confirm=async()=>{
    const submit=button('永久删除 3 条');
    assert.ok(await submit.isDisabled());
    await modal.getByRole('checkbox').check();
    await submit.click();
  };
  const shot=async name=>{
    assert.equal(await modal.count(),1);
    assert.ok(await modal.evaluate(box=>{
      const rect=box.getBoundingClientRect();
      return rect.left>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight&&
        [box,...box.querySelectorAll('ul,li,.lm-dialog-body,.lm-dialog-actions')].every(n=>n.scrollWidth<=n.clientWidth+1);
    }));
    if(out)await page.screenshot({path:join(out,name+'.png')});
  };
  await start([{...blocked,blockedReason:'running',windowIds:['C'],runningIds:['B'],
    targets:[a,{...b,activityKinds:['job']},c],message:'当前任务仍在运行。'}]);
  assert.match(await modal.innerText(),/后台任务运行中/);
  assert.match(await modal.innerText(),/独立窗口占用/);
  assert.equal(await modal.locator('.lm-review label').count(),0);
  await shot('01-running-windows');await button('打开窗口管理').click();await end();
  assert.equal((await events('hub')).length,1);assert.equal((await events('deleteExecute')).length,0);
  console.log('PASS combined activity and window claims, safe labels, hub, no execute');
  await start([{...blocked,attachedIds:['A'],message:'空闲挂接。'},ready]);
  await button('切到其他会话').click();
  const menu=modal.getByLabel('要切换到的会话');
  assert.deepEqual(await menu.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','keep']);
  await menu.selectOption('keep');await button('切换').click();
  assert.deepEqual(await events('open'),[['open','keep']]);
  assert.equal((await events('deletePlan')).length,1);
  await button('重新检查').click();await button('永久删除 3 条').waitFor();
  await page.keyboard.press('Escape');
  assert.equal((await end()).status,'cancelled');
  assert.deepEqual(await events('cancelPlan'),[['cancelPlan',{token:'first'}]]);
  assert.equal((await events('deleteExecute')).length,0);
  console.log('PASS explicit switch outside scope, no implicit recheck, escape cancels token');
  await start([parent,{...ready,selectedIds:['A','B'],targets:[a,{...b,via:'different'},c]},parent],['B']);
  await button('查看含父会话的删除范围').click();
  await modal.getByText('父子关系已变化。',{exact:false}).waitFor();
  assert.equal((await events('cancelPlan')).length,1);
  await button('重新检查').click();await button('查看含父会话的删除范围').waitFor();
  assert.deepEqual((await events('deletePlan')).map(([,args])=>args.ids),[['B'],['A','B'],['B']]);
  await button('保留所选会话').click();await end();
  assert.equal((await events('deleteExecute')).length,0);
  console.log('PASS changing parent during review discards expansion and returns to original selection');
  await page.setViewportSize({width:320,height:600});
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  await start([parent,{...blocked,attachedIds:['A'],selectedIds:['A','B']}],['B']);
  await button('查看含父会话的删除范围').click();
  const stash=button('暂存勾选，稍后复查');
  await stash.waitFor();
  await shot('02-stash-narrow');
  assert.match(await modal.innerText(),/仅暂存原选的 1 个会话 ID/);
  await stash.click();
  assert.equal((await end()).status,'saved');
  assert.deepEqual(await events('saved'),[['saved',['B']]]);
  assert.deepEqual((await events('deletePlan')).map(([,args])=>args.ids),[['B'],['A','B']]);
  assert.equal((await events('deleteExecute')).length,0);
  await page.evaluate(()=>window.saveFailure=true);
  await start([{...blocked,windowIds:['C']}]);await stash.click();
  await modal.getByText('请先核对已有清单。',{exact:true}).waitFor();
  assert.ok(await stash.isEnabled());
  await button('保留所选会话').click();await end();
  assert.equal((await events('deleteExecute')).length,0);
  await page.evaluate(()=>window.noManager=true);
  await start([{...blocked,attachedIds:['B']}]);
  assert.equal(await stash.count(),0);
  await page.keyboard.press('Escape');await end();
  await page.evaluate(()=>{delete window.noManager;delete window.saveFailure;});
  console.log('PASS explicit review stores only original selection, handles collisions and disabled manager without execution');
  await start([ready,{throw:true,code:'windows/in-use',windowIds:['C'],message:'独立窗口刚打开，请保存草稿并处理。'}, {...ready,token:'second'}]);
  await shot('02-review-dark-320');await confirm();
  await modal.getByText('独立窗口占用',{exact:true}).waitFor();
  await shot('03-window-after-confirm');
  await button('重新检查').click();await button('永久删除 3 条').waitFor();
  assert.ok(await button('永久删除 3 条').isDisabled());await button('取消').click();await end();
  assert.equal((await events('deleteExecute')).length,1);
  assert.deepEqual(await events('cancelPlan'),[['cancelPlan',{token:'second'}]]);
  console.log('PASS 409 after confirmation, new token and fresh unchecked review, dark narrow frame');
  await start([ready,{status:'blocked',deleteCalls:0,blockedReason:'reservation-failed',blockingIds:['C'],message:'等待写锁释放。'}]);
  await confirm();await modal.getByText('写锁占用',{exact:true}).waitFor();
  await shot('04-lock');await button('返回核对').click();await end();
  assert.equal((await events('deleteExecute')).length,1);
  console.log('PASS exact lock conflict remains stopped until an explicit action');
  const warning='暂存清单未能同步，请刷新后放弃旧清单。';
  await start([ready,{status:'partial',deleteCalls:1,blockedReason:'index-mismatch',blockingIds:['C'],deletedIds:['C'],
    message:'检索索引仍保留已删会话。',warning}],['A'],true);
  assert.match(await modal.innerText(),/复查暂存的 1 条/);
  assert.match(await modal.innerText(),/未合并当前勾选/);
  await confirm();await modal.getByText('仅完成部分删除',{exact:true}).waitFor();
  assert.equal(await button('重新检查').count(),0);
  assert.equal(await modal.getByRole('alert').innerText(),warning);
  assert.match(await modal.innerText(),/检索索引仍保留/);
  await shot('05-partial-warning');
  await button('返回核对').click();
  const result=await end();assert.equal(result.status,'partial');assert.deepEqual(result.completedIds,['C']);
  assert.equal((await events('deleteExecute')).length,1);
  assert.deepEqual(errors,[]);
  console.log('PASS partial result identifies confirmed removals only, no automatic retry, focus and draft preserved');
}finally{await browser.close();}
