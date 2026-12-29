// Browser contract suite using the installed DSH UI React, primitives and context menu bundles.
// LM_DSH_MODULES must point explicitly to the isolated node_modules/@deepseek-ai copy.
// Only the store, Cordis composition, synthetic rows and action endpoints are supplied here.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {buildCopyVariants} from '../suite/copy.js';
import {MODULE_IDS} from '../suite/model.js';

const modules = process.env.LM_DSH_MODULES;
if (!modules) throw new Error('Set LM_DSH_MODULES to the isolated DSH @deepseek-ai directory.');
const root = fileURLToPath(new URL('..', import.meta.url));
const {chromium} = createRequire(import.meta.url)('playwright');
const out = process.env.LM_UI_OUT;
if (out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
const checks = [], errors = [];
function pass(line) {checks.push(line);console.log('PASS',line);}
try {
  const page = await browser.newPage({viewport:{width:1024,height:760}, locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e => {errors.push(String(e));console.error('BROWSER',e.message);});
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><meta charset=utf-8><style>body{font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;margin:0;display:flex;--dsw-elevation-prominent:0 12px 32px #11121f33;--dsw-radius-sm:6px;--dsw-radius-md:8px;--dsw-alias-interactive-bg-hover:#89502718;--dsw-alias-menu-icon:var(--lumina-ink);--dsw-alias-state-error-primary:var(--lumina-danger)}aside{padding:20px;width:250px;background:#edf3f6;min-height:100vh}aside div,aside button{padding:8px;display:block}aside button{margin-top:6px}main{padding:36px}button{cursor:pointer}body[data-lumina-theme=dark] aside{background:#191b29}</style><body data-dsh-lumina-amber data-lumina-theme=light><aside><h3>合成会话列表</h3><div id="native" tabindex="0">原生行 · 访谈复核</div><button id="more">原生省略号</button><button id="header">标题省略号</button><div tabindex="0" id="suite">增强行 · 资料整理</div><button id="suite-more">增强省略号</button></aside><main><h2>前台会话 · 调研计划</h2><p>DSH 原生菜单组件 · 合成动作测试</p><textarea>保留的输入草稿</textarea></main><div id="overlay"></div></body>');
  await page.addStyleTag({path:join(root,'assets','skin.css')});
  await page.addScriptTag({path:join(root,'lib','suite-menu.js')});
  await page.evaluate(() => {
    const modules = new Map(), cache = new Map();
    const resolve=(key,base) => {
      if (key.startsWith('./')) key = base+'/'+key.slice(2);
      if (key.startsWith('@deepseek-ai/') && key.endsWith('/client')) key = key.slice(0,-7);
      if (cache.has(key)) return cache.get(key);
      const mod = modules.get(key);
      if (!mod) throw new Error('Missing UI module '+key);
      const value = mod.factory(path=>resolve(path,mod.id));
      cache.set(key,value);
      return value;
    };
    window.readModule=resolve;
    window.__ModuleLoader__ = {load(mod){
      modules.set(mod.id + (mod.chunk ? '/'+mod.chunk:''),mod);
      for(const [id,factory] of Object.entries(mod.provides || {})) modules.set(id,{id:mod.id,factory});
      if (mod.meta) for(const [id,sheet] of Object.entries(mod.meta().stylesheets || {})){
        if (!/\/(Menu|Toast|Button)/.test(id)) continue;
        const tag=document.createElement('style');
        tag.textContent=sheet.text({});
        document.head.append(tag);
      }
    }};
    function createSnapshotStore(value) {
      const observers=new Set();
      return {getSnapshot:()=>value,subscribe:fn=>{observers.add(fn);return()=>observers.delete(fn);},
        set(next){ value=next; for(const cb of observers)cb(); }};
    }
    function defineStore(spec) {
      return {create(){
        const store=createSnapshotStore(spec.init());
        const actions=Object.fromEntries(Object.entries(spec.actions).map(([key,fn])=>[key,(...args)=>{
          const draft={...store.getSnapshot()};
          fn(draft,...args);store.set(draft);
        }]));
        return {...store,actions};
      }};
    }
    cache.set('@deepseek-ai/dsh-client-store',{createSnapshotStore,defineStore});
  });
  for (const [kind,file] of [
    ...['rolldown-runtime','react','react-jsx-runtime','react-dom','react-dom-client'].map(stem=>['react','client.'+stem+'.js']),
    ['react','client.js'],['primitives','client.js'],['context-menu','client.js'],
  ]) await page.addScriptTag({path:join(modules,'dsh-client-ui-'+kind,'lib',file)});
  await page.evaluate(moduleIds => {
    const React=readModule('react'), h=React.createElement;
    const renderer=readModule('react-dom/client');
    const ctx=window.ctx={get(name){return this[name];},provide(key,value){this[key]=value;},
      locale:{register:()=>()=>{},bind:()=>name=>name},shortcuts:{catalog:{getSnapshot:()=>[]}},
      effect(fn){const end=fn();cleanup.push(end);return end;},
      slots:{
        registerFactory(){},
        provideRoot({props}){ctx.bindings=props.useContextMenu();},
        inject(name,register){const effect=register();if(typeof effect==='function')return effect;
          const callbacks=[...effect];return()=>callbacks.reverse().forEach(fn=>fn());},
        register(spec,fn){
          if(spec.name==='shell.overlay'){ctx.spec=spec;ctx.Overlay=fn;return()=>{};}
          if(spec.name!=='contextMenu.icon')throw new Error('Unexpected slot');
          if(icons.has(spec.key))throw new Error('Duplicate icon '+spec.key);
          icons.set(spec.key,fn);return()=>icons.delete(spec.key);
        },
      }};
    const cleanup=[], icons=window.icons=new Map();
    const calls=window.calls=[];
    const enabled=window.switches=Object.fromEntries(moduleIds.map(key=>[key,true]));
    const api=window.api={
      React,enabled:key=>enabled[key],
      async action(name,ids,opts){calls.push(['action',name,ids,opts]);if(window.reject)throw new Error('读取被拒绝');},
      async openManager(opts){calls.push(['manager',opts]);},
      async openSettings(opts){calls.push(['settings',opts]);},
      report(msg){calls.push(['report',msg]);},
    };
    readModule('@deepseek-ai/dsh-client-ui-context-menu').apply(ctx,{resolutionTimeoutMs:{get:()=>1000}});
    const menus=window.menus=ctx.contextMenus;
    const store=ctx.spec.store.create();
    const inject=ctx.spec.inject();
    const renderSlot=(name,props,options)=>{
      const Icon=icons.get(options?.entryKey);
      return Icon?h(Icon,props):null;
    };
    const root=renderer.createRoot(document.querySelector('#overlay'));
    const useStore=selector=>selector(React.useSyncExternalStore(store.subscribe,store.getSnapshot));
    root.render(h(ctx.Overlay,{...inject,useStore,actions:store.actions,renderSlot,useCatalog:()=>[],t:key=>key}));
    const native=window.native={kind:'session',value:{sessionId:'not-current',displayTitle:'访谈复核'}};
    const front={kind:'sessionHeader',value:{sessionId:'foreground'}};
    const row={id:'suite-other',title:'资料整理'};
    const keep = [];
    for(const target of ['session','sessionHeader'])keep.push(menus.register({id:'native',target,order:100,
      resolve:({sessionId})=>[{id:'pin',label:'原生置顶',run:()=>{calls.push(['pin',sessionId]);}},
        {id:'archive',label:'原生归档',afterContent:true,run:()=>{calls.push(['archive',sessionId]);}}]}));
    const suite=window.suite=createLuminaMenu(ctx,api);
    const binding=ctx.bindings.getTriggerProps(native);
    document.querySelector('#native').addEventListener('contextmenu',binding.onContextMenu);
    document.querySelector('#more').onclick=()=>menus.open(native,{x:214,y:112});
    document.querySelector('#header').onclick=()=>menus.open(front,{x:214,y:158});
    document.querySelector('#suite').oncontextmenu=e=>window.suite.context(e,row);
    document.querySelector('#suite-more').onclick=e=>window.suite.context(e,row);
    window.stopTest=()=>{window.suite.dispose();keep.forEach(fn=>fn());cleanup.reverse().forEach(fn=>fn?.());root.unmount();};
  },MODULE_IDS);
  const shot=async name=>{if(out)await page.screenshot({path:join(out,'synthetic-menu-'+name+'.png')});};
  const item = name=>page.getByRole('menuitem',{name,exact:true});
  const last = ()=>page.evaluate(()=>calls.at(-1));
  const dismiss=async()=>{await page.evaluate(()=>menus.close());await page.locator('[data-context-menu]').waitFor({state:'detached'});};
  const open=async (id,which='left')=>{
    await page.locator('#'+id).click({button:which});
    await item('原生置顶').waitFor();
  };
  await open('native','right');
  assert.equal(await item('原生归档').count(),1);
  assert.equal(await page.locator('[data-lm-menu-icon]').count(),8);
  await item('复制').click();
  await item('复制标题').waitFor();
  await shot('copy');
  await item('复制全部用户提问').click();
  assert.deepEqual(await last(),['action','copy',['not-current'],{variant:'allUserQuestions',displayTitle:'访谈复核'}]);
  await dismiss();
  pass('official menu React renderer, captured non-current native row, nested copy and preserved actions');
  await open('more');await item('分叉选项').click();await item('分叉到新 Git 工作树').waitFor();
  await page.evaluate(()=>document.body.dataset.luminaTheme='dark');
  await shot('fork');
  await item('分叉到新 Git 工作树').click();
  assert.deepEqual(await last(),['action','fork',['not-current'],{destination:'worktree',displayTitle:'访谈复核'}]);
  await dismiss();
  await open('header');await item('在管理器中查看').click();
  assert.deepEqual(await last(),['manager',{sessionId:'foreground'}]);await dismiss();
  pass('native ellipsis, fork submenu worktree intent, header target');
  await open('suite','right');await item('原生置顶').click();
  assert.deepEqual(await last(),['pin','suite-other']);await dismiss();
  await open('suite-more');await item('永久删除…').click();
  assert.deepEqual(await last(),['action','delete',['suite-other'],{displayTitle:'资料整理'}]);await dismiss();
  pass('enhanced row and ellipsis share native actions and only issue a delete request');
  const details=await page.evaluate(async ()=>{
    const click=async key=>{
      const o=menus.resolve(native);await o.ready;
      const root=o.source.getSnapshot();
      const selected=root.flatMap(action=>[action,...(action.children || [])]).find(a=>a.id==='lumina.suite/'+key);
      if(!selected)throw new Error('Missing action '+key);
      o.select(selected.id);o.select(selected.id);o.dispose();
      await Promise.resolve();
    };
    const occurrence=menus.resolve(native);await occurrence.ready;
    const views=occurrence.source.getSnapshot();
    const copy=views.find(x=>x.id==='lumina.suite/copy');
    const fork=views.find(x=>x.id==='lumina.suite/fork');
    const variants=copy.children.map(c=>c.id.split('/').at(-1));
    occurrence.dispose();
    const at=calls.length;
    for(const v of variants)await click('copy/'+v);
    for(const f of fork.children)await click('fork/'+f.id.split('/').at(-1));
    for(const action of ['move','section','tags','window'])await click(action);
    return {variants,dispatch:calls.slice(at)};
  });
  assert.deepEqual(details.variants,Object.keys(buildCopyVariants({id:'synthetic'},[])));
  assert.equal(details.dispatch.length,17);
  assert.deepEqual(details.dispatch.slice(0,8).map(c=>c[3].variant),details.variants);
  assert.ok(details.dispatch.every(c=>c[2][0]==='not-current'));
  assert.equal(details.dispatch[11][3].chooseMessage,true);assert.equal(details.dispatch[12][3].newWindow,true);
  pass('8 exact suite/copy.js variants, 5 fork choices, 4 other actions, idempotent selection');
  await page.evaluate(()=>{switches.worktree=false;switches.multiWindow=false;switches.manager=false;});
  await open('more');await item('分叉选项').click();
  await item('去设置启用 Git 工作树').waitFor();
  await page.evaluate(()=>{switches.worktree=true;});
  await item('去设置启用 Git 工作树').click();
  assert.deepEqual(await last(),['settings',{feature:'worktree'}]);await dismiss();
  await open('more');await item('去设置启用多窗口').click();
  assert.deepEqual(await last(),['settings',{feature:'multiWindow'}]);await dismiss();
  await open('more');await item('去设置启用会话管理器').click();
  assert.deepEqual(await last(),['settings',{feature:'manager'}]);await dismiss();
  await page.evaluate(()=>{switches.multiWindow=true;switches.manager=true;});
  await open('more');await page.evaluate(()=>{switches.multiWindow=false;});
  await item('在新窗口中打开').click();
  assert.deepEqual(await last(),['settings',{feature:'multiWindow'}]);await dismiss();
  pass('disabled dependencies lead to settings, stale entries cannot act after switches change');
  const result=await page.evaluate(async()=>{
    const count=calls.length;
    switches.sidebar=false;
    const active=menus.resolve(native);await active.ready;
    const stale=active.source.getSnapshot().find(x=>x.id==='lumina.suite/delete');
    suite.dispose();
    const retained=active.source.getSnapshot().map(x=>x.id);
    active.select(stale.id);active.dispose();
    for(let i=0;i<20;i++){
      window.suite=createLuminaMenu(ctx,api);
      const menu=menus.resolve(native);await menu.ready;
      if(menu.source.getSnapshot().length!==10 || icons.size!==8)throw new Error('registration leak');
      window.suite.dispose();window.suite.dispose();menu.dispose();
    }
    window.suite=createLuminaMenu(ctx,api);
    const pending=menus.resolve(native);await pending.ready;
    switches.contextMenu=false;
    pending.select(stale.id);pending.dispose();
    const disabled=menus.resolve(native);await disabled.ready;
    const visible=disabled.source.getSnapshot().map(x=>x.id);disabled.dispose();
    switches.contextMenu=true;
    return {retained,visible,invoked:calls.length-count};
  });
  assert.deepEqual(result,{retained:['native/pin','native/archive'],visible:['native/pin','native/archive'],invoked:0});
  pass('unloading an open provider, 20 restart cycles, disabled menu and stale delete remain inert');
  await page.evaluate(()=>window.reject=true);await open('more');await item('管理标签…').click();
  assert.deepEqual(await last(),['report','读取被拒绝']);await dismiss();
  assert.equal(await page.locator('textarea').inputValue(),'保留的输入草稿');
  await page.evaluate(()=>stopTest());
  assert.deepEqual(errors,[]);
  pass('explicit error reporting, unchanged draft and zero page errors');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'real DSH UI menu bundles + synthetic stores and action endpoints'}));
} finally { await browser.close(); }
