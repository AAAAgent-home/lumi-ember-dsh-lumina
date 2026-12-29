import {scenario,wait,assert} from './scenario.mjs';
const restart=process.argv.includes('--restart');
await scenario(restart?'settings-restored':'settings',async({page,side,shot,record,pass,id,row,item,button,open,close,manager,call,ops,kind})=>{
 const settings=page.locator('.lm-settings');
 const pref=()=>call('settings');
 const choose=async key=>{await settings.getByLabel('选择功能预设',{exact:true}).selectOption(key);};
 const changed=async(action,op)=>{
   const response=page.waitForResponse(res=>res.url().endsWith('lumina-suite')&&res.request().postDataJSON()?.op===op,{timeout:15000});
   await action();const res=await response;
   const body=await res.json();
   if(!body.ok)throw Error(body.message||'failed '+op);
   if(op==='changeSettings')await settings.locator('xpath=self::*[@aria-busy="false"]').waitFor();
   return body.result;
 };
 const change=action=>changed(action,'changeSettings');
 const apply=()=>change(()=>button('应用预设',settings).click());
 const toggle=k=>change(()=>settings.locator('[data-lm-feature="'+k+'"] [role=switch]').click());
 const checkSide=async()=>{await page.locator('.lm-side[data-show-lumina] .lm-side-session').first().waitFor({timeout:45000});};
 const section='访谈材料';
 await checkSide();
 let data=await pref();
 if(restart){
   assert.deepEqual([data.active.name,data.active.modified,data.motion],['田野工作',false,'reduced']);
   assert.equal(data.modules.appearance,false);
   assert.equal(await page.locator('body[data-dsh-lumina-amber]').count(),0);
   const found=await call('list',{sectionId:(await call('list',{})).sections.find(s=>s.name===section).id});
   assert.deepEqual(found.sessions.map(s=>s.id),[id(7)]);
   pass('native storage persisted across host restart');
 }else{
   await button('分区',side).click();
   if(!(await call('list',{})).sections.some(s=>s.name===section)){
     await button('新建分区',side).first().click();
     await side.getByLabel('分区名称').fill(section);
     await changed(()=>button('创建',side).click(),'classify');
   }
   const session=row(7,side);await session.hover();
   const current=await call('source',{id:id(7)});
   if(current.sectionId==null){
     await button('移至分区 · 整理访谈 · 多轮',session).click();
     await side.getByLabel('目标分区',{exact:true}).selectOption({label:section});
     await changed(()=>button('确认移动',side).click(),'classify');
   }
   await button(section,side).waitFor();await shot('01-assigned');
   const after=await call('source',{id:id(7)});
   assert.equal(after.workingDirectory,current.workingDirectory);assert.equal(after.projectId,current.projectId);assert.ok(after.sectionId);
   await changed(()=>button(section,side).click(),'classify');
   await side.locator('[aria-label="'+section+'"][aria-expanded=false]').waitFor();
   await side.getByRole('searchbox').fill('多轮');await row(7,side).waitFor();
   await side.getByRole('searchbox').fill('');await row(7,side).waitFor({state:'hidden'});
   pass('classification preserved project and cwd, temporary search expansion');
 }
 await open();await button('套件设置',manager).click();
 await settings.waitFor();await shot('02-native-settings');
 assert.equal(await settings.getByRole('switch').count(),7);
 pass('real DSH setting section');
 if(restart){
   await choose('full');await apply();await checkSide();await shot('03-full');
   const selected=(await pref()).presets.find(p=>p.name==='田野工作');
   await choose(selected.id);await button('删除预设',settings).click();
   await change(()=>button('确认删除',settings).click());
   assert.ok((await pref()).modules.appearance);pass('delete custom preserved applied full switches');return;
 }
 await choose('nativePlus');await shot('03-diff');
 if(await button('应用预设',settings).isEnabled())await apply();
 await page.locator('body[data-dsh-lumina-amber]').waitFor({state:'detached'});
 await shot('04-native-plus');
 const old=await pref();assert.equal(old.modules.manager,true);
 assert.equal(old.modules.appearance,false);assert.equal(old.modules.mascot,false);
 pass('appearance and mascot off while manager and actions remain');
 for(const k of ['sidebar','contextMenu','worktree','multiWindow','manager','mascot','appearance']){
   await toggle(k);await toggle(k);
 }
 await checkSide();
 assert.equal(await page.locator('.lm-side').count(),1);assert.equal(await page.locator('[data-lm-launch]').count(),1);
 pass('14 independent changes, one launcher and sidebar');
 await toggle('worktree');await settings.getByText('已修改',{exact:true}).waitFor();
 await change(()=>settings.getByText('减弱',{exact:true}).click());
 if(!(await pref()).presets.find(p=>p.name==='田野工作')){
   await button('另存当前开关',settings).click();
   await settings.getByLabel('预设名称',{exact:true}).fill('田野工作');
   await change(()=>button('保存预设',settings).click());
 }
 await choose((await pref()).presets.find(p=>p.name==='田野工作').id);
 if(await button('应用预设',settings).isEnabled())await apply();
 data=await pref();assert.equal(data.active.name,'田野工作');assert.equal(data.motion,'reduced');
 assert.equal(data.active.modified,false);
 await shot('05-custom');
 await button('打开会话管理器',settings).click();
 await manager.waitFor();await manager.locator('.lm-row').first().waitFor();
 await shot('06-manager-without-skin');await close();
 pass('saved custom preset, reduced motion, manager usable without skin');
 record('snapshot',data);
},{port:35812});
