// Same marked profile throughout. Real DSH package management is performed between runs.
// Only synthetic text is sent, only to the locally registered offline test provider.
import {launch,wait} from './launch.mjs';
import {root,pkg} from './environment.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [kind,name,phase]=process.argv.slice(2);
const stages=['before','enabled','disabled','restored','removed'];
assert.equal(kind,'desktop');assert.ok(stages.includes(phase));
const take=process.argv.find(arg=>arg.startsWith('--take='))?.slice(7);
if(take!==undefined)assert.match(take,/^[a-z0-9-]{1,16}$/);
const original=join(root,'evidence/ASTRA/MAIN/coexist-'+name);
const out=take?original+'-'+take:original;
function read(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
const r=await launch({kind,name,options:{preserveProfile:true,fixtures:false,ownedTemp:process.argv.includes('--owned-temp')}});
const {box,page}=r, installed=!['before','removed'].includes(phase),active=['enabled','restored'].includes(phase);
const report={phase,version:pkg.version,checks:[],errors:[]},num=stages.indexOf(phase);
const pass=(msg)=>{report.checks.push(msg);console.log('PASS',msg);};
const shot=async label=>{await wait(400);await page.screenshot({path:join(out,(num+1)+'-'+phase+'-'+label+'.png'),scale:'css'});};
const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
const on=page.locator('[data-lm-launch]'),link=page.locator('[data-lab-neighbor=launch]'),settings=page.locator('[data-lab-neighbor=settings]');
const waitUntil=async (verify,timeout=35000)=>{
 const start=Date.now();while(Date.now()-start<timeout){if(await verify().catch(()=>false))return;await wait(200);}
 throw Error('Timeout '+verify.toString().slice(0,145));
};
const readNote=async()=>page.evaluate(async()=>{
 const res=await fetch('/api/dsh/lab-neighbor',{method:'POST',headers:{'content-type':'application/json','x-lab-neighbor':'1'},body:JSON.stringify({op:'read'})});
 const data=await res.json();if(!data.ok)throw Error(data.error);return data.result;
});
const catalog=async expected=>{
 const row=page.getByText(expected,{exact:true}).first();
 const problem=page.getByText('未能加载全部插件',{exact:true}).first();
 const state=report.catalog={expected,retried:false,failedRequests:[]};
 const logFailure=request=>state.failedRequests.push({method:request.method(),code:request.failure()?.errorText});
 page.on('requestfailed',logFailure);
 try{
   await page.getByText('插件',{exact:true}).first().click();
   await row.or(problem).first().waitFor({timeout:40000});
   if(await problem.isVisible()){
     // During a Desktop transport restart the native plugin list can show
     // its own read error. Retry only that visible list once, never a switch.
     await shot('list-error');
     const retry=problem.locator('xpath=ancestor::*[.//button[normalize-space(.)="重试"]][1]');
     await button('重试',retry).click();
     state.retried=true;
     await problem.waitFor({state:'hidden',timeout:15000});
   }
   await row.waitFor({timeout:25000});
   assert.ok(!await problem.isVisible());
   await shot('list-ready');
   state.loaded=true;
   return row;
 }finally{page.off('requestfailed',logFailure);}
};
const toggle=async enabled=>{
 await (await catalog(pkg.name)).click();
 const control=page.getByRole('switch',{name:'启用 '+pkg.name,exact:true}).first();
 await control.waitFor();await wait(550);
 report.toggle={was:await control.getAttribute('aria-checked'),requested:enabled};
 if(report.toggle.was!==String(enabled)){
   await control.click();await wait(1300);
   const confirm=page.getByRole('button',{name:/^(确认|停用|禁用|启用|确认停用|确认禁用|继续|应用并重载)$/}).last();
   if(await confirm.isVisible())await confirm.click();
 }
 await waitUntil(async()=>(await control.getAttribute('aria-checked',{timeout:1200}))===String(enabled)&&(await on.count())===Number(enabled),48000);
 await wait(1100);report.toggle.now=await control.getAttribute('aria-checked');await shot('switch');
 await page.getByText('新会话',{exact:true}).first().click();
 await wait(800);
};
const noteText=i=>'桌面共存 · '+stages[i]+' · 仅本地样本';
const turnText=i=>'原生编辑器第 '+(i+1)+' 轮 · 共存检查';
const closeNote=async()=>{await page.keyboard.press('Escape');await settings.waitFor({state:'hidden'});};
const openNote=async (expected,target)=>{
 await settings.waitFor();
 await settings.getByText('已读取 · 修订 '+expected.revision,{exact:true}).waitFor();
 const field=settings.getByRole('textbox',{name:'独立笔记'});
 assert.equal(await field.inputValue(),expected.note);
 assert.equal(await settings.locator('[data-lab-neighbor-target]').getAttribute('data-lab-neighbor-target'),target||'');
 return field;
};
try{
 fs.mkdirSync(out,{recursive:true});
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>report.errors.push(e.message.slice(0,210)));
 const manifest=read(join(box.profile,'package.json'));
 for(const id of ['@local/lumina-synthetic-lab','@lab/dsh-neighbor'])assert.ok(manifest.dsh.profile.bundles.includes(id));
 assert.equal(!!manifest.dependencies[pkg.name],installed);
 report.enabledAtStart=manifest.dsh.profile.bundles.includes(pkg.name);
 if(!['restored','disabled'].includes(phase))assert.equal(report.enabledAtStart,installed);
 await link.waitFor({timeout:110000});
 const intro=page.getByText('预览版说明',{exact:true}).first();
 await page.addLocatorHandler(intro,async()=>{await button('继续').last().click();});
 await page.addLocatorHandler(page.getByText('开始使用',{exact:true}).first(),async()=>{await button('关闭').last().click();});
 await waitUntil(async()=>read(join(box.lab,'model-state.json')).phase==='ready'&&read(join(box.lab,'seed.json')).results.length===19);
 const ids=Object.fromEntries(read(join(box.lab,'seed.json')).results.map(t=>[t.n,t.id]));
 await page.locator('[contenteditable=true]:visible,textarea:visible').last().waitFor({timeout:42000});
 await wait(2300);
 if(phase==='disabled'||phase==='restored')await toggle(active);
 if(phase==='removed'){
   await catalog('@lab/dsh-neighbor');
   assert.equal(await page.getByText(pkg.name,{exact:true}).count(),0);
   await page.getByText('新会话',{exact:true}).first().click();
   pass('native plugin list still shows neighbor after uninstall, no Lumina entry');
 }
 if(active)await on.waitFor();
 const state=report.state=await page.evaluate(()=>({
   launch:document.querySelectorAll('[data-lm-launch]').length,other:document.querySelectorAll('[data-lab-neighbor=launch]').length,
   css:document.querySelectorAll('link[data-lm-suite]').length,
   skin:document.querySelectorAll('body[data-dsh-lumina-amber]').length,
   wallpaper:document.querySelectorAll('#lumina-scene').length,
   canHit:[...document.querySelectorAll('[data-lab-neighbor=launch],[data-lm-launch]')].every(b=>{
      const {x,y,width,height}=b.getBoundingClientRect();return width>0&&height>0&&b.contains(document.elementFromPoint(x+width/2,y+height/2));
   }),
   globals:['LuminaState','LuminaSignals','LuminaDynamics','__luminaGlobalSettings'].filter(k=>window[k])
 }));
 assert.equal(state.other,1);for(const k of ['launch','css','skin','wallpaper'])assert.equal(state[k],Number(active),k);
 if(!active)assert.deepEqual(state.globals,[]);
 const old=report.before=await readNote();
 const done=old.revision===num+1&&old.note===noteText(num);
 assert.equal(old.revision,done?num+1:num);
 if(num&&!done)assert.equal(old.note,noteText(num-1));
 await link.click();
 if(!await settings.waitFor({timeout:2300}).then(()=>true,()=>false)&&await link.isVisible()){
    report.firstOpenDuringStartup=true;await link.click();
 }
 const initial=await openNote(old,old.sessionId);
 await initial.fill('未保存草稿');await button('重新读取',settings).click();
 await waitUntil(async()=>await initial.inputValue()===old.note);
 await closeNote();await wait(550);
 assert.ok(await link.evaluate(b=>{const {x,y,width,height}=b.getBoundingClientRect();return b.contains(document.elementFromPoint(x+width/2,y+height/2));}));
 pass('one working neighbor launcher and independent note reload, correct suite lifetime');
 if(active){
   await on.click();await page.locator('.lm-manager .lm-row').first().waitFor();
   await shot('manager');await page.keyboard.press('Escape');await page.locator('.lm-manager').waitFor({state:'hidden'});
   const show=button('显示原生列表').first();if(await show.isVisible())await show.click();
 }
 const native=n=>page.locator('[data-row-key="session:'+ids[n]+'"]:visible').first();
 const expand=async (n,title)=>{
   if(!await native(n).isVisible()){
     const parent=page.getByText(title,{exact:true}).first();
     await parent.waitFor();await parent.click();await wait(900);
     report.expansions??=[];report.expansions.push({title,rows:await page.locator('[data-row-key]').evaluateAll(a=>a.map(n=>[n.dataset.rowKey,n.getAttribute('aria-expanded')]))});
   }
 };
 await expand(3,'notes');await native(3).click();
 await page.getByText('访谈的开放编码怎么做？',{exact:false}).first().waitFor();
 if(num)await page.getByText(turnText(num-1),{exact:false}).first().waitFor();
 const count=await page.getByText(turnText(num),{exact:false}).count();
 if(count===0){
   const composer=page.locator('[contenteditable=true]:visible,textarea:visible').last();
   await composer.click();await page.keyboard.insertText(turnText(num));await page.keyboard.press('Enter');
   await waitUntil(async()=>{const m=read(join(box.lab,'model-state.json'));return m.phase==='completed'&&m.count===1;});
 }
 await page.getByText(turnText(num),{exact:false}).first().waitFor();
 await waitUntil(async()=>await page.getByText(/本地合成答复/).count()>=num+1);
 await shot('native-turn');pass('native DSH history, composer and offline response via native session row');
 await expand(7,'sociology');await native(7).click({button:'right'});
 const item=page.getByRole('menuitem',{name:'用邻插件记笔记',exact:true});
 await item.waitFor();await wait(600);assert.equal(await item.count(),1);
 const names=report.menu=(await page.getByRole('menuitem').allTextContents()).map(n=>n.trim());
 assert.ok(names.some(s=>s.includes('归档')));
 assert.equal(names.filter(s=>s==='复制').length,Number(active));
 if(num){
   // A recheck can have its own screenshots without changing the reference
   // captured before installation on this same isolated profile.
   const ref=read(join(fs.existsSync(join(out,'before.json'))?out:original,'before.json'));
   assert.equal(ref.phase,'before');assert.equal(ref.passed,true);
   assert.equal(ref.version,pkg.version);
   const baseline=ref.menu;
   assert.deepEqual(names.filter(n=>baseline.includes(n)),baseline);
   if(!active)assert.deepEqual(names,baseline);
 }
 await shot('menu');await item.click();
 const field=await openNote(old,ids[7]);
 if(!done){
   await field.fill(noteText(num));await button('保存笔记',settings).click();
   await settings.getByText('已保存 · 修订 '+(num+1),{exact:true}).waitFor();
 }
 await shot('saved');
 const after=report.after=await readNote();
 assert.equal(after.sessionId,ids[7]);assert.equal(after.note,noteText(num));assert.equal(after.revision,num+1);
 await closeNote();
 await page.getByText(turnText(num),{exact:false}).first().waitFor();
 pass('neighbor saved for non-current row 7, all built-in menu actions retained in original order');
 assert.deepEqual(report.errors,[]);report.passed=true;
}catch(e){
 report.errors.push(e.message.slice(0,430));process.exitCode=1;
 console.log('FAILED',report.errors.at(-1),e.stack.split('\n').filter(s=>s.includes('coexist.mjs')).slice(-1).join(' '));
 await shot('failure').catch(()=>{});
}finally{
 fs.writeFileSync(join(out,phase+'.json'),JSON.stringify(report,null,2));
 await r.finish();
}
