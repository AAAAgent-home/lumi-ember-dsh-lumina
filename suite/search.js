// 按会话归属确定候选后执行字面匹配。搜索和复制使用同一套用户输入来源判定。
import { normalizeSession } from './model.js';
import { isConversationEvent } from './copy.js';

const leadingContext = 36;

function* toolText(events) {
  for (const event of events) {
    const data = event?.data;
    if (!data) continue;
    if (event.type === 'tool/call') {
      yield data.name ?? data.toolName;
      yield data.arguments;
    } else if (event.type === 'tool/result') {
      yield data.text ?? data.result;
      if (Array.isArray(data.message?.content)) {
        for (const part of data.message.content) if (part?.type === 'text') yield part.text;
      }
      yield data.error?.code;
      yield data.error?.reason;
    }
  }
}

// 与 model.js 的可见正文一致，保留段落间换行。搜索无需构造整份消息和附件列表。
function messageText(data) {
  const parts = Array.isArray(data.message?.content) ? data.message.content : data.content;
  if (!Array.isArray(parts)) return '';
  let text;
  for (const part of parts) {
    if (part?.type !== 'text' || typeof part.text !== 'string') continue;
    text = text === undefined ? part.text : text + '\n' + part.text;
  }
  return text ?? '';
}

// 只证明一个字段中的唯一短消息。它必须能原样完整显示，且大小写折叠不改变文本。
// 有另一条同角色消息、工具命中或多角色命中时，后续检索仍需完整事件。
export function singleShortHit(events, fields) {
  if (!fields || fields.tool || fields.user === fields.assistant || !events || events.length > 32) return;
  const type = fields.user ? 'user/message' : 'assistant/message';
  let only;
  for (const event of events) {
    if (event?.type !== type || !isConversationEvent(event)) continue;
    if (only) return;
    only = event;
  }
  const value = only && messageText(only.data);
  if (value && value.length <= leadingContext && value.toLowerCase() === value) return value;
}

export function searchSessions(records, query, options = {}) {
  const fold = options.caseInsensitive === false ? value => value : value => value.toLowerCase();
  const needle = fold(typeof query === 'string' ? query.trim() : '');
  const results = [], seen = new Set();
  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || typeof raw !== 'object') continue;
    const session = normalizeSession(raw);
    if (!session.id || seen.has(session.id)) continue;
    seen.add(session.id);
    const matchedFields = {title: false, user: false, assistant: false, tags: false, tool: false};
    let snippet = '';
    function match(field, text) {
      if (matchedFields[field] || typeof text !== 'string') return;
      const start = fold(text).indexOf(needle);
      if (start < 0) return;
      matchedFields[field] = true;
      if (snippet) return;
      const from = Math.max(0, start - leadingContext), to = Math.min(text.length, start + 112);
      snippet = (from > 0 ? '…' : '') + text.slice(from, to).replace(/\s+/gu, ' ') + (to < text.length ? '…' : '');
    }
    if (needle) {
      const events = Array.isArray(raw.events) ? raw.events : [];
      match('title', session.title);
      for (const tag of session.tags) match('tags', tag);
      for (const event of events) {
        if (!isConversationEvent(event)) continue;
        const role = event.type === 'user/message' ? 'user' : 'assistant';
        if (!matchedFields[role]) match(role, messageText(event.data));
        if (matchedFields.user && matchedFields.assistant) break;
      }
      if (options.includeTools === true) for (const text of toolText(events)) {
        match('tool', text);
        if (matchedFields.tool) break;
      }
      if (!Object.values(matchedFields).some(Boolean)) continue;
    }
    results.push({session, matchedFields, snippet});
  }
  return results;
}
