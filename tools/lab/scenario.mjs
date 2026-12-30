// All scripts run from the package root with a newly marked profile.
// No owner cookie, query or Host authorization link is written to evidence.
import {launch,wait,playwright} from './launch.mjs';
import {root,pkg} from './environment.mjs';
import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
export {wait,playwright,assert};
export async function scenario(label,run,options={}){
 const [kind='web',name='s-'+label]=process.argv.slice(2);
 const {port=35811,source=process.env.LUMINA_PACKAGE||root,models=kind==='desktop',...rest}=options;
 const r=await launch({kind,name,port,source,options:{worktrees:true,models,...rest,ownedTemp:process.argv.includes('--owned-temp'),preserveProfile:process.argv.includes('--preinstalled')}});
 const {page,box}=r,ids=[],ops=[],errors=[],pending=new Set(),checks=[];
 const out=join(root,'evidence','ASTRA','MAIN',label+'-'+name);
 fs.mkdirSync(out,{recursive:true});
 const record=(file,data)=>fs.writeFileSync(join(out,file+'.json'),JSON.stringify(data,null,2)+'\n');
 const shot=async file=>{await wait(390);await page.screenshot({path:join(out,file+'.png'),scale:'css'});};
 const pass=(check,detail={})=>{checks.push({check,...detail});console.log('PASS',check);};
 const call=(op,args={})=>page.evaluate(async({op,args,version})=>{
   const res=await fetch('/api/dsh/lumina-suite',{method:'POST',headers:{'content-type':'application/json','x-lumina-suite':version},body:JSON.stringify({op,args})});
   const value=await res.json();if(!value.ok)throw Error(res.status+' '+value.code+' '+value.message);
   return value.result;
 },{op,args,version:pkg.version});
 page.on('pageerror',e=>errors.push(e.message.slice(0,240)));
 page.on('response',response=>{
   if(!response.url().endsWith('/api/dsh/lumina-suite'))return;
   const task=(async()=>{
    try{
     const data=await response.json(),{op,args}=response.request().postDataJSON(),v=data.result;
     const item={op,status:response.status(),id:args.id,ids:args.ids,queryLength:typeof args.query==='string'?args.query.length:undefined,action:args.op,source:args.variant,code:data.code,
       total:v?.total,read:v?.sessions?.length,partial:v?.coverage?.partial,outcome:v?.status,sessionId:v?.sessionId,
       targets:v?.targets?.map(t=>t.id),deleted:v?.deletedIds,attempted:v?.attemptedIds,deleteCalls:v?.deleteCalls,
       blocked:v?.blockedReason,errors:v?.error||data.message,revision:v?.revision};
     ops.push(item);
     if(!data.ok)console.log('CALL',item.op,item.status,item.code,item.errors?.slice(0,120));
    }catch{}
   })();
   pending.add(task);task.finally(()=>pending.delete(task));
 });
 try{
   page.setDefaultTimeout(14500);
   await page.locator('[data-lm-launch]').waitFor({timeout:kind==='desktop'?100000:65000});
   const until=Date.now()+50000;
   while(!fs.existsSync(join(box.lab,'seed.json'))&&Date.now()<until){
     if(fs.existsSync(join(box.lab,'seed-error.log')))throw Error('Fixture initialization failed in private lab');
     await wait(180);
   }
   const fixture=JSON.parse(fs.readFileSync(join(box.lab,'seed.json')));
   assert.equal(fixture.results.length,19+(rest.sampleSize||0)+(rest.family?1:0));
   for(const row of fixture.results)ids[row.n]=row.id;
   const intro=page.getByText('预览版说明',{exact:true}).first();
   if(kind==='web')await intro.waitFor({timeout:16500}).catch(()=>{});
   await wait(800);
   for(let i=0;i<4;i++){
     const c=page.locator('.lumina-boot-skip:visible,button:visible').filter({hasText:/^(继续|跳过 · Esc|知道了|我知道了)$/}).first();
     if(await c.count()){await c.click({timeout:3000}).catch(()=>{});await wait(480);}
   }
   if(kind==='web')await page.getByText('开始使用',{exact:true}).first().waitFor({timeout:12000}).catch(()=>{});
   if(await page.getByText('开始使用',{exact:true}).isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click();
   for(let attempt=0;attempt<28;attempt++){
     const consent=page.getByRole('button',{name:'继续',exact:true}).last();
     if(await consent.isVisible())await consent.click({timeout:2500}).catch(()=>{});
     const overlay=page.getByText('开始使用',{exact:true});
     if(await overlay.isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click({timeout:3000}).catch(()=>{});
     if(!await page.locator('[data-lm-launch]').evaluate(el=>!!el.closest('[inert]'))&&attempt>3)break;
     await wait(360);
   }
   await page.addLocatorHandler(intro,async()=>{await page.getByRole('button',{name:'继续',exact:true}).last().click();});
   await page.addLocatorHandler(page.getByText('开始使用',{exact:true}).first(),async()=>{await page.getByRole('button',{name:'关闭',exact:true}).last().click();});
   const id=n=>ids[n];
   const manager=page.locator('.lm-manager'),side=page.locator('.lm-side'),modal=page.locator('.lm-dialog[open]');
   const button=(name,area=page)=>area.getByRole('button',{name,exact:true});
   const item=name=>page.getByRole('menuitem',{name,exact:true});
   const row=(n,area=manager)=>area.locator('[data-lm-session-id="'+(typeof n==='number'?id(n):n)+'"]');
   const open=async()=>{
     await page.locator('[data-lm-launch]').click();await manager.locator('.lm-row').first().waitFor();
   };
   const close=()=>button('关闭会话管理器',manager).click();
   const input=manager.getByLabel('搜索会话',{exact:true});
   await run({...r,kind,name,fixture,ops,shot,record,call,pass,id,manager,side,modal,button,item,row,open,close,input,errors});
   assert.deepEqual(errors,[]);
   pass('no page errors');
 }catch(e){
   const msg=String(e.message).replace(/\x1b\[[\d;]*m/g,'').replace(/https?:\/\/\S+/g,'<address>');
   const body=(await page.locator('body').innerText({timeout:2000}).catch(()=>'-')).slice(-850);
   console.log('FAILED',msg.slice(0,700),body);errors.push(msg.slice(0,620));process.exitCode=1;
   await shot('failure').catch(()=>{});
 }finally{
   await Promise.allSettled([...pending]);record('report',{label,kind,name,version:pkg.version,checks,errors,ops});
   await r.finish();
 }
}
