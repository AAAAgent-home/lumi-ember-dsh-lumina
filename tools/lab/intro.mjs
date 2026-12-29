import {scenario,assert,wait} from './scenario.mjs';
import {luminaMedia} from '../../lib/media.js';
const version=process.argv.includes('--h3')?'h3':'standard';
const original=process.argv.includes('--original-sample');
const dress=process.argv.includes('--field')?'field':'everyday';
if(version==='h3')assert.ok(luminaMedia.intros.includes(dress),'Missing reviewed introduction');
await scenario('intro',async({page,kind,open,manager,button,pass,shot,record})=>{
 const panel=page.locator('#lumina-settings');
 const movie=page.locator('.lumina-boot-overlay[open]'),video=movie.locator('video');
 const select=(key,v)=>panel.locator('[data-key="'+key+'"]').selectOption(v);
 const read=()=>video.evaluate(v=>{
   const q=v.getVideoPlaybackQuality();
   return {time:v.currentTime,duration:v.duration,muted:v.muted,playing:!v.paused,rate:v.playbackRate,
     width:v.videoWidth,height:v.videoHeight,src:v.getAttribute('src'),poster:v.getAttribute('poster'),
     edition:v.parentElement.dataset.edition,origin:v.parentElement.dataset.origin,
     dropped:q.droppedVideoFrames,total:q.totalVideoFrames,wall:document.querySelector('#lumina-scene')?.dataset.wallpaperStatus,
     decoding:[...document.querySelectorAll('video')].filter(t=>!t.paused).length};
 });
 const reveal=async()=>{
   await open();await button('套件设置',manager).click();await button('全局外观设置',page.locator('.lm-settings')).click();
   await panel.waitFor();await wait(550);
 };
 const descriptor=async()=>panel.evaluate(n=>({
   dialog:n.matches(':modal'),height:n.clientHeight,
   details:[n,...n.querySelectorAll('.lm-ap-region,.lm-ap-scroll,section,label')].filter(el=>el.scrollWidth>el.clientWidth).map(el=>[el.id||el.className||el.innerText.slice(0,15),el.clientWidth,el.scrollWidth]),
   overflow:Math.max(...[n,...n.querySelectorAll('.lm-ap-region,.lm-ap-scroll,section')].map(el=>el.scrollWidth-el.clientWidth)),
   buttons:[...n.querySelectorAll('[data-lm-wall-choice]')].map(b=>({id:b.dataset.lmWallChoice,loaded:b.firstChild.naturalWidth>0})),
   groups:n.querySelectorAll('nav button').length,
   controls:n.querySelectorAll('[data-key]').length,
 }));
 const preview=async (edition,outfit,tag,all=false)=>{
   await select('outfit',outfit);await select('motionEdition',edition);
   await button('预览片头',panel).click();
   await movie.waitFor();await page.waitForFunction(()=>document.querySelector('.lumina-boot-overlay video')?.currentTime>.21);
   const first=await read();assert.equal(first.edition,edition);assert.equal(first.origin,'preview');
   assert.ok(first.src.includes('/'+outfit+'-'));assert.equal(first.rate,1);
   assert.ok(first.playing&&first.muted&&first.width>=640);assert.equal(first.decoding,1);
   assert.ok(['paused','poster'].includes(first.wall));
   if(edition==='h3'){
     if(original)assert.deepEqual([first.width,first.height],outfit==='everyday'?[1536,864]:[1024,576]);
     else assert.ok(first.width>=1920&&first.height>=1080);
     record('h3-dimensions',{tier:original?'source probe only':'delivery',width:first.width,height:first.height});
   }
   if(!process.argv.includes('--performance-only'))await shot(tag);
   if(all){
     const progress=await video.evaluate(v=>new Promise(resolve=>{
       const d=performance.now(),points=[];let fade=false,alignment;
       const compare=()=>{
          const scene=document.getElementById('lumina-scene'),poster=scene.querySelector('#lumina-scene-image');
          const s=getComputedStyle(poster),r=scene.getBoundingClientRect(),top=parseFloat(s.top);
          const [x,y]=s.objectPosition.split(' ').map(t=>parseFloat(t)/100);
          const ratio=v.videoWidth/v.videoHeight,w=Math.max(r.width,(r.height-top)*ratio),h=w/ratio;
          const expected=[r.left+(r.width-w)*x,r.top+top+(r.height-top-h)*y,w,h];
          const rect=v.getBoundingClientRect(),actual=[rect.left,rect.top,rect.width,rect.height];
          const error=Math.max(...expected.map((c,i)=>Math.abs(c-actual[i])));
          return {actual,expected,error,wall:v.parentElement?.dataset.match,anchor:s.objectPosition};
       };
       const timer=setInterval(()=>{
          points.push({t:+v.currentTime.toFixed(2),ms:Math.round(performance.now()-d)});
          if(v.parentElement?.dataset.fading){
             fade=true;
             if(v.parentElement.dataset.match)alignment=compare();
          }
       },125);
       function done(ended){clearInterval(timer);clearTimeout(limit);const q=v.getVideoPlaybackQuality();resolve({points,ended,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,fade,alignment});}
       const limit=setTimeout(()=>done(false),10500);
       v.addEventListener('ended',()=>done(true),{capture:true,once:true});
     }));
     record(tag,{first,progress});
     assert.ok(progress.ended&&progress.points.length>3);
     if(edition==='h3'){
       assert.equal(progress.fade,true);
       assert.ok(progress.alignment?.error<2,'intro crop mismatch '+JSON.stringify(progress.alignment));
       assert.equal(progress.alignment.wall,outfit==='field'?'aurora':'observatory');
     }
   }else{
     record(tag,first);await page.keyboard.press('Escape');
   }
   await movie.waitFor({state:'hidden'});assert.ok(await panel.isVisible());
   await page.waitForFunction(()=>document.querySelector('#lumina-scene')?.dataset.wallpaperStatus==='loop');
   pass(edition+' '+outfit+(all?' completes 1x and exits':' skips with Escape')+' while scene pauses and resumes');
 };
 await reveal();
 const auto=panel.getByRole('checkbox',{name:/启动时自动播放/});
 assert.ok(!await auto.isChecked());pass('fresh install autoplay is off');
 await select('theme','light');
 const pair=dress==='field'?'aurora':'observatory';
 const wall=luminaMedia.walls.find(w=>w.id===pair)||luminaMedia.walls[0];
 await button('选择'+wall.label,panel).click();
 await select('wallpaperMode','loop');
 await wait(560);await shot('01-gallery');
 const wide=await descriptor();record('wide',wide);
 assert.ok(wide.dialog&&wide.groups===5&&wide.overflow<2&&wide.buttons.every(b=>b.loaded));
 await select('theme','dark');await panel.locator('.lm-ap-scroll').evaluate(n=>n.scrollTop=0);await shot('02-dark');
 if(kind==='web'){
   await page.setViewportSize({width:375,height:720});await wait(350);await shot('03-narrow');
   const slim=await descriptor();record('narrow',slim);assert.ok(slim.overflow<=1);
   await page.setViewportSize({width:1440,height:900});
 }
 pass('modal, scene thumbnails and appearance groups fit');
 await select('outfit',dress);await select('motionEdition',version);
 await button('启动片头',panel.locator('nav')).click();await wait(630);await shot('04-boot-controls');
 await preview(version,dress,'05-intro',true);
 if(kind==='web'&&process.argv.includes('--ratios')){
   for(const [width,height]of [[638,881],[1880,754]]){
      await page.setViewportSize({width,height});await wait(550);await preview(version,dress,'05-'+width,true);
   }
   await page.setViewportSize({width:1440,height:900});
 }
 await preview('remotion',dress==='field'?'everyday':'field','06-remotion',false);
 await select('outfit',dress);await select('motionEdition',version);
 if(kind==='web'){
    await page.route('**/lumina-boot/*mp4',route=>route.fulfill({status:404,body:''}));
    await button('预览片头',panel).click();await wait(1200);
    assert.equal(await movie.count(),0);assert.ok(await panel.isVisible());
    await page.unroute('**/lumina-boot/*mp4');pass('network error releases modal and decoder');
 }
 await page.emulateMedia({reducedMotion:'reduce'});await button('预览片头',panel).click();
 await wait(420);assert.equal(await movie.count(),0);pass('reduced motion prevents playback');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await auto.check();assert.ok(await auto.isChecked());
 await button('关闭',panel).click();await wait(380);
 const reloads=[];
 page.on('response',async r=>{if(r.url().endsWith('/lumina-boot/claim'))reloads.push((await r.json().catch(()=>({}))).play);});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('[data-lm-launch]').waitFor({timeout:38000});
 const until=Date.now()+19000;
 while(!reloads.length&&Date.now()<until)await wait(140);
 await wait(750);
 record('claim-on-reload',{claims:reloads,focus:await page.evaluate(()=>document.hasFocus())});
 assert.equal(await movie.count(),0);
 assert.deepEqual(reloads,[false]);
 await shot('07-reload');
 pass('enabling autoplay and reloading cannot replay in the current host process');
},{port:35816});
