// Test the offline manual checklist against blank synthetic inputs.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root,pkg} from './environment.mjs';
import {playwright} from './launch.mjs';
const label=process.argv[2];
assert.match(label,/^[a-z0-9-]{1,30}$/);
const local=label==='local',out=join(root,'evidence/ASTRA/MAIN/checklist-'+label);
await fs.mkdir(out,{recursive:true});
const file=local?join(root,'MANUAL_TEST.html'):join(root,label==='final'?'.astra/pack-final':'.astra/packs/'+label,'解压安装 测试/Lumina-DSH-'+pkg.version+'-Windows/试用清单.html');
assert.equal(await fs.realpath(file),file);
const browser=await playwright.chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const result={widths:[],requests:[],errors:[]};
try{
 const page=await browser.newPage({acceptDownloads:true});
 page.setDefaultTimeout(6000);
 page.on('request',r=>result.requests.push(r.url()===pathToFileURL(file).href?'local':'unexpected'));
 page.on('pageerror',e=>result.errors.push(e.message));
 await page.goto(pathToFileURL(file).href);
 assert.equal(await page.locator('article').count(),30);
 assert.equal(await page.locator('article select').evaluateAll(s=>s.filter(x=>x.value).length),0);
 for(const [width,colorScheme]of [[1280,'light'],[840,'dark'],[410,'light'],[320,'dark']]){
   await page.setViewportSize({width,height:850});await page.emulateMedia({colorScheme});
   const rw=await page.evaluate(()=>Math.max(document.body.scrollWidth,document.documentElement.scrollWidth));
   assert.ok(rw<=width,'overflow at '+width+': '+rw);
   result.widths.push({width,scrollWidth:rw,colorScheme});
   if(width!==320)await page.screenshot({path:join(out,'screen-'+width+'.png')});
 }
 await page.locator('#about input').first().fill('样本 · 离线');
 await page.locator('article select').first().selectOption('ok');
 await page.locator('article textarea').last().fill('这是测试导出，不作为人工签收。');
 await page.locator('article select').last().selectOption('skip');
 await page.locator('#filter').selectOption('issues');
 assert.equal(await page.locator('article:visible').count(),1);
 const pending=page.waitForEvent('download');
 await page.click('#save');
 const download=await pending,source=(await fs.readFile(await download.path(),'utf8'));
 assert.ok(source.includes('样本 · 离线')&&source.includes('这是测试导出')&&source.includes('01 · 通过')&&source.includes('30 · 未验证'));
 assert.equal(source.split('预期　').length,31);
 result.exported=30;
 await page.reload();
 assert.equal(await page.locator('article select').first().inputValue(),'');
 assert.equal(await page.locator('article textarea').last().inputValue(),'');
 assert.equal(await page.evaluate(()=>localStorage.length),0);
 assert.deepEqual(result.requests,['local','local']);
 assert.deepEqual(result.errors,[]);
 console.log('PASS',label,JSON.stringify(result));
}finally{
 await browser.close();await fs.writeFile(join(out,'report.json'),JSON.stringify(result,null,2));
}
