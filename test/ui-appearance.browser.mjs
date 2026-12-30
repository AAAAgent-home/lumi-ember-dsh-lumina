// Synthetic adapter for cases that an ordinary DSH boot cannot select
// deterministically, including an absent main view and unavailable storage.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROME_PATH||undefined});
const out=process.env.LM_UI_OUT;
if(out)mkdirSync(out,{recursive:true});
const results=[],errors=[];
try{
 const page=await browser.newPage({viewport:{width:1280,height:820},locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));
 const record=label=>{results.push(label);console.log('PASS',label);};
 const shot=async name=>{if(out)await page.screenshot({path:join(out,name+'.png')});};
 const origin='https://lumina-appearance.example.invalid';
 const html='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/skin-assets/lumina-amber/suite.css">'+
   '<body data-ds-light-theme><div data-slot="sidebar"><div style="width:268px;display:flex;flex-direction:column"></div></div>'+
   '<main class="composerHero"><textarea aria-label="草稿"></textarea></main><script src="/client.js"></script>';
 await page.route('**/*',route=>{
   const {origin:host,pathname}=new URL(route.request().url());
   if(host===origin){
     if(pathname==='/')return route.fulfill({contentType:'text/html',body:html});
     if(pathname==='/client.js')return route.fulfill({path:join(root,'lib/client.js')});
     if(/^\/skin-assets\/lumina-amber\/(?:[a-z-]+\/)*[a-z0-9-]+\.(?:webp|png|svg|css)$/.test(pathname))
       return route.fulfill({path:join(root,'assets',pathname.split('/lumina-amber/')[1])});
   }
   errors.push('unexpected request '+pathname);return route.abort();
 });
 await page.addInitScript(()=>{
   let key=null,blocked=false,active=false;
   const listeners=new Set(),cleanups=[];
   const current={getSnapshot:()=>key?{props:{sessionId:key}}:null,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
   const ui={current,sessionStatus:{getSnapshot:()=>new Map(key?[[key,{running:active}]]:[])}};
   const store=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
     if(blocked&&k.startsWith('lumina:'))throw new DOMException('Synthetic storage error','QuotaExceededError');
     return store.call(this,k,v);
   };
   window.fetch=undefined;
   window.fixture={
     change:(next,busy=false)=>{key=next;active=busy;for(const fn of listeners)fn();},
     fail:next=>{blocked=next;},
     dispose:()=>{for(const callback of cleanups.reverse())callback();return listeners.size;}
   };
   window.__ModuleLoader__={load({factory}){
     const plugin=factory();
     plugin.apply({get:name=>name==='uiSession'?ui:null,effect:callback=>cleanups.push(callback())});
   }};
 });
 await page.goto(origin);
 const trigger=page.locator('.lumina-scene-control');
 const modal=page.locator('#lumina-settings[open]');
 const header=modal.locator('header p');
 const session=modal.getByRole('button',{name:'当前会话外观',exact:true});
 const local=modal.locator('[data-appearance-key=outfit]');
 const global=modal.locator('[data-key=outfit]');
 const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lumina:session-appearance:v2')||'{}'));
 await trigger.click();assert.ok(await session.isDisabled());
 assert.match(await header.innerText(),/打开会话后/);await shot('01-no-session');
 // Request a palette change in the same task as style resolution, before
 // Chromium has advanced the independent hover transitions on buttons.
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>document.documentElement.dataset.lmMotion='auto');
 for(const theme of ['dark','light','dark','auto']){
   const values=await modal.locator('[data-key=theme]').evaluate((n,theme)=>{
     const nodes=[n.closest('dialog'),document.querySelector('#lumina-settings nav button:not([aria-current])'),
       document.querySelector('#lumina-settings [data-lm-wall-choice]:not([aria-pressed=true])')];
     const colors=()=>nodes.map(x=>getComputedStyle(x).color);
     colors();n.value=theme;n.dispatchEvent(new Event('change',{bubbles:true}));
     return colors();
   },theme);
   const color=theme==='dark'?'rgb(246, 251, 253)':'rgb(34, 36, 53)';
   assert.deepEqual(values,[color,color,color]);
 }
 await page.waitForFunction(()=>!document.body.hasAttribute('data-lumina-palette-swap'));
 assert.match(await session.evaluate(n=>getComputedStyle(n).transitionProperty),/color/);
 await page.emulateMedia({reducedMotion:'reduce'});
 record('palette switch commits text and panel together, then restores hover transitions');
 await global.selectOption('field');assert.deepEqual(await prefs(),{});
 record('no session permits global edits only and never creates a shared override');
 await page.evaluate(()=>window.fixture.change('one',true));await session.click();
 await local.selectOption('everyday');
 assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'everyday');
 assert.equal((await prefs()).one.outfit,'everyday');
 record('explicit change applies during running state without changing the task');
 await page.evaluate(()=>window.fixture.fail(true));await local.selectOption('field');
 assert.equal(await local.inputValue(),'everyday');assert.match(await header.innerText(),/未保存/);
 assert.equal((await prefs()).one.outfit,'everyday');await shot('02-save-failed');
 await page.evaluate(()=>window.fixture.fail(false));
 await page.evaluate(()=>window.fixture.change('two'));
 assert.equal(await modal.getAttribute('data-scope'),'global');
 assert.equal(await page.locator('body').getAttribute('data-lumina-outfit'),'field');
 assert.equal((await prefs()).two,undefined);
 record('failed session storage reverts the edited control and scope changes cannot write a different session');
 await page.evaluate(()=>window.fixture.fail(true));await global.selectOption('everyday');
 assert.match(await header.innerText(),/未保存/);
 await page.evaluate(()=>window.fixture.fail(false));await global.selectOption('field');
 assert.match(await header.innerText(),/已保存/);
 await session.click();await page.evaluate(()=>window.fixture.change(null));assert.ok(await session.isDisabled());
 await modal.getByRole('button',{name:'停用外观'}).click();
 assert.equal(await trigger.count(),0);assert.ok(await session.isDisabled());
 await modal.getByRole('button',{name:'启用外观'}).click();
 await page.evaluate(()=>window.fixture.change('one'));
 for(let i=0;i<6;i++){
   await session.click();await page.keyboard.press('Escape');
   assert.equal(await modal.getAttribute('data-scope'),'global');
   assert.equal(await session.evaluate(n=>n===document.activeElement),true);
 }
 assert.equal(await trigger.count(),1);assert.equal(await page.locator('.lumina-compact-appearance-trigger').count(),1);
 record('suspend, remount and six consecutive Back operations retain exactly one set of controls');
 await page.keyboard.press('Escape');assert.equal(await modal.count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.dispose()),0);
 assert.equal(await page.locator('#lumina-settings,.lumina-scene-control,.lumina-compact-appearance-trigger').count(),0);
 record('global save failure and recovery, disappearing identity, teardown and unsubscription');
 assert.deepEqual(errors,[]);
}finally{
 if(out)writeFileSync(join(out,'appearance-browser.json'),JSON.stringify({scope:'synthetic adapter, bundled client, Chromium',results,errors},null,2));
 await browser.close();
}
