// Synthetic page tests. These do not verify the native bridge or Host.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../assets/',import.meta.url));
const out=process.env.LM_UI_OUT;
if(out)mkdirSync(out,{recursive:true});
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
const errors=[],checks=[],screens=[];
try {
  const page=await browser.newPage({viewport:{width:1200,height:814}});
  page.setDefaultTimeout(4200);
  const origin='https://lumina-window.example.invalid';
  await page.route('**/*',async route=>{
    const {origin:from,pathname}=new URL(route.request().url());
    if(from!==origin || !/^\/(?:workspace\.(?:css|js|html)|window-hub\.js|suite-springs\.css|(?:walls\/(?:thumbs\/)?|stills\/(?:thumbs|lite|native)\/)?[a-z-]+\.webp)$/.test(pathname)){
      errors.push('unknown request '+pathname);return route.abort();
    }
    await route.fulfill({path:join(root,pathname.slice(1))});
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.addInitScript(()=>{
    const messages=[];
    let listener;
    Object.defineProperty(window.chrome,'webview',{value:{
      postMessage:m=>messages.push(m),
      addEventListener:(kind,fn)=>{if(kind==='message')listener=fn;},
    }});
    window.fixture={messages,deliver:data=>listener({data})};
  });
  const post=data=>page.evaluate(data=>window.fixture.deliver(data),data);
  const last=type=>page.evaluate(type=>window.fixture.messages.findLast(x=>x.type===type),type);
  const check=(label,details={})=>{checks.push({label,...details});console.log('PASS',label);};
  const shot=async name=>{
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished));
    });
    if(out)await page.screenshot({path:join(out,name+'.png')});
    const state=await page.evaluate(()=>({
      width:innerWidth, height:innerHeight, html:document.documentElement.scrollWidth,
      scroll:[...document.querySelectorAll('main, #composer, #chat, #catalog, .paper, .topline,.sideBottom,#lookDialog,#lookScroll,.lookClothes,.confirm')].filter(el=>el.scrollWidth>el.clientWidth+1).map(n=>n.id||n.className),
      footerClear:!document.querySelector('#lookDialog').open||document.querySelector('#lookScroll').getBoundingClientRect().bottom<=document.querySelector('#lookDialog .confirm').getBoundingClientRect().top,
      sendVisible:document.querySelector('#composer').getBoundingClientRect().bottom<=innerHeight,
      wall:getComputedStyle(document.querySelector('#wall')).backgroundImage,
    }));
    screens.push({name,...state});
    assert.deepEqual(state.scroll,[],name);assert.equal(state.width,state.html);assert.ok(state.sendVisible);assert.ok(state.footerClear,name);
  };
  await page.goto(origin+'/workspace.html');
  assert.deepEqual(await last('ready'),{type:'ready',version:'1'});
  const appearance={type:'appearance',sessionId:'s1',defaults:{outfit:'everyday',sceneChoice:'wall-train'},choice:{outfit:'inherit',sceneChoice:'inherit'},theme:'dark',wall:'wall-train',opacity:44,pet:true,outfit:'everyday',skin:true,motion:true,canOpen:true,manager:true};
  const first={type:'session',id:'s1',title:'走访提纲',model:'DeepSeek-V4.1-Flash',effort:'high',preset:'标准模式',projectId:'p',
    running:false,pending:0,earlier:0,canSend:true,history:false,seq:9,
    messages:[{role:'user',text:'青石桥附近有哪些聚落？',time:1700129632000,seq:1},
    {role:'assistant',text:'按距离和交通方式记录。先走一次河岸，再用访谈记录核对地图上的老地名。',time:1700129636000,seq:2}],
    activity:[{label:'任务开始',time:1700129632000},{label:'任务完成',time:1700129636000}]};
  const second={...first,id:'s2',title:'整理访谈',messages:[{role:'user',text:'<img src=x onerror=alert(1)> <script>bad()</script>',seq:1}]};
  const projects=['田野调查','阅读笔记','工作日志'].map((title,i)=>({id:['p','q','r'][i],title}));
  const labels=['走访提纲','整理访谈','保留方言记录','研究地图与参照系','方法论手札','社会关系章节','第二周复盘','结构化笔记','整理新任务'];
  const items=labels.map((title,i)=>({id:'s'+(i+1),title,projectId:projects[Math.floor(i/3)].id,project:projects[Math.floor(i/3)].title,running:i===4}));
  projects[1].parentId='p';projects[2].parentId='q';
  items[0].sectionId=items[1].sectionId='research';
  items[0].pinned=true;items[1].tags=['待整理','访谈'];
  const list={type:'list',offset:0,items,total:items.length,projects,next:false,query:'',sections:[{id:'research',name:'口述史'}]};
  for(const m of [appearance,first,list,{type:'link',online:true}])await post(m);
  await shot('01-workspace');check('initial handshake, mounted workspace and responsive conversation');
  const click=id=>page.locator('#'+id).click();
  const draft=page.locator('#draft');
  await draft.fill('甲的草稿');
  assert.equal((await last('ui')).hasDraft,true);
  await click('globalLook');assert.deepEqual(await last('focusMain'),{type:'focusMain',id:'s1',target:'globalAppearance'});
  await post({type:'status',done:true,text:'已在主窗打开'});
  await click('appearance');await shot('01-appearance');
  assert.equal(await page.locator('#lookEffective').innerText(),'常服 · 跟随全局');
  assert.equal(await page.locator('#lookState').innerText(),'已同步');
  await page.getByRole('button',{name:'星环归航'}).click();
  await page.locator('#pickOutfit').selectOption('field');
  assert.equal(await page.locator('#lookEffective').innerText(),'外勤 · 会话覆盖');
  assert.equal(await page.locator('#lookState').innerText(),'待保存');
  assert.equal(await page.locator('#lookOutfitPreview').getAttribute('data-dress'),'field');
  await shot('01-appearance-edits');
  await click('saveLook');
  assert.deepEqual(await last('appearance'),{type:'appearance',id:'s1',previous:appearance.choice,choice:{outfit:'field',sceneChoice:'wall-orbit'}});
  await post({type:'status',done:true,text:'已保存'});
  await post({...appearance,choice:{outfit:'field',sceneChoice:'wall-orbit'},outfit:'field',wall:'wall-orbit'});
  await click('appearance');assert.equal(await page.locator('#pickScene').inputValue(),'wall-orbit');
  await click('inheritLook');assert.equal(await page.locator('#pickOutfit').inputValue(),'inherit');
  assert.equal(await page.locator('#lookEffective').innerText(),'常服 · 跟随全局');
  assert.equal(await page.locator('[data-scene=wall-train]').getAttribute('aria-current'),'true');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'appearance');
  await post(appearance);assert.equal(await draft.inputValue(),'甲的草稿');
  await click('appearance');
  await post({...appearance,choice:{...appearance.choice,outfit:'field'},outfit:'field'});
  assert.equal(await page.locator('#saveLook').isDisabled(),true);
  await click('cancelLook');
  await post({...appearance,holo:true,theme:'light'});await page.setViewportSize({width:375,height:720});
  await click('quickGlobal');assert.deepEqual(await last('focusMain'),{type:'focusMain',id:'s1',target:'globalAppearance'});
  await post({type:'status',done:true,text:''});await click('quickLook');
  await page.locator('#pickOutfit').selectOption('field');
  assert.match(await page.locator('#lookRig').innerText(),/全息四屏固定使用常服/);
  await shot('01-appearance-375');await page.setViewportSize({width:340,height:460});await shot('01-appearance-340');
  await page.keyboard.press('Escape');await page.setViewportSize({width:1200,height:814});await post(appearance);
  check('main global route, session draft preview, compact entry, narrow screen and stale scope guard');
  check('session appearance scoped to current selection, inheritance and cancel preserve draft');
  const photos=[];
  for(const [quality,amount] of [['lite',1280],['native',1672]]){
    const w='wall-lm-still-aquarium';
    await post({...appearance,wall:w,stillQuality:quality,choice:{outfit:'inherit',sceneChoice:w}});
    const selected=await page.locator('#wall').evaluate(async n=>{
      const style=getComputedStyle(n),image=new Image();
      image.src=style.backgroundImage.split('"')[1];await image.decode();
      return {file:new URL(image.src).pathname,width:image.naturalWidth,position:style.backgroundPosition};
    });
    assert.equal(selected.file,'/stills/'+quality+'/lm-still-aquarium.webp');assert.equal(selected.width,amount);
    assert.equal(selected.position,'76% 6%');photos.push(selected);
  }
  await click('appearance');
  assert.equal(await page.locator('#scenes button').count(),12);
  assert.equal(await page.locator('#pickScene optgroup[label="静景集 01"] option').count(),8);
  await page.getByRole('button',{name:'温室初晴'}).click();
  await click('saveLook');assert.equal((await last('appearance')).choice.sceneChoice,'wall-lm-still-glasshouse');
  await post({type:'status',done:true,text:''});
  await page.setViewportSize({width:515,height:680});
  assert.equal(await page.locator('#wall').evaluate(n=>getComputedStyle(n).backgroundPosition),'83% 6%');
  await shot('01-still-narrow');await page.setViewportSize({width:1200,height:814});
  check('catalogue, source resolution and narrow focus for static-only images',{photos});
  await post({...appearance,sessionId:null});
  await post({type:'session',home:true,id:null,seq:0,messages:[],activity:[],title:'新工作区',canSend:false});
  assert.equal(await page.locator('#draft').isVisible(),false);
  assert.equal(await page.locator('#appearance').isVisible(),false);
  await click('globalLook');assert.deepEqual(await last('focusMain'),{type:'focusMain',id:null,target:'globalAppearance'});
  await post({type:'status',done:true,text:''});
  await shot('01-home');
  await click('homeNew');assert.ok(await page.locator('#newDialog').isVisible());await click('cancelNew');
  await page.keyboard.press('Control+Shift+n');assert.deepEqual(await last('open'),{type:'open',id:null,home:true});
  await post({type:'status',done:true,text:''});
  await page.locator('#recent button').first().click();assert.equal((await last('select')).id,'s1');
  await post({...first,canBack:true});await post(appearance);
  await page.keyboard.press('Alt+ArrowLeft');
  assert.deepEqual(await last('select'),{type:'select',id:'s1',move:'back'});
  await post({...second,canForward:true});await click('goForward');
  assert.deepEqual(await last('select'),{type:'select',id:'s2',move:'forward'});
  await post(first);assert.equal(await draft.inputValue(),'甲的草稿');
  const peers={type:'windows',version:1,current:'w1',items:[
    {id:'w1',no:1,workspace:true,label:'走访提纲',draft:true,focused:true},
    {id:'w2',no:2,workspace:true,label:'整理访谈',minimized:true,running:true},
    {id:'w3',no:3,workspace:true,label:'<svg onload=alert(1)>',approval:true},
    {id:'w4',no:4,workspace:false,label:'轻量窗口'},
  ]};
  await post(peers);
  await page.keyboard.press('Control+Alt+l');
  assert.equal((await last('windows')).action,'refresh');
  const hub=page.locator('dialog.lm-window-hub');
  const win=label=>hub.getByRole('button',{name:label,exact:true});
  await shot('01-windows');
  assert.equal(await hub.locator('.lm-wh-item').count(),4);assert.equal(await hub.locator('.lm-wh-info svg').count(),0);
  const btn=win('最小化窗口 2');
  await post({...peers,version:2,items:peers.items.map(v=>({...v,minimized:false}))});
  const targetRect=await btn.boundingBox();
  await page.mouse.move(targetRect.x+8,targetRect.y+8);await page.mouse.down();
  await post({...peers,version:3,items:peers.items.map(v=>({...v,minimized:false,focused:true}))});
  await page.mouse.up();
  assert.deepEqual(await last('windows'),{type:'windows',action:'minimize',target:'w2'});
  check('focus notification preserves pressed target until click');
  await win('关闭窗口 3').click();assert.deepEqual(await last('windows'),{type:'windows',action:'close',target:'w3'});
  assert.equal(await hub.locator('.lm-wh-item').count(),4);
  await post({...peers,version:4,items:peers.items.slice(0,3)});await post(peers);
  assert.equal(await hub.locator('.lm-wh-item').count(),3);
  await win('还原窗口 2').click();assert.deepEqual(await last('windows'),{type:'windows',action:'focus',target:'w2'});
  await click('windows');await win('平铺工作区窗口').click();assert.equal((await last('windows')).action,'tile');
  assert.equal(await draft.inputValue(),'甲的草稿');check('blank home, history and management keep drafts, reject stale snapshots and delegate placements');
  assert.equal(await page.locator('.group .group .group').count(),1);
  await page.getByRole('button',{name:'项目 田野调查'}).click();
  assert.ok(!await page.getByRole('button',{name:'会话 第二周复盘'}).isVisible());
  await click('sectionView');await shot('01-sections');
  assert.equal(await page.getByRole('button',{name:'分区 口述史'}).count(),1);
  assert.match(await page.getByRole('button',{name:'会话 整理访谈'}).getAttribute('title'),/#待整理/);
  await post({type:'row',id:'s2',running:true,title:'整理访谈 · 新标题'});
  assert.equal(await page.getByRole('button',{name:'会话 整理访谈 · 新标题'}).getAttribute('data-busy'),'true');
  await post({type:'row',id:'s2',running:false,title:'整理访谈'});
  await post({type:'unavailable',id:'s1'});
  assert.equal(await draft.inputValue(),'甲的草稿');assert.ok(await page.locator('#send').isDisabled());
  assert.equal(await page.locator('#messages article').count(),0);
  await post(first);await click('projectView');
  await page.getByRole('button',{name:'项目 田野调查'}).click();
  assert.equal(await draft.inputValue(),'甲的草稿');
  assert.ok(await page.getByRole('button',{name:'会话 第二周复盘'}).isVisible());
  check('ancestry and folds, live row update, section view, hidden unavailable transcript, drafts intact');
  await post({...appearance,holo:true});
  assert.equal(await page.locator('#figure [data-holo-panel]').count(),4);
  await post({type:'visibility',visible:true,focused:false});
  assert.equal(await page.locator('#figure .lm-holo').getAttribute('data-motion'),'still');
  await post({type:'visibility',visible:true,focused:true});
  assert.equal(await page.locator('#figure .lm-holo').getAttribute('data-motion'),'on');
  await shot('01-hologram');
  await click('hideSide');await shot('02-compact');
  assert.equal(await page.locator('#figure .lm-holo').count(),0);
  check('single four-panel display detaches on collapse and pauses on background');
  await click('showSide');await page.getByRole('button',{name:'会话 整理访谈'}).click();
  assert.equal((await last('select')).id,'s2');
  await post(second);
  assert.equal(await draft.inputValue(),'');assert.equal(await page.locator('article img,article script').count(),0);
  assert.equal(await page.locator('article .body').innerText(),second.messages[0].text);
  await draft.fill('乙的草稿');await page.getByRole('button',{name:'会话 走访提纲'}).click();await post(first);
  assert.equal(await draft.inputValue(),'甲的草稿');check('independent unsent drafts and untrusted text rendering');
  await draft.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  assert.equal(await last('send'),undefined);
  await draft.press('End');await draft.press('Shift+Enter');assert.equal(await draft.inputValue(),'甲的草稿\n');
  await draft.press('Enter');assert.deepEqual(await last('send'),{type:'send',id:'s1',text:'甲的草稿\n'});
  assert.ok(await draft.isDisabled());
  await post({type:'status',done:true,text:'未确认'});assert.equal(await draft.inputValue(),'甲的草稿\n');
  await post({type:'link',online:false});assert.ok(await page.locator('#send').isDisabled());
  await post({type:'link',online:true});await click('send');await post({type:'accepted',id:'s2'});
  assert.ok(await draft.isDisabled());await post({type:'accepted',id:'s1'});
  assert.equal(await draft.inputValue(),'');check('IME, multiline input, no duplicate submission, stale receipt ignored');
  const active={...first,running:true,canSend:false,activeTurn:19};
  await post(active);await click('stop');await post({...active,activeTurn:31});
  assert.equal(await page.locator('#stopDialog').isVisible(),false);assert.equal(await last('stop'),undefined);
  await click('stop');await click('confirmStop');assert.deepEqual(await last('stop'),{type:'stop',id:'s1',turn:31,confirm:true});
  await post({type:'status',text:'ok',done:true});await post({...active,pending:1});
  assert.equal(await page.locator('#stop').isVisible(),false);
  assert.equal(await page.locator('#send').isDisabled(),true);
  await click('approve');assert.deepEqual(await last('main'),{type:'main',id:'s1'});
  await post({type:'status',text:'',done:true});check('stale stop guard and main-window-only approval');
  await post(first);await post({...appearance,theme:'light',outfit:'field',wall:'wall-orbit'});
  await click('taskTab');await shot('03-activity');
  await click('chatTab');await click('create');await shot('04-create');
  await page.locator('#destination').selectOption('q');await click('make');
  assert.equal((await last('create')).projectId,'q');
  await post({...second,id:'s3',messages:[],seq:0});await post({type:'status',text:'',done:true});
  await post({...first,history:true,previous:true,earlier:1,canSend:false,messages:[{seq:1,text:'较长会话内容'.repeat(400),role:'user'}]});
  await click('later');assert.equal((await last('earlier')).move,'back');
  await post({...first,title:'一个超长的会话名称'.repeat(40),model:'long-model-name'.repeat(20)});
  await draft.fill('跨行消息\n'.repeat(130));
  for(const [width,height] of [[965,692],[768,560],[680,532],[515,480],[455,324],[340,355],[375,542]]){
    await page.setViewportSize({width,height});
    await shot('05-'+width);
  }
  await page.keyboard.press('Control+k');assert.equal(await page.locator('#search').isVisible(),true);
  await page.locator('#search').fill('访谈');await page.waitForTimeout(360);assert.equal((await last('catalog')).query,'访谈');
  await post({...list,query:'访谈',items:[items[1]]});await shot('06-narrow-search');
  await page.keyboard.press('Escape');await page.emulateMedia({reducedMotion:'reduce'});
  await post(active);await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0);
  check('history, creation, eight viewport sizes, keyboard search and zero reduced-motion animations');
  assert.deepEqual(errors,[]);
  check('no page errors or external requests');
} finally {
  if(out)writeFileSync(join(out,'workspace-browser.json'),JSON.stringify({scope:'mock bridge / Chromium',checks,screens,errors},null,2));
  await browser.close();
}
