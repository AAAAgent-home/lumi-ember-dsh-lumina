import {launch,wait} from './launch.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [kind='web',name='webmvp',mode='worktrees']=process.argv.slice(2);
const r=await launch({kind,name,options:{models:kind==='desktop',worktrees:mode==='worktrees'}});
const {box,app,page}=r;
const ss=async label=>page.screenshot({path:join(box.lab,label+'.png')});
const seen=[];
page.on('response',async response=>{
 if(!response.url().endsWith('/api/dsh/lumina-suite'))return;
 try{
  const data=await response.json();const args=response.request().postDataJSON();
  seen.push({op:args.op,id:args.args.id,query:args.args.query,status:response.status(),total:data.result?.total,ids:data.result?.sessions?.map(row=>row.id),message:data.message});
  console.log('op',args.op, response.status(),data.result?.total,data.message??data.result?.coverage??'',data.result?.sessions?.[0]?.title);
 }catch{}
});
try{
  page.setDefaultTimeout(12000);
  await page.locator('[data-lm-launch]').waitFor({timeout:kind==='desktop'?110000:36000});
  const until=Date.now()+40000;
  while(!fs.existsSync(join(box.lab,'seed.json'))&&Date.now()<until){
    if(fs.existsSync(join(box.lab,'seed-error.log')))throw new Error('Seeding failed, inspect private seed-error.log');
    await wait(160);
  }
  const seed=JSON.parse(fs.readFileSync(join(box.lab,'seed.json')));
  const id=n=>seed.results.find(x=>x.n===n).id;
  await wait(3200);
  for(let i=0;i<3;i++){
   const close=page.locator('.lumina-boot-skip:visible,button:visible').filter({hasText:/^(继续|跳过 · Esc|知道了|我知道了)$/}).first();
   if(await close.count()){await close.click({timeout:3000}).catch(()=>{});await wait(450);}
  }
  if(await page.getByText('开始使用',{exact:true}).isVisible()){
   await page.getByRole('button',{name:'关闭',exact:true}).last().click();
  }
  await ss('01-home');
  await page.locator('[data-lm-launch]').click();
  const manager=page.locator('.lm-manager');
  const row=n=>manager.locator('[data-lm-session-id="'+id(n)+'"] .lm-read');
  await row(1).waitFor();
  await ss('02-manager');
  await manager.getByRole('searchbox').or(manager.getByLabel('搜索会话',{exact:true})).first().fill('青石桥');
  await page.waitForFunction(()=>document.querySelectorAll('.lm-manager .lm-read').length===3);
  await ss('03-search');
  const result=await page.evaluate(async version=>{
    const resp=await fetch('/api/dsh/lumina-suite',{method:'POST',headers:{'Content-Type':'application/json','X-Lumina-Suite':version},body:JSON.stringify({op:'list',args:{query:'青石桥',includeTools:true}})});
    return (await resp.json()).result;
  },JSON.parse(fs.readFileSync('package.json','utf8')).version);
  assert.deepEqual(result.sessions.map(x=>x.id).sort(),[1,2,3,5].map(id));
  assert.equal(result.coverage.failed,0);
  await row(3).click();
  await manager.getByText('先从青石桥这一地名切入。',{exact:true}).waitFor();
  await ss('04-preview');
  await manager.getByRole('button',{name:'打开会话',exact:true}).click();
  await manager.waitFor({state:'detached'});
  await page.getByText('访谈的开放编码怎么做？',{exact:false}).first().waitFor({timeout:20000});
  await wait(1300);
  const body=await page.locator('body').innerText();
  assert.match(body,/先从青石桥这一地名切入/);
  assert.match(body,/访谈的开放编码怎么做/);
  await ss('05-native-session');
  assert.equal(await page.locator('[data-lm-launch]').count(),1);
  assert.ok(seen.some(x=>x.id===id(3)&&x.op==='preview'&&x.status===200));
  console.log('MVP_OK',kind,{id:id(3),manager:seen.length,desktop:!!app});
}catch(e){
  console.log('MVP_FAILED',e.message.slice(0,650),(await page.locator('body').innerText({timeout:3000}).catch(()=>'-')).slice(-650));
  await ss('fail').catch(()=>{});process.exitCode=1;
}finally{
  fs.writeFileSync(join(box.lab,'mvp-operations.json'),JSON.stringify(seen,null,2));
  await r.finish();
}
