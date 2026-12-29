import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('./lib/client.js', import.meta.url), 'utf8');
const source = await readFile(new URL('./lib/client-base.js', import.meta.url), 'utf8');
const standalone = await readFile(new URL('./lib/standalone.js', import.meta.url), 'utf8');
const css = await readFile(new URL('./assets/skin.css', import.meta.url), 'utf8');

assert.ok(!client.includes('lumina-control-dock'), 'floating dock must not ship');
assert.ok(!css.includes('#lumina-control-dock'), 'floating dock CSS must not ship');
assert.ok(standalone.includes('window.__luminaGlobalSettings=api'), 'integrated settings API is exposed');
assert.ok(source.includes("ctx.slots.inject('settings.section'"), 'native settings.section is registered');
assert.ok(source.includes("id:'lumina-amber'") && source.includes("label:'流眄'"), 'settings entry is labelled 流眄');
assert.ok(source.includes("enabled?'停用流眄':'启用流眄'"), 'settings section exposes the enable toggle');
assert.ok(source.includes("'流眄设置'"), 'settings section keeps the full appearance-settings entry');
assert.ok(source.includes("style:styles.switch") && source.includes("style:styles.open"), 'settings controls retain usable inline styles when the skin is disabled');
assert.ok(css.includes('.lumina-settings-section'), 'native settings section styling ships');

console.log('LUMINA_SETTINGS_INTEGRATION=PASS');
