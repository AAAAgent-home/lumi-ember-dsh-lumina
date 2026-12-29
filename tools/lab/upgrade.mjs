// Real Desktop reload with synthetic preferences written in the old v1/v2 schemas.
// Never loads a version-exempt skin or writes to a real user profile.
import {root,pkg,setup} from './environment.mjs';
import {launch,wait} from './launch.mjs';
import {join} from 'node:path';
import {statSync,readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync,appendFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const [kind,name,phase]=process.argv.slice(2);
assert.equal(kind,'desktop');
assert.match(name,/^legacy-[a-z0-9-]+$/);
assert.ok(['prepare','before','after','removed'].includes(phase));
const legacy='@local/dsh-client-ui-skin-lumina-amber';
const options={preserveProfile:true,plugin:false,fixtures:false,ownedTemp:process.argv.includes('--owned-temp')};
const box=setup(name,kind,root,options);
const directory=join(root,'evidence/ASTRA/MAIN/upgrade-'+name);
mkdirSync(directory,{recursive:true});
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const manifest=()=>json(join(box.profile,'package.json'));
const initial=manifest();
assert.equal(initial.dsh.profile.bundles.includes(pkg.name),phase==='after');
const old=initial.dsh.profile.bundles.includes(legacy);
const patch=join(box.profile,'cordis.patch.yml');
const saved=join(directory,'original.json');
const want={
  'lumina:standalone:v1':{enabled:false,values:{outfit:'field',theme:'dark',mascotSize:160,sceneStrength:51,sceneChoice:'circuit',audio:false}},
  'lumina:session-appearance:v2':{'session-10000000-0000-4000-8000-000000000007':{outfit:'everyday',sceneChoice:'wide'}},
  'lumina:model-visuals:v1':{'["lumina-lab-model","offline"]':'normal'},
};
if(phase==='prepare'){
  assert.equal(realpathSync.native(patch),patch);
  assert.ok(!existsSync(saved));
  // Only model the ordinary disable switch in the self-created fixture.
  if(old){
    assert.equal(json(join(box.profile,'node_modules',legacy,'package.json')).version,'0.8.0-dev.2');
    assert.doesNotMatch(readFileSync(patch,'utf8'),/ui-skin-lumina-amber/);
    appendFileSync(patch,'\n- id: ui-skin-lumina-amber\n  disabled: true\n');
  }
  if(!old&&initial.dependencies?.['@local/lumina-synthetic-lab']){
    const proof=join(root,'evidence/ASTRA/MAIN/bundle-'+name);
    const report=readFileSync(join(proof,'seed-failure.log'),'utf8');
    assert.match(report,/installation rejected.*0\.8\.0-dev\.2/i);
    assert.match(report,/restored package\.json/i);
    const id='@local/lumina-synthetic-lab';
    const tgz=realpathSync.native(join(box.lab,'local-lumina-synthetic-lab-1.0.0.tgz'));
    assert.equal(initial.dependencies[id].replaceAll('\\','/'),'file:'+tgz.replaceAll('\\','/'));
    const digest=createHash('sha256').update(readFileSync(tgz)).digest('hex');
    writeFileSync(join(proof,'seed.json'),JSON.stringify([{id,digest,status:0}]),{flag:'wx'});
  }
  writeFileSync(saved,JSON.stringify({old,bundles:initial.dsh.profile.bundles,legacyEntry:initial.dependencies[legacy]||null}));
  console.log('PASS isolated profile ready',old);
  process.exit(0);
}
const original=json(saved);
assert.equal(original.old,old);
assert.equal(initial.dependencies[legacy]||null,original.legacyEntry);
assert.deepEqual(initial.dsh.profile.bundles.filter(n=>n!==pkg.name),original.bundles);
if(old)assert.match(readFileSync(patch,'utf8'),/ui-skin-lumina-amber\r?\n\s+disabled:\s+true/);
const started=Date.now();
const session=await launch({kind,name,options});
const {page}=session;
const result={phase,old,checks:[],notes:[]};
const check=text=>{result.checks.push(text);console.log('PASS',text);};
page.on('pageerror',e=>result.notes.push(e.message.slice(0,140)));
const shot=async label=>page.screenshot({path:join(directory,phase+'-'+label+'.png'),scale:'css'});
try{
  page.setDefaultTimeout(14000);
  await page.getByText('工作区',{exact:true}).first().waitFor({timeout:75000});
  const first=page.getByText('预览版说明',{exact:true}).first();
  await page.addLocatorHandler(first,async()=>{await page.getByRole('button',{name:'继续',exact:true}).last().click();});
  await page.addLocatorHandler(page.getByText('开始使用',{exact:true}).first(),async()=>{await page.getByRole('button',{name:'关闭',exact:true}).last().click();});
  // DSH starts with project folders collapsed. Do not require a session title to be visible.
  const seed=join(box.lab,'seed.json'),live=join(box.lab,'model-state.json');
  const end=Date.now()+150000;
  for(;;){
    try{
      if(statSync(live).mtimeMs>=started-1000&&json(live).phase==='ready'&&json(seed).results.length===19)break;
    }catch{}
    if(Date.now()>end)throw Error('Synthetic model or fixture did not reach ready');
    await wait(250);
  }
  if(phase==='after')await page.locator('[data-lm-launch]').first().waitFor({timeout:140000});
  if(await first.isVisible())await page.getByRole('button',{name:'继续',exact:true}).last().click();
  if(await page.getByText('开始使用',{exact:true}).first().isVisible())await page.getByRole('button',{name:'关闭',exact:true}).last().click();
  await wait(900);
  const count=await page.locator('[data-lm-launch]').count();
  assert.equal(count,phase==='after'?1:0);
  if(phase==='before'){
    await page.evaluate(map=>{for(const [k,v] of Object.entries(map))localStorage.setItem(k,JSON.stringify(v));},want);
    check('created old preference values in disposable Desktop only');
  }
  const actual=await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,JSON.parse(localStorage.getItem(k))])),Object.keys(want));
  for(const [key,values] of Object.entries(want)){
    if(key==='lumina:standalone:v1'){
      assert.equal(actual[key]?.enabled,false);
      for(const [k,v] of Object.entries(values.values))assert.equal(actual[key].values[k],v);
    }else assert.deepEqual(actual[key],values);
  }
  check('global, per-session and model visual choices preserved');
  assert.equal(await page.locator('body[data-dsh-lumina-amber]').count(),0);
  await shot('home');
  if(phase==='after'){
    const trigger=page.locator('[data-lm-launch]').first();
    await trigger.click();
    const manager=page.locator('.lm-manager');
    await manager.locator('.lm-row').first().waitFor();
    await shot('manager');
    await manager.getByRole('button',{name:'套件设置'}).click();
    const settings=page.locator('.lm-settings').first();await settings.waitFor();
    const switches=await settings.getByRole('switch').evaluateAll(nodes=>nodes.map(x=>[x.getAttribute('aria-label'),x.getAttribute('aria-checked')]));
    assert.equal(switches.length,7);
    assert.equal(switches[0][1],'false');
    result.switches=switches;
    await shot('settings');
    check('single active manager with old skin disabled and saved choice reflected in DSH settings');
  }
  assert.deepEqual(result.notes,[]);
  check('profile order and old plugin reference unchanged');
} catch(error) {
  await shot('failure').catch(()=>{});result.notes.push(error.message.slice(0,290));process.exitCode=1;console.log('FAILED',result.notes);
} finally {
  await session.finish();
  writeFileSync(join(directory,phase+'.json'),JSON.stringify(result,null,2));
}
