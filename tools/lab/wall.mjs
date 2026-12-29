import {scenario,assert,wait} from './scenario.mjs';
import {luminaMedia} from '../../lib/media.js';
const selected=process.argv.find(s=>s.startsWith('--wall='))?.slice(7)||'observatory';
const wall=luminaMedia.walls.find(w=>w.id===selected);assert.ok(wall);
const injectError=process.argv.includes('--inject-video-error');
await scenario('wall',async({page,app,kind,manager,button,open,close,pass,shot,record,row,side})=>{
 const global=page.locator('#lumina-settings'),scene=page.locator('#lumina-scene'),vid=scene.locator('video');
 const settings=async()=>{
   await open();await button('套件设置',manager).click();
   await button('全局外观设置',page.locator('.lm-settings')).click();await global.waitFor();
 };
 const set=(key,value)=>global.locator('[data-key="'+key+'"]').selectOption(value);
 const state=()=>scene.evaluate(n=>{
   const v=n.querySelector('video'),img=n.querySelector('#lumina-scene-image'),q=v.getVideoPlaybackQuality();
   return {wall:n.dataset.lmWall,status:n.dataset.wallpaperStatus,visible:!!(v.checkVisibility()&&!v.hidden),
     focus:document.hasFocus(),hidden:document.hidden,paused:v.paused,muted:v.muted,loop:v.loop,
     rate:v.playbackRate,src:v.getAttribute('src'),time:v.currentTime,duration:v.duration,
     size:[v.videoWidth,v.videoHeight],posterSize:[img.naturalWidth,img.naturalHeight],
     image:img.checkVisibility(),position:getComputedStyle(img).objectPosition,
     dropped:q.droppedVideoFrames,frames:q.totalVideoFrames,error:v.error?.code};
 });
 const until=async label=>{
   try{await page.waitForFunction(label=>document.querySelector('#lumina-scene')?.dataset.wallpaperStatus===label,label,{timeout:13000});}
   catch(e){throw Error('expected '+label+' actual '+JSON.stringify(await state()));}
 };
 const playing=async type=>{
   await until(type);await wait(580);const before=await state();await wait(900);const after=await state();
   record(type+'-sample',{before,after});assert.equal(after.visible,true);assert.ok(!after.paused&&after.muted&&after.loop&&after.rate===1);
   assert.ok(after.frames>before.frames && after.time>before.time+.25 && after.size[0]>1000,JSON.stringify({before,after}));
   assert.ok(after.src.endsWith('/walls/'+wall.id+'-'+type+'.mp4'));
   assert.equal(await page.locator('video:visible').count(),1);record(type,after);pass('foreground decode '+type,after);
 };
 const exit=()=>button('关闭',global).click();
 await page.bringToFront();
 if(injectError){
   assert.equal(kind,'web');
   await page.route('**/walls/'+wall.id+'-loop.mp4',route=>route.fulfill({status:404,body:''}));
 }
 await settings();await set('theme','light');await set('wallpaperMode','loop');await set('sceneChoice','wall-'+wall.id);await exit();
 if(injectError){
   await until('failed');await wait(480);const s=await state();assert.ok(s.image&&s.paused&&!s.visible&&s.posterSize[0]>1000);await shot('poster-fallback');
   pass('HTTP 404 on selected local clip keeps corresponding poster');return;
 }
 await playing('loop');await shot('01-expanded');
 await settings();await set('theme','dark');await exit();await until('loop');await shot('02-dark');
 await open();await until('paused');assert.equal((await state()).paused,true);await shot('03-manager');await close();await until('loop');
 pass('opening manager pauses wallpaper, closing resumes');
 const collapse=page.getByRole('button',{name:/收起侧边栏|折叠侧边栏/}).first();
 if(!await collapse.isVisible())console.log('TOGGLES',await page.locator('button:visible').evaluateAll(a=>a.slice(0,6).map(n=>[n.title,n.getAttribute('aria-label')]))); 
 await collapse.click();await wait(660);await shot('04-collapsed');
 await page.getByRole('button',{name:/展开侧边栏|显示侧边栏|打开侧边栏/}).first().click();await wait(510);
 pass('collapse and restore native sidebar during playback');
 await settings();await set('wallpaperMode','low');await exit();await playing('low');await shot('05-low');
 await settings();await set('wallpaperMode','still');await exit();await until('poster');await wait(360);
 const poster=await state();assert.ok(poster.image&&poster.paused&&!poster.visible&&!poster.src);
 await shot('06-static');pass('still poster releases the decoder',poster);
 await settings();await set('wallpaperMode','auto');await exit();await until('loop');
 await page.emulateMedia({reducedMotion:'reduce'});await until('poster');pass('OS reduced motion selects static image');
 await page.emulateMedia({reducedMotion:'no-preference'});await until('loop');
 if(kind==='desktop'&&process.argv.includes('--native-focus')){
    // Playwright enables focus emulation in every main frame. Disable that
    // test override before measuring the real Electron foreground state.
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    const windowHandle=await app.browserWindow(page);
    const snap=async()=>({desktop:await windowHandle.evaluate(w=>({id:w.id,min:w.isMinimized(),visible:w.isVisible(),focus:w.isFocused()})),renderer:await state()});
    const before=await snap();
    await windowHandle.evaluate(w=>w.minimize());
    await wait(1400);let bg=await snap();
    if(!bg.renderer.paused){await wait(1800);bg=await snap();}
    record('minimized',{before,bg});
    await windowHandle.evaluate(w=>{w.restore();w.focus();});
    await windowHandle.dispose();await cdp.detach();
    assert.ok(bg.desktop.min&&bg.renderer.paused,JSON.stringify(bg));
    pass('real window minimized: paused',bg);
    await page.bringToFront();await until('loop');
 }
 if(kind==='web'){
   await page.setViewportSize({width:740,height:840});await wait(470);await shot('07-narrow');
   await page.setViewportSize({width:1510,height:860});
 }
 if(process.argv.includes('--cycle')){
   await settings();await set('wallpaperMode','loop');await exit();await until('loop');
   const three=process.argv.includes("--three");
   const quality=await vid.evaluate((v,three)=>new Promise(resolve=>{
      const start=performance.now(),first=v.currentTime;let last=first,crossings=0;
      const tick=()=>{
        const elapsed=performance.now()-start;
        if(v.currentTime<last-.5)crossings++;last=v.currentTime;
        if(elapsed>v.duration*(three?3000:1000)+800||elapsed>(three?69000:23500)){
          const q=v.getVideoPlaybackQuality();return resolve({crossings,elapsed,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,rate:v.playbackRate,paused:v.paused});
        }
        setTimeout(tick,240);
      };tick();
   }),three);record('cycle',quality);assert.ok(quality.crossings>=(three?3:1)&&quality.rate===1&&!quality.paused);
   pass('1x playback over '+quality.crossings+' loop boundaries',quality);
 }
 await row(2,side).locator('.lm-side-open').click();
 await page.getByText('按距离和交通方式记录。',{exact:false}).first().waitFor();
 await wait(900);await shot('08-reading');
 async function contrast(){
   return await page.getByText('青石桥附近有哪些聚落？',{exact:false}).first().evaluate(node=>{
     const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
     function l(color){
       c.clearRect(0,0,1,1);c.fillStyle=color;c.fillRect(0,0,1,1);
       const rgb=Array.from(c.getImageData(0,0,1,1).data).slice(0,3).map(v=>v/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
       return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
     }
     const text=getComputedStyle(node).color;
     let parent=node;
     while(parent&&getComputedStyle(parent).backgroundColor==='rgba(0, 0, 0, 0)')parent=parent.parentElement;
     const bg=getComputedStyle(parent).backgroundColor;
     const a=l(text),b=l(bg);
     return {text,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
   });
 }
 const dark=await contrast();await settings();await set('theme','light');await exit();await wait(600);
 const light=await contrast();record('bubble-contrast',{dark,light});await shot('09-reading-light');
 assert.ok(dark.ratio>=4.5&&light.ratio>=4.5);pass('native user bubble contrast in both themes',{dark,light});
 pass('native session opens and is readable with wallpaper');
},{port:35814});
