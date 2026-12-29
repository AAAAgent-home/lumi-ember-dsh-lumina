// 按会话归属确定候选后执行字面匹配。搜索和复制使用同一套用户输入来源判定。
import { normalizeSession, visibleMessages } from './model.js';
import { isConversationEvent } from './copy.js';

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
      const from = Math.max(0, start - 36), to = Math.min(text.length, start + 112);
      snippet = (from > 0 ? '…' : '') + text.slice(from, to).replace(/\s+/gu, ' ') + (to < text.length ? '…' : '');
    }
    if (needle) {
      const events = Array.isArray(raw.events) ? raw.events : [];
      match('title', session.title);
      for (const tag of session.tags) match('tags', tag);
      for (const msg of visibleMessages(events.filter(isConversationEvent))) match(msg.role, msg.text);
      if (options.includeTools === true) for (const text of toolText(events)) match('tool', text);
      if (!Object.values(matchedFields).some(Boolean)) continue;
    }
    results.push({session, matchedFields, snippet});
  }
  return results;
}
