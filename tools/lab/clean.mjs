// Launch only a verified profile installed (or removed) through the Desktop CLI.
// Neither source files nor seed data are copied into the profile during this check.
import {launch,wait} from './launch.mjs';
import {root,pkg} from './environment.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [kind='desktop',name='trialone',action='installed']=process.argv.slice(2);
const r=await launch({kind,name,options:{models:!process.argv.includes("--no-model"),preserveProfile:true,fixtures:false,ownedTemp:process.argv.includes('--owned-temp')}});
const {box,app,page}=r;
const out=join(root,'evidence/ASTRA/MAIN/install-'+name);
fs.mkdirSync(out,{recursive:true});
const shot=async label=>{await wait(490);await page.screenshot({path:join(out,action+'-'+label+'.png'),scale:'css'});};
const report={action,kind,modelKey:!process.argv.includes("--no-model"),version:pkg.version,checks:[],errors:[]};
const check=s=>{report.checks.push(s);console.log('PASS',s);};
page.on('pageerror',e=>report.errors.push(e.message.slice(0,270)));
try{
 page.setDefaultTimeout(12500);
 const manifest=JSON.parse(fs.readFileSync(join(box.profile,'package.json')));
 assert.ok(!manifest.dsh.profile.bundles.includes('@local/lumina-synthetic-lab'));
 await page.getByText('工作区',{exact:true}).first().waitFor({timeout:110000});
 const launcher=page.locator('[data-lm-launch]');
 await wait(2500);
 const intro=page.getByText('预览版说明',{exact:true}).first();
 await page.addLocatorHandler(intro,async()=>{await page.getByRole('button',{name:'继续',exact:true}).last().click();});
 await page.addLocatorHandler(page.getByText('开始使用',{exact:true}).first(),async()=>{await page.getByRole('button',{name:'关闭',exact:true}).last().click();});
 if(action==='removed'){
   assert.equal(await launcher.count(),0);
   assert.equal(await page.locator('.lm-side,.lm-manager,link[data-lm-suite],[data-dsh-lumina-amber],[data-lm-windows],.lm-window-hub').count(),0);
   await shot('native');check('uninstalled profile starts with no suite or theme');
 }else{
   await launcher.waitFor({timeout:50000});await shot('home');
   assert.equal(await page.locator('[data-lm-windows]').count(),1);
   await page.locator('[data-lm-windows]').click();
   const hub=page.locator('dialog.lm-window-hub[open]');
   await hub.getByText('还没有独立窗口',{exact:true}).waitFor();
   await shot('workspace-entry');await page.keyboard.press('Escape');await hub.waitFor({state:'hidden'});
   check('window hub opens without creating a workspace');
   await launcher.click();const manager=page.locator('.lm-manager');
   await manager.locator('.lm-row,.lm-empty').first().waitFor();
   await shot('manager');check('packed manager opens with no fixture plugin');
   await manager.getByRole('button',{name:'套件设置',exact:true}).click();
   const settings=page.locator('.lm-settings');
   await settings.waitFor();await shot('settings');
   assert.equal(await settings.getByRole('switch').count(),7);
   check('native DSH settings shows 7 switches');
   await page.keyboard.press('Escape');await settings.waitFor({state:'hidden'});
 }
 await page.getByText('插件',{exact:true}).first().click();
 await page.getByText('刷新',{exact:true}).first().waitFor({timeout:18000}).catch(()=>{});
 await page.waitForFunction(()=>!!document.querySelector('button:not(:disabled)')&&Array.from(document.querySelectorAll('button')).some(b=>b.innerText.trim()==='添加插件'&&!b.disabled),null,{timeout:30000}).catch(()=>{});
 await wait(1800);
 const body=await page.locator('body').innerText();
 report.pluginListing=body.split('\n').filter(x=>/流眄|lumina|lumi-ember|0\.0\.1/i.test(x)).slice(0,12);
 await shot('plugins');
 if(action!=='removed'&&!report.pluginListing.some(t=>/流眄|dsh-lumina/.test(t)))throw Error('Missing Lumina entry in loaded plugin manager');
 if(action==='toggle'){
   const target=page.getByText(pkg.name,{exact:true}).first();
   await target.click();
   const control=page.getByRole('switch',{name:'启用 '+pkg.name,exact:true}).first();
   await control.waitFor({timeout:12000});
   const state=async()=>{
     const value=await page.evaluate(()=>({
       skins:document.querySelectorAll('body[data-dsh-lumina-amber]').length,
       launchers:document.querySelectorAll('[data-lm-launch]').length, windows:document.querySelectorAll('[data-lm-windows]').length, css:document.querySelectorAll('link[data-lm-suite]').length,
       pet:document.querySelectorAll('#lumina-sidebar-mascot,.lm-pet').length,
       listeners:document.querySelectorAll('.lm-side').length,
       own:document.querySelectorAll('#lumina-archive-layer,#lumina-settings').length,
       media:document.querySelectorAll('.lumina-scene-video').length,
       globals:['LuminaState','LuminaSignals','LuminaDynamics','__luminaGlobalSettings'].filter(k=>!!window[k])
     }));
     return value;
   };
   report.states=[];
   await shot('active');
   for(const enabled of [false,true]){
     await control.waitFor();assert.equal(await control.getAttribute('aria-checked'),String(!enabled));
     await control.click();await wait(1500);await shot(enabled?'enable-request':'disable-request');
     const decision=page.getByRole('button',{name:/^(确认|停用|禁用|启用|确认停用|确认禁用|继续|应用并重载)$/}).last();
     if(await decision.isVisible())await decision.click();
     const end=Date.now()+44000;
     while(Date.now()<end){
        if((await control.getAttribute('aria-checked',{timeout:1300}).catch(()=>null))===String(enabled)
          && (await launcher.count())===(enabled?1:0))break;
        await wait(420);
     }
     await wait(880);
     const values=await state();report.states.push({enabled,...values});
     await shot(enabled?'reenabled':'disabled');console.log('STATE',JSON.stringify(values));
     for(const key of ['skins','launchers','windows','css','listeners','media'])assert.equal(values[key],Number(enabled),key);
     if(!enabled)assert.deepEqual(values.globals,[]);
     check('Desktop plugin manager '+(enabled?'re-enabled with 1 instance':'disabled, UI removed'));
   }
   await launcher.click();await page.locator('.lm-manager').waitFor();
   await page.keyboard.press('Escape');check('manager operational after toggle');
 }
 await page.getByText('新会话',{exact:true}).first().click().catch(()=>{});
 await wait(1700);
 console.log('LISTING',report.pluginListing);
 assert.deepEqual(report.errors,[]);
}catch(e){
 report.errors.push(e.message.slice(0,500));process.exitCode=1;
 console.log('FAIL',report.errors,(await page.locator('body').innerText({timeout:2000}).catch(()=>'-')).slice(-600));
 await shot('failure').catch(()=>{});
}finally{
 fs.writeFileSync(join(out,action+'.json'),JSON.stringify(report,null,2));
 await r.finish();
}
