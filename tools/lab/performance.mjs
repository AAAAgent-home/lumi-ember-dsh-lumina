// Observe real Desktop renderer work and native persistence. No workload is run
// in a personal profile, and no transcript text is included in the timing trace.
import {scenario,assert,wait} from './scenario.mjs';
const sampleSize=180;
await scenario('performance',async({page,manager,open,button,item,side,shot,call,record,input,pass,close,id})=>{
 const search=side.getByLabel('定位项目、标题或标签',{exact:true});
 const body=side.locator('.lm-side-body');
 const stats=[],requests=[];
 page.on('response',r=>{
   if(r.url().endsWith('/api/dsh/lumina-suite')){
    const data=r.request().postDataJSON();
    requests.push({op:data.op,status:r.status()});
   }
 });
 await page.evaluate(()=>{
   const long=[];
   const observer=new PerformanceObserver(list=>{for(const e of list.getEntries())long.push({t:Math.round(e.startTime),ms:Math.round(e.duration)});});
   observer.observe({type:'longtask',buffered:false});
   window.__labPerf={long,observer};
 });
 const measure=async(label,fn)=>{
   const before=await page.evaluate(()=>performance.now()),offset=requests.length;
   const value=await fn();
   const mark=await page.evaluate(start=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const host=document.querySelector('.lm-side-body'),box=host.closest('[data-sidebar-scrollport]');
     resolve({time:Math.round(performance.now()-start),window:host.dataset.lmWindow,attached:host.childElementCount,
       all:document.getElementsByTagName('*').length,viewport:box?[box.clientHeight,box.scrollHeight,Math.round(box.scrollTop)]:null,
       long:window.__labPerf.long.filter(t=>t.t>=start),animations:document.getAnimations().length});
   }))),before);
   stats.push({label,...mark,requests:requests.slice(offset)});record('timings',stats);return value;
 };
 const refresh=async()=>{
   const loaded=page.waitForResponse(r=>r.url().endsWith('/api/dsh/lumina-suite')&&r.request().postDataJSON()?.op==='sidebar');
   await button('刷新侧栏',side).click();const data=await (await loaded).json();
   assert.ok(data.ok&&data.result.sessions.length>=sampleSize+19);
   await wait(420);
 };
 await measure('refresh',refresh);
 for(let i=0;i<3;i++)await measure('warm sidebar service '+(i+1),async()=>{
   const result=await call('sidebar');assert.equal(result.sessions.filter(s=>s.title.startsWith('滑动样本 ')).length,sampleSize);
 });
 await measure('filter sidebar',async()=>{
   await search.fill('滑动样本');await side.locator('[data-lm-window]').waitFor();
 });
 const state=()=>body.evaluate(b=>({size:Number(b.dataset.lmWindow),attached:b.children.length,
   row:document.activeElement?.closest('[data-lm-index]')?.dataset.lmIndex,
   focus:document.activeElement?.closest('[data-lm-session-id]')?.dataset.lmSessionId,
   height:b.clientHeight,location:document.activeElement?.getBoundingClientRect().top}));
 const start=await state();assert.ok(start.size>=sampleSize&&start.attached<60);
 await shot('01-viewport');
 const first=side.locator('[data-lm-session-id] .lm-side-open').first();await first.focus();
 await measure('End key',async()=>{await page.keyboard.press('End');await wait(110);});
 const end=await state();
 record('ends',{start,end});
 assert.equal(Number(end.row),end.size-1);assert.ok(end.focus&&end.attached<65);
 await shot('02-end');pass('real sidebar scrollport virtualized, last row keyboard-reachable');
 const targeted=side.locator('[data-lm-session-id="'+end.focus+'"] .lm-side-open');
 await targeted.click({button:'right'});await item('在管理器中查看').waitFor();await shot('03-menu');
 await item('在管理器中查看').click();
 await manager.locator('[data-lm-session-id="'+end.focus+'"]').waitFor();
 await manager.locator('.lm-message').first().waitFor();await shot('04-target');
 const expected=String(Number(end.focus.slice(-12))-99).padStart(3,'0');
 assert.ok((await manager.locator('.lm-message').allTextContents()).join(' ').includes('卷宗检索 '+expected));
 await close();pass('last virtualized row opens exact manager preview');
 await search.fill('');await button('分区',side).click();await page.getByText('未分区',{exact:true}).first().waitFor();
 await button('项目树',side).click();await side.getByText('notes',{exact:true}).waitFor();pass('same-data project and section switch repaints');
 await measure('manager open',open);
 await measure('literal search with debounce',async()=>{
    await input.fill('卷宗检索');
    await manager.getByText('匹配 '+sampleSize+' 条',{exact:true}).waitFor();
 });
 assert.equal(await manager.locator('.lm-row').count(),40);await shot('05-results');
 await measure('manager next page',async()=>{
    const next=async()=>await manager.locator('.lm-row').first().getAttribute('data-lm-session-id');
    const key=await next();await button('下一页',manager).click();
    await page.waitForFunction(key=>document.querySelector('.lm-manager .lm-row')?.dataset.lmSessionId!==key,key);
    await manager.locator('.lm-row').nth(39).waitFor();assert.notEqual(await next(),key);
 });
 await shot('06-page');pass('exact match count and 40-row pages');
 await measure('narrow result',async()=>{
   await input.fill('卷宗检索 126');await manager.locator('[data-lm-session-id="'+id(225)+'"]').waitFor();
   await manager.getByText('匹配 1 条',{exact:true}).waitFor();
 });
 await close();await wait(1250);
 const idle=requests.length;
 const rendering=await page.evaluate(async()=>{
   const frame=[];let start=performance.now(),prev=start;
   await new Promise(resolve=>{
     function tick(t){if(t>prev)frame.push(t-prev);prev=t;if(t-start>3300)resolve();else requestAnimationFrame(tick);}
     requestAnimationFrame(tick);
   });
   frame.sort((a,b)=>a-b);
   return {count:frame.length,p50:frame[Math.floor(frame.length*.5)],p95:frame[Math.floor(frame.length*.95)],max:frame.at(-1)};
 });
 const measured={rendering,idleRequests:requests.slice(idle),longTasks:await page.evaluate(()=>{window.__labPerf.observer.disconnect();return window.__labPerf.long;})};
 record('idle',measured);assert.ok(!measured.idleRequests.some(r=>r.op==='list'||r.op==='sidebar'));
 pass('no idle full-list polling; frame intervals captured',rendering);
},{sampleSize,port:35812});
