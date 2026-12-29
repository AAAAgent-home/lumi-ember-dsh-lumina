// 分类模块测试（任务书 03 验收项）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import {
  findNearestParent,
  buildWorkspaceTree,
  flattenWorkspaceNode,
  ancestorsForSession,
  applySection,
  includeDescendantsSessions,
} from '../suite/classify.js';
import { workspaceTree } from '../test/fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

function session(id, workingDirectory, projectId) {
  return { id, title: `会话 ${id}`, workingDirectory, projectId, events: [] };
}

const { registeredWorkspaces } = workspaceTree();

const sessions = [
  session('s-soc', 'D:/work/sociology', 'soc'),
  session('s-fair', 'D:/work/sociology/fairagent-polarization', 'fairagent'),
  session('s-deep', 'D:/work/sociology/fairagent-polarization/deep-dive', 'deep'),
  session('s-other', 'D:/work/other', 'other'),
  session('s-prefix', 'D:/work/sociol', 'sociol-prefix'),
  session('s-unregistered', 'D:/work/nowhere', 'nowhere'), // 未注册：不显示
];

t('sociology、fairagent-polarization、第三级工作区识别', () => {
  assert.equal(findNearestParent('D:/work/sociology', registeredWorkspaces).projectId, 'soc');
  assert.equal(findNearestParent('D:/work/sociology/fairagent-polarization', registeredWorkspaces).projectId, 'fairagent');
  assert.equal(findNearestParent('D:/work/sociology/fairagent-polarization/deep-dive', registeredWorkspaces).projectId, 'deep');
  // 第三级以下的路径仍归最近的已注册父级。
  assert.equal(findNearestParent('D:/work/sociology/fairagent-polarization/deep-dive/notes', registeredWorkspaces).projectId, 'deep');
  // 反斜杠与尾部分隔符不影响识别。
  assert.equal(findNearestParent('D:\\work\\sociology\\', registeredWorkspaces).projectId, 'soc');
  // 无任何注册父级。
  assert.equal(findNearestParent('D:/work/nowhere', registeredWorkspaces), null);
  assert.equal(findNearestParent('', registeredWorkspaces), null);
});

t('相似前缀不误配', () => {
  // 'sociol' 已注册，但 'sociology' 不是它的段边界后代。
  assert.equal(findNearestParent('D:/work/sociology', registeredWorkspaces).projectId, 'soc');
  assert.equal(findNearestParent('D:/work/sociology/deep', registeredWorkspaces).projectId, 'soc');
  assert.equal(findNearestParent('D:/work/sociolog', registeredWorkspaces), null);
  assert.equal(findNearestParent('D:/work/sociology-extra/x', registeredWorkspaces), null);
});

t('递归树：只显示已注册工作区，子工作区排在父级直属会话前', () => {
  const tree = buildWorkspaceTree(registeredWorkspaces, sessions);
  // 根：soc、other、sociol-prefix（fairagent/deep 是 soc 的后代）。
  assert.equal(tree.length, 3);
  assert.deepEqual(tree.map(n => n.projectId).sort(), ['other', 'soc', 'sociol-prefix']);

  const soc = tree.find(n => n.projectId === 'soc');
  assert.equal(soc.children.length, 1);
  assert.equal(soc.children[0].projectId, 'fairagent');
  assert.equal(soc.children[0].children[0].projectId, 'deep');
  assert.equal(soc.sessions.some(s => s.id === 's-soc'), true);
  assert.equal(soc.children[0].sessions.some(s => s.id === 's-fair'), true);
  assert.equal(soc.children[0].children[0].sessions.some(s => s.id === 's-deep'), true);

  // 未注册工作区的会话不出现。
  const allSessions = [];
  const collect = (nodes) => { for (const n of nodes) { allSessions.push(...n.sessions.map(s => s.id)); collect(n.children); } };
  collect(tree);
  assert.equal(allSessions.includes('s-unregistered'), false, '只显示已注册工作区');
  assert.equal(allSessions.filter(id => id !== null).length, 5);

  // 显示顺序：子工作区在父级直属会话前。
  const flat = flattenWorkspaceNode(soc);
  const idxFair = flat.findIndex(i => i.kind === 'workspace' && i.projectId === 'fairagent');
  const idxSocSession = flat.findIndex(i => i.kind === 'session' && i.session.id === 's-soc');
  assert.ok(idxFair >= 0 && idxSocSession >= 0);
  assert.ok(idxFair < idxSocSession, '子工作区排在父级直属会话前');
});

t('记住折叠状态', () => {
  const byPath = buildWorkspaceTree(registeredWorkspaces, sessions, { collapsedIds: ['D:/work/sociology'] });
  assert.equal(byPath.find(n => n.projectId === 'soc').collapsed, true);
  assert.equal(byPath.find(n => n.projectId === 'other').collapsed, false);

  const findNode = (nodes, projectId) => {
    for (const n of nodes) {
      if (n.projectId === projectId) return n;
      const hit = findNode(n.children, projectId);
      if (hit) return hit;
    }
    return null;
  };
  const byProject = buildWorkspaceTree(registeredWorkspaces, sessions, { collapsedIds: ['fairagent'] });
  assert.equal(findNode(byProject, 'fairagent').collapsed, true);
  assert.equal(findNode(byProject, 'soc').collapsed, false);
  // 默认不折叠。
  const plain = buildWorkspaceTree(registeredWorkspaces, sessions);
  assert.equal(findNode(plain, 'soc').collapsed, false);
});

t('搜索定位展开祖先', () => {
  const tree = buildWorkspaceTree(registeredWorkspaces, sessions);
  const chain = ancestorsForSession(tree, 's-deep');
  assert.deepEqual(chain, [
    'D:/work/sociology',
    'D:/work/sociology/fairagent-polarization',
    'D:/work/sociology/fairagent-polarization/deep-dive',
  ]);
  assert.deepEqual(ancestorsForSession(tree, 's-soc'), ['D:/work/sociology']);
  assert.deepEqual(ancestorsForSession(tree, 'no-such-session'), []);
});

t('移除父项目', () => {
  const withoutSoc = registeredWorkspaces.filter(w => w.projectId !== 'soc');
  // 父级移除后，直属该父级路径的会话不再显示。
  assert.equal(findNearestParent('D:/work/sociology', withoutSoc), null);
  // 已注册子级仍可识别（不受父级移除影响）。
  assert.equal(findNearestParent('D:/work/sociology/fairagent-polarization', withoutSoc).projectId, 'fairagent');

  const tree = buildWorkspaceTree(withoutSoc, sessions);
  // 根：fairagent（升为根）、other、sociol-prefix。
  assert.equal(tree.length, 3);
  assert.deepEqual(tree.map(n => n.projectId).sort(), ['fairagent', 'other', 'sociol-prefix']);
  const ids = [];
  const collect = (nodes) => { for (const n of nodes) { ids.push(...n.sessions.map(s => s.id)); collect(n.children); } };
  collect(tree);
  assert.equal(ids.includes('s-soc'), false, '父项目移除后会话不再显示');
  assert.equal(ids.includes('s-fair'), true, '子工作区会话保留');
  assert.equal(ids.includes('s-deep'), true);
});

t('applySection：每会话最多一个分区，null 清除', () => {
  const base = { id: 'x', title: 't', section: null };
  assert.equal(applySection(base, '分区一').section, '分区一');
  // 再次应用覆盖旧分区，不会累积。
  assert.equal(applySection(applySection(base, '分区一'), '分区二').section, '分区二');
  // null 清除。
  assert.equal(applySection(applySection(base, '分区一'), null).section, null);
  assert.equal(applySection(base, '   ').section, null);
  // 不改原记录。
  assert.equal(base.section, null);
});

t('includeDescendantsSessions：默认含后代，可关闭', () => {
  const ids = (list) => list.map(s => s.id);
  assert.deepEqual(
    ids(includeDescendantsSessions(sessions, 'soc', { registeredWorkspaces })),
    ['s-soc', 's-fair', 's-deep'],
    '默认含全部后代',
  );
  assert.deepEqual(
    ids(includeDescendantsSessions(sessions, 'soc', { registeredWorkspaces, includeDescendants: false })),
    ['s-soc'],
    '关闭后只含直属',
  );
  // 无注册表：只精确匹配，不伪造后代。
  assert.deepEqual(ids(includeDescendantsSessions(sessions, 'soc')), ['s-soc']);
});

after(() => {
  if (failures > 0) throw new Error(`classify: ${failures} test(s) failed`);
  console.log('CLASSIFY=PASS');
});
