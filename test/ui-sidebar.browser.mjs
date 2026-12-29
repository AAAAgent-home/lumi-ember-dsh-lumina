// Browser-only contract test. The injected React facade and DSH stores are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const {chromium} = createRequire(import.meta.url)('playwright');
const out = process.env.LM_UI_OUT;
if (out) await mkdir(out, {recursive:true});
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
const errors = [];
const checks = [];
const done = name => { checks.push(name); console.log('PASS',name); };
try {
  const page = await browser.newPage({viewport:{width:800,height:860}, locale:'zh-CN'});
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><meta charset=utf-8><style>body{font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;margin:0;display:flex;color:#222435;background:#fafdff}aside{width:274px;padding:8px;box-sizing:border-box;background:#f0f4f7;min-height:100vh}main{padding:36px}nav{padding:14px 8px} [data-sidebar-workspace-header]{display:flex;padding:12px 8px;justify-content:space-between} [data-sidebar-workspace-header] input{width:48px}button{border:none;background:none;color:inherit;cursor:pointer}aside [data-sidebar-list-area]{max-height:700px;overflow:auto}body[data-ds-dark-theme]{background:#11121f;color:#f6fbfd}body[data-ds-dark-theme] aside{background:#191b29}</style><aside data-slot=sidebar><nav>新会话 <button id=plugin>其他插件</button></nav><section data-sidebar-scrollport><div><div data-sidebar-workspace-header>工作区 <input type=text tabindex=-1><button id=views aria-haspopup=menu>视图</button><span id=slot></span></div><div data-sidebar-list-area><div id=native><div role=tree><button data-row-key=session:pin>原生置顶</button></div></div><div id=additional>其他插件内容</div></div></div></section></aside><main><h2>侧栏交互测试</h2><p>合成项目与会话</p><textarea>保留草稿</textarea></main>');
  await page.addStyleTag({path:join(root,'assets','suite-sidebar.css')});
  await page.addScriptTag({path:join(root,'lib','suite-sidebar.js')});
  await page.evaluate(async()=>{
    const state = window.state = {sessions:[
      {id:'p',title:'城市社区的调研笔记',projectId:'soc',workingDirectory:'D:/outside',sectionId:'sA',tags:['初稿']},
      {id:'q',title:'问卷结构',projectId:'fair',workingDirectory:'D:/outside',tags:[]},
      {id:'child',title:'深层访谈方案',projectId:'deep',workingDirectory:'D:/outside',tags:['抽样框']},
      {id:'pin',title:'已置顶的田野记录',projectId:'soc',workingDirectory:'D:/outside',sectionId:'sA',tags:[]},
      {id:'unregistered',title:'未注册记录',projectId:'unregistered'},
      {id:'other',title:'家庭研究',projectId:'other',running:true},
      {id:'archived',title:'旧版编码表',projectId:'other',archived:true},
    ],workspaces:[
      {id:'soc',title:'社会学',path:'D:\\work\\sociology\\'},
      {id:'fair',title:'观点极化研究',path:'d:/work/Sociology/fairagent-polarization'},
      {id:'other',title:'社会学附录',path:'D:/work/sociology-extra'},
      {id:'deep',title:'访谈材料',path:'D:/work/sociology/fairagent-polarization/deep'},
    ],sections:[{id:'sA',name:'正在整理',collapsed:false},{id:'sB',name:'待读文献',collapsed:true}],collapsed:[]};
    const subscribers = window.subscribers = new Set();
    const calls = window.calls = [];
    let effect, detach, tree, current='q';
    const store = snapshot => ({list:{getSnapshot:snapshot,subscribe(fn){const sub=()=>fn();subscribers.add(sub);return()=>subscribers.delete(sub);}}});
    const ctx = window.ctx = {
      slots:{
        inject(key,register){calls.push(['inject',key]);return register();},
        register(spec,fn){
          calls.push(['register',spec]); tree=fn;
          window.renderSlot();
          return ()=>{detach?.();document.querySelector('#slot').replaceChildren();tree=null;};
        },
      },
      sessions:store(()=>({byId:{[current]:{id:current,retainedBy:{mainView:1}}}})),
      workspaces:store(()=>({pinnedSessionIds:['pin']})),
      contextMenus:{open(target){calls.push(['menu',target]);}},
      get(name){return this[name];},
    };
    window.renderSlot=()=>{detach?.();document.querySelector('#slot').replaceChildren(tree());detach=effect();};
    const api = window.api = {
      React:{
        useRef:v=>({current:v}),useLayoutEffect:fn=>{effect=fn;},
        createElement(tag,props,child){
          const el=tag==='button'?document.createElement(tag):document.createElementNS('http://www.w3.org/2000/svg',tag);
          for(const [key,val] of Object.entries(props)){
            if(key==='ref')val.current=el;
            else if(key==='onClick')el.addEventListener('click',val);
            else el.setAttribute(key, val);
          }
          if(child)el.append(child);
          return el;
        },
      },
      async sidebar(){if(window.failRead)throw new Error('环境未就绪');return structuredClone(state);},
      openManager(opts){calls.push(['manager',opts]);},
      openSession(id){current=id;calls.push(['open',id]);for(const cb of subscribers)cb();},
      context(event,row){calls.push(['context',row.id]); return false;},
      async classify(change) {
        calls.push(['classify',change]);
        if(window.failWrite)throw new Error('模拟持久化失败');
        const s = state.sections.find(item=>item.id===change.id);
        switch(change.op){
          case 'create': state.sections.push({id:'sC',name:change.name,collapsed:false}); break;
          case 'rename': s.name=change.name; break;
          case 'reorder': state.sections.splice(state.sections.indexOf(s),1);state.sections.splice(change.index,0,s);break;
          case 'remove': state.sections=state.sections.filter(section=>section!==s);break;
          case 'collapse': s.collapsed=change.collapsed;break;
          case 'workspaceCollapse': state.collapsed=change.collapsed?[...state.collapsed,change.id]:state.collapsed.filter(id=>id!==change.id);break;
          case 'assign': for(const id of change.ids)state.sessions.find(r=>r.id===id).sectionId=change.sectionId;break;
          default:throw new Error('unknown classify op');
        }
      },
    };
    window.side=createLuminaSidebar(ctx,api);
    await window.side.refresh();
  });
  const shot = async name=>{if(out)await page.screenshot({path:join(out,'synthetic-sidebar-'+name+'.png')});};
  const btn = name=>page.getByRole('button',{name,exact:true});
  const group = id=>page.locator('[data-lm-group="'+id+'"]');
  const row = id=>page.locator('[data-lm-session-id="'+id+'"]');
  const sequence=()=>page.evaluate(()=>[...document.querySelectorAll('.lm-side-line')].map(x=>x.dataset.lmGroup||x.dataset.lmSessionId));
  const input=page.getByRole('searchbox');
  const last=name=>page.evaluate(n=>calls.filter(item=>item[0]===n).at(-1),name);
  const fit=()=>page.evaluate(()=>[...document.querySelectorAll('.lm-side,.lm-side-tabs,.lm-side-tools,.lm-side-line,.lm-side-form')].every(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await sequence(),['soc','fair','deep','child','q','pin','p','other','other']);
  assert.equal(await row('unregistered').count(),0);
  assert.equal(await row('archived').count(),0);
  assert.equal(await row('q').locator('[aria-current=page]').count(),1);
  assert.equal(await page.locator('#additional').isVisible(),true);
  assert.equal(await page.locator('#native').isVisible(),false);
  assert.equal(await page.locator('#plugin').isVisible(),true);
  assert.equal(await fit(),true);
  await shot('projects');
  done('registered workspace IDs, three levels, child-first order, pins, prefix boundary, plugin content preserved');
  await btn('社会学').click(); assert.equal(await row('q').count(),0);
  await page.evaluate(()=>window.renderSlot());
  assert.equal(await row('q').count(),0);
  await input.fill('抽样框'); assert.equal(await row('child').count(),1);
  assert.equal(await group('soc').locator('button').first().getAttribute('aria-expanded'),'true');
  await btn('观点极化研究').click();
  assert.equal(await row('child').count(),0);
  assert.deepEqual(await page.evaluate(()=>state.collapsed),['soc']);
  await btn('观点极化研究').click();
  assert.equal(await row('child').count(),1);
  await input.fill(''); assert.equal(await row('child').count(),0);
  await btn('社会学').click(); assert.equal(await row('child').count(),1);
  done('collapse persists over slot remount, search opens ancestors temporarily');
  await btn('深层访谈方案').click({button:'right'});
  assert.deepEqual(await last('context'),['context','child']);
  assert.equal((await last('menu'))[1].value.sessionId,'child');
  assert.equal(await last('open'),undefined);
  await row('p').hover(); await btn('会话操作 · 城市社区的调研笔记').click();
  assert.equal((await last('menu'))[1].value.sessionId,'p');
  await btn('社会学').click({button:'right'});
  assert.equal((await last('menu'))[1].value.workspaceId,'soc');
  await btn('显示已归档会话').click(); await btn('旧版编码表').click();
  assert.deepEqual(await last('manager'),['manager',{sessionId:'archived'}]);
  await btn('问卷结构').click();assert.deepEqual(await last('open'),['open','q']);
  done('non-current row and ellipsis target, workspace native menu, archive read-only handoff');
  await row('child').hover(); await btn('移至分区 · 深层访谈方案').click();
  await page.getByLabel('目标分区').selectOption('sA'); await btn('确认移动').click();
  await btn('分区').click();
  assert.equal(await row('child').count(),1);
  const changed=await page.evaluate(()=>window.state.sessions.find(r=>r.id==='child'));
  assert.equal(changed.sectionId,'sA');assert.equal(changed.projectId,'deep');assert.equal(changed.workingDirectory,'D:/outside');
  await btn('正在整理').click(); assert.equal(await row('child').count(),0);
  await btn('正在整理').click(); await row('child').hover();await btn('移至分区 · 深层访谈方案').click();
  await page.getByLabel('目标分区').selectOption(''); await btn('确认移动').click();
  assert.equal(await page.evaluate(()=>state.sessions.find(r=>r.id==='child').sectionId),null);
  done('assign, collapse and move out preserve project and cwd');
  await btn('新建分区').click();await page.getByLabel('分区名称').fill('复核');await btn('创建').click();
  await group('sC').hover();await btn('编辑分区 · 复核').click();await page.getByLabel('分区名称').fill('待复核');await btn('保存').click();
  await group('sC').hover();await btn('编辑分区 · 待复核').click();await btn('上移').click();
  assert.deepEqual(await page.evaluate(()=>state.sections.map(s=>s.id)),['sA','sC','sB']);
  await page.evaluate(()=>document.body.dataset.dsDarkTheme='');
  await group('sC').hover();await btn('编辑分区 · 待复核').click();
  assert.equal(await fit(),true);await shot('sections');
  await btn('移除分区').click();assert.equal(await group('sC').count(),1);
  await btn('确认移除分区').click();assert.equal(await group('sC').count(),0);
  done('create, rename, reorder and separately confirm section removal');
  await btn('项目树').click();await btn('原生').click();
  assert.equal(await page.locator('#native').isVisible(),true);
  await btn('返回增强侧栏').click();assert.equal(await page.locator('#native').isVisible(),false);
  await btn('视图').click();assert.equal(await page.locator('#native').isVisible(),true);
  await btn('返回增强侧栏').click();assert.equal(await page.locator('#native').isVisible(),false);
  await page.locator('[data-sidebar-workspace-header] input').evaluate(el=>el.tabIndex=0);
  assert.equal(await page.locator('#native').isVisible(),true);assert.equal(await page.locator('.lm-side').isVisible(),false);
  await page.locator('[data-sidebar-workspace-header] input').evaluate(el=>el.tabIndex=-1);
  assert.equal(await page.locator('#native').isVisible(),false);
  await page.evaluate(async()=>{window.failRead=true;await side.refresh();});
  assert.equal(await page.locator('#native').isVisible(),true);
  await page.evaluate(async()=>{window.failRead=false;await side.refresh();window.failWrite=true;});
  await btn('社会学').click();assert.equal(await row('child').count(),1);
  assert.match(await page.locator('.lm-side-error').innerText(),/持久化失败/);
  done('native view and search retained, failed reads reveal native, failed writes leave state unchanged');
  await page.evaluate(async()=>{
    window.failWrite=false;
    state.workspaces=state.workspaces.filter(w=>w.id!=='soc');
    await side.refresh();
  });
  assert.equal(await group('soc').count(),0);assert.equal(await row('p').count(),0);
  assert.equal(await group('fair').count(),1);
  for (const width of [220,240,260,300,320,420]) {
    await page.locator('aside').evaluate((el,w)=>el.style.width=w+'px',width);
    assert.equal(await fit(),true);
  }
  const release=await page.evaluate(async()=>{
    for(let i=0;i<12;i++){
      window.side.dispose();
      window.side=createLuminaSidebar(ctx,api);
      await window.side.refresh();
      if(subscribers.size!==2 || document.querySelectorAll('.lm-side').length!==1)throw new Error('duplicate sidebar');
    }
    window.side.dispose();
    return [subscribers.size,document.querySelectorAll('.lm-side').length,document.querySelector('textarea').value];
  });
  assert.deepEqual(release,[0,0,'保留草稿']);
  assert.equal(await page.locator('#native').isVisible(),true);
  assert.deepEqual(errors,[]);
  done('removed parent, six widths, twelve enable/dispose cycles, native list and draft preserved');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'Chrome UI with synthetic slot, stores and API'}));
} finally { await browser.close(); }
