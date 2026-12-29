// Chromium-only stress check. The stores, session rows, previews and host slots are synthetic.
// NODE_PATH points to Playwright. CHROME_PATH and LM_UI_OUT are optional.
// --baseline records known failures for comparison. A normal run asserts the functional fixes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const root = fileURLToPath(new URL('..', import.meta.url));
const {chromium} = createRequire(import.meta.url)('playwright');
const baseline = process.argv.includes('--baseline');
const run = process.env.LM_PERF_RUN || (baseline ? 'before' : 'after');
if (!/^[a-z0-9-]{1,24}$/.test(run)) throw Error('Invalid run label');
const out = process.env.LM_UI_OUT;
if (out) mkdirSync(out,{recursive:true});
const report = {
  scope:'One headless Chromium page, synthetic host and in-memory data only',
  run,baseline,fixture:{sessions:5000,projects:180,levels:3,sections:40,previewMessages:300,previewPage:100},
  source:{},checks:[],measurements:[],errors:[],
};
const write = () => {if(out)writeFileSync(join(out,'B9-'+run+'.json'),JSON.stringify(report,null,2)+'\n');};
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
report.browser = browser.version();
try {
  const page = await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',colorScheme:'light'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>report.errors.push(String(e)));
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html lang="zh-CN" data-lm-motion="auto"><meta charset=utf-8><style>'+
    'body{font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;margin:0;display:flex;color:#222435;background:#fafdff}aside{width:278px;box-sizing:border-box;flex:none;background:#f0f4f7}main{padding:24px;min-width:0}nav{padding:14px 8px} [data-sidebar-workspace-header]{display:flex;padding:10px 8px;justify-content:space-between} [data-sidebar-workspace-header] input{width:48px}button{border:none;background:none;color:inherit;cursor:pointer}aside [data-sidebar-scrollport]{max-height:calc(100vh - 72px);overflow:auto;scrollbar-width:thin;padding:0 8px}body[data-ds-dark-theme]{background:#11121f;color:#f6fbfd}body[data-ds-dark-theme] aside{background:#191b29}'+
    '</style><body><aside><nav><button id="launch">会话管理器</button></nav><section data-sidebar-scrollport><div><div data-sidebar-workspace-header>工作区 <input type=text tabindex=-1><span id=slot></span></div><div data-sidebar-list-area><div id=native><div role=tree><button data-row-key=session:pin>原生列表</button></div></div><button id=neighbor>其他插件入口</button></div></div></section></aside><main><h2>合成样本 · 5,000 条会话</h2><p>180 个项目，40 个分区</p></main></body></html>');
  for(const filename of ['assets/suite-base.css','assets/suite-springs.css','assets/suite-sidebar.css','assets/suite-manager.css','assets/suite-motion.css','lib/suite-sidebar.js','lib/suite-manager.js']){
    const path=join(root,filename);
    report.source[filename]=createHash('sha256').update(readFileSync(path)).digest('hex');
    if(filename.endsWith('.css'))await page.addStyleTag({path});
    else await page.addScriptTag({path});
  }
  report.observer=await page.evaluate(() => {
    const workspaces = Array.from({length:180},(_,i)=>{
      const label = '样本 '+String(Math.floor(i/3)+1).padStart(2,'0');
      const parts = ['D:/合成项目/'+label,'档案','核查'];
      return {id:'w'+i,title:label+['',' · 档案',' · 核查'][i%3],path:parts.slice(0,1+i%3).join('/')};
    });
    const sections=Array.from({length:40},(_,i)=>({id:'s'+i,name:'分区 '+(i+1),collapsed:false}));
    const sessions=Array.from({length:5000},(_,i)=>({
      id:'item-'+i,title:'访谈 · '+String(i).padStart(4,'0')+(i===4997?' · 远端唯一词':''),
      projectId:workspaces[i%workspaces.length].id,workingDirectory:workspaces[i%workspaces.length].path,
      sectionId:sections[i%sections.length].id,tags:['标签 '+i%65,'样本组 '+i%7],
      updatedAt:1700000000000+i*1000,archived:i%11===10,pinned:i===182,
    }));
    const state=window.state={sessions,workspaces,sections,collapsed:[]};
    const stamp=()=>performance.now();
    const subscribers=new Set(),long=[],apiCalls=[];
    const trace=window.trace={long,apiCalls,current:'item-2',subscribers,logs:[]};
    for(const event of ['click','input','keydown','change'])document.addEventListener(event,()=>{
      if (trace.start && !trace.event) {
        trace.event=stamp();
        const ticket=trace.start;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          if (trace.start===ticket) trace.frame=stamp()-trace.event;
        }));
      }
    },true);
    const observed=PerformanceObserver.supportedEntryTypes.includes('longtask');
    if(observed)new PerformanceObserver(list=>{for(const entry of list.getEntries())long.push([entry.startTime,entry.duration]);}).observe({type:'longtask',buffered:true});
    let effect,detach;
    const source=getSnapshot=>({list:{getSnapshot,subscribe(fn){const listener=()=>fn();subscribers.add(listener);return()=>subscribers.delete(listener);}}});
    const ctx={
      slots:{
        inject(_,run){return run();},
        register(_,fn){
          const slot=document.querySelector('#slot');
          slot.replaceChildren(fn());detach=effect();
          return ()=>{detach?.();slot.replaceChildren();};
        }
      },
      sessions:source(()=>({byId:{[trace.current]:{id:trace.current,retainedBy:{mainView:1}}}})),
      workspaces:source(()=>({pinnedSessionIds:['item-182']})),
      contextMenus:{
        open(target){trace.menu=target;},
        active:{getSnapshot:()=>trace.menuActive,subscribe(fn){trace.notifyMenu=fn;return()=>{trace.notifyMenu=null;};}},
      },
      get(name){return this[name];},
    };
    const api={
      React:{
        useRef:v=>({current:v}),useLayoutEffect:fn=>{effect=fn;},
        createElement(tag,props,child){
          const el=tag==='button'?document.createElement(tag):document.createElementNS('http://www.w3.org/2000/svg',tag);
          for(const [k,v] of Object.entries(props)){
            if(k==='ref')v.current=el;
            else if(k==='onClick')el.addEventListener('click',v);
            else el.setAttribute(k,v);
          }
          if(child)el.append(child);
          return el;
        },
      },
      async sidebar(){apiCalls.push('sidebar'); return structuredClone(state);},
      openManager(opts){return manager.open(opts);},
      openSession(id){trace.current=id;for(const fn of subscribers)fn();},
      async classify({op,id,collapsed}) {
        if(op==='workspaceCollapse') state.collapsed=collapsed?[...state.collapsed,id]:state.collapsed.filter(x=>x!==id);
        if(op==='collapse') sections.find(s=>s.id===id).collapsed=collapsed;
      },
      async list(filters) {
        apiCalls.push('list');
        const {view,limit,query,sectionId,projectId,includeDescendants,tags,focusId}=filters;
        const project=workspaces.find(w=>w.id===projectId);
        const rows=sessions.filter(row=>(view==='all'||(view==='archived')===row.archived)
          && (!project||row.projectId===projectId||includeDescendants&&row.workingDirectory.startsWith(project.path+'/'))
          && (!sectionId||row.sectionId===sectionId)
          && (!tags.length||tags.some(t=>row.tags.includes(t)))
          && (!query||row.title.includes(query)||row.tags.some(t=>t.includes(query))));
        const focus=focusId?rows.findIndex(r=>r.id===focusId):-1;
        const offset=focus>=0?Math.floor(focus/limit)*limit:filters.offset;
        const found=rows.slice(offset,offset+limit).map(r=>query?{...r,matchedFields:['title'],snippet:r.title}:r);
        return structuredClone({sessions:found,offset,workspaces,sections,tags:[...new Set(sessions.flatMap(s=>s.tags))],
          total:rows.length,next:offset+limit<rows.length?offset+limit:null});
      },
      async preview(id,offset){
        apiCalls.push('preview');
        return {sessionId:id,next:offset<200?offset+100:null,messages:Array.from({length:100},(_,i)=>({
          seq:offset+i,role:i%2?'assistant':'user',text:id+' / '+(offset+i)+'\n'+
            '访谈中的记录仅供性能测试。由合成样本组成，每段包含多层项目、地区、索引和可见对话内容。\n'.repeat(22),
          attachments:[],
        }))};
      },
    };
    window.manager=createLuminaManager(api);
    document.querySelector('#launch').addEventListener('click',()=>manager.open());
    window.buildSide=()=>{window.side=createLuminaSidebar(ctx,api);};
    return observed;
  });
  const shot=async label=>{if(out)await page.screenshot({path:join(out,'B9-'+run+'-'+label+'.png'),scale:'css'});};
  const check=(label,ok)=>{report.checks.push({label,ok:!!ok});console.log(ok?'PASS':'FAIL',label);write();};
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const toolbar=page.locator('.lm-side-tabs');
  const sideSearch=page.locator('.lm-side-tools input');
  const manager=page.locator('.lm-manager');
  const search=manager.getByLabel('搜索会话',{exact:true});
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const measure=async(label,action)=>{
    await frame();
    await page.evaluate(()=>{trace.start=performance.now();trace.event=0;trace.frame=0;trace.calls=trace.apiCalls.length;});
    await action();
    await frame();
    const item=await page.evaluate(async label=>{
      const end=performance.now(),start=trace.event||trace.start,wall=end-trace.start;
      trace.start=0;
      await new Promise(r=>setTimeout(r,48));
      const long=trace.long.filter(([s,d])=>s<end&&s+d>start).map(x=>Math.round(x[1]));
      const count=sel=>document.querySelectorAll(sel).length;
      const size=selector=>document.querySelector(selector)?.querySelectorAll('*').length||0;
      const side=document.querySelector('.lm-side');
      const width=el=>el?el.scrollWidth-el.clientWidth:0;
      const panel=document.querySelector('.lm-panel');
      return {label,ms:Math.round(end-start),frameMs:trace.frame?Math.round(trace.frame):null,wallMs:Math.round(wall),long,dom:count('*'),
        side:size('.lm-side'),sideRows:count('.lm-side-session'),groups:count('.lm-side-group'),
        sideView:side?.dataset.view||'',sideFirst:side?.querySelector('[data-lm-kind]')?.dataset.lmKind||'',
        manager:size('.lm-manager'),results:count('.lm-row'),messages:count('.lm-message'),
        marks:count('.lm-message-text mark'),overflow:Math.max(width(side),width(panel),0),
        calls:trace.apiCalls.slice(trace.calls),motion:document.documentElement.dataset.lmMotion};
    },label);
    report.measurements.push(item);
    console.log('SAMPLE',label,item.ms+'ms',item.dom+' nodes',JSON.stringify(item.long));
    write();return item;
  };
  const sidebar=page.locator('.lm-side');
  const sideRow=id=>sidebar.locator('[data-lm-session-id="item-'+id+'"] .lm-side-open');
  const scroll=async ratio=>{
    await page.evaluate(r=>{const el=document.querySelector('[data-sidebar-scrollport]');el.scrollTop=(el.scrollHeight-el.clientHeight)*r;},ratio);
    await frame();
  };
  const setTheme=async(width,height,dark,motion,system=false)=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({colorScheme:dark?'dark':'light',reducedMotion:system?'reduce':'no-preference'});
    await page.evaluate(({dark,motion,width})=>{
      document.body.toggleAttribute('data-ds-dark-theme',dark);
      document.documentElement.dataset.lmMotion=motion;
      document.querySelector('aside').style.width=width<600?'222px':'278px';
    },{dark,motion,width});
    await frame();
  };
  const zeroMotion=()=>page.evaluate(()=>['.lm-panel','.lm-button','.lm-side-open','.lm-messages'].every(s=>{
    const css=getComputedStyle(document.querySelector(s));
    return css.animationName==='none'&&css.transitionDuration==='0s';
  }));
  const first=await measure('side.mount',async()=>{await page.evaluate(()=>buildSide());await sideRow(182).waitFor();});
  check('First project pin included and registered sidebar mounted',!!first.sideRows&&!!first.groups);
  const sections=await measure('side.sections',()=>btn('分区',toolbar).click());
  check('Unchanged host data still switches tree to 40 sections',sections.sideFirst==='section'&&
    (sections.groups===40 || await sidebar.locator('.lm-side-body').getAttribute('data-lm-window')==='680'));
  const back=await measure('side.tree',()=>btn('项目树',toolbar).click());
  check('Returns to project hierarchy',back.sideFirst==='folder');
  await measure('side.sameRefresh',()=>page.evaluate(()=>side.refresh()));
  await measure('side.storeBurst',()=>page.evaluate(()=>{for(let i=0;i<20;i++)for(const notify of trace.subscribers)notify();}));
  await page.waitForTimeout(450);
  const broad=await measure('side.searchAll',()=>sideSearch.fill('访谈'));
  check('Broad query has bounded sidebar DOM',broad.sideRows>0&&broad.side<2400);
  await measure('side.scrollMiddle',()=>scroll(.55));
  await measure('side.scrollEnd',()=>scroll(1));
  const endRow=await page.evaluate(()=>{
    const host=document.querySelector('[data-sidebar-scrollport]'),box=host.getBoundingClientRect();
    const visible=[...document.querySelectorAll('.lm-side-session')].filter(n=>{
      const rect=n.getBoundingClientRect();return rect.top>=box.top&&rect.bottom<=box.bottom;
    });
    return visible.at(-1)?.dataset.lmSessionId;
  });
  check('Scroll to end reaches expected final root session',endRow===await page.evaluate(()=>state.sessions.filter(r=>!r.archived&&r.projectId==='w177').at(-1).id));
  await scroll(0);
  const exact=await measure('side.searchOne',()=>sideSearch.fill('远端唯一词'));
  check('Unique result and two ancestors remain accessible',exact.sideRows===1&&exact.groups===3&&await sideRow(4997).isVisible());
  await measure('side.openExact',()=>sideRow(4997).click());
  check('Clicked exact ID becomes current',await sideRow(4997).getAttribute('aria-current')==='page');
  await shot('tree-unique');
  await measure('side.clear',()=>sideSearch.fill(''));
  await measure('side.native',()=>btn('原生',toolbar).click());
  check('Native list and neighbor remain available',await page.locator('#native').isVisible()&&await page.locator('#neighbor').isVisible());
  await measure('side.back',()=>btn('返回增强侧栏').click());
  await shot('tree');
  const open=async()=>{await page.locator('#launch').click();await manager.locator('.lm-row').first().waitFor();};
  const close=async()=>{await btn('关闭会话管理器',manager).click();};
  const firstPage=await measure('manager.open',open);
  check('5,000 matches page at 40 and preview at 100',firstPage.results===40&&firstPage.messages===100&&await manager.locator('.lm-total').innerText()==='共 5000 条');
  await measure('manager.selectPage',()=>manager.getByLabel('本页全选',{exact:true}).check());
  await measure('manager.next',()=>btn('下一页',manager).click());
  await measure('manager.selectAnother',()=>manager.locator('[data-pick="item-40"]').check());
  check('Cross-page selection survives',/41 条/.test(await manager.locator('.lm-summary').innerText()));
  await measure('manager.previous',()=>btn('上一页',manager).click());
  await measure('manager.clearSelection',()=>btn('取消选择',manager).click());
  await measure('manager.switchPreview',()=>manager.locator('[data-lm-session-id="item-3"] .lm-read').click());
  check('Preview belongs to clicked row',/^item-3 /.test(await manager.locator('.lm-message-text').first().textContent()));
  for(const n of [2,3]){
    const result=await measure('manager.preview'+n,()=>btn('加载更多消息',manager).click());
    check('Preview page '+n+' appends exactly 100 records',result.messages===n*100);
  }
  if (!baseline) {
    await measure('manager.tabBoundary',()=>search.press('Shift+Tab'));
    check('Shift+Tab wraps to last button of 300 messages',await page.evaluate(()=>{
      const rows=document.querySelectorAll('.lm-message');
      return rows[rows.length-1].contains(document.activeElement);
    }));
    await page.keyboard.press('Tab');
    check('Tab wraps back to search',await search.evaluate(el=>document.activeElement===el));
  }
  await measure('manager.archived',()=>btn('已归档',manager).click());
  check('Archived view',await btn('恢复会话',manager).isVisible());
  await measure('manager.active',()=>btn('未归档',manager).click());
  await measure('manager.all',()=>btn('全部',manager).click());
  await measure('manager.searchAll',async()=>{
    await search.fill('访谈');await search.press('Enter');await manager.locator('.lm-snippet').first().waitFor();
  });
  check('Search highlights first visible message',await manager.locator('.lm-message-text').first().locator('mark').count()>0);
  await shot('manager-search');
  await measure('manager.searchOne',async()=>{
    await search.fill('远端唯一词');await search.press('Enter');await manager.locator('[data-lm-session-id="item-4997"]').waitFor();
  });
  check('Search one result by ID',await manager.locator('.lm-row').count()===1);
  await measure('manager.reset',()=>btn('重置',manager).click());
  await close();
  await setTheme(390,740,true,'reduced');
  await shot('side-dark');
  const narrow=await measure('manager.narrow',open);
  const reduced=await page.locator('.lm-panel').evaluate(el=>getComputedStyle(el).animationName);
  check('Narrow mode defers invisible preview',narrow.messages===0&&!narrow.calls.includes('preview'));
  check('Reduced mode uses opacity-only panel motion',reduced==='lm-soften');
  await measure('manager.narrowShow',()=>manager.locator('.lm-read').nth(1).click());
  await shot('manager-narrow');
  await measure('manager.narrowBack',()=>btn('返回列表',manager).click());
  await close();
  await setTheme(1250,790,true,'off');
  await measure('manager.off',open);
  check('Off disables motion',await zeroMotion());await shot('manager-off');
  await close();
  await setTheme(1280,800,false,'auto',true);
  await measure('manager.systemReduced',open);
  check('System reduced-motion preference suppresses animated UI',await zeroMotion());
  await close();
  if (!baseline) {
    await setTheme(1240,820,false,'auto');
    await sideSearch.fill('访谈');
    const firstVisible=sideRow(182);
    await firstVisible.focus();
    await measure('side.keyboardEnd',()=>firstVisible.press('End'));
    const lastId=await page.evaluate(()=>state.sessions.filter(s=>!s.archived&&s.projectId==='w177').at(-1).id);
    const focused=()=>page.evaluate(()=>document.activeElement.closest('[data-lm-session-id]')?.dataset.lmSessionId);
    check('End reaches the final row',await focused()===lastId);
    await scroll(0);
    check('Screen-external focused row stays mounted',await focused()===lastId);
    await measure('side.keyboardHome',()=>page.keyboard.press('Home'));
    check('Home returns to first project',await page.evaluate(()=>document.activeElement.closest('[data-lm-group]')?.dataset.lmGroup==='w0'));
    await scroll(1);
    const last=sidebar.locator('[data-lm-session-id="'+lastId+'"] .lm-side-open');
    await last.click({button:'right'});
    check('Last row menu captures exact ID',await page.evaluate(id=>trace.menu?.value?.sessionId===id,lastId));
    await page.evaluate(async id=>{
      trace.menuActive=true;
      trace.anchor=document.querySelector('[data-lm-session-id="'+id+'"]');
      state.sessions.find(s=>s.id===id).title+=' · 同步';
      await side.refresh();
    },lastId);
    check('Active menu anchor remains attached during refresh',await page.evaluate(()=>trace.anchor.isConnected));
    await page.evaluate(()=>{trace.menuActive=false;trace.notifyMenu();});
    await last.filter({hasText:'同步'}).waitFor();
    check('Closing menu refreshes pending row without losing scroll',await last.isVisible());
    await scroll(0);
    await sideSearch.fill('');
    await measure('side.expandGroup',()=>sidebar.locator('.lm-side-more').first().click());
    check('Expanded group remains reachable',await btn('收起会话',sidebar).isVisible());
    await btn('收起会话',sidebar).click();
    await scroll(0);
    await open();
    await search.fill('访谈');await search.press('Enter');
    const message=manager.locator('.lm-message-text').nth(99);
    const initialText=await message.textContent();
    await measure('manager.jumpToLateHit',async()=>{
      await message.scrollIntoViewIfNeeded();
      await message.locator('mark').first().waitFor({state:'attached'});
    });
    check('Scrolled message 100 gains highlights without text loss',await message.textContent()===initialText&&await message.locator('mark').count()===22);
    await shot('manager-late-hit');
    await close();
  }
  await measure('dispose',()=>page.evaluate(()=>{manager.dispose();side.dispose();}));
  check('No leaked subscriptions or panels and native UI restored',await page.evaluate(()=>!trace.subscribers.size&&!trace.notifyMenu&&!document.querySelector('.lm-side,.lm-manager')&&!!document.querySelector('#native').offsetHeight));
  check('No root overflow across sampled layouts',report.measurements.every(s=>s.overflow<=1));
  check('No browser exceptions',report.errors.length===0);
  const long=report.measurements.flatMap(s=>s.long);
  report.summary={checks:report.checks.length,failed:report.checks.filter(c=>!c.ok).map(c=>c.label),
    maxDom:Math.max(...report.measurements.map(m=>m.dom)),longTasks:long.length,maxLong:Math.max(0,...long),
    totalLong:long.reduce((sum,v)=>sum+v,0),steps:report.measurements.length};
  console.log(JSON.stringify(report.summary));write();
  if(!baseline)assert.deepEqual(report.summary.failed,[]);
} catch(error) {
  report.fatal=String(error.stack);write();throw error;
} finally {await browser.close();}
