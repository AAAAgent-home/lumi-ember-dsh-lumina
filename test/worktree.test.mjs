// test/worktree.test.mjs — Git 工作树模块测试（任务书 05）。
// 运行：node --test test/worktree.test.mjs
// 末尾输出 WORKTREE=PASS 或 WORKTREE=FAIL（有失败时 node --test 退出码非 0）。

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseWorktreeList, realGitPath } from '../suite/git-porcelain.js';
import {
  planWorktreeCreation,
  listWorktrees,
  proposeCleanup,
  applyCleanup,
  compareGitState,
} from '../suite/worktree.js';

let failures = 0;
const check = (name, fn, opts) => test(name, opts || {}, () => {
  try { fn(); } catch (err) { failures++; throw err; }
});
after(() => { console.log(failures > 0 ? 'WORKTREE=FAIL' : 'WORKTREE=PASS'); });

const emptyChanges = () => ({ staged: [], unstaged: [], untracked: [] });

const gitSession = () => ({
  id: 's1',
  workingDirectory: 'D:/repo',
  git: {
    head: 'abc1234',
    branch: 'main',
    changes: [
      { path: 'a.txt', staged: true, unstaged: false },
      { path: 'b.txt', staged: false, unstaged: true },
    ],
    untracked: ['c.txt'],
  },
});

// ---------- planWorktreeCreation ----------

check('创建工作树计划：默认带入已暂存与未暂存，未跟踪默认不选', () => {
  const plan = planWorktreeCreation(gitSession(), {});
  assert.equal(plan.ok, true);
  assert.equal(plan.baseCommit, 'HEAD');
  assert.equal(plan.headCommit, 'abc1234');
  assert.equal(plan.includeStaged, true);
  assert.equal(plan.includeUnstaged, true);
  assert.deepEqual(plan.carriedTrackedPaths, ['a.txt', 'b.txt']);
  assert.deepEqual(plan.untrackedCandidates, ['c.txt']);
  assert.deepEqual(plan.untrackedSelected, []);
  assert.equal(plan.targetDirectory, 'D:/repo-worktrees/HEAD');
  assert.equal(plan.switchesWorkingDirectoryOnly, true);
  assert.ok(plan.summary.includes('起始提交'));
  assert.ok(plan.summary.includes('带入范围'));
});

check('创建工作树计划：关闭已暂存带入', () => {
  const plan = planWorktreeCreation(gitSession(), { includeStaged: false });
  assert.equal(plan.includeStaged, false);
  assert.deepEqual(plan.carriedTrackedPaths, ['b.txt']);
});

check('创建工作树计划：关闭全部带入时提示仅含基准提交内容', () => {
  const plan = planWorktreeCreation(gitSession(), { includeStaged: false, includeUnstaged: false });
  assert.deepEqual(plan.carriedTrackedPaths, []);
  assert.ok(plan.warnings.some((w) => w.includes('已关闭已暂存与未暂存带入')));
});

check('创建工作树计划：未跟踪文件逐项勾选', () => {
  const plan = planWorktreeCreation(gitSession(), {
    untracked: ['x.txt', 'y.txt'],
    untrackedSelected: ['y.txt'],
  });
  assert.deepEqual(plan.untrackedCandidates, ['x.txt', 'y.txt']);
  assert.deepEqual(plan.untrackedSelected, ['y.txt']);
});

check('不同基准提交冲突：与 HEAD 不同时提示重放与冲突风险', () => {
  const plan = planWorktreeCreation(gitSession(), { baseCommit: 'def5678' });
  assert.equal(plan.baseCommit, 'def5678');
  assert.equal(plan.baseDiffersFromHead, true);
  assert.ok(plan.warnings.some((w) => w.includes('def5678') && w.includes('abc1234') && w.includes('冲突')));
});

check('会话无工作目录：阻止创建并说明原因', () => {
  const plan = planWorktreeCreation({ id: 's2', workingDirectory: '' }, {});
  assert.equal(plan.ok, false);
  assert.ok(plan.blocked.some((b) => b.reason === 'no-working-directory'));
});

// ---------- listWorktrees ----------

check('工作树列表：每个工作树只列一次，关联会话合并', () => {
  const host = {
    worktrees: {
      list: () => [
        { id: 'wt-1', directory: 'D:/repo-wt/a', branch: 'feature-a', sizeBytes: 100,
          fileChanges: { staged: [], unstaged: ['x.txt'], untracked: [] }, sessionIds: ['s1'] },
        { id: 'wt-1', directory: 'D:/repo-wt/a', branch: 'feature-a', sizeBytes: 100,
          fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: ['s2'] },
        { id: 'wt-main', directory: 'D:/repo', branch: 'main', isMain: true, sizeBytes: 500,
          fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: ['s1'] },
      ],
    },
  };
  const result = listWorktrees(host);
  assert.equal(result.serviceAvailable, true);
  assert.equal(result.entries.length, 2);
  assert.equal(result.duplicatesRemoved, 1);
  const wt = result.entries.find((e) => e.id === 'wt-1');
  assert.equal(wt.directory, 'D:/repo-wt/a');
  assert.equal(wt.branch, 'feature-a');
  assert.equal(wt.sizeBytes, 100);
  assert.deepEqual(wt.fileChanges.unstaged, ['x.txt']);
  assert.deepEqual(wt.sessionIds.slice().sort(), ['s1', 's2']); // 会话合并，仍只列一次
  const mainEntry = result.entries.find((e) => e.id === 'wt-main');
  assert.equal(mainEntry.isMain, true);
});

check('服务未挂载：列表如实返回空与提示', () => {
  const result = listWorktrees({});
  assert.equal(result.serviceAvailable, false);
  assert.equal(result.entries.length, 0);
  assert.ok(result.warning.includes('服务未挂载'));
});

// ---------- compareGitState ----------

check('比较源和目标暂存区与工作目录差异', () => {
  const cmp = compareGitState(
    { staged: ['a', 'b'], unstaged: ['c'], untracked: [] },
    { staged: ['a', 'c'], unstaged: ['c'], untracked: [] },
  );
  assert.equal(cmp.equal, false);
  assert.deepEqual(cmp.stagedDiff.onlySource, ['b']);
  assert.deepEqual(cmp.stagedDiff.onlyTarget, ['c']);
  assert.deepEqual(cmp.unstagedDiff.onlySource, []);
  const same = compareGitState({ staged: ['a'] }, { staged: ['a'] });
  assert.equal(same.equal, true);
});

// ---------- proposeCleanup / applyCleanup ----------

check('清理提案阻止条件：主目录、仍在使用、可能丢失文件、状态不明', () => {
  const worktrees = [
    { id: 'wt-main', directory: 'D:/repo', branch: 'main', isMain: true, status: 'dirty', sizeBytes: 500,
      fileChanges: { staged: [], unstaged: ['main.txt'], untracked: [] }, sessionIds: ['s1'] },
    { id: 'wt-used', directory: 'D:/repo-wt/used', branch: 'used', status: 'clean', sizeBytes: 100,
      fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: ['s-live'] },
    { id: 'wt-dirty', directory: 'D:/repo-wt/dirty', branch: 'dirty', status: 'dirty', sizeBytes: 120,
      fileChanges: { staged: ['d.txt'], unstaged: ['e.txt'], untracked: ['f.txt'] }, sessionIds: [] },
    { id: 'wt-unknown', directory: 'D:/repo-wt/unknown', branch: 'unknown', status: 'unknown', sizeBytes: 80,
      fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [] },
  ];
  const sessions = [
    { id: 's1', workingDirectory: 'D:/repo', running: false },
    { id: 's-live', workingDirectory: 'D:/repo-wt/used', running: true },
  ];
  const branches = {
    'D:/repo': 'main', 'D:/repo-wt/used': 'used', 'D:/repo-wt/dirty': 'dirty', 'D:/repo-wt/unknown': 'unknown',
  };
  const host = {
    worktrees: {
      verifyPath: (dir) => Boolean(branches[dir]),
      currentBranch: (dir) => branches[dir] ?? null,
    },
    sessions: { isLive: (id) => id === 's-live' },
  };
  const proposal = proposeCleanup(worktrees, sessions, host);
  const byId = Object.fromEntries(proposal.entries.map((e) => [e.id, e]));
  assert.equal(byId['wt-main'].canRemove, false);
  assert.ok(byId['wt-main'].blockReasons.includes('main-directory'));
  assert.equal(byId['wt-used'].canRemove, false);
  assert.ok(byId['wt-used'].blockReasons.includes('in-use'));
  assert.equal(byId['wt-dirty'].canRemove, false);
  assert.ok(byId['wt-dirty'].blockReasons.includes('possible-file-loss'));
  assert.equal(byId['wt-unknown'].canRemove, false);
  assert.ok(byId['wt-unknown'].blockReasons.includes('unknown-status'));
  assert.equal(proposal.requiresConfirmation, true);
  assert.equal(proposal.forceSupported, false);
  assert.deepEqual(proposal.keepOnRemoval, ['branch', 'commits', 'sessions']);
});

check('清理执行：仅在用户单独确认后移除，保留主目录、分支、提交和会话', () => {
  const worktrees = [{
    id: 'wt-clean', directory: 'D:/repo-wt/clean', branch: 'clean-branch', status: 'clean', sizeBytes: 50,
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [], originalBranch: 'clean-branch',
  }];
  const removeCalls = [];
  const host = {
    worktrees: {
      verifyPath: () => true,
      currentBranch: () => 'clean-branch',
      remove: (dir) => { removeCalls.push(dir); return { removed: true }; },
    },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  assert.equal(proposal.entries[0].canRemove, true);

  // 未确认：不移除
  let result = applyCleanup(proposal, { confirmedIds: [] });
  assert.equal(removeCalls.length, 0);
  assert.equal(result.results[0].reason, 'awaiting-confirmation');
  assert.equal(result.ok, false);

  // 确认后：移除目录，保留分支、提交、会话
  result = applyCleanup(proposal, { confirmedIds: ['wt-clean'] });
  assert.deepEqual(removeCalls, ['D:/repo-wt/clean']);
  assert.equal(result.results[0].ok, true);
  assert.deepEqual(result.results[0].kept, ['branch', 'commits', 'sessions']);
  assert.deepEqual(result.removedDirectories, ['D:/repo-wt/clean']);
  assert.equal(result.fallbackToMain, false);
  assert.equal(result.autoCleanedUserChanges, false);
});

check('不得强制删除：force 被忽略且不覆盖阻止原因', () => {
  const worktrees = [{
    id: 'wt-b', directory: 'D:/repo-wt/b', branch: 'b', status: 'unknown',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [],
  }];
  const removeCalls = [];
  const host = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'b', remove: (dir) => { removeCalls.push(dir); } },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  assert.equal(proposal.entries[0].canRemove, false);
  const result = applyCleanup(proposal, { confirmedIds: ['wt-b'], force: true });
  assert.equal(result.results[0].ok, false);
  assert.equal(result.results[0].reason, 'blocked');
  assert.equal(removeCalls.length, 0);
  assert.ok(result.notes.some((n) => n.includes('强制')));
});

check('原分支未动检查：分支被移动时阻止，未动时通过核验', () => {
  const worktrees = [{
    id: 'wt-br', directory: 'D:/repo-wt/br', branch: 'orig', status: 'clean',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [], originalBranch: 'orig',
  }];
  const hostMoved = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'moved-away' },
    sessions: { isLive: () => false },
  };
  const moved = proposeCleanup(worktrees, [], hostMoved);
  assert.equal(moved.entries[0].canRemove, false);
  assert.ok(moved.entries[0].blockReasons.includes('branch-changed'));

  const hostSame = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'orig' },
    sessions: { isLive: () => false },
  };
  const same = proposeCleanup(worktrees, [], hostSame);
  assert.equal(same.entries[0].canRemove, true);
  assert.equal(same.entries[0].originalBranchUnchanged, true);
  assert.equal(same.verification.originalBranchUnchanged, true);
});

check('源和目标差异比较：暂存区不一致时阻止并报告差异', () => {
  const worktrees = [{
    id: 'wt-d', directory: 'D:/repo-wt/d', branch: 'd', status: 'dirty',
    fileChanges: { staged: ['a.txt'], unstaged: ['b.txt'], untracked: [] }, sessionIds: [],
  }];
  const host = {
    worktrees: {
      verifyPath: () => true,
      currentBranch: () => 'd',
      diff: () => ({ staged: ['a.txt', 'c.txt'], unstaged: ['b.txt'], untracked: [] }),
    },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  const entry = proposal.entries[0];
  assert.ok(entry.blockReasons.includes('diff-diverged'));
  assert.equal(entry.diffComparison.equal, false);
  assert.deepEqual(entry.diffComparison.stagedDiff.onlyTarget, ['c.txt']);
  assert.equal(proposal.verification.diffCompared, true);
});

check('失败报告实际路径与残留分支，不回退到原目录执行', () => {
  const worktrees = [
    { id: 'wt-ok', directory: 'D:/repo-wt/ok', branch: 'ok-branch', status: 'clean',
      fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [] },
    { id: 'wt-fail', directory: 'D:/repo-wt/fail', branch: 'fail-branch', status: 'clean',
      fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [] },
  ];
  const calls = [];
  const host = {
    worktrees: {
      verifyPath: () => true,
      currentBranch: (dir) => (dir.endsWith('/ok') ? 'ok-branch' : 'fail-branch'),
      remove: (dir) => {
        calls.push(dir);
        if (dir.endsWith('/fail')) throw new Error('目录被占用');
        return { removed: true };
      },
    },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  const result = applyCleanup(proposal, { confirmedIds: ['wt-ok', 'wt-fail'] });
  const failResult = result.results.find((r) => r.id === 'wt-fail');
  assert.equal(failResult.ok, false);
  assert.equal(failResult.directory, 'D:/repo-wt/fail');     // 实际路径
  assert.equal(failResult.residualBranch, 'fail-branch');     // 残留分支
  assert.equal(failResult.fallbackToMain, false);
  assert.ok(result.notes.some((n) => n.includes('D:/repo-wt/fail') && n.includes('fail-branch')));
  assert.ok(calls.includes('D:/repo-wt/ok'));
  assert.ok(calls.includes('D:/repo-wt/fail'));
  assert.ok(!calls.includes('D:/repo'));                      // 未回退到原目录执行
  assert.equal(result.fallbackToMain, false);
  assert.equal(result.autoCleanedUserChanges, false);
  assert.equal(result.ok, false); // 部分失败如实报告
});

check('操作前复核：提案后状态变化时阻止执行', () => {
  const worktrees = [{
    id: 'wt-r', directory: 'D:/repo-wt/r', branch: 'r', status: 'clean',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [],
  }];
  let verifyCount = 0;
  const removeCalls = [];
  const host = {
    worktrees: {
      verifyPath: () => { verifyCount++; return verifyCount <= 1; }, // 提案时通过，执行时失败
      currentBranch: () => 'r',
      remove: (dir) => { removeCalls.push(dir); },
    },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  assert.equal(proposal.entries[0].canRemove, true);
  const result = applyCleanup(proposal, { confirmedIds: ['wt-r'] });
  assert.equal(result.results[0].ok, false);
  assert.equal(result.results[0].reason, 'reverify-failed');
  assert.ok(result.results[0].blockReasons.includes('path-unverifiable'));
  assert.equal(removeCalls.length, 0);
});

check('操作前复核：会话在确认后开始运行时阻止', () => {
  const worktrees = [{
    id: 'wt-z', directory: 'D:/repo-wt/z', branch: 'z', status: 'clean',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: ['s-run'],
  }];
  const sessions = [{ id: 's-run', workingDirectory: 'D:/repo-wt/z', running: false }];
  let live = false;
  const removeCalls = [];
  const host = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'z', remove: (dir) => { removeCalls.push(dir); } },
    sessions: { isLive: () => live },
  };
  const proposal = proposeCleanup(worktrees, sessions, host);
  assert.equal(proposal.entries[0].canRemove, true); // 提案时空闲
  live = true;                                       // 确认后开始运行
  const result = applyCleanup(proposal, { confirmedIds: ['wt-z'] });
  assert.equal(result.results[0].reason, 'reverify-failed');
  assert.ok(result.results[0].blockReasons.includes('in-use'));
  assert.equal(removeCalls.length, 0);
});

check('清理时服务未挂载：全部按状态不明阻止', () => {
  const worktrees = [{
    id: 'wt-x', directory: 'D:/repo-wt/x', branch: 'x', status: 'clean',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: [],
  }];
  const proposal = proposeCleanup(worktrees, [], {});
  assert.equal(proposal.serviceAvailable, false);
  assert.ok(proposal.warnings.some((w) => w.includes('服务未挂载')));
  assert.equal(proposal.entries[0].canRemove, false);
  assert.ok(proposal.entries[0].blockReasons.includes('unknown-status'));
});

check('会话清单缺失：关联无法复核时阻止', () => {
  const worktrees = [{
    id: 'wt-y', directory: 'D:/repo-wt/y', branch: 'y', status: 'clean',
    fileChanges: { staged: [], unstaged: [], untracked: [] }, sessionIds: ['s9'],
  }];
  const host = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'y' },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, undefined, host);
  assert.ok(proposal.warnings.some((w) => w.includes('会话清单缺失') || w.includes('关联复核降级')));
  assert.equal(proposal.entries[0].canRemove, false);
  assert.ok(proposal.entries[0].blockReasons.includes('association-unverified'));
});

check('用户改动按约定不自动清理：保留改动的工作树需明确勾选', () => {
  const worktrees = [{
    id: 'wt-p', directory: 'D:/repo-wt/p', branch: 'p', status: 'dirty',
    fileChanges: { staged: [], unstaged: ['u.txt'], untracked: [] }, sessionIds: [],
    preserveUserChanges: true,
  }];
  const removeCalls = [];
  const host = {
    worktrees: { verifyPath: () => true, currentBranch: () => 'p', remove: (dir) => { removeCalls.push(dir); } },
    sessions: { isLive: () => false },
  };
  const proposal = proposeCleanup(worktrees, [], host);
  assert.equal(proposal.entries[0].canRemove, true);
  assert.ok(proposal.entries[0].notes.some((n) => n.includes('不自动清理')));
  const result = applyCleanup(proposal, { confirmedIds: ['wt-p'] });
  assert.equal(result.autoCleanedUserChanges, false);
  assert.ok(result.notes.some((n) => n.includes('未自动清理')));
});

// ---------- 真实临时仓库验证（git 不可用时跳过，如实记录） ----------

process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_TERMINAL_PROMPT = '0';
process.env.HOME = process.env.XDG_CONFIG_HOME = path.join(os.tmpdir(), 'empty-git-test-home-' + process.pid);

let gitAvailable = true;
try {
  execFileSync('git', ['--version'], { stdio: 'pipe' });
} catch {
  gitAvailable = false;
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function parsePorcelain(porcelain) {
  const changes = [];
  const untracked = [];
  for (const line of String(porcelain).split('\n')) {
    if (!line.trim()) continue;
    const x = line[0];
    const y = line[1];
    const filePath = line.slice(3);
    if (x === '?' && y === '?') { untracked.push(filePath); continue; }
    const staged = x !== ' ' && x !== '?';
    const unstaged = y !== ' ' && y !== '?';
    if (staged || unstaged) {
      const existing = changes.find((c) => c.path === filePath);
      if (existing) {
        existing.staged = existing.staged || staged;
        existing.unstaged = existing.unstaged || unstaged;
      } else {
        changes.push({ path: filePath, staged, unstaged });
      }
    }
  }
  return { changes, untracked };
}

check('真实临时仓库：同文件部分暂存、未跟踪勾选、创建工作树、原分支未动', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-wt-'));
  let wtDir = null;
  let created = false;
  try {
    git(dir, ['init', '-b', 'main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(dir, 'notes.md'), 'line1\nline2\nline3\n');
    fs.writeFileSync(path.join(dir, 'clean.md'), 'clean\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-m', 'init']);
    const head = git(dir, ['rev-parse', 'HEAD']).trim();

    // 同文件部分暂存：先改动并暂存，再进一步改动（未暂存）。
    fs.writeFileSync(path.join(dir, 'notes.md'), 'line1\nline2-staged\nline3\n');
    git(dir, ['add', 'notes.md']);
    fs.writeFileSync(path.join(dir, 'notes.md'), 'line1\nline2-staged\nline3-unstaged\n');
    fs.writeFileSync(path.join(dir, 'untracked-a.txt'), 'a');
    fs.writeFileSync(path.join(dir, 'untracked-b.txt'), 'b');

    const parsed = parsePorcelain(git(dir, ['status', '--porcelain']));
    const notesChange = parsed.changes.find((c) => c.path === 'notes.md');
    assert.ok(notesChange, 'notes.md 应出现在变更清单');
    assert.equal(notesChange.staged, true);   // 已暂存部分
    assert.equal(notesChange.unstaged, true); // 未暂存部分
    assert.deepEqual(parsed.untracked.slice().sort(), ['untracked-a.txt', 'untracked-b.txt']);

    const session = {
      id: 's-real',
      workingDirectory: dir,
      git: { head, branch: 'main', changes: parsed.changes, untracked: parsed.untracked },
    };

    const plan = planWorktreeCreation(session, {});
    assert.equal(plan.ok, true);
    assert.equal(plan.baseCommit, 'HEAD');
    assert.equal(plan.includeStaged, true);
    assert.equal(plan.includeUnstaged, true);
    assert.ok(plan.carriedTrackedPaths.includes('notes.md'));
    assert.deepEqual(plan.untrackedCandidates.slice().sort(), ['untracked-a.txt', 'untracked-b.txt']);
    assert.deepEqual(plan.untrackedSelected, []); // 默认不选，供逐项勾选

    const plan2 = planWorktreeCreation(session, { baseCommit: 'deadbeef' });
    assert.equal(plan2.baseDiffersFromHead, true);

    // 真实独立检出：从基准提交创建工作树，原分支未动，源目录状态保留。
    wtDir = path.join(os.tmpdir(), `${path.basename(dir)}-wt`);
    git(dir, ['worktree', 'add', wtDir, '-b', 'fork-test-branch', head]);
    created = true;
    assert.ok(fs.existsSync(wtDir));
    assert.equal(git(dir, ['branch', '--show-current']).trim(), 'main'); // 原分支未动
    const wtList = parseWorktreeList(git(dir, ['worktree', 'list', '--porcelain', '-z']));
    const matches = wtList.filter(row => realGitPath(row.directory) === realGitPath(wtDir));
    assert.equal(matches.length, 1);
    assert.equal(matches[0].isMain, false);
    assert.equal(matches[0].branch, 'fork-test-branch');
    assert.equal(matches[0].head, head);
    const after = parsePorcelain(git(dir, ['status', '--porcelain']));
    const notesAfter = after.changes.find((c) => c.path === 'notes.md');
    assert.ok(notesAfter && notesAfter.staged && notesAfter.unstaged); // 源目录改动保留
  } finally {
    if (created) {
      if (fs.existsSync(wtDir)) git(dir, ['worktree', 'remove', '--', wtDir]);
    }
    assert.equal(realGitPath(path.dirname(dir)), realGitPath(os.tmpdir()));
    assert.match(path.basename(dir), /^dsh-wt-[a-z0-9]{6}$/i);
    fs.rmSync(dir, { recursive: true, maxRetries: 3 });
  }
}, gitAvailable ? {} : { skip: 'git 不可用，真实仓库验证受阻' });
