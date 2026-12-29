import {scenario,assert,wait} from './scenario.mjs';
await scenario('rig',async({page,kind,pass,shot,open,close,manager,button,call,record})=>{
 const get=k=>page.locator('#lumina-settings [data-key="'+k+'"]');
 const global=page.locator('#lumina-settings'),prefs=page.locator('.lm-settings');
 const status=page.locator('.lm-holo:visible');
 const panel=async()=>{
   await open();await button('套件设置',manager).click();await prefs.waitFor();
 };
 const view=async()=>{await panel();await button('全局外观设置',prefs).click();await global.waitFor();};
 const leave=async()=>{await page.keyboard.press('Escape');await prefs.waitFor({state:'hidden'});await wait(480);};
 const toggle=async key=>{
   const response=page.waitForResponse(r=>r.url().endsWith('lumina-suite')&&r.request().postDataJSON().op==='changeSettings');
   await prefs.locator('[data-lm-feature="'+key+'"] [role=switch]').click();
   const data=await (await response).json();assert.ok(data.ok,data.message);
   await prefs.locator('xpath=self::*[@aria-busy="false"]').waitFor();
 };
 const capture=async key=>{
   const entries=await page.evaluate(()=>{
      const all=s=>Array.from(document.querySelectorAll(s)).filter(n=>n.checkVisibility()&&n.getBoundingClientRect().width);
      const el=all('.lm-holo')[0],stage=el?.parentElement;
      const rect=n=>{const r=n?.getBoundingClientRect();return r&&[r.x,r.y,r.width,r.height].map(Math.round);};
      return {panels:all('[data-holo-panel]').map(el=>el.getAttribute('data-holo-panel')),
       single:all('.lm-holo').length,avatar:stage?.querySelector('img')?.getAttribute('src')?.split('/').at(-1),
       avatarRect:rect(stage?.querySelector('img')),overlayRect:rect(el),motion:el?.dataset.motion,compute:el?.dataset.compute,
       old:all('.lumina-monitors').length,visibleLaunch:all('[data-lm-launch],#lumina-archive-trigger').length,
       top:rect(all('.lm-side')[0])?.[1],height:innerHeight,theme:document.body.hasAttribute('data-dsh-lumina-amber')};
   });
   record(key,entries);
   assert.deepEqual(entries.panels,['astrolabe','phase','cell','cadence']);
   assert.equal(entries.single,1);assert.equal(entries.old,0);assert.equal(entries.visibleLaunch,1);
   assert.equal(entries.avatar,'everyday-mascot-normal.webp');assert.deepEqual(entries.overlayRect,entries.avatarRect);
   assert.ok(entries.height-entries.top>=210);
   await shot(key);return entries;
 };
 await page.bringToFront();
 await view();await get('displayRig').selectOption('holo');await get('theme').selectOption('light');await shot('01-settings');
 await button('关闭',global).click();await status.waitFor();await wait(420);
 await capture('02-light');pass('native settings select a separate four-panel overlay, one original avatar, old screens hidden');
 await view();await get('theme').selectOption('dark');await button('关闭',global).click();await wait(350);
 await capture('03-dark');
 await page.emulateMedia({reducedMotion:'reduce'});await wait(400);
 const reduced=await capture('04-reduced');assert.equal(reduced.motion,'still');
 assert.equal(await page.locator('.lm-holo').evaluate(n=>n.getAnimations({subtree:true}).filter(x=>x.playState==='running').length),0);
 pass('light and dark, reduced motion stops all hologram animations');
 await page.emulateMedia({reducedMotion:'no-preference'});await wait(180);
 await panel();await toggle('appearance');await leave();
 await page.locator('.lm-pet [data-holo-panel]').first().waitFor();
 const only=await capture('05-mascot-only');assert.equal(only.theme,false);pass('mascot remains mounted without theme');
 await panel();await toggle('mascot');await leave();
 assert.equal(await page.locator('.lm-pet,.lm-holo,#lumina-chibi').count(),0);
 await open();await shot('06-no-skin');await close();
 pass('no skin, no mascot, manager still available');
 await panel();await toggle('appearance');await toggle('mascot');await leave();
 await capture('07-reenabled');pass('re-enable preserves the four-screen choice and creates no duplicate');
 await view();await get('displayRig').selectOption('classic');await get('theme').selectOption('auto');
 await button('关闭',global).click();await wait(250);assert.equal(await page.locator('.lm-holo').count(),0);
 assert.ok(await page.locator('#lumina-chibi').isVisible());await shot('08-classic');
 pass('return to original avatar');
},{port:35817});
