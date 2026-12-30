// Destructive fixture exercise. Every planned and executed ID is checked against
// the freshly generated marker and the closed list of synthetic fixtures.
import {scenario,wait,assert} from './scenario.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
const phase=process.argv.find(arg=>['active','commit','verify','four','verify4','diagnose','detach','singleidle','heldrelease','held','heldsave','heldresume','heldverify','scope','family','familycold'].includes(arg))||'active';
const family=['singleidle','heldrelease','held','heldsave','heldresume','heldverify','scope','family','familycold'].includes(phase);
const take=process.argv.find(v=>v.startsWith('--take='))?.slice(7);
if(take)assert.match(take,/^[a-z0-9-]{1,16}$/);
await scenario('delete-'+phase+(take?'-'+take:''),async({page,side,manager,modal,box,fixture,ops,id,button,row,item,open,close,call,shot,pass,record})=>{
 const marker=JSON.parse(fs.readFileSync(join(box.lab,'isolation.json')));
 assert.equal(marker.root,box.lab);assert.equal(marker.purpose,'lumina-synthetic-v1');
 const permitted=family?[11,12,13,14,17,19,20,21]:[11,12,13,14,15,17];
 const allowed=permitted.map(id);
 assert.equal(box.env.DSH_HOME,join(box.lab,'home'));
 assert.equal(fs.realpathSync.native(box.home),box.home);
 for(const n of permitted)assert.equal(id(n),'session-10000000-0000-4000-8000-'+String(n).padStart(12,'0'));
 const expected=[11,12,13,14,...(['four','verify4'].includes(phase)?[]:[15])].map(id);
 const records=()=>call('list',{limit:1000});
 const getState=async()=>{
   const list=await records();
   return fixture.results.map(r=>({n:r.n,found:list.sessions.some(s=>s.id===r.id),archived:list.sessions.find(s=>s.id===r.id)?.archived}));
 };
 const review=async()=>{
   await button('永久删除',manager.locator('.lm-batch')).click();
   await modal.waitFor();
   return modal.locator('li code').allTextContents();
 };
 const accept=async targets=>{
   const shown=(await modal.locator('li code').allTextContents()).sort();
   assert.deepEqual(shown,[...targets].sort());
   assert.ok(shown.every(id=>allowed.includes(id)));
   const confirm=button('永久删除 '+shown.length+' 条',modal);
   assert.ok(await confirm.isDisabled());await modal.getByRole('checkbox').check();
   const response=page.waitForResponse(res=>res.url().endsWith('lumina-suite')&&res.request().postDataJSON().op==='deleteExecute',{timeout:35000});
   await confirm.click();
   const value=await (await response).json();
   assert.equal(value.ok,true,value.message);
   const res=value.result;
   assert.equal(res.status,'deleted',res.message);
   assert.deepEqual([...res.attemptedIds].sort(),shown);
   assert.deepEqual([...res.deletedIds].sort(),shown);
   assert.equal(res.deleteCalls,shown.length);
   pass('explicit permanent delete verified exact ids once',{ids:shown,calls:res.deleteCalls,groups:res.groupCalls});
 };
 const heldGroup=[14,19,20,21].map(id);
 if(phase==='heldverify'){
    const after=await getState();record('after',after);
    assert.deepEqual(after.filter(row=>!row.found).map(row=>row.n).sort((a,b)=>a-b),[14,19,20,21]);
    const files=fs.readdirSync(join(box.home,'sessions'),{recursive:true});
    for(const gone of heldGroup){
      assert.equal((await call('source',{id:gone})).missing,true);
      assert.ok(!files.some(p=>p.includes(gone)));
    }
    assert.equal((await records()).coverage.failed,0);
    for(const query of ['第三层复测','关联删除核验'])assert.equal((await call('list',{query})).total,0);
    assert.ok(files.some(p=>p.includes(id(16))));
    assert.equal(await call('reviewPeek'),null);
    await open();assert.equal(await manager.locator('.lm-saved-review:visible').count(),0);
    await shot('01-finished');pass('cold restart: saved selection cleared, four synthetic bodies, registry entries and search hits gone; unrelated rows preserved');
    return;
 }
 if(phase==='familycold'){
    const after=await getState();record('after',after);
    assert.deepEqual(after.filter(x=>!x.found).map(x=>x.n).sort((a,b)=>a-b),permitted);
    for(const n of permitted)assert.equal((await call('source',{id:id(n)})).missing,true);
    for(const n of [1,3,6,9,15,16,18])assert.equal((await call('source',{id:id(n)})).missing,false);
    assert.equal((await records()).coverage.failed,0);
    for(const query of ['第三层复测','主条目甲','关联删除核验'])
      assert.equal((await call('list',{query})).total,0);
    const files=fs.readdirSync(join(box.home,'sessions'),{recursive:true});
    assert.ok(files.some(f=>f.includes(id(16))),'ordinary fork should still have a body');
    for(const n of permitted)assert.ok(!files.some(f=>f.includes(id(n))),'body still present '+n);
    await open();await shot('01-survivors');
    pass('restart: eight synthetic bodies, registrations and search entries absent, fork and unrelated data retained');
    return;
 }
 if(phase==='diagnose'){
   const observe=JSON.parse(fs.readFileSync(join(box.lab,'fixture-observations.json')));
   console.log('readOnlyObservations',observe);
   const source=await call('source',{id:id(15)});
   record('readback',{observe,source:{readFailed:source.readFailed,missing:source.missing,running:source.running}});
   return;
 }
 if(phase.startsWith('verify')){
    const after=await getState();record('after',after);
    assert.deepEqual(after.filter(r=>!r.found).map(r=>id(r.n)),[...expected,id(17)]);
    for(const gone of [...expected,id(17)]){
      assert.equal((await call('source',{id:gone})).missing,true);
    }
    for(const n of [1,3,6,9,16,18,19,20])assert.equal((await call('source',{id:id(n)})).missing,false);
    assert.equal((await records()).coverage.failed,0);
    const search=await call('list',{query:'主条目甲'});assert.equal(search.total,0);
    await open();await shot('01-survivors');pass('host restart: body and search absent, all unrelated sessions kept including ordinary fork');return;
 }
 const before=await getState();record('before',before);
 assert.ok(before.every(r=>r.found),'expected intact fixture inventory');
 const attach=async n=>row(n,side).locator('.lm-side-open').click();
 const pick=n=>row(n).getByRole('checkbox');
 if(phase==='heldresume'){
    const reviewButton=button('复查删除范围',manager);
    await open();await reviewButton.waitFor();
    assert.equal(ops.filter(o=>o.op==='deletePlan'||o.op==='deleteExecute').length,0);
    assert.equal(await manager.locator('[data-pick]:checked').count(),0);
    await shot('01-manual-review');
    // An unrelated selection on this page must not join the saved group.
    await pick(11).check();
    await reviewButton.click();await modal.waitFor();
    assert.deepEqual((await modal.locator('li code').allTextContents()).sort(),heldGroup);
    await button('永久删除 4 条',modal).waitFor();
    assert.match(await modal.innerText(),/复查暂存的 2 条，未合并当前勾选/);
    await shot('02-fresh-scope');await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
    assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
    assert.deepEqual(await getState(),before);
    assert.equal((await call('reviewPeek')).count,2);
    assert.ok(await pick(11).isChecked());pass('no automatic plan, cancel kept saved IDs independent of current checkboxes');
    await reviewButton.click();await modal.waitFor();
    await accept(heldGroup);
    await reviewButton.waitFor({state:'hidden'});
    assert.equal(ops.filter(o=>o.op==='deleteExecute').length,1);
    assert.ok(await pick(11).isChecked());await shot('03-retained');
    assert.equal(await call('reviewPeek'),null);
    assert.deepEqual((await getState()).filter(row=>!row.found).map(row=>row.n).sort((a,b)=>a-b),[14,19,20,21]);
    pass('explicit fresh approval, exactly four rows removed, unrelated selection retained');return;
 }
 if(phase==='singleidle'){
    await attach(14);
    await page.getByText('可以单独删除。',{exact:false}).first().waitFor();
    await wait(500);
    assert.equal((await call('source',{id:id(14)})).live,true);
    await row(14,side).locator('.lm-side-open').click({button:'right'});
    await item('永久删除…').click();
    await button('释放空闲占用并复查',modal).click();
    await button('永久删除 1 条',modal).waitFor();
    assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
    await shot('01-unlocked');
    await accept([id(14)]);
    await wait(1200);
    assert.deepEqual((await getState()).filter(r=>!r.found).map(r=>r.n),[14]);
    await shot('02-finished');
    return;
 }
 if(phase==='heldrelease'||phase==='held'||phase==='heldsave'){
    await attach(19);await page.getByText('含子代理。',{exact:false}).first().waitFor();await wait(550);
    const source=await call('source',{id:id(19)});
    assert.equal(source.running,false);assert.equal(source.live,true);
    await open();await pick(19).check();await pick(14).check();await review();
    await modal.getByText('空闲 · 仍挂接').first().waitFor();await shot('01-held');
    if(phase==='heldrelease'){
      assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
      await button('释放空闲占用并复查',modal).click({timeout:5000});
      await button('永久删除 4 条',modal).waitFor({timeout:12000});
      assert.equal((await call('source',{id:id(19)})).live,false);
      assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
      await shot('02-unlocked');
      await accept(heldGroup);
      assert.deepEqual((await getState()).filter(r=>!r.found).map(r=>r.n),[14,19,20,21]);
      return;
    }
    await button('切到其他会话',modal).click();
    const menu=modal.getByLabel('要切换到的会话');
    for(const n of [14,19,20,21])assert.equal(await menu.locator('option[value="'+id(n)+'"]').count(),0);
    await menu.selectOption(id(1));await button('切换',modal).click();
    await modal.getByText('已请求切换。',{exact:false}).waitFor();await wait(1300);
    assert.equal((await call('source',{id:id(1)})).live,true);
    await button('重新检查',modal).click();await modal.waitFor();await shot('02-rechecked');
    const live=(await call('source',{id:id(19)})).live;
    if(phase==='heldsave'){
      assert.ok(live,'expected the held precondition to remain true');
      await button('暂存勾选，稍后复查',modal).click();
      await modal.waitFor({state:'hidden'});
      await button('复查删除范围',manager).waitFor();
      const info=await call('reviewPeek');assert.equal(info.count,2);
      assert.deepEqual((await call('reviewLoad',{key:info.key})).ids.sort(),[14,19].map(id));
      await shot('03-saved');pass('manual save retained only original IDs, not attached descendants or confirmation');
    }else await button(live?'保留所选会话':'取消',modal).click();
    assert.equal(await manager.locator('[data-pick]:checked').count(),2);
    assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
    assert.deepEqual(await getState(),before);
    await close();await shot('03-switched');
    pass('manual switch excludes all four targets, recheck preserves selection with zero deletes',{stillAttached:live});
    return;
 }
 if(phase==='scope'){
    await open();await pick(14).check();assert.deepEqual(await review(),[id(14)]);
    const archive=await call('archive',{ids:[id(14)]});
    assert.equal((await getState()).find(row=>row.n===14).archived,true);
    await modal.getByRole('checkbox').check();
    const res=page.waitForResponse(r=>r.url().endsWith('lumina-suite')&&r.request().postDataJSON().op==='deleteExecute',{timeout:35000});
    await button('永久删除 1 条',modal).click();
    const data=await (await res).json();
    assert.ok(data.ok&&data.result.deleteCalls===0&&data.result.status!=='deleted',JSON.stringify(data).slice(0,320));
    assert.equal((await call('source',{id:id(14)})).missing,false);
    await modal.getByText('已停止删除',{exact:true}).waitFor();await shot('01-changed');
    await button('返回核对',modal).click();await close();
    await call('restore',{ids:[id(14)]});assert.deepEqual(await getState(),before);
    pass('archive state changed after review, previous confirmation cannot delete',{reason:data.result.blockedReason,archive:archive.status});return;
 }
 if(phase==='family'){
    await open();await pick(20).check();await review();
    const parent=button('查看含父会话的删除范围',modal);
    await parent.waitFor();await shot('01-child');
    await parent.click();await modal.waitFor();await button('永久删除 3 条',modal).waitFor();
    assert.deepEqual((await modal.locator('li code').allTextContents()).sort(),[19,20,21].map(id));
    assert.match(await modal.innerText(),/原选 1 条，新增 1 条父会话/);
    await shot('02-family');await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
    assert.equal(await manager.locator('[data-pick]:checked').count(),1);
    assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
    pass('explicit scope expansion followed by cancellation has no effect');
    await review();await parent.click();await button('永久删除 3 条',modal).waitFor();
    await accept([19,20,21].map(id));await wait(800);
    await pick(11).check();await pick(14).check();await review();
    assert.match(await modal.innerText(),/本次保留 1 条未勾选的分叉/);
    await shot('03-batch');await accept([11,12,13,14].map(id));await wait(800);await close();
    await button('显示已归档会话',side).click();
    await row(17,side).locator('.lm-side-open').click({button:'right'});await item('永久删除…').click();
    await modal.waitFor();await shot('04-archived');await accept([id(17)]);
    const after=await getState();record('after',after);
    assert.deepEqual(after.filter(r=>!r.found).map(r=>r.n).sort((a,b)=>a-b),permitted);
    pass('three levels + two sides + unrelated single + direct archive, ordinary fork retained');return;
 }
 if(phase==='detach'){
   // The Host reattaches its last selected session across restarts. Change it in
   // the same native UI as a user, without forcing release or stopping a turn.
   const current=await call('source',{id:id(15)});
   assert.equal(current.running,false);
   await attach(1);
   await page.getByText('先按人物关系排列线索。',{exact:false}).first().waitFor();
   await wait(1400);await shot('01-selected-survivor');
   const check=await call('deletePlan',{ids:[id(11),id(14),id(15)]});
   if(check.token)await call('cancelPlan',{token:check.token});
   pass('switched the selected native session deliberately without stopping any task',{status:check.status,running:check.runningIds});
   return;
 }
 if(phase==='active'){
   await attach(15);await page.getByText('用于运行中测试。',{exact:false}).first().waitFor();
   const composer=page.locator('[contenteditable=true]:visible,textarea:visible').last();
   await composer.click();await page.keyboard.insertText('C 仅本地测试运行中保护');
   await page.keyboard.press('Enter');
   const started=Date.now(),model=()=>JSON.parse(fs.readFileSync(join(box.lab,'model-state.json'),'utf8'));
   while(model().phase!=='started'&&Date.now()-started<14000)await wait(120);
   assert.equal(model().phase,'started');assert.equal((await call('source',{id:id(15)})).running,true);
   await shot('01-turn');pass('real DSH turn is running against isolated synthetic provider');
 }
 await open();
 for(const n of (phase==='four'?[11,14]:[11,14,15]))await pick(n).check();
 if(phase==='active'){
   await review();await modal.getByText('已暂停整批删除',{exact:true}).waitFor();
   await shot('02-paused');await button('保留所选会话',modal).click();
   assert.equal(await manager.locator('[data-pick]:checked').count(),3);
   assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
   assert.equal(ops.find(o=>o.op==='deletePlan').deleteCalls,0);
   assert.equal((await call('source',{id:id(15)})).running,true);
   await pick(15).uncheck();
   assert.deepEqual((await review()).sort(),[11,12,13,14].map(id));await shot('03-four');
   await button('取消',modal).click();
   assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
   await close();pass('busy batch 0 deletes, 3 checked, unchecking C produces 4 targets, cancel');
   const end=Date.now()+40000;
   while((await call('source',{id:id(15)})).running&&Date.now()<end)await wait(1200);
   const messages=await call('preview',{id:id(15)});
   assert.ok(messages.messages.some(m=>m.text.includes('本地合成答复')));
   assert.deepEqual(await getState(),before);await shot('04-complete');pass('turn finished normally, no automatic deletion after activity ended');return;
 }
 assert.deepEqual((await review()).sort(),expected);
 await shot('01-confirm');await accept(expected);await wait(700);
 await close();
 await button('显示已归档会话',side).click();
 await row(17,side).locator('.lm-side-open').click({button:'right'});await item('永久删除…').click();
 await modal.waitFor();await shot('02-archived');await accept([id(17)]);
 const after=await getState();record('after',after);
 assert.deepEqual(after.filter(r=>!r.found).map(r=>id(r.n)),[...expected,id(17)]);
 pass('archived menu delete needs no restore; unrelated fork present');
},{synthetic:26000,family,port:35813});
