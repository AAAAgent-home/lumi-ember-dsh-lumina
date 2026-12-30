// Only the Desktop owner's package manager can change the running profile.
// The renderer never supplies a repository, executable, URL, path or install spec.
import { SUITE_VERSION, DSH_HOSTS } from './model.js';

export const REPO = 'AAAAgent-home/lumi-ember-dsh-lumina';
export const BUNDLE = '@lumi-ember/dsh-lumina';
const API = 'https://api.github.com/repos/' + REPO;
const SHA = /^[a-f0-9]{40}$/;
const NUMBER = '(0|[1-9][0-9]{0,8})';
const SEMVER = new RegExp('^'+NUMBER+'\\.'+NUMBER+'\\.'+NUMBER+'(?:-(alpha|beta|rc)(?:\\.'+NUMBER+')?)?$');
const fail = message => Object.assign(new Error(message), {update:true});
const safe = e => e?.update ? e.message : '连接 GitHub 失败，请检查网络后重试。';
const hour = 3600000;

export function parseVersion(input) {
  const m = typeof input==='string' && SEMVER.exec(input);
  return m ? [+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),m[5]===undefined?-1:+m[5]] : null;
}
export function compareVersions(a,b) {
  const x=parseVersion(a), y=parseVersion(b);
  if(!x||!y) throw fail('无效版本号。');
  for(let i=0;i<x.length;i++) if(x[i]!==y[i])return x[i]-y[i];
  return 0;
}
export function candidates(releases, current) {
  if(!Array.isArray(releases)) throw fail('GitHub 发布列表格式异常。');
  const stable=parseVersion(current)?.[3]===3;
  return releases.flatMap(r=>{
    if(!r || r.draft!==false || typeof r.prerelease!=='boolean' || !r.tag_name?.startsWith?.('v'))return [];
    const version=r.tag_name.slice(1), parsed=parseVersion(version);
    if(!parsed || parsed[3]===0 || (stable && (r.prerelease||parsed[3]<3)) || compareVersions(version,current)<=0)return [];
    if(!r.published_at || !Array.isArray(r.assets) || !r.assets.some(a=>
      a?.name==='Lumina-DSH-'+version+'-Windows.zip' && a.state==='uploaded' && a.size>0 && /^sha256:[a-f0-9]{64}$/.test(a.digest)))return [];
    return [{version,tag:r.tag_name}];
  }).sort((a,b)=>compareVersions(b.version,a.version));
}
async function github(path,signal) {
  const r=await fetch(API+path,{method:'GET',headers:{accept:'application/vnd.github+json',
    'user-agent':'Lumina-DSH-Desktop','x-github-api-version':'2022-11-28'},
    credentials:'omit',redirect:'error',signal});
  if(!r.ok)throw fail([403,429].includes(r.status)?'GitHub 暂时限制查询，请稍后再试。':'GitHub 请求未成功（'+r.status+'）。');
  const chunks=[];let size=0;
  for await (const chunk of r.body) {
    if((size+=chunk.length)>1024*1024)throw fail('发布信息过大，已停止。');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const compatible = (m,host) => m?.name===BUNDLE && DSH_HOSTS.includes(host) &&
  [host,DSH_HOSTS.join(' || ')].includes(m.engines?.dsh) &&
  m.peerDependencies?.['@deepseek-ai/dsh']===m.engines.dsh && m.dsh?.bundle?.patch==='./cordis.patch.yml' &&
  !['dependencies','optionalDependencies','bundledDependencies','bundleDependencies'].some(k=>Object.keys(m[k]??{}).length) &&
  !['preinstall','install','postinstall','prepack','prepare','postpack','pnpm:devPreinstall'].some(k=>Object.hasOwn(m.scripts??{},k));
export async function discover(current, get=github, signal=AbortSignal.timeout(30000), host=DSH_HOSTS[0]) {
  const rows=candidates(await get('/releases?per_page=30',signal),current);
  for(const {version,tag} of rows.slice(0,4)){
    const ref=await get('/git/ref/tags/'+tag,signal);
    if(ref?.ref!=='refs/tags/'+tag)throw fail('发布标签不匹配，已停止。');
    let object=ref.object;
    if(object?.type==='tag' && SHA.test(object.sha)){
      const annotated=await get('/git/tags/'+object.sha,signal);
      if(annotated?.tag!==tag||annotated.sha!==object.sha)throw fail('发布标签校验失败。');
      object=annotated.object;
    }
    if(object?.type!=='commit'||!SHA.test(object.sha))throw fail('发布未指向有效提交。');
    const commit=object.sha;
    const file=await get('/contents/package.json?ref='+commit,signal);
    if(file?.type!=='file'||file.encoding!=='base64'||file.path!=='package.json'||typeof file.content!=='string'||file.content.length>98304)throw fail('无法验证版本清单。');
    const manifest=JSON.parse(Buffer.from(file.content,'base64').toString('utf8'));
    if(manifest.name!==BUNDLE||manifest.version!==version)throw fail('版本清单和发布标签不一致。');
    if(compatible(manifest,host))return {version,commit};
  }
  if(rows.length)throw fail('较新的发布暂不适用于此版 DSH，或需要手动检查安装要求。');
  return null;
}

export function ownGit(spec) {
  if(typeof spec!=='string')return false;
  return ['github:'+REPO+'#','git+https://github.com/'+REPO+'.git#','https://github.com/'+REPO+'.git#']
    .some(p=>spec.startsWith(p)&&SHA.test(spec.slice(p.length)));
}
export async function idleProblem(ctx) {
  try {
    const sessions=ctx.get('sessions'), agents=ctx.get('agents');
    for(const {id} of sessions.list()){
      const agent=agents.get(id);
      if(!id || (sessions.isLive && sessions.isLive(id)!==false) || (agent && (agent.status!=='idle' ||
         agent.inbox?.nextStep?.length!==0 || agent.inbox?.nextTurn?.length!==0)))return '有正在运行或等待处理的任务，请稍后再试。';
      const active=await ctx.waterfall('workspace/session-activity',{sessionId:id},()=>Promise.resolve([]));
      if(!Array.isArray(active)||active.length)return '有任务正在执行，暂缓更新。';
    }
    return '';
  } catch {return '无法确认任务状态，暂缓更新。';}
}

// One coordinator per loaded owner. HMR can dispose this plugin while the DSH
// manager is finishing the install. Do not cancel its built-in restore step.
export function createUpdater(ctx, {current=SUITE_VERSION, lookup, mode, busy, idle=idleProblem, now=Date.now, reserve=async()=>true}){
  let candidate=null, checkedAt=0, message='', disposed=false, checking=null;
  let installing=false, restart=false, pending=false, timer;
  const host=()=>ctx.get('pluginPackages')?.packageOf('@deepseek-ai/dsh',ctx.baseUrl || import.meta.url)?.version;
  const desktop=()=>ctx.profileContext?.name==='desktop' && DSH_HOSTS.includes(host());
  lookup ??= version=>discover(version,github,undefined,host());
  async function origin(){
    try{
      if(!desktop())return 'unsupported';
      const manager=ctx.get('pluginManager');
      const [r]=await manager.listBundles({names:[BUNDLE]});
      if(r?.name!==BUNDLE||!r.installed||r.official||r.availability!=='profile'||!r.enabled||r.readOnlyReason||r.version!==current)return 'unavailable';
      return r.update==='git' && ownGit(r.source)?'github':'local';
    }catch{return 'unavailable';}
  }
  async function status(){
    const source=await origin();
    return {current,source,checkedAt,checking:!!checking,installing,restart,message,
      candidate:restart?null:candidate,pending};
  }
  async function scan(){
    if(!checking){
      checking=(async()=>{
        try {
          if(disposed||!desktop())throw fail('请在受支持的 DSH Desktop 中检查更新。');
          candidate=await lookup(current);
          checkedAt=now();
          message=candidate?'有可用的兼容版本。':'已是当前通道的最新兼容版本。';
          pending=false;
        }catch(e){candidate=null;pending=false;message=safe(e);}
      })().finally(()=>{checking=null;});
    }
    return checking;
  }
  async function check(){
    if(!installing&&!restart)await scan();
    return status();
  }
  async function install(request,automatic=false){
    if(disposed||restart||installing||checking)return status();
    if(!candidate||candidate.version!==request?.version||candidate.commit!==request?.commit){
      message='版本已变化，请重新检查后确认。';return status();
    }
    installing=true;
    const target=candidate;
    try{
      if(await origin()!=='github')throw fail('当前来源无法原地更新，请先使用官方 GitHub 固定提交安装。');
      const latest=await lookup(current);
      if(!latest||latest.version!==target.version||latest.commit!==target.commit||
         !SHA.test(latest.commit)||compareVersions(latest.version,current)<=0){
        candidate=null;throw fail('发布目标已变化，请重新检查。');
      }
      const reason=busy() || await idle(ctx);
      if(reason){pending=automatic;throw fail(reason);}
      if(disposed || (automatic && await mode()!=='auto'))throw fail('自动更新已暂停。');
      if(await origin()!=='github')throw fail('插件来源刚刚变更，请重启后重查。');
      if(disposed||busy())throw fail('有窗口或操作尚未结束，已暂停。');
      // An HMR rollback can reload this same plugin immediately. Keep the
      // cooldown in the profile, not only in this module's process state.
      if(automatic && !await reserve(target.commit,now()))throw fail('此版本近期尝试过自动更新，请在插件页核对版本或手动重试。');
      if(disposed||busy())throw fail('更新已暂停，请重新检查。');
      pending=false;
      const response=await ctx.get('pluginManager').updateBundle(BUNDLE,target.version,{
        spec:'git+https://github.com/'+REPO+'.git#'+target.commit
      });
      const result=response?.result;
      if(response?.step!=='install'||response.from!==current||response.to!==target.version||
          !['applied','restart-required'].includes(result?.application)||result.version!==target.version){
        if(response?.restore)throw fail(['applied','restart-required'].includes(response.restore.application)
          ?'更新失败，DSH 已重新安装旧版。请重启核对。':'恢复未完成，请在插件页检查版本并从原提交重新安装。');
        throw fail('DSH 未确认更新成功。请核对网络和插件页中的当前版本。');
      }
      restart=true;
      message='已安装 '+target.version+'。保存草稿后重启 DSH，核对当前版本。';
    }catch(e){message=e?.update?e.message:'更新未完成，请在插件页核对版本和网络。';}
    finally{installing=false;}
    return status();
  }
  async function tick(){
    if(disposed||restart||installing||checking)return;
    const choice=await mode();
    if(disposed||choice==='off'||await origin()!=='github')return;
    if(!checkedAt||now()-checkedAt>=12*hour)await scan();
    if(disposed||!candidate||choice!=='auto')return;
    const reason=busy()||await idle(ctx);
    if(reason){message=reason;pending=true;return;}
    await install(candidate,true);
  }
  function start(){
    if(ctx.profileContext?.name!=='desktop')return;
    const run=async()=>{
      try{await tick();}catch{message='自动检查未完成，请稍后重试。';}
      finally{if(!disposed&&!restart){timer=setTimeout(run,pending?10*60000:12*hour);timer.unref?.();}}
    };
    timer=setTimeout(run,60000);timer.unref?.();
  }
  return {status,check,install,tick,start,isInstalling:()=>installing,dispose(){disposed=true;clearTimeout(timer);}};
}

// Store consent separately from presets and classification. Changing a preset
// must never enable automatic installation.
export function updateService(ctx,busy){
  let domain;
  const parse=value=>{
    if(!value || !['off','check','auto'].includes(value.mode) ||
        !Number.isSafeInteger(value.revision)||value.revision<0)throw fail('无法读取更新偏好。');
    return value;
  };
  const open=()=>domain??=ctx.get('storageDomain').open({
    name:'lumina_updates',version:1,tables:{},
    global:{initial:{mode:'check',revision:0},schema:{parse}}
  }).catch(()=>{domain=null;throw fail('更新偏好暂时不可用。');});
  const read=async()=>parse((await open()).global.get());
  let saving=false;
  const reserve=async(commit,time)=>{
    if(saving)return false;
    saving=true;
    try{
      const state=await read();
      if(state.mode!=='auto'||(state.attempt?.commit===commit&&time-state.attempt.time<12*hour))return false;
      await (await open()).global.set({...state,attempt:{commit,time}});
      return true;
    }finally{saving=false;}
  };
  const engine=createUpdater(ctx,{mode:async()=>(await read()).mode,busy,reserve});
  async function operation(action,args={}){
    if(action==='set'){
      if(saving||engine.isInstalling())throw fail('操作尚未完成，请稍后重试。');
      saving=true;
      try{
        const prior=await read();
        if(args.revision!==prior.revision)throw fail('偏好已变化，请重新打开设置。');
        if(!['off','check','auto'].includes(args.mode))throw fail('未知更新模式。');
        if(args.mode==='auto' && (args.confirmed!==true||(await engine.status()).source!=='github'))throw fail('自动安装需要确认并使用 GitHub 固定提交。');
        await (await open()).global.set({...prior,mode:args.mode,revision:prior.revision+1});
      }finally{saving=false;}
    }else if(action==='check')await engine.check();
    else if(action==='install'){
      if(saving||args.confirmed!==true)throw fail('请先确认目标版本。');
      await engine.install({version:args.version,commit:args.commit});
    }else if(action!=='status')throw fail('未知更新操作。');
    const {mode,revision}=await read();
    return {...await engine.status(),mode,revision};
  }
  return {
    start:engine.start,isInstalling:engine.isInstalling,
    call:async args=>{
      try{return await operation(args.action,args);}
      catch(e){throw Object.assign(new Error(e?.update?e.message:'无法完成此次检查，请重新打开设置核对版本。'),{status:409,code:'updates/review'});}
    },
    async dispose(){engine.dispose();if(domain)await (await domain).close();}
  };
}
