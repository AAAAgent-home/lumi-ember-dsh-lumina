// Present only window-local captures from the isolated desktop. No screen scrape.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const name=process.argv[2];
assert.match(name,/^[a-z0-9-]{2,48}$/);
const base=fileURLToPath(new URL('../../evidence/ASTRA/MAIN/',import.meta.url));
const here=join(base,name);
const records=JSON.parse(await readFile(join(here,'W-desktop.json'),'utf-8'));
const pick=k=>records.find(e=>e.kind===k)?.value;
const end=pick('hub-pass');
assert.ok(end?.windows===4&&end.sessionCountAfter===end.sessionCountBefore&&end.privateProfiles===0);
let maxX=0,maxY=0;
for(const [,kind] of ['tile','cascade'].entries()){
  const arr=pick(kind);
  assert.equal(arr.length,4);
  for(const w of arr){
    const [x,y,width,height]=w.rect;
    assert.ok(w.rect.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=9000));
    assert.match(w.file,/^W-hub-(10-tile|12-cascade)-[1-4]\.png$/);
    const data=await readFile(join(here,w.file));
    assert.equal(data.readUInt32BE(16),width);
    assert.equal(data.readUInt32BE(20),height);
    maxX=Math.max(maxX,x+width);maxY=Math.max(maxY,y+height);
  }
}
const states=['tile','cascade'].map(kind=>pick(kind).map(({rect:[x,y,w,h],file,no})=>[
  x/maxX*100,y/maxY*100,w/maxX*100,h/maxY*100,file,no]));
const target=join(here,'index.html');
let html=await readFile(new URL('./layout-proof.html',import.meta.url),'utf-8');
html=html.replace('/*DATA*/[]',JSON.stringify(states)).replace('/*W*/0',String(maxX)).replace('/*H*/0',String(maxY))
  .replaceAll('@@COUNT@@',String(end.sessionCountAfter)).replaceAll('@@SCALE@@',String(maxX)+' / '+maxY);
await writeFile(target,html);
const {chromium}=createRequire(import.meta.url)('playwright');
const b=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
try{
  const p=await b.newPage({viewport:{width:1560,height:1016},colorScheme:'dark',reducedMotion:'reduce'});
  const external=[],errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(!r.url().startsWith('file:'))external.push(r.url());});
  await p.goto(pathToFileURL(target).href);
  for(let i=0;i<2;i++){
    await p.locator('[data-display="'+i+'"]').click();
    await p.waitForFunction(kind=>document.querySelector('#desk').dataset.mode===kind&&[...document.querySelectorAll('#desk img')].every(i=>i.complete&&i.naturalWidth>0),String(i));
    assert.equal(await p.locator('#desk img').count(),4);
    await p.screenshot({path:join(here,i?'cascade-overview.png':'tile-overview.png'),fullPage:true});
    await p.locator('#desk').screenshot({path:join(here,i?'cascade-stage.png':'tile-stage.png')});
  }
  for(let i=2;i<=4;i++){
    await p.locator('[data-display="'+i+'"]').click();
    await p.waitForFunction(()=>document.querySelector('#one img')?.naturalWidth);
    await p.locator('#one img').click();await p.locator('dialog').waitFor();
    await p.keyboard.press('Escape');
  }
  await p.setViewportSize({width:375,height:700});await p.locator('[data-display="0"]').click();
  assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('PASS',name,maxX,maxY,'four local captures per arrangement, zoom, narrow, offline');
}finally{await b.close();}
