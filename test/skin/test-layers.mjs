import fs from 'node:fs';import assert from 'node:assert/strict';
const LF = String.fromCharCode(10);
const css = ['base-skin.css', 'dynamic.css', 'refinements.css']
  .map(f => fs.readFileSync(new URL('../../assets/' + f, import.meta.url), 'utf8')).join(LF);

const rootZ = Number((css.match(/body\[data-dsh-lumina-amber\] #root\{[^}]*z-index:(\d+)/) || [])[1]);
assert.equal(rootZ, 1, 'the content layer anchor is #root at z-index 1');

// Body-level decoration must never resolve above the content it floats over.
const decoration = ['#lumina-scene', '#lumina-circuit-frame', '#lumina-amber-art', '#lumina-amber-brand'];
const offenders = css.split(LF).filter(l => l.includes('{') && l.includes('z-index:'))
  .filter(l => decoration.some(d => l.includes(d)) && Number(l.match(/z-index:(\d+)/)[1]) > rootZ);
assert.deepEqual(offenders, [], 'decoration must not paint over app content');

assert.ok(css.includes('body[data-dsh-lumina-amber]:has([data-rightbar-fullscreen]) :is(#lumina-circuit-frame,#lumina-amber-brand){display:none}'), 'the fullscreen right panel keeps its own ground');
assert.ok(css.includes('body[data-dsh-lumina-amber]:has([data-rightbar-fullscreen]) [data-chat-flow]{--lumina-reading-alpha:92%}'), 'reading stays readable under a fullscreen panel');

console.log('DECORATION_STAYS_BEHIND_CONTENT=PASS');
