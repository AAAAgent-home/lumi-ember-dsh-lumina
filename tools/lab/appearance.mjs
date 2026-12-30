// Runs against the isolated DSH Host. No edits to session content or projects.
import {scenario,assert,wait} from './scenario.mjs';
const restored=process.argv.includes('--restart');
await scenario(restored?'appearance-restored':'appearance',async({page,kind,id,row,side,pass,record,shot,button})=>{
 const dialog=page.locator('dialog#lumina-settings[open]');
 const main=page.locator('.lumina-scene-control');
 const compact=page.locator('.lumina-compact-appearance-trigger');
 const state=async()=>page.evaluate(()=>{
   const d=document.querySelector('dialog#lumina-settings');
   const nodes=[d,...d.querySelectorAll('.lm-ap-scroll,.lm-ap-current,.lm-ap-collection,section,label,header,#lm-ap-session')];
   return {
     width:innerWidth,scope:d.dataset.scope,title:d.querySelector('h2').innerText,
     modal:document.querySelectorAll('dialog[open]').length,
     feedback:d.querySelector('header p').innerText,
     focus:document.activeElement?.dataset.appearanceKey||document.activeElement?.className,
     overflow:nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.className||n.tagName),
     effective:document.body.dataset.luminaOutfit,
     pet:document.querySelector('#lumina-chibi')?.getAttribute('src')?.split('/').pop(),
     portrait:document.querySelector('#lumina-portrait')?.getAttribute('src')?.split('/').pop(),
     wall:document.querySelector('#lumina-scene')?.dataset.lmWall,
     hud:document.querySelectorAll('#lumina-sidebar-mascot [data-holo-panel]').length,
     video:document.querySelectorAll('#lumina-scene video').length,
   };
 });
 const seen=[];
 async function frame(name,scope='global'){
   await wait(330);
   const s=await state();seen.push({name,...s});record('frames',seen);
   await shot(name);assert.equal(s.modal,1);assert.equal(s.scope,scope);assert.deepEqual(s.overflow,[]);
   return s;
 }
 const g=(k,v)=>dialog.locator('[data-key="'+k+'"]').selectOption(v);
 const s=(k,v)=>dialog.locator('[data-appearance-key="'+k+'"]').selectOption(v);
 const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:standalone:v1')).values);
 const locals=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
 const esc=()=>page.keyboard.press('Escape');
 const openSession=async()=>{await button('当前会话外观',dialog).click();await dialog.locator('#lm-ap-session').waitFor();};
 const nav=async text=>{await button(text,dialog.locator('nav')).click();await wait(800);};
 await row(2,side).locator('.lm-side-open').click();
 await page.getByText('按距离和交通方式记录。',{exact:false}).first().waitFor();
 await wait(740);await page.bringToFront();
 assert.equal(await main.innerText(),'全局外观');
 await main.click();await dialog.waitFor();
 assert.equal(await main.getAttribute('aria-expanded'),'true');
 assert.equal(await dialog.locator('[data-gallery=stills] button').count(),8);
 assert.equal(await dialog.locator('[data-gallery=motion] button').count(),4);
 assert.equal(await dialog.locator('nav button').count(),5);
 const still='wall-lm-still-glasshouse';
 if(restored){
   assert.equal((await prefs()).outfit,'field');assert.equal((await prefs()).displayRig,'holo');
   assert.equal((await locals())[id(2)].outfit,'everyday');
   await openSession();
   const f=await frame('01-restored','session');assert.equal(f.effective,'everyday');assert.equal(f.hud,4);
   await button('恢复跟随全局',dialog).click();assert.equal((await locals())[id(2)],undefined);
   const after=await frame('02-inherit','session');assert.equal(after.effective,'field');assert.equal(after.wall,still.slice(5));
   assert.equal(after.focus,'outfit');
   await esc();await esc();pass('cold restart restored the session and reset only this session');return;
 }
 await frame('01-gallery');
 await g('theme','dark');await g('outfit','field');
 await dialog.locator('[data-lm-wall-choice="'+still+'"]').click();
 await nav('衣装与桌宠');
 await dialog.locator('[data-key=artwork]').check();
 const a=await frame('02-field');
 assert.equal(a.effective,'field');assert.match(a.pet,/^field-/);assert.equal(a.portrait,'field-portrait.webp');
 assert.equal(a.video,0);assert.match(a.feedback,/已保存/);
 await g('displayRig','holo');
 const b=await frame('03-holo');
 assert.equal(b.hud,4);assert.equal(b.pet,'everyday-mascot-normal.webp');assert.equal(b.effective,'field');
 pass('global outfit changes portrait and classic pet, hologram retains fixed everyday sprite');
 const globalScroll=await dialog.locator('.lm-ap-scroll').evaluate(n=>n.scrollTop);
 await openSession();
 assert.equal(await dialog.locator('.lm-ap-current strong').innerText(),'走访提纲');
 await s('outfit','everyday');await s('sceneChoice','wall-lm-still-aquarium');
 const c=await frame('04-overrides','session');
 assert.match(c.feedback,/已覆盖 2 项/);assert.equal(c.effective,'everyday');assert.equal(c.video,0);
 assert.equal((await prefs()).outfit,'field');assert.equal((await prefs()).sceneChoice,still);
 assert.equal((await locals())[id(2)].outfit,'everyday');
 await esc();const d=await frame('05-back');
 assert.match(await dialog.locator('.lm-ap-wall-scope').textContent(),/水母来信/);
 assert.match(d.feedback,/会话使用常服/);
 assert.equal(d.focus,'lm-ap-scope');
 assert.ok(Math.abs(globalScroll-await dialog.locator('.lm-ap-scroll').evaluate(n=>n.scrollTop))<2);
 await esc();assert.equal(await dialog.count(),0);
 assert.equal(await main.getAttribute('aria-expanded'),'false');
 assert.ok(await main.evaluate(n=>n===document.activeElement));
 pass('single modal, precise scope, Escape returns to previous scroll and trigger');
 await main.click();await openSession();await button('恢复跟随全局',dialog).click();
 assert.equal((await locals())[id(2)],undefined);
 assert.equal((await state()).focus,'outfit');
 assert.equal((await state()).effective,'field');assert.match((await state()).feedback,/已恢复/);
 await button('返回全局外观',dialog).click();await button('关闭',dialog).click();
 await page.getByRole('button',{name:/收起侧边栏|折叠侧边栏/}).first().click();
 await wait(700);await compact.click();assert.equal(await compact.getAttribute('aria-label'),'全局外观');
 await frame('06-compact');await openSession();await s('outfit','everyday');
 assert.equal((await locals())[id(2)].outfit,'everyday');
 await frame('06-compact-session','session');
 await button('恢复跟随全局',dialog).click();await esc();await esc();
 assert.ok(await compact.evaluate(n=>n===document.activeElement));
 await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(750);
 pass('compact trigger, explicit back and restore inheritance');
 await main.click();await g('motionEdition','h3');await nav('启动片头');
 await button('预览片头',dialog).click();
 const movie=page.locator('.lumina-boot-overlay[open]');
 await movie.waitFor();
 assert.equal(await page.locator('dialog[open]').count(),1);assert.equal(await movie.getAttribute('data-outfit'),'field');
 assert.equal(await movie.getAttribute('data-edition'),'h3');await esc();await dialog.waitFor();
 assert.ok(await button('预览片头',dialog).evaluate(n=>n===document.activeElement));
 await openSession();await s('outfit','everyday');
 await button('按会话衣装预览片头',dialog).click();await movie.waitFor();
 assert.equal(await movie.getAttribute('data-outfit'),'everyday');assert.equal(await page.locator('dialog[open]').count(),1);
 await esc();await dialog.waitFor();assert.equal((await state()).scope,'session');
 await esc();await g('theme','light');pass('global and manual session H3 previews use the intended outfit, release the modal and restore focus');
 if(kind==='web'){
   for(const [width,height] of [[1280,820],[630,660],[490,680],[375,720],[340,460]]){
     await page.setViewportSize({width,height});await nav('衣装与桌宠');
     await frame('07-outfit-'+width);await openSession();await frame('08-session-'+width,'session');await esc();
     const back=await state();assert.equal(back.scope,'global');assert.equal(back.modal,1);assert.equal(back.focus,'lm-ap-scope');
   }
   await page.setViewportSize({width:1280,height:820});
   pass('wide and narrow light layouts have no clipped controls');
 }
 await button('关闭',dialog).click();
 await row(3,side).locator('.lm-side-open').click();await wait(950);
 await main.click();await openSession();assert.equal((await state()).effective,'field');
 assert.equal((await locals())[id(2)].outfit,'everyday');
 await button('关闭',dialog).click();pass('closing a session view does not overwrite any other session');
},{port:35853,worktrees:false});
