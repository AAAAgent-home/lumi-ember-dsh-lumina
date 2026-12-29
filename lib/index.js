import {luminaMedia} from './media.js';
import {registerSuite} from '../suite/server.js';
import {staticResource} from './resource.js';
import {readConversation,readConversationImage} from './archive-v2.js';
import {readFile,mkdir,rename,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';

// Fixed public assets only. Never serve paths supplied by the browser.
const files = new Map([
 ['everyday.webp','image/webp'],
 ['wide.webp','image/webp'],
 ['circuit.webp','image/webp'],
 ['everyday-mascot-energetic.webp','image/webp'],
 ['everyday-mascot-energetic-loop.webp','image/webp'],
 ['everyday-mascot-normal.webp','image/webp'],
 ['everyday-mascot-normal-loop.webp','image/webp'],
 ['everyday-mascot-tired.webp','image/webp'],
 ['everyday-mascot-tired-loop.webp','image/webp'],
 ['everyday-observatory.webp','image/webp'],
 ['field-portrait.webp','image/webp'],
 ['field-mascot-energetic.webp','image/webp'],
 ['field-mascot-energetic-loop.webp','image/webp'],
 ['field-mascot-normal.webp','image/webp'],
 ['field-mascot-normal-loop.webp','image/webp'],
 ['field-mascot-tired.webp','image/webp'],
 ['field-mascot-tired-loop.webp','image/webp'],
 ['field-observatory.webp','image/webp'],
 ['field-wide.webp','image/webp'],
 ['suite.css','text/css; charset=utf-8'],
 ['skin.css','text/css; charset=utf-8'],
 ['lumina-icon.png','image/png'],
 ['plugins.svg','image/svg+xml'],
 ['market.svg','image/svg+xml'],
 ['clock.svg','image/svg+xml'],
 ['context.svg','image/svg+xml'],
 ['more.svg','image/svg+xml'],
 ['settings.svg','image/svg+xml'],
 ['search.svg','image/svg+xml'],
 ['new.svg','image/svg+xml'],
 ['archive.svg','image/svg+xml'],
 ['trash.svg','image/svg+xml'],
 ['close.svg','image/svg+xml'],
]);

const ASSET_PREFIX = '/skin-assets/lumina-amber/';
for(const {id} of luminaMedia.walls){
 files.set('walls/'+id+'.webp','image/webp');
 files.set('walls/thumbs/'+id+'.webp','image/webp');
 for(const mode of ['loop','low'])files.set('walls/'+id+'-'+mode+'.mp4','video/mp4');
}
for(const {id,stillOnly} of luminaMedia.stills){
 if(stillOnly)for(const size of ['thumbs','lite','native'])files.set('stills/'+size+'/'+id+'.webp','image/webp');
}
const BOOT_PREFIX = '/skin-assets/lumina-boot/';
const ARCHIVE_PREFIX = '/api/dsh/lumina-archive';
const SESSION_ID = /^[A-Za-z0-9._-]{3,160}$/;
const MAX_JSON_BYTES = 4096;

// The startup intro lives in this same package. Its process-wide claim marker
// survives plugin reloads and renderer/window reloads, and resets on full restart.
const bootFiles = new Set([
 'everyday-awakening.mp4',
 'field-awakening.mp4',
 'everyday-awakening-remotion.mp4',
 'field-awakening-remotion.mp4',
 'everyday-poster.webp',
 'field-poster.webp',
]);
for(const outfit of luminaMedia.intros){
 bootFiles.add(outfit+'-h3.mp4');bootFiles.add(outfit+'-h3.webp');
}
const bootState = globalThis[Symbol.for('lumina.boot.process.v2')] ||= { claimed: false };
// Exported so the intro lives inside this package alone: one entry, one enable, one test.
export function claimBoot() {
 if (bootState.claimed) return false;
 bootState.claimed = true;
 return true;
}

function resolveDshHome() {
 return resolve(process.env.DSH_HOME || join(homedir(), '.dsh'));
}

function within(parent, child) {
 const rel = relative(resolve(parent), resolve(child));
 return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function writeJson(res, status, payload) {
 const bytes = Buffer.from(JSON.stringify(payload));
 res.writeHead(status, {
  'Content-Type': 'application/json; charset=utf-8',
  'Content-Length': bytes.length,
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
 });
 res.end(bytes);
}

function fail(res, status, code, message) {
 writeJson(res, status, { ok: false, code, message });
}

async function readJson(req) {
 let size = 0;
 const chunks = [];
 for await (const chunk of req) {
  size += chunk.length;
  if (size > MAX_JSON_BYTES) {
   throw Object.assign(new Error('request body is too large'), { status: 413, code: 'request/body-too-large' });
  }
  chunks.push(chunk);
 }
 if (size === 0) throw Object.assign(new Error('request body is required'), { status: 400, code: 'request/body-required' });
 try {
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 } catch {
  throw Object.assign(new Error('request body must be valid JSON'), { status: 400, code: 'request/invalid-json' });
 }
}

function sameOrigin(req) {
 const origin = req.headers.origin;
 if (origin === undefined) return true;
 try {
  return new URL(origin).host === req.headers.host;
 } catch {
  return false;
 }
}

function cachedTitle(snapshot, projectionCache) {
 const cached = projectionCache?.cachedSnapshot?.(snapshot?.header);
 const title = cached?.values?.title ?? cached?.title;
 if (typeof title === 'string' && title.trim() !== '') return title.trim();
 return undefined;
}

function sessionRecord(snapshot, id, workspace, projectionCache) {
 const header = snapshot?.header;
 const cwd = typeof header?.cwd === 'string' ? header.cwd : '';
 const fallback = cwd === '' ? id : basename(cwd);
 return {
  sessionId: id,
  title: (snapshot === undefined ? undefined : cachedTitle(snapshot, projectionCache)) ?? fallback,
  workspace: workspace?.title ?? '',
  workspaceId: workspace?.id ?? '',
  cwd,
  createdAt: Number.isFinite(header?.createdAt) ? header.createdAt : null,
  sizeBytes: Number.isFinite(snapshot?.sizeBytes) ? snapshot.sizeBytes : null,
  missing: snapshot === undefined
 };
}

export async function listArchivedSessions(services) {
 const ids = [...services.workspaceRegistry.archivedSessionIds];
 const workspaces = services.workspaceRegistry.list();
 const records = [];
 for (const id of ids) {
  const snapshot = await services.sessionPersistence.stat(id).catch(() => undefined);
  const workspace = workspaces.find((candidate) => candidate.sessionIds.includes(id));
  records.push(sessionRecord(snapshot, id, workspace, services.sessionProjectionCache));
 }
 return records.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0));
}

// Every conversation the workspace registry knows about, tagged with its archived state.
// The panel can then show archived rows in place instead of hiding them behind a restore.
export async function listAllSessions(services) {
 const workspaces = services.workspaceRegistry.list();
 const archived = new Set(services.workspaceRegistry.archivedSessionIds);
 const seen = new Set();
 const records = [];
 for (const workspace of workspaces) {
  for (const id of workspace.sessionIds || []) {
   if (seen.has(id)) continue;
   seen.add(id);
   const snapshot = await services.sessionPersistence.stat(id).catch(() => undefined);
   records.push({ ...sessionRecord(snapshot, id, workspace, services.sessionProjectionCache), archived: archived.has(id) });
  }
 }
 // Archived ids that no longer appear in any workspace still belong to the archive view.
 for (const id of archived) {
  if (seen.has(id)) continue;
  seen.add(id);
  const snapshot = await services.sessionPersistence.stat(id).catch(() => undefined);
  records.push({ ...sessionRecord(snapshot, id, undefined, services.sessionProjectionCache), archived: true });
 }
 // Preserve the registry's stored order so a manual reorder survives a refresh.
 // Rows are pushed in sessionIds order, so no re-sort is applied here.
 return records;
}

export async function deleteArchivedSession(services,sessionId){throw Object.assign(new Error('Use reviewed maintenance request; live deletion is disabled'),{status:409,code:'session/offline-maintenance-required'});}

// Reorder only changes the order the registry stores. It never touches a workspace
// path or a session file, so the nested tree the host renders stays intact.
export async function reorderWorkspace(services,workspaceId,beforeWorkspaceId){
 if(!SESSION_ID.test(workspaceId||''))throw Object.assign(new Error('工作区 ID 无效'),{status:400,code:'request/invalid-id'});
 const registry=services.workspaceRegistry;
 if(typeof registry.insertBefore!=='function')throw Object.assign(new Error('当前宿主未提供工作区排序服务'),{status:503,code:'workspace/reorder-unavailable'});
 if(beforeWorkspaceId!==undefined&&beforeWorkspaceId!==null){
  if(!SESSION_ID.test(beforeWorkspaceId))throw Object.assign(new Error('锚点工作区 ID 无效'),{status:400,code:'request/invalid-anchor'});
  if(beforeWorkspaceId===workspaceId)throw Object.assign(new Error('锚点不能是自身'),{status:400,code:'request/invalid-anchor'});
 }
 const ids=await registry.insertBefore(workspaceId,beforeWorkspaceId??undefined);
 return {workspaceIds:[...ids]};
}

export async function reorderSession(services,workspaceId,sessionId,beforeSessionId){
 if(!SESSION_ID.test(workspaceId||''))throw Object.assign(new Error('工作区 ID 无效'),{status:400,code:'request/invalid-id'});
 if(!SESSION_ID.test(sessionId||''))throw Object.assign(new Error('会话 ID 无效'),{status:400,code:'request/invalid-id'});
 const registry=services.workspaceRegistry;
 const workspace=registry.get?.(workspaceId);
 if(workspace===undefined)throw Object.assign(new Error('工作区不存在'),{status:404,code:'workspace/not-found'});
 if(typeof workspace.insertSessionBefore!=='function')throw Object.assign(new Error('当前宿主未提供会话排序服务'),{status:503,code:'session/reorder-unavailable'});
 if(beforeSessionId!==undefined&&beforeSessionId!==null){
  if(!SESSION_ID.test(beforeSessionId))throw Object.assign(new Error('锚点会话 ID 无效'),{status:400,code:'request/invalid-anchor'});
  if(beforeSessionId===sessionId)throw Object.assign(new Error('锚点不能是自身'),{status:400,code:'request/invalid-anchor'});
 }
 await workspace.insertSessionBefore(sessionId,beforeSessionId??undefined);
 return {sessionId};
}

// AI rename: read the conversation, ask the session's own model for three candidate
// titles, and let the operator pick one. The model route comes from the session's
// current selection, so the summary uses the same model the session is configured with.
const RENAME_SYSTEM_PROMPT='你是一个会话标题生成器。阅读用户提供的会话内容，生成 3 个简洁的候选标题（每个不超过 20 个字），用 JSON 数组返回，例如 ["标题一","标题二","标题三"]。只返回 JSON 数组，不要其他文字。';

async function collectStreamText(prepared,signal){
 let text='';
 for await (const chunk of prepared.stream({signal})){
  const delta=chunk?.delta??chunk;
  const piece=typeof delta==='string'?delta:(delta?.text??delta?.content??'');
  if(typeof piece==='string')text+=piece;
  if(text.length>8000)break;
 }
 return text;
}

function parseCandidates(text){
 const match=/\[[\s\S]*?\]/.exec(text);
 if(!match)return [];
 try{
  const parsed=JSON.parse(match[0]);
  if(!Array.isArray(parsed))return [];
  return parsed.map(item=>String(item).trim()).filter(item=>item.length>0&&item.length<=40).slice(0,3);
 }catch{return [];}
}

export async function generateRenameCandidates(services,body,signal){
 const id=body?.sessionId;
 if(!SESSION_ID.test(id||''))throw Object.assign(new Error('会话 ID 无效'),{status:400,code:'request/invalid-id'});
 if(!services.llm?.prepareCall)throw Object.assign(new Error('当前宿主未提供模型调用服务'),{status:503,code:'llm/unavailable'});
 if(!services.agentDefaultModel?.currentSelection)throw Object.assign(new Error('当前宿主未提供默认模型服务'),{status:503,code:'model/unavailable'});
 // Read enough of the conversation to summarize; cap the prompt so it stays cheap.
 const conversation=await readConversation(services,id,0,signal);
 const transcript=conversation.messages.map(message=>(message.role==='user'?'用户: ':'助手: ')+message.text).join('\n').slice(0,6000);
 if(transcript.trim()==='')throw Object.assign(new Error('会话内容为空，无法生成标题'),{status:409,code:'session/empty'});
 const selection=services.agentDefaultModel.currentSelection();
 if(!selection?.provider||!selection?.model)throw Object.assign(new Error('会话未选择可用模型'),{status:409,code:'model/no-selection'});
 const prepared=await services.llm.prepareCall({provider:selection.provider,model:selection.model},signal);
 const reply=await collectStreamText(prepared,signal);
 const candidates=parseCandidates(reply);
 if(candidates.length===0)throw Object.assign(new Error('模型未返回有效候选标题'),{status:502,code:'llm/bad-response'});
 return {sessionId:id,candidates,provider:selection.provider,model:selection.model};
}

export async function applyRename(services,body){
 const id=body?.sessionId;
 const title=typeof body?.title==='string'?body.title.trim():'';
 if(!SESSION_ID.test(id||''))throw Object.assign(new Error('会话 ID 无效'),{status:400,code:'request/invalid-id'});
 if(title===''||title.length>40)throw Object.assign(new Error('标题需为 1-40 字'),{status:400,code:'request/invalid-title'});
 const titles=services.sessionTitle;
 if(!titles?.rename)throw Object.assign(new Error('当前宿主未提供会话标题服务'),{status:503,code:'session/title-unavailable'});
 const agent=services.agents?.get?.(id);
 if(agent===undefined)throw Object.assign(new Error('会话不存在或已结束'),{status:404,code:'session/not-found'});
 const accepted=await titles.rename(agent.session,title);
 return {sessionId:id,title:accepted.title};
}

export function createArchiveMaintenanceHandler(services) {
 return async (req, res) => {
  if (!sameOrigin(req)) return fail(res, 403, 'request/origin', 'cross-origin request refused');
  const url = new URL(req.url ?? '/', 'http://localhost');
  const suffix = url.pathname.slice(ARCHIVE_PREFIX.length);
  try {
   if (req.method === 'GET' && (suffix === '' || suffix === '/')) {
    return writeJson(res, 200, { ok: true, sessions: await listArchivedSessions(services) });
   }
   if (req.method === 'POST' && suffix === '/delete') {
    if (req.headers['x-lumina-delete'] !== 'confirm') return fail(res, 403, 'request/confirmation', 'explicit delete confirmation is required');
    const body = await readJson(req);
    if (body?.confirm !== body?.sessionId) return fail(res, 400, 'request/confirmation', 'confirmation must repeat the session id');
    const result = await deleteArchivedSession(services, body.sessionId);
    return writeJson(res, 200, { ok: true, ...result });
   }
   return fail(res, 404, 'request/not-found', 'unknown archive maintenance route');
  } catch (error) {
   const status = Number.isInteger(error?.status) ? error.status : 500;
   const code = typeof error?.code === 'string' ? error.code : 'session/delete-failed';
   services.logger?.warn?.(`lumina-amber: archive maintenance failed: ${String(error?.message ?? error)}`);
   return fail(res, status, code, String(error?.message ?? error));
  }
 };
}

export function apply(ctx) {
 registerSuite(ctx);

 ctx.inject(['connection','workspaceRegistry','sessionPersistence','llm','agentDefaultModel','sessionTitle','agents'], owner=>{
  const services={workspaceRegistry:owner.get('workspaceRegistry'),sessionPersistence:owner.get('sessionPersistence'),sessions:owner.get('sessions'),sessionProjectionCache:owner.get('sessionProjectionCache'),dshHome:resolveDshHome(),attachments:owner.get('attachments'),llm:owner.get('llm'),agentDefaultModel:owner.get('agentDefaultModel'),sessionTitle:owner.get('sessionTitle'),agents:owner.get('agents')};
  for(const [suffix,methods] of [['',['GET']],['/all',['GET']],['/preview',['GET']],['/image',['GET']],['/delete',['POST']],['/restore',['POST']],['/reorder',['POST']],['/ai-rename',['POST']],['/apply-rename',['POST']]])owner.effect(()=>owner.get('connection').fetch.register({path:ARCHIVE_PREFIX+suffix,methods,requestBody:'buffered',fetch:async request=>{
   if(request.headers.get('sec-fetch-site')==='cross-site')return new Response(null,{status:403});
   try{const url=new URL(request.url);let result;
    if(suffix==='/image')return await readConversationImage(services,url.searchParams.get('sessionId'),Number(url.searchParams.get('seq')),Number(url.searchParams.get('index')),request.signal);
    if(suffix==='')result={sessions:await listArchivedSessions(services)};
    else if(suffix==='/all')result={sessions:await listAllSessions(services)};
    else if(suffix==='/preview')result=await readConversation(services,url.searchParams.get('sessionId'),Number(url.searchParams.get('offset')||0),request.signal);
    else{if(request.headers.get('x-lumina-delete')!=='confirm')return new Response(null,{status:403});if(Number(request.headers.get('content-length')||0)>8192)return new Response(null,{status:413});const text=await request.text();if(text.length>8192)return new Response(null,{status:413});const body=JSON.parse(text);
     if(suffix==='/delete')throw Object.assign(new Error('请在会话管理器中重新检查全部关联并确认。'),{status:409,code:'delete/suite-required'});
     else if(suffix==='/reorder'){
      if(body.kind==='session')result=await reorderSession(services,body.workspaceId,body.sessionId,body.beforeSessionId);
      else result=await reorderWorkspace(services,body.workspaceId,body.beforeWorkspaceId);
     }
     else if(suffix==='/ai-rename')result=await generateRenameCandidates(services,body,request.signal);
     else if(suffix==='/apply-rename')result=await applyRename(services,body);
     else{if(!SESSION_ID.test(body.sessionId||''))return new Response(null,{status:400});await services.workspaceRegistry.unarchiveSession(body.sessionId);result={restored:true};}
    }return Response.json({ok:true,...result},{headers:{'Cache-Control':'no-store'}});
   }catch(e){return Response.json({ok:false,code:e.code||'archive/error',message:e.message},{status:e.status||500,headers:{'Cache-Control':'no-store'}});}
  }}),'Lumina owner archive '+suffix);
 });

 ctx.inject(['webServer'], webCtx => {
  webCtx.effect(() => webCtx.get('webServer').register({
   kind:'prefix',path:ASSET_PREFIX.slice(0,-1),
   resource:staticResource(ASSET_PREFIX,new URL('../assets/',import.meta.url),files),
  }), 'lumina public presentation assets');


 });

 // Startup intro assets. Fixed names only; the browser never supplies a path.
 ctx.inject(['webServer'], webCtx => {
  webCtx.effect(() => webCtx.get('webServer').register({
   kind:'prefix',path:'/skin-assets/lumina-boot',
   resource:staticResource(BOOT_PREFIX,new URL('../assets/boot/',import.meta.url),new Map([...bootFiles].map(n=>[n,n.endsWith('.mp4')?'video/mp4':'image/webp']))),
  }), 'lumina intro public assets');
 });

 // The process claim is a mutation, so it uses the owner-only connection command
 // carrier; a plain asset GET never changes playback state.
 ctx.inject(['connection'], connectionCtx => {
  connectionCtx.effect(() => connectionCtx.get('connection').fetch.register({
   path:'/api/dsh/lumina-boot/claim',methods:['POST'],requestBody:'buffered',
   fetch:async request=>{
    if(request.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}});
    if(request.headers.get('x-lumina-boot')!=='claim'||request.headers.get('sec-fetch-site')==='cross-site')return new Response(null,{status:403});
    return Response.json({play:claimBoot()},{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }
  }), 'lumina intro process claim');
 });
}
