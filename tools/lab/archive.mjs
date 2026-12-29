import fs from 'node:fs';
import {join} from 'node:path';
import {scenario,assert,wait} from './scenario.mjs';
const phase=process.argv.includes('--restore')?'restore':process.argv.includes('--verify')?'verify':'archive';
await scenario('archive-'+phase,async({page,box,manager,modal,row,button,open,call,id,pass,record,shot})=>{
 const tree=process.argv.includes('--tree')?JSON.parse(fs.readFileSync(join(box.lab,'ui-forks.json'),'utf8')).git:null;
 const main=tree?.sessionId||id(7);
 const expected=[main,id(2),id(4)];
 const source=target=>call('source',{id:target});
 const values=async()=>Promise.all([...expected,id(3),id(6),id(18)].map(async target=>{
    const data=await source(target);assert.equal(data.id,target);
    return {id:target,archived:data.archived,project:data.projectId,count:(await call('preview',{id:target})).messages.length};
 }));
 const check=async archived=>{
    const rows=await values();
    assert.deepEqual(rows.map(row=>row.archived),[archived,archived,archived,false,true,false]);
    assert.deepEqual(rows.map(row=>row.count),[tree?4:6,2,2,2,2,4]);
    if(tree){
      const info=await source(main);assert.equal(info.workingDirectory,tree.workingDirectory);
      const dir=fs.realpathSync.native(tree.workingDirectory);
      assert.ok(dir.startsWith(box.lab+'\\'));
      assert.equal(fs.readFileSync(join(dir,'notes.md'),'utf8').replaceAll('\r\n','\n'),'staged\nunstaged\n');
      assert.equal(fs.readFileSync(join(dir,'选中.txt'),'utf8').trim(),'选中.txt');
    }
    return rows;
 };
 const isRestore=phase==='restore',operation=isRestore?'restore':'archive',label=isRestore?'恢复':'归档';
 const snapshot=await check(isRestore);
 record('before',snapshot);
 await open();
 if(phase==='verify'){
   await row(main).locator('.lm-read').click();await manager.locator('.lm-message').first().waitFor();await shot('01-restarted');
   pass('all restored rows, visible history and working directory survived another reboot',{retainedGit:!!tree});return;
 }
 const submit=async(targets,n)=>{
   const click=button('确认'+label,modal);await click.waitFor();await shot(n+'-review');
   const response=page.waitForResponse(r=>r.url().endsWith('lumina-suite')&&r.request().postDataJSON().op===operation,{timeout:35000});
   await click.click();const body=await (await response).json();
   assert.equal(body.ok,true,body.message);
   assert.equal(body.result.status,'done',JSON.stringify(body.result));
   assert.deepEqual([...body.result.completedIds].sort(),[...targets].sort());
   await modal.waitFor({state:'hidden'});await wait(540);
   for(const target of targets)assert.equal((await source(target)).archived,!isRestore);
   pass((n===1?'single ':'batch ')+operation,{ids:targets,retainedGit:!!tree});
 };
 if(isRestore)await button('已归档',manager).click();
 await row(main).locator('.lm-read').click();
 await manager.locator('.lm-message').first().waitFor();
 await button(isRestore?'恢复会话':'归档',manager).click();
 await button('取消',modal).click();await wait(240);
 assert.deepEqual(await values(),snapshot);pass('cancel preserves title ownership, archive flags and visible history');
 await button(isRestore?'恢复会话':'归档',manager).click();
 await submit([main],1);
 for(const n of [2,4])await row(n).getByRole('checkbox').check();
 await button('批量'+label,manager).click();await submit([id(2),id(4)],2);
 await wait(1300);
 record('after',await check(!isRestore));
 await button(isRestore?'全部':'已归档',manager).click();await row(main).locator('.lm-read').click();
 await manager.locator('.lm-message').first().waitFor();await shot('03-results');
 pass('unrelated rows and any checked-out changes preserved after host notifications');
},{port:35816,synthetic:2000});
