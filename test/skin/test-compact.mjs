import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const SL = String.fromCharCode(47);

const created = [];
class Element {
 constructor(){this.children=[];this.attrs=new Map();this.parent=null;this.style={setProperty(k,v){this[k]=v;}};this.classList={s:new Set(),add(c){this.s.add(c);},has(c){return this.s.has(c);},toggle(c,on){if(on)this.s.add(c);else this.s.delete(c);return !!on;}};}
 set className(v){String(v).split(/\s+/).filter(Boolean).forEach(c=>this.classList.add(c));}
 append(...n){for(const c of n){this.children.push(c);c.parent=this;}}
 before(n){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),0,n);n.parent=this.parent;}
 setAttribute(k,v){this.attrs.set(k,v);}
 getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null;}
 addEventListener(){} removeEventListener(){} focus(){}
 querySelector(){return null;} querySelectorAll(){return [];}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
}

const body=new Element();
const rail=new Element();
const doc={body,createElement:(tag)=>{const n=new Element();created.push(n);return n;},querySelector:(sel)=>sel.includes('sidebar')?rail:null,querySelectorAll:()=>[],addEventListener(){},hasFocus:()=>false,hidden:false};
const win={localStorage:{getItem:()=>null,setItem(){}},matchMedia:()=>({matches:false,addEventListener(){}}),setInterval:()=>0,clearInterval(){},clearTimeout(){},addEventListener(){},removeEventListener(){},performance:{now:()=>0},CustomEvent:class{constructor(t,i){this.type=t;this.detail=i&&i.detail;}}};
win.document=doc;doc.defaultView=win;

const sandbox={window:win,document:doc,performance:win.performance,CustomEvent:win.CustomEvent};
for(const f of ['state.js','signals.js','runtime.js'])vm.runInNewContext(fs.readFileSync(new URL('../../lib/'+f,import.meta.url),'utf8'),sandbox);

const scene=new Element();scene.ownerDocument=doc;
const chibi=new Element();const mascot=new Element();
const dynamics=sandbox.window.LuminaDynamics.mount({get:()=>null},{scene,sceneImage:new Element(),mascot,chibi,base:SL+SL+'skin-assets'+SL+'lumina-amber'+SL});
const trigger=created.find(n=>n.classList.has('lumina-compact-appearance-trigger'));
assert.ok(trigger,'the appearance entry exists');
const label=trigger.children.find(n=>n.classList.has('lumina-compact-appearance-label'));
const icon=trigger.children.find(n=>n.classList.has('lumina-manager-icon'));
assert.equal(label.textContent,'全局外观');
assert.equal(icon.getAttribute('aria-hidden'),'true');
assert.equal(trigger.getAttribute('aria-label'),'全局外观');
assert.equal(trigger.getAttribute('aria-controls'),'lumina-settings');
assert.equal(trigger.getAttribute('aria-haspopup'),'dialog');
assert.equal(created.find(n=>n.classList.has('lumina-scene-control')).textContent,'全局外观');
assert.ok(String(icon.style['--lumina-action-icon']).includes('settings.svg'),'icon comes from the fixed asset list');

// A member of the rail: it collapses with the sidebar instead of covering the session title.
dynamics.placeCompact(rail,140);
assert.equal(trigger.parent,rail);
assert.equal(trigger.classList.has('is-fallback'),false);
assert.equal(trigger.classList.has('is-icon-only'),false);
dynamics.placeCompact(rail,80);
assert.equal(trigger.classList.has('is-icon-only'),true);
dynamics.placeCompact(null,undefined);
assert.equal(trigger.parent, body, 'only an unmeasurable slot falls back to an overlay');
assert.equal(trigger.classList.has('is-fallback'),true);
dynamics.placeCompact(rail,140);
assert.equal(trigger.parent,rail);

// Guard: the base rule is a rail member; a fixed overlay is allowed only for the fallback case.
const css=fs.readFileSync(new URL('../../assets/refinements.css',import.meta.url),'utf8');
const baseRule=css.split(/\r?\n/).find(l=>l.startsWith('.lumina-compact-appearance-trigger{'));
assert.ok(baseRule && baseRule.includes('display:none') && !baseRule.includes('position:fixed'), 'no page overlay by default');
assert.ok(css.includes('body[data-lumina-sidebar-collapsed=true] .lumina-compact-appearance-trigger{display:flex}'), 'shown only while collapsed');
assert.ok(css.includes('.lumina-compact-appearance-trigger.is-icon-only .lumina-compact-appearance-label{display:none}'));
assert.ok(css.includes('.lumina-compact-appearance-trigger.is-fallback{position:fixed;left:12px;top:12px;z-index:40}'));
assert.ok(css.includes('html[data-windows-titlebar]:has(')&&css.includes('--dsh-windows-menu-start:120px')&&
   css.includes('position:fixed;left:84px')&&css.includes('app-region:no-drag'),'reserve an independent Windows caption button');
assert.ok(fs.readFileSync(new URL('../../lib/client-base.js',import.meta.url),'utf8').includes('dynamics?.placeCompact(pane,width)'), 'sync hands the entry to the measured rail');

console.log('COMPACT_ENTRY_BELONGS_TO_THE_RAIL=PASS');
