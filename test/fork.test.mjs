// test/fork.test.mjs — 分叉模块测试（任务书 04）。
// 运行：node --test test/fork.test.mjs
// 末尾输出 FORK=PASS 或 FORK=FAIL（有失败时 node --test 退出码非 0）。

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { planFork } from '../suite/fork.js';
import { forkSessions, userMessage } from './fixtures.js';

let failures = 0;
const check = (name, fn) => test(name, () => {
  try { fn(); } catch (err) { failures++; throw err; }
});
after(() => { console.log(failures > 0 ? 'FORK=FAIL' : 'FORK=PASS'); });

const base = () => forkSessions()[0]; // session-source：model-X / preset-A，事件 seq 0..3

check('默认继承源会话模型与 Agent 预设', () => {
  const source = base();
  const plan = planFork(source, source.events, {});
  assert.equal(plan.inheritedModel, 'model-X');
  assert.equal(plan.inheritedAgentPreset, 'preset-A');
  assert.equal(plan.newSession.model, 'model-X');
  assert.equal(plan.newSession.agentPreset, 'preset-A');
  assert.equal(plan.newSession.forkedFrom, 'session-source');
  assert.equal(plan.newSession.id, 'fork-of-session-source');
  assert.equal(plan.newSession.running, false);
  assert.equal(plan.openInNewWindow, false);
  assert.equal(plan.cutoffSeq, 3);
  assert.equal(plan.cutoffIncluded, true);
  assert.deepEqual(plan.laterNotInherited, []);
  assert.equal(plan.inheritedEvents.length, 4);
});

check('情形一：刚切换模型——继承当前会话模型并在警告中说明', () => {
  const source = { ...base(), model: 'model-new' };
  const events = [
    userMessage(0, '第一个问题'),
    { seq: 1, type: 'assistant/message', data: { model: 'model-old', message: { role: 'assistant', content: [{ type: 'text', text: '第一个回答' }] } } },
  ];
  const plan = planFork(source, events, {});
  assert.equal(plan.inheritedModel, 'model-new');
  assert.equal(plan.newSession.model, 'model-new'); // 分叉后实际生效值
  assert.ok(plan.warnings.some((w) => w.includes('刚切换模型') && w.includes('model-old') && w.includes('model-new')));
});

check('情形二：只改模型——独立生效且不影响源会话', () => {
  const source = base();
  const before = JSON.stringify(source);
  const plan = planFork(source, source.events, { model: 'model-Y' });
  assert.equal(plan.inheritedModel, 'model-Y');
  assert.equal(plan.inheritedAgentPreset, 'preset-A'); // 预设仍继承
  assert.equal(plan.newSession.model, 'model-Y');
  assert.equal(source.model, 'model-X');
  assert.equal(JSON.stringify(source), before); // 源对象未被改动
});

check('情形三：只改预设——独立生效且不影响源会话', () => {
  const source = base();
  const before = JSON.stringify(source);
  const plan = planFork(source, source.events, { agentPreset: 'preset-B' });
  assert.equal(plan.inheritedAgentPreset, 'preset-B');
  assert.equal(plan.inheritedModel, 'model-X'); // 模型仍继承
  assert.equal(plan.newSession.agentPreset, 'preset-B');
  assert.equal(source.agentPreset, 'preset-A');
  assert.equal(JSON.stringify(source), before);
});

check('情形四：源配置不可用——不伪造，提示手动选择', () => {
  const source = { ...base(), model: null, agentPreset: null };
  const plan = planFork(source, source.events, {});
  assert.equal(plan.inheritedModel, null);
  assert.equal(plan.inheritedAgentPreset, null);
  assert.equal(plan.newSession.model, null);
  assert.equal(plan.newSession.agentPreset, null);
  assert.ok(plan.warnings.some((w) => w.includes('模型不可用')));
  assert.ok(plan.warnings.some((w) => w.includes('预设不可用')));
});

check('截止位置：指定消息包含在内，之后的对话不继承', () => {
  const source = base();
  const plan = planFork(source, source.events, { cutoffSeq: 1 });
  assert.equal(plan.cutoffSeq, 1);
  assert.equal(plan.cutoffIncluded, true);
  assert.deepEqual(plan.laterNotInherited, [2, 3]);
  assert.deepEqual(plan.inheritedEvents.map((e) => e.seq), [0, 1]);

  const all = planFork(source, source.events, { cutoffSeq: 3 });
  assert.equal(all.cutoffIncluded, true);
  assert.deepEqual(all.laterNotInherited, []);
  assert.equal(all.inheritedEvents.length, 4);
});

check('截止位置：指定 seq 不存在时如实说明', () => {
  const source = base();
  const plan = planFork(source, source.events, { cutoffSeq: 99 });
  assert.equal(plan.cutoffIncluded, false);
  assert.deepEqual(plan.laterNotInherited, []);
  assert.ok(plan.warnings.some((w) => w.includes('未找到 seq=99')));
});

check('新 Git 工作树：默认带入已暂存与未暂存，未跟踪默认不选，显示三项信息', () => {
  const source = base();
  const plan = planFork(source, source.events, {
    cutoffSeq: 1,
    newGitWorktree: {
      baseCommit: 'abc1234',
      trackedChanges: [
        { path: 'notes.md', staged: true, unstaged: true },  // 同文件部分暂存
        { path: 'config.json', staged: false, unstaged: true },
      ],
      untracked: ['draft.txt', 'scratch.md'],
    },
  });
  const wt = plan.newGitWorktree;
  assert.ok(wt);
  assert.equal(wt.baseCommit, 'abc1234');
  assert.equal(wt.includeStaged, true);
  assert.equal(wt.includeUnstaged, true);
  assert.deepEqual(wt.carriedStaged, ['notes.md']);
  assert.deepEqual(wt.carriedUnstaged, ['notes.md', 'config.json']);
  assert.deepEqual(wt.untrackedCandidates, ['draft.txt', 'scratch.md']);
  assert.deepEqual(wt.untrackedSelected, []); // 默认不选，供逐项勾选
  assert.deepEqual(wt.carriedUntracked, []);
  assert.ok(wt.summary.includes('seq=1'));      // 对话截止位置
  assert.ok(wt.summary.includes('abc1234'));    // 起始提交
  assert.ok(wt.summary.includes('带入范围'));    // 实际带入范围
  assert.equal(plan.workingDirectoryScope, 'new-session-only');
});

check('新 Git 工作树：可关闭已暂存与未暂存带入', () => {
  const source = base();
  const plan = planFork(source, source.events, {
    newGitWorktree: {
      trackedChanges: [{ path: 'notes.md', staged: true, unstaged: true }],
      includeStaged: false,
      includeUnstaged: false,
    },
  });
  const wt = plan.newGitWorktree;
  assert.equal(wt.includeStaged, false);
  assert.equal(wt.includeUnstaged, false);
  assert.deepEqual(wt.carriedStaged, []);
  assert.deepEqual(wt.carriedUnstaged, []);
});

check('新 Git 工作树：未跟踪文件逐项勾选后按勾选带入', () => {
  const source = base();
  const plan = planFork(source, source.events, {
    newGitWorktree: { untracked: ['a.txt', 'b.txt'], untrackedSelected: ['b.txt', 'missing.txt'] },
  });
  const wt = plan.newGitWorktree;
  assert.deepEqual(wt.untrackedSelected, ['b.txt']); // missing.txt 不在候选，被忽略
  assert.deepEqual(wt.carriedUntracked, ['b.txt']);
  assert.ok(wt.warnings.some((w) => w.includes('missing.txt')));
});

check('newGitWorktree=true 简写：默认带入已跟踪文件修改', () => {
  const source = base();
  const plan = planFork(source, source.events, { newGitWorktree: true });
  assert.ok(plan.newGitWorktree);
  assert.equal(plan.newGitWorktree.baseCommit, 'HEAD');
  assert.equal(plan.newGitWorktree.includeStaged, true);
  assert.equal(plan.newGitWorktree.includeUnstaged, true);
  assert.deepEqual(plan.newGitWorktree.untrackedSelected, []);
});

check('仅切换新会话的工作目录：源会话不变', () => {
  const source = base();
  const before = JSON.stringify(source);
  const plan = planFork(source, source.events, { targetWorkspace: 'D:/other-workspace', targetProjectId: 'other' });
  assert.equal(plan.targetWorkspace, 'D:/other-workspace');
  assert.equal(plan.targetProjectId, 'other');
  assert.equal(plan.newSession.workingDirectory, 'D:/other-workspace');
  assert.equal(plan.newSession.projectId, 'other');
  assert.equal(source.workingDirectory, 'D:/proj/src');
  assert.equal(source.projectId, 'src');
  assert.equal(JSON.stringify(source), before);
});

check('新工作树时新会话工作目录指向工作树，源会话保持原目录', () => {
  const source = base();
  const before = JSON.stringify(source);
  const plan = planFork(source, source.events, {
    newGitWorktree: { baseCommit: 'abc1234', targetDirectory: 'D:/proj/src-worktrees/fork' },
  });
  assert.equal(plan.newSession.workingDirectory, 'D:/proj/src-worktrees/fork');
  assert.equal(source.workingDirectory, 'D:/proj/src');
  assert.equal(JSON.stringify(source), before);
});

check('预设受限：带已开始轮次的历史锁定预设，明确说明且不以空会话替代', () => {
  const source = base(); // 含 user/message → 已开始轮次
  const plan = planFork(source, source.events, { agentPreset: 'preset-B' });
  assert.equal(plan.presetLocked, true);
  assert.equal(plan.inheritedAgentPreset, 'preset-B'); // 保留请求值，不偷偷回退
  assert.ok(plan.warnings.some((w) => w.includes('原生 fork') && w.includes('锁定预设') && w.includes('不以空会话替代')));
  assert.ok(plan.inheritedEvents.length > 0); // 历史仍在，不是空会话

  // 源未开始轮次：不锁定
  const plan2 = planFork({ ...base() }, [], { agentPreset: 'preset-B' });
  assert.equal(plan2.presetLocked, false);
});

check('在新窗口打开：标志透传', () => {
  const source = base();
  const plan = planFork(source, source.events, { openInNewWindow: true });
  assert.equal(plan.openInNewWindow, true);
});

check('纯度：任意选项组合不改动源会话与源事件', () => {
  const source = base();
  const beforeSession = JSON.stringify(source);
  const beforeEvents = JSON.stringify(source.events);
  planFork(source, source.events, {
    cutoffSeq: 2,
    model: 'm2',
    agentPreset: 'p2',
    targetWorkspace: 'D:/x',
    targetProjectId: 'px',
    newGitWorktree: true,
    openInNewWindow: true,
  });
  assert.equal(JSON.stringify(source), beforeSession);
  assert.equal(JSON.stringify(source.events), beforeEvents);
});
