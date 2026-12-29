// Real DSH Web, isolated temporary profile. No daily DSH, Desktop instance or personal browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {launch,wait} from '../tools/lab/launch.mjs';
import {root,pkg,setup,nm} from '../tools/lab/environment.mjs';

const out = process.env.LM_UI_OUT;
const reverse = process.argv.includes('--reverse');
const pack = path.resolve(process.argv.slice(2).find(arg=>arg!=='--reverse') || path.join(root,'evidence','ASTRA','B','B8-lab-dsh-neighbor-1.0.0.tgz'));
const port = Number(process.env.NEIGHBOR_TEST_PORT || '35831');
assert.ok(path.isAbsolute(out) && fs.statSync(out).isDirectory(),'LM_UI_OUT must point to the B evidence directory');
assert.ok(Number.isInteger(port) && port >= 35831 && port <= 35838,'Only the allocated test ports are allowed');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const json = (file,value) => fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
const expected = ['client.js','index.js','cordis.patch.yml','README.md','package.json'].sort();
const list = execFileSync('tar',['-tf',pack],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/).sort();
assert.deepEqual(list,expected.map(x=>'package/'+x));
const name = 'b8-neighbor-'+randomBytes(4).toString('hex');
assert.ok(!fs.existsSync(path.join(root,'.astra','lab-'+name)));
const box = setup(name,'web',root,{plugin:true,fixtures:true,models:false});
const marker = path.join(box.lab,'isolation.json');
assert.deepEqual(read(marker),{root:box.lab,kind:'web',purpose:'lumina-synthetic-v1'});
const cleanupFile = path.join(out,'B8-cleanup.json');
const cleanup = fs.existsSync(cleanupFile) ? read(cleanupFile) : [];
cleanup.push({root:box.lab,owner:'B',purpose:'B8 synthetic Web coexistence and note storage',marker});
json(cleanupFile,cleanup);
const profileFile = path.join(box.profile,'package.json'), profile = read(profileFile);
const yaml = path.join(box.profile,'cordis.patch.yml');
fs.writeFileSync(yaml,fs.readFileSync(yaml,'utf8').replaceAll('127.0.0.1:35819','127.0.0.1:35839'));
const plugin = '@lab/dsh-neighbor';
const dest = path.join(box.profile,'node_modules',...plugin.split('/'));
fs.mkdirSync(dest,{recursive:true});
assert.equal(fs.realpathSync(dest),dest);
assert.deepEqual(fs.readdirSync(dest),[]);
for (const file of expected) {
  // Extract regular file bytes to fixed paths only. Compare all five with our source before loading.
  const bytes = execFileSync('tar',['-xOf',pack,'package/'+file],{windowsHide:true});
  assert.deepEqual(bytes,fs.readFileSync(path.join(root,'tools/lab/neighbor',file)));
  fs.writeFileSync(path.join(dest,file),bytes,{flag:'wx'});
}
const other = read(path.join(dest,'package.json'));
assert.equal(other.name,plugin);
profile.dependencies[plugin] = other.version;
profile.dsh.profile.bundles.splice(profile.dsh.profile.bundles.indexOf(pkg.name)+(reverse?0:1),0,plugin);
const report = {name,kind:'web',port,host:read(path.join(nm,'dsh','package.json')).version,
  neighbor:other.version,sha256:hash(pack),lumina:pkg.version,luminaClient:hash(path.join(root,'lib/client.js')),
  luminaHost:hash(path.join(root,'lib/index.js')),stages:[]};
const evidence = path.join(out,'B8-web-'+name.slice(-8)+'.json');
const save = () => json(evidence,report);
const redact = value => String(value).replace(/(?:https?|wss?):\/\/[^\s]+/g,'<address>')
  .replace(/(token|cookie|authorization|secret|password)\s*[=:]\s*\S+/gi,'$1=<hidden>');
const session = n => 'session-10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const note1 = '合成校验 · 雨后手记\n第一行与第二行 🌿';
const note2 = note1 + '\n档案 07 · 共存时保存';
async function stage(label,both,before,after) {
  const published = structuredClone(profile);
  if (!both) {
    published.dsh.profile.bundles = published.dsh.profile.bundles.filter(x=>x!==pkg.name);
    delete published.dependencies[pkg.name];
  }
  json(profileFile,published);
  const record = {label,both,bundles:published.dsh.profile.bundles,checks:[],errors:[]};
  report.stages.push(record);save();
  const pass = label => {record.checks.push(label);console.log('PASS',label);save();};
  const run = await launch({kind:'web',name,port,options:{preserveProfile:true,fixtures:false,models:false}});
  const {page} = run;
  page.on('pageerror',e=>record.errors.push(redact(e.message).slice(0,180)));
  const shot = async id => {
    await wait(350);
    await page.screenshot({path:path.join(out,'B8-'+name.slice(-8)+'-'+label+'-'+id+'.png'),scale:'css'});
  };
  const launchNote = page.locator('[data-lab-neighbor=launch]');
  const settings = page.locator('[data-lab-neighbor=settings]');
  const launchManager = page.locator('[data-lm-launch]');
  const input = settings.getByLabel('独立笔记',{exact:true});
  const button = (name,area=page) => area.getByRole('button',{name,exact:true});
  const closeNote = async () => {await page.keyboard.press('Escape');await settings.waitFor({state:'hidden'});};
  const endpoint = async cmd => page.evaluate(async cmd=>{
    const res = await fetch('/api/dsh/lab-neighbor',{method:'POST',headers:{
      'content-type':'application/json','x-lab-neighbor':'1'},body:JSON.stringify(cmd)});
    return {status:res.status,data:await res.json()};
  },cmd);
  const persisted = async expected => {
    const value = await endpoint({op:'read'});
    assert.deepEqual(value,{status:200,data:{ok:true,result:expected}});
    return value.data.result;
  };
  const noteView = async (snapshot,target=snapshot.sessionId) => {
    await settings.waitFor();
    await settings.locator('[role=status]').filter({hasText:'修订 '+snapshot.revision}).waitFor();
    assert.equal(await input.inputValue(),snapshot.note);
    assert.equal(await settings.locator('[data-lab-neighbor-target]').getAttribute('data-lab-neighbor-target'),target||'');
    assert.equal(await settings.count(),1);
  };
  const saveNote = async snapshot => {
    await input.fill(snapshot.note);
    await button('保存笔记',settings).click();
    await settings.getByText('已保存 · 修订 '+snapshot.revision,{exact:true}).waitFor();
    await noteView(snapshot);
    await persisted(snapshot);
  };
  async function sessionMenu(row,lumina) {
    if (!(await row.isVisible())) {
      const workspace = page.locator('[data-row-key^="workspace:"]:visible')
        .filter({has:page.getByText('sociology',{exact:true})}).first();
      if ((await workspace.isVisible()) && (await workspace.getAttribute('aria-expanded'))==='false') {
        await workspace.click();
      }
    }
    await row.scrollIntoViewIfNeeded();
    await row.click({button:'right'});
    const action = page.getByRole('menuitem',{name:'用邻插件记笔记',exact:true});
    await action.waitFor();
    // DSH's open-in-app provider observes the asynchronously loaded application catalog and directory.
    await page.getByRole('menuitem').filter({hasText:'在应用中打开'}).waitFor();
    assert.equal(await action.count(),1);
    const names = (await page.getByRole('menuitem').allTextContents()).map(s=>s.trim());
    assert.ok(names.some(x=>x.includes('归档')),'DSH archive missing');
    assert.equal(names.filter(x=>x==='复制').length,+lumina);
    const baseline = report.stages[0].menus?.[0];
    if (baseline) {
      // Same row, same foreground status. Every original item must remain exactly once and in order.
      assert.deepEqual(names.filter(x=>baseline.includes(x)),baseline);
      if (!lumina) assert.deepEqual(names,baseline);
    }
    record.menus ??= [];
    record.menus.push(names);
    return action;
  }
  try {
    page.setDefaultTimeout(12500);
    await launchNote.waitFor({timeout:30000});
    const intro = page.getByText('预览版说明',{exact:true}).first();
    await page.addLocatorHandler(page.locator('.lumina-boot-skip:visible').first(),async()=>{await page.locator('.lumina-boot-skip:visible').first().click();});
    const end = Date.now()+30000, seed = path.join(box.lab,'seed.json');
    while (!fs.existsSync(seed) && Date.now()<end) await wait(100);
    assert.equal(read(seed).results.length,19);
    if (both) await launchManager.waitFor();
    // DSH can open first-run dialogs several seconds after rendering the sidebar.
    await intro.waitFor({timeout:13500}).catch(()=>{});
    if (await intro.isVisible()) {
      await button('继续').last().click();
      await intro.waitFor({state:'hidden'});
    }
    const gettingStarted = page.getByText('开始使用',{exact:true}).first();
    await gettingStarted.waitFor({timeout:6500}).catch(()=>{});
    if (await gettingStarted.isVisible()) {
      await button('关闭').last().click();
      await gettingStarted.waitFor({state:'hidden'});
    }
    await wait(600);
    assert.equal(await launchManager.count(),+both);
    assert.equal(await launchNote.count(),1);
    record.toolbar = await launchNote.evaluate(el=>[...el.parentElement.querySelectorAll('button')].map(b=>{
      const {x,y,width,height} = b.getBoundingClientRect();
      return {label:b.getAttribute('aria-label') || b.innerText,x,y,width,height,
        clickable:b.contains(document.elementFromPoint(x+width/2,y+height/2))};
    }));
    assert.ok(record.toolbar.some(b=>/新建?会话/.test(b.label)));
    assert.ok(record.toolbar.every(b=>b.clickable && b.width>0 && b.height>0));
    pass('Native and extension toolbar controls are visible and unobstructed');
    await launchNote.click();
    await noteView(before);
    record.before = await persisted(before);
    pass('Initial note read from real DSH owner and settings section');
    if (!both && before.revision===0) {
      await saveNote(after);
      const stale = await endpoint({op:'write',revision:0,note:'不应覆盖',sessionId:null});
      assert.equal(stale.status,409);
      await persisted(after);
      pass('Save persists and stale write returns 409 without overwrite');
    }
    await input.fill('未保存草稿');
    await button('重新读取',settings).click();
    await settings.getByText('已读取 · 修订 '+(both ? before : after).revision,{exact:true}).waitFor();
    await noteView(both ? before : after);
    await shot('settings');
    await closeNote();
    pass('Reload button restores persisted data and Escape closes native settings');
    const nativeRow = page.locator('[data-row-key="session:'+session(7)+'"]:visible').first();
    if (both) {
      const row = n=>page.locator('.lm-side [data-lm-session-id="'+session(n)+'"] .lm-side-open').first();
      await row(3).click();
      const foreground = page.getByText('访谈的开放编码怎么做？',{exact:false}).first();
      await foreground.waitFor();
      const action = await sessionMenu(row(7),true);
      await shot('enhanced-menu');
      await action.click();
      await noteView(before,session(7));
      await saveNote(after);
      await shot('saved');
      await closeNote();
      assert.ok(await foreground.isVisible());
      pass('Enhanced row menu retains native, neighbor and suite actions and targets non-current ID 7');
      await button('显示原生列表').first().click();
      await sessionMenu(nativeRow,true);
      await shot('native-menu');
      // Clipboard belongs to this new headless Chromium context, never the user's Desktop.
      await page.getByRole('menuitem',{name:'复制 Session ID',exact:true}).click();
      await page.waitForFunction(async id=>(await navigator.clipboard.readText())===id,session(7));
      assert.ok(await foreground.isVisible());
      pass('DSH native Copy Session ID copies the chosen row and preserves the foreground');
      await button('返回增强侧栏').first().click();
      await row(7).waitFor();
      await launchManager.click();
      const manager = page.locator('.lm-manager');
      await manager.locator('.lm-row').first().waitFor();
      await button('套件设置',manager).click();
      const preferences = page.locator('.lm-settings');
      await preferences.waitFor();
      const toggle = preferences.locator('[data-lm-feature="manager"] [role=switch]');
      for (const enabled of [false,true]) {
        await toggle.click();
        await preferences.locator('xpath=self::*[@aria-busy="false"]').waitFor();
        await launchManager.waitFor({state:enabled?'attached':'detached'});
        assert.equal(await launchNote.count(),1);
        await persisted(after);
      }
      await page.keyboard.press('Escape');
      await preferences.waitFor({state:'hidden'});
      await launchNote.click();await noteView(after);await closeNote();
      pass('Toggling suite launcher preserves neighbor settings, note and single launcher');
      for (const enabled of [false,true]) {
        await launchManager.click();
        await manager.locator('.lm-row').first().waitFor();
        await button('套件设置',manager).click();
        const control = preferences.locator('[data-lm-feature="contextMenu"] [role=switch]');
        await control.click();
        await preferences.locator('[data-lm-feature="contextMenu"] [aria-checked="'+enabled+'"]').waitFor();
        await preferences.locator('xpath=self::*[@aria-busy="false"]').waitFor();
        await page.keyboard.press('Escape');
        await preferences.waitFor({state:'hidden'});
        const noteMenu = await sessionMenu(row(7),enabled);
        if (!enabled) await shot('menu-suite-off');
        await noteMenu.click();
        await noteView(after,session(7));await closeNote();
        await persisted(after);
      }
      pass('Disabling and re-enabling suite menu preserves original menu order and neighbor action');
    } else {
      const action = await sessionMenu(nativeRow,false);
      await shot('native-menu');
      await action.click();await noteView(after,session(7));await closeNote();
      pass('Native menu and neighbor action work with no suite launcher or duplicate items');
    }
    await shot('sidebar');
    record.after = await persisted(after);
    assert.deepEqual(record.errors,[]);
    pass('Final readback identical and no uncaught page exceptions');
  } catch (error) {
    record.failure = redact(error.stack).slice(0,1600);
    await shot('failure').catch(()=>{});
    throw error;
  } finally {
    await run.finish();
    for(let n=0;n<50 && run.child.exitCode===null && run.child.signalCode===null;n++)await wait(100);
    record.stopped = run.child.exitCode!==null || run.child.signalCode!==null;
    save();
    assert.ok(record.stopped);
  }
}
try {
  const empty = {revision:0,note:'',sessionId:null};
  const first = {revision:1,note:note1,sessionId:null};
  const second = {revision:2,note:note2,sessionId:session(7)};
  await stage('01-alone',false,empty,first);
  await stage('02-both',true,first,second);
  await stage('03-alone',false,second,second);
  report.ok = true;
  console.log('PASS all Web stages',name);
} catch (error) {
  console.error(redact(error.stack).slice(0,1800));process.exitCode = 1;
} finally { save(); }
