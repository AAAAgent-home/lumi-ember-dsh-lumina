// 流眄 DSH 综合增强套件 · 移至项目（任务书 04）
// 默认只变更归属：保持原 ID 与历史，不搬项目文件；可勾选同步切换工作目录。
// 显示原/目标路径；目标不可达或切换失败时恢复原位置。

import { normalizeSession } from './model.js';

/**
 * 生成移动计划（纯函数，供界面显示原/目标路径）。
 * @returns {{sessionId, originalPath, targetPath, targetProjectId, syncWorkingDirectory, keepId}}
 */
export function planMove(session, targetProjectId, targetWorkspacePath, options = {}) {
  const s = normalizeSession(session && typeof session === 'object' ? session : {});
  const syncWorkingDirectory = options.syncWorkingDirectory === true;
  const targetPath = typeof targetWorkspacePath === 'string' && targetWorkspacePath.trim()
    ? targetWorkspacePath.trim()
    : null;
  return {
    sessionId: s.id,
    originalPath: s.workingDirectory,
    targetPath,
    targetProjectId: typeof targetProjectId === 'string' && targetProjectId.trim() ? targetProjectId.trim() : null,
    syncWorkingDirectory,
    keepId: true, // 保持原 ID 与历史，不搬项目文件。
  };
}

function trimId(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/**
 * 执行移动。
 * - 目标不可达（注册表中无目标项目）：不做任何变更，返回 target-unreachable。
 * - syncWorkingDirectory=true：调 host.workingDirectory.set 切换目录；
 *   失败时恢复原位置，恢复也失败时如实报告 restoreError。
 * - 归属变更在目录切换成功之后进行。
 */
export async function executeMove(host, sessionId, targetProjectId, options = {}) {
  const sync = options.syncWorkingDirectory === true;
  const rec = host.record
    ? host.record(sessionId)
    : (host.sessions && typeof host.sessions.get === 'function' ? host.sessions.get(sessionId) : undefined);
  if (!rec) return { ok: false, reason: 'unknown-session', sessionId, targetProjectId: trimId(targetProjectId) };

  const originalPath = typeof rec.workingDirectory === 'string' ? rec.workingDirectory : '';
  const originalProjectId = rec.projectId ?? null;

  // 目标可达性核对：宿主注册工作区表。
  const wsList = host.workspaceRegistry && Array.isArray(host.workspaceRegistry.registeredWorkspaces)
    ? host.workspaceRegistry.registeredWorkspaces
    : [];
  const targetId = trimId(targetProjectId);
  const target = targetId
    ? wsList.find(w => w && typeof w.projectId === 'string' && w.projectId.trim() === targetId)
    : null;
  const targetPath = target && typeof target.path === 'string' && target.path.trim() ? target.path.trim() : null;
  if (!targetPath) {
    return { ok: false, reason: 'target-unreachable', sessionId, targetProjectId: targetId, originalPath };
  }

  if (sync) {
    try {
      await host.workingDirectory.set(sessionId, targetPath);
    } catch (err) {
      // 恢复原位置；恢复失败时如实报告，不静默。
      let restoreError = null;
      try {
        await host.workingDirectory.set(sessionId, originalPath);
      } catch (restoreErr) {
        restoreError = String((restoreErr && restoreErr.message) || restoreErr);
      }
      return {
        ok: false,
        reason: 'set-failed',
        sessionId,
        originalPath,
        targetPath,
        syncWorkingDirectory: true,
        restored: restoreError === null,
        restoreError,
        error: String((err && err.message) || err),
      };
    }
  }

  // 归属变更（保持原 ID 与历史；不搬项目文件）。
  if (targetId) rec.projectId = targetId;
  let flushError = null;
  if (host && typeof host.flush === 'function') {
    try { await host.flush(); } catch (err) { flushError = String((err && err.message) || err); }
  }
  return {
    ok: true,
    sessionId,
    originalPath,
    targetPath,
    projectId: rec.projectId ?? originalProjectId,
    syncWorkingDirectory: sync,
    keepId: true,
    flushError,
  };
}
