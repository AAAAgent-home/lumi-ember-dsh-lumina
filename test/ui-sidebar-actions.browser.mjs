// Simulated sidebar.session.action outlet; no real Desktop, user files or clipboard.
// Uses the copied DSH sidebar and shortcut CSS, the built Lumina launchers and the independent lab plugin.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
const root=fileURLToPath(new URL('..',import.meta.url));
const modules=process.env.LM_DSH_MODULES || join(root,'.astra/runtime/dsh/node_modules/@deepseek-ai');
const {chromium}=createRequire(import.meta.url)('playwright');
const read=(dir,rel)=>fs.readFileSync(join(dir,rel),'utf8');
const hash=value=>createHash('sha256').update(value).digest('hex');
const out=process.env.LM_UI_OUT;
if(out)fs.mkdirSync(out,{recursive:true});
const baseline=process.argv.includes('--baseline');
const suffix=process.env.LM_UI_RUN || (baseline?'before':'after');
assert.match(suffix,/^[a-z0-9-]{1,24}$/);
const report={scope:'Simulated outlet and native markup in one headless Chromium page',baseline,suffix,checks:[],samples:[],exceptions:[],sources:{}};
const save=()=>{if(out)fs.writeFileSync(join(out,suffix+'.json'),JSON.stringify(report,null,2)+'\n');};
function cssModule(pkg,file){
  const raw=read(modules,pkg+'/lib/client.js');
  const key='/'+file+'.module.css":{text:context=>'+String.fromCharCode(96);
  const i=raw.indexOf(key);
  assert.ok(i>=0,'Copied host CSS missing for '+file);
  const text=raw.slice(i+key.length,raw.indexOf(String.fromCharCode(96),i+key.length));
  assert.ok(text.length>150&&!text.includes('$'+'{'));
  report.sources[file]=hash(text);return text;
}
const host=cssModule('dsh-client-ui-sidebar','SidebarRoot');
const shortcuts=cssModule('dsh-client-ui-primitives','ShortcutKeys');
const prefix=host.match(/\.([a-zA-Z0-9_-]+_)newSessionRow\b/)[1];
const keys=shortcuts.match(/\.([a-zA-Z0-9_-]+_)keys\b/)[1];
report.host=JSON.parse(read(modules,'dsh-client-ui-sidebar/package.json')).version;
const client=read(root,'lib/client.js');
const src=client.slice(client.indexOf('  function Launcher({children})'),client.indexOf('  function onKey(e)',client.indexOf('  function WindowLauncher({children})')));
assert.match(src,/data-lm-launch/);assert.match(src,/data-lm-windows/);
const neighbor=read(root,'tools/lab/neighbor/client.js');
const styles=['base','sidebar','pet','springs','motion'].map(f=>{
  const text=baseline&&f==='base'&&process.env.LM_UI_BASE
    ?fs.readFileSync(process.env.LM_UI_BASE,'utf8'):read(root,'assets/suite-'+f+'.css');
  report.sources[f]=hash(text);return text;
}).join('\n');
const skin=read(root,'assets/skin.css');
Object.assign(report.sources,{client:hash(client),skin:hash(skin),neighbor:hash(neighbor)});
const resources={memoryGiB:+(os.freemem()/2**30).toFixed(2)};
assert.ok(resources.memoryGiB>=2.75,'Insufficient free memory for an isolated browser');
report.resources=resources;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking']});
report.chromium=browser.version();
try{
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1320,height:355},reducedMotion:'reduce'});
  page.setDefaultTimeout(3000);
  page.on('pageerror',e=>report.exceptions.push(String(e)));
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><html lang="zh-CN" data-platform="win32" data-windows-titlebar data-lm-motion="auto"><meta charset=utf-8><style>'+
    ':root{--dsh-windows-titlebar-height:40px;--dsw-specific-sidebar-fill:#f0f3f7;--dsw-alias-label-primary:#222435;--dsw-alias-label-secondary:#434b5d;--dsw-alias-label-tertiary:#6b7181;--dsw-alias-border-l3:#d3dae0;--dsw-alias-button-elevated-fill:#fff;--dsw-alias-button-floating-hover:#e4ebf6;--dsw-radius-md:12px;--dsw-radius-sm:6px;--dsw-alias-interactive-bg-hover:#e1e6f2}body{margin:0;font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;color:#222435;background:#fafdff}*{box-sizing:border-box}button{font:inherit;border:0;background:transparent;color:inherit;cursor:pointer}#frame{display:grid;grid-template-columns:var(--test-width) 1fr;height:100vh}#column{min-width:0;overflow:hidden;background:var(--dsw-specific-sidebar-fill);border-right:0.5px solid var(--dsw-alias-border-l3)}#after{margin:70px 24px 16px;padding:8px}#prior{position:fixed;top:8px;left:1040px}#main{padding:14px 24px;font-size:13px}#heading{display:flex;align-items:center;padding:6px;color:var(--dsw-alias-label-secondary)}.fixture-note{font-size:12px;padding:9px 7px;overflow-wrap:anywhere}.fixture-mini{font-size:12px;opacity:.7}.fixture-key{margin-inline-start:auto}#frame[data-sidebar-collapsed] #heading,#frame[data-sidebar-collapsed] .fixture-note{display:none}'+
    '</style><body><button id=prior>前一个控件</button><div id=frame><div id=column><div data-plugin="@deepseek-ai/dsh-client-ui-sidebar" data-slot=sidebar style="display:contents"><div id=pane><div id=heading>工作区</div><div id=actions></div><div class="fixture-note" id=mode></div><div data-sidebar-list-area id=list></div></div></div></div><main><button id=after>后一个控件</button><div id=main></div></main></div></body></html>');
  await page.addStyleTag({content:host+'\n'+shortcuts});
  const suiteStyle=await page.addStyleTag({content:styles});
  const theme=await page.addStyleTag({content:skin});
  await theme.evaluate(el=>el.id='skin');
  await page.evaluate(()=>{
    const h=(tag,props,...children)=>{
      const svg=['svg','path','rect','circle','line'].includes(tag);
      const el=tag==='Fragment'?document.createDocumentFragment():svg?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
      for(const [k,v] of Object.entries(props||{})){
        if(k==='className')el.setAttribute('class',v);
        else if(k==='onClick')el.addEventListener('click',v);
        else if(k==='style')for(const [key,val] of Object.entries(v))el.style[key]=typeof val==='number'?val+'px':val;
        else el.setAttribute(k.replace(/^stroke([A-Z])/,(_,c)=>'stroke-'+c.toLowerCase()),v);
      }
      el.append(...children.filter(v=>v!=null&&v!==false));return el;
    };
    const React=window.liteReact={createElement:h,Fragment:'Fragment'};
    window.__ModuleLoader__={load({factory}){
      const mod=factory(name=>{if(name==='react')return React;throw Error('Unexpected dependency');});
      mod.apply({
        slots:{inject:(name,register)=>register(),register(spec,component){
          if(spec.name==='sidebar.session.action')window.neighborLayer={...spec,component};
          return ()=>{};
        }},
        inject(){},get:()=>({open:()=>window.actions.push('neighbor')}),
      });
    }};
    window.actions=[];
  });
  await page.addScriptTag({content:neighbor});
  await page.addScriptTag({content:'(function(React,api,windows){'+src+
    ';window.luminaLayers=[{id:"manager",order:60,component:Launcher},{id:"windows",order:61,component:WindowLauncher}];})(liteReact,{openManager:()=>actions.push("manager"),newWindow:async()=>{actions.push("new")}},{showHub:()=>actions.push("windows")});'});
  await page.evaluate(({prefix,keys})=>{
    const h=liteReact.createElement,el=id=>document.getElementById(id);
    const classes=name=>prefix+name;
    const k=name=>keys+name;
    const title={new:'新建工作区窗口',manager:'会话管理器',windows:'窗口管理',neighbor:'打开邻插件笔记',native:'新建会话'};
    const owner='@deepseek-ai/dsh-client-ui-sidebar';
    const suite='@lumi-ember/dsh-lumina';
    const slot='sidebar.session.action';
    const anchor=(name,child,plugin)=>h('div',{[name]:slot,'data-plugin':plugin,style:{display:'contents'}},child);
    const native=(wide,shortcut)=>{
      const size=wide?14:16;
      const icon=h('svg',{viewBox:'0 0 16 16',width:size,height:size,fill:'none',stroke:'currentColor','aria-hidden':'true'},
        h('circle',{cx:8,cy:8,r:6.4}),h('path',{d:'M8 4v8M4 8h8'}));
      const content=h('span',{className:classes('newSessionContent')},icon,wide&&h('span',{className:classes('newSessionLabel')+' '+classes('wide')},'新会话'));
      const keycaps=wide&&shortcut&&h('span',{className:classes('newSessionShortcut'),'aria-hidden':'true'},
        h('span',{className:k('keys')},...['Ctrl','+','N'].map(text=>h('kbd',{className:k(text==='+'?'separator':'key')},text))));
      return h('button',{type:'button',className:classes('newSession'),'aria-label':title.native,
        'aria-keyshortcuts':'Control+N',onClick:()=>actions.push('native')},
        h('span',{className:classes('newSessionLabelMask')},content),keycaps);
    };
    window.renderCase=({width=264,skin=true,enhanced=true,caption=true,collapsed=false,manager=true,windows=true,
      neighbor=true,shortcut=true,neighborHonorsRail=true,skinTheme='light'})=>{
      const wide=!collapsed;
      const root=document.documentElement,body=document.body;
      const frame=el('frame'),pane=el('pane'),row=el('actions');
      root.toggleAttribute('data-windows-titlebar',caption);
      body.toggleAttribute('data-dsh-lumina-amber',skin);
      if(skin) {
        body.dataset.luminaTheme=skinTheme;
        body.dataset.luminaSidebarCollapsed=String(collapsed);
      }else{delete body.dataset.luminaTheme;delete body.dataset.luminaSidebarCollapsed;}
      el('skin').sheet.disabled=!skin;
      const extent=collapsed?(caption?0:56):width;
      frame.style.setProperty('--test-width',extent+'px');
      if(collapsed)frame.dataset.sidebarCollapsed='true';else delete frame.dataset.sidebarCollapsed;
      pane.className=classes('root')+(collapsed?' '+classes('collapsed'):'');
      pane.style.width=wide?width+'px':'';
      row.className=classes('newSessionRow');
      const layers=luminaLayers.filter(entry=>entry.id==='manager'?manager:windows);
      if(neighbor&&(!collapsed||!caption||!neighborHonorsRail))layers.push({...neighborLayer,id:'neighbor'});
      layers.sort((a,b)=>b.order-a.order);
      let child=native(wide,shortcut),plugin=owner;
      for(const layer of layers){
        child=layer.component({wide,children:anchor('data-slot-children',child,plugin)});
        plugin=layer.id==='neighbor'?'@lab/dsh-neighbor':suite;
      }
      row.replaceChildren(anchor('data-slot',child,plugin));
      for(const b of row.querySelectorAll('button')){
        const key=Object.keys(title).find(k=>title[k]===b.getAttribute('aria-label'));
        if(!key)throw Error('Unknown action');b.dataset.key=key;
      }
      el('mode').textContent=enhanced?'项目树　　　分区　　　原生':'工作区 · 原生列表';
      const list=h('section',{className:enhanced?'lm-side':'test_treeBody'},h('div',{className:'fixture-note'},'访谈材料整理'));
      if(enhanced)list.setAttribute('data-show-lumina','');
      el('list').replaceChildren(list);
      el('main').textContent='模拟侧栏 · '+extent+' px · '+(skin?'流眄外观':'无皮肤')+' · '+(enhanced?'增强':'原生')+
        (collapsed?' · 已收起':'')+' · '+(caption?'Windows 标题栏':'图标栏布局');
      window.actions.length=0;
    };
  },{prefix,keys});
  const check=(name,ok,details={})=>{
    report.checks.push({name,ok:!!ok,...details});console.log(ok?'PASS':'FAIL',name);save();
  };
  const capture=async label=>{
    if(!out)return;
    await page.screenshot({path:join(out,suffix+'-'+label+'.png'),clip:{x:0,y:0,width:740,height:280}});
  };
  const render=async options=>{
    await page.mouse.move(1000,250);
    await page.evaluate(config=>{window.renderCase(config);document.querySelector('#prior').focus();},options);
  };
  const metrics=async()=>page.evaluate(()=>{
    const row=document.querySelector('#actions');
    const collect=el=>{
      const rect=el.getBoundingClientRect();
      const css=getComputedStyle(el);
      const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
      const focusable=css.visibility!=='hidden'&&css.display!=='none'&&el.tabIndex>=0;
      const hit=rect.width>0&&rect.height>0&&el.contains(document.elementFromPoint(x,y));
      const round=n=>Math.round(n*10)/10;
      return {x:round(rect.left),y:round(rect.top),w:round(rect.width),h:round(rect.height),hit,
        focusable,outline:css.outlineStyle,contentsFit:el.scrollWidth<=el.clientWidth+1};
    };
    const controls=Object.fromEntries([...row.querySelectorAll('button')].map(b=>[b.dataset.key,collect(b)]));
    const native=row.querySelector('[data-key=native]');
    const label=native.querySelector('[class*="_newSessionLabel "]');
    const mask=native.querySelector('[class$="_newSessionLabelMask"]');
    const hint=native.querySelector('[class$="_newSessionShortcut"]');
    const text=row.querySelector('.lm-launch-label');
    const rect=el=>el.getBoundingClientRect();
    const maxRight=mask&&getComputedStyle(mask).overflow==='hidden'?Math.min(rect(mask).right,rect(native).right):rect(native).right;
    const labelClipped=label?Math.max(0,Math.ceil(rect(label).right-maxRight),label.scrollWidth-label.clientWidth):0;
    const all=Object.values(controls).filter(b=>b.hit);
    const overlap=all.some((a,i)=>all.slice(i+1).some(b=>Math.max(a.x,b.x)<Math.min(a.x+a.w,b.x+b.w)&&Math.max(a.y,b.y)<Math.min(a.y+a.h,b.y+b.h)));
    const panel=document.querySelector('#column').getBoundingClientRect();
    const overflow=all.some(b=>getComputedStyle(native).position!=='fixed'&&(b.x<-.5||b.x+b.w>panel.right+.5));
    return {controls,order:[...row.querySelectorAll('button')].map(b=>b.dataset.key),overlap,overflow,
      labelClipped,hasLabel:!!label&&label.textContent==='新会话'&&!!rect(label).width,
      hintWidth:hint&&Math.round(rect(hint).width),hintVisible:!!hint&&getComputedStyle(hint).opacity==='1',
      managerLabel:!!text&&!!rect(text).width,focus:document.activeElement.dataset.key||document.activeElement.id,
      rowWidth:Math.round(rect(row).width),visible:all.length};
  });
  const allVisible=info=>!info.overlap&&!info.overflow&&info.visible===5&&new Set(info.order).size===5&&
    info.order.length===5&&Object.values(info.controls).every(b=>b.hit&&b.focusable&&b.w>=24&&b.h>=24);
  const grid=[];
  for(const width of [264,265,272,277,278,280,297,298,299,300,306,316,320,329,330,360,420,240,220,200,180]){
    for(const skin of [true,false])for(const enhanced of [true,false]){
      const config={width,skin,enhanced};
      await render(config);
      const idle=await metrics();
      await page.keyboard.press('Tab');
      const focused=await metrics();
      const record={config,idle,focused};
      grid.push(record);report.samples.push(record);
      if(width===264||width===280||width===420||width===220)if(enhanced&&skin){
        console.log('WIDTH',width,'native',idle.controls.native.w,'manager',idle.controls.manager.w,
          'labelClip',idle.labelClipped,'onFocus',focused.labelClipped,'hint',focused.hintWidth);
        await capture('width-'+width+'-focus');
      }
    }
  }
  const normal=grid.filter(s=>s.config.width>=264);
  const rowPass=s=>allVisible(s.idle)&&allVisible(s.focused)&&s.idle.hasLabel&&s.focused.hasLabel&&s.idle.labelClipped===0&&s.focused.hintVisible;
  check('All five actions fit and show native text at normal 264–420 px', normal.every(rowPass),
    {missed:normal.filter(s=>!rowPass(s)).map(s=>s.config)});
  const clipped=normal.filter(s=>s.focused.labelClipped>1);
  check('No native label clipping when normal-width keyboard shortcut appears',clipped.length===0,
    {worst:Math.max(...normal.map(s=>s.focused.labelClipped)),widths:[...new Set(clipped.map(s=>s.config.width))]});
  const stress=grid.filter(s=>s.config.width<264);
  check('Narrow stress widths retain five separate hit targets',stress.every(s=>allVisible(s.idle)&&allVisible(s.focused)));
  check('180–240 px stress widths preserve the complete native label during focus',stress.every(s=>rowPass(s)&&s.focused.labelClipped<=1));
  check('All normal widths use one action row',normal.every(s=>{
    const centers=Object.values(s.idle.controls).map(b=>b.y+b.h/2);
    return Math.max(...centers)-Math.min(...centers)<1;
  }));
  check('Compact manager restores its text at 300 px',normal.filter(s=>s.config.width>=300).every(s=>s.idle.managerLabel));
  await render({width:264,neighbor:false,windows:false});
  check('Manager retains its label if it is the only plugin control',(await metrics()).managerLabel);
  await render({width:420});
  for(let i=0;i<4;i++)await page.keyboard.press('Tab');
  const active=await page.evaluateHandle(()=>document.activeElement);
  const resizing=[];
  for(const width of [420,320,300,297,296,280,264,280,420]){
    const unchanged=await page.evaluate(({width,active})=>{
      document.getElementById('frame').style.setProperty('--test-width',width+'px');
      document.getElementById('pane').style.width=width+'px';
      return document.activeElement===active;
    },{width,active});
    const current=await metrics();
    resizing.push({width,unchanged,focus:current.focus,fit:allVisible(current),managerText:current.managerLabel});
  }
  await active.dispose();
  check('Live width changes preserve focus on the same window button and adapt the manager label',
    resizing.every(x=>x.fit&&x.unchanged&&x.focus==='windows')&&resizing[0].managerText&&
      !resizing.find(x=>x.width===264).managerText&&resizing.at(-1).managerText,{resizing});
  for(const config of [{width:264,skin:true,enhanced:true},{width:264,skin:false,enhanced:false},{width:420,skin:true,enhanced:false}]){
    await render(config);
    const anchor=page.locator('button[data-key=native]');
    await anchor.hover();
    const hovered=await metrics();
    await capture('hover-'+config.width+'-'+(config.skin?'skin':'plain'));
    await page.mouse.move(1000,240);
    const expected=['native','neighbor','new','windows','manager'];
    const seen=[];
    for(const key of expected){
      await page.keyboard.press('Tab');
      const now=await metrics();
      seen.push(now.focus);
      await page.keyboard.press('Enter');
      if((key==='manager'||key==='windows'||key==='new')&&now.focus===key){
        assert.notEqual(now.controls[key].outline,'none');
        if(key==='windows'&&config.width===264)await capture(config.skin?'window-focus':'window-focus-plain');
      }
    }
    await page.keyboard.press('Tab');
    const after=(await metrics()).focus;
    const actions=await page.evaluate(()=>window.actions.slice());
    assert.deepEqual(seen,expected);assert.deepEqual(actions,expected);assert.equal(after,'after');
    for(const key of expected)await page.locator('button[data-key='+key+']').click();
    assert.deepEqual(await page.evaluate(()=>window.actions.slice()),[...expected,...expected]);
    check('Keyboard and clicks reach one target each, hover label clear '+JSON.stringify(config),
      hovered.labelClipped<=1&&hovered.hintVisible,{seen,hoverClip:hovered.labelClipped});
  }
  const collapsed=[];
  for(const caption of [true,false])for(const skin of [true,false]){
    const config={caption,skin,collapsed:true};
    await render(config);
    const initial=await metrics();
    const tabs=[];
    for(let i=0;i<6;i++){
      await page.keyboard.press('Tab');
      const now=await metrics();
      tabs.push(now.focus);
      if(now.focus==='after')break;
    }
    await capture((caption?'windows':'rail')+'-'+(skin?'skin':'plain'));
    await render({...config,collapsed:false});
    const restored=await metrics();
    const entry={config,initial,tabs,restored};
    collapsed.push(entry);
    console.log('COLLAPSE',caption,skin,JSON.stringify({tabs,controls:initial.controls}));
  }
  report.collapsed=collapsed;
  check('Windows zero-width collapse has no invisible Lumina focus stops',collapsed.filter(s=>s.config.caption)
    .every(s=>s.initial.controls.native.hit&&s.tabs.join(',')==='native,after'));
  check('Icon rail retains all five controls without overflow in both themes',collapsed.filter(s=>!s.config.caption)
    .every(s=>allVisible(s.initial)&&!s.initial.managerLabel&&s.tabs.join(',')==='native,neighbor,new,windows,manager,after'));
  check('Expand after collapse restores all five controls',collapsed.every(s=>allVisible(s.restored)));
  // A third-party plugin may ignore wide=false. Keep its behavior separate from our own controls.
  const separate=[];
  for(const enabled of [false,true]){
    await render({manager:enabled,windows:enabled,collapsed:true,neighborHonorsRail:false});
    const initial=await metrics();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const secondTab=(await metrics()).focus;
    separate.push({neighbor:initial.controls.neighbor,secondTab});
  }
  report.unawareNeighbor=separate;
  check('A non-adaptive neighbor is not changed on Windows collapse',JSON.stringify(separate[0])===JSON.stringify(separate[1]));
  const unaffected=[];
  for(const config of [{width:264},{width:420},{collapsed:true,caption:false},{collapsed:true,caption:true}]){
    const pair=[];
    for(const disabled of [true,false]){
      await suiteStyle.evaluate((el,value)=>{el.sheet.disabled=value;},disabled);
      await render({...config,skin:false,manager:false,windows:false,neighborHonorsRail:false,enhanced:false});
      const idle=await metrics();
      await page.keyboard.press('Tab');
      pair.push({idle,focused:await metrics()});
    }
    unaffected.push({config,identical:JSON.stringify(pair[0])===JSON.stringify(pair[1])});
  }
  check('Without either launcher, native and adjacent button geometry and focus stay identical',
    unaffected.every(entry=>entry.identical),{comparisons:unaffected});
  let cycles=0;
  for(let i=0;i<10;i++){
    for(const [manager,windows,neighbor] of [[false,false,true],[false,true,true],[true,false,true],[true,true,false],[true,true,true]]){
      await render({width:i%2?264:280,manager,windows,neighbor,skin:!!(i%3),enhanced:!!(i%2)});
      const sample=await metrics();
      const expected=1+Number(manager)+2*Number(windows)+Number(neighbor);
      assert.equal(sample.visible,expected);assert.equal(sample.order.length,expected);assert.equal(new Set(sample.order).size,expected);
      assert.equal(sample.overlap||sample.overflow,false);
      cycles++;
    }
  }
  check('Simulated hot enable/disable permutations never duplicate actions',cycles===50,{cycles});
  for(const key of ['native','neighbor','new','windows','manager'])await page.locator('button[data-key='+key+']').click();
  const restarted=await page.evaluate(()=>window.actions.slice());
  check('Each remounted button fires exactly once',restarted.join(',')==='native,neighbor,new,windows,manager',{restarted});
  await render({width:264});
  await capture('minimum');
  await render({width:420});
  await capture('maximum');
  check('No uncaught errors',report.exceptions.length===0);
  report.summary={passed:report.checks.filter(x=>x.ok).length,failed:report.checks.filter(x=>!x.ok).map(x=>x.name)};
  console.log('SUMMARY',JSON.stringify(report.summary));save();
  if(!baseline)assert.deepEqual(report.summary.failed,[]);
} catch(error) {
  report.failure=String(error.stack);save();throw error;
} finally {await browser.close();}
