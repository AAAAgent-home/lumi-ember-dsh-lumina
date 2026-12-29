// 复制模块测试（任务书 04 验收项）。node:test + node:assert。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

import { buildCopyVariants } from '../suite/copy.js';
import { forkSessions, userMessage, assistantMessage, systemReminder, toolCall, toolResult } from './fixtures.js';

let failures = 0;
function t(name, fn) {
  test(name, async () => {
    try { await fn(); } catch (err) { failures++; throw err; }
  });
}

t('各复制变体齐全且内容正确', () => {
  const source = forkSessions()[0];
  const events = [
    userMessage(0, '第一个问题'),
    assistantMessage(1, '第一个回答'),
    userMessage(2, '第二个问题'),
    assistantMessage(3, '第二个回答'),
  ];
  const v = buildCopyVariants(source, events);

  assert.equal(v.title, '源会话');
  assert.equal(v.sessionId, 'session-source');
  assert.equal(v.workingDirectory, 'D:/proj/src');
  assert.equal(v.sessionLink, 'dsh://session/session-source', '会话链接可定位真实会话');

  assert.match(v.markdown, /用户[\s\S]*第一个问题/);
  assert.match(v.markdown, /助手[\s\S]*第二个回答/);
  assert.equal(v.markdown.split('---').length, 4, '四条可见消息以分隔线相连');

  assert.deepEqual(v.lastRound, [
    { role: 'user', text: '第二个问题' },
    { role: 'assistant', text: '第二个回答' },
  ], '最近一轮对话');

  assert.deepEqual(v.allUserQuestions, ['第一个问题', '第二个问题']);
  assert.deepEqual(v.allVisibleConversation, [
    { role: 'user', text: '第一个问题' },
    { role: 'assistant', text: '第一个回答' },
    { role: 'user', text: '第二个问题' },
    { role: 'assistant', text: '第二个回答' },
  ]);
});

t('全部用户提问不混入系统提醒与工具回执', () => {
  const source = forkSessions()[0];
  const events = [
    userMessage(0, '真实提问一'),
    systemReminder(1, '系统提醒：上下文接近上限'),
    toolCall(2, 'bash'),
    toolResult(3, 'bash', '工具回执：命令输出 42'),
    assistantMessage(4, '回答一'),
    systemReminder(5, '系统提醒：请继续'),
    userMessage(6, '真实提问二'),
    assistantMessage(7, '回答二'),
  ];
  const v = buildCopyVariants(source, events);
  assert.deepEqual(v.allUserQuestions, ['真实提问一', '真实提问二'], '只含用户提问');
  assert.ok(!v.allUserQuestions.some(q => q.includes('系统提醒')), '无系统提醒混入');
  assert.ok(!v.allUserQuestions.some(q => q.includes('工具回执')), '无工具回执混入');
  // 可见对话同样不含系统提醒与工具事件。
  assert.equal(v.allVisibleConversation.length, 4);
  assert.ok(v.allVisibleConversation.every(m => m.role === 'user' || m.role === 'assistant'));
  // 最近一轮只取最后的用户+助手。
  assert.deepEqual(v.lastRound.map(m => m.text), ['真实提问二', '回答二']);
});

t('复制无需模型：纯数据输入即可', () => {
  const v = buildCopyVariants({ id: 'x', title: '无事件会话', workingDirectory: 'D:/tmp', projectId: 'p' }, []);
  assert.equal(v.title, '无事件会话');
  assert.equal(v.sessionId, 'x');
  assert.equal(v.workingDirectory, 'D:/tmp');
  assert.equal(v.sessionLink, 'dsh://session/x');
  assert.equal(v.markdown, '');
  assert.deepEqual(v.lastRound, []);
  assert.deepEqual(v.allUserQuestions, []);
  assert.deepEqual(v.allVisibleConversation, []);
  // 记录缺失字段不崩溃。
  assert.doesNotThrow(() => buildCopyVariants(null, null));
});

after(() => {
  if (failures > 0) throw new Error(`copy: ${failures} test(s) failed`);
  console.log('COPY=PASS');
});
