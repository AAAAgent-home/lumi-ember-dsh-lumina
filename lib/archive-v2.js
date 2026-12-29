import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
const idPattern=/^session-[a-f0-9-]{36}$/;
const fail=(code,message,status=409)=>Object.assign(new Error(message),{code,status});
export function visibleMessages(events){
 return events.flatMap(e=>{
  if(e.type&&!['user/message','assistant/message'].includes(e.type))return [];
  if(e.surfaceOp&&e.surfaceOp!=='append')return [];
  const d=e.data||{},m=d.message||d;
  if(!['user','assistant'].includes(m.role)||!Array.isArray(m.content))return [];
  const text=m.content.filter(c=>c.type==='text'&&typeof c.text==='string').map(c=>c.text).join('\n');
  const attachments=m.content.flatMap((c,index)=>c.type==='text'?[]:[{type:c.type,index}]);
  return text||attachments.length?[{seq:e.seq,role:m.role,text,attachments}]:[];
 });
}
// Reading a conversation is not a destructive act. The archived gate belongs to deletion only,
// so an archived conversation stays readable in place instead of forcing a restore first.
function assertReadable(services,id){
 if(!idPattern.test(id))throw fail('session/invalid-id','会话 ID 无效',400);
 if(!services.sessionPersistence)return fail('session/unavailable','当前宿主未提供会话读取服务',503);
}
export async function readConversation(services,id,offset=0,signal){
 assertReadable(services,id);
 if(!Number.isSafeInteger(offset)||offset<0)throw fail('request/offset','分页位置无效',400);
 const snapshot=await services.sessionPersistence.stat(id,{signal});
 if(!snapshot)return {sessionId:id,missing:true,archived:false,messages:[],offset,next:null,revision:null};
 const handle=await services.sessionPersistence.open(id,'read',{signal});
 try{
  const batch=await handle.read(offset,200,{signal}),events=batch.events||[];
  const revision=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return {sessionId:id,missing:false,archived:services.workspaceRegistry.archivedSessionIds.includes(id),messages:visibleMessages(events),offset,next:events.length===200?offset+200:null,revision};
 }finally{await handle.close();}
}
// Kept as the archived-only alias so existing callers keep their previous precondition.
export async function previewArchived(services,id,offset=0,signal){
 if(!services.workspaceRegistry.archivedSessionIds.includes(id))throw fail('session/not-archived','先归档会话，再打开删除管理页');
 return readConversation(services,id,offset,signal);
}
export async function queuePermanentDelete(services,body){
 const id=body?.sessionId;
 if(!idPattern.test(id||'')||body.confirm!==id)throw fail('request/confirmation','确认信息不匹配',400);
 if(!services.workspaceRegistry.archivedSessionIds.includes(id))throw fail('session/not-archived','只能删除已归档会话');
 if(services.sessions?.get(id)!==undefined)throw fail('session/live','会话仍在使用中，请先关闭该会话');
 const preview=await previewArchived(services,id);
 if(!body.reviewed||body.revision!==preview.revision)throw fail('session/review-required','会话已变化，请重新查看内容后确认');
 const dir=join(services.dshHome,'cache','lumina-maintenance');await mkdir(dir,{recursive:true});
 const snapshot=await services.sessionPersistence.stat(id);
 let logPath=null,logSha256=null;
 if(snapshot){
  const location=snapshot.location||services.sessionPersistence.locate?.(snapshot.header);logPath=location?.path;
  const rel=typeof logPath==='string'?relative(resolve(services.dshHome,'sessions'),resolve(logPath)):'..';
  if(!logPath||isAbsolute(rel)||rel.startsWith('..')||basename(dirname(logPath))!==id)throw fail('session/location-unavailable','宿主未提供安全的原始会话位置，已拒绝删除');
  logSha256=createHash('sha256').update(await readFile(logPath)).digest('hex');
 }
 const job={version:1,operation:'permanent-delete',id:randomUUID(),sessionId:id,revision:preview.revision,logPath,logSha256,createdAt:new Date().toISOString()};
 // A durable request only. Never edit live session files or live cache domains.
 await writeFile(join(dir,job.id+'.json'),JSON.stringify(job,null,2),{flag:'wx',mode:0o600});
 return {sessionId:id,deleted:false,queued:true,jobId:job.id,command:'python '+JSON.stringify(fileURLToPath(new URL('../tools/archive-maintenance.py',import.meta.url)))+' --home '+JSON.stringify(services.dshHome)+' --job '+job.id+' --confirm '+id,message:'已记录永久删除请求。请退出 DSH 后执行随包维护工具；执行前会再次验证归档状态与内容版本。'};
}
export async function readQueuedJobs(home){
 // Export kept narrow so the offline runner owns filesystem mutations.
 return JSON.parse(await readFile(join(home,'storages','workspace.json'),'utf8'));
}

export async function readConversationImage(services,id,seq,index,signal){
 assertReadable(services,id);
 if(!Number.isSafeInteger(seq)||seq<0||!Number.isSafeInteger(index)||index<0)throw fail('request/attachment','附件位置无效',400);
 if(!services.attachments?.readImage)throw fail('attachment/unavailable','当前宿主未提供图像附件读取服务',503);
 const handle=await services.sessionPersistence.open(id,'read',{signal});
 try{const batch=await handle.read(seq,1,{signal});const event=batch.events?.[0];
  if(event?.seq!==seq||!['user/message','assistant/message'].includes(event.type))throw fail('attachment/not-found','附件不属于该条消息',404);
  const m=event.data?.message||event.data,c=m?.content?.[index];
  if(c?.type!=='image'||!c.attachment)throw fail('attachment/not-found','该位置没有可读取的图像附件',404);
  signal?.throwIfAborted();const stored=await services.attachments.readImage(c.attachment);signal?.throwIfAborted();
  if(!['image/png','image/jpeg','image/webp','image/gif'].includes(stored.ref.mediaType))throw fail('attachment/type','不支持该图像格式',415);
  return new Response(stored.data,{headers:{'Content-Type':stored.ref.mediaType,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }finally{await handle.close();}
}
// Archived-only alias kept for the deletion review path.
export async function archivedImage(services,id,seq,index,signal){
 if(!services.workspaceRegistry.archivedSessionIds.includes(id))throw fail('session/not-archived','只能读取归档会话附件');
 return readConversationImage(services,id,seq,index,signal);
}
