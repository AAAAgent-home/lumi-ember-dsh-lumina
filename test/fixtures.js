// 合成会话夹具（任务书「合成会话、临时项目」）。主机无关，供离线测试。
// 覆盖：字段检索、父子项目、分叉链、侧对话、运行/空闲、压缩帧、缺失与损坏记录。

export function userMessage(seq, text) {
  return { seq, type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text }] } } };
}
export function assistantMessage(seq, text) {
  return { seq, type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text }] } } };
}
export function toolCall(seq, toolName) {
  return { seq, type: 'tool/call', data: { toolName } };
}
export function toolResult(seq, toolName, text) {
  return { seq, type: 'tool/result', data: { toolName, text } };
}
export function systemReminder(seq, text) {
  return { seq, type: 'system/reminder', data: { message: { role: 'system', content: [{ type: 'text', text }] } } };
}
export function compaction(seq, summary) {
  return { seq, type: 'compaction', data: { summary } };
}

// 共享检索关键词，分别落在标题 / 用户消息 / 助手回复 / 标签 / 工具输出。
export const KW = '引力波';

export function searchSessions() {
  return [
    { id: 'session-title', title: `观测${KW}的笔记`, workingDirectory: 'D:/proj/a', projectId: 'proj-a',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null, sideConversations: [], running: false,
      events: [userMessage(0, '你好'), assistantMessage(1, '你好，有什么可以帮您？')] },
    { id: 'session-user', title: '日常对话', workingDirectory: 'D:/proj/a', projectId: 'proj-a',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null, sideConversations: [], running: false,
      events: [userMessage(0, `请解释一下${KW}`), assistantMessage(1, '引力波是时空的涟漪。')] },
    { id: 'session-reply', title: '闲聊', workingDirectory: 'D:/proj/b', projectId: 'proj-b',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null, sideConversations: [], running: false,
      events: [userMessage(0, 'LIGO 是什么？'), assistantMessage(1, `LIGO 探测到了${KW}。`)] },
    { id: 'session-tag', title: '物理收藏', workingDirectory: 'D:/proj/b', projectId: 'proj-b',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [KW, '天文'], section: null, sideConversations: [], running: false,
      events: [userMessage(0, '标记一下'), assistantMessage(1, '已标记。')] },
    { id: 'session-toolonly', title: '数据脚本', workingDirectory: 'D:/proj/c', projectId: 'proj-c',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null, sideConversations: [], running: false,
      events: [userMessage(0, '跑一下分析'), toolCall(1, 'bash'), toolResult(2, 'bash', `输出包含${KW}信号`), assistantMessage(3, '分析完成。')] },
    { id: 'session-nomatch', title: '无关会话', workingDirectory: 'D:/proj/c', projectId: 'proj-c',
      archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null, sideConversations: [], running: false,
      events: [userMessage(0, '今天天气不错'), assistantMessage(1, '是啊。')] },
  ];
}

// 父子项目与工作区树（任务书 03：sociology、sociology/fairagent-polarization、第三级）。
export function workspaceTree() {
  return {
    registeredWorkspaces: [
      { path: 'D:/work/sociology', projectId: 'soc' },
      { path: 'D:/work/sociology/fairagent-polarization', projectId: 'fairagent' },
      { path: 'D:/work/sociology/fairagent-polarization/deep-dive', projectId: 'deep' },
      { path: 'D:/work/other', projectId: 'other' },
      { path: 'D:/work/sociol', projectId: 'sociol-prefix' }, // 相似前缀，不应误配
    ],
  };
}

// 分叉链：源会话 + 分叉（继承模型/预设）+ 四种配置情形。
export function forkSessions() {
  return [
    { id: 'session-source', title: '源会话', workingDirectory: 'D:/proj/src', projectId: 'src',
      archived: false, model: 'model-X', agentPreset: 'preset-A', tags: [], section: null,
      sideConversations: [], running: false,
      events: [userMessage(0, '第一个问题'), assistantMessage(1, '第一个回答'),
               userMessage(2, '第二个问题'), assistantMessage(3, '第二个回答')] },
  ];
}

// 删除安全固定用例（任务书 05）：3 条主会话，A 有 2 条空闲侧对话，B 空闲，C 在运行。
export function deleteSafetySessions() {
  return [
    { id: 'session-A', title: '主会话 A', workingDirectory: 'D:/proj/d', projectId: 'd',
      archived: true, model: 'm1', agentPreset: 'p1', tags: [], section: null,
      sideConversations: ['session-A-side1', 'session-A-side2'], running: false,
      events: [userMessage(0, 'A 的问题'), assistantMessage(1, 'A 的回答')] },
    { id: 'session-A-side1', title: 'A 侧对话 1', workingDirectory: 'D:/proj/d', projectId: 'd',
      archived: true, model: 'm1', agentPreset: 'p1', tags: [], section: null,
      sideConversations: [], running: false, forkedFrom: 'session-A',
      events: [userMessage(0, 'A1 的问题'), assistantMessage(1, 'A1 的回答')] },
    { id: 'session-A-side2', title: 'A 侧对话 2', workingDirectory: 'D:/proj/d', projectId: 'd',
      archived: true, model: 'm1', agentPreset: 'p1', tags: [], section: null,
      sideConversations: [], running: false, forkedFrom: 'session-A',
      events: [userMessage(0, 'A2 的问题'), assistantMessage(1, 'A2 的回答')] },
    { id: 'session-B', title: '主会话 B', workingDirectory: 'D:/proj/d', projectId: 'd',
      archived: true, model: 'm1', agentPreset: 'p1', tags: [], section: null,
      sideConversations: [], running: false,
      events: [userMessage(0, 'B 的问题'), assistantMessage(1, 'B 的回答')] },
    { id: 'session-C', title: '主会话 C（运行中）', workingDirectory: 'D:/proj/d', projectId: 'd',
      archived: true, model: 'm1', agentPreset: 'p1', tags: [], section: null,
      sideConversations: [], running: true,
      events: [userMessage(0, 'C 的问题'), assistantMessage(1, 'C 的回答')] },
  ];
}

// 长会话（分页）+ 多压缩帧 + 缺失与损坏记录（任务书 02）。
export function longSession() {
  const events = [];
  let seq = 0;
  for (let i = 0; i < 30; i++) {
    events.push(userMessage(seq++, `问题 ${i}`));
    events.push(assistantMessage(seq++, `回答 ${i}`));
    if (i === 9) events.push(compaction(seq++, '压缩帧 1'));
    if (i === 19) events.push(compaction(seq++, '压缩帧 2'));
    if (i === 25) events.push(compaction(seq++, '压缩帧 3'));
  }
  // 损坏记录：null 与未知类型。
  events.push(null);
  events.push({ seq: seq++, type: 'mystery/unknown', data: {} });
  // 缺失记录：正文为空的消息（阅读器不应崩溃，计入 missing 而非 messages）。
  events.push({ seq: seq++, type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text: '' }] } } });
  return {
    id: 'session-long', title: '长会话', workingDirectory: 'D:/proj/long', projectId: 'long',
    archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null,
    sideConversations: [], running: false, events,
  };
}

// 真实 DSH v4 事件形态夹具：会话头 type=session、model/selection、
// user/message 正文在 data.content、assistant/message 在 data.message.content、
// compaction/summary、tool/call 用 data.name。供真实宿主适配层与兼容性测试。
export function realFormatSession() {
  return {
    id: 'session-real', title: '真实形态会话', workingDirectory: 'D:\\projects\\sociology', projectId: 'soc',
    archived: false, model: 'qwen4-35B-a3b', agentPreset: 'standard', tags: [], section: null,
    sideConversations: [], running: false,
    events: [
      { type: 'session', version: 4, id: 'session-real', createdAt: 1797820983458, cwd: 'D:\\projects\\sociology',
        parentSession: 'session-parent-xyz', isSeeded: false, origin: 'subagent', delegationDepth: 1, agentPreset: 'standard' },
      { type: 'model/selection', seq: 1, time: 1797820983500, data: { provider: 'strata', model: 'qwen4-35B-a3b', reasoningEffort: 'xhigh' } },
      { type: 'user/message', seq: 2, time: 1797820983501, data: { content: [{ type: 'text', text: '真实格式的用户提问' }] } },
      { type: 'assistant/message', seq: 3, time: 1797820983502, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'reasoning', text: '内部思考' }, { type: 'text', text: '真实格式的助手回答' }] } } },
      { type: 'tool/call', seq: 4, time: 1797820983503, data: { turn: 1, step: 1, callId: 'call_x', name: 'read', arguments: '{"file_path":"x"}' } },
      { type: 'tool/result', seq: 5, time: 1797820983504, data: { turn: 1, step: 1, callId: 'call_x', text: '工具输出' } },
      { type: 'compaction/summary', seq: 6, time: 1797820983505, data: { compactionId: 'c1', summary: [{ type: 'text', text: '压缩摘要' }] } },
      { type: 'system/message', seq: 7, time: 1797820983506, data: { message: { role: 'system', content: [{ type: 'text', text: '系统提示' }] } } },
    ],
  };
}

// 空预览会话（预览为空但会话非空：有压缩帧/工具记录，无可见消息）。
export function emptyPreviewSession() {
  return {
    id: 'session-empty-preview', title: '空预览会话', workingDirectory: 'D:/proj/e', projectId: 'e',
    archived: false, model: 'm1', agentPreset: 'p1', tags: [], section: null,
    sideConversations: [], running: false,
    events: [compaction(0, '全部被压缩'), toolCall(1, 'bash'), toolResult(2, 'bash', 'some output')],
  };
}

export function allFixtures() {
  return {
    searchSessions: searchSessions(),
    workspaceTree: workspaceTree(),
    forkSessions: forkSessions(),
    deleteSafetySessions: deleteSafetySessions(),
    longSession: longSession(),
    emptyPreviewSession: emptyPreviewSession(),
    realFormatSession: realFormatSession(),
  };
}
