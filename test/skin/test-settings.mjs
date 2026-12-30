import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../../lib/client.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../../lib/client-base.js', import.meta.url), 'utf8');
const standalone = await readFile(new URL('../../lib/standalone.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../../assets/skin.css', import.meta.url), 'utf8');

assert.ok(!client.includes('lumina-control-dock'), 'floating dock must not ship');
assert.ok(!css.includes('#lumina-control-dock'), 'floating dock CSS must not ship');
assert.ok(standalone.includes('window.__luminaGlobalSettings=api'), 'integrated settings API is exposed');
assert.ok(source.includes("ctx.slots.inject('settings.section'"), 'native settings.section is registered');
assert.ok(source.includes("id:'lumina-amber'") && source.includes("label:'流眄'"), 'settings entry is labelled 流眄');
const settings=await readFile(new URL('../../lib/suite-settings.js', import.meta.url), 'utf8');
const suiteCSS=await readFile(new URL('../../assets/suite.css', import.meta.url), 'utf8');
assert.ok(source.includes('createLuminaSettings(suite)') && client.replace(/\r\n/g,'\n').includes(settings.trim().replace(/\r\n/g,'\n')),'native section uses bundled preset editor');
assert.ok(settings.includes('aria-checked')&&settings.includes('toggle(def')&&settings.includes('模块开关'),'native switch is controllable');
assert.ok(settings.includes("全局外观设置")&&settings.includes("api.openAppearance()"),'legacy controls remain reachable');
assert.ok(suiteCSS.includes('.lm-set-track')&&suiteCSS.includes('.lm-set-button'),'native controls ship independently from skin');
assert.ok(css.includes('.lumina-settings-section'), 'native settings section styling ships');

console.log('LUMINA_SETTINGS_INTEGRATION=PASS');
