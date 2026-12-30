import {scenario,wait,assert} from './scenario.mjs';
const redirected=process.argv.includes('--junction');
const restart=process.argv.includes('--restart');
await scenario(restart?'organize-restored':'organize',async({page,button,modal,row,manager,side,open,close,call,id,input,fixture,pass,shot,record,kind})=>{
 const focus=async n=>{
   await row(n).locator('.lm-read').click();
   await manager.locator('.lm-message').first().waitFor();
 };
 const get=n=>call('source',{id:id(n)});
 const catalog=async()=>call('list',{limit:1000});
 const paths=fixture.projects.map(p=>p.path);
 const projects=fixture.projects.map(p=>p.id);
 const change=async(action,op)=>{
   const result=page.waitForResponse(res=>res.url().endsWith('/lumina-suite')&&res.request().postDataJSON()?.op===op,{timeout:24000});
   await action();const res=await result,body=await res.json();
   if(!body.ok)throw Error(body.message||'failed '+op);
   return body.result;
 };
 const action=text=>button(text,manager.locator('.lm-actions')).click();
 const verify=async n=>{
   const s=await get(n);
   assert.equal(s.id,id(n));assert.equal(s.projectId,projects[3]);
   assert.equal(s.workingDirectory,paths[n===4?3:1]);
   const preview=await call('preview',{id:id(n)});
   assert.equal(preview.messages.length,2);
   assert.ok(preview.messages[0].text.includes(n===4?'收集':'聚落'));
 };
 if(restart){
    for(const n of [2,4])await verify(n);
    const result=await get(8);
    assert.deepEqual(result.tags,['青石桥','复核']);
    pass('ownership, both working-directory choices, labels and visible history survived restart');
    await open();await focus(4);await manager.locator('summary').first().click();await shot('01-restored');return;
 }
 await open();
 await button('已归档',manager).click();await focus(6);
 const img=manager.locator('.lm-image');await img.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('.lm-image')?.naturalWidth>0);
 await img.click();assert.equal(await manager.locator('.lm-image-button').getAttribute('aria-expanded'),'true');
 await shot('01-archive-image');
 assert.equal((await get(6)).archived,true);
 pass('read-only archived image loaded at original attachment index without restore');
 await button('全部',manager).click();await focus(8);
 await button('加载更多消息',manager).click();
 await manager.getByText('编号答复 · 65',{exact:true}).waitFor();
 assert.equal(await manager.locator('.lm-message').count(),130);pass('130 visible messages over two real preview pages');
 await action('标签');
 const tag=modal.getByRole('textbox',{name:'标签名称'});
 for(const label of ['青石桥','复核']){await tag.fill(label);await tag.press('Enter');}
 await shot('02-tags');await change(()=>button('保存标签',modal).click(),'classify');
 assert.deepEqual((await get(8)).tags,['青石桥','复核']);
 await input.fill('青石桥');
 const matches=async count=>page.waitForFunction(n=>document.querySelectorAll('.lm-manager .lm-row').length===n,count);
 await matches(4);
 assert.equal(await row(5).count(),0);await shot('03-title-user-reply-tag');
 await manager.getByRole('checkbox',{name:'含工具记录'}).check();await matches(5);
 await row(5).locator('.lm-read').waitFor();await shot('04-tools');
 await manager.getByRole('combobox',{name:'所属项目'}).selectOption(projects[0]);await matches(4);
 await manager.getByRole('checkbox',{name:'含子项目'}).uncheck();await matches(1);
 assert.equal(await row(1).count(),1);pass('title, user, reply and tag by default; tool result opt-in; ancestor and exact project filtering');
 await button('重置',manager).click();
 for(const [n,sync] of [[2,false],[4,true]]){
   const source=await get(n);if(source.projectId===projects[3]){await verify(n);continue;}
   await focus(n);await action('移至项目');
   await modal.getByRole('combobox',{name:'目标项目'}).selectOption(projects[3]);
   const check=modal.getByRole('checkbox',{name:'同步切换到目标工作目录'});assert.equal(await check.isChecked(),false);
   if(sync)await check.check();
   const plan=await change(()=>button('检查移动条件',modal).click(),'movePlan');
   assert.equal(plan.canMove,true,plan.message);
   if(redirected&&sync)assert.equal(plan.resolvedSource,paths[0]);
   await button('确认移动',modal).waitFor();
   await shot(sync?'06-directory':'05-ownership');
   const result=await change(()=>button('确认移动',modal).click(),'moveExecute');
   assert.equal(result.status,'done',result.message);
   await verify(n);
   pass(sync?'moved project, changed execution directory only for selected ID':'moved project, preserved existing directory');
 }
 const oldProject=await call('list',{projectId:projects[1],query:'青石桥'});
 const destination=await call('list',{projectId:projects[3],query:'青石桥'});
 assert.ok(!oldProject.sessions.some(row=>row.id===id(2)));assert.deepEqual(destination.sessions.map(r=>r.id),[id(2)]);
 pass('project search follows membership despite unchanged execution directory');
 record('catalog',{after:(await catalog()).sessions.filter(r=>[id(2),id(4),id(8)].includes(r.id)).map(r=>({id:r.id,tags:r.tags,project:r.projectId,workingDirectoryIndex:paths.indexOf(r.workingDirectory)}))});
 await close();
},{port:35814,redirected});
