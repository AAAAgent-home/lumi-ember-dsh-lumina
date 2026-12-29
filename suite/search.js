// 流眄 DSH 综合增强套件 · 会话检索（任务书 02）
// 纯函数：消费普通会话记录（会话字段 + events 数组），主机无关。
// 默认只按 标题/用户消息/助手回复/标签 匹配；工具调用与结果仅在
// includeTools=true 时计入。按会话 ID 去重（保留首次出现）。

import { normalizeSession, parseEvents } from './model.js';

const MATCH_FIELDS = ['title', 'user', 'assistant', 'tags', 'tool'];

function contains(haystack, needle, caseInsensitive) {
  const text = typeof haystack === 'string' ? haystack : '';
  if (!text) return false;
  return caseInsensitive
    ? text.toLowerCase().includes(needle)
    : text.includes(needle);
}

/**
 * 检索会话记录。
 * @param {Array} records 会话记录数组（夹具或宿主适配层数据）。
 * @param {string} query 关键词；空关键词视为不过滤，返回全部（去重后）。
 * @param {object} options
 *   includeTools: 工具调用/结果是否计入检索（默认 false）。
 *   caseInsensitive: 大小写不敏感（默认 true）。
 * @returns {Array<{session: object, matchedFields: Record<string, boolean>}>}
 *   session 为 normalizeSession 结果；matchedFields 五个字段分别可验证。
 */
export function searchSessions(records, query, options = {}) {
  const includeTools = options.includeTools === true;
  const caseInsensitive = options.caseInsensitive !== false;
  const rawQuery = typeof query === 'string' ? query.trim() : '';
  const q = caseInsensitive ? rawQuery.toLowerCase() : rawQuery;
  const list = Array.isArray(records) ? records : [];

  const results = [];
  const seen = new Set();

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue; // 缺失/非对象记录不崩溃
    const session = normalizeSession(raw);
    if (!session.id) continue; // 无 ID 的记录不参与检索
    if (seen.has(session.id)) continue; // 按会话 ID 去重，保留首次出现
    seen.add(session.id);

    const parsed = parseEvents(Array.isArray(raw.events) ? raw.events : []);
    const userText = parsed.messages.filter(m => m.role === 'user').map(m => m.text).join('\n');
    const assistantText = parsed.messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n');
    const toolText = parsed.toolEvents.map(t => t.text ?? '').join('\n');

    const haystack = {
      title: session.title,
      user: userText,
      assistant: assistantText,
      tags: session.tags.join('\n'),
      tool: includeTools ? toolText : '', // 未开启时工具输出不计入
    };

    const matchedFields = Object.create(null);
    let any = false;
    if (q === '') {
      for (const field of MATCH_FIELDS) matchedFields[field] = false;
    } else {
      for (const field of MATCH_FIELDS) {
        matchedFields[field] = contains(haystack[field], q, caseInsensitive);
        if (matchedFields[field]) any = true;
      }
      if (!any) continue;
    }

    results.push({ session, matchedFields });
  }

  return results;
}
