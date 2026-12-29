// Real copied DSH Web or isolated Desktop + official read-only Session Inspector, synthetic sessions only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {launch,wait} from '../tools/lab/launch.mjs';
import {root,nm,pkg,setup} from '../tools/lab/environment.mjs';
const out=process.env.LM_UI_OUT;
assert.ok(isAbsolute(out)&&fs.statSync(out).isDirectory(),'Provide a dedicated LM_UI_OUT directory');
const port=Number(process.env.INSPECTOR_PORT||35832);
assert.ok(Number.isInteger(port)&&port>=35831&&port<35839);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const json=(p,value)=>fs.writeFileSync(p,JSON.stringify(value,null,2)+'\n');
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const redact=s=>String(s).replace(/(?:https?|wss?):\/\/[^\s]+/g,'<address>').replace(/(token|cookie|authorization|secret|password)\s*[=:]\s*\S+/gi,'$1=<hidden>');
const desktop=process.argv[2]==='--isolated-desktop';
const kind=desktop?'desktop':'web';
const tag=desktop?process.argv[3]:randomBytes(4).toString('hex');
assert.match(tag,/^[a-z0-9-]{3,33}$/);
const name=desktop?tag:'b10-inspector-'+tag;
const base=desktop?'':'B10-'+tag+'-';
const preinstalled=desktop&&process.argv.includes('--preinstalled');
const ownedTemp=desktop&&process.argv.includes('--owned-temp');
const neighbor=preinstalled&&process.argv.includes('--neighbor');
const moduleDir=join(nm,'dsh-experimental-session-inspector');
const official=read(join(moduleDir,'package.json'));
assert.equal(official.name,'@deepseek-ai/dsh-experimental-session-inspector');
if(!preinstalled)assert.ok(!fs.existsSync(join(root,'.astra','lab-'+name)));
if(ownedTemp&&preinstalled)assert.ok(fs.existsSync(join(root,'.astra','owned-'+name+'.json')));
const source=process.env.LUMINA_PACKAGE||root;
const box=setup(name,kind,source,{plugin:true,fixtures:true,models:desktop,preserveProfile:preinstalled,ownedTemp});
const marker=join(box.lab,'isolation.json');
assert.deepEqual(read(marker),{root:box.lab,kind,purpose:'lumina-synthetic-v1'});
const bundles=read(join(box.profile,'package.json')).dsh.profile.bundles;
assert.ok(bundles.includes(pkg.name)&&bundles.includes('@local/lumina-synthetic-lab'));
if(neighbor)assert.ok(bundles.includes('@lab/dsh-neighbor'));
const installed=join(box.profile,'node_modules',pkg.name);
const cleanupFile=join(out,'B10-cleanup.json');
const cleanup=fs.existsSync(cleanupFile)?read(cleanupFile):[];
if(!desktop){
  cleanup.push({root:box.lab,owner:'B',purpose:'B10 isolated official Session Inspector',marker});
  json(cleanupFile,cleanup);
}
// Only mount the inert-host Session Inspector, not the full developer suite or HTTP capture.
const patch=join(box.profile,'cordis.patch.yml');
assert.equal(fs.realpathSync.native(patch),patch);
assert.equal(fs.statSync(patch).nlink,1);
if(!fs.readFileSync(patch,'utf8').includes('dsh-experimental-session-inspector'))
  fs.writeFileSync(patch,fs.readFileSync(patch,'utf8').trimEnd().concat('\n').replaceAll('127.0.0.1:35819','127.0.0.1:35839')+
  "- insert:\n    - id: session-inspector\n      name: '@deepseek-ai/dsh-experimental-session-inspector'\n");
const report={name,kind,preinstalled,neighbor,port:desktop?null:port,host:read(join(nm,'dsh','package.json')).version,
  plugin:official.name,version:official.version,client:hash(join(moduleDir,'lib/client.js')),
  lumina:pkg.version,luminaClient:hash(join(installed,'lib/client.js')),luminaHost:hash(join(installed,'lib/index.js')),
  skin:hash(join(installed,'assets/skin.css')),checks:[],samples:[],errors:[],screens:[]};
const save=()=>json(join(out,desktop?'report.json':'B10-web-'+tag+'.json'),report);
const pass=(label)=>{report.checks.push(label);save();console.log('PASS',label);};
save();
const run=await launch({kind,name,port,options:{preserveProfile:true,fixtures:false,models:desktop,ownedTemp}});
const {page}=run;
page.on('pageerror',error=>report.errors.push(redact(error.message).slice(0,280)));
const shot=async label=>{
  await wait(440);
  const file=base+label+'.png';
  await page.screenshot({path:join(out,file),scale:'css'});
  if(!report.screens.includes(file))report.screens.push(file);
  save();
};
const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
const active=page.locator('section[aria-label="原始数据"]:visible,section[aria-label="对话分组"]:visible');
const screen=page.getByLabel('展示形式',{exact:true});
const id=n=>'session-10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=n=>page.locator('.lm-side [data-lm-session-id="'+id(n)+'"] .lm-side-open');
const native=n=>page.locator('[data-row-key="session:'+id(n)+'"]:visible').first();
const suite=(op,args={})=>page.evaluate(async({op,args,version})=>{
  const res=await fetch('/api/dsh/lumina-suite',{method:'POST',headers:{'content-type':'application/json','x-lumina-suite':version},body:JSON.stringify({op,args})});
  const body=await res.json();if (!body.ok)throw Error(op+' failed: '+body.code);return body.result;
},{op,args,version:pkg.version});
async function snapshot(){
  const raw={};
  for(const n of [7,3]){
    const data=await suite('preview',{id:id(n),offset:0});
    assert.equal(data.sessionId,id(n));
    assert.equal(data.missing,false);
    raw[n]=data.messages.map(({seq,text,role})=>({seq,text,role}));
  }
  return raw;
}
async function openInspector(){
  if (await active.isVisible()) return;
  const expand=button('打开右侧边栏').first();
  if (await expand.isVisible()) {await expand.click();await wait(640);}
  const tool=page.getByText('会话数据诊断',{exact:true}).filter({visible:true}).last();
  if (!(await tool.isVisible())) {
    const add=button('新标签页').last();await add.click();await wait(420);
  }
  await tool.click();
  await active.waitFor();
  await active.getByRole('button',{name:'user/message',exact:true}).first().waitFor();
  assert.equal(await active.count(),1);
  assert.equal(await screen.inputValue(),'session-log');
}
async function rawMessage(wanted){
  const messages=active.getByRole('button',{name:'user/message',exact:true});
  const count=await messages.count();
  assert.ok(count>0);
  const detail=active.locator('ul').first();
  for(let i=0;i<count;i++){
    await messages.nth(i).click();
    await detail.waitFor();
    await wait(110);
    const text=await detail.textContent();
    if(text.includes(wanted)){
      return {type:text.match(/type:\s*"([^"]+)"/)?.[1],seq:Number(text.match(/seq:\s*(\d+)/)?.[1]),logged:wanted};
    }
  }
  throw Error('Expected synthetic message not found: '+wanted);
}
async function appearance(enabled){
  const manager=page.locator('.lm-manager');
  await page.locator('[data-lm-launch]').click();
  await manager.locator('.lm-row').first().waitFor();
  await button('套件设置',manager).click();
  const settings=page.locator('.lm-settings');
  const toggle=settings.locator('[data-lm-feature="appearance"] [role=switch]');
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-checked')!==String(enabled)) {
    const response=page.waitForResponse(res=>res.url().endsWith('lumina-suite')&&res.request().postDataJSON()?.op==='changeSettings');
    await toggle.click();
    const result=await (await response).json();
    assert.equal(result.result?.modules?.appearance,enabled);
    await settings.locator('xpath=self::*[@aria-busy="false"]').waitFor();
  }
  await page.keyboard.press('Escape');await settings.waitFor({state:'hidden'});
  await page.waitForFunction(value=>document.body.hasAttribute('data-dsh-lumina-amber')===value,enabled);
  await wait(380);
}
async function theme(dark){
  await page.emulateMedia({colorScheme:dark?'dark':'light'});
  await page.waitForFunction(value=>document.body.hasAttribute('data-ds-dark-theme')===value,dark);
  await wait(400);
}
async function chooseNative(n,project){
  if (!(await native(n).isVisible())) {
    const group=page.locator('[data-row-key^="workspace:"]:visible')
      .filter({has:page.getByText(project,{exact:true})}).first();
    await group.waitFor();
    if ((await group.getAttribute('aria-expanded'))==='false')await group.click();
  }
  await native(n).click();
}
async function closeInspector(){
  const detail=button('关闭',active).last();
  if(await detail.isVisible()){
    await detail.click();
    await active.locator('ul').first().waitFor({state:'hidden'});
  }
  const dock=page.locator('[data-sidebar-right-panel]:visible');
  await dock.locator('button[aria-label="关闭"],button[title="关闭"]').first().click();
  await active.waitFor({state:'hidden'});
  const collapse=button('收起右侧边栏').first();
  if(await collapse.isVisible())await collapse.click();
  await button('打开右侧边栏').first().waitFor();
}
try {
  page.setDefaultTimeout(12000);
  if(desktop){
    const view=await run.app.browserWindow(page);
    await view.evaluate(win=>win.setContentSize(1460,888));await view.dispose();
  }else await page.setViewportSize({width:1620,height:980});
  await page.locator('[data-lm-launch]').waitFor({timeout:55000});
  await page.addLocatorHandler(page.locator('.lumina-boot-skip:visible').first(),async()=>page.locator('.lumina-boot-skip:visible').first().click());
  const end=Date.now()+30000, seed=join(box.lab,'seed.json');
  while(!fs.existsSync(seed)&&Date.now()<end)await wait(120);
  assert.equal(read(seed).results.length,19);
  const intro=page.getByText('预览版说明',{exact:true}).first();
  await intro.waitFor({timeout:13500}).catch(()=>{});
  if(await intro.isVisible()){await button('继续').last().click();await intro.waitFor({state:'hidden'});}
  const gettingStarted=page.getByText('开始使用',{exact:true}).first();
  await gettingStarted.waitFor({timeout:6500}).catch(()=>{});
  if(await gettingStarted.isVisible()){await button('关闭').last().click();await gettingStarted.waitFor({state:'hidden'});}
  await wait(700);
  if(neighbor){
    const entry=page.locator('[data-lab-neighbor=launch]');
    await entry.waitFor();assert.equal(await entry.count(),1);
    await entry.click();
    const panel=page.locator('[data-lab-neighbor=settings]');
    await panel.waitFor();
    await panel.getByText('已读取 · 修订 0',{exact:true}).waitFor();
    await shot('00-neighbor');await page.keyboard.press('Escape');
    await panel.waitFor({state:'hidden'});
    pass('Independent neighbor opens on the same profile as the official Inspector');
  }
  const before=await snapshot();
  assert.deepEqual([before[7].length,before[3].length],[6,2]);
  report.before=before;
  await row(7).click();
  await page.getByText('第一轮答复 · 3',{exact:false}).first().waitFor();
  await shot('01-session7');
  pass('Enhanced sidebar opens populated synthetic session 7');
  await openInspector();
  await shot('02-inspector');
  const inspected=await rawMessage(before[7][0].text);
  report.message7=inspected;
  assert.equal(inspected.type,'user/message');
  assert.equal(inspected.seq,before[7][0].seq);
  await shot('03-detail');
  pass('Session inspector shows the source user event text, type and sequence');
  report.layout=await active.evaluate(el=>{
    const out=[];
    while (el && el!==document.body) {
      const css=getComputedStyle(el);
      out.push({tag:el.tagName,cls:el.className,data:Object.keys(el.dataset),bg:css.backgroundColor});
      el=el.parentElement;
    }
    return out;
  });
  report.buttons=await page.locator('button:visible').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')||el.title||el.innerText).filter(s=>/右侧|标签页|关闭|诊断/.test(s)));
  for(const [dark,enabled] of [[false,true],[false,false],[true,false],[true,true]]){
    if (await page.evaluate(()=>document.body.hasAttribute('data-dsh-lumina-amber'))!==enabled) await appearance(enabled);
    await theme(dark);
    const label=(dark?'dark':'light')+'-'+(enabled?'skin':'native');
    await active.locator('ul').first().getByText('"'+before[7][0].text+'"',{exact:true}).waitFor();
    await page.mouse.move(55,30);
    await shot(label);
    await sample(label);
    pass(label+' keeps selected message and diagnostic tab');
  }
  await screen.selectOption('chat-node');
  await active.locator('tbody tr[aria-selected]').first().waitFor();
  await shot('chat-groups');
  assert.equal(await screen.inputValue(),'chat-node');
  pass('Official Chat groups contain selectable rows');
  await screen.selectOption('session-log');
  await button('筛选类型',active).click();
  const type=page.getByLabel('类型关键词',{exact:true});
  await type.fill('user/message');
  await button('确认筛选').click();
  await wait(450);
  assert.equal(await button('user/message',active).count(),3);
  assert.equal(await button('assistant/message',active).count(),0);
  await shot('filtered');
  pass('Type filter retains the three user records and excludes assistant records');
  await button('显示原生列表').first().click();
  await chooseNative(3,'notes');
  await page.getByText('访谈的开放编码怎么做？',{exact:false}).first().waitFor();
  await wait(550);
  await openInspector();
  const second=await rawMessage(before[3][0].text);
  report.message3=second;
  assert.equal(second.type,'user/message');
  assert.equal(second.seq,before[3][0].seq);
  assert.ok(!(await active.locator('ul').first().textContent()).includes(before[7][0].text));
  await shot('session3-native');
  pass('Native sidebar changes to session 3 and its inspector shows the correct distinct event');
  await closeInspector();
  await shot('closed');
  await chooseNative(7,'sociology');
  await page.getByText('第一轮答复 · 3',{exact:false}).first().waitFor();
  await wait(550);
  assert.equal(await native(7).count(),1);
  await native(7).click({button:'right'});
  await page.getByRole('menuitem',{name:'复制 Session ID',exact:true}).waitFor();
  await shot('native-actions');
  if(desktop){
    if(neighbor)await page.getByRole('menuitem',{name:'用邻插件记笔记',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    pass('Native row and copy action remain accessible without touching the system clipboard');
  }else{
    await page.getByRole('menuitem',{name:'复制 Session ID',exact:true}).click();
    await page.waitForFunction(async value=>(await navigator.clipboard.readText())===value,id(7));
    pass('After closing inspector, native switch and copy target session 7 on headless clipboard');
  }
  await button('返回增强侧栏').first().click();
  await row(3).click();
  await page.getByText('访谈的开放编码怎么做？',{exact:false}).first().waitFor();
  await openInspector();
  assert.deepEqual(await rawMessage(before[3][0].text),second);
  await closeInspector();
  await theme(false);
  await shot('reopened-closed');
  pass('Re-opening and closing diagnostic tab preserves enhanced sidebar navigation');
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(report.errors,[]);
  pass('Both preview snapshots unchanged and no uncaught renderer exceptions');
  report.ok=true;
} catch(error){
  report.error=redact(error.stack).replaceAll(box.lab,'<lab>').replaceAll(root,'<repo>/').slice(0,1350);
  await shot('failure').catch(()=>{});
  report.buttons=await page.locator('button:visible').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')||el.title||el.innerText).filter(Boolean).slice(-42)).catch(()=>[]);
  console.error(report.error);process.exitCode=1;
} finally {
  await run.finish();
  for(let n=0;n<60&&run.child.exitCode===null&&run.child.signalCode===null;n++)await wait(100);
  report.stopped=run.child.exitCode!==null||run.child.signalCode!==null;
  save();console.log('RUN',tag,report.ok?'OK':'incomplete',report.stopped?'stopped':'active');
  assert.ok(report.stopped);
}

// Estimate contrast from the computed foreground and the locally dominant rendered
// background under each visible label. An illustrated/translucent surface is not
// equivalent to the first opaque CSS ancestor, hence the screenshot sampling.
async function sample(label){
  const image=fs.readFileSync(join(out,base+label+'.png')).toString('base64');
  const value=await active.evaluate(async(section,png)=>{
    const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
    const photo=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const ctx=new OffscreenCanvas(photo.width,photo.height).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(photo,0,0);photo.close();
    const rgba=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});
    const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
      .reduce((a,v,i)=>a+v*[0.2126,0.7152,0.0722][i],0);
    const contrast=(f,b)=>(Math.max(f,b)+.05)/(Math.min(f,b)+.05);
    function examine(el){
      let {x,y,right,bottom}=el.getBoundingClientRect();
      if(!el.innerText.trim())return;
      let opacity=1;
      for(let p=el;p;p=p.parentElement){
        const style=getComputedStyle(p);
        opacity*=Number(style.opacity);
        if(['hidden','auto','scroll','clip'].includes(style.overflowX)){
          const r=p.getBoundingClientRect();x=Math.max(x,r.x);right=Math.min(right,r.right);
        }
        if(['hidden','auto','scroll','clip'].includes(style.overflowY)){
          const r=p.getBoundingClientRect();y=Math.max(y,r.y);bottom=Math.min(bottom,r.bottom);
        }
      }
      const w=Math.floor(right-x),h=Math.floor(bottom-y);
      if(w<4||h<6||!el.contains(document.elementFromPoint(x+w/2,y+h/2)))return;
      const area=ctx.getImageData(Math.floor(x),Math.floor(y),w,h).data;
      const bins=new Map();
      for(let i=0;i<area.length;i+=4){
        const bin=(area[i]>>3)*1024+(area[i+1]>>3)*32+(area[i+2]>>3);
        const totals=bins.get(bin)||[0,0,0,0];
        totals[0]+=area[i];totals[1]+=area[i+1];totals[2]+=area[i+2];totals[3]++;
        bins.set(bin,totals);
      }
      const common=[...bins.values()].sort((a,b)=>b[3]-a[3])[0];
      const bg=common.slice(0,3).map(n=>Math.round(n/common[3]));
      const style=getComputedStyle(el);
      rgba.clearRect(0,0,1,1);rgba.fillStyle=style.color;rgba.fillRect(0,0,1,1);
      const c=rgba.getImageData(0,0,1,1).data,a=opacity*c[3]/255;
      const fg=bg.map((v,i)=>Math.round(c[i]*a+v*(1-a)));
      const metric=contrast(luminance(fg),luminance(bg));
      return {fg,bg,pixel:[Math.round(x),Math.round(y)],size:style.fontSize,ratio:+metric.toFixed(2)};
    }
    const groups={};
    for(const [key,selector] of Object.entries({
      header:'thead th',type:'tbody td button[class*="_record"]',
      summary:'tbody td button[class*="_preview"]',field:'ul span[class*="_objectField"]',
      value:'ul span[class*="_objectValue"]',mode:'select',
    })){
      const rows=[...section.querySelectorAll(selector)].map(examine).filter(Boolean).sort((a,b)=>a.ratio-b.ratio);
      groups[key]={count:rows.length,lowest:rows[0],median:rows[Math.floor(rows.length/2)]?.ratio};
    }
    return {groups,dark:document.body.hasAttribute('data-ds-dark-theme'),appearance:document.body.hasAttribute('data-dsh-lumina-amber')};
  },image);
  assert.equal(value.dark,label.startsWith('dark-'));
  assert.equal(value.appearance,label.endsWith('-skin'));
  for(const [key,group] of Object.entries(value.groups))assert.ok(group.count>0,'No readable sample for '+key);
  report.samples.push({label,...value});save();
  console.log('CONTRAST',label,Object.fromEntries(Object.entries(value.groups).map(([k,v])=>[k,v.lowest?.ratio])));
}
