// 全量回归入口（阶段 07）。依次执行构建一致性检查、原皮肤回归、套件测试与维护工具，
// 汇总退出码。仅在隔离环境运行；不触碰日常 .dsh。
import { spawn } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, shell: false, ...opts });
    let out = '';
    child.stdout?.on('data', d => { out += d; });
    child.stderr?.on('data', d => { out += d; });
    child.on('close', (code) => resolve({ code, out: out.trim() }));
    child.on('error', (err) => resolve({ code: -1, out: String(err) }));
  });
}

const portable = process.argv.includes('--portable');
const results = [];
function record(name, code, tail) {
  results.push({ name, code, tail });
  console.log(`${code === 0 ? 'PASS' : 'FAIL'}  ${name}  (exit ${code})  ${tail}`);
}

// 1) 构建一致性
{
  const r = await run('python', ['build.py', '--check']);
  record('build.py --check', r.code, r.out.split('\n').pop() || '');
}

// 2) 保留旧皮肤的独立回归，移动测试文件时不能静默漏测。
const skinDir = join(ROOT, 'test', 'skin');
const skinTests = readdirSync(skinDir).filter(f => /^test-.*\.mjs$/.test(f)).sort();
const expected = ["archive-images", "archive-read", "boot", "compact", "dynamics", "layers", "reading", "reorder", "settings", "signals", "skin", "state"];
for (const name of expected) {
  if (!skinTests.includes('test-' + name + '.mjs')) throw new Error('Missing regression file: ' + name);
}
for (const t of skinTests) {
  const r = await run('node', [join(skinDir, t)]);
  record(t, r.code, r.code===0 ? r.out.split('\n').pop() || '' : r.out.slice(-1100));
}

// 3) 套件测试（test/*.test.mjs，用 node --test）
const testDir = join(ROOT, 'test');
if (existsSync(testDir)) {
  const native = new Set(['dsh-trees.test.mjs','git-transfer.test.mjs']);
  if (portable) console.log('PORTABLE ONLY. Excludes native Git and filesystem link tests: ' + [...native].join(', '));
  const suiteTests = readdirSync(testDir).filter(f => f.endsWith('.test.mjs') && (!portable || !native.has(f))).sort();
  if (suiteTests.length) {
    // Optional cap for machines that are also rendering visual assets.
    const limit = process.env.LUMINA_TEST_CONCURRENCY;
    if (limit && !/^[1-9][0-9]?$/.test(limit)) throw new Error('invalid test concurrency');
    const opts = limit ? ['--test-concurrency=' + limit] : [];
    const r = await run('node', ['--test', ...opts, ...suiteTests.map(f => join('test', f))]);
    const totals=r.out.split('\n').filter(line=>/(?:^|\s)(?:tests|pass|fail|cancelled|skipped|todo|duration_ms) \d+/.test(line)).slice(-7);
    record(`suite (${suiteTests.length} files${portable ? ', portable' : ''})`,r.code,(totals.length?totals:r.out.split('\n').slice(-4)).join(' | '));
    if(r.code!==0)console.log(r.out);
  } else {
    console.log('NOTE  no suite tests yet');
  }
}

// 4) 维护工具离线回归
{
  const r = await run('python', [join(skinDir,'test-maintenance.py')]);
  record('test-maintenance.py', r.code, r.out.split('\n').pop() || '');
}

const failed = results.filter(r => r.code !== 0);
console.log(`\nSUMMARY  ${results.length - failed.length}/${results.length} passed` + (failed.length ? `  failed: ${failed.map(f => f.name).join(', ')}` : ''));
process.exit(failed.length ? 1 : 0);
