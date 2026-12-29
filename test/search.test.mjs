// 搜索模块测试（任务书 02 验收项）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import { searchSessions } from '../suite/search.js';
import { paginate, parseEvents, visibleMessages } from '../suite/model.js';
import {
  searchSessions as fixtureRecords,
  longSession,
  emptyPreviewSession,
  KW,
  userMessage,
  assistantMessage,
} from '../test/fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

t('同一关键词分别命中标题/用户/回复/标签', () => {
  const results = searchSessions(fixtureRecords(), KW);
  const byId = Object.fromEntries(results.map(r => [r.session.id, r]));

  assert.equal(byId['session-title'].matchedFields.title, true, '标题命中');
  assert.equal(byId['session-title'].matchedFields.user, false, '标题样本用户消息不应命中');

  assert.equal(byId['session-user'].matchedFields.user, true, '用户消息命中');
  assert.equal(byId['session-user'].matchedFields.title, false);

  assert.equal(byId['session-reply'].matchedFields.assistant, true, '助手回复命中');
  assert.equal(byId['session-reply'].matchedFields.user, false);

  assert.equal(byId['session-tag'].matchedFields.tags, true, '标签命中');
  assert.equal(byId['session-tag'].matchedFields.title, false);

  assert.equal(byId['session-nomatch'], undefined, '无关会话不出现');
  // 会话规范化：结果携带完整字段。
  const s = byId['session-title'].session;
  assert.equal(typeof s.title, 'string');
  assert.ok(Array.isArray(s.tags));
  assert.equal(s.id, 'session-title');
});

t('仅工具输出命中的样本默认不出现，includeTools=true 时出现', () => {
  const defaults = searchSessions(fixtureRecords(), KW);
  assert.equal(defaults.some(r => r.session.id === 'session-toolonly'), false, '默认不计工具输出');
  assert.ok(defaults.every(r => r.matchedFields.tool === false), '默认 tool 字段一律未命中');

  const withTools = searchSessions(fixtureRecords(), KW, { includeTools: true });
  const hit = withTools.find(r => r.session.id === 'session-toolonly');
  assert.ok(hit, 'includeTools=true 时工具命中样本出现');
  assert.equal(hit.matchedFields.tool, true, 'tool 字段分别可验证');
});

t('长会话分页与多个压缩帧', () => {
  const long = longSession();
  const parsed = parseEvents(long.events);
  assert.equal(parsed.compactionCount, 3, '多个压缩帧全部计数');

  const msgs = visibleMessages(long.events);
  assert.equal(msgs.length, 60, '30 轮用户+助手全部可见');

  const page1 = paginate(msgs, 25, 0);
  const page2 = paginate(msgs, 25, 25);
  const page3 = paginate(msgs, 25, 50);
  assert.equal(page1.items.length, 25);
  assert.equal(page1.next, 25);
  assert.equal(page2.next, 50);
  assert.equal(page3.next, null, '末页 next 为 null');
  assert.equal(page1.total, 60);

  // 检索结果分页（任务书：按归属确定会话 ID 后再检索、去重和分页）。
  const many = [];
  for (let i = 0; i < 5; i++) {
    many.push({ id: `page-${i}`, title: `批量 ${KW} ${i}`, workingDirectory: 'D:/p', projectId: 'p', events: [] });
  }
  const found = searchSessions(many, KW);
  assert.equal(found.length, 5);
  const rPage = paginate(found, 2, 0);
  assert.equal(rPage.items.length, 2);
  assert.equal(rPage.next, 2);
  assert.equal(rPage.total, 5);
});

t('缺失与损坏记录不崩溃', () => {
  const records = [
    null,
    'oops',
    42,
    {},
    { id: '', title: 'no id' },
    { id: 'no-events', title: '无事件', events: null },
    { id: 'corrupt-events', title: '损坏事件', events: [null, { seq: 1, type: 'user/message', data: { message: { role: '', content: [{ type: 'text', text: '缺角色' }] } } }] },
  ];
  assert.doesNotThrow(() => searchSessions(records, KW));
  const out = searchSessions(records, '无事件');
  assert.equal(out.length, 1);
  assert.equal(out[0].session.id, 'no-events');

  const corrupt = parseEvents([null, { seq: 1, type: 'user/message', data: { message: { role: '', content: [] } } }]);
  assert.ok(corrupt.corruptCount >= 1);
  assert.ok(corrupt.warnings.length >= 1);
});

t('预览为空不认定会话为空', () => {
  const empty = emptyPreviewSession();
  const parsed = parseEvents(empty.events);
  assert.equal(parsed.messages.length, 0, '预览为空');
  assert.ok(parsed.toolEvents.length > 0 && parsed.compactionCount > 0, '会话并非空：有工具记录与压缩帧');

  const byToolText = searchSessions([empty], 'some output');
  assert.equal(byToolText.length, 0, '默认检索不命中工具文本');
  const withTools = searchSessions([empty], 'some output', { includeTools: true });
  assert.equal(withTools.length, 1, '开启工具检索后可命中');
  assert.equal(withTools[0].matchedFields.tool, true);
});

t('大小写敏感开关与按 ID 去重', () => {
  const rec = {
    id: 'case-1', title: 'Gravity Waves 101', workingDirectory: 'D:/p', projectId: 'p',
    tags: [], events: [userMessage(0, 'HELLO'), assistantMessage(1, 'world')],
  };
  assert.equal(searchSessions([rec], 'gravity waves').length, 1, '默认大小写不敏感');
  assert.equal(searchSessions([rec], 'gravity waves', { caseInsensitive: false }).length, 0, '关闭后不命中');
  assert.equal(searchSessions([rec], 'HELLO', { caseInsensitive: false })[0].matchedFields.user, true);

  const dup = { id: 'dup', title: KW, workingDirectory: 'D:/p', projectId: 'p', events: [] };
  const out = searchSessions([dup, { ...dup }, null], KW);
  assert.equal(out.length, 1, '按会话 ID 去重');
});

t('空关键词返回全部且各字段未命中', () => {
  const out = searchSessions(fixtureRecords(), '');
  assert.equal(out.length, 6, '去重后全部会话');
  assert.ok(out.every(r => Object.values(r.matchedFields).every(v => v === false)));
});

after(() => {
  if (failures > 0) throw new Error(`search: ${failures} test(s) failed`);
  console.log('SEARCH=PASS');
});
