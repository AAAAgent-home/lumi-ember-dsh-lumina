// Read the actual gallery offline, never start DSH or touch an active profile.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {join,relative} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {root} from './environment.mjs';
import {playwright} from './launch.mjs';
const shared=join(root,'evidence/ASTRA/MAIN');
const base=process.argv.includes('--candidate')?join(root,'evidence/R3/MAIN'):shared;
const localSources=[base,shared].map(p=>pathToFileURL(p).href+'/');
const doc=join(base,'index.html'),out=join(base,'tour-check');
await fs.mkdir(out,{recursive:true});
const report={frames:0,links:0,layouts:[],unexpected:[],errors:[]};
const browser=await playwright.chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
try{
 const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
 page.setDefaultTimeout(7000);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('request',r=>{if(!localSources.some(prefix=>r.url().startsWith(prefix)))report.unexpected.push(r.url().split(':')[0])});
 await page.goto(pathToFileURL(doc).href);
 const screen=page.locator('#screen');
 const ready=async()=>await screen.evaluate(async n=>{await n.decode();return [n.naturalWidth,n.naturalHeight,n.getAttribute('src')]});
 const num=Number((await page.locator('#num').textContent()).split('/')[1]);
 assert.ok(num>60);
 for(const width of [1440,1024,845,393,320]){
   await page.setViewportSize({width,height:width===1440?960:850});
   await ready();
   const layout=await page.evaluate(()=>({scrollWidth:document.documentElement.scrollWidth,height:document.body.scrollHeight,frame:document.getElementById('frame').offsetHeight}));
   assert.ok(layout.scrollWidth<=width,JSON.stringify({width,...layout}));
   assert.ok(layout.frame>185);report.layouts.push({width,...layout});
   if([393,1440].includes(width))await page.screenshot({path:join(out,'screen-'+width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1366,height:900});
 for(const link of await page.locator('a').evaluateAll(rows=>rows.map(n=>n.href))){
   assert.ok(link.startsWith('file:'));
   const p=await fs.realpath(fileURLToPath(link));
   assert.ok(!relative(root,p).startsWith('..')&&(await fs.stat(p)).isFile());
   report.links++;
 }
 for(let i=0;i<num;i++){
   const [w,h,src]=await ready();
   assert.ok(w>0&&h>0&&src.endsWith('.png'));
   assert.equal(await page.locator('#size').textContent(),w+' × '+h);
   assert.equal(await page.locator('[aria-current=true]').count(),1);
   assert.equal(await page.locator('[aria-pressed=true]').count(),1);
   assert.equal(await page.locator('#raw').getAttribute('href'),src);
   const record=await page.locator('#report').evaluate(el=>el.href);
   assert.ok(localSources.some(prefix=>record.startsWith(prefix)));
   assert.ok((await fs.stat(fileURLToPath(record))).isFile());
   assert.equal(await page.locator('#num').textContent(),String(i+1).padStart(2,'0')+' / '+num);
   assert.equal(await page.evaluate(()=>Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)),1366);
   assert.ok(await page.evaluate(()=>document.body.scrollHeight<=900));
   if(i===7||i===33)await page.screenshot({path:join(out,'slide-'+(i+1)+'.png')});
   report.frames++;
   await page.keyboard.press('ArrowRight');
 }
 assert.ok(page.url().endsWith('#1'));
 await page.locator('#sections button').nth(2).click();await page.locator('#entries button').nth(2).click();await ready();
 await page.locator('#frame').click();await page.locator('dialog[open]').waitFor();await page.keyboard.press('Escape');
 await page.locator('dialog[open]').waitFor({state:'detached'});
 const u=page.url();await page.reload();assert.equal(page.url(),u);await ready();
 assert.deepEqual(report.unexpected,[]);assert.deepEqual(report.errors,[]);
 console.log('PASS',JSON.stringify(report));
}finally{await browser.close();await fs.writeFile(join(out,'report.json'),JSON.stringify(report,null,2));}
