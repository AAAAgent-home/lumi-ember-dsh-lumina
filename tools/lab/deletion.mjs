// Destructive fixture exercise. Every planned and executed ID is checked against
// the freshly generated marker and the closed list of synthetic fixtures.
import {scenario,wait,assert} from './scenario.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
const phase=process.argv.find(arg=>['active','commit','verify','four','verify4','diagnose','detach'].includes(arg))||'active';
await scenario('delete-'+phase,async({page,side,manager,modal,box,fixture,ops,id,button,row,item,open,close,call,shot,pass,record})=>{
 const marker=JSON.parse(fs.readFileSync(join(box.lab,'isolation.json')));
 assert.equal(marker.root,box.lab);assert.equal(marker.purpose,'lumina-synthetic-v1');
 const allowed=[11,12,13,14,15,17].map(id);
 for(const n of [11,12,13,14,15,17])assert.equal(id(n),'session-10000000-0000-4000-8000-'+String(n).padStart(12,'0'));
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
},{synthetic:26000,port:35813});
