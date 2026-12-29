// DSH 0.4 Host 只读适配。只从注入的服务读取，不推断 DSH_HOME，也不打开或恢复 Agent。
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { setImmediate as yieldToHost } from 'node:timers/promises';
import { isConversationEvent, buildCopyVariants } from './copy.js';
import { searchSessions, singleShortHit } from './search.js';
import { visibleMessages } from './model.js';

const failure = (message, code = 'session/read-failed', status = 409) =>
  Object.assign(new Error(message), {code, status});
const text = value => typeof value === 'string' ? value.trim() : '';
const strings = values => [...new Set(Array.isArray(values) ? values.map(text).filter(Boolean) : [])];
const millis = value => Number.isFinite(value) ? value : Date.parse(value) || 0;
function optionalValue(read) {
  try { return read(); } catch { return undefined; }
}
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id) && id !== '.' && id !== '..';
function requireId(id) {
  if (!validId(id)) throw failure('会话 ID 无效', 'session/invalid-id', 400);
}
function pathKey(path) {
  const key = text(path).replaceAll('\\', '/').replace(/\/+$/, '');
  return /^[a-z]:/i.test(key) || key.startsWith('//') ? key.toLowerCase() : key;
}

function registryView(registry, meta) {
  const workspaces = [], owners = new Map();
  const archived = new Set(registry.archivedSessionIds || []);
  const pinned = new Set(registry.pinnedSessionIds || []);
  const tags = new Set();
  const sections = Array.isArray(meta.sections) ? meta.sections.filter(s => text(s?.id) && text(s.name)) : [];
  const sectionIds = new Set(sections.map(s => s.id));
  let partial = false;
  const add = (id, projectId = null) => {
    if (!validId(id)) { partial = true; return; }
    if (owners.has(id)) return;
    const tagged = meta.sessions && Object.hasOwn(meta.sessions, id) ? meta.sessions[id] : undefined;
    const labels = strings(tagged?.tags);
    for (const tag of labels) tags.add(tag);
    owners.set(id, {
      id, projectId, archived: archived.has(id), pinned: pinned.has(id), tags: labels,
      sectionId: sectionIds.has(tagged?.sectionId) ? tagged.sectionId : null,
    });
  };
  for (const ws of registry.list()) {
    let path = text(ws.path);
    try {
      if (ws.defaultEnvironmentId) path = text(registry.environments.mainDirectory(ws.defaultEnvironmentId));
    } catch { partial = true; }
    workspaces.push({id: ws.id, title: text(ws.title) || path || ws.id, path});
    for (const id of ws.sessionIds) add(id, ws.id);
  }
  for (const id of [...archived, ...pinned]) add(id);
  return {workspaces, owners, sections, tags, add, get partial(){return partial;}, set partial(v){partial=!!v;}};
}

function filterCandidates(catalog, filters) {
  const view = filters.view || 'all', projectId = text(filters.projectId), sectionId = text(filters.sectionId);
  if (!['all','active','archived'].includes(view)) throw failure('会话视图无效', 'list/invalid-view', 400);
  const projects = new Set([projectId]), tags = strings(filters.tags);
  const parent = catalog.workspaces.find(ws => ws.id === projectId);
  // 项目范围仅由已注册工作区之间的路径关系扩展。不能用会话 cwd 判断归属。
  if (parent?.path && filters.includeDescendants !== false) {
    const prefix = pathKey(parent.path) + '/';
    for (const ws of catalog.workspaces) if (pathKey(ws.path).startsWith(prefix)) projects.add(ws.id);
  }
  return [...catalog.owners.values()].filter(row =>
    (view === 'all' || row.archived === (view === 'archived'))
    && (!projectId || projects.has(row.projectId))
    && (!sectionId || row.sectionId === sectionId)
    && (!tags.length || tags.some(tag => row.tags.includes(tag))));
}

async function loadLog(ctx, id, signal) {
  signal?.throwIfAborted();
  const query = ctx.get('sessionQuery');
  if (query?.observeSession) {
    const lease = await query.observeSession(id, {signal, projectionMode: 'none'});
    try {
      signal?.throwIfAborted();
      if (lease.header.id !== id || !Array.isArray(lease.events)) throw failure('宿主返回的会话不匹配');
      return {header: lease.header, events: lease.events, revision: lease.revision, source: lease.source};
    } finally { lease[Symbol.dispose](); }
  }
  const live = ctx.get('sessions')?.get(id);
  if (live?.snapshotEvents) return {header: live.header, events: live.snapshotEvents()};
  // 仅在宿主未提供 sessionQuery 时使用存储只读句柄。一次读取完整逻辑日志，避免按页重复解压缩。
  const persistence = ctx.get('sessionPersistence');
  const handle = await persistence.open(id, 'read', {signal});
  try {
    const {events} = await handle.read(0, Number.MAX_SAFE_INTEGER, {signal});
    signal?.throwIfAborted();
    if (!Array.isArray(events) || (handle.header && handle.header.id !== id)) throw failure('记录不完整或与目标会话不符');
    return {header: handle.header, events};
  } finally { await handle.close(); }
}

// 与 DSH 0.4 observeSession 的冷读使用相同的带校验 SessionData 服务。
// 列表已提供修订，免去为每个候选再次 stat 并解压文件头。不能改用原始存储跳过校验。
async function readListedLog(provider, id, signal) {
  signal?.throwIfAborted();
  const data = await provider.open(id, {mode: 'read', signal});
  try {
    signal?.throwIfAborted();
    if (data.header?.id !== id || data.writable === true) throw failure('只读会话快照与目标不符');
    if (typeof data.readEvents !== 'function') return null;
    const events = await data.readEvents();
    signal?.throwIfAborted();
    if (!Array.isArray(events) || (data.seq != null && data.seq !== events.length)) {
      throw failure('只读会话快照不完整');
    }
    return {header: data.header, events, revision: data.revision};
  } finally { await data.close(); }
}

function sameHeader(a, b) {
  return ['id','createdAt','cwd','parentSession','isSeeded','origin','version','agentPreset']
    .every(key => a[key] === b[key]) && (a.delegationDepth ?? 0) === (b.delegationDepth ?? 0);
}

function projected(ctx, header, live) {
  const service = ctx.get('sessionProjections');
  if (!service) return {};
  try {
    const keys = ['title','sessionListMetadata','workingDirectory','workingDirectoryHost','modelSelection','agentPreset'];
    const snapshot = live ? service.getProjections(live, keys) : service.getProjectionsFromCache(header, keys);
    return snapshot?.error ? {} : snapshot?.values || {};
  } catch { return {}; } // 冷缓存不完整时，按事件重建，不能用旧版缓存接口猜测值。
}

function summarize(header, values, events) {
  // 完整日志和不可变头可自洽重建实际状态。缓存只用于列表提示，不能反向覆盖一次完整读取。
  if (events) values = {};
  const createdAt = millis(header.createdAt);
  let updatedAt = Math.max(createdAt, millis(values.sessionListMetadata?.lastPromptAt));
  let title = text(values.title), cwd = values.workingDirectory ?? header.cwd ?? '';
  let host = values.workingDirectoryHost ?? null;
  let preset = values.agentPreset ?? header.agentPreset ?? null;
  let pending, lastUsed;
  for (const event of events || []) {
    const data = event?.data;
    if (!data) continue;
    if (event.type === 'session/title') title = text(data.title);
    if (event.type === 'user/message' && isConversationEvent(event)) updatedAt = Math.max(updatedAt, millis(event.time));
    if (event.type === 'workspace-root/change') {
      cwd = data.cwd;
      host = data.host ?? null;
    }
    if (event.type === 'agent-preset/selected') preset = data.agentPreset;
    if (event.type === 'model/selection') pending = data;
    if (event.type === 'request/header' && data.header?.config) {
      const {provider, model, reasoningEffort} = data.header.config;
      lastUsed = {provider, model, reasoningEffort: data.header.adapterDefaults?.reasoningEffort ? undefined : reasoningEffort};
      if (pending && pending.provider === provider && pending.model === model && pending.reasoningEffort === lastUsed.reasoningEffort) pending = null;
    }
  }
  const selection = pending ?? lastUsed ?? values.modelSelection?.next ?? values.modelSelection?.lastUsed;
  return {
    title: title || header.id, workingDirectory: text(cwd), workingDirectoryHost: host,
    model: selection?.model ?? null, modelProvider: selection?.provider ?? null,
    reasoningEffort: selection?.reasoningEffort ?? null, agentPreset: preset,
    origin: header.origin ?? null, parentSession: header.parentSession ?? null, createdAt, updatedAt,
  };
}

async function activity(ctx, id, agent) {
  if (agent?.status === 'running') return true;
  if (typeof ctx.waterfall !== 'function') return ctx.get('agents')?.get ? false : null;
  try {
    const claims = await ctx.waterfall('workspace/session-activity', {sessionId: id}, () => Promise.resolve([]));
    return Array.isArray(claims) ? claims.length > 0 : null;
  } catch { return null; }
}

function missingRow(row, reason) {
  return {
    ...row, missing: reason === 'missing', readFailed: reason !== 'missing',
    title: row.id, workingDirectory: '', model: null, agentPreset: null,
    createdAt: null, updatedAt: null, running: null, live: null,
  };
}

// DSH 搜索索引可能缺字段、限长或仍在构建。只接受精确归属 ID 范围，绝不查询 thinking。
// 原始日志补查决定最终字面命中，避免分词、短查询和长工具结果的尾部被截断。
async function queryIndex(ctx, candidates, query, includeTools, signal, search) {
  const requested = ['title','prompt','response', ...(includeTools ? ['tool-call','tool-result'] : [])];
  const hits = new Set(), result = { hits, excerpts: new Map(), indexedFields: [], missingFields: requested, indexComplete: false };
  try {
    const service = ctx.get('sessionSearch'), caps = service?.capabilities();
    if (!caps?.enabled || !Array.isArray(caps.indexedFields)) return result;
    const fields = requested.filter(f => caps.indexedFields.includes(f));
    result.indexedFields = fields;
    result.missingFields = requested.filter(f => !fields.includes(f));
    if (!fields.length || !query || !candidates.length) return result;
    const size = Number.isSafeInteger(caps.maxLimit) && caps.maxLimit > 0 ? Math.min(caps.maxLimit, 128) : 20;
    const prior = search?.exact && search.previous.rows;
    const sameScope = prior && prior.size === candidates.length && candidates.every(row => prior.has(row.id));
    let complete = true;
    for (let i = 0; i < candidates.length; i += size) {
      signal?.throwIfAborted();
      const ids = candidates.slice(i, i + size).map(row => row.id);
      const batch = await service.search({query, fields, includeSessionIds: ids, limit: ids.length},
        {signal, continuation: !!sameScope || i > 0});
      if (batch.complete !== true || batch.hasMore !== false) complete = false;
      for (const hit of batch.items) {
        if (!ids.includes(hit.sessionId) || !fields.includes(hit.match?.field)) continue;
        hits.add(hit.sessionId);
        // 片段只用于此次响应。必须与上次完整核查的原文逐字相同，缺失或截断一律重读。
        const known = prior && prior.get(hit.sessionId), snippet = hit.match.snippet;
        if (known?.short && hit.match.field === (known.fields.user ? 'prompt' : 'response') &&
            typeof snippet === 'string' && snippet.length === known.short.length && search.seal(snippet) === known.short.mac) {
          result.excerpts.set(hit.sessionId, snippet.replace(/\s+/gu,' '));
        }
      }
    }
    result.indexComplete = complete && result.missingFields.length === 0;
  } catch { signal?.throwIfAborted(); }
  return result;
}

function coverageReport(index, partial, failed, query, count) {
  const {indexComplete, indexedFields, missingFields} = index;
  const notes = [];
  if (query) {
    if (indexComplete) notes.push('宿主索引已覆盖所选字段');
    else if (!indexedFields.length) notes.push('宿主索引不可用');
    else if (missingFields.length) notes.push('宿主索引未覆盖全部所选字段');
    else notes.push('宿主索引尚未覆盖全部记录');
    notes.push('按归属核查 ' + count + ' 条记录和本地标签');
  } else notes.push('共 ' + count + ' 条记录');
  if (failed) notes.push(failed + ' 条缺失或读取不完整');
  if (partial) notes.push('部分项目或分类信息不可用');
  return {
    message: notes.join('，'), partial: !!(partial || failed), indexedFields, missingFields,
    indexComplete: query ? indexComplete : null, checked: count, failed, indexMatches: index.hits.size,
  };
}

export function createDshData(ctx, {getMeta = () => ({})} = {}) {
  // 只缓存有明确修订号的摘要，绝不保存原文、工具输出或附件。
  const summaries = new Map();
  // DSH 的修订号在同一存储服务内有效。只保存 identity 符号，不持有服务对象。
  const storeIdentity = () => {
    const id = optionalValue(() => ctx.get('sessionPersistence')?.identity);
    return typeof id === 'symbol' ? id : undefined;
  };
  // 单轮最多 8192 条、45 秒。仅字段标记、修订号和带随机密钥的短消息指纹。
  // 不保存查询、片段或事件，始终按当前归属和活动情况复核。
  const fingerprint = value => createHash('sha256').update(value,'utf16le').digest('base64');
  let lastSearch=null, searchGeneration=0, expiration;
  const expireSearch=()=>{lastSearch=null;};
  function searchPlan(query,includeTools,bypass,identity) {
    if (!query) return null;
    const needle=query.toLowerCase(), now=Date.now();
    const previous=!bypass && lastSearch && lastSearch.identity===identity &&
      lastSearch.until>now && lastSearch.includeTools===includeTools &&
      lastSearch.length<=needle.length && lastSearch.key===fingerprint(needle.slice(0,lastSearch.length)) ? lastSearch : null;
    const secret = previous?.secret ?? randomBytes(32);
    const seal = value => createHmac('sha256', secret).update(value,'utf16le').digest('base64');
    return {
      seal, needleMac: previous ? seal(needle) : null,
      previous, identity, exact:previous?.length===needle.length,
      generation:++searchGeneration,
      next:{key:fingerprint(needle), length:needle.length, includeTools, identity, secret, rows:new Map()},
    };
  }
  async function catalog() {
    const registry = ctx.get('workspaceRegistry');
    if (!registry?.list) throw failure('工作区服务不可用', 'workspace/unavailable', 503);
    let meta;
    try { meta = await getMeta(); } catch { /* 分类损坏仍允许阅读 */ }
    const result = registryView(registry, meta || {});
    if (!meta) result.partial = true;
    return result;
  }

  async function readRow(row, signal, {full = false, snapshot, inspectedLog, search} = {}) {
    const {id} = row;
    signal?.throwIfAborted();
    try {
      const sessions = ctx.get('sessions');
      const live = sessions?.get(id), agent = optionalValue(() => ctx.get('agents')?.get(id));
      const identity = storeIdentity();
      if (search && Object.hasOwn(search,'identity') && search.identity !== identity) {
        return readRow(row, signal, {full:true});
      }
      // 翻页时仍逐条重新观察。prepared 租约已自行 stat，其修订与正文同源。
      const pageLog = search?.hydrate && !live && ctx.get('sessionQuery')?.observeSession
        ? await loadLog(ctx, id, signal) : null;
      const observed = pageLog?.source === 'prepared' && pageLog.revision != null ? pageLog : null;
      const stored = live ? null : observed || snapshot || await ctx.get('sessionPersistence').stat(id, {signal});
      signal?.throwIfAborted();
      const header = live?.header ?? stored?.header;
      if (!header) return {row: missingRow(row, 'missing')};
      if (header.id !== id) throw failure('记录不属于所选会话');
      const revision = stored?.revision;
      const cached = revision == null ? null : summaries.get(id);
      let summary = cached && cached.identity === identity && cached.revision === revision ? cached.summary : null;
      // Reuse only a stable, non-live, unmodified result. A longer literal
      // can never match a record which did not contain its entire prefix.
      const stable=!!search && !live && (typeof revision==='string' && revision.length>0 ||
        Number.isSafeInteger(revision) && revision>=0);
      const labels=stable && row.tags.length ? fingerprint(JSON.stringify(row.tags)) : '';
      const prior=stable && summary ? search.previous?.rows.get(id) : undefined;
      const bodyHit=prior?.fields?.user || prior?.fields?.assistant || prior?.fields?.tool;
      // 延长的字面量仍包含先前的完整前缀，正文只可能在已证明的唯一消息内命中。
      // 等长时只有全文相等才可能命中，更长时必定不匹配。其余情形重新读取。
      const excluded=prior?.short && sessions?.get && !agent &&
        search.next.length >= prior.short.length && search.needleMac !== prior.short.mac;
      const reuse=prior && prior.revision===revision && prior.labels===labels &&
        (search.exact || !bodyHit || excluded) ? prior : undefined;
      let events, direct=false, saveSummary=false;
      if (!summary || (full && !reuse)) {
        const values = full ? {} : projected(ctx, header, live);
        if (full || !['title','workingDirectory','agentPreset','modelSelection','sessionListMetadata'].every(k => Object.hasOwn(values, k))) {
          let log = inspectedLog || pageLog;
          const provider = !log && stable && !agent && sessions?.get && snapshot?.formatStatus === 'current'
            && !String(revision).startsWith('memory:') && optionalValue(() => ctx.get('sessionData'));
          if (typeof provider?.open === 'function') {
            try {
              log = await readListedLog(provider, id, signal);
            } catch (error) {
              signal?.throwIfAborted();
              if (sessions.get(id)) return readRow(row, signal, {full:true});
              throw error;
            }
            signal?.throwIfAborted();
            direct=!!log;
            if (sessions.get(id) || (log && (!sameHeader(header, log.header) ||
                (log.revision != null && log.revision !== revision)))) {
              return readRow(row, signal, {full:true});
            }
          }
          log ||= await loadLog(ctx, id, signal);
          if (log.header && log.header.id !== id) throw failure('记录与请求的 ID 不匹配');
          if (stable && !direct && (log.source === 'live' ||
              (log.revision != null && log.revision !== revision))) {
            return readRow(row, signal, {full:true});
          }
          events = log.events;
        }
        summary = summarize(header, values, events);
        saveSummary = !live && !inspectedLog && revision != null &&
          summary.title.length<=1024 && summary.workingDirectory.length<=2048;
      }
      const current = {...row, ...summary, live: sessions ? !!live : null, missing: false, readFailed: false};
      if (live) {
        const selection = optionalValue(() => agent?.model?.current?.());
        if (selection?.model) {
          current.model = selection.model;
          current.modelProvider = selection.provider;
          current.reasoningEffort = selection.reasoningEffort ?? null;
        }
        const presets = optionalValue(() => ctx.get('agentPresets'));
        current.agentPreset = optionalValue(() => presets?.presetForSession?.(live)) ?? current.agentPreset
          ?? optionalValue(() => agent && presets?.composedPreset?.(agent.ctx)) ?? null;
        current.workingDirectory = optionalValue(() => ctx.get('workingDirectory')?.get?.(live)) ?? current.workingDirectory;
      }
      if (!current.workingDirectory) current.workingDirectory = optionalValue(() => ctx.get('workingDirectory')?.defaultDirectory) ?? '';
      current.running = await activity(ctx, id, agent);
      signal?.throwIfAborted();
      const switched = stable && identity !== storeIdentity();
      const proof=stable && !switched &&
        current.running===false && !sessions?.get(id) ? {revision,labels} : undefined;
      if (switched || ((reuse || direct) && !proof)) {
        // 读取过程中换源或启动会话，改用宿主的实时观察，不复用旧摘要或证明。
        return readRow(row,signal,{full:true});
      }
      if (saveSummary) {
        summaries.set(id, {revision, identity, summary});
        if (summaries.size > 8192) summaries.delete(summaries.keys().next().value);
      }
      return {row: current, events, proof, reuse};
    } catch (error) {
      signal?.throwIfAborted();
      return {row: missingRow(row, error?.code === 'SESSION_QUERY_SESSION_NOT_FOUND' ||
        error?.name === 'SessionPersistenceNotFoundError' ? 'missing' : 'read-failed')};
    }
  }

  async function single(id, signal) {
    requireId(id);
    signal?.throwIfAborted();
    const view = await catalog();
    view.add(id);
    return readRow(view.owners.get(id), signal, {full: true});
  }

  // One short-lived registry view for a single worktree inspection. Each
  // target is still read from its own current Host lease and live agent.
  async function inspection(signal){
    signal?.throwIfAborted();
    const view=await catalog();
    return {ids:[...view.owners.keys()],partial:view.partial,
      async read(id, lease) {
        requireId(id);
        if(lease?.header?.id!==id||!Array.isArray(lease.events))throw failure('会话快照与请求不匹配。');
        view.add(id);
        return (await readRow(view.owners.get(id),signal,{full:true,inspectedLog:lease})).row;
      }};
  }
  async function collect(filters = {}, signal, all = false, bypass=false, standalone=false) {
    signal?.throwIfAborted();
    const view = await catalog();
    const persisted = new Map();
    const identity = storeIdentity();
    // 全部视图保留没有归属的独立会话。按项目查询时无需枚举其他项目。
    if (!text(filters.projectId) && !text(filters.sectionId) && !strings(filters.tags).length && filters.view !== 'archived') {
      const persistence = ctx.get('sessionPersistence');
      try {
        if (persistence?.list) {
          for (const snapshot of await persistence.list({signal})) {
            const header = snapshot.header;
            if (!header || header.origin === 'side' || header.origin === 'subagent') continue;
            persisted.set(header.id, snapshot);
            view.add(header.id);
          }
        }
        for (const live of ctx.get('sessions')?.list?.() || []) {
          if (live.header?.origin !== 'side' && live.header?.origin !== 'subagent') view.add(live.id);
        }
      } catch { signal?.throwIfAborted(); view.partial = true; }
    }
    const rows = filterCandidates(view, filters), query = text(filters.query);
    const includeTools = filters.includeTools === true;
    const search=searchPlan(query,includeTools,bypass,identity);
    const index = await queryIndex(ctx, rows, query, includeTools, signal, search);
    // 优先核查有索引命中的记录。覆盖不足时仍须补查其他候选，最终排序不随异步完成顺序变化。
    const queue = rows.map((row, i) => ({row, i}));
    if(index.hits.size)queue.sort((a,b) => +index.hits.has(b.row.id) - +index.hits.has(a.row.id));
    const matches = [], deferred=new Map();
    let cursor = 0, failed = 0;
    async function worker() {
      while (cursor < queue.length) {
        signal?.throwIfAborted();
        const {row, i} = queue[cursor++];
        if ((cursor & 127) < 4 && cursor >= 128) {
          await yieldToHost();
          signal?.throwIfAborted();
        }
        const {row: result, events, proof, reuse} = await readRow(row, signal,
          {full: !!query, snapshot:persisted.get(row.id), search});
        if (result.missing || result.readFailed) failed++;
        if (standalone && (result.missing || result.readFailed || ['side','subagent'].includes(result.origin))) continue;
        if (search) {
          // 前缀只命中标题或标签时，延长检索词仅需重查这两项，正文已证明不可能命中。
          const known = reuse && (search.exact || !reuse.fields);
          const hit = known ? null : searchSessions([{...result, events}], query, {includeTools})[0];
          const fields = known ? reuse.fields : hit?.matchedFields;
          if (proof && search.next.rows.size<8192) {
            const value=identity && result.live===false && singleShortHit(events,fields);
            const short=value ? {length:value.length,mac:search.seal(value)} : known ? reuse.short : undefined;
            search.next.rows.set(row.id,{...proof,fields:fields?{...fields}:null,short});
          }
          if (!fields) continue;
          result.matchedFields = {...fields};
          if (hit) result.snippet = hit.snippet;
          else if (fields.title || fields.tags) result.snippet=searchSessions([result],query,{includeTools})[0]?.snippet;
          if (result.snippet===undefined) deferred.set(row.id,proof);
        }
        matches[i] = result;
      }
    }
    await Promise.all(Array.from({length: Math.min(4, queue.length)}, worker));
    signal?.throwIfAborted();
    const filtered = matches.filter(Boolean).sort((a,b) => Number(b.pinned) - Number(a.pinned)
      || millis(b.updatedAt) - millis(a.updatedAt));
    const total = filtered.length;
    const limit = Number.isSafeInteger(filters.limit) && filters.limit > 0 ? Math.min(1000, filters.limit) : 50;
    let offset = Number.isSafeInteger(filters.offset) && filters.offset >= 0 ? filters.offset : 0;
    const focus = filters.focusId ? filtered.findIndex(row => row.id === filters.focusId) : -1;
    if (focus >= 0) offset = Math.floor(focus / limit) * limit;
    if (standalone && offset >= total) offset = Math.max(0, Math.floor((total-1) / limit) * limit);
    const sessions=all ? filtered : filtered.slice(offset, offset + limit);
    // Only hydrate text for the page being displayed. A concurrent edit
    // invalidates the whole page ordinal, so retry once without memoization.
    if (deferred.size && !standalone) {
      const page=sessions.filter(row=>deferred.has(row.id));
      let next=0, changed=false;
      async function hydrate(){
        while(!changed && next<page.length){
          signal?.throwIfAborted();
          const row=page[next++], proof=deferred.get(row.id);
          const snippet=index.excerpts.get(row.id);
          // 命中原生完整片段也要重新 stat、核对版本和活动，权限错误不得靠上次结果绕过。
          const read=await readRow(row,signal,snippet ? {search} : {full:true,search:{identity,hydrate:true}});
          if (!read.proof || read.proof.revision!==proof.revision) { changed=true; break; }
          if (snippet && read.reuse?.short && read.row.live===false) {row.snippet=snippet;continue;}
          const hit=searchSessions([{...row, events:read.events}],query,{includeTools})[0];
          if(!hit){changed=true; break;}
          row.snippet=hit.snippet;
          row.matchedFields=hit.matchedFields;
        }
      }
      await Promise.all(Array.from({length:Math.min(page.length,4)},hydrate));
      if (changed) return collect(filters,signal,all,true);
    }
    signal?.throwIfAborted();
    if (search && searchGeneration===search.generation) {
      lastSearch={...search.next,until:search.previous?.until ?? Date.now()+45000};
      clearTimeout(expiration);
      expiration=setTimeout(expireSearch,Math.max(0,lastSearch.until-Date.now()));
      expiration.unref?.();
    }
    return {
      sessions, total, offset, next: !all && offset + limit < total ? offset + limit : null,
      workspaces: view.workspaces, sections: view.sections, tags: [...view.tags].sort(),
      coverage: coverageReport(index, view.partial, failed, query, rows.length),
    };
  }

  async function preview(id, offset = 0, signal) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw failure('分页位置无效', 'request/offset', 400);
    const {row, events} = await single(id, signal);
    const result = {sessionId: id, archived: row.archived, missing: row.missing, readFailed: row.readFailed,
      messages: [], offset, next: null};
    if (!events) {
      result.message = row.missing ? '记录缺失，无法预览' : '记录读取失败，无法判断内容是否为空';
      return result;
    }
    // next 保留原始日志偏移；压缩帧和仅工具记录不能造成假空白页，也不能改变附件的原始下标。
    result.eventCount = events.length;
    for (let i = offset; i < events.length; i++) {
      const event = events[i];
      if (!isConversationEvent(event)) continue;
      const msg = visibleMessages([event])[0];
      if (!msg) continue;
      if (result.messages.length === 100) { result.next = i; break; }
      result.messages.push({...msg, seq: Number.isSafeInteger(event.seq) ? event.seq : i});
    }
    if (!result.messages.length && events.length) result.message = '当前没有可见对话，日志仍有其他记录';
    return result;
  }

  async function copy(id, signal) {
    const {row, events} = await single(id, signal);
    if (!events) throw failure(row.missing ? '会话不存在' : '会话读取失败，无法完整复制');
    return {...buildCopyVariants(row, events), sessionLink: ''}; // 由注册入口生成当前授权 Host 可定位的链接。
  }

  // The list command always goes through the bounded public interface.
  const list=(filters,signal)=>collect(filters,signal);
  const listAll=signal=>collect({view:'all'},signal,true);
  const windowList=(filters,signal)=>collect({...filters,view:'active'},signal,false,false,true);
  return {list, listAll, windowList, inspection, preview, copy, windowSnapshot:single, sourceFor: async (id, signal) => (await single(id, signal)).row};
}
