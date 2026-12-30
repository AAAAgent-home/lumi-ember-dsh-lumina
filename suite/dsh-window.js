// Only the original, authenticated DSH Desktop renderer can submit a prompt or
// create a session. This process owns the native views and validates their UI
// events. There is no listener, shell command interpolation or desktop secret.
import { windowWatch } from './window-watch.js';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import { windowLayout } from './window-layout.js';
import { luminaMedia } from '../lib/media.js';
import { visibleMessages } from './model.js';
import { isConversationEvent } from './copy.js';

const VERSION = '1';
const SCRIPT = fileURLToPath(new URL('./dsh-window.ps1', import.meta.url));
const WEBVIEW = fileURLToPath(new URL('./dsh-webview.ps1', import.meta.url));
const DLLS = {
  'Microsoft.Web.WebView2.Core.dll':'e0d7ce1a7cd11f5ba3ca15986eef8fee405b40b72aa69d0fa98030baa910b9e7',
  'Microsoft.Web.WebView2.WinForms.dll':'8427511721a4cb7ada8d0e4466a46ef34106a20f9dfdf51f3ff0b12d969ec494',
  'WebView2Loader.dll':'aab9cedc175f7c4173a864e4d8b5708ccde7a2bd5fd07ea7365e85944e6aaff3',
};
const REPAIR = '请保存草稿、退出 DSH，重新安装同一版本的完整流眄插件后重试。';
const failure = (code, message) => Object.assign(new Error(message), { status: 409, code: 'windows/' + code });
const validId = s => typeof s === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(s);
const clean = (s, len=150) => typeof s === 'string' ? s.replace(/[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,len) : '';
const summary = row => row.title !== row.id && clean(row.title) || '未命名会话 · ' + row.id.slice(-8);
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
    throw failure('desktop', '无法确认本机 DSH Desktop 宿主连接。请从 Windows 版 DSH Desktop 重新打开，网页不支持独立窗口。');
  }
}

// Node can read a deeply nested pnpm package while Windows PowerShell 5.1
// still fails Assembly.LoadFrom on its absolute DLL names. Only the SDK
// loader may shorten its paths. Keep the script on its original physical path.
function longWindowPath(script,workspace) {
  if(process.platform!=='win32')return false;
  if(script.length>=260||dirname(script).length>=248)return true;
  return workspace&&Object.keys(DLLS).some(name=>join(dirname(script),'webview2',name).length>=260);
}

export async function checkWindowScript(mode='compact') {
  const workspace = mode === 'workspace';
  const script = workspace ? WEBVIEW : SCRIPT;
  const dir = dirname(script);
  const parent = await lstat(dir).catch(()=>null);
  if(!parent?.isDirectory()||parent.isSymbolicLink())throw failure('missing','窗口组件目录异常。'+REPAIR);
  const stat = await lstat(script).catch(() => null);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024) {
    throw failure('missing', '窗口脚本缺失或路径异常（'+basename(script)+'）。' + REPAIR);
  }
  const source = await readFile(script, 'utf8').catch(()=>{throw failure('missing','窗口脚本无法读取（'+basename(script)+'）。'+REPAIR);});
  const magic = workspace ? 'WebView' : 'Native';
  if (source.split(/\r?\n/,1)[0] !== '\ufeff# Lumina ' + magic + ' Window/' + VERSION) {
    throw failure('version', '窗口脚本版本或编码不匹配（'+basename(script)+'）。' + REPAIR);
  }
  if (workspace) {
    if (process.arch !== 'x64') throw failure('runtime','工作区窗口需要 Windows x64。请使用轻量窗口。');
    // Only fixed package files. No path, command or code comes from the client.
    const assets = join(dir,'..','assets');
    const sdk = join(dir,'webview2');
    for (const path of [sdk,assets]) {
      const info = await lstat(path).catch(()=>null);
      if (!info?.isDirectory() || info.isSymbolicLink()) throw failure('missing','工作区组件路径异常（'+basename(path)+'）。'+REPAIR);
    }
    for (const [path, digest] of [
      ...Object.entries(DLLS).map(([name,hash]) => [join(sdk,name),hash]),
      ...['workspace.html','workspace.js','window-hub.js','workspace.css','suite-springs.css'].map(name=>[join(assets,name)]),
    ]) {
      const info = await lstat(path).catch(()=>null);
      if (!info?.isFile() || info.isSymbolicLink() || !info.size || info.size > 1024*1024) {
        throw failure('missing','工作区组件缺失或路径异常（'+basename(path)+'）。'+REPAIR);
      }
      if (digest) {
        const bytes=await readFile(path).catch(()=>{throw failure('missing','工作区组件无法读取（'+basename(path)+'）。'+REPAIR);});
        if (createHash('sha256').update(bytes).digest('hex') !== digest) {
          throw failure('version','工作区组件校验失败（'+basename(path)+'）。'+REPAIR);
        }
      }
    }
  }
  return script;
}

const WALLS = new Set(['none','everyday','field','wide','field-wide','circuit',...[...luminaMedia.walls,...luminaMedia.stills].map(w=>'wall-'+w.id)]);

const OUTFITS=new Set(['inherit','field','everyday']);
const SCENES=new Set(['inherit','auto','observatory','wide','circuit',...[...WALLS].filter(w=>w.startsWith('wall-'))]);
export function windowChoices(info) {
  if(!OUTFITS.has(info?.outfit) || !SCENES.has(info?.sceneChoice)) return null;
  return {outfit:info.outfit,sceneChoice:info.sceneChoice};
}
export function windowAppearance(info) {
  const v = info && typeof info === 'object' ? info : {};
  return {
    defaults:{
      outfit:v.defaults?.outfit==='field'?'field':'everyday',
      sceneChoice:SCENES.has(v.defaults?.sceneChoice)&&v.defaults.sceneChoice!=='inherit'?v.defaults.sceneChoice:'auto',
    },
    type:'appearance', choice:windowChoices(v.choice)||{outfit:'inherit',sceneChoice:'inherit'}, theme:v.theme === 'light'?'light':'dark',
    wall:v.skin === true && WALLS.has(v.wall) ? v.wall : 'none',
    stillQuality:v.stillQuality==='native'?'native':'lite',
    motion:v.motion === true, skin:v.skin === true,
    opacity: Number.isFinite(v.opacity) ? Math.max(12,Math.min(78,Math.round(v.opacity))) : 42,
    holo:v.holo===true && v.pet===true, pet:v.pet === true, outfit:v.outfit === 'field'?'field':'everyday',
    canOpen:v.canOpen === true, manager:v.manager === true,
  };
}

// Pass the nearest registered ancestor and display names only. Full paths,
// raw registry entries, inactive children and search snippets stay in DSH.
export function windowCatalog(result) {
  const byId=new Map(), paths=new Map();
  const normalize=value=>{
    const plain=String(value||'').replaceAll('\\','/').replace(/\/+$/,'');
    return /^(?:[a-z]:|\/\/)/i.test(plain) ? plain.toLowerCase() : plain;
  };
  for(const ws of result.workspaces){
    if(!validId(ws?.id)||byId.has(ws.id))continue;
    const path=normalize(ws.path);
    const raw=String(ws.title||'').replaceAll('\\','/').replace(/\/+$/,'');
    const label=raw.includes('/') ? raw.split('/').pop() : raw;
    byId.set(ws.id,{id:ws.id,title:clean(label,90)||'未命名项目',path});
    if(path&&!paths.has(path))paths.set(path,ws.id);
  }
  const projects=Array.from(byId.values(),({id,title,path})=>{
    let parentId=null;
    for(let end=path.lastIndexOf('/');end>0;end=path.lastIndexOf('/',end-1)){
      parentId=paths.get(path.slice(0,end))||null;
      if(parentId)break;
    }
    return {id,title,parentId};
  });
  const sections=(result.sections||[]).filter(s=>validId(s?.id)).map(s=>({id:s.id,name:clean(s.name,90)}));
  const keys=new Set(sections.map(s=>s.id));
  const items=result.sessions.filter(row=>validId(row?.id)&&individual(row)).map(row=>({
    id:row.id,title:summary(row),project:byId.get(row.projectId)?.title||'未分组',
    projectId:byId.has(row.projectId)?row.projectId:null,
    sectionId:keys.has(row.sectionId)?row.sectionId:null,pinned:row.pinned===true,
    running:row.running===true,tags:Array.isArray(row.tags)?row.tags.slice(0,8).map(t=>clean(t,36)).filter(Boolean):[],
  }));
  return {projects,sections,items,partial:result.coverage?.partial===true};
}

// Slot numbers are reserved by this Host, independent of the public layout
// and child ids. Never move an existing window when another one opens.
export function nextWorkspaceSlot(views) {
  const occupied=new Set([...views].filter(v=>v.workspace&&!v.closed).map(v=>v.slot));
  for(let slot=0;slot<6;slot++)if(!occupied.has(slot))return slot;
  throw failure('limit','已有六个工作区或正在打开，请先关闭一个。');
}
// The native renderer keeps its profile lease until WebView2 releases it.
// Do not attach a new window to a group whose last visible member is retiring.
export function workspaceGroup(views) {
  for(const view of views){
    if(view.workspace&&!view.closed&&!view.retiring&&view.group)return view.group;
  }
  return randomUUID();
}
function launchView(script, group, slot, theme) {
  const env = Object.create(null);
  // The GUI does not inherit API keys, Host configuration, module search paths,
  // model settings or any caller-supplied command line arguments.
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(systemroot|windir|temp|tmp|localappdata|appdata|programfiles|programdata|userprofile|systemdrive|public|os)$/i.test(key)) env[key] = value;
  }
  if(!system)throw failure('launch','找不到 Windows 系统目录。请检查系统环境后重新打开 DSH Desktop。');
  const shell = join(system, 'System32', 'WindowsPowerShell', 'v1.0');
  env.PATH = join(system,'System32') + ';' + shell;
  env.PSModulePath = join(shell,'Modules');
  if (script===WEBVIEW && group) {
    env.LUMINA_VIEW_GROUP=group;
    env.LUMINA_VIEW_SLOT=String(slot);
    env.LUMINA_VIEW_THEME=theme==='light'?'light':'dark';
  }
  return spawn(join(shell,'powershell.exe'), ['-NoLogo','-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-File', script], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: dirname(script), env,
  });
}

const START_ERRORS={
  architecture:'请使用 x64 Windows 上的 Windows PowerShell 5.1。',
  profile:'工作区无法访问本机配置目录。请检查本地应用数据目录的写入权限和剩余空间后重试。',
  group:'工作区的临时配置正在使用或无法验证。请稍候再开，仍失败时保存草稿并重启 DSH。',
  dependency:'窗口依赖无法加载。'+REPAIR,
  resource:'无法读取工作区页面资源。'+REPAIR,
  compile:'无法准备工作区组件。请核对 Windows PowerShell、.NET 和临时目录的写入权限。',
  runtime:'无法启动 WebView2。请检查 Microsoft Edge WebView2 运行时，或从会话菜单打开轻量窗口。',
  controller:'无法创建独立 WebView2 视图。请检查运行时和本地应用数据目录，或从会话菜单打开轻量窗口。',
  navigation:'无法打开工作区内置页面。'+REPAIR,
  renderer:'工作区页面进程已退出。请检查 WebView2 运行时后重试。',
  handshake:'窗口未能确认显示。请重新打开，启动完成前保持可见。',
  initialization:'无法初始化窗口。请核对 Windows PowerShell、.NET 和临时目录后重试。',
  event:'窗口创建时出错。请稍后重试，仍失败时保存草稿并重启 DSH。',
};
function pathFailure(workspace,stage='',hresult='') {
  return failure('path','窗口组件安装路径较长，Windows PowerShell 无法加载。'+
    (stage?'（'+stage+hresult+'）':'')+'请保存草稿、退出 DSH，检查插件安装入口并在较短的本地路径完整安装后再试。'+
    (workspace?'已有会话也可从会话菜单打开轻量窗口。':''));
}
function spawnFailure(code,workspace) {
  if(code==='ENAMETOOLONG')return pathFailure(workspace);
  if(code==='ENOENT')return failure('launch','未找到 Windows PowerShell 或窗口组件目录，请核对 Windows PowerShell 5.1 及插件安装。');
  if(code==='EACCES'||code==='EPERM')return failure('launch','系统拒绝启动 Windows PowerShell。请联系管理员核对应用运行权限，无需更改安全策略。');
  return failure('launch','未能启动 Windows PowerShell 窗口组件。请检查系统和插件安装后重试。');
}

// Consumes only the streams of an already launched renderer. This parser
// cannot start a process, authorize an operation or supply an IPC identity.
export function connectWindowPipe(child,workspace,{stop,receive,retire,signal,script}) {
  return new Promise((resolve,reject)=>{
    let ready=false,ended=false,earlyClose=false,retiring=false,buffer='',tail='',stage='',hresult='',policy=false;
    const canceled=()=>fail(failure('closed','已取消打开独立窗口。需要时请重新点击。'));
    const deadline=setTimeout(()=>fail(diagnose(true)),workspace?18000:14000);
    function detach(){
      clearTimeout(deadline);
      signal?.removeEventListener('abort',canceled);
      tail='';
    }
    function fail(error){
      if(ended)return;
      ended=true;detach();
      if(!ready)reject(error);
      stop();
    }
    function diagnose(timeout=false){
      if(policy)return failure('policy','Windows PowerShell 的安全策略阻止了窗口脚本。请保留现有策略，联系管理员核对受信任的插件包。');
      if(stage==='timeout')return failure('timeout','工作区页面初始化超时。请保持窗口可见，稍后重试或从会话菜单打开轻量窗口。');
      if(script && !earlyClose && !timeout && longWindowPath(script,workspace) &&
          (!stage||['dependency','compile','resource'].includes(stage)))return pathFailure(workspace,stage,hresult);
      if(stage){
        const hint=stage==='profile'&&hresult===' 0x800700B7'
          ?'本地应用数据目录中有同名文件，无法建立工作区缓存。请检查 LuminaDSH 和 WebView2 目录后重试。'
          :START_ERRORS[stage];
        return failure('runtime',hint+'（'+stage+hresult+'）');
      }
      if(earlyClose)return failure('closed','窗口在启动完成前已关闭。请重新打开，等待窗口显示后再操作。');
      if(timeout)return failure('timeout',workspace
        ?'工作区启动超时，未收到可见窗口确认。请稍候重试，或从会话菜单打开轻量窗口。'
        :'轻量窗口启动超时。请检查 Windows PowerShell 是否可用，再重新打开。');
      return failure('launch','窗口脚本在确认显示前退出。请检查 Windows PowerShell 和插件文件，再重新打开。');
    }
    child.on('error',e=>fail(spawnFailure(e?.code,workspace)));
    for(const stream of [child.stdin,child.stdout,child.stderr])stream?.on('error',()=>fail(diagnose()));
    // 'exit' can precede the final stderr bytes. FormClosed can likewise write
    // "closed" before ready on cancellation or an initialization exception.
    child.once('close',()=>fail(diagnose()));
    child.stderr?.on('data',data=>{
      if(ready||ended)return;
      // PowerShell diagnostics may use UTF-16, an OEM code page or UTF-8.
      // Retain only a short split-token tail. Never expose the raw diagnostic.
      const text=tail+data.toString().replaceAll('\0','');
      tail=text.slice(-180);
      if(/PSSecurityException|ExecutionPolicy|running scripts is disabled|ConstrainedLanguage|CannotDefineNewType|禁止运行脚本|数字签名/i.test(text))policy=true;
      const match=text.match(workspace?/LUMINA_WEBVIEW ([a-z]+)(?:-([0-9a-f]{8}))?(?=\s|$)/i:/LUMINA_NATIVE ([a-z]+)(?:-([0-9a-f]{8}))?(?=\s|$)/i);
      if(match && (Object.hasOwn(START_ERRORS,match[1])||match[1]==='timeout')){
        stage=match[1];hresult=match[2]?' 0x'+match[2].toUpperCase():'';
      }
    });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data',data=>{
      if(ended||earlyClose)return;
      buffer+=data;
      let n;
      while((n=buffer.indexOf('\n'))>=0&&!ended){
        const raw=buffer.slice(0,n).trim();
        buffer=buffer.slice(n+1);
        if(!raw)continue;
        if(raw.length>90000)return fail(diagnose());
        let event;
        try{event=JSON.parse(raw);}catch{return fail(diagnose());}
        if(!ready){
          if(event?.type==='closed'){earlyClose=true;return;}
          if(event?.type!=='ready'||event.version!==VERSION)return fail(failure('version','窗口握手版本不匹配。'+REPAIR));
          if(event.visible!==true||!Number.isSafeInteger(event.handle)||event.handle<=0)return fail(failure('launch',START_ERRORS.handshake));
          ready=true;detach();resolve();
        }else if(event?.type==='closed')return fail();
        else if(!retiring&&workspace&&event?.type==='retiring'){
          retiring=true;
          retire?.();
        }else if(!retiring&&event?.type!=='retiring')receive(event);
      }
      if(buffer.length>90000)fail(diagnose());
    });
    signal?.addEventListener('abort',canceled,{once:true});
    if(signal?.aborted)canceled();
  });
}

// At most 40 visible messages per page. Tools, hidden reasoning, raw file
// paths and approval details never enter the stdio protocol.
export function windowTranscript(events, before, workspace=false) {
  const approvals = new Set(), activity = [];
  let activeTurn = null;
  const labels = {'turn/start':'任务开始','turn/end':'任务结束','approval/asked':'请求审批',
    'approval/decided':'审批已处理','step/start':'开始执行步骤','model/selection':'切换模型',
    'agent-preset/selected':'切换预设','assistant/message':'助手回复'};
  // Completed turns settle their approvals. A deep transcript needs only
  // the current turn and a bounded activity tail for the visible workspace.
  const boundary=events.findLastIndex(e=>e.type==='turn/end')+1;
  const start=workspace?Math.min(boundary,Math.max(0,events.length-300)):boundary;
  for (let i=start; i<events.length; i++) {
    const event = events[i];
    if (event.type === 'turn/start') activeTurn = Number.isSafeInteger(event.seq) ? event.seq : i;
    if (event.type === 'approval/asked' && event.data?.id) approvals.add(event.data.id);
    if (event.type === 'approval/decided') approvals.delete(event.data?.id);
    if (event.type === 'turn/end') { approvals.clear(); activeTurn=null; }
    if (workspace && i>=events.length-300 && Object.hasOwn(labels,event.type)) {
      const reason = event.type==='turn/end' ? event.data?.reason?.kind : null;
      const label = reason==='completed' ? '任务完成' : reason==='cancelled'||reason==='canceled' ? '任务已停止' : labels[event.type];
      activity.push({label,time:timeOf(event)});
    }
  }
  let index = before == null ? events.length : Math.min(before, events.length), size = 0;
  const messages = [];
  while (index > 0 && messages.length < 40 && size < 64000) {
    const event = events[--index];
    if (!isConversationEvent(event)) continue;
    const entry = visibleMessages([event])[0];
    if (!entry) continue;
    const body = String(entry.text || '〔含附件，请在主窗查看〕').replace(/\0/g, '');
    const text = body.length > 16000 ? body.slice(0, 16000) + '\r\n〔长消息已截断，完整内容请在主窗查看〕' : body;
    size += text.length+4;
    if (workspace) {
      messages.push({seq:index, role:entry.role==='user'?'user':'assistant',text,time:timeOf(event)});
    } else messages.push((entry.role === 'user' ? '我' : '助手') + '\r\n' + text);
  }
  while (index && !isConversationEvent(events[index-1])) index--;
  messages.reverse();
  const contents = workspace ? {messages,activity:activity.slice(-24),activeTurn} : {body:messages.join('\r\n\r\n')};
  return { ...contents, earlier: index, pending: approvals.size, history: before != null };
}
function timeOf(event) {
  const value=typeof event.time==='number'?event.time:Date.parse(event.time);
  return Number.isFinite(value) && value>0 && value<=8640000000000000 ? value : null;
}

// The Host awaits Cordis disposers but has a five-second *total* shutdown
// deadline. Wait in parallel for owned renderers, including views already
// removed from the UI. Never hold up the Host indefinitely or scan profiles.
export function windowRetirement(){
  const children=new Set();
  let pending,finish;
  function track(child){
    children.add(child);
    child.once('close',()=>{
      children.delete(child);
      if(!children.size)finish?.();
    });
  }
  function wait(){
    return pending??=new Promise(resolve=>{
      if(!children.size){resolve(true);return;}
      const timer=setTimeout(()=>{finish=null;resolve(false);},2800);
      finish=()=>{clearTimeout(timer);finish=null;resolve(true);};
    });
  }
  // A view can leave the manager before the native process releases its
  // WebView2 DLLs. Keep updates fenced until the child's 'close' event.
  return {track,wait,active:()=>children.size>0};
}

export function createDshWindows(ctx, { sourceFor, snapshotFor, list, isMutating=()=>false }) {
  const views = new Map(), claims = new Map();
  const retirement=windowRetirement();
  let disposed = false, starting = 0, revision = 0;
  const notices=windowWatch(views,()=>layout.version);
  const layout=windowLayout(views,write,notices.notify);
  function watch(args,signal){
    requireDesktop();
    return notices.watch(args,signal);
  }
  function manage(args={}, signal){
    requireDesktop();
    signal?.throwIfAborted();
    const origin=views.get(args.key);
    if(disposed||!origin?.panelId||origin.closed)throw failure('closed','窗口已关闭，请刷新列表。');
    return layout.action(args);
  }
  const invalidate = () => {revision++;};
  const includes = ids => {
    const selected = new Set(ids);
    return [...views.values()].some(v=>!v.closed&&(selected.has(v.selected)||selected.has(v.navigating)));
  };
  const blocked = () => {
    try { return isMutating() !== false; } catch { return true; }
  };
  const isSubmitting = () => [...views.values()].some(v=>v.issued && ['send','create','stop'].includes(v.command?.kind));

  async function resolveSource(id, signal) {
    if (!validId(id)) throw failure('session','会话编号无效。');
    const source = await sourceFor(id, signal);
    if (!individual(source) || source.id !== id) {
      throw failure('session', '该会话已归档、缺失或不支持独立操作。请返回主窗核对。');
    }
    return source;
  }
  async function snapshot(id, signal, row) {
    if (!validId(id)) throw failure('session','会话编号无效。');
    let source,events;
    if (snapshotFor) {
      ({row:source,events} = await snapshotFor(id,signal));
    } else {
      source=row || await resolveSource(id, signal);
      const lease = await ctx.get('sessionQuery').observeSession(id, { signal, projectionMode:'none' });
      try {
        if (lease.header.id===id) events=lease.events;
      } finally { lease[Symbol.dispose](); }
    }
    if (!individual(source) || source.id!==id || !Array.isArray(events)) {
      throw failure('session','会话已归档、缺失或无法读取。请返回主窗核对。');
    }
    return {source,events};
  }
  async function idleForSend(id,signal) {
    const {source,events}=await snapshot(id,signal);
    if(source.running!==false)return false;
    // Do not enqueue into an approval prompt if activity data lag the log.
    const asks=new Set();
    for(let i=events.length-1;i>=0;i--){
      const {type,data}=events[i];
      if(type==='turn/end')break;
      if(type==='approval/decided')asks.add(data?.id);
      if(type==='approval/asked' && (!data?.id || !asks.has(data.id)))return false;
    }
    return true;
  }
  async function checkActiveTurn(command, signal) {
    const {source, events}=await snapshot(command.id,signal);
    const turn=windowTranscript(events,null,true);
    if (source.running!==true || turn.pending || turn.activeTurn==null || command.turn!==turn.activeTurn) {
      throw failure('session','任务已变化，请在主窗核对。');
    }
  }
  function release(view) {
    const command = view.command;
    if (claims.get(command?.id) === command) claims.delete(command?.id);
    view.command = null;
  }
  function stop(view) {
    if (view.closed) return;
    view.closed = true;
    views.delete(view.key);notices.notify();layout.changed();
    release(view);
    clearInterval(view.timer);
    view.life.abort();
    if (view.child.exitCode!==null || view.child.signalCode) return;
    if (view.child.stdin && !view.child.stdin.destroyed && !view.child.stdin.writableEnded) view.child.stdin.end('{"type":"quit"}\n');
    const kill = setTimeout(() => {
      if (view.child.exitCode === null && !view.child.signalCode) view.child.kill();
    }, view.workspace ? 7200 : 2200);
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
  function appearance(view, info) {
    if (!view.workspace || !info) return;
    const packet={...windowAppearance(info),sessionId:view.selected};
    const value=JSON.stringify(packet);
    if (view.skin!==value) { view.skin=value; write(view,packet); }
  }
  async function refresh(view, force=false, initial=null) {
    if (view.closed) return;
    const selected = view.selected;
    if(view.workspace && selected===null){
      if(force){
        view.label='新工作区';view.isRunning=false;view.approval=false;
        write(view,{type:'session',id:null,title:view.label,home:true,messages:[],activity:[],seq:0,
          running:false,canSend:false,pending:0,history:false,earlier:0});
        layout.changed();
      }
      return;
    }
    const live = ctx.get('sessions')?.get(selected);
    const status = ctx.get('agents')?.get(selected)?.status;
    // Idle cold sessions need no repeated leases. The first live event,
    // an explicit refresh and navigation all force a fresh snapshot.
    const count = live?.seq;
    if (!force && view.snapshot && view.live === live && view.agentStatus === status &&
        (!live || count != null && count === view.count) && Date.now() - view.updated < 12000) return;
    const signal = AbortSignal.any([activity(), view.life.signal]);
    let state;
    try {
      state=initial || await snapshot(selected, signal);
    } catch (error) {
      if(!force && view.workspace && !view.closed && view.selected===selected &&
        !signal.aborted && error?.code==='windows/session') {
        if(view.snapshot!==null) write(view,{type:'unavailable',id:selected});
        view.snapshot=null;view.isRunning=false;view.approval=false;
        view.label='会话暂不可用';layout.changed();
        view.retrySession=Date.now()+12000;
        return;
      }
      throw error;
    }
    view.retrySession=0;
    const {source,events}=state;
    const result=windowTranscript(events, view.before, view.workspace);
    result.seq=events.length;
    if (view.closed || selected !== view.selected) return;
    view.live = live; view.count = count; view.agentStatus = status; view.updated = Date.now();
    view.earlier = result.earlier;
    const packet = { type:'session', id:selected, title:summary(source),
      running:source.running === true, canSend:source.running === false && !result.pending && !result.history,
      model:clean(source.model,80), projectId:source.projectId, ...result };
    if (view.workspace) {
      packet.preset=clean(source.agentPreset,64);
      packet.effort=clean(source.reasoningEffort,30);
      view.turn=packet.activeTurn;
      packet.previous=view.pages.length>0;
    }
    if(view.snapshot && view.lastId===selected && (view.label!==packet.title || view.isRunning!==packet.running || view.project!==packet.projectId)) {
      for(const other of views.values()){
        if(other.workspace && other.allowed.has(selected))write(other,{type:'row',id:selected,title:packet.title,running:packet.running});
      }
      if(view.project!==packet.projectId)invalidate();
    }
    view.lastId=selected;view.label=packet.title;view.isRunning=packet.running;view.project=packet.projectId;
    view.approval=!!packet.pending;
    packet.canBack=view.workspace&&view.back.length>0;
    packet.canForward=view.workspace&&view.forward.length>0;
    const value = JSON.stringify(packet);
    if(force || value!==view.snapshot)layout.changed();
    if (force || value !== view.snapshot) write(view, packet);
    view.snapshot = value;
    if(force)notices.notify();
  }
  async function catalog(view,focusId) {
    const requested=revision;
    const result = await list({ view:'active', limit:PAGE, offset:view.offset, query:view.query,focusId }, AbortSignal.any([activity(),view.life.signal]));
    if (view.closed) return;
    const data = windowCatalog(result);
    view.allowed = new Set(data.items.map(row => row.id));
    view.projects = new Set(data.projects.map(ws => ws.id));
    view.next = result.next;
    view.offset = result.offset;
    view.revision = requested;
    write(view, { type:'list', offset:view.offset, total:result.total, next:result.next != null, query:view.query, ...data });
  }
  async function select(view, id, expectedProject, direction) {
    if(blocked())throw failure('session','主窗正在更新会话，请稍后切换。');
    view.navigating=id;
    try {await navigate(view,id,expectedProject,direction);} finally {view.navigating=null;}
  }
  async function navigate(view, id, expectedProject, direction) {
    const current = await snapshot(id, AbortSignal.any([activity(),view.life.signal]));
    if (expectedProject && current.source.projectId !== expectedProject) throw failure('session','新会话项目未确认，请在主窗核对。');
    const prev = [view.selected, view.before, view.pages,view.back,view.forward];
    if(view.workspace && view.selected && view.selected!==id){
      if(direction==='back'){
        view.back=view.back.slice(0,-1);view.forward=[...view.forward.slice(-39),view.selected];
      }else{
        view.back=[...view.back.slice(-39),view.selected];
        view.forward=direction==='forward'?view.forward.slice(0,-1):[];
      }
    }
    view.selected = id; view.before = null; view.pages=[];
    try { await refresh(view,true,current); }
    catch (e) { [view.selected, view.before, view.pages,view.back,view.forward] = prev; throw e; }
  }
  function complete(view, ack) {
    const command = view.command;
    if (!command || command.requestId !== ack.requestId) return;
    release(view);
    if (ack.ok !== true) {
      if(command.kind==='appearance') return notice(view,
        ack.reason==='windows/appearance-changed'?'另一窗口刚刚更改了会话外观，请重新选择。':'未能保存会话外观。请检查外观开关和本地存储。',true);
      const reason = typeof ack.reason === 'string' && /^[a-z0-9_/-]{1,70}$/i.test(ack.reason) ? '（'+ack.reason+'）' : '';
      notice(view, '操作未确认'+reason+'，请在主窗核对。草稿已保留。', true);
      return;
    }
    if (command.kind === 'create') {
      invalidate();
      if (!validId(ack.sessionId)) return notice(view,'新会话编号未确认，请回主窗核对。',true);
      enqueue(view, async () => {
        await select(view, ack.sessionId,command.projectId);
        notice(view,'已新建会话，输入第一条消息即可开始。', true);
        view.query = ''; view.offset = 0; await catalog(view,ack.sessionId);
      });
      return;
    }
    if (command.kind === 'send') {
      write(view,{ type:'accepted', id:command.id });
      enqueue(view, () => refresh(view,true));
    } else if (command.kind === 'appearance') {
      notice(view,'已为当前会话保存外观。',true);
    } else if (command.kind === 'stop') {
      notice(view,'已向 DSH 提交停止请求。',true);
      enqueue(view, () => refresh(view,true));
    } else if (command.kind === 'open') notice(view,'已在新窗口打开。',true);
    else if (command.kind === 'focusMain') notice(view,'已在 DSH 主窗打开。',true);
    else notice(view,'已在主窗定位此会话。审批请在 DSH 原生提示中处理。',true);
  }
  async function handle(view, event) {
    if (view.closed || !event || typeof event !== 'object' || Array.isArray(event)) return;
    if(view.workspace && event.type==='windows'){
      if(!view.panelId)return;
      try{
        const snapshot=layout.action(event,view);
        if(event.action==='refresh')write(view,snapshot);
      }catch(error){write(view,{type:'windowError',message:error?.code==='windows/layout'?error.message:'操作未完成。'});}
      return;
    }
    if (view.command) return notice(view,'上一项操作尚未确认，请稍候。');
    if (event.type === 'catalog') {
      if (event.move === 'prev') view.offset = Math.max(0, view.offset - PAGE);
      else if (event.move === 'next' && view.next != null) view.offset = view.next;
      else { view.offset = 0; view.query = clean(event.query,120).trim(); }
      return catalog(view);
    }
    if (view.workspace && event.type==='select' && ['back','forward'].includes(event.move)){
      if(event.id!==view.selected)return notice(view,'当前会话已切换。',true);
      const id=view[event.move].at(-1);
      if(!id)return notice(view,'已经到达浏览记录的末尾。',true);
      try{await select(view,id,undefined,event.move);}
      catch(error){
        if(error?.code==='windows/session'){
          view[event.move].pop();
          await refresh(view,true);
          return notice(view,'上一会话暂不可用，已跳过。',true);
        }
        throw error;
      }
      if(!view.allowed.has(id)){view.query='';view.offset=0;await catalog(view,id);}
      return;
    }
    if (event.type === 'select' && view.allowed.has(event.id)) return select(view,event.id);
    if (view.selected===null && !['open','create','focusMain'].includes(event.type)) {
      return notice(view,'请先选择一个会话。',true);
    }
    if (event.id !== view.selected) return notice(view,'会话已切换，请先核对当前窗口。',true);
    if (['refresh','earlier','latest'].includes(event.type)) {
      const previous=[view.before,view.pages.slice()];
      if (event.type === 'earlier' && event.move === 'back' && view.pages.length) view.before = view.pages.pop();
      else if (event.type === 'earlier' && view.earlier > 0) { view.pages.push(view.before); view.before = view.earlier; }
      if (event.type === 'latest') { view.before = null; view.pages=[]; }
      try { await refresh(view,true); } catch (error) { [view.before,view.pages]=previous; throw error; }
      return;
    }
    if (!['send','create','main'].includes(event.type) && !(view.workspace && ['focusMain','open','stop','appearance'].includes(event.type))) {
      return notice(view,'不支持该窗口操作。', true);
    }
    if (Date.now() - view.pulled > 8000) return notice(view,'主窗暂时断开。请等待重新连接。',true);
    const command = { kind:event.type, id:view.selected, requestId:randomUUID() };
    if (event.type === 'open' && view.workspace && event.home===true) {
      command.home=true;
    } else if (event.type === 'create') {
      if (!view.projects.has(event.projectId) ||
          !ctx.get('workspaceRegistry').list().some(ws => ws.id === event.projectId)) {
        return notice(view,'目标项目不可用，请重新选择。',true);
      }
      command.projectId = event.projectId;
    } else if (event.type === 'stop') {
      if (view.before!=null || claims.has(command.id) || event.confirm!==true ||
          !Number.isSafeInteger(event.turn) || event.turn !== view.turn) return notice(view,'请先核对正在执行的任务。',true);
      command.turn=event.turn;
      await checkActiveTurn(command,activity());
    } else if (event.type === 'appearance') {
      command.choice=windowChoices(event.choice);
      command.previous=windowChoices(event.previous);
      if(!command.choice||!command.previous)return notice(view,'会话外观选项不可用。',true);
      await resolveSource(command.id,activity());
    } else if (event.type === 'focusMain') {
      if (!['manager','settings','globalAppearance'].includes(event.target)) return notice(view,'无效的主窗操作。',true);
      command.target=event.target;
    } else {
      if (event.type === 'send') {
        if (typeof event.text !== 'string' || !event.text.trim() || event.text.length > 12000 || event.text.includes('\0')) {
          return notice(view,'请输入 1 到 12000 个字符。',true);
        }
        if (view.before != null || claims.has(command.id) || !(await idleForSend(command.id,activity()))) {
          return notice(view,'会话正忙、状态不明或正在查看历史。请稍后回到最新消息再发。',true);
        }
        command.text = event.text;
      } else await resolveSource(command.id,activity());
    }
    if (view.closed) return;
    if (['send','stop','create'].includes(event.type) && blocked()) return notice(view,'主窗正在修改会话，请稍后核对状态再试。草稿已保留。',true);
    if (event.type === 'send' || event.type === 'stop') {
      if (claims.has(command.id)) return notice(view,'此会话的另一项操作尚未确认。',true);
      claims.set(command.id,command);
    }
    view.command = command; view.issued = false; view.expires = Date.now() + 22000;
    notices.notify();
  }
  function enqueue(view, work) {
    if (view.closed || view.queueSize > 18) return;
    view.queueSize++;
    view.work = view.work.then(() => !view.closed && work()).catch(e => {
      if(!view.retrySession || Date.now()>view.retrySession) {
        view.retrySession=Date.now()+4000;
        if(e?.code==='windows/session' && view.workspace && view.snapshot && !view.navigating) view.updated=0;
      }
      notice(view, e?.code === 'windows/session' ? e.message : '暂时无法读取会话，请刷新或返回主窗核对。',true);
    }).finally(() => { view.queueSize--; });
  }
  function tick(view) {
    const now = Date.now();
    if (view.closed) return;
    if (now - view.pulled > 90000) return stop(view);
    const connected = now - view.pulled < (view.issued&&view.command?.kind==='open'?22000:8000);
    if (view.online !== connected) {
      view.online = connected;
      write(view,{type:'link', online:connected});
    }
    if (view.command && now > view.expires) complete(view,{requestId:view.command.requestId,ok:false});
    if (!view.queueSize && connected) enqueue(view, async () => {
      // A completed classification or project operation invalidates the
      // catalog once. There is no idle scan of all stored conversations.
      if (view.workspace && !view.command && !blocked() && view.revision!==revision &&
          (!view.retryAfter || now>view.retryAfter)) {
        view.retryAfter=now+15000;
        await catalog(view);
        view.retryAfter=0; view.retrySession=0; view.updated=0;
      }
      if(!view.retrySession || now>=view.retrySession)await refresh(view);
    });
  }
  async function open(id, options={}, signal) {
    requireDesktop();
    // Once a child enters views it replaces its pending reservation. Do not
    // count slow-starting workspaces twice or let parallel callers exceed six.
    if (disposed || views.size + starting >= 6) throw failure('limit','已有六个独立窗口或正在打开，请先关闭一个。');
    starting++;
    let view,reserved=true;
    try {
      const workspace=options.mode==='workspace';
      const script = await checkWindowScript(workspace?'workspace':'compact');
      const home=workspace&&options.home===true&&id===null;
      const initial = home?null:await snapshot(id,signal);
      signal?.throwIfAborted();
      if (disposed) throw failure('closed','窗口服务已卸载。');
      if (blocked()) throw failure('busy','主窗正在更新会话，请稍后打开。');
      // A fresh, unguessable group belongs to this live Desktop Host. Join
      // only concurrent peers. Each view still owns an InPrivate profile.
      const group=workspace?workspaceGroup(views.values()):null;
      const slot=workspace?nextWorkspaceSlot(views.values()):null;
      let child;
      try { child=launchView(script,group,slot,options.appearance?.theme); }
      catch(e) { throw e?.code==='windows/launch'?e:spawnFailure(e?.code,workspace); }
      retirement.track(child);
      view = { child, group, slot, workspace,pages:[],back:[],forward:[], selected:id, key:randomUUID(), life:new AbortController(), work:Promise.resolve(),
        queueSize:0, allowed:new Set(), projects:new Set(), offset:0, query:'', pulled:Date.now(), online:false };
      views.set(view.key,view);reserved=false;starting--;
      await connectWindowPipe(child,workspace,{
        signal,script,stop:()=>stop(view),
        retire:()=>{view.retiring=true;},
        receive:event=>{
          if(view.closed)return;
          if(event?.type==='windowState')layout.state(view,event);
          else enqueue(view,()=>handle(view,event));
        },
      });
      appearance(view,options.appearance);
      // Do not hold a large transcript during normal idle time. Resolve again
      // if the native launch took time and the session could have changed.
      await refresh(view,true,Date.now()-view.pulled < 400 ? initial : null);
      if (workspace) enqueue(view,()=>catalog(view,id||undefined));
      signal?.throwIfAborted();
      if (view.closed || view.retiring || disposed) throw failure('closed','副窗已关闭。');
      view.pulled = Date.now();
      layout.attach(view);
      view.timer = setInterval(() => tick(view), 1200);
      view.timer.unref();
      return { key:view.key, sessionId:id, notifications:true };
    } catch (e) {
      if (view) stop(view);
      if (e?.code?.startsWith('windows/') || signal?.aborted) throw e;
      throw failure('launch','无法启动独立窗口，请检查系统策略与插件文件。' + REPAIR);
    } finally { if(reserved)starting--; }
  }
  async function sync({ key, ack, appearance:skin, sessionId, verifyStop } = {}, signal) {
    requireDesktop();
    signal?.throwIfAborted();
    const view = views.get(key);
    if (!view || view.closed) return CLOSED;
    view.pulled = Date.now();
    if (!view.online) { view.online = true; write(view,{type:'link',online:true}); }
    if (view.workspace && view.selected===sessionId) appearance(view,skin);
    if (verifyStop != null) {
      const cmd=view.command;
      if (view.issued && cmd?.kind==='stop' && cmd.requestId===verifyStop &&
          !blocked() && view.selected===cmd.id && !cmd.verified) {
        cmd.verified=true;
        await checkActiveTurn(cmd,signal);
        return {verified:!view.closed && view.command===cmd && !blocked()};
      }
      return {verified:false};
    }
    if (ack && view.command && view.issued) complete(view,ack);
    const command = view.command;
    if (command && !view.issued) {
      view.issued = true;
      // A conflicting main-window operation can start while the native
      // event waits for the next owner poll. Recheck before handing it off.
      if (['send','create','stop'].includes(command.kind)) {
        try {
          if (command.kind === 'send') {
            if (view.selected!==command.id || !(await idleForSend(command.id,signal))) throw failure('busy','会话状态已变化');
          } else if (command.kind==='stop') {
            await checkActiveTurn(command,signal);
          } else if (!ctx.get('workspaceRegistry').list().some(ws=>ws.id===command.projectId)) {
            throw failure('project','项目已变化');
          }
          if (blocked()) throw failure('busy','主窗正在修改会话');
        } catch {
          if (view.command === command) {
            release(view);
            notice(view,'会话状态已变化或主窗正在写入，请稍后核对再试。草稿已保留。',true);
          }
          return { active:true, sessionId:view.selected, windowRevision:layout.version };
        }
      }
      if (view.closed || view.command !== command) return view.closed ? CLOSED : {active:true};
      return { command, sessionId:view.selected,windowRevision:layout.version };
    }
    return { active:true, sessionId:view.selected, windowRevision:layout.version };
  }
  function dispose() {
    if(disposed)return retirement.wait();
    disposed = true;
    for (const view of views.values()) stop(view);
    notices.dispose();
    return retirement.wait();
  }
  return { open, sync, manage, watch, dispose, isSubmitting, invalidate, includes, hasOpen:()=>views.size+starting>0||retirement.active() };
}

