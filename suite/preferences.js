// Only the DSH owner writes. The live settings and classification revisions are
// independent, so another window folding a project cannot invalidate the editor.
import {createRegistry,MODULE_DEFINITIONS} from './registry.js';
import {MODULE_IDS,SUITE_VERSION} from './model.js';
import {applyPreset,copyCustom,currentPresetState,deleteCustom,listPresets,renameCustom,saveCustomPreset,updateCustom} from './presets.js';

const motionModes=['auto','reduced','off'];
const problem=(message,code='settings/invalid',status=400)=>Object.assign(new Error(message),{code,status});
const record=value=>value!=null&&typeof value==='object'&&!Array.isArray(value);
const count=value=>Number.isSafeInteger(value)&&value>=0;
// The release stamp is not the storage format. Only these reviewed writers
// used the same v1 shape. Never infer compatibility from a version prefix.
const v1Writers=['0.0.1-alpha','0.0.1-alpha.1','0.0.1-beta','0.0.1-beta.1','0.0.1-beta.2','0.0.1-beta.3','0.0.1-beta.4'];
const ownStamp=v1Writers.indexOf(SUITE_VERSION);
const readableWriters=new Set([SUITE_VERSION,...v1Writers.slice(0,ownStamp<0?v1Writers.length:ownStamp)]);
const switches=value=>record(value)&&Object.keys(value).length===MODULE_IDS.length&&
  MODULE_IDS.every(id=>Object.hasOwn(value,id)&&typeof value[id]==='boolean');
const validText=value=>typeof value==='string'&&value.trim()!==''&&!/[\0-\x1f\x7f]/.test(value);
const validName=name=>validText(name)&&[...name].length<=60;
function validate(value) {
  const {registry:r,meta:m}=value||{};
  if(value?.format!==1||!count(value?.revision)||!count(value?.metaRevision)||!motionModes.includes(value?.motion)||
     !readableWriters.has(r?.suiteVersion)||!switches(r?.switches)||!switches(r?.baseline)||
     !Array.isArray(r?.presets)||r.presets.some(p=>!validName(p?.name)||!/^custom-[1-9]\d*$/.test(p?.id)||!switches(p?.switches))||
     new Set(r.presets.map(p=>p.id)).size!==r.presets.length||
     !record(m?.sessions)||!Array.isArray(m?.sections)||!Array.isArray(m?.collapsed)||!m.collapsed.every(validText)||
     m.sections.some(s=>!validText(s?.id)||!validText(s?.name)||typeof s?.collapsed!=='boolean')||
     Object.keys(m.sessions).some(id=>!validText(id)||['__proto__','prototype','constructor'].includes(id))||
     Object.values(m.sessions).some(row=>!record(row)||row.sectionId!=null&&!validText(row.sectionId)||!Array.isArray(row.tags)||!row.tags.every(validText))){
    throw problem('流眄的设置或分类格式无效，已保留原记录并停止写入。','settings/format',409);
  }
  // Opening a domain never writes. A new stamp reaches disk only alongside
  // the next successful user edit, including classification-only changes.
  return r.suiteVersion===SUITE_VERSION?value:{...value,registry:{...r,suiteVersion:SUITE_VERSION}};
}
export function initialState(){
  const r=createRegistry();applyPreset(r,'full');
  return {format:1,revision:0,metaRevision:0,registry:r.serialize(),motion:'auto',meta:{sections:[],sessions:{},collapsed:[]}};
}
function registryFor(state){
  const registry=createRegistry();
  registry.restore(state.registry);
  return registry;
}
export function describe(state){
  const registry=registryFor(state);
  return {revision:state.revision,metaRevision:state.metaRevision,modules:registry.all(),definitions:MODULE_DEFINITIONS,
    presets:listPresets(registry),active:currentPresetState(registry),motion:state.motion};
}
export function editSettings(state,args){
  if(!record(args)||args.revision!==state.revision)throw problem('设置已在另一处更新，请核对后再试。','settings/conflict',409);
  const registry=registryFor(state);
  const {op,id,value}=args;
  // Respect the previous version's per-client skin switch on its first explicit migration.
  if(state.revision===0&&args.legacyAppearance===false)registry.set('appearance',false);
  if(['apply','copy','rename','update','delete'].includes(op)){
    const p=listPresets(registry).find(p=>p.id===id);
    if(!p)throw problem('找不到该预设');
    if(p.builtin&&['rename','update','delete'].includes(op))throw problem('内置预设为只读，可先复制为自定义预设。');
  }
  const name=typeof args.name==='string'?args.name.trim():'';
  if(['save','copy','rename'].includes(op)){
    if(!validName(name))throw problem('请填写 1 到 60 个字符的预设名。');
    if(listPresets(registry).some(p=>p.name===name&&(op!=='rename'||p.id!==id)))throw problem('已有同名预设。');
  }
  let motion=state.motion;
  switch(op){
    case 'motion':
      if(!motionModes.includes(value))throw problem('请选择有效的动效偏好。');
      motion=value;break;
    case 'set':
      if(!MODULE_IDS.includes(id)||typeof value!=='boolean')throw problem('开关值无效。');
      registry.set(id,value);break;
    case 'apply':applyPreset(registry,id);break;
    case 'save':saveCustomPreset(registry,name);break;
    case 'copy':copyCustom(registry,id,name);break;
    case 'rename':renameCustom(registry,id,name);break;
    case 'update':updateCustom(registry,id);break;
    case 'delete':deleteCustom(registry,id);break;
    default:throw problem('无法识别的设置操作。');
  }
  return {...state,revision:state.revision+1,motion,registry:registry.serialize()};
}

export function createPreferences(ctx) {
  let domain,closed=false,tail=Promise.resolve();
  const open=async()=>{
    if(closed)throw problem('设置服务已卸载。','settings/closed',503);
    // DSH 0.4 uses schema.parse on open. Check the same contract before each write.
    if(!domain)domain=ctx.get('storageDomain').open({name:'lumina_suite',version:1,tables:{},
      global:{initial:initialState(),schema:{parse:validate}}}).catch(error=>{
        domain=null;
        throw problem('无法读取流眄设置，原记录已保留。'+String(error.message).slice(0,180),'settings/read',503);
      });
    return domain;
  };
  const read=async()=> (await open()).global.get();
  async function enqueue(transform,project){
    const result=tail.then(async()=>{
      const handle=await open();
      // Check before a transform can replace a foreign registry with defaults.
      const current=validate(handle.global.get());
      const next=validate(await transform(current));
      if(closed)throw problem('设置服务已卸载。','settings/closed',503);
      await handle.global.set(next);
      return project(next);
    });
    tail=result.catch(()=>{});
    return result;
  }
  return {
    async settings(){return describe(await read());},
    async revisions(){const {revision,metaRevision}=await read();return {revision,metaRevision};},
    async enabled(id){return (await read()).registry.switches[id]===true;},
    changeSettings:args=>enqueue(current=>editSettings(current,args),describe),
    async getMeta(){return structuredClone((await read()).meta);},
    updateMeta:fn=>enqueue(async current=>({...current,meta:await fn(structuredClone(current.meta)),metaRevision:current.metaRevision+1}),
      state=>structuredClone(state.meta)),
    async close(){closed=true;await tail;if(domain)await (await domain).close();},
  };
}
