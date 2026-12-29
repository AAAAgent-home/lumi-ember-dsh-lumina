// 真实宿主适配层：把 DSH 的会话文件/服务适配为套件数据模型。
// 只读读取真实 .dsh（不安装、不删除、不改日常配置）；也可对接隔离 Host 服务。
// 由主代理维护。

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { buildRecordFromEvents, parseEvents } from './model.js';

// 解码单个 session.v4.jsonl.zstd，返回事件数组。损坏/缺失返回空数组并记录警告。
export function decodeSessionFile(filePath) {
  try {
    const raw = readFileSync(filePath);
    const text = zstdDecompressSync(raw).toString('utf8');
    const events = [];
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { events.push(JSON.parse(t)); } catch { events.push(null); }
    }
    return { events, warnings: [] };
  } catch (err) {
    return { events: [], warnings: [String(err && err.message ? err.message : err)] };
  }
}

// 读取 workspace.json 的归档集合与工作区标题（只读）。
export function readWorkspaceIndex(dshHome) {
  const path = join(dshHome, 'storages', 'workspace.json');
  if (!existsSync(path)) return { archivedSessionIds: [], workspaceTitles: new Map(), available: false };
  try {
    const j = JSON.parse(readFileSync(path, 'utf8'));
    const archivedSessionIds = Array.isArray(j?.global?.archivedSessionIds) ? j.global.archivedSessionIds : [];
    const workspaceTitles = new Map();
    const workspaces = j?.tables?.workspaces || {};
    for (const [id, w] of Object.entries(workspaces)) {
      if (w && typeof w.title === 'string') workspaceTitles.set(id, w.title);
    }
    return { archivedSessionIds, workspaceTitles, available: true };
  } catch {
    return { archivedSessionIds: [], workspaceTitles: new Map(), available: false };
  }
}

// 枚举真实 .dsh 下所有会话（只读）。返回 { records, warnings, scanned }。
// records 为规范化会话记录；archived 来自 workspace.json；title 缺省为空（真实标题由宿主标题服务提供）。
export function listSessionsFromHome(dshHome, options = {}) {
  const sessionsRoot = join(dshHome, 'sessions');
  const limit = Number.isSafeInteger(options.limit) && options.limit > 0 ? options.limit : Infinity;
  const index = readWorkspaceIndex(dshHome);
  const archivedSet = new Set(index.archivedSessionIds);
  const records = [];
  const warnings = [];
  let scanned = 0;
  if (!existsSync(sessionsRoot)) {
    return { records, warnings: ['sessions directory not found'], scanned, index };
  }
  for (const workdir of readdirSync(sessionsRoot)) {
    const workdirPath = join(sessionsRoot, workdir);
    let stat;
    try { stat = statSync(workdirPath); } catch { continue; }
    if (!stat.isDirectory()) continue;
    for (const sessionId of readdirSync(workdirPath)) {
      if (scanned >= limit) return { records, warnings, scanned, index };
      const logPath = join(workdirPath, sessionId, 'session.v4.jsonl.zstd');
      if (!existsSync(logPath)) { warnings.push(`missing log for ${sessionId}`); continue; }
      const { events, warnings: fileWarnings } = decodeSessionFile(logPath);
      for (const w of fileWarnings) warnings.push(`${sessionId}: ${w}`);
      if (!events.length) { warnings.push(`no events for ${sessionId}`); continue; }
      scanned++;
      const record = buildRecordFromEvents(sessionId, events, { archived: archivedSet.has(sessionId) });
      records.push(record);
    }
  }
  return { records, warnings, scanned, index };
}

// 读取指定会话的事件与可见消息（只读）。供搜索/预览/复制使用。
export function readSessionEvents(dshHome, sessionId) {
  const sessionsRoot = join(dshHome, 'sessions');
  if (!existsSync(sessionsRoot)) return { events: [], messages: [], found: false };
  for (const workdir of readdirSync(sessionsRoot)) {
    const logPath = join(sessionsRoot, workdir, sessionId, 'session.v4.jsonl.zstd');
    if (!existsSync(logPath)) continue;
    const { events } = decodeSessionFile(logPath);
    return { events, messages: parseEvents(events).messages, found: true };
  }
  return { events: [], messages: [], found: false };
}
