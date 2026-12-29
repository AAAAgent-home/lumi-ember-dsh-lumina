// New account-free Desktop profile. Test native shortcut labels and the add-on in the same real sidebar slot.
import {scenario,assert,wait} from './scenario.mjs';
await scenario('no-model',async({page,box,button,side,manager,open,row,close,shot,record,pass,id,input})=>{
 assert.equal(Object.hasOwn(box.env,'DEEPSEEK_API_KEY'),false);
 const launcher=page.locator('[data-lm-launch]');
 const ws=page.locator('[data-lm-windows]');
 const native=page.locator('[data-slot="sidebar.session.action"] button[class$="_newSession"]').first();
 await native.waitFor();
 const bounds=[];
 const metrics=async(label)=>{
   await native.hover();await wait(450);
   const size=await native.evaluate(n=>{
     const b=e=>{const v=e.getBoundingClientRect();return {x:v.x,y:v.y,w:v.width,h:v.height,right:v.right,bottom:v.bottom}};
     const frame=n.closest('[class*="_newSessionRow"]');
     const states=[n,frame.querySelector('[data-lm-windows]'),frame.querySelector('[data-lm-launch]')];
     const text=n.querySelector('[class$="_newSessionLabel"],[class*="_newSessionLabel "]');
     const keys=n.querySelector('[class*="_newSessionShortcut"]');
     const classes=frame.closest('[data-slot="sidebar"]');
     return {row:b(frame),buttons:states.map(b),text:text&&b(text),keys:keys&&b(keys),
       container:getComputedStyle(frame).containerName,client:frame.clientWidth,scroll:frame.scrollWidth,
       resizers:[...document.querySelectorAll('[role="separator"],[class*="resizeHandle" i],[class*="resizeGrip" i],[class$="_handle"],[class*="_handle "]')].filter(e=>e.getBoundingClientRect().width&&['col-resize','ew-resize'].includes(getComputedStyle(e).cursor)).map(e=>[e.tagName,e.getAttribute('aria-label'),b(e)]).slice(0,6),
       sidebar:classes?.getAttribute('data-plugin')};
   });
   bounds.push({label,...size});record('layout',bounds);
   assert.equal(size.container,'lm-session-actions');
   assert.ok(size.scroll<=size.client+2);
   const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1;
   for(const [i,b] of size.buttons.entries()){
     assert.ok(b.w>12&&b.h>12);
     for(const c of size.buttons.slice(i+1))assert.equal(overlap(b,c),false);
   }
   if(size.text&&size.keys){
     assert.ok(size.text.w>15);
     assert.equal(overlap(size.text,size.keys),false,'shortcut covers label');
   }
   return size;
 };
 const normal=await metrics('normal');await shot('01-actions');
 const grip=normal.resizers.find(([,name,b])=>b.h>100&&b.w<25&&Math.abs(b.x-normal.row.right)<40);
 assert.ok(grip,'DSH resizable sidebar grip');
 if(grip){
   const {x,y,w,h}=grip[2];
   await page.mouse.move(x+w/2,y+h/2);await page.mouse.down();
   await page.mouse.move(256,y+h/2,{steps:12});await page.mouse.up();await wait(520);
   const compact=await metrics('minimum');await shot('02-narrow');
   assert.ok(compact.client<normal.client&&compact.client<=244);
 }
 const fold=page.getByRole('button',{name:/收起侧边栏|折叠侧边栏/}).first();
 await fold.click();await wait(550);
 assert.ok(!await launcher.isVisible()&&!await ws.isVisible());
 await shot('03-collapsed');
 await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(500);
 await metrics('restored');
 await ws.click();await page.locator('.lm-window-hub[open]').waitFor();await page.keyboard.press('Escape');
 pass('independent native, manager and window buttons, Windows collapsed controls hidden',{draggable:!!grip});
 await open();await input.fill('走访提纲');
 await row(2).locator('.lm-read').click();await manager.getByText('哪些聚落',{exact:false}).first().waitFor();
 assert.ok(await row(2).isVisible());await shot('04-read-no-model');await input.fill('');
 await button('已归档',manager).click();
 await row(6).locator('.lm-read').click();
 await manager.locator('.lm-image-button').first().waitFor();
 await shot('05-archive-no-model');
 await close();pass('working search and archived image preview with no account and no model key');
},{models:false,port:35815});
