// Browser-only cold-start adapter. No real credentials, host or conversation.
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROME_PATH||undefined});
const out=process.env.LM_UI_OUT;
if(out)mkdirSync(out,{recursive:true});
const checks=[],errors=[];
const origin='https://wall-start.example.invalid',base='/skin-assets/lumina-amber/';
const garden='lm-still-glasshouse',water='lm-still-aquarium',gardenPath='stills/lite/'+garden+'.webp',waterPath='stills/lite/'+water+'.webp';
const html='<!doctype html><meta charset="utf-8"><body data-ds-light-theme><div data-slot="sidebar"><div style="width:268px;display:flex;flex-direction:column"></div></div>'+
 '<main class="composerHero"><textarea aria-label="草稿"></textarea></main><script src="/client.js"></script>';
const images=files=>files.filter(s=>/^(?:stills|walls)\/(?!thumbs\/).*\.webp$|^(?:everyday|field)-observatory\.webp$/.test(s));
const videos=files=>files.filter(s=>s.endsWith('.mp4'));
function adapter({active=null,hint=null,ready=false,phase='loading',stored=true,overrides={},enabled=true,values={},denied=0,dormant=false,
  owner=null,delay=0,headDelay=0,headHang=false,headGate=false,ownerError=0,ownerNext=null,subagent=false,hang=false,noPublicList=false,testSlots=false}){
 if(stored){
   localStorage.setItem('lumina:standalone:v1',JSON.stringify({enabled,values:{sceneChoice:'wall-lm-still-glasshouse',wallpaperMode:'low',...values}}));
   localStorage.setItem('lumina:session-appearance:v2',JSON.stringify(overrides));
 }else{
   for(const method of ['getItem','setItem']){
     const original=Storage.prototype[method];
     Storage.prototype[method]=function(key,...args){
       if(key.startsWith('lumina:'))throw new DOMException('Synthetic storage unavailable','SecurityError');
       return original.call(this,key,...args);
     };
   }
 }
 const listeners=new Set(),cleanups=[];
 const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
 const current={getSnapshot:()=>active?{props:{sessionId:active}}:null,subscribe};
 const selection={getSnapshot:()=>hint?{sessionId:hint,...(subagent?{subagentAddress:{}}:{})}:{}};
 const list={getSnapshot:()=>({phase:ready?'ready':phase,byId:active?{[active]:{id:active,retainedBy:{mainView:1}}}:{}}),subscribe};
 const services={uiSession:{current,sessionStatus:{getSnapshot:()=>new Map()}},uiWorkspace:{selection},sessions:{list}};
 if(noPublicList)delete services.sessions;
 window.fixture={
   bind:id=>{active=id;ready=true;for(const fn of [...listeners])fn();},
   dispose:()=>{for(const f of cleanups.reverse())f();return listeners.size;},
   hint:id=>{hint=id;for(const fn of [...listeners])fn();},
   probes:0,settings:0,aborted:0,mounted:[],unexpected:[],slots:[],
 };
 const wait=ms=>new Promise(done=>setTimeout(done,ms));
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
 new MutationObserver(records=>{
   for(const r of records){
     const img=document.querySelector('#lumina-scene-image');
     if(img?.hasAttribute('src')&&img.checkVisibility()&&window.fixture.mounted.at(-1)!==img.src)window.fixture.mounted.push(img.src);
   }
 }).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['src','hidden']});
 window.fetch=denied||dormant||owner!==null?async(input,init)=>{
   if(input.endsWith('/skin.css')&&init?.method==='HEAD'){
     window.fixture.probes++;
     if(headHang&&window.fixture.probes===1){
       init.signal?.addEventListener('abort',()=>window.fixture.headAborted=true,{once:true});
       return new Promise(()=>{});
     }
     if(headGate)await new Promise(allow=>window.fixture.permitHead=allow);
     if(headDelay)await wait(headDelay);return new Response(null,{status:denied||200});
   }
   if(input==='/api/dsh/lumina-boot/claim')return json({play:false});
   if(input==='/api/dsh/lumina-suite'&&init?.method==='POST'&&init.credentials==='same-origin'&&init.cache==='no-store'&&init.headers['X-Lumina-Suite']){
     const {op,args}=JSON.parse(init.body);
     if(op==='revisions')return json({ok:true,result:{revision:1,metaRevision:0}});
     if(op==='settings'&&!Object.keys(args).length){
       const index=++window.fixture.settings;
       init.signal?.addEventListener('abort',()=>window.fixture.aborted++,{once:true});
       if(hang&&index===1)return new Promise(()=>{});
       if(delay&&index===1)await wait(delay);
       if(ownerError&&(index===1||ownerNext===null))return json({ok:false,message:'isolated settings error'},ownerError);
       return json({ok:true,result:{revision:1,metaRevision:0,definitions:[],presets:[],active:{},motion:'auto',modules:{manager:true,mascot:values.mascot===true,appearance:index===1||ownerNext===null?owner!==false:ownerNext}}});
     }
   }
   window.fixture.unexpected.push(input);throw Error('Unexpected activation attempt');
 }:undefined;
 const slots={
   inject(id,render){
     window.fixture.slots.push(id);
     if(testSlots&&id==='settings.section')render();
     return ()=>{if(id==='settings.section')window.fixture.settingsSlot=null;};
   },
   register(info,render){if(info.name==='settings.section')window.fixture.settingsSlot=render;},
 };
 const react={createElement:(type,props,...children)=>({type,props,children})};
 // Render one stateless settings snapshot to invoke its real retry callback.
 if(testSlots)Object.assign(react,{useId:()=>'mock',useRef:current=>({current}),useEffect(){},useLayoutEffect(){},
   useState:initial=>[typeof initial==='function'?initial():initial,()=>{}]});
 window.__ModuleLoader__={load({factory}){if(!dormant)factory(()=>react).apply({get:name=>services[name],slots,effect:callback=>cleanups.push(callback())});}};
}
async function run(label,opts,exercise){
 const files=[],page=await browser.newPage({viewport:{width:1260,height:790},locale:'zh-CN',reducedMotion:opts.reduce?'reduce':'no-preference'});
 const stalled=[],requests=new EventEmitter();
 const requested=async file=>{
   if(!files.includes(file))await once(requests,file,{signal:AbortSignal.timeout(5000)});
 };
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>errors.push(e.message));
 const fulfill=(route,file)=>route.fulfill({path:join(root,'assets',file)}).catch(()=>{});
 const release=async()=>{for(const [route,file] of stalled.splice(0))await fulfill(route,file);};
 await page.route('**/*',async route=>{
   const {origin:host,pathname}=new URL(route.request().url());
   if(host===origin){
     if(pathname==='/'){
       const body=opts.noPublicList?html.replace('<body data-ds-light-theme>','<body data-ds-light-theme><div data-row-key="session:one" aria-current="page"></div>'):html;
       return route.fulfill({contentType:'text/html',body});
     }
     if(pathname==='/client.js')return route.fulfill({path:process.env.LM_WALL_CLIENT||join(root,'lib/client.js')});
     if(/^\/skin-assets\/lumina-amber\/(?:[a-z-]+\/)*[a-z0-9-]+\.(?:webp|png|svg|css|mp4)$/.test(pathname)){
       const file=pathname.slice(base.length);files.push(file);requests.emit(file);
       if(file===opts.lost&&files.filter(f=>f===file).length<=(opts.losses??1)){
         return route.fulfill({status:503,headers:{'cache-control':'no-store'},body:'synthetic transport reset'});
       }
       if([opts.stall].flat().includes(file)&&files.filter(f=>f===file).length<=(opts.stalls??Infinity)){stalled.push([route,file]);return;}
       return fulfill(route,file);
     }
   }
   errors.push('unexpected request '+pathname);return route.abort();
 });
 await page.addInitScript(adapter,opts);
 try{
   await page.goto(origin,{waitUntil:'domcontentloaded'});
   const bind=id=>page.evaluate(id=>window.fixture.bind(id),id);
   const check=src=>page.waitForFunction(src=>{
     const art=document.getElementById('lumina-scene-image');
     return art?.complete&&art.naturalWidth>0&&art.currentSrc.endsWith('/'+src)&&art.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
   },src);
   const show=()=>page.locator('.lumina-scene-control:visible').click();
   const panel=page.locator('#lumina-settings[open]');
   const set=(k,v)=>panel.locator('[data-key="'+k+'"]').selectOption(v);
   const shot=async()=>{if(out)await page.screenshot({path:join(out,label+'.png')});};
   await exercise({page,files,bind,check,show,panel,set,shot,release,requested});
   assert.deepEqual(await page.evaluate(()=>window.fixture.unexpected),[]);
   assert.equal(await page.evaluate(()=>window.fixture.dispose()),0);
   checks.push({label,images:images(files),videos:videos(files),thumbnails:files.filter(p=>p.includes('/thumbs/')).length});
   console.log('PASS',label);
 }finally{await release();await page.close();}
}
try{
 const overrides={one:{sceneChoice:'wall-'+water,outfit:'field'}};
 await run('parallel-styles-before-activation',{owner:true,headGate:true},async({page,requested,files,check})=>{
   await Promise.all([requested('skin.css'),requested('suite.css'),requested(gardenPath)]);
   assert.equal(await page.evaluate(()=>window.fixture.probes),1);
   assert.equal(await page.locator('link[rel=stylesheet],#lumina-scene,.lm-side').count(),0);
   assert.equal(await page.locator('link[rel=preload][as=style]').count(),2);
   await page.evaluate(()=>window.fixture.permitHead());
   await check(gardenPath);
   assert.equal(files.filter(f=>f==='suite.css').length,1);
   assert.equal(files.filter(f=>f==='skin.css').length,1);
   assert.deepEqual(images(files),[gardenPath]);
   assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('link[rel=preload]').count(),0);
 });
 await run('lost-suite-style',{owner:true,lost:'suite.css',values:{mascot:true,displayRig:'holo'}},async({page,files,check,show,panel,shot})=>{
   await check(gardenPath);
   await page.waitForFunction(()=>document.querySelector('link[data-lm-suite]')?.sheet);
   assert.equal(files.filter(f=>f==='suite.css').length,2);
   assert.equal(await page.locator('link[data-lm-suite]').count(),1);
   assert.equal(await page.locator('#lumina-sidebar-mascot .lm-holo').evaluate(s=>getComputedStyle(s).pointerEvents),'none');
   await show();await panel.waitFor();await shot();
 });
 await run('lost-skin-style',{owner:true,lost:'skin.css',losses:2,values:{mascot:true}},async({page,files,check,show,panel})=>{
   await check(gardenPath);
   await page.waitForFunction(()=>document.getElementById('lumina-amber-style')?.sheet);
   assert.equal(files.filter(f=>f==='skin.css').length,3);
   assert.equal(await page.locator('#lumina-amber-style').count(),1);
   await show();await panel.waitFor();
 });
 await run('suite-style-manual-retry',{owner:true,testSlots:true,lost:'suite.css',losses:3},async({page,files,check})=>{
   await page.waitForFunction(()=>!!window.fixture.settingsSlot);
   assert.equal(await page.locator('link[rel=stylesheet],#lumina-scene,#lumina-settings,.lm-side').count(),0);
   assert.deepEqual(await page.evaluate(()=>window.fixture.slots),['settings.section']);
   assert.equal(files.filter(f=>f==='suite.css').length,3);
   assert.equal(await page.evaluate(()=>{
     const button=window.fixture.settingsSlot().children.find(n=>n.type==='button');
     button.props.onClick();button.props.onClick();return button.children[0];
   }),'重试加载流眄');
   await check(gardenPath);
   assert.equal(files.filter(f=>f==='suite.css').length,4);
   assert.equal(await page.locator('link[data-lm-suite]').count(),1);
   assert.equal(await page.evaluate(()=>window.fixture.probes),2);
 });
 await run('skin-style-manual-retry',{owner:true,testSlots:true,lost:'skin.css',losses:3},async({page,files,check,panel})=>{
   await page.getByText(/流眄外观样式加载失败/).first().waitFor();
   assert.equal(await page.locator('link[data-lm-suite]').count(),1);
   assert.equal(await page.locator('#lumina-scene,#lumina-settings').count(),0);
   await page.evaluate(async()=>{
     const view=window.fixture.settingsSlot();
     function findButton(n){
       if(n?.type==='button'&&n.children.includes('全局外观设置'))return n;
       return n?.children?.flat(Infinity).map(findButton).find(Boolean);
     }
     await findButton(view.type(view.props)).props.onClick();
   });
   await check(gardenPath);await panel.waitFor();
   assert.equal(files.filter(f=>f==='skin.css').length,4);
   assert.equal(await page.locator('#lumina-amber-style').count(),1);
 });
 await run('timeout-stalled-suite',{owner:true,stall:'suite.css',stalls:1},async({page,files,check,release})=>{
   page.setDefaultTimeout(8000);
   await check(gardenPath);
   await release();
   assert.equal(files.filter(f=>f==='suite.css').length,2);
   assert.equal(await page.locator('link[data-lm-suite]').count(),1);
   assert.equal(await page.locator('#lumina-amber-style').count(),1);
 });
 await run('abort-stalled-suite',{owner:true,stall:'suite.css'},async({page,release})=>{
   await page.waitForFunction(()=>document.querySelector('link[href$="/suite.css"]'));
   await page.waitForTimeout(100);
   assert.equal(await page.locator('[data-lm-launch],#lumina-scene,#lumina-settings').count(),0);
   await page.evaluate(()=>window.fixture.dispose());
   await release();await page.waitForTimeout(120);
   assert.equal(await page.locator('link[rel=stylesheet],link[rel=preload],#lumina-scene').count(),0);
   assert.deepEqual(await page.evaluate(()=>window.fixture.slots),[]);
 });
 await run('no-identity-from-parent-row',{owner:true,noPublicList:true,overrides,values:{mascot:true}},async({page,files,check,bind,show,panel})=>{
   await check(gardenPath);
   assert.deepEqual(images(files),[gardenPath]);
   assert.ok((await page.evaluate(()=>window.fixture.mounted)).every(p=>!p.includes(waterPath)));
   await show();
   assert.ok(await panel.getByRole('button',{name:'当前会话外观',exact:true}).isDisabled());
   await page.keyboard.press('Escape');await bind('one');await check(waterPath);
 });
 await run('stalled-guard',{owner:true,headHang:true},async({page,check})=>{
   await page.waitForTimeout(220);
   assert.equal(await page.locator('#lumina-scene').count(),0);
   await check(gardenPath);
   assert.equal(await page.evaluate(()=>window.fixture.probes),2);
   assert.equal(await page.evaluate(()=>window.fixture.headAborted),true);
 });
 await run('stale-global-hint',{owner:true,overrides,hint:'two'},async({page,bind,check})=>{
   await page.waitForTimeout(220);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind('one');await check(waterPath);
   assert.ok((await page.evaluate(()=>window.fixture.mounted)).every(src=>src.endsWith('/'+waterPath)));
 });
 await run('late-hint',{owner:true,overrides},async({page,files,bind,check})=>{
   await page.waitForTimeout(150);
   assert.deepEqual(images(files),[]);
   await page.evaluate(()=>window.fixture.hint('one'));
   await page.waitForTimeout(240);
   assert.deepEqual(images(files),[waterPath]);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind('one');await check(waterPath);
   assert.deepEqual(images(files),[waterPath]);
 });
 await run('cold-preload-lost',{owner:true,lost:gardenPath},async({page,files,check})=>{
   await check(gardenPath);
   assert.deepEqual(images(files),[gardenPath,gardenPath]);
   assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('#lumina-scene').getAttribute('data-wallpaper-status'),'illustration');
 });
 await run('low-motion-poster-lost',{lost:'walls/aurora.webp'},async({page,files,show,set,check})=>{
   await check(gardenPath);await show();await set('sceneChoice','wall-aurora');
   await page.waitForFunction(()=>document.querySelector('#lumina-scene')?.dataset.wallpaperStatus==='low');
   assert.deepEqual(images(files),[gardenPath,'walls/aurora.webp','walls/aurora.webp']);
   const first=files.findIndex(f=>f.endsWith('.mp4'));
   assert.ok(first>files.lastIndexOf('walls/aurora.webp'));
   assert.ok(videos(files).every(f=>f==='walls/aurora-low.mp4'));
 });
 await run('transient-image',{lost:waterPath},async({page,files,show,set,check,shot})=>{
   await check(gardenPath);await show();await set('sceneChoice','wall-'+water);
   await check(waterPath);
   assert.deepEqual(images(files),[gardenPath,waterPath,waterPath]);
   assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('#lumina-scene').getAttribute('data-poster-error'),null);
   await shot();
 });
 await run('cancel-poster-retry',{lost:waterPath,losses:99},async({page,files,show,set,check})=>{
   await check(gardenPath);await show();await set('sceneChoice','wall-'+water);
   await page.waitForFunction(()=>document.querySelector('#lumina-scene-image')?.style.visibility==='hidden');
   await set('sceneChoice','wall-'+garden);await check(gardenPath);
   await page.waitForTimeout(1350);
   assert.equal(images(files).filter(f=>f===waterPath).length,1);
   assert.deepEqual(videos(files),[]);
 });
 await run('bounded-poster-retry',{lost:waterPath,losses:99},async({page,files,show,set,check})=>{
   await check(gardenPath);await show();await set('sceneChoice','wall-'+water);
   await check('everyday-observatory.webp');await page.waitForTimeout(1250);
   assert.equal(images(files).filter(f=>f===waterPath).length,3);
   assert.equal(await page.locator('#lumina-scene').getAttribute('data-poster-error'),'true');
   assert.deepEqual(videos(files),[]);
 });
 for(const [name,ownerNext]of [['stalled-settings',true],['stalled-settings-disabled',false]]){
   await run(name,{owner:true,hang:true,ownerNext},async({page,files,check})=>{
     await page.waitForTimeout(250);
     assert.equal(await page.locator('#lumina-scene').count(),0);
     await page.waitForFunction(()=>window.fixture.slots.includes('sidebar.session.action'));
     if(ownerNext)await check(gardenPath);
     else assert.equal(await page.locator('#lumina-scene').count(),0);
     assert.ok(await page.evaluate(()=>window.fixture.slots.includes('settings.section')));
     assert.equal(await page.evaluate(()=>window.fixture.settings),2);
     assert.equal(await page.evaluate(()=>window.fixture.aborted),1);
     assert.deepEqual(videos(files),[]);
   });
 }
 await run('slow-other-session',{active:'one',overrides,stall:gardenPath},async({page,files,check,bind,release,shot})=>{
   await check(waterPath);await bind('two');await page.waitForTimeout(170);await shot();
   const old=await page.evaluate(()=>{
     const img=document.getElementById('lumina-scene-image');
     return img.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
   });
   assert.equal(old,false,'Previous session picture must not remain visible while the new one loads');
   await release();await check(gardenPath);assert.deepEqual(videos(files),[]);
 });
 await run('legacy-other-session',{active:'one',overrides:{one:{sceneChoice:'wide'}},values:{sceneChoice:'observatory'},stall:'everyday-observatory.webp'},async({page,files,check,bind,release})=>{
   await check('wide.webp');await bind('two');
   assert.equal(await page.locator('.lumina-scene-transition:not([hidden])').count(),0);
   await release();await check('everyday-observatory.webp');assert.deepEqual(videos(files),[]);
 });
 for(const [label,opts]of [['owner-disabled',{owner:false,delay:300}],['owner-error',{owner:true,ownerError:503}],
   ['guard-denied',{owner:true,denied:403,headDelay:200}],['stale-owner',{owner:true,ownerNext:false,delay:450}]]){
   await run(label,{...opts,values:{sceneChoice:'wall-aurora',wallpaperMode:'loop'}},async({page,files})=>{
     if(label==='stale-owner')await page.evaluate(()=>{
       const c=new BroadcastChannel('lumina-suite-v1');c.postMessage({type:'settings'});c.close();
     });
     await page.waitForTimeout(700);
     assert.equal(await page.locator('#lumina-scene,[data-dsh-lumina-amber]').count(),0);
     assert.deepEqual(await page.evaluate(()=>window.fixture.mounted),[]);
     assert.deepEqual(videos(files),[]);
   });
 }
 await run('aborted-before-settings',{owner:true,delay:400},async({page,files})=>{
   await page.evaluate(()=>window.fixture.dispose());await page.waitForTimeout(550);
   assert.ok(await page.evaluate(()=>window.fixture.aborted>0));
   assert.deepEqual(await page.evaluate(()=>window.fixture.slots),[]);
   assert.equal(await page.locator('link[rel=preload],#lumina-scene,#lumina-settings').count(),0);
   assert.deepEqual(videos(files),[]);
 });
 await run('retry-settings',{owner:true,ownerError:503,ownerNext:true},async({page,check})=>{
   await check(gardenPath);
   assert.equal(await page.evaluate(()=>window.fixture.settings),2);
   assert.ok(await page.evaluate(()=>['settings.section','sidebar.session.action'].every(id=>window.fixture.slots.includes(id))));
 });
 await run('same-background',{owner:true,hint:'one',overrides:{one:{sceneChoice:'wall-'+garden,outfit:'field'}}},async({page,files,bind,check})=>{
   await check(gardenPath);
   assert.equal(await page.evaluate(()=>window.fixture.settings),1);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
   await bind('one');await check(gardenPath);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'field');
   assert.deepEqual(images(files),[gardenPath]);assert.deepEqual(videos(files),[]);
 });
 await run('different-choices-same-file',{dormant:true,values:{sceneChoice:'auto'},overrides:{one:{sceneChoice:'observatory'}}},async({page,files})=>{
   await page.waitForTimeout(150);
   assert.deepEqual(images(files),['everyday-observatory.webp']);
   assert.equal(await page.locator('#lumina-scene').count(),0);
 });
 for(const [label,opts]of [['hint-missing',{}],['hint-subagent',{subagent:true,hint:'one'}]]){
   await run(label,{...opts,owner:true,overrides},async({page,files,bind,check})=>{
     await page.waitForTimeout(220);
     assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
     assert.deepEqual(images(files),[]);
     await bind('one');await check(waterPath);assert.deepEqual(images(files),[waterPath]);
   });
 }
 await run('restoring-different-session',{owner:true,hint:'one',overrides},async({page,files,bind,check})=>{
   await page.waitForTimeout(240);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind('two');await check(gardenPath);
   assert.ok((await page.evaluate(()=>window.fixture.mounted)).every(src=>src.endsWith('/'+gardenPath)));
   assert.deepEqual(videos(files),[]);
 });
 await run('re-enabled-by-owner',{owner:true,enabled:false,hint:'one',overrides},async({page,files,bind,check})=>{
   await page.waitForTimeout(180);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind('one');await check(waterPath);
   assert.deepEqual(images(files),[waterPath]);assert.deepEqual(videos(files),[]);
 });
 await run('chat-hidden-restore',{owner:true,hint:'one',overrides,values:{sceneDuringChat:false}},async({page,files,bind,check})=>{
   await page.waitForTimeout(170);await bind('one');await page.waitForTimeout(120);
   assert.deepEqual(images(files),[]);assert.deepEqual(videos(files),[]);
   await bind(null);await check(gardenPath);
 });
 await run('decorations-disabled',{values:{outfit:'field',mascot:false,artwork:false}},async({page,files,check})=>{
   await check(gardenPath);await page.waitForTimeout(130);
   assert.equal(await page.locator('#lumina-portrait[src],#lumina-chibi[src]').count(),0);
   assert.deepEqual(files.filter(x=>/^(?:(?:field|everyday)-mascot-|field-portrait\.webp|everyday\.webp)/.test(x)),[]);
   assert.deepEqual(images(files),[gardenPath]);assert.deepEqual(videos(files),[]);
 });
 await run('unused-module',{dormant:true},async({page,files})=>{
   await page.waitForTimeout(150);
   assert.equal(await page.locator('link[rel=preload]').count(),3);
   assert.equal(await page.locator('link[rel=stylesheet],#lumina-scene,#lumina-settings').count(),0);
   assert.deepEqual(images(files),[gardenPath]);assert.deepEqual(videos(files),[]);
   await page.waitForFunction(()=>!document.querySelector('link[rel=preload]'));
   assert.equal(await page.locator('[data-dsh-lumina-amber]').count(),0);
 });
 await run('pending-identity',{dormant:true,overrides},async({page,files})=>{
   await page.waitForTimeout(160);
   assert.equal(await page.locator('link[rel=preload][as=image]').count(),0);
   assert.deepEqual(images(files),[]);assert.deepEqual(videos(files),[]);
 });
 await run('session-confirmed',{hint:'one',overrides,values:{sceneChoice:'wall-aurora'}},async({page,files,bind,check,shot})=>{
   await page.waitForTimeout(260);
   assert.deepEqual(images(files),[waterPath]);assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   assert.equal(await page.locator('#lumina-scene video').count(),0);
   await bind('one');await check(waterPath);await shot();
   assert.deepEqual(images(files),[waterPath]);assert.equal(await page.locator('#lumina-scene video').count(),0);
   await bind(null);await check('walls/aurora.webp');
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
 });
 await run('no-session',{ready:true,hint:'one',overrides},async({page,files,check,show,panel})=>{
   await check(gardenPath);await show();
   assert.ok(await panel.getByRole('button',{name:'当前会话外观',exact:true}).isDisabled());
   assert.deepEqual(images(files),[gardenPath]);assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
 });
 await run('abandoned-restore',{hint:'one',overrides},async({page,files,bind,check})=>{
   await page.waitForTimeout(110);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind(null);await check(gardenPath);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
   assert.deepEqual(videos(files),[]);
 });
 await run('timed-out-restore',{hint:'one',phase:null,overrides},async({page,files,check})=>{
   await page.waitForTimeout(200);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await check(gardenPath);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
   assert.deepEqual(videos(files),[]);
 });
 await run('slow-host-restore',{hint:'one',overrides},async({page,files,check,bind})=>{
   await page.waitForTimeout(13250);assert.deepEqual(images(files),[waterPath]);
   assert.equal(await page.locator('#lumina-scene-image').getAttribute('src'),null);
   await bind('one');await check(waterPath);assert.deepEqual(images(files),[waterPath]);
 });
 await run('manual-before-restore',{hint:'one',overrides},async({files,show,set,check})=>{
   await show();await set('sceneChoice','wall-lm-still-piano');await check('stills/lite/lm-still-piano.webp');
   assert.deepEqual(images(files),[waterPath,'stills/lite/lm-still-piano.webp']);
   assert.deepEqual(videos(files),[]);
 });
 await run('bound-beats-hint',{active:'two',hint:'one',overrides:{...overrides,two:{sceneChoice:'wide',outfit:'field'}}},async({files,check})=>{
   await check('field-wide.webp');assert.ok(files.includes('field-wide.webp'));
   assert.deepEqual(images(files),[]);assert.deepEqual(videos(files),[]);
 });
 await run('reduce-motion',{reduce:true,values:{sceneChoice:'wall-aurora',wallpaperMode:'loop'}},async({page,files,check})=>{
   await check('walls/aurora.webp');assert.deepEqual(videos(files),[]);
   assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:standalone:v1')).values.wallpaperMode),'loop');
 });
 await run('untrusted-wall-choice',{values:{sceneChoice:'../../private/session.json',outfit:'../',stillQuality:'../../'}},async({files,check})=>{
   await check('everyday-observatory.webp');assert.deepEqual(images(files),['everyday-observatory.webp']);
   assert.deepEqual(videos(files),[]);
 });
 await run('gallery-late-image',{stall:gardenPath},async({page,files,show,panel,set,check,release,shot})=>{
   await page.waitForTimeout(160);assert.deepEqual(images(files),[gardenPath]);
   assert.deepEqual(files.filter(p=>p.includes('/thumbs/')),[]);
   await show();
   await page.waitForFunction(()=>[...document.querySelectorAll('[data-lm-wall-choice] img')].filter(n=>n.complete&&n.naturalWidth>0).length===12);
   assert.equal(files.filter(p=>p.includes('/thumbs/')).length,12);
   assert.deepEqual(images(files),[gardenPath]);
   await set('sceneChoice','wall-'+water);await check(waterPath);
   await release();await page.waitForTimeout(170);await check(waterPath);
   assert.deepEqual(images(files),[gardenPath,waterPath]);assert.deepEqual(videos(files),[]);
   for(const mode of ['auto','loop','low'])await set('wallpaperMode',mode);
   await page.waitForTimeout(100);assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('#lumina-scene video').count(),0);
   await panel.getByRole('button',{name:'关闭',exact:true}).click();await shot();
 });
 await run('video-in-flight',{values:{sceneChoice:'wall-aurora'},stall:['walls/aurora-low.mp4','walls/train-low.mp4']},async({page,files,show,set,check,release,shot,requested})=>{
   await Promise.all([check('walls/aurora.webp'),requested('walls/aurora-low.mp4')]);await shot();
   assert.ok(videos(files).includes('walls/aurora-low.mp4'));
   await show();await set('sceneChoice','wall-'+water);await check(waterPath);
   const n=videos(files).length;
   await release();await page.waitForTimeout(260);await check(waterPath);
   assert.equal(videos(files).length,n);assert.equal(await page.locator('#lumina-scene video').count(),0);
   assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:standalone:v1')).values.wallpaperMode),'low');
   // Hold the new video as well. Its local request and poster decoding
   // arrive on independent queues, and both must precede video playback.
   await set('sceneChoice','wall-train');
   await Promise.all([check('walls/train.webp'),requested('walls/train-low.mp4')]);
   assert.ok(videos(files).includes('walls/train-low.mp4'));
   await release();
 });
 await run('blocked-storage',{stored:false},async({page,files,check,show,panel,set})=>{
   await check('everyday-observatory.webp');await show();await set('sceneChoice','wall-'+water);await check(waterPath);
   assert.match(await panel.locator('header p').innerText(),/未保存/);
   assert.deepEqual(videos(files),[]);
 });
 await run('hidden-background',{values:{scene:false,outfit:'field',motionEdition:'h3'}},async({page,files,show,panel,check})=>{
   await page.waitForTimeout(150);assert.deepEqual(images(files),[]);assert.deepEqual(videos(files),[]);
   assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'field');
   assert.equal(await page.evaluate(()=>localStorage.getItem('lumina:global-edition:v1')),'h3');
   await show();await panel.locator('[data-key=scene]').check();await check(gardenPath);
 });
 for(const [label,opts]of [['disabled',{enabled:false}],['quiet',{values:{quiet:true}}],...[401,403,404].map(denied=>['activation-'+denied,{denied}])]){
   await run(label,opts,async({page,files})=>{
     await page.waitForTimeout(240);assert.deepEqual(videos(files),[]);
     if(opts.denied){
       assert.equal(await page.evaluate(()=>window.fixture.probes),1);
       assert.equal(await page.locator('link[rel=stylesheet],link[rel=preload],#lumina-settings').count(),0);
     }else assert.deepEqual(images(files),[]);
     if(!opts.values)assert.equal(await page.locator('#lumina-scene').count(),0);
   });
 }
 assert.deepEqual(errors,[]);
}finally{
 if(out)writeFileSync(join(out,'wall-start-browser.json'),JSON.stringify({scope:'synthetic adapter, bundled client, Chromium',checks,errors},null,2));
 await browser.close();
}
