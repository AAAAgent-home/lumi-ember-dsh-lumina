import {scenario,wait,assert} from './scenario.mjs';
await scenario('surface',async({page,side,shot,record,pass,id,row,item,button,open,close,manager,modal,call,ops,kind})=>{
  if(!await page.locator('.lm-side[data-show-lumina]').count())await button('刷新侧栏',side).click();
  await page.locator('.lm-side[data-show-lumina] .lm-side-session').first().waitFor({timeout:35000});
  const inspect=()=>page.evaluate(()=>{
    const root=document.querySelector('.lm-side'),outer=root.closest('[data-sidebar-list-area]');
    const describe=el=>({tag:el.tagName,cls:el.className,style:[getComputedStyle(el).display,getComputedStyle(el).overflow],role:el.getAttribute('role'),
      zone:Object.values(el.getBoundingClientRect().toJSON()).slice(0,4),row:el.querySelectorAll('[data-row-key]').length,lm:el.querySelectorAll('[data-lm-session-id]').length});
    return {visible:root.hasAttribute('data-show-lumina'),parent:describe(outer),children:[...outer.children].map(describe),groups:[...root.querySelectorAll('[data-lm-group]')].map(el=>[el.textContent,el.style.getPropertyValue('--lm-side-level')])};
  });
  const tree=await inspect();record('tree',tree);console.log(JSON.stringify(tree).slice(0,760));
  await shot('01-side');assert.equal(tree.visible,true);assert.equal(tree.groups.length,5);
  assert.equal(tree.groups.find(([title])=>title.startsWith('notes'))[1],'2');
  pass('enhanced tree with three levels');
  const first=row(7,side).locator('.lm-side-open');
  await first.click({button:'right'});
  await item('复制').waitFor();await shot('02-menu');await item('复制').click();
  await item('复制标题').waitFor();await shot('03-copy');
  if(kind==='web'){
    await item('复制标题').click();
    await page.getByText('已复制标题',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'整理访谈 · 多轮');
    pass('copy into isolated Web clipboard');
  }else{await page.keyboard.press('Escape');await page.keyboard.press('Escape');}
  await page.keyboard.press('Escape');
  await row(11,side).locator('.lm-side-open').click({button:'right'});
  await item('永久删除…').click();
  await modal.waitFor();await shot('04-confirm');
  assert.equal(await modal.locator('li').count(),3);
  assert.equal(await button('永久删除 3 条',modal).isDisabled(),true);
  await button('取消',modal).click();
  assert.equal(ops.filter(o=>o.op==='deleteExecute').length,0);
  pass('side menu deletion review exact A plus A1 plus A2, cancelled');
  await open();
  for(const n of [11,14])await row(n).getByRole('checkbox').check();
  await button('永久删除',manager.locator('.lm-batch')).click();
  await modal.waitFor();await shot('05-batch');
  assert.deepEqual((await modal.locator('li code').allTextContents()).sort(),[11,12,13,14].map(id));
  await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
  assert.equal(await manager.locator('[data-pick]:checked').count(),2);
  pass('batch review exact 4, Escape retains selection');
  const plan=await call('deletePlan',{ids:[id(11)]});
  assert.ok(plan.canDelete);
  const args={token:plan.token,targetIds:plan.targets.map(t=>t.id)};
  await assert.rejects(call('deleteExecute',args),/confirmation\/invalid/);
  await assert.rejects(call('deleteExecute',{...args,confirmed:true}),/confirmation\/invalid/);
  const check=await call('list',{});
  assert.ok(check.sessions.find(row=>row.id===id(11)));pass('missing confirmation and replay rejected');
  await close();
  const begin=ops.filter(o=>o.op==='sidebar').length;
  await wait(2700);pass('idle measurement',{requests:ops.filter(o=>o.op==='sidebar').length-begin,ms:2700});
});
