// Chromium headless owns the clipboard. Never replace the Desktop user's clipboard.
import {scenario,wait,assert} from './scenario.mjs';
assert.equal(process.argv[2],'web');
await scenario('copy',async({page,side,manager,row,item,id,input,open,close,pass,button,call,shot,record,fixture})=>{
 await row(3,side).locator('.lm-side-open').click();
 const foreground=page.getByText('访谈的开放编码怎么做？',{exact:false}).first();
 await foreground.waitFor();
 const q=i=>'第一轮提问 · '+i,a=i=>'第一轮答复 · '+i;
 const message=i=>['用户　'+q(i),'助手　'+a(i)];
 const md=i=>['**用户**\n\n'+q(i),'**助手**\n\n'+a(i)];
 const all=[1,2,3];
 const target=id(7),link=await page.evaluate(s=>location.protocol+'//'+location.host+'/#lumina/session/'+s,target);
 const actions=[
   ['复制标题','整理访谈 · 多轮'],['复制会话 ID',target],['复制当前工作目录',fixture.projects[0].path],
   ['复制为 Markdown',all.flatMap(md).join('\n\n---\n\n')],['复制最近一轮对话',message(3).join('\n\n')],
   ['复制全部用户提问',all.map(q).join('\n\n')],['复制全部可见对话',all.flatMap(message).join('\n\n')],['复制会话链接',link],
 ];
 const menu=async i=>{
   await row(7,side).locator('.lm-side-open').scrollIntoViewIfNeeded();
   await row(7,side).locator('.lm-side-open').hover();
   if(i%2)await button('会话操作 · 整理访谈 · 多轮',side).click();
   else await row(7,side).locator('.lm-side-open').click({button:'right'});
 };
 const copy=async(label,expected)=>{
   await item('复制').click();
   if(label==='复制当前工作目录')await shot('01-chosen-row');
   await item(label).click();
   const end=Date.now()+10000;
   let value;while(Date.now()<end){
     value=await page.evaluate(()=>navigator.clipboard.readText());
     if(value.replaceAll('\r\n','\n')===expected)break;
     await wait(90);
   }
   assert.equal(value.replaceAll('\r\n','\n'),expected);
   assert.ok(!value.includes('合成隔离测试系统说明'));await page.keyboard.press('Escape');
   await page.locator('[data-context-menu]').first().waitFor({state:'hidden'});
 };
 for(const [i,[name,expected]] of actions.entries()){
   assert.ok(await foreground.isVisible());
   await menu(i);await copy(name,expected);pass(name,{chars:expected.length,targetId:target});
 }
 assert.ok(!link.includes('?')&&new URL(link).username==='');
 await open();await input.click();await page.keyboard.press('Control+v');
 await manager.getByText('第一轮答复 · 3',{exact:true}).waitFor();
 await shot('02-link');await close();pass('Ctrl+V in manager locates target, no query or credentials');
 assert.ok(await foreground.isVisible());
 await button('显示原生列表').first().click();
 const native=page.locator('[data-row-key="session:'+target+'"]:visible').first();
 await native.waitFor();await native.click({button:'right'});
 const names=await page.getByRole('menuitem').allTextContents();
 assert.equal(names.filter(n=>n.trim()==='复制').length,1);
 assert.ok(names.some(n=>/归档/.test(n)));await shot('03-native-menu');
 await copy(actions[0][0],actions[0][1]);
 assert.ok(await foreground.isVisible());pass('native row retains original actions and targets non-current session');
 await button('返回增强侧栏').first().click();await row(7,side).waitFor();
 await page.evaluate(url=>location.hash=new URL(url).hash,link);
 await manager.getByText('第一轮答复 · 3',{exact:true}).waitFor();await close();pass('hash navigation');
 const info=await call('copy',{id:id(5)});
 assert.ok(!JSON.stringify(info).includes('青石桥'));
 pass('tool-only term excluded from copy');
},{synthetic:2000,port:35818});
