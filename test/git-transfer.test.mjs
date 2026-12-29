// Uses the installed Git executable, synthetic repositories only. The
// checkout callback emulates DSH's host boundary, not its authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  writeFileSync, symlinkSync, linkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createGitWorktreeService } from '../suite/git-worktree.js';
import { parseWorktreeList, realGitPath } from '../suite/git-porcelain.js';

process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_TERMINAL_PROMPT = '0';
process.env.HOME = process.env.XDG_CONFIG_HOME = join(tmpdir(), 'empty-git-test-home-' + process.pid);
const git = (cwd, ...args) => execFileSync('git', ['--no-optional-locks', '-c', 'core.hooksPath=/dev/null', ...args],
  { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
const selected = '研究 甲/样本 01.bin';
const sid = 'lumina-synthetic-c1';
const original = '基线\n第二行\n第三行\n';
const staged = '暂存\n第二行\n第三行\n';
const actual = '暂存\n第二行\n工作目录\n';
const sample = Buffer.from([0, 88, 0xff, 9, 0]);
function fixture(t, extra = () => {}) {
  const container = mkdtempSync(join(tmpdir(), 'astra-worktree-'));
  const dir = join(container, '仓库 空格');
  mkdirSync(dir);
  t.after(() => {
    assert.equal(realGitPath(dirname(container)), realGitPath(tmpdir()));
    assert.match(basename(container), /^astra-worktree-[a-z0-9]{6}$/i);
    assert.equal(realGitPath(dirname(realpathSync.native(container))), realGitPath(tmpdir()));
    rmSync(container, { recursive: true, maxRetries: 4 });
  });
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Synthetic');
  git(dir, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(dir, 'both.txt'), original);
  writeFileSync(join(dir, 'binary.dat'), Buffer.from([0, 3, 6]));
  writeFileSync(join(dir, 'old.md'), 'keep\n');
  writeFileSync(join(dir, '.gitignore'), '*.private\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'base');
  const main = git(dir, 'rev-parse', 'HEAD').trim();
  const other = extra(dir);
  writeFileSync(join(dir, 'both.txt'), staged);
  writeFileSync(join(dir, 'binary.dat'), Buffer.from([0, 3, 7]));
  git(dir, 'add', 'both.txt', 'binary.dat');
  writeFileSync(join(dir, 'binary.dat'), sample);
  writeFileSync(join(dir, 'both.txt'), actual);
  writeFileSync(join(dir, 'old.md'), 'edited\n');
  writeFileSync(join(dir, 'exclude.txt'), 'excluded');
  writeFileSync(join(dir, 'secret.private'), 'ignored');
  mkdirSync(join(dir, dirname(selected)));
  writeFileSync(join(dir, selected), sample);
  const session = { id: sid, running: false, archived: false, workingDirectory: dir };
  let calls = 0;
  function checkout({ name, from }) {
    calls++;
    const pool = join(dir, '.agents', 'worktrees');
    if (!existsSync(pool)) {
      mkdirSync(pool, { recursive: true });
      writeFileSync(join(pool, '.gitignore'), '*\n');
    }
    const path = join(pool, name);
    git(dir, 'worktree', 'add', '-b', name, '--', path, from);
    return { path, branch: name, baseCommit: from, repositoryRoot: dir };
  }
  const service = createGitWorktreeService({
    sourceFor: async id => id === sid ? session : null, available: () => true,
  });
  const preview = options => service.preview(sid, options);
  const create = (plan, extra = {}, host = {}) =>
    service.create(sid, { token: plan.token, ...extra }, { checkout, ...host });
  return { dir, session, main, other, preview, create, checkout, service, calls: () => calls };
}

function inspect(dir) {
  return { head: git(dir, 'rev-parse', 'HEAD'), branch: git(dir, 'branch', '--show-current'),
    staged: git(dir, 'diff', '--cached', '--binary'), unstaged: git(dir, 'diff', '--binary'),
    status: git(dir, 'status', '--porcelain', '--untracked-files=all', '-z'),
    bytes: readFileSync(join(dir, '.git', 'index')) };
}

test('解析 Git 记录保留空格、换行与长路径，拒绝截断，精确匹配分支', () => {
  const text = 'worktree /a b\nc\0HEAD 01\0branch refs/heads/main\0\0worktree /ab\0HEAD 02\0detached\0locked why\0\0';
  const rows = parseWorktreeList(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].directory, '/a b\nc');
  assert.equal(rows[0].branch, 'main');
  assert.equal(rows[1].detached, true);
  assert.equal(rows[1].locked, true);
  assert.throws(() => parseWorktreeList(text.slice(0, -1)), /截断/);
});

test('真实 Git：同时核验同文件部分暂存、二进制、未跟踪勾选、忽略文件、源分支与原始索引', async t => {
  const f = fixture(t);
  const original = inspect(f.dir);
  const plan = await f.preview();
  assert.equal(plan.headCommit, f.main);
  assert.equal(plan.baseCommit, f.main);
  assert.equal(plan.sourceBranch, 'main');
  assert.deepEqual(plan.staged.sort(), ['binary.dat', 'both.txt']);
  assert.deepEqual(plan.unstaged.sort(), ['binary.dat', 'both.txt', 'old.md']);
  assert.deepEqual(plan.untracked.sort(), ['exclude.txt', selected]);
  assert.deepEqual(plan.untrackedSelected, []);
  assert.equal(f.calls(), 0);
  const result = await f.create(plan, { untrackedSelected: [selected] });
  assert.equal(result.ok, true);
  assert.equal(result.sourceUnchanged, true);
  assert.deepEqual(result.untracked, [selected]);
  const target = result.directory;
  assert.equal(git(target, 'branch', '--show-current').trim(), plan.branch);
  assert.equal(git(target, 'rev-parse', 'HEAD').trim(), f.main);
  assert.equal(git(target, 'show', ':both.txt'), staged);
  assert.equal(readFileSync(join(target, 'both.txt'), 'utf8'), actual);
  assert.deepEqual(readFileSync(join(target, 'binary.dat')), sample);
  assert.equal(git(target, 'diff', '--cached', '--binary'), original.staged);
  assert.equal(git(target, 'diff', '--binary'), original.unstaged);
  assert.deepEqual(readFileSync(join(target, selected)), sample);
  assert.equal(existsSync(join(target, 'exclude.txt')), false);
  assert.equal(existsSync(join(target, 'secret.private')), false);
  assert.deepEqual(inspect(f.dir), original);
  assert.equal(f.calls(), 1);
  await assert.rejects(f.create(plan), { code: 'worktree/preview' });
  assert.equal(f.calls(), 1);
  t.diagnostic(JSON.stringify({ branch: plan.branch, source: 'main', base: f.main,
    staged: result.staged, unstaged: result.unstaged, included: result.untracked, sourceIndexUnchanged: true }));
});

test('真实 Git：关闭带入时仅检出基准提交，不复制未跟踪文件', async t => {
  const f = fixture(t);
  const before = inspect(f.dir);
  const result = await f.create(await f.preview(), { includeStaged: false, includeUnstaged: false });
  assert.equal(git(result.directory, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(result.directory, 'both.txt'), 'utf8'), original);
  assert.equal(existsSync(join(result.directory, selected)), false);
  assert.deepEqual(inspect(f.dir), before);
});

test('服务未挂载、运行中、归档、路径注入、确认串用与勾选越界均零检出', async t => {
  const f = fixture(t);
  await assert.rejects(createGitWorktreeService().preview(sid), { code: 'worktree/unavailable' });
  await assert.rejects(f.preview({ targetDirectory: 'C:/not-allowed' }), { code: 'worktree/input' });
  await assert.rejects(f.preview({ baseCommit: '--unsafe' }), { code: 'worktree/base' });
  f.session.running = true;
  await assert.rejects(f.preview(), { code: 'worktree/source' });
  f.session.running = false;
  const plan = await f.preview();
  await assert.rejects(f.service.create('not-source', { token: plan.token }, { checkout: f.checkout }), { code: 'worktree/preview' });
  await assert.rejects(f.create(plan, { directory: f.dir }), { code: 'worktree/input' });
  await assert.rejects(f.create(plan, { untrackedSelected: ['../victim'] }), { code: 'worktree/selection' });
  await assert.rejects(f.create(await f.preview(), {}, { checkout: null }), { code: 'worktree/unavailable' });
  const next = await f.preview();
  f.session.archived = true;
  await assert.rejects(f.create(next), { code: 'worktree/source' });
  assert.equal(f.calls(), 0);
});

test('源文件、未跟踪文件或会话目录变更时拒绝旧预览', async t => {
  const f = fixture(t);
  let plan = await f.preview();
  writeFileSync(join(f.dir, 'both.txt'), 'changed');
  await assert.rejects(f.create(plan), { code: 'worktree/stale' });
  plan = await f.preview();
  writeFileSync(join(f.dir, selected), 'replacement');
  await assert.rejects(f.create(plan, { untrackedSelected: [selected] }), { code: 'worktree/stale' });
  plan = await f.preview();
  f.session.workingDirectory = dirname(f.dir);
  await assert.rejects(f.create(plan), { code: 'worktree/stale' });
  assert.equal(f.calls(), 0);
});

function otherCommit(file, value) {
  return dir => {
    git(dir, 'switch', '-c', 'other');
    writeFileSync(join(dir, file), value);
    git(dir, 'add', file);
    git(dir, 'commit', '-m', 'other');
    const commit = git(dir, 'rev-parse', 'HEAD').trim();
    git(dir, 'switch', 'main');
    return commit;
  };
}

test('不同基准的已改文件冲突在检出前终止', async t => {
  const f = fixture(t, otherCommit('both.txt', 'incompatible'));
  const plan = await f.preview({ baseCommit: f.other });
  assert.equal(plan.baseCommit, f.other);
  assert.ok(plan.warnings.length > 0);
  await assert.rejects(f.create(plan), { code: 'worktree/conflict' });
  assert.equal(f.calls(), 0);
});

test('新基准忽略了选择文件时停止，不复制被忽略项，显示保留的检出和分支', async t => {
  const f = fixture(t, otherCommit('.gitignore', '*.private\n*.bin\n'));
  const before = inspect(f.dir);
  const plan = await f.preview({ baseCommit: f.other });
  await assert.rejects(f.create(plan, { untrackedSelected: [selected] }), e => {
    assert.equal(e.code, 'worktree/ignored');
    assert.equal(e.residualBranch, plan.branch);
    assert.equal(realGitPath(e.directory), realGitPath(plan.directory));
    assert.equal(e.fallbackToMain, false);
    assert.equal(e.autoCleanedUserChanges, false);
    assert.equal(existsSync(join(plan.directory, selected)), false);
    return true;
  });
  assert.deepEqual(inspect(f.dir), before);
});

test('中断与并发归档保留检出，不继续迁移、不回落源目录', async t => {
  const f = fixture(t);
  for (const cause of ['abort', 'archive']) {
    const controller = new AbortController();
    const plan = await f.preview();
    await assert.rejects(f.create(plan, {}, {
      signal: controller.signal,
      checkout(request) {
        const result = f.checkout(request);
        if (cause === 'abort') controller.abort();
        else f.session.archived = true;
        return result;
      },
    }), e => {
      assert.equal(e.code, cause === 'abort' ? 'worktree/cancelled' : 'worktree/source');
      assert.equal(e.stage, 'verify-checkout');
      assert.equal(e.residualBranch, plan.branch);
      assert.equal(git(plan.directory, 'status', '--porcelain'), '');
      assert.equal(git(f.dir, 'branch', '--show-current').trim(), 'main');
      t.diagnostic(JSON.stringify({ cause, stage: e.stage, code: e.code, branchRetained: !!e.residualBranch }));
      return true;
    });
  }
});

test('未跟踪硬链接和池目录链接均被拒绝', async t => {
  const f = fixture(t);
  linkSync(join(f.dir, selected), join(f.dir, 'link.dat'));
  await assert.rejects(f.preview(), { code: 'worktree/special-file' });
  const outside = join(dirname(f.dir), 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(f.dir, '.agents'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.preview(), { code: 'worktree/pool' });
  assert.equal(f.calls(), 0);
});

test('含子模块的 Git 索引不能当成普通文件迁移', async t => {
  const f = fixture(t);
  git(f.dir, 'update-index', '--add', '--cacheinfo', '160000,' + f.main + ',submodule-object');
  await assert.rejects(f.preview(), { code: 'worktree/submodule' });
  assert.equal(f.calls(), 0);
});

test('替换成源仓或未注册的目录时拒绝迁移，宿主中断会报告已有检出', async t => {
  const f = fixture(t);
  const before = inspect(f.dir);
  const invalid = await f.preview();
  await assert.rejects(f.create(invalid, {}, {
    checkout: req => ({ path: f.dir, repositoryRoot: f.dir, branch: req.name, baseCommit: req.from }),
  }), { code: 'worktree/target', stage: 'verify-checkout' });
  const interrupted = await f.preview();
  await assert.rejects(f.create(interrupted, {}, {
    checkout(req) { f.checkout(req); throw new Error('模拟 Host 在检出后中断'); },
  }), e => {
    assert.equal(e.stage, 'checkout');
    assert.equal(e.residualBranch, interrupted.branch);
    assert.equal(realGitPath(e.directory), realGitPath(interrupted.directory));
    assert.equal(git(e.directory, 'status', '--porcelain'), '');
    return true;
  });
  assert.deepEqual(inspect(f.dir), before);
});

test('宿主创建期间源内容变化，已建工作树保持基准内容', async t => {
  const f = fixture(t);
  const plan = await f.preview();
  await assert.rejects(f.create(plan, {}, {
    checkout(req) {
      const checkout = f.checkout(req);
      writeFileSync(join(f.dir, 'both.txt'), 'changed during checkout');
      return checkout;
    },
  }), { stage: 'verify-checkout', code: 'worktree/stale' });
  assert.equal(git(plan.directory, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(f.dir, 'both.txt'), 'utf8'), 'changed during checkout');
});

