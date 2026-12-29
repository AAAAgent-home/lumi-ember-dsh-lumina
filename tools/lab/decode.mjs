// Fixed settings, no screenshots during measurement. Runs through the package asset service.
import {scenario,assert,wait} from './scenario.mjs';
import {pkg} from './environment.mjs';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const fast=process.argv.includes('--fast');
await scenario('decode',async({page,app,kind,box,manager,button,open,pass,shot,record})=>{
 assert.equal(kind,'desktop');
 const runtime=join(box.profile,'node_modules',pkg.name);
 const entry=sha(join(runtime,'lib/client.js')),file=sha(join(runtime,'assets/walls/orbit-loop.mp4'));
 assert.equal(file,fast?'7253b235cbbd4020f960348ae585fea2a997981f95cfe9268ab1bf5c34947b53':'699f95eb644fab517f85341715f2e6cfc5539e788da9b8b8c57d49e69b77995c');
 const media=page.locator('#lumina-scene video'),settings=page.locator('#lumina-settings');
 const set=(key,value)=>settings.locator('[data-key="'+key+'"]').selectOption(value);
 await page.bringToFront();
 await open();await button('套件设置',manager).click();
 await button('全局外观设置',page.locator('.lm-settings')).click();await settings.waitFor();
 await set('theme','dark');await set('wallpaperMode','loop');await set('sceneChoice','wall-orbit');
 await button('关闭',settings).click();
 await page.waitForFunction(()=>{const v=document.querySelector('#lumina-scene video');return v?.currentTime>.65&&v?.src.endsWith('/walls/orbit-loop.mp4')&&!v.paused;});
 const samples=[];
 const sample=async()=>{
   const processes=await app.evaluate(({app})=>app.getAppMetrics().map(p=>({
      role:p.type,cpu:p.cpu.percentCPUUsage,mem:p.memory.privateBytes,ws:p.memory.workingSetSize
   })));
   samples.push({t:Date.now(),free:Math.round(freemem()/1048576),processes});
 };
 await sample();
 const handle=setInterval(()=>sample().catch(()=>{}),5000);
 try{
   const playback=await media.evaluate(v=>new Promise(resolve=>{
     const start=performance.now(),initial=v.getVideoPlaybackQuality();
     let last=v.currentTime,loops=0,seen=0,late=0,peak=0;
     function onFrame(now,meta){
        if(seen){
           const step=meta.presentationTime-seen;
           if(step>62)late++;
           peak=Math.max(peak,step);
        }
        seen=meta.presentationTime;
        if(performance.now()-start<49500)v.requestVideoFrameCallback(onFrame);
     }
     if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(onFrame);
     const poll=setInterval(()=>{
       if(v.currentTime<last-1)loops++;last=v.currentTime;
       const elapsed=performance.now()-start;
       if(elapsed>=49000){
         clearInterval(poll);const q=v.getVideoPlaybackQuality();
         resolve({loops,elapsed,total:q.totalVideoFrames-initial.totalVideoFrames,dropped:q.droppedVideoFrames-initial.droppedVideoFrames,
           initial:[initial.totalVideoFrames,initial.droppedVideoFrames],late,peak,rate:v.playbackRate,size:[v.videoWidth,v.videoHeight],
           viewport:[innerWidth,innerHeight,devicePixelRatio],paused:v.paused,focus:document.hasFocus(),source:v.getAttribute('src')});
       }
     },200);
   }));
   await sample();
   const data={fast,entry,file,samples,playback};record('measurement',data);
   assert.equal(playback.loops,3);assert.equal(playback.rate,1);assert.ok(!playback.paused&&playback.focus);
   await shot('orbit');pass('3 real-time loops through the DSH resource route',playback);
 }finally{clearInterval(handle);}
},{port:35817});
