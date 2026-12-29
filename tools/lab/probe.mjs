import {launch,wait} from './launch.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
const [kind='web',name='mvp',mode='plugin']=process.argv.slice(2);
const r=await launch({kind,name,options:{plugin:mode!=='baseline',worktrees:mode==='worktrees',models:mode!=='no-model'}});
const {box,page,app}=r;
try{
  for(let i=0;i<(app?190:40);i++){
    await wait(500);
    if(i%16===0)console.log('probe',i,fs.existsSync(join(box.lab,'seed.json')),app?.windows().map(p=>p.url().split(/[?#]/)[0]),(await page.locator('body').innerText({timeout:1500}).catch(()=>'-')).slice(0,128));
    if(await page.locator('[data-lm-launch]').count()&&fs.existsSync(join(box.lab,'seed.json')))break;
    if(fs.existsSync(join(box.lab,'seed-error.log'))||app?.windows().some(p=>/welcome/.test(p.url())))break;
  }
  await wait(1000);
  const state=await page.evaluate(()=>({url:location.origin,title:document.title,skin:!!window.__luminaGlobalSettings,html:document.querySelector('[data-slot=sidebar]')?.outerHTML.slice(0,550),text:document.body.innerText.slice(0,680),scripts:[...document.scripts].map(s=>s.src.split(/[?#]/)[0]).filter(s=>s.includes('lumina'))})).catch(e=>e.message);
  console.log('STATE',state);
  await page.screenshot({path:join(box.lab,'screen.png')});
  if(fs.existsSync(join(box.lab,'seed-error.log')))console.log(fs.readFileSync(join(box.lab,'seed-error.log'),'utf8').slice(0,1050));
}finally{await r.finish();}
