// DSH Owner 专用。所有操作只修改流眄 storageDomain 中的元数据，不写会话、项目或目录。
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {applySection} from './classify.js';

const failure = (message, code='invalid', status=400) =>
  Object.assign(new Error(message), {status,code:'classify/'+code});
const stale = () => failure('分类或会话归属已有变化，请刷新后重新操作。','conflict',409);
const invalidMeta = () => failure('分类记录格式异常，已保留原记录并停止写入。','format',409);
const check = signal => {
  if (signal?.aborted) throw failure('分类请求已取消。','cancelled',409);
};
const plain = object => object !== null && typeof object === 'object' &&
  [Object.prototype,null].includes(Object.getPrototypeOf(object));
const fields = (object, allowed) => plain(object) && Reflect.ownKeys(object).every(k=>allowed.includes(k));
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(id)
  && !['.','..','constructor','prototype','__proto__'].includes(id);
const unique = a => [...new Set(a)];
const clean = value => typeof value === 'string' && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(value)
  ? value.trim().normalize('NFC') : '';
const validLabel = value => !!value && [...value].length <= 64;
function label(value, kind) {
  const name=clean(value);
  if (!validLabel(name)) throw failure(kind+'请填写 1 到 64 个字符，请勿包含换行或控制符。');
  return name;
}
const commands = {
  create:['name'], rename:['id','name'], remove:['id'], reorder:['id','index'],
  collapse:['id','collapsed'], workspaceCollapse:['id','collapsed'],
  assign:['ids','sectionId'], tags:['ids','tags','mode'],
};

// 只保留各操作允许的字段。不要把 renderer 发送的行对象、目录、归属或兼容标志透传到 storageDomain。
function parse(args) {
  if (!plain(args) || typeof args.op !== 'string' || !Object.hasOwn(commands,args.op) ||
      !fields(args,['op',...commands[args.op]])) throw failure('无法识别分类操作或参数。');
  const {op}=args, request={op};
  if (commands[op].includes('id')) {
    if (!validId(args.id)) throw failure('目标 ID 无效。');
    request.id=args.id;
  }
  if (op==='create' || op==='rename') request.name=label(args.name,'分区名');
  if (op==='reorder') {
    if (!Number.isSafeInteger(args.index) || args.index<0) throw failure('分区位置无效。');
    request.index=args.index;
  }
  if (op==='collapse' || op==='workspaceCollapse') {
    if (typeof args.collapsed!=='boolean') throw failure('折叠状态无效。');
    request.collapsed=args.collapsed;
  }
  if (op==='assign' || op==='tags') {
    if (!Array.isArray(args.ids) || !args.ids.length || !Array.from(args.ids).every(validId)) {
      throw failure('请选择有效的会话。');
    }
    request.ids=unique(args.ids);
  }
  if (op==='assign') {
    if (args.sectionId!==null && args.sectionId!=='' && !validId(args.sectionId)) throw failure('目标分区无效。');
    request.sectionId=args.sectionId || null;
  }
  if (op==='tags') {
    request.mode=Object.hasOwn(args,'mode') ? args.mode : request.ids.length>1?'add':'replace';
    if (!['add','remove','replace'].includes(request.mode) || !Array.isArray(args.tags)) throw failure('标签操作无效。');
    request.tags=unique(Array.from(args.tags,t=>label(t,'标签')));
    if (!request.tags.length && request.mode!=='replace') throw failure('请先填写要添加或移除的标签。');
  }
  return request;
}

function validate(meta) {
  if (!fields(meta,['sections','sessions','collapsed']) || !Array.isArray(meta.sections) ||
      !plain(meta.sessions) || !Array.isArray(meta.collapsed) || !Array.from(meta.collapsed).every(validId)) throw invalidMeta();
  const names=new Set(), sections=new Map();
  for (const row of meta.sections) {
    const name=clean(row?.name);
    if (!fields(row,['id','name','collapsed']) || !validId(row.id) || !validLabel(name) ||
        sections.has(row.id) || names.has(name) || typeof row.collapsed!=='boolean') throw invalidMeta();
    names.add(name);
    sections.set(row.id,row);
  }
  for (const [id,row] of Object.entries(meta.sessions)) {
    if (!validId(id) || !fields(row,['tags','sectionId']) || !Array.isArray(row.tags) ||
        Array.from(row.tags).some(t=>!validLabel(clean(t))) ||
        (row.sectionId!=null && !sections.has(row.sectionId))) throw invalidMeta();
  }
  return sections;
}

function workspace(ctx,id) {
  const registry=ctx.get('workspaceRegistry');
  if (!registry?.list || !registry.list().some(w=>w.id===id)) throw failure('该项目已不存在，请刷新项目列表。','workspace-missing',409);
}

// sourceFor 走宿主只读会话查询。打开、运行中和已归档的会话都可以修改本地分类，不会触发停止或恢复。
async function owners(ids, sourceFor, signal) {
  const result=new Map();
  for (let i=0;i<ids.length;i+=4) {
    check(signal);
    await Promise.all(ids.slice(i,i+4).map(async id=>{
      let row;
      try { row=await sourceFor(id,signal); }
      catch { check(signal); throw failure('无法核对会话，请刷新后再试。','read-failed',409); }
      if (!row || row.missing) throw failure('所选会话已不存在，请刷新后再试。','missing',409);
      if (row.id!==id || row.readFailed) throw failure('无法读取所选会话，未修改本批分类。','read-failed',409);
      result.set(id,[row.projectId ?? null,row.workingDirectory ?? null,row.archived, row.createdAt]);
    }));
  }
  check(signal);
  return result;
}

const session = (meta,id) => Object.hasOwn(meta.sessions,id) ? meta.sessions[id] : {sectionId:null,tags:[]};
const members = (meta,id) => Object.keys(meta.sessions).filter(key=>meta.sessions[key].sectionId===id).sort();
function save(meta,id,sectionId,tags,changed) {
  const current=session(meta,id);
  if ((current.sectionId??null)===sectionId && isDeepStrictEqual(current.tags,tags)) return;
  if (sectionId===null && !tags.length) delete meta.sessions[id];
  else meta.sessions[id]={sectionId,tags};
  changed.push(id);
}

function apply(meta, before, request) {
  const {op,id,ids,name,sectionId,collapsed,index,tags,mode}=request, changed=[];
  const now=validate(meta), target=now.get(id);
  const previous=before.sections.find(s=>s.id===id);
  if (op==='workspaceCollapse') {
    const folds=new Set(meta.collapsed);
    if (collapsed) folds.add(id); else folds.delete(id);
    meta.collapsed=[...folds];
  } else if (op==='assign' || op==='tags') {
    if (sectionId && !now.has(sectionId)) throw stale();
    for (const key of ids) {
      const old=session(before,key), current=session(meta,key);
      if (op==='assign') {
        if ((old.sectionId??null)!==(current.sectionId??null) && (current.sectionId??null)!==sectionId) throw stale();
        save(meta,key,applySection({id:key},sectionId).section,current.tags,changed);
      } else {
        let next;
        if (mode==='replace') {
          if (!isDeepStrictEqual(old.tags,current.tags) && !isDeepStrictEqual(current.tags,tags)) throw stale();
          next=tags;
        } else if (mode==='add') next=unique([...current.tags,...tags]);
        else {
          const remove=new Set(tags);
          next=current.tags.filter(t=>!remove.has(t));
        }
        save(meta,key,current.sectionId??null,next,changed);
      }
    }
  } else {
    if (op!=='create' && (!previous || !target)) throw stale();
    if (name && meta.sections.some(s=>s.id!==id && clean(s.name)===name)) throw failure('已有同名分区。','duplicate',409);
    if (op==='create') meta.sections.push({id,name,collapsed:false});
    if (op==='rename') {
      if (previous.name!==target.name && target.name!==name) throw stale();
      target.name=name;
    }
    if (op==='collapse') target.collapsed=collapsed;
    if (op==='reorder') {
      if (!isDeepStrictEqual(before.sections.map(s=>s.id),meta.sections.map(s=>s.id))) throw stale();
      if (index>=meta.sections.length) throw failure('分区位置超出列表范围。');
      meta.sections.splice(meta.sections.indexOf(target),1);
      meta.sections.splice(index,0,target);
    }
    if (op==='remove') {
      const keys=members(meta,id);
      if (previous.name!==target.name || !isDeepStrictEqual(members(before,id),keys)) throw stale();
      for (const key of keys) save(meta,key,null,meta.sessions[key].tags,changed);
      meta.sections.splice(meta.sections.indexOf(target),1);
    }
  }
  return changed;
}

export function createDshClassification(ctx,{getMeta,updateMeta,sourceFor}) {
  async function classify(args,signal) {
    const req=parse(args);
    check(signal);
    const before=await getMeta();
    const sections=validate(before);
    if (req.op==='create') req.id='section-'+randomUUID();
    if (req.op==='workspaceCollapse') workspace(ctx,req.id);
    if (req.sectionId && !sections.has(req.sectionId)) throw stale();
    const original=req.ids && await owners(req.ids,sourceFor,signal);
    check(signal);
    let changedIds, expected;
    // updateMeta 由同一 owner 串行执行。只在最新副本上更新目标字段，禁止将排队前的整份元数据写回。
    const saved=await updateMeta(async meta=>{
      check(signal);
      if (req.op==='workspaceCollapse') workspace(ctx,req.id);
      if (req.ids && !isDeepStrictEqual(original,await owners(req.ids,sourceFor,signal))) throw stale();
      changedIds=apply(meta,before,req);
      validate(meta);
      check(signal);
      expected=structuredClone(meta);
      return meta;
    });
    if (!expected || !isDeepStrictEqual(expected,saved)) throw failure('无法确认分类保存结果，请刷新后核对。','unverified',503);
    return {op:req.op,id:req.id??req.sectionId??null,changedIds,sections:saved.sections,collapsed:saved.collapsed};
  }
  return {classify};
}
