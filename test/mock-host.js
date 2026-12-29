// 隔离 Host 模拟（任务书「独立测试配置和隔离 Host」）。不指向日常 .dsh。
// 提供 DSH 宿主服务的替身：会话持久化、工作区注册表、活动会话、工作目录、调用计数。

import { normalizeSession, parseEvents } from '../suite/model.js';

export function createMockHost(fixtures, options = {}) {
  const home = options.home || 'D:/isolated-test-home';
  const sessionsById = new Map();
  const eventsById = new Map();
  const liveIds = new Set(options.liveIds || []);
  const workingDirs = new Map();
  const calls = { delete: 0, move: 0, fork: 0, archive: 0, restore: 0, indexMaintain: 0, flush: 0 };

  const register = (raw) => {
    const rec = normalizeSession(raw);
    sessionsById.set(rec.id, rec);
    eventsById.set(rec.id, Array.isArray(raw.events) ? raw.events : []);
    if (rec.workingDirectory) workingDirs.set(rec.id, rec.workingDirectory);
    if (liveIds.has(rec.id)) rec.running = true;
  };
  for (const s of (fixtures.searchSessions || [])) register(s);
  for (const s of (fixtures.forkSessions || [])) register(s);
  for (const s of (fixtures.deleteSafetySessions || [])) register(s);
  if (fixtures.longSession) register(fixtures.longSession);
  if (fixtures.emptyPreviewSession) register(fixtures.emptyPreviewSession);

  const archivedSessionIds = () => [...sessionsById.values()].filter(s => s.archived).map(s => s.id);

  const workspaceRegistry = {
    archivedSessionIds: [...archivedSessionIds()],
    registeredWorkspaces: (fixtures.workspaceTree && fixtures.workspaceTree.registeredWorkspaces) || [],
    refresh() { this.archivedSessionIds = [...archivedSessionIds()]; },
  };

  const sessionPersistence = {
    async stat(id) {
      const rec = sessionsById.get(id);
      if (!rec) return null;
      return { id, header: { id }, location: { path: `${home}/sessions/${id}/session.v4.jsonl.zstd` } };
    },
    async locate(header) { return { path: `${home}/sessions/${header.id}/session.v4.jsonl.zstd` }; },
    async open(id, mode) {
      const events = eventsById.get(id) || [];
      let cursor = 0;
      return {
        async read(offset, limit) {
          cursor = offset;
          const slice = events.slice(offset, offset + limit);
          return { events: slice, total: events.length };
        },
        async close() { cursor = 0; },
      };
    },
  };

  const sessions = {
    get(id) { return liveIds.has(id) ? sessionsById.get(id) : undefined; },
    list() { return [...sessionsById.values()]; },
    isLive(id) { return liveIds.has(id); },
    setRunning(id, running) {
      const rec = sessionsById.get(id);
      if (rec) rec.running = running === true;
    },
  };

  const attachments = {
    async readImage(ref) { return { data: new Uint8Array([1, 2, 3]), ref: { mediaType: 'image/png' } }; },
  };

  const workingDirectory = {
    async set(id, path) {
      if (!sessionsById.has(id)) throw new Error(`unknown session ${id}`);
      workingDirs.set(id, path);
      sessionsById.get(id).workingDirectory = path;
      calls.move++;
    },
    get(id) { return workingDirs.get(id) || null; },
  };

  const host = {
    dshHome: home,
    sessionPersistence,
    workspaceRegistry,
    sessions,
    attachments,
    workingDirectory,
    calls,
    // 供集成测试：直接取记录与事件。
    record(id) { return sessionsById.get(id) || null; },
    events(id) { return eventsById.get(id) || []; },
    async flush() { calls.flush++; },
    async indexMaintain() { calls.indexMaintain++; },
    // 删除执行入口：仅记录调用，不真正移除（真实删除由离线维护工具完成）。
    async deleteSessions(ids) { calls.delete += ids.length; return { deleted: ids.length }; },
  };
  return host;
}
