// Real DSH React, theme and SettingsRoot CSS. Mock shell, cross-window subscription and transport.
// Actual registry and preset operations run in Node on isolated, in-memory state.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir,readFile} from 'node:fs/promises';
import {createRegistry} from '../suite/registry.js';
import {applyPreset,copyCustom,currentPresetState,deleteCustom,listPresets,renameCustom,saveCustomPreset,updateCustom} from '../suite/presets.js';
import {MODULE_IDS,SUITE_VERSION} from '../suite/model.js';

const modules = process.env.LM_DSH_MODULES;
if (!modules) throw new Error('Set LM_DSH_MODULES to the isolated DSH @deepseek-ai directory.');
const root = fileURLToPath(new URL('..',import.meta.url));
const {chromium} = createRequire(import.meta.url)('playwright');
const out = process.env.LM_UI_OUT;
if (out) await mkdir(out,{recursive:true});
let registry = createRegistry(), revision = 0, motion='auto';
applyPreset(registry,'full');
const changes=[], checks=[], errors=[];
const pass=name=>{checks.push(name);console.log('PASS',name);};
function snapshot() {
  return {revision,modules:registry.all(),definitions:registry.definitions,presets:listPresets(registry),
    active:currentPresetState(registry),motion};
}
function commit(input) {
  const {op,id,value,name}=input;
  assert.equal(input.revision,revision);
  switch (op) {
    case 'set': registry.set(id,value); break;
    case 'apply': applyPreset(registry,id); break;
    case 'save': saveCustomPreset(registry,name); break;
    case 'copy': copyCustom(registry,id,name); break;
    case 'update': updateCustom(registry,id); break;
    case 'rename': renameCustom(registry,id,name); break;
    case 'delete': deleteCustom(registry,id); break;
    case 'motion': assert.ok(['auto','reduced','off'].includes(value)); motion=value; break;
    default: throw new Error('Unknown operation '+op);
  }
  changes.push({...input});
  revision++;
  return snapshot();
}
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
try {
  const page = await browser.newPage({viewport:{width:1090,height:900},locale:'zh-CN'});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message);});
  await page.route('**/*',route=>route.abort());
  await page.exposeFunction('commitInMemory',commit);
  await page.setContent('<!doctype html><html><meta charset=utf-8><style>body{font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;color:var(--dsw-alias-label-primary);background:#e6e9ef;margin:0;--dsw-alias-settings-card-fill:transparent}*{box-sizing:border-box}body[data-ds-dark-theme]{background:#101219}main{padding:10px;color:inherit}nav button{background:transparent;border:none;font:inherit;color:inherit}</style><body><main>DSH 设置 · 合成组件测试<textarea>外部会话草稿</textarea></main><div class=overlay><div class=mask></div><div class=panel role=dialog aria-label=设置><div class=navTitle>设置</div><nav class=nav><div class=navList><button class=navCell>常规</button><button class="navCell active">流眄</button></div></nav><div class=header>×</div><div class=options><div data-slot="settings.section"><div id=section></div></div></div></div></div></body></html>');
  await page.addStyleTag({path:join(modules,'dsh-client-ui-theme','src','styles','design-platform.css')});
  const css=await readFile(join(modules,'dsh-client-ui-settings-general','src','client','SettingsRoot.module.css'),'utf8');
  await page.addStyleTag({content:css.replaceAll(":global(html:not([data-windows-titlebar]):not([data-platform='darwin']))","html:not([data-windows-titlebar]):not([data-platform='darwin'])")});
  await page.addStyleTag({path:join(root,'assets','skin.css')});
  await page.addStyleTag({path:join(root,'assets','suite-settings.css')});
  await page.addScriptTag({path:join(root,'lib','suite-settings.js')});
  await page.evaluate(()=>{
    const modules = new Map(),cache = new Map();
    const resolve=(key,base)=>{
      if(key.startsWith('./')) key=base+'/'+key.slice(2);
      if(cache.has(key))return cache.get(key);
      const mod=modules.get(key);
      if(!mod)throw new Error('Missing React module '+key);
      const value=mod.factory(path=>resolve(path,mod.id));
      cache.set(key,value);
      return value;
    };
    window.readModule=resolve;
    window.__ModuleLoader__={load(mod){
      modules.set(mod.id+(mod.chunk?'/'+mod.chunk:''),mod);
      for(const [id,factory] of Object.entries(mod.provides || {}))modules.set(id,{id:mod.id,factory});
    }};
  });
  for(const file of ['rolldown-runtime','react','react-jsx-runtime','react-dom','react-dom-client']) {
    await page.addScriptTag({path:join(modules,'dsh-client-ui-react','lib','client.'+file+'.js')});
  }
  await page.addScriptTag({path:join(modules,'dsh-client-ui-react','lib','client.js')});
  await page.evaluate(()=>{
    const React=readModule('react'), renderer=readModule('react-dom/client');
    const subs=window.subs=new Set(),calls=window.calls=[];
    window.publish=s=>{
      window.current=s;
      document.body.toggleAttribute('data-dsh-lumina-amber',!!s?.modules?.appearance);
      if(s?.modules?.appearance) document.body.dataset.luminaTheme=document.body.hasAttribute('data-ds-dark-theme')?'dark':'light';
      else delete document.body.dataset.luminaTheme;
      for(const fn of subs)fn();
    };
    const api=window.api={React,
      getSettings:()=>window.current ? structuredClone(window.current) : null,
      subscribeSettings(fn){subs.add(fn);return()=>subs.delete(fn);},
      async changeSettings(payload){
        if(window.reject)throw new Error('本轮写入失败，保留原有设置。');
        if(window.hold)await new Promise(done=>window.resume=done);
        const next=await window.commitInMemory(payload);
        window.publish(next);
        return next;
      },
      enabled:key=>!!window.current?.modules[key],
      openManager(){calls.push('manager');},openLegacy(){calls.push('legacy');},
      openAppearance(){calls.push('appearance');},
      action(key,ids){calls.push([key,ids]);},report(message){calls.push(['error',message]);},
    };
    const Settings=createLuminaSettings(api);
    let root;
    window.mount=feature=>{
      root=renderer.createRoot(document.querySelector('#section'));
      root.render(React.createElement(Settings,{feature,close:()=>calls.push('close')}));
    };
    window.unmount=()=>root.unmount();
    window.mount();
  });
  const publish=async(s=snapshot())=>page.evaluate(state=>window.publish(state),s);
  const external=async patch=>publish(commit({...patch,revision}));
  const button=label=>page.getByRole('button',{name:label,exact:true});
  const toggle=id=>page.locator('[data-lm-feature="'+id+'"] [role=switch]');
  const select=page.getByRole('combobox',{name:'选择功能预设'});
  const input=page.getByRole('textbox',{name:'预设名称'});
  const shot=async name=>{if(out)await page.screenshot({path:join(out,'synthetic-settings-'+name+'.png')});};
  const idle=async()=>{await page.locator('.lm-settings[aria-busy=false]').waitFor();};
  const click=async target=>{await target.click();await idle();};
  const apply=async id=>{await select.selectOption(id);await click(button('应用预设'));};
  const applied=async()=>assert.deepEqual(
    await page.getByRole('switch').evaluateAll(items=>items.map(el=>el.getAttribute('aria-checked')==='true')),
    MODULE_IDS.map(key=>registry.get(key)));
  await page.getByRole('status').waitFor();
  await publish();
  await idle();
  await applied();
  assert.equal(await page.evaluate(()=>subs.size),1);
  assert.equal(await select.locator('option').count(),4);
  assert.equal(await button('删除预设').count(),0);
  assert.equal(await button('更新预设').count(),0);
  assert.equal(await button('改名').count(),0);
  assert.equal(await button('应用预设').isDisabled(),true);
  await select.selectOption('lightweight');
  assert.match(await page.locator('.lm-set-diff').innerText(),/将关闭/);
  assert.match(await page.locator('.lm-set-diff').innerText(),/Git 工作树/);
  assert.equal(changes.length,0);
  await shot('preview');
  await click(button('应用预设'));
  await applied();
  assert.equal(snapshot().active.presetId,'lightweight');
  assert.equal(await page.locator('body[data-dsh-lumina-amber]').count(),0);
  await click(button('全局外观设置'));await click(button('会话工具'));await click(button('打开会话管理器'));
  assert.deepEqual(await page.evaluate(()=>calls.slice(-6)),['close','appearance','close','legacy','close','manager']);
  pass('loading, read-only built-ins, preview before apply, skin-off, global appearance, legacy tools and manager routes');
  await toggle('sidebar').focus();await page.keyboard.press('Space');await idle();
  assert.equal(registry.get('sidebar'),true);
  assert.equal(snapshot().active.modified,true);
  assert.equal(await page.getByText('已修改',{exact:true}).count(),1);
  await click(toggle('multiWindow'));await click(toggle('contextMenu'));
  assert.equal(registry.get('multiWindow'),true);
  assert.equal(registry.get('contextMenu'),false);
  assert.equal(await button('启用右键增强').count(),0);
  await click(toggle('contextMenu'));
  assert.equal(registry.get('contextMenu'),true);
  await click(button('另存当前开关'));
  await input.fill('完整流眄');
  assert.ok(await button('保存预设').isDisabled());
  await input.fill('  我的管理组合  ');
  await external({op:'set',id:'worktree',value:true});
  assert.equal(await input.inputValue(),'  我的管理组合  ');
  await page.getByText(/编辑期间开关有变化/).waitFor();
  await input.press('Enter');await idle();
  assert.equal(await select.inputValue(),'custom-1');
  assert.equal(registry.getCustomPreset('custom-1').name,'我的管理组合');
  assert.equal(registry.getCustomPreset('custom-1').switches.worktree,true);
  assert.equal(snapshot().active.presetId,'lightweight');
  await click(button('应用预设'));
  assert.equal(snapshot().active.modified,false);
  pass('keyboard switch, dependencies, draft preserved across external switches, duplicate prevention, save and apply');
  await click(button('改名'));await input.fill('保留输入候选');
  await external({op:'rename',id:'custom-1',name:'外窗修改'});
  await page.getByText(/其他窗口改动或删除/).waitFor();
  assert.equal(await input.inputValue(),'保留输入候选');
  assert.ok(await button('确认改名').isDisabled());
  await input.press('Escape');
  await input.waitFor({state:'detached'});
  await click(button('改名'));await input.fill('研究项目');
  await click(button('确认改名'));
  assert.equal(snapshot().active.name,'研究项目');
  await click(toggle('mascot'));
  const afterToggle=registry.all();
  assert.equal(snapshot().active.modified,true);
  await click(button('更新预设'));
  assert.notDeepEqual(registry.getCustomPreset('custom-1').switches,afterToggle);
  await click(button('确认更新'));
  assert.deepEqual(registry.getCustomPreset('custom-1').switches,afterToggle);
  assert.equal(snapshot().active.modified,false);
  await select.selectOption('skinOnly');
  await click(button('复制预设'));
  await click(button('保存副本'));
  assert.equal(registry.getCustomPreset('custom-2').name,'仅皮肤（副本）');
  assert.equal(registry.getCustomPreset('custom-2').switches.manager,false);
  assert.equal(registry.get('manager'),true);
  pass('external rename prevents stale edit, Escape, confirmed update, modified baseline, copy from built-in');

  await page.evaluate(()=>unmount());
  assert.equal(await page.evaluate(()=>subs.size),0);
  const saved=JSON.parse(JSON.stringify(registry.serialize()));
  registry=createRegistry();registry.restore(saved);revision++;
  await publish();
  await page.evaluate(()=>{document.body.setAttribute('data-ds-dark-theme','');mount('worktree');});
  await idle();
  await page.waitForFunction(()=>document.activeElement?.closest('[data-lm-feature]')?.dataset.lmFeature==='worktree');
  await applied();
  assert.equal(await select.locator('option').count(),6);
  assert.equal(await select.inputValue(),'custom-1');
  await click(button('管理工作树'));
  assert.deepEqual(await page.evaluate(()=>calls.slice(-2)),['close',['worktrees',[]]]);
  await click(page.getByText('减弱',{exact:true}));
  assert.equal(motion,'reduced');
  await page.getByRole('radio',{name:'减弱'}).focus();
  await page.keyboard.press('ArrowRight');await idle();
  assert.equal(motion,'off');
  await shot('dark');
  await click(button('删除预设'));
  assert.equal(await button('取消').evaluate(el=>el===document.activeElement),true);
  await click(button('取消'));
  assert.equal(registry.getCustomPreset('custom-1').name,'研究项目');
  const before=registry.all();
  await click(button('删除预设'));await click(button('确认删除'));
  assert.equal(registry.getCustomPreset('custom-1'),null);
  assert.equal(snapshot().active.presetId,null);
  assert.deepEqual(registry.all(),before);
  await apply('full');assert.equal(motion,'off');
  await page.locator('.options').evaluate(el=>el.scrollTop=0);
  await shot('skin-dark');
  await click(page.getByText('跟随系统',{exact:true}));
  assert.equal(motion,'auto');
  pass('serialized registry restore, deep-link focus, motion keys and preset isolation, cancel and delete active preset');
  for(const id of MODULE_IDS){await click(toggle(id));await applied();}
  assert.ok(Object.values(registry.all()).every(value=>!value));
  await page.evaluate(()=>document.body.removeAttribute('data-ds-dark-theme'));
  await page.setViewportSize({width:358,height:704});
  const fits=async()=>assert.ok(await page.locator('.options').evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight>el.clientHeight));
  await fits();
  await click(button('另存当前开关'));await input.fill('超长输入用于验证窄屏布局'.repeat(8));
  await fits();await shot('narrow');await click(button('取消'));
  await page.setViewportSize({width:1090,height:900});
  for(const id of MODULE_IDS){await click(toggle(id));await applied();}
  assert.ok(Object.values(registry.all()).every(Boolean));
  assert.equal(await page.evaluate(()=>subs.size),1);
  pass('all modules off and back on, single listener, scrolling and 358px layout');
  await page.evaluate(()=>window.reject=true);
  await click(toggle('appearance'));
  await page.getByRole('alert').filter({hasText:'本轮写入失败'}).waitFor();
  assert.equal(registry.get('appearance'),true);
  await applied();
  await page.evaluate(()=>{window.reject=false;window.hold=true;});
  const start=changes.length;
  await page.evaluate(()=>{const el=document.querySelector('[data-lm-feature=manager] [role=switch]');el.click();el.click();});
  await page.locator('.lm-settings[aria-busy=true]').waitFor();
  assert.equal(await toggle('manager').getAttribute('aria-checked'),'true');
  await page.evaluate(()=>{window.hold=false;window.resume();});
  await idle();
  assert.equal(changes.length,start+1);assert.equal(registry.get('manager'),false);
  await click(toggle('manager'));await applied();
  pass('failed write keeps prior state, repeat protection during in-flight write, recovery');
  const latest = commit({op:'set',id:'sidebar',value:false,revision});
  const expected = changes.length;
  await page.evaluate(data=>{window.current=data;},latest);
  await click(toggle('contextMenu'));
  await page.getByRole('alert').filter({hasText:'其他窗口更新'}).waitFor();
  assert.equal(changes.length,expected);
  assert.ok(registry.get('contextMenu'));
  await applied();
  await click(toggle('sidebar'));
  await page.evaluate(()=>{window.hold=true;window.resume=null;});
  await toggle('manager').click();
  await page.waitForFunction(()=>!!window.resume);
  await page.evaluate(()=>{unmount();window.hold=false;window.resume();});
  assert.equal(await page.evaluate(()=>subs.size),0);
  await page.waitForFunction(()=>window.current.modules.manager===false);
  await page.evaluate(()=>mount());await idle();await applied();
  await click(toggle('manager'));
  pass('stale revision rejected before commit and late completion after unmount harmless');
  for(let n=0;n<15;n++){
    await page.evaluate(()=>unmount());assert.equal(await page.evaluate(()=>subs.size),0);
    await page.evaluate(()=>mount());await idle();await page.waitForFunction(()=>subs.size===1);
  }
  assert.equal(await page.locator('textarea').inputValue(),'外部会话草稿');
  assert.equal(await page.getByRole('switch').count(),7);
  await page.evaluate(()=>unmount());assert.equal(await page.evaluate(()=>subs.size),0);
  assert.deepEqual(errors,[]);
  pass('15 remount cycles, external draft unchanged, zero listeners at disposal and zero page errors');
  await page.evaluate(version=>{
    window.luminaSuiteVersion=version;
    const st={current:version,source:'github',mode:'check',revision:0};
    window.updateCalls=[];
    window.api.updates=async args=>{
      window.updateCalls.push(args);
      if(args.action==='check')Object.assign(st,{candidate:{version:'0.0.2-beta',commit:'b'.repeat(40)},checkedAt:Date.now(),message:'有可用的兼容版本。'});
      if(args.action==='set')Object.assign(st,{mode:args.mode,revision:1});
      if(args.action==='install')Object.assign(st,{candidate:null,restart:true,message:'已安装，请重启 DSH。'});
      return structuredClone(st);
    };
    mount();
  },SUITE_VERSION);
  await button('仅检查').waitFor();
  await click(button('检查更新'));
  await button('安装更新').waitFor();
  await click(button('自动安装'));
  await click(button('取消'));
  assert.deepEqual(await page.evaluate(()=>updateCalls.map(a=>a.action)),['status','check']);
  await click(button('自动安装'));
  await click(button('允许自动安装'));
  await page.locator('.lm-release button[aria-pressed=true]').filter({hasText:'自动安装'}).waitFor();
  await click(button('安装更新'));
  await shot('update-approval');
  await click(button('确认更新'));
  await page.locator('.lm-release').getByText('已安装，请重启 DSH。').waitFor();
  assert.deepEqual(await page.evaluate(()=>updateCalls.at(-1)),{action:'install',version:'0.0.2-beta',commit:'b'.repeat(40),confirmed:true});
  assert.ok(await button('检查更新').isDisabled());
  assert.deepEqual(errors,[]);
  pass('update panel checks, opt-in, cancel, exact confirmation and restart message');
  await page.evaluate(state=>{
    unmount();
    window.updateCalls=[];
    window.api.updates=async ({action})=>{
      window.updateCalls.push(action);
      return {current:luminaSuiteVersion,mode:'off',source:'local',revision:0,
        message:action==='check'?'已检查可用版本。':''};
    };
    let first=true;
    window.api.retrySettings=async()=>{
      if(first){first=false;throw Error('暂时仍无法读取。');}
      publish(state);
    };
    publish({error:'无法读取流眄设置。',revision:-1,modules:{},definitions:[],presets:[],active:{},motion:'auto'});
    mount();
  },snapshot());
  await page.getByText('无法读取流眄设置。',{exact:true}).waitFor();
  assert.equal(await page.getByRole('switch').count(),0);
  await click(button('检查更新'));
  await page.getByText('已检查可用版本。',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>updateCalls),['status','check']);
  await click(button('重新读取设置'));
  await page.getByText('暂时仍无法读取。',{exact:true}).waitFor();
  await shot('preset-unavailable');
  await click(button('重新读取设置'));
  await select.waitFor();await applied();
  await page.evaluate(()=>unmount());
  assert.equal(await page.evaluate(()=>subs.size),0);
  assert.deepEqual(errors,[]);
  pass('unreadable startup preferences keep update checks available and can be retried without changing switches');
  console.log(JSON.stringify({checks:checks.length,changes:changes.length,errors,scope:'DSH React + settings/theme CSS + suite registry, synthetic shell, transport and storage'}));
} finally { await browser.close(); }
