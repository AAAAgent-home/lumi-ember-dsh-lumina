// 流眄 DSH 综合增强套件 · 共享数据模型
// 主机无关（host-agnostic）：模块只消费普通会话记录与对话事件数组，
// 既可用合成夹具离线测试，也可在集成时适配真实 DSH 宿主服务。
// 事件解析同时兼容两种形态：
//   - 合成夹具：data.message.{role,content}；type 为 user/message、assistant/message、tool/*、system/reminder、compaction。
//   - 真实 DSH v4：user/message 的正文在 data.content；assistant/message 在 data.message.content；
//     压缩帧为 compaction/summary|start|end|prune；工具名为 data.name；会话头 type=session。
// 由主代理维护；A/B/C 子代理只读不改。

export const DSH_HOSTS = Object.freeze(['0.4.0-rc.1','0.4.0-rc.2']);
export const SUITE_VERSION = '0.0.1-beta.3';

// 模块开关标识（任务书「统一安装，独立启停」）。
export const MODULES = Object.freeze({
  appearance: 'appearance',   // 外观（琥珀皮肤）
  mascot: 'mascot',           // 桌宠
  sidebar: 'sidebar',         // 增强侧栏
  manager: 'manager',         // 会话管理器
  contextMenu: 'contextMenu', // 右键增强
  multiWindow: 'multiWindow', // 多窗口
  worktree: 'worktree',       // Git 工作树
});

export const MODULE_IDS = Object.freeze(Object.values(MODULES));

export const ROLES = Object.freeze({ user: 'user', assistant: 'assistant', system: 'system' });

// 会话记录规范化。raw 可来自合成夹具或真实宿主适配层。
// 所有字段缺失时给出安全默认，绝不伪造真实模型/预设/运行状态。
export function normalizeSession(raw = {}) {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const forkedFrom = raw.forkedFrom ?? raw.parentSession ?? null;
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : '',
    workingDirectory: typeof raw.workingDirectory === 'string' ? raw.workingDirectory : '',
    projectId: typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : null,
    archived: raw.archived === true,
    forkedFrom: typeof forkedFrom === 'string' && forkedFrom.trim() ? forkedFrom.trim() : null,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : null,
    agentPreset: typeof raw.agentPreset === 'string' && raw.agentPreset.trim() ? raw.agentPreset.trim() : null,
    tags: Array.isArray(raw.tags) ? raw.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()) : [],
    section: typeof raw.section === 'string' && raw.section.trim() ? raw.section.trim() : null,
    sideConversations: Array.isArray(raw.sideConversations)
      ? raw.sideConversations.filter(s => typeof s === 'string' && s.trim()).map(s => s.trim())
      : [],
    running: raw.running === true,
    origin: typeof raw.origin === 'string' ? raw.origin : null,
    delegationDepth: Number.isSafeInteger(raw.delegationDepth) ? raw.delegationDepth : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

// 事件类型常量（与真实 DSH 会话事件对齐；兼容合成夹具的简化事件）。
export const EVENT_TYPES = Object.freeze({
  session: 'session',
  userMessage: 'user/message',
  assistantMessage: 'assistant/message',
  systemMessage: 'system/message',
  systemReminder: 'system/reminder',
  toolCall: 'tool/call',
  toolResult: 'tool/result',
  modelSelection: 'model/selection',
  compaction: 'compaction',
  compactionSummary: 'compaction/summary',
  compactionStart: 'compaction/start',
  compactionEnd: 'compaction/end',
  compactionPrune: 'compaction/prune',
});

const COMPACTION_TYPES = new Set([
  EVENT_TYPES.compaction, EVENT_TYPES.compactionSummary,
  EVENT_TYPES.compactionStart, EVENT_TYPES.compactionEnd, EVENT_TYPES.compactionPrune,
]);

// 真实 DSH 的结构性/控制事件：非对话消息，静默跳过，不计入损坏。
const CONTROL_TYPES = new Set([
  'session', 'model/selection', 'turn/start', 'turn/end', 'step/start', 'step/end',
  'sandbox/mode', 'approval/policy', 'permission/preset', 'agent/inbox/spliced',
  'request/header', 'request/context', 'job/registered', 'job/settled',
  'deliverables/presented', 'subagent/descriptor',
]);

// 从内容数组提取可见文本（仅 type==='text'；reasoning/工具回执不算正文）。
function textOfContent(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter(c => c && c.type === 'text' && typeof c.text === 'string')
    .map(c => c.text)
    .join('\n');
}

// 从内容数组提取附件（非 text、非 reasoning 的项）。
function attachmentsOfContent(content) {
  if (!Array.isArray(content)) return [];
  return content
    .map((c, index) => (c && c.type !== 'text' && c.type !== 'reasoning' ? { type: c.type, index } : null))
    .filter(Boolean);
}

// 取消息内容数组：真实 DSH 中 assistant/message 在 data.message.content，
// user/message 在 data.content；合成夹具在 data.message.content。统一兼容。
function contentOf(data) {
  if (!data || typeof data !== 'object') return [];
  if (data.message && Array.isArray(data.message.content)) return data.message.content;
  if (Array.isArray(data.content)) return data.content;
  return [];
}

// 解析对话事件数组。处理：压缩帧、缺失记录、损坏记录、工具调用/结果、系统消息。
// 返回 { messages, toolEvents, compactionCount, corruptCount, missingCount, warnings }。
// messages 仅含可见 user/assistant 文本消息（供阅读器与「全部可见对话」使用）。
export function parseEvents(events) {
  const list = Array.isArray(events) ? events : [];
  const messages = [];
  const toolEvents = [];
  const warnings = [];
  let compactionCount = 0;
  let corruptCount = 0;
  let missingCount = 0;

  const roleFromType = (type) => {
    if (type === EVENT_TYPES.userMessage) return 'user';
    if (type === EVENT_TYPES.assistantMessage) return 'assistant';
    if (type === EVENT_TYPES.systemMessage || type === EVENT_TYPES.systemReminder) return 'system';
    return null;
  };

  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e == null || typeof e !== 'object') { corruptCount++; warnings.push(`event[${i}]: null/non-object`); continue; }
    const seq = Number.isSafeInteger(e.seq) ? e.seq : i;
    const type = typeof e.type === 'string' ? e.type : '';
    const data = e.data && typeof e.data === 'object' ? e.data : {};

    try {
      if (COMPACTION_TYPES.has(type)) { compactionCount++; continue; }
      if (CONTROL_TYPES.has(type)) continue;
      if (type === EVENT_TYPES.toolCall || type === EVENT_TYPES.toolResult) {
        const toolName = data.toolName ?? data.name ?? null;
        const text = typeof data.text === 'string' ? data.text
          : typeof data.result === 'string' ? data.result
          : typeof data.arguments === 'string' ? data.arguments : '';
        toolEvents.push({ seq, type, toolName, text, callId: data.callId ?? null });
        continue;
      }
      const typeRole = roleFromType(type);
      const message = data.message && typeof data.message === 'object' ? data.message : null;
      const declaredRole = message && (message.role === 'user' || message.role === 'assistant') ? message.role : null;
      const role = typeRole || declaredRole;
      if (role === 'system') continue; // 系统提醒/系统消息不进入用户对话正文
      if (role === 'user' || role === 'assistant') {
        const content = contentOf(data);
        const text = textOfContent(content);
        const attachments = attachmentsOfContent(content);
        if (!text && attachments.length === 0) { missingCount++; warnings.push(`event[${seq}]: empty message`); continue; }
        messages.push({ seq, role, text, attachments });
        continue;
      }
      // 未知类型：计入损坏，不丢弃，便于发现宿主新增事件。
      corruptCount++;
      warnings.push(`event[${seq}]: unknown type "${type}"`);
    } catch (err) {
      corruptCount++;
      warnings.push(`event[${seq}]: parse error ${err && err.message ? err.message : err}`);
    }
  }

  return { messages, toolEvents, compactionCount, corruptCount, missingCount, warnings };
}

// 可见消息（user/assistant 正文）。与参考实现 visibleMessages 对齐。
export function visibleMessages(events) {
  return parseEvents(events).messages;
}

// 全部用户提问正文（不混入系统提醒与工具回执）。
export function allUserQuestions(events) {
  return parseEvents(events).messages
    .filter(m => m.role === 'user')
    .map(m => m.text)
    .filter(t => t && t.trim().length);
}

// 最近一轮对话：最后一条 user 消息 + 其后所有 assistant 消息。
export function lastRound(events) {
  const msgs = parseEvents(events).messages;
  let start = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'user') { start = i; break; }
  }
  if (start === -1) return [];
  return msgs.slice(start).map(m => ({ role: m.role, text: m.text }));
}

// 全部可见对话（Markdown 之前的纯文本形态）。
export function allVisibleConversation(events) {
  return parseEvents(events).messages.map(m => ({ role: m.role, text: m.text }));
}

// 渲染为 Markdown（供复制「全部可见对话」/「Markdown」）。
export function renderMarkdown(events) {
  const msgs = parseEvents(events).messages;
  return msgs.map(m => `**${m.role === 'user' ? '用户' : '助手'}**\n\n${m.text}`).join('\n\n---\n\n');
}

// 会话链接：可定位真实会话。宿主提供链接模板时优先使用；否则给出可识别的占位。
export function sessionLink(session, host) {
  if (host && typeof host.sessionLink === 'function') {
    const link = host.sessionLink(session);
    if (typeof link === 'string' && link.trim()) return link.trim();
  }
  return `dsh://session/${encodeURIComponent(session.id || '')}`;
}

// 去重：按会话 ID 保留首次出现（任务书「按归属确定会话 ID 后再检索、去重和分页」）。
export function dedupeById(sessions) {
  const seen = new Set();
  const out = [];
  for (const s of sessions) {
    if (!s || !s.id) continue;
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

// 分页：返回 { items, next, total }。next 为下一页起始下标，null 表示末页。
export function paginate(items, pageSize, offset = 0) {
  const size = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 50;
  const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  const slice = items.slice(start, start + size);
  const next = start + size < items.length ? start + size : null;
  return { items: slice, next, total: items.length, offset: start };
}

// 解析真实 DSH 会话头（type=session）与模型选择，得到宿主级元数据。
// 返回 { id, createdAt, cwd, parentSession, agentPreset, origin, delegationDepth, isSeeded, model, modelProvider, reasoningEffort }。
export function parseSessionHeader(events) {
  const list = Array.isArray(events) ? events : [];
  const out = {
    id: null, createdAt: null, cwd: '', parentSession: null, agentPreset: null,
    origin: null, delegationDepth: null, isSeeded: null,
    model: null, modelProvider: null, reasoningEffort: null,
  };
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const data = e.data && typeof e.data === 'object' ? e.data : {};
    if (e.type === EVENT_TYPES.session) {
      if (typeof e.id === 'string') out.id = e.id;
      if (typeof e.createdAt === 'number') out.createdAt = new Date(e.createdAt).toISOString();
      if (typeof e.cwd === 'string') out.cwd = e.cwd;
      if (typeof e.parentSession === 'string') out.parentSession = e.parentSession;
      if (typeof e.agentPreset === 'string') out.agentPreset = e.agentPreset;
      if (typeof e.origin === 'string') out.origin = e.origin;
      if (Number.isSafeInteger(e.delegationDepth)) out.delegationDepth = e.delegationDepth;
      if (typeof e.isSeeded === 'boolean') out.isSeeded = e.isSeeded;
    } else if (e.type === EVENT_TYPES.modelSelection) {
      if (typeof data.model === 'string') out.model = data.model;
      if (typeof data.provider === 'string') out.modelProvider = data.provider;
      if (typeof data.reasoningEffort === 'string') out.reasoningEffort = data.reasoningEffort;
    }
  }
  return out;
}

// 由真实事件流构建规范化会话记录（真实宿主适配层使用）。
// title 不在会话文件内，由宿主会话标题服务或工作区提供；缺省为空串，不伪造。
export function buildRecordFromEvents(id, events, options = {}) {
  const header = parseSessionHeader(events);
  return normalizeSession({
    id: header.id || id,
    title: typeof options.title === 'string' ? options.title : '',
    workingDirectory: header.cwd,
    forkedFrom: header.parentSession,
    agentPreset: header.agentPreset,
    model: header.model,
    origin: header.origin,
    delegationDepth: header.delegationDepth,
    createdAt: header.createdAt,
    projectId: options.projectId ?? null,
    archived: options.archived === true,
    tags: Array.isArray(options.tags) ? options.tags : [],
    section: options.section ?? null,
    sideConversations: Array.isArray(options.sideConversations) ? options.sideConversations : [],
    running: options.running === true,
  });
}
