import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {apply, claimBoot} from '../../lib/index.js';

// The startup intro now lives inside this package alone: one entry, one enable, one claim marker.
const routes = [];
const commands = [];
const services = {
  webServer: { register: (route) => { routes.push(route); return () => {}; } },
  connection: { fetch: { register: (command) => { commands.push(command); return () => {}; } } },
  workspaceRegistry: { archivedSessionIds: [], list: () => [] },
  sessionPersistence: { stat: async () => undefined },
  sessionProjectionCache: { cachedSnapshot: () => undefined },
  logger: { info() {} }
};
apply({ inject(_names, fn) { fn({ effect: (f) => f(), get: (name) => services[name] }); } });

const bootCommand=commands.find(c=>c.path==='/api/dsh/lumina-boot/claim');
assert.equal(commands.filter(c=>c.path==='/api/dsh/lumina-boot/claim').length, 1, 'the intro claim is a connection command, not an asset route');
assert.equal(bootCommand.path, '/api/dsh/lumina-boot/claim');
assert.deepEqual(bootCommand.methods, ['POST']);
assert(routes.some(r => r.path === '/skin-assets/lumina-boot'), 'intro assets belong to this package');
assert(routes.every(r => !r.path.endsWith('/')), 'DSH prefix paths must not end with slash');

async function asset(url, method = 'GET', headers = {}) {
  const route = routes.find(r => r.path === '/skin-assets/lumina-boot');
  const response=await route.resource(new Request('http://localhost'+url,{method,headers}));
  return {code:response.status,headers:Object.fromEntries(response.headers),bytes:method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer())};
}

assert.equal((await asset('/skin-assets/lumina-boot/../../package.json')).code, 404, 'fixed whitelist only; browser supplies no path');
assert.equal((await asset('/skin-assets/lumina-boot/awakening.mp4', 'POST')).code, 405);
assert.equal((await asset('/skin-assets/lumina-boot/field-poster.webp', 'HEAD')).bytes, undefined);
const range = await asset('/skin-assets/lumina-boot/field-awakening.mp4', 'GET', { range: 'bytes=0-99' });
assert.equal(range.code, 206);
assert.equal(range.bytes.length, 100);

async function claim(headers, method = 'POST') {
  const res = await bootCommand.fetch({ method, headers: new Headers(headers) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const valid = { 'x-lumina-boot': 'claim', 'sec-fetch-site': 'same-origin' };
assert.equal((await claim(valid, 'GET')).status, 405, 'reading never changes playback state');
assert.equal((await claim({ 'x-lumina-boot': 'other', 'sec-fetch-site': 'same-origin' })).status, 403);
assert.equal((await claim({ 'x-lumina-boot': 'claim', 'sec-fetch-site': 'cross-site' })).status, 403);
assert.equal((await claim(valid)).body?.play, true, 'first claim in this process plays once');
assert.equal((await claim(valid)).body?.play, false, 'refresh, reload and window reopen do not replay');
assert.equal(claimBoot(), false, 'the route and the module share one marker');

const here = new URL('../../lib/index.js', import.meta.url).href;
const reloaded = await import(here + '?reload');
assert.equal(reloaded.claimBoot(), false, 'the marker survives a plugin reload in the same process');
const fresh = spawnSync(process.execPath, ['--input-type=module', '-e', 'import {claimBoot} from ' + JSON.stringify(here) + ';console.log(claimBoot())'], { encoding: 'utf8' });
assert.equal(fresh.status, 0);
assert.equal(fresh.stdout.trim(), 'true', 'a new process may claim again');

console.log('BOOT_INTEGRATED_ROUTES_CLAIM_AND_RANGE=PASS');
