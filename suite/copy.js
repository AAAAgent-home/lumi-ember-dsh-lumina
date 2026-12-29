// 流眄 DSH 综合增强套件 · 复制（任务书 04）
// 纯函数，复制无需模型：本地标题、会话 ID、当前工作目录、会话链接、
// Markdown、最近一轮对话、全部用户提问、全部可见对话。
// 「全部用户提问」不混入系统提醒与工具回执（由 model.allUserQuestions 保证）。

import {
  normalizeSession,
  sessionLink,
  renderMarkdown,
  lastRound,
  allUserQuestions,
  allVisibleConversation,
} from './model.js';

/**
 * 生成复制变体。
 * @param {object} session 会话记录（会话字段）。
 * @param {Array} events 对话事件数组。
 */
export function buildCopyVariants(session, events) {
  const s = normalizeSession(session && typeof session === 'object' ? session : {});
  const evts = Array.isArray(events) ? events : [];
  return {
    title: s.title,
    sessionId: s.id,
    workingDirectory: s.workingDirectory,
    sessionLink: sessionLink(s), // 宿主提供链接模板时优先；否则占位链接。
    markdown: renderMarkdown(evts),
    lastRound: lastRound(evts),
    allUserQuestions: allUserQuestions(evts),
    allVisibleConversation: allVisibleConversation(evts),
  };
}
