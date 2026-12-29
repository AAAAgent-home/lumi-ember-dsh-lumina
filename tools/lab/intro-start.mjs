// Run after intro.mjs, against that exact same synthetic Desktop userData.
import {launch,wait} from './launch.mjs';
import {join} from 'node:path';
import {root,pkg} from './environment.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [kind,name]=process.argv.slice(2);assert.equal(kind,'desktop');
const armed=JSON.parse(fs.readFileSync(join(root,'evidence/ASTRA/MAIN/intro-'+name,'report.json')));
assert.equal(armed.version,pkg.version);assert.deepEqual(armed.errors,[]);
const out=join(root,'evidence/ASTRA/MAIN/intro-start-'+name);fs.mkdirSync(out,{recursive:true});
const r=await launch({kind,name,options:{preserveProfile:true,ownedTemp:process.argv.includes('--owned-temp')}});
const {page}=r,report={errors:[],claims:[],plays:[],pageErrors:[]};
const shot=async f=>page.screenshot({path:join(out,f+'.png'),scale:'css'});
page.on('pageerror',e=>report.pageErrors.push(e.message.slice(0,180)));
page.on('response',async r=>{
 const file=new URL(r.url()).pathname;
 if(file.endsWith('/lumina-boot/claim')){const body=await r.json().catch(()=>({}));report.claims.push({status:r.status(),play:body.play});}
 if(file.startsWith('/skin-assets/lumina-boot/')&&file.endsWith('.mp4'))report.plays.push({file,status:r.status()});
});
try{
 const overlay=page.locator('.lumina-boot-overlay');
 await page.locator('[data-lm-launch]').waitFor({timeout:100000});
 report.settings=await page.evaluate(()=>({armed:localStorage.getItem('lumina:boot:enabled:v3'),focus:document.hasFocus(),
    outfit:localStorage.getItem('lumina:global-outfit:v1'),version:localStorage.getItem('lumina:global-edition:v1')}));
 assert.equal(report.settings.armed,'true');
 await overlay.waitFor({timeout:16000});
 await page.waitForFunction(()=>document.querySelector('.lumina-boot-overlay video')?.currentTime>.35);
 report.first=await overlay.evaluate(n=>{
  const v=n.querySelector('video');return {origin:n.dataset.origin,version:n.dataset.edition,outfit:n.dataset.outfit,
    muted:v.muted,time:v.currentTime,rate:v.playbackRate,resolution:[v.videoWidth,v.videoHeight],
    decoders:[...document.querySelectorAll('video')].filter(c=>!c.paused).length};
 });
 assert.equal(report.first.origin,'startup');assert.equal(report.first.decoders,1);
 assert.equal(report.first.version,report.settings.version);assert.equal(report.first.outfit,report.settings.outfit);
 if(process.argv.includes('--h3')){
    assert.equal(report.first.version,'h3');
    assert.equal(report.first.outfit,process.argv.includes('--field')?'field':'everyday');
    if(process.argv.includes('--original-sample'))assert.deepEqual(report.first.resolution,report.first.outfit==='everyday'?[1536,864]:[1024,576]);
    else assert.ok(report.first.resolution[0]>=1920&&report.first.resolution[1]>=1080);
 }
 assert.ok(report.first.muted&&report.first.rate===1);
 const playback=overlay.evaluate(n=>new Promise(resolve=>{
   const v=n.querySelector('video'),start=v.getVideoPlaybackQuality();
   const finish=ended=>{
     clearTimeout(limit);
     const q=v.getVideoPlaybackQuality();
     resolve({ended,from:start.totalVideoFrames,firstDrop:start.droppedVideoFrames,
       total:q.totalVideoFrames,dropped:q.droppedVideoFrames,match:n.dataset.match,fade:n.dataset.fading});
   };
   const limit=setTimeout(()=>finish(false),9500);
   v.addEventListener('ended',()=>finish(true),{capture:true,once:true});
 }));
 if(!process.argv.includes('--performance-only'))await shot('01-start');
 report.playback=await playback;
 assert.equal(report.playback.ended,true);
 if(process.argv.includes('--h3')){
   assert.equal(report.playback.match,report.settings.outfit==='field'?'aurora':'observatory');
   assert.equal(report.playback.fade,'true');
 }
 await overlay.waitFor({state:'hidden',timeout:10500});
 await page.waitForFunction(()=>document.querySelector('#lumina-scene')?.dataset.wallpaperStatus==='loop');
 await wait(520);await shot('02-wall');console.log('PASS cold restart plays selected edition once then restores wall');
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('[data-lm-launch]').waitFor({timeout:30000});const until=Date.now()+19000;
 while(report.claims.length<2&&Date.now()<until)await wait(140);
 await wait(750);
 await shot('03-reload');
 assert.equal(await overlay.count(),0);
 assert.deepEqual(report.claims.map(t=>t.play),[true,false]);
 assert.deepEqual(report.pageErrors,[]);
 console.log('PASS refresh never replays; claims [true,false]');
}catch(e){
 process.exitCode=1;report.errors.push(e.message.slice(0,300));
 console.log('FAILED',JSON.stringify(report).slice(0,680));await shot('failure').catch(()=>{});
}finally{fs.writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));await r.finish();}
