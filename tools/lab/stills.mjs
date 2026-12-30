import {scenario,assert,wait} from './scenario.mjs';
import {luminaMedia} from '../../lib/media.js';
const restart=process.argv.includes('--restart');
const {stills}=luminaMedia;
await scenario(restart?'stills-restored':'stills',async({page,app,kind,record,pass,shot,id,row,side,manager,button,open})=>{
 const scene=page.locator('#lumina-scene'),gallery=page.locator('#lumina-settings'),requests=[],state=[];
 const prefix='/skin-assets/lumina-amber/';
 const key=w=>'wall-'+w.id;
 const media=url=>url.includes(prefix)&&/(?:stills|walls)\//.test(url)?url.split(prefix)[1]?.split(/[?#]/)[0]:null;
 const initial=(await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>e.name))).map(media).filter(Boolean);
 const watch=request=>{const path=media(request.url());if(path)requests.push(path);};
 page.on('request',watch);
 let openedRail=false;
 const openLook=async()=>{
   if(await gallery.isVisible())return;
   const settings=page.locator('.lm-settings:visible').first();
   const trigger=page.locator('.lumina-scene-control:visible,.lumina-compact-appearance-trigger:visible').first();
   if(!await settings.isVisible()&&!await trigger.isVisible()){
     const reveal=page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first();
     if(await reveal.isVisible()){await reveal.click();openedRail=true;await wait(440);}
   }
   if(await trigger.isVisible()&&!await settings.isVisible())await trigger.click();
   else{
     if(!await settings.isVisible()){await open();await button('套件设置',manager).click();}
     await button('全局外观设置',settings).click();
   }
   await gallery.waitFor();
 };
 const exit=async()=>{
   await button('关闭',gallery).click();await gallery.waitFor({state:'hidden'});
   if(openedRail){
     const fold=page.getByRole('button',{name:/收起侧边栏|折叠侧边栏|关闭侧边栏/}).first();
     if(await fold.isVisible())await fold.click();openedRail=false;await wait(380);
   }
 };
 const set=(k,v)=>gallery.locator('[data-key="'+k+'"]').selectOption(v);
 const choose=async w=>{await gallery.locator('[data-lm-wall-choice="'+key(w)+'"]').click();};
 const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:standalone:v1')||'{}').values);
 const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
 const check=async(w,q='lite')=>{
   await page.waitForFunction(([id,q])=>{
     const n=document.querySelector('#lumina-scene'),img=n?.querySelector('#lumina-scene-image');
     return n?.dataset.lmWall===id&&n.dataset.wallpaperStatus==='illustration'&&n.dataset.stillQuality===q&&
       img.complete&&img.naturalWidth===(q==='native'?1672:1280)&&!n.querySelector('video');
   },[w.id,q],{timeout:12000});
   const s=await scene.evaluate(n=>{
     const img=n.querySelector('#lumina-scene-image');
     return {id:n.dataset.lmWall,quality:n.dataset.stillQuality,status:n.dataset.wallpaperStatus,
       theme:document.body.getAttribute('data-lumina-theme'),width:img.naturalWidth,height:img.naturalHeight,viewport:[innerWidth,innerHeight],
       src:img.getAttribute('src').split('/lumina-amber/').pop(),position:getComputedStyle(img).objectPosition,visible:img.checkVisibility(),
       running:n.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===Infinity&&a.playState==='running').length,
       videos:n.querySelectorAll('video').length};
   });
   assert.equal(s.running,0);assert.equal(s.videos,0);assert.equal(s.src,'stills/'+q+'/'+w.id+'.webp');
   assert.equal(s.position,(s.viewport[0]<=s.viewport[1]?w.narrow:w.x)+'% '+w.y+'%');
   assert.deepEqual([s.width,s.height],q==='native'?[1672,941]:[1280,720]);
   state.push(s);return s;
 };
 const openSession=async()=>{
   const trigger=page.locator('.lumina-scene-control:visible,.lumina-compact-appearance-trigger:visible').first();
   await trigger.click();await button('当前会话外观',gallery).click();
   return page.locator('#lm-ap-session:visible');
 };
 const pickSession=async w=>{
   const dialog=await openSession();
   const select=dialog.locator('[data-appearance-key=sceneChoice]');
   assert.equal(await select.locator('optgroup[label="静景集 01"] option').count(),8);
   await select.selectOption(w?key(w):'inherit');
   await exit();
 };
 const openChat=async()=>{
   const setting=page.locator('.lm-settings:visible').first();
   if(await setting.isVisible()){await page.keyboard.press('Escape');await wait(450);}
   await row(2,side).locator('.lm-side-open').click();
   await page.getByText('按距离和交通方式记录。',{exact:false}).first().waitFor();
   await wait(550);
 };
 const video=async mode=>{
   await page.waitForFunction(m=>{
     const n=document.querySelector('#lumina-scene'),v=n.querySelector('video');
     return !v?.paused&&n.dataset.wallpaperStatus===m&&v.currentTime>.18&&v.src.endsWith('-'+m+'.mp4');
   },mode,{timeout:15000});
 };
 const noVideos=paths=>assert.deepEqual(paths.filter(p=>/\.mp4$/i.test(p)),[]);
 const source=w=>'stills/lite/'+w.id+'.webp';
 try{
   await page.bringToFront();
   if(restart){
     assert.equal((await prefs()).sceneChoice,key(stills[0]));assert.equal((await prefs()).wallpaperMode,'low');
     assert.equal((await saved())[id(2)].sceneChoice,key(stills[7]));
     await openChat();await check(stills[7]);await shot('01-session');
     await pickSession(null);await check(stills[0]);await shot('02-inherit');
     noVideos([...initial,...requests]);pass('cold restart, session-specific still, restore global without video');
     await openLook();await set('sceneChoice','wall-aurora');await exit();await video('low');await shot('03-motion');
     assert.equal((await prefs()).wallpaperMode,'low');pass('return to low motion after restart');return;
   }
   await openLook();
   const pre=await prefs();
   assert.equal(await gallery.locator('[data-gallery=stills] button').count(),8);
   assert.equal(await gallery.locator('[data-gallery=motion] button').count(),4);
   assert.equal(await gallery.locator('optgroup[label="静景集 01"] option').count(),8);
   assert.equal(await gallery.locator('[data-key=sceneChoice] option').count(),16);
   await page.waitForFunction(()=>[...document.querySelectorAll('.lm-ap-gallery img')].every(i=>i.complete&&i.naturalWidth===384&&i.naturalHeight===216));
   assert.equal(requests.filter(p=>p.includes('/thumbs/')).length,12);
   assert.deepEqual(requests.filter(p=>!p.includes('/thumbs/')),[]);
   await shot('01-gallery');pass('four motion and eight still choices load only twelve small previews');
   await set('theme','dark');await set('wallpaperMode','loop');await set('sceneChoice','wall-train');await exit();
   await video('loop');
   const old=await scene.locator('video').elementHandle();
   await openLook();const offset=requests.length;
   await choose(stills[0]);await check(stills[0]);
   const released=await old.evaluate(v=>({paused:v.paused,source:v.hasAttribute('src'),poster:v.hasAttribute('poster'),connected:v.isConnected,loop:v.loop}));
   assert.deepEqual(released,{paused:true,source:false,poster:false,connected:false,loop:false});
   await old.dispose();record('released',released);pass('live loop detached and source/poster removed',released);
   await wait(400);assert.deepEqual([...new Set(requests.slice(offset))],[source(stills[0])]);
   for(const mode of ['auto','still','loop','low']){
     await set('wallpaperMode',mode);await check(stills[0]);assert.equal((await prefs()).wallpaperMode,mode);
   }
   await set('theme','light');await exit();await shot('02-light');
   await openLook();
   for(const w of stills.slice(1)){
     const at=requests.length;await choose(w);await check(w);
     assert.deepEqual([...new Set(requests.slice(at))],[source(w)]);
   }
   await set('theme','dark');await set('stillQuality','native');await check(stills[7],'native');
   for(const w of stills.slice(0,7)){
     const at=requests.length;await choose(w);await check(w,'native');
     assert.deepEqual([...new Set(requests.slice(at))],['stills/native/'+w.id+'.webp']);
   }
   for(const quality of ['lite','native']){
     const names=new Set(state.filter(r=>r.quality===quality).map(r=>r.id));
     assert.deepEqual(names,new Set(stills.map(w=>w.id)));
   }
   await choose(stills[7]);await check(stills[7],'native');
   await shot('03-gallery-dark');await exit();await shot('04-dark-hd');
   pass('all eight images decode at both qualities on selection with no unrelated fetches');
   if(kind==='desktop'){
     const handle=await app.browserWindow(page);
     await handle.evaluate(w=>{w.setMinimumSize(480,500);w.setContentSize(590,796);});await handle.dispose();
   }else await page.setViewportSize({width:480,height:740});
   await wait(760);
   const narrow=await check(stills[7],'native');
   assert.ok(narrow.viewport[0]<narrow.viewport[1]);await shot('05-narrow');
   if(process.argv.includes('--all-ratios')){
     for(const w of stills){
       await openLook();await choose(w);await exit();
       const s=await check(w,'native');
       assert.ok(s.viewport[0]<s.viewport[1]);
       assert.ok(s.visible);await shot('narrow-'+w.id);
     }
     pass('eight narrow crops keep their assigned anchor points');
   }
   if(kind==='desktop'){
     const handle=await app.browserWindow(page);await handle.evaluate(w=>w.setContentSize(1130,680));await handle.dispose();
   }else await page.setViewportSize({width:1280,height:740});
   await wait(600);await openLook();await set('stillQuality','lite');await choose(stills[0]);await exit();
   await openChat();await check(stills[0]);await shot('06-chat');
   await page.getByRole('button',{name:/收起侧边栏|折叠侧边栏/}).first().click();await wait(680);await check(stills[0]);await shot('07-fold');
   await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(700);
   const modes={};
   for(const mode of ['solid','open','gradient']){
     const panel=await openSession();
     await panel.locator('[data-appearance-key=readingVeil]').selectOption(mode);
     await exit();
     await wait(250);
     modes[mode]=await page.locator('[data-chat-flow]').first().evaluate(n=>({bg:getComputedStyle(n).background,filter:getComputedStyle(n).backdropFilter}));
     assert.equal(modes[mode].filter,'none');
   }
   assert.equal(new Set(Object.values(modes).map(x=>x.bg)).size,3);
   record('reading',modes);
   pass('three reading veils remain distinct without full-column blur');
   await pickSession(stills[7]);await check(stills[7]);await shot('08-session');
   assert.equal((await saved())[id(2)].sceneChoice,key(stills[7]));
   const post=await prefs();
   for(const prop of ['outfit','mascot','displayRig','motion','motionEdition','quiet'])assert.equal(post[prop],pre[prop]);
   assert.equal(post.sceneChoice,key(stills[0]));assert.equal(post.wallpaperMode,'low');
   noVideos(requests.slice(offset));
   pass('still-only in every playback mode, no video requests, narrow crop, sidebar, session override and independent pet',{stillPhase:requests.slice(offset)});
   if(kind==='web'){
     await pickSession(null);await check(stills[0]);
     await openLook();await set('sceneChoice','wall-orbit');await exit();await video('low');pass('motion restored without resetting preference');
   }
 }finally{record('media',{state,initial,requests});page.off('request',watch);}
},{port:35814});
