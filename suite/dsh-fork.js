// Owner-only DSH 0.4.0-rc.1 integration. The source is an observation, never a
// resumed Agent. A new data.fork writer stores the exact prefix and is closed
// before the standard SessionController activates its persisted composition.
import { randomUUID } from 'node:crypto';
import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createGitWorktreeService } from './git-worktree.js';

const fail = (code, message, status = 409) => Object.assign(new Error(message), { code: 'fork/' + code, status });
const valid = s => typeof s === 'string' && s.length > 0 && s.length <= 512 && !/[\u0000-\u001f]/.test(s);
const samePath = (a, b) => valid(a) && valid(b) && relative(a, b) === '';
const title = (s, fallback) => typeof s === 'string' ? s : s?.zh || s?.['zh-CN'] || s?.en || fallback;
const selection = (v, provider) => v && valid(v.model) && valid(v.provider ?? provider) ?
  { provider: v.provider ?? provider, model: v.model, ...(v.reasoningEffort ? { reasoningEffort: v.reasoningEffort } : {}) } : null;

// A later, as-yet-unused selection takes precedence over the model that
// produced the last reply. Compare what a cold load will recover, too.
function persistedSelection(events) {
  let pending = null, used = null;
  for (const event of events) {
    if (event.type === 'model/selection') pending = selection(event.data);
    if (event.type === 'request/header') {
      const header = event.data.header;
      used = selection(header.config);
      if (used && header.adapterDefaults?.reasoningEffort) delete used.reasoningEffort;
      if (isDeepStrictEqual(used, pending)) pending = null;
    }
  }
  return pending ?? used;
}

function message(event) {
  const user = event.type === 'user/message' && ['user', 'retry'].includes(event.data?.source?.kind);
  if (!user && event.type !== 'assistant/message') return null;
  const msg = user ? event.data : event.data?.message;
  const text = (msg?.content || []).map(part => part.type === 'text' ? part.text : part.type === 'image' ? '[图片]' : '')
    .join(' ').replace(/\s+/g, ' ').trim().slice(0, 130);
  return { role: user ? 'user' : 'assistant', seq: event.seq, text: text || '[非文本消息]' };
}

// Match the native latest-completed-turn rule including its standalone tail.
// Never inherit a subsequent queued prompt or in-memory repair events.
function boundary(events, seq) {
  if (seq !== undefined) {
    if (!Number.isSafeInteger(seq) || seq < 0 || events[seq]?.seq !== seq || !message(events[seq])) {
      throw fail('cut', '截止位置不是已保存的用户消息或助手回复，请重新选择', 400);
    }
    return seq;
  }
  let end = events.findLastIndex(e => e.type === 'turn/end');
  if (end < 0) throw fail('cut', '尚无已完成轮次，请指定可见消息截止位置');
  while (end + 1 < events.length) {
    const next = events[end + 1];
    if (['turn/start', 'step/start', 'agent/inbox/spliced'].includes(next.type) ||
        (next.type === 'user/message' && next.surfaceOp === 'append')) break;
    end++;
  }
  return end;
}

async function directory(path) {
  if (!valid(path) || !isAbsolute(path)) throw fail('path', '项目未提供可验证的本地绝对路径');
  try {
    const actual = await realpath(path);
    if (!(await stat(actual)).isDirectory()) throw Error('非目录');
    await access(actual, constants.R_OK | constants.W_OK | constants.X_OK);
    return actual;
  } catch (error) {
    throw fail('path', '目标项目目录不可访问，未创建新会话：' + path + ' (' + (error.code || error.message) + ')');
  }
}

export function createDshFork(ctx, { sourceFor } = {}) {
  const get = name => typeof ctx.get === 'function' ? ctx.get(name) : ctx[name];
  const requireService = name => {
    const value = get(name);
    if (!value) throw fail('unavailable', '宿主服务未挂载：' + name, 503);
    return value;
  };
  const active = new Set();
  const hasGit = () => typeof get('worktrees')?.create === 'function' && typeof get('worktrees')?.inspectSource === 'function';

  function workspaces() {
    const registry = requireService('workspaceRegistry');
    return registry.list().map(ws => {
      const path = registry.environments.mainDirectory(ws.defaultEnvironmentId);
      return { id: ws.id, title: ws.title || path || ws.id, path };
    });
  }

  async function findSource(id, signal) {
    signal?.throwIfAborted();
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,159}$/.test(id) ||
        typeof sourceFor !== 'function') throw fail('source', '未提供可核实的源会话', 400);
    const source = await sourceFor(id, signal);
    const registry = requireService('workspaceRegistry');
    const owner = source && registry.get(source.projectId);
    if (source?.id !== id || !owner?.accounts(id)) throw fail('source', '找不到源会话的已注册项目');
    if (source.archived !== false || registry.archivedSessionIds.includes(id)) throw fail('archived', '请先恢复已归档的会话再分叉');
    const live = get('agents')?.get(id);
    if (source.running !== false || (live && live.status !== 'idle')) {
      throw fail('active', '源会话正在运行或活动状态未知，请在空闲后分叉');
    }
    return source;
  }

  async function observe(id, signal) {
    const row = await findSource(id, signal);
    const obs = await requireService('sessionQuery').observeSession(id, { signal });
    try {
      const v = obs.projections?.values;
      if (!v || obs.header.id !== id || obs.header.version !== 4) {
        throw fail('format', '仅支持已完成迁移且可读取投影的 DSH v4 会话');
      }
      if (v.workingDirectoryHost) throw fail('remote', '当前只支持本机项目，不能把远程执行目录改成本地路径');
      const agent = get('agents')?.get(id);
      const current = selection(agent?.model?.current()) || selection(v.modelSelection?.next) ||
        selection(row, row.modelProvider);
      const cwd = v.workingDirectory || row.workingDirectory || obs.header.cwd;
      const preset = v.agentPreset || row.agentPreset || obs.header.agentPreset;
      const source = { id, model: current?.model ?? null, provider: current?.provider ?? null,
        modelProvider: current?.provider ?? null, agentPreset: preset ?? null, projectId: row.projectId,
        workingDirectory: cwd, ...(current?.reasoningEffort ? { reasoningEffort: current.reasoningEffort } : {}) };
      const count = obs.persistedEventCount ?? obs.cursor + 1;
      const events = await obs.data.readEvents(0, count);
      if (events.length !== count || events.some((event, i) => event.seq !== i)) {
        throw fail('history', '源记录不完整，未创建分叉');
      }
      return { obs, source, events };
    } catch (err) { obs[Symbol.dispose](); throw err; }
  }

  const git = createGitWorktreeService({
    available: hasGit,
    sourceFor: async (id, signal) => {
      const source = await findSource(id, signal);
      const live = get('agents')?.get(id);
      if (live) {
        if (requireService('workingDirectory').host(live.session)) throw fail('remote', '远程执行会话不支持本地工作树');
        const repo = await get('worktrees').inspectSource(live.session, signal || new AbortController().signal);
        if (!repo || repo.blocker) throw fail('policy', '工作树服务拒绝当前项目：' + (repo?.blocker || '非 Git 仓库'));
      } else {
        const observation = await requireService('sessionQuery').observeSession(id, { signal });
        try {
          const v = observation.projections?.values;
          if (!v || v.workingDirectoryHost || !samePath(v.workingDirectory || observation.header.cwd, source.workingDirectory)) {
            throw fail('source', '无法核实本机工作目录');
          }
        } finally { observation[Symbol.dispose](); }
      }
      return source;
    },
  });

  async function options(id, signal) {
    const view = await observe(id, signal);
    try {
      const { source, events } = view;
      const warnings = [];
      const llm = get('llm');
      const providers = llm?.listProviders() || [];
      const models = (await Promise.all(providers.map(async ({ id: provider }) => {
        try {
          return (await llm.listModels(provider)).map(row => ({
            provider, model: row.id, id: row.id, name: title(row.name, row.id),
          }));
        } catch {
          warnings.push('模型目录不可用：' + provider);
          return [];
        }
      }))).flat();
      const presets = (await get('agentPresets')?.list() || []).filter(p => !p.broken)
        .map(p => ({ id: p.id, name: title(p.name, p.id) }));
      if (!models.some(row => row.model === source.model && row.provider === source.provider)) {
        warnings.push('源模型不可用，请明确选择新模型');
      }
      if (!presets.some(row => row.id === source.agentPreset)) warnings.push('源 Agent 预设不可用，请明确选择其他预设');
      if (!hasGit()) warnings.push('DSH 工作树服务未挂载，仍可分叉到普通项目');
      signal?.throwIfAborted();
      const defaultCutoffSeq=events.some(event=>event.type==='turn/end')?boundary(events):null;
      return { source, models, presets, defaultCutoffSeq, workspaces: workspaces(), messages: events.map(message).filter(Boolean),
        gitAvailable: hasGit(), warnings };
    } finally { view.obs[Symbol.dispose](); }
  }

  async function plan(id, request, signal) {
    const allowed = ['targetProjectId', 'cutoffSeq', 'model', 'provider', 'agentPreset', 'git'];
    if (!request || typeof request !== 'object' || Array.isArray(request) ||
        Object.keys(request).some(key => !allowed.includes(key))) throw fail('request', '分叉参数不合法', 400);
    for (const key of ['targetProjectId', 'model', 'provider', 'agentPreset']) {
      if (request[key] !== undefined && !valid(request[key])) throw fail('request', '分叉选项无效：' + key, 400);
    }
    const view = await observe(id, signal);
    try {
      const { source, events } = view;
      const at = boundary(events, request.cutoffSeq);
      const prefix = events.slice(0, at + 1);
      if (!prefix.some(message)) throw fail('empty', '找不到可继承的对话，不创建空会话');
      const preset = request.agentPreset ?? source.agentPreset;
      const inherited = prefix.findLast(e => e.type === 'agent-preset/selected')?.data.agentPreset;
      if (inherited && inherited !== preset) {
        throw fail('preset-locked', '所选历史已有 Agent 预设选择记录（' + inherited + '），将覆盖新会话预设。请选择同一预设或更早的截止点。');
      }
      if (!valid(preset) || !(await requireService('agentPresets').list()).some(row => row.id === preset && !row.broken)) {
        throw fail('preset', '源或指定的 Agent 预设不可用，请明确选择可用预设');
      }
      const provider = request.provider ?? source.provider, model = request.model ?? source.model;
      const llm = requireService('llm');
      if (!valid(provider) || !valid(model) || !await llm.isModelInCatalog(provider, model)) {
        throw fail('model', '源或指定模型不可用，请明确选择可用模型');
      }
      const computed = { provider, model };
      if (model === source.model && provider === source.provider && source.reasoningEffort) {
        computed.reasoningEffort = source.reasoningEffort;
      }
      await llm.resolveCallConfig(computed, signal);
      const target = workspaces().find(ws => ws.id === (request.targetProjectId ?? source.projectId));
      if (!target) throw fail('project', '目标项目未注册或已移除');
      if (request.git !== undefined && source.projectId !== target.id) {
        throw fail('conflict', '独立工作树使用源仓库，不能同时切换其他项目');
      }
      const cwd = await directory(target.id === source.projectId ? source.workingDirectory : target.path);
      return { source, at, prefix, count: events.length, preset, selection: computed, target, cwd };
    } finally { view.obs[Symbol.dispose](); }
  }

  async function verify(id, intent, agent, destination, signal) {
    signal.throwIfAborted();
    const registry = requireService('workspaceRegistry'), presets = requireService('agentPresets');
    const directory = requireService('workingDirectory').get(agent.session);
    const route = agent.model.current();
    if (agent.id !== id || agent.session.id !== id || !samePath(directory, destination) ||
        presets.presetForSession(agent.session) !== intent.preset || presets.composedPreset(agent.ctx) !== intent.preset ||
        !isDeepStrictEqual(selection(route), intent.selection) ||
        !registry.get(intent.target.id)?.accounts(id) || registry.archivedSessionIds.includes(id)) {
      throw fail('verify', '新 Agent 的模型、预设、归属或工作目录与请求不符');
    }
    if (!await requireService('sessions').flush(agent.session)) throw fail('flush', '宿主没有确认分叉已落盘');
    const reader = await requireService('sessionPersistence').open(id, 'read', { signal });
    try {
      const stored = (await reader.read(0, undefined, { signal })).events;
      const count = intent.at + 1;
      const own = stored.slice(count);
      if (reader.header.id !== id || !reader.header.isSeeded || reader.header.agentPreset !== intent.preset ||
          reader.inheritedEventCount !== count || !isDeepStrictEqual(stored.slice(0, count), intent.prefix) ||
          own[0]?.type !== 'session/end-seed' || own.some(e => message(e))) {
        throw fail('history', '分叉记录与所选历史前缀不一致');
      }
      const savedPreset = stored.findLast(e => e.type === 'agent-preset/selected')?.data.agentPreset || reader.header.agentPreset;
      const move = stored.findLast(e => e.type === 'workspace-root/change')?.data;
      if (!isDeepStrictEqual(persistedSelection(stored), intent.selection) || savedPreset !== intent.preset ||
          move?.host || !samePath(move?.cwd || reader.header.cwd, directory)) {
        throw fail('persist', '工作目录、模型或 Agent 预设与落盘记录不符');
      }
      return { sessionId: id, inheritedEventCount: count, cutoffSeq: intent.at, messageCount: intent.prefix.filter(message).length,
        model: route.model, provider: route.provider, modelProvider: route.provider, agentPreset: intent.preset,
        projectId: intent.target.id, workingDirectory: directory };
    } finally { await reader.close(); }
  }

  async function fork(id, request = {}, signal = new AbortController().signal, expectedCutoffSeq) {
    if (active.has(id)) throw fail('busy', '该会话已在分叉，请等待本次结果');
    active.add(id);
    let childId, agent, created = false, tree;
    try {
      const intent = await plan(id, request, signal);
      if(expectedCutoffSeq!==undefined&&intent.at!==expectedCutoffSeq)throw fail('changed','预览后的截止位置已变化，请重新选择分叉范围。');
      const registry = requireService('workspaceRegistry');
      const controller = requireService('sessionController'), workingDirectory = requireService('workingDirectory');
      const storage = requireService('sessionPersistence');
      requireService('sessions');
      if (typeof controller.resolveAgent !== 'function') throw fail('unavailable', '当前宿主不能挂载新分叉的 Agent', 503);
      const publish = async () => {
        const latest = await observe(id, signal);
        try {
          if (!isDeepStrictEqual(latest.source, intent.source) || latest.events.length !== intent.count ||
              !isDeepStrictEqual(latest.events.slice(0, intent.prefix.length), intent.prefix)) {
            throw fail('changed', '分叉前源历史或配置发生变化，请重新预览');
          }
          const workspace = workspaces().find(row => row.id === intent.target.id);
          if (!workspace || workspace.path !== intent.target.path) throw fail('changed', '目标项目已变更，请重新预览');
          signal.throwIfAborted();
          childId = 'session-' + randomUUID();
          const data = await latest.obs.data.fork(childId, { at: intent.at, signal,
            meta: { agentPreset: intent.preset, cwd: intent.cwd } });
          created = true;
          await data.close();
        } finally { latest.obs[Symbol.dispose](); }
        const child = await storage.stat(childId);
        if (!child || child.header.id !== childId || !child.header.isSeeded) throw fail('store', '宿主未返回持久化的新分叉');
        const resolved = await controller.resolveAgent(childId);
        if (resolved.error) throw resolved.error;
        agent = resolved.agent;
        if (!agent || agent.id !== childId || agent.id === id || agent.status !== 'idle') {
          throw fail('agent', '新 Agent 不可安全配置，已停止');
        }
        // selectModel() also saves the global default. This method records
        // only the new Agent's model, including a just-changed next route.
        agent.model.select(intent.selection);
        if (!samePath(workingDirectory.get(agent.session), intent.cwd) || workingDirectory.host(agent.session)) {
          await workingDirectory.set(agent, intent.cwd, signal);
        }
        if (!samePath(workingDirectory.get(agent.session), intent.cwd) || workingDirectory.host(agent.session)) {
          throw fail('directory', '新分叉未切换到目标工作目录');
        }
      };
      if (request.git !== undefined) {
        tree = await git.create(id, request.git, {
          signal,
          checkout: async checkoutRequest => {
            await publish();
            const worktrees = requireService('worktrees');
            const repo = await worktrees.inspectSource(agent.session, signal);
            if (!repo || repo.blocker) throw fail('policy', '工作树创建被宿主策略阻止：' + (repo?.blocker || '非 Git 仓库'));
            return await worktrees.create(agent, checkoutRequest, signal);
          },
          guard: async result => {
            if (agent?.status !== 'idle' || registry.archivedSessionIds.includes(childId) ||
                !samePath(workingDirectory.get(agent.session), result.path)) {
              throw fail('changed', '新会话已开始活动、归档或目录已改变，已停止迁移');
            }
          },
        });
      } else await publish();
      await registry.get(intent.target.id).attachSession(childId);
      const result = await verify(childId, intent, agent, tree?.directory || intent.cwd, signal);
      return tree ? { ...result, git: tree } : result;
    } catch (cause) {
      if (childId && (created || await get('sessionPersistence')?.stat(childId).catch(() => null))) {
        const path = tree?.directory || cause.directory;
        const branch = tree?.branch || cause.branch;
        const message = String(cause?.message || cause).replace(
          /The command did not run;.*?danger-full-access\./,
          '请核对宿主对测试仓库和临时目录的 Windows ACL 权限（WRITE_OWNER）。'
        );
        const error = fail('partial', '分叉未全部完成，已保留新记录 ' + childId + '，未删除或改动源会话。' +
          message + (tree ? ' 已创建的工作树和分支仍保留在 ' + path + '（' + branch + '）。' : ''));
        Object.assign(error, { sessionId: childId, partial: true, cause, directory: path,
          branch, residualBranch: tree?.branch || cause.residualBranch });
        throw error;
      }
      throw cause;
    } finally { active.delete(id); }
  }

  return { options, gitPreview: (id, options = {}, signal) => git.preview(id, options, { signal }), fork };
}

