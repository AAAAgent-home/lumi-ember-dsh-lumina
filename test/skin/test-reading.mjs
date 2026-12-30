import fs from 'node:fs';import assert from 'node:assert/strict';
const LF = String.fromCharCode(10);
const css = ['base-skin.css', 'dynamic.css', 'refinements.css']
  .map(f => fs.readFileSync(new URL('../../assets/' + f, import.meta.url), 'utf8')).join(LF);
const runtime = fs.readFileSync(new URL('../../lib/runtime.js', import.meta.url), 'utf8');
const line = (frag) => css.split(LF).find(l => l.includes(frag));

// Reading column: hold, fade, or open — and 'gradient' must actually be a gradient.
for (const mode of ['solid', 'gradient', 'open']) {
  assert.ok(css.includes('[data-lumina-reading=' + mode + '] [data-chat-flow]'), 'reading mode ' + mode + ' has a rule');
}
const grad = line('[data-lumina-reading=gradient]');
assert.ok(grad && grad.includes('linear-gradient(180deg'), 'the gradient mode really gradients');

// The mode comes from the runtime, so it is reachable from the appearance panel.
assert.ok(runtime.includes("select('readingVeil'"), 'the appearance panel exposes the reading switch');
assert.ok(runtime.includes("setAttr(doc.body,'data-lumina-reading',oneOf(merged.readingVeil,['solid','gradient','open'],'gradient'))") &&
  runtime.includes('if(node.getAttribute(key)!==value)node.setAttribute(key,value)'),
  'reading hook changes via the idempotent attribute writer');
const wallpaper=fs.readFileSync(new URL('../../assets/wallpaper.css',import.meta.url),'utf8');
for(const mode of ['solid','gradient','open']){
  assert.ok(wallpaper.includes('[data-lumina-reading='+mode+']:has(#lumina-scene[data-lm-wall])'),
    'reading mode on an illustrated scene '+mode);
}
assert.ok(runtime.includes("'data-lumina-reading']"), 'the hook is cleaned up on dispose');

// A maximised panel covers the chat with an opaque ground, but that ground never comes
// from painting the layer above content while the column is closed.
const tokens = line('[data-dsh-panel-host]') && line('[data-dsh-panel-host]').includes('--dsw-alias-bg-layer-1') ? line('[data-dsh-panel-host]') : null;
const tokenRule = css.split(LF).find(l => l.includes('[data-dsh-panel-host]') && l.includes('--dsw-alias-bg-layer-1'));
assert.ok(tokenRule, 'panel surfaces resolve to an opaque fill through tokens');
assert.ok(!/(^|;)background:/.test(tokenRule), 'the token rule does not paint the layer it is given');
const guarded = css.split(LF).find(l => l.includes('[data-rightbar-col]') && l.includes('[data-dsh-panel]') && l.includes('background:') && l.includes(':not(:has([data-rightbar-collapsed]))'));
assert.ok(guarded, 'the ground goes on the layer that holds the panel content, only while the column is open');
assert.ok(css.split(LF).some(l => l.includes(':has([data-rightbar-fullscreen]) [data-rightbar-fullscreen]') && l.includes('background:var(--lumina-paper)')), 'the frame under a maximised panel gets the opaque ground');
assert.ok(css.includes('has([data-rightbar-fullscreen]) :is(#lumina-scene'), 'the scene gives up to a maximised panel');

assert.ok(!css.split(LF).some(l => l.includes('[data-dsh-panel-host]') && l.includes('background:')), 'the host layer above content is never painted');
assert.ok(css.split(LF).some(l => l.includes('has([data-rightbar-fullscreen]) [data-chat-flow]') && l.includes('opacity:')), 'the chat gives way to a maximised panel');
console.log('READING_MODES_AND_FULLSCREEN_PANEL=PASS');
