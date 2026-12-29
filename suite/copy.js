// 流眄 DSH 综合增强套件 · 复制（任务书 04）
// 纯函数，复制无需模型：本地标题、会话 ID、当前工作目录、会话链接、
// Markdown、最近一轮对话、全部用户提问、全部可见对话。
// DSH 的用户角色还承载注入上下文，须先按来源过滤，再交给通用消息解析器。

import {
  normalizeSession,
  sessionLink,
  renderMarkdown,
  lastRound,
  allUserQuestions,
  allVisibleConversation,
} from './model.js';

// DSH 0.4 的人工输入由 source.kind=user 标明。兼容旧版没有消息 id 和 source 的纯文本事件。
// 绝不按正文前缀猜测，用户本人可以输入任意文字。
export function isConversationEvent(event) {
  if (event?.surfaceOp != null && event.surfaceOp !== 'append') return false;
  const data = event?.data;
  if (!data) return false;
  if (event.type === 'assistant/message') {
    const message = data.message;
    return !!message && (!message.role || message.role === 'assistant')
      && (!message.source || message.source.kind === 'model');
  }
  if (event.type !== 'user/message') return false;
  const message = data.message ?? data;
  if (message.role && message.role !== 'user') return false;
  const source = data.source ?? message.source;
  return source == null ? !message.id && !event.surfaceOp : source.kind === 'user';
}

/**
 * 生成复制变体。
 * @param {object} session 会话记录（会话字段）。
 * @param {Array} events 对话事件数组。
 */
export function buildCopyVariants(session, events, host) {
  const s = normalizeSession(session && typeof session === 'object' ? session : {});
  const evts = Array.isArray(events) ? events.filter(isConversationEvent) : [];
  return {
    title: s.title,
    sessionId: s.id,
    workingDirectory: s.workingDirectory,
    sessionLink: sessionLink(s, host),
    markdown: renderMarkdown(evts),
    lastRound: lastRound(evts),
    allUserQuestions: allUserQuestions(evts),
    allVisibleConversation: allVisibleConversation(evts),
  };
}
