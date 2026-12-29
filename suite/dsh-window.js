// Only the original, authenticated DSH Desktop renderer can submit a prompt or
// create a session. This process owns the native views and validates their UI
// events. There is no listener, shell command interpolation or desktop secret.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { visibleMessages } from './model.js';
import { isConversationEvent } from './copy.js';

const VERSION = '1';
const SCRIPT = fileURLToPath(new URL('./dsh-window.ps1', import.meta.url));
const REPAIR = '请关闭副窗后重新安装同一版本的完整流眄插件，或在设置中关闭多窗口。';
const failure = (code, message) => Object.assign(new Error(message), { status: 409, code: 'windows/' + code });
const validId = s => typeof s === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(s);
const clean = (s, len=150) => typeof s === 'string' ? s.replace(/[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,len) : '';
const summary = row => row.title !== row.id && clean(row.title) || '新会话 · ' + row.id.slice(-8);
const individual = row => row && !row.archived && !row.missing && !row.readFailed && !['side','subagent'].includes(row.origin);
const PAGE = 80;
const CLOSED = { closed: true };
const system = process.env.SystemRoot || process.env.SYSTEMROOT;
const activity = () => AbortSignal.timeout(12000);

function requireDesktop() {
  if (process.platform !== 'win32') throw failure('platform', '独立窗口目前仅支持 Windows 版 DSH Desktop。');
  // A Web-profile owner is not a local Desktop owner. Never infer this from
  // headers, an Origin string, URL parameters or any request body.
  if (process.connected !== true || typeof process.send !== 'function'
      || !/[\\/]@deepseek-ai[\\/]dsh-desktop-host[\\/]lib[\\/]index\.js$/i.test(process.argv[1] || '')) {
    throw failure('desktop', '请在本机 Windows 版 DSH Desktop 中打开独立窗口。');
  }
}

export async function checkWindowScript() {
  const stat = await lstat(SCRIPT).catch(() => null);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) {
    throw failure('missing', '独立窗口组件缺失或路径异常。' + REPAIR);
  }
  const source = await readFile(SCRIPT, 'utf8');
  if (!source.startsWith('\ufeff# Lumina Native Window/' + VERSION + '\n') &&
      !source.startsWith('\ufeff# Lumina Native Window/' + VERSION + '\r\n')) {
    throw failure('version', '独立窗口组件版本不匹配。' + REPAIR);
  }
}

function launchView() {
  const env = Object.create(null);
  // The GUI does not inherit API keys, Host configuration, module search paths,
  // model settings or any caller-supplied command line arguments.
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(systemroot|windir|temp|tmp|localappdata|appdata|programfiles|programdata|userprofile|systemdrive|public|os)$/i.test(key)) env[key] = value;
  }
  const shell = join(system, 'System32', 'WindowsPowerShell', 'v1.0');
  env.PATH = join(system,'System32') + ';' + shell;
  env.PSModulePath = join(shell,'Modules');
  return spawn(join(shell,'powershell.exe'), ['-NoLogo','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-File', SCRIPT], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: dirname(SCRIPT), env,
  });
}

// At most 40 visible messages per page. Tools, hidden reasoning, raw file
// paths and approval details never enter the stdio protocol.
export function windowTranscript(events, before) {
  const approvals = new Set();
  for (const event of events) {
    if (event.type === 'approval/asked' && event.data?.id) approvals.add(event.data.id);
    if (event.type === 'approval/decided') approvals.delete(event.data?.id);
    if (event.type === 'turn/end') approvals.clear();
  }
  let index = before == null ? events.length : Math.min(before, events.length), size = 0;
  const messages = [];
  while (index > 0 && messages.length < 40 && size < 64000) {
    const event = events[--index];
    if (!isConversationEvent(event)) continue;
    const entry = visibleMessages([event])[0];
    if (!entry) continue;
    const body = String(entry.text || '〔含附件，请在主窗查看〕').replace(/\0/g, '');
    const line = (entry.role === 'user' ? '我' : '助手') + '\r\n' +
      (body.length > 16000 ? body.slice(0, 16000) + '\r\n〔长消息已截断，完整内容请在主窗查看〕' : body);
    size += line.length;
    messages.push(line);
  }
  while (index && !isConversationEvent(events[index-1])) index--;
  return { body: messages.reverse().join('\r\n\r\n'), earlier: index, pending: approvals.size, history: before != null };
}

export function createDshWindows(ctx, { sourceFor, list, isMutating=()=>false }) {
  const views = new Map(), claims = new Map();
  let disposed = false, starting = 0;
  const blocked = () => {
    try { return isMutating() !== false; } catch { return true; }
  };
  const isSubmitting = () => [...views.values()].some(v=>v.issued && ['send','create'].includes(v.command?.kind));

  async function resolveSource(id, signal) {
    if (!validId(id)) throw failure('session','会话编号无效。');
    const source = await sourceFor(id, signal);
    if (!individual(source) || source.id !== id) {
      throw failure('session', '该会话已归档、缺失或不支持独立操作。请返回主窗核对。');
    }
    return source;
  }
  function release(view) {
    const command = view.command;
    if (claims.get(command?.id) === command) claims.delete(command?.id);
    view.command = null;
  }
  function stop(view) {
    if (view.closed) return;
    view.closed = true;
    views.delete(view.key);
    release(view);
    clearInterval(view.timer);
    view.life.abort();
    if (!view.child.stdin.destroyed) view.child.stdin.end('{"type":"quit"}\n');
    const kill = setTimeout(() => {
      if (view.child.exitCode === null && !view.child.signalCode) view.child.kill();
    }, 2200);
    kill.unref();
    view.child.once('exit', () => clearTimeout(kill));
  }
  function write(view, data) {
    if (view.closed) return;
    const stream = view.child.stdin;
    if (stream.destroyed || stream.writableEnded || stream.writableLength > 1024 * 1024) return stop(view);
    stream.write(JSON.stringify(data) + '\n');
  }
  function notice(view, text, done=false) {
    write(view, { type:'status', text, done });
  }
  async function refresh(view, force=false, row=null) {
    if (view.closed) return;
    const selected = view.selected;
    const live = ctx.get('sessions')?.get(selected);
    const status = ctx.get('agents')?.get(selected)?.status;
    // Idle cold sessions need no repeated leases. The first live event,
    // an explicit refresh and navigation all force a fresh snapshot.
    const count = live?.seq;
    if (!force && view.snapshot && view.live === live && view.agentStatus === status &&
        (!live || count != null && count === view.count) && Date.now() - view.updated < 12000) return;
    const signal = AbortSignal.any([activity(), view.life.signal]);
    const source = row || await resolveSource(selected, signal);
    const lease = await ctx.get('sessionQuery').observeSession(selected, { signal, projectionMode:'none' });
    let result;
    try {
      if (lease.header.id !== selected || !Array.isArray(lease.events)) throw failure('session','会话快照不匹配。');
      result = windowTranscript(lease.events, view.before);
      result.seq = lease.events.length;
    } finally { lease[Symbol.dispose](); }
    if (view.closed || selected !== view.selected) return;
    view.live = live; view.count = count; view.agentStatus = status; view.updated = Date.now();
    view.earlier = result.earlier;
    const packet = { type:'session', id:selected, title:summary(source),
      running:source.running === true, canSend:source.running === false && !result.pending && !result.history,
      model:clean(source.model,80), projectId:source.projectId, ...result };
    const snapshot = JSON.stringify(packet);
    if (force || snapshot !== view.snapshot) write(view, packet);
    view.snapshot = snapshot;
  }
  async function catalog(view) {
    const result = await list({ view:'active', limit:PAGE, offset:view.offset, query:view.query }, AbortSignal.any([activity(),view.life.signal]));
    const items = result.sessions.filter(row => validId(row.id) && individual(row));
    const projects = result.workspaces.filter(ws => validId(ws.id));
    view.allowed = new Set(items.map(row => row.id));
    view.projects = new Set(projects.map(ws => ws.id));
    view.next = result.next;
    const names = new Map(projects.map(ws => [ws.id, clean(ws.title,90)]));
    write(view, { type:'list', offset:view.offset, total:result.total, next:result.next != null,
      items:items.map(row => ({ id:row.id, title:summary(row), project:names.get(row.projectId) || '未分组' })),
      projects:projects.map(ws => ({ id:ws.id, title:names.get(ws.id) })) });
  }
  async function select(view, id, expectedProject) {
    const row = await resolveSource(id, activity());
    if (expectedProject && row.projectId !== expectedProject) throw failure('session','新会话项目未确认，请在主窗核对。');
    const prev = [view.selected, view.before];
    view.selected = id; view.before = null;
    try { await refresh(view,true,row); }
    catch (e) { [view.selected, view.before] = prev; throw e; }
  }
  function complete(view, ack) {
    const command = view.command;
    if (!command || command.requestId !== ack.requestId) return;
    release(view);
    if (ack.ok !== true) {
      const reason = typeof ack.reason === 'string' && /^[a-z0-9_/-]{1,70}$/i.test(ack.reason) ? '（'+ack.reason+'）' : '';
      notice(view, '操作未确认'+reason+'，请在主窗核对。草稿已保留。', true);
      return;
    }
    if (command.kind === 'create') {
      if (!validId(ack.sessionId)) return notice(view,'新会话编号未确认，请回主窗核对。',true);
      enqueue(view, async () => {
        await select(view, ack.sessionId,command.projectId);
        notice(view,'已新建会话，输入第一条消息即可开始。', true);
        view.query = ''; view.offset = 0; await catalog(view);
      });
      return;
    }
    if (command.kind === 'send') {
      write(view,{ type:'accepted', id:command.id });
      enqueue(view, () => refresh(view,true));
    } else notice(view,'已在主窗定位此会话。审批请在 DSH 原生提示中处理。',true);
  }
  async function handle(view, event) {
    if (view.closed || !event || typeof event !== 'object' || Array.isArray(event)) return;
    if (view.command) return notice(view,'上一项操作尚未确认，请稍候。');
    if (event.type === 'catalog') {
      if (event.move === 'prev') view.offset = Math.max(0, view.offset - PAGE);
      else if (event.move === 'next' && view.next != null) view.offset = view.next;
      else { view.offset = 0; view.query = clean(event.query,120).trim(); }
      return catalog(view);
    }
    if (event.type === 'select' && view.allowed.has(event.id)) return select(view,event.id);
    if (event.id !== view.selected) return notice(view,'会话已切换，请先核对当前窗口。',true);
    if (['refresh','earlier','latest'].includes(event.type)) {
      if (event.type === 'earlier' && view.earlier > 0) view.before = view.earlier;
      if (event.type === 'latest') view.before = null;
      return refresh(view,true);
    }
    if (!['send','create','main'].includes(event.type)) return notice(view,'不支持该窗口操作。', true);
    if (Date.now() - view.pulled > 8000) return notice(view,'主窗暂时断开。请等待重新连接。',true);
    const command = { kind:event.type, id:view.selected, requestId:randomUUID() };
    if (event.type === 'create') {
      if (!view.projects.has(event.projectId) ||
          !ctx.get('workspaceRegistry').list().some(ws => ws.id === event.projectId)) {
        return notice(view,'目标项目不可用，请重新选择。',true);
      }
      command.projectId = event.projectId;
    } else {
      const row = await resolveSource(command.id,activity());
      if (event.type === 'send') {
        if (typeof event.text !== 'string' || !event.text.trim() || event.text.length > 12000 || event.text.includes('\0')) {
          return notice(view,'请输入 1 到 12000 个字符。',true);
        }
        if (row.running !== false || view.before != null || claims.has(command.id)) {
          return notice(view,'会话正忙、状态不明或正在查看历史。请稍后回到最新消息再发。',true);
        }
        command.text = event.text;
      }
    }
    if (view.closed) return;
    if (event.type !== 'main' && blocked()) return notice(view,'主窗正在修改会话，请稍后核对状态再试。草稿已保留。',true);
    if (event.type === 'send') claims.set(command.id,command);
    view.command = command; view.issued = false; view.expires = Date.now() + 22000;
  }
  function enqueue(view, work) {
    if (view.closed || view.queueSize > 18) return;
    view.queueSize++;
    view.work = view.work.then(() => !view.closed && work()).catch(e => {
      view.snapshot = null;
      notice(view, e?.code === 'windows/session' ? e.message : '暂时无法读取会话，请刷新或返回主窗核对。',true);
    }).finally(() => { view.queueSize--; });
  }
  function tick(view) {
    const now = Date.now();
    if (view.closed) return;
    if (now - view.pulled > 90000) return stop(view);
    const connected = now - view.pulled < 8000;
    if (view.online !== connected) {
      view.online = connected;
      write(view,{type:'link', online:connected});
    }
    if (view.command && now > view.expires) complete(view,{requestId:view.command.requestId,ok:false});
    if (!view.queueSize && connected) enqueue(view, () => refresh(view));
  }
  async function open(id, options={}, signal) {
    requireDesktop();
    if (disposed || views.size + starting >= 6) throw failure('limit','请先关闭一个副窗再打开新窗口。');
    starting++;
    let view;
    try {
      await checkWindowScript();
      const row = await resolveSource(id,signal);
      signal?.throwIfAborted();
      if (disposed) throw failure('closed','窗口服务已卸载。');
      const child = launchView();
      view = { child, selected:id, key:randomUUID(), life:new AbortController(), work:Promise.resolve(),
        queueSize:0, allowed:new Set(), projects:new Set(), offset:0, query:'', pulled:Date.now(), online:false };
      views.set(view.key,view);
      await new Promise((resolve, reject) => {
        let buffer = '', policy = false, ready = false;
        function fail(code='launch', text='独立窗口组件启动失败。') {
          clearTimeout(deadline);
          if (!ready) reject(failure(code, text + REPAIR));
          stop(view);
        }
        const deadline = setTimeout(() => fail('timeout','独立窗口启动超时。'), 14000);
        child.on('error', () => fail());
        child.stdin.on('error', () => fail());
        child.stderr.on('data', data => {
          if (/PSSecurityException|UnauthorizedAccess|ExecutionPolicy|running scripts|数字签名|禁止运行脚本/i.test(data.toString())) policy = true;
        });
        child.once('exit', () => policy ? fail('policy','系统执行策略不允许运行窗口组件。请保留安全策略。') : fail());
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', data => {
          buffer += data;
          let n;
          while ((n=buffer.indexOf('\n')) >= 0 && !view.closed) {
            const raw = buffer.slice(0,n).trim();
            buffer = buffer.slice(n+1);
            if (!raw) continue;
            if (raw.length > 90000) return fail();
            let event;
            try { event = JSON.parse(raw); } catch { return fail(); }
            if (!ready) {
              if (event?.type !== 'ready' || event.version !== VERSION) return fail('version','独立窗口组件版本不匹配。');
              if (event.visible !== true || !Number.isSafeInteger(event.handle) || event.handle <= 0) return fail('launch','系统未显示独立窗口。');
              ready = true; clearTimeout(deadline); resolve();
            } else if (event?.type === 'closed') stop(view);
            else enqueue(view, () => handle(view,event));
          }
          if (buffer.length > 90000) fail();
        });
      });
      await refresh(view,true,row);
      signal?.throwIfAborted();
      if (view.closed || disposed) throw failure('closed','副窗已关闭。');
      view.pulled = Date.now();
      view.timer = setInterval(() => tick(view), 1200);
      view.timer.unref();
      return { key:view.key, sessionId:id };
    } catch (e) {
      if (view) stop(view);
      if (e?.code?.startsWith('windows/') || signal?.aborted) throw e;
      throw failure('launch','无法启动独立窗口，请检查系统策略与插件文件。' + REPAIR);
    } finally { starting--; }
  }
  async function sync({ key, ack } = {}, signal) {
    requireDesktop();
    signal?.throwIfAborted();
    const view = views.get(key);
    if (!view || view.closed) return CLOSED;
    view.pulled = Date.now();
    if (!view.online) { view.online = true; write(view,{type:'link',online:true}); }
    if (ack && view.command && view.issued) complete(view,ack);
    const command = view.command;
    if (command && !view.issued) {
      view.issued = true;
      // A conflicting main-window operation can start while the native
      // event waits for the next owner poll. Recheck before handing it off.
      if (command.kind !== 'main') {
        try {
          if (command.kind === 'send') {
            const row = await resolveSource(command.id, signal);
            if (row.running !== false || view.selected !== row.id) throw failure('busy','会话状态已变化');
          } else if (!ctx.get('workspaceRegistry').list().some(ws=>ws.id===command.projectId)) {
            throw failure('project','项目已变化');
          }
          if (blocked()) throw failure('busy','主窗正在修改会话');
        } catch {
          if (view.command === command) {
            release(view);
            notice(view,'会话状态已变化或主窗正在写入，请稍后核对再试。草稿已保留。',true);
          }
          return { active:true };
        }
      }
      if (view.closed || view.command !== command) return view.closed ? CLOSED : {active:true};
      return { command };
    }
    return { active:true };
  }
  function dispose() {
    disposed = true;
    for (const view of views.values()) stop(view);
  }
  return { open, sync, dispose, isSubmitting };
}

