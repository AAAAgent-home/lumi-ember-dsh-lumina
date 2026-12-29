// DSH-managed linked checkout inventory. Never trust a client path, session
// list or clean flag. The owner route consumes a separate, short-lived
// confirmation for this exact plan and requires userClosedTools === true.
import {realpath} from 'node:fs/promises';
import {isAbsolute,resolve} from 'node:path';
import {atOrBelow,hash,readWorktrees,sameDirectory,statOrNull} from './git-commands.js';
import {branchValid,checkedDirectory,inspectCheckout,localPath,removeCheckout,treeKey} from './dsh-trees-inspect.js';

const validId=id=>typeof id==='string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,159}$/.test(id);
const identity=path=>'tree-'+hash(treeKey(path)).slice(0,32);
const failure=message=>Object.assign(Error(message),{status:409,code:'trees/unavailable'});
const warn=(all,text)=>{if(!all.includes(text))all.push(text);};
function service(ctx,key) {
  try{return ctx.get(key);}catch{return null;}
}
function configOf(worktrees) {
  try {
    const config=worktrees?.config, retain=config?.retainOnArchive?.get?.();
    const pool=config?.directory;
    const known=typeof pool==='string'&&pool&&!isAbsolute(pool)&&pool.split(/[\\/]/).every(p=>p&&p!=='.'&&p!=='..'&&!p.includes(':'));
    return {retain:typeof retain==='boolean'?retain:null,pool:known?pool:null};
  }catch{return {retain:null,pool:null};}
}
async function currentDirectory(path) {
  if(!localPath(path))throw failure('会话工作目录无法确认。');
  return await realpath(path);
}
function activityUnknown(row) {return typeof row.archived!=='boolean'||typeof row.running!=='boolean';}
function addRecord(map,path,session,data,kind) {
  const key=treeKey(path);
  if(!map.has(key))map.set(key,{directory:path,records:[]});
  map.get(key).records.push({id:session.id,kind,data});
}
function blocked(id,message,tree=null) {
  return {id,status:'blocked',canClean:false,message,tree,directory:tree?.directory,branch:tree?.branch};
}
function normalizeRow(session,using,owner) {
  return {id:session.id,title:session.title||session.id,archived:session.archived??null,running:session.running??null,using,owner};
}

export function createDshTrees(ctx,{sourceFor,list:listSessions,inspection}) {
  const reviewed=new WeakMap();
  const directory=service(ctx,'workingDirectory');
  let deleting=null, openings=0;
  // Participate in the documented DSH access waterfall. Its scope is the
  // current plugin only. During the short final recheck no session may
  // switch into this checkout, including through a directory alias.
  const guarded=typeof ctx.on==='function'&&typeof directory?.get==='function';
  if(guarded)ctx.on('working-directory/access',async({agent,path,host},next)=>{
    openings++;
    try {
      if(deleting && !host) {
        const current=directory.get(agent.session);
        if(!localPath(current))throw failure('正在核实工作树，暂时无法切换未知的工作目录。');
        const target=path==null?current:resolve(current,path);
        let canonical;
        try{canonical=await realpath(target);}catch{throw failure('正在核实工作树，目标工作目录无法确认。');}
        if(deleting && atOrBelow(deleting,canonical))throw failure('该工作树正在清理，请稍后重新核对目录。');
      }
      return await next();
    }finally{openings--;}
  });

  async function collect(signal) {
    signal?.throwIfAborted();
    const records=new Map(),rows=new Map(),ids=new Set(),warnings=[],roots=[],lookup=new Map();
    const worktrees=service(ctx,'worktrees'),registry=service(ctx,'workspaceRegistry');
    const config=configOf(worktrees),query=service(ctx,'sessionQuery'),persistence=service(ctx,'sessionPersistence');
    const sessions=service(ctx,'sessions');
    let unknown=false;
    const unresolved=msg=>{unknown=true;warn(warnings,msg);};
    if(!worktrees?.cleanupOf||!worktrees?.create||!config.pool||config.retain===null)unresolved('DSH 工作树服务或保留配置无法核实，已禁止清理。');
    if(!guarded)unresolved('无法锁定工作目录切换，已禁止清理。');
    if(config.retain===false)warn(warnings,'当前宿主未启用归档保留。插件不会更改共享设置。');
    if(!registry?.list||!query?.observeSession||!persistence?.list||!sessions?.list||!sourceFor||!listSessions) {
      throw failure('缺少工作区、会话查询或持久化服务，无法列出完整关联。');
    }
    let inspectionView;
    try {
      if(inspection){
        inspectionView=await inspection(signal);
        for(const id of inspectionView.ids)ids.add(id);
        if(inspectionView.partial)unresolved('部分会话状态不完整。');
      }else{
        let offset=0;
        do {
          const page=await listSessions({view:'all',limit:1000,offset},signal);
          for(const row of page.sessions)ids.add(row.id);
          if(page.coverage?.failed || page.coverage?.partial)unresolved('部分会话状态不完整。');
          if(page.next==null)break;
          if(!Number.isSafeInteger(page.next)||page.next<=offset)throw failure('会话清单分页异常。');
          offset=page.next;
        }while(true);
      }
      // The manager can intentionally omit side conversations and subagents.
      // They can still hold a checkout. The raw Host census is required.
      for(const snapshot of await persistence.list({signal}))ids.add(snapshot.header?.id);
      for(const live of sessions.list())ids.add(live.id);
      for(const ws of registry.list()) {
        for(const id of ws.sessionIds||[])ids.add(id);
        const path=ws.defaultEnvironmentId ? registry.environments.mainDirectory(ws.defaultEnvironmentId) : ws.path;
        if(localPath(path)) {
          try{roots.push(await checkedDirectory(path));}catch{warn(warnings,'部分项目根目录不可达，相关项不允许清理。');}
        }
      }
      for(const id of registry.archivedSessionIds||[])ids.add(id);
    }catch(e){signal?.throwIfAborted();unresolved('无法完整枚举当前 Host 的会话和项目。');}
    async function canonical(path) {
      if(!lookup.has(path))lookup.set(path,currentDirectory(path));
      return await lookup.get(path);
    }
    const queue=[...ids].sort();
    let cursor=0;
    async function inspectSession(id) {
      if(!validId(id))throw failure('会话标识异常。');
      let source,session;
      const lease=await query.observeSession(id,{signal,projectionMode:'none'});
      try {
        if(lease.header?.id!==id||!Array.isArray(lease.events)||!Number.isSafeInteger(lease.inheritedEventCount))throw failure('会话快照不匹配。');
        source=inspectionView?await inspectionView.read(id,lease):await sourceFor(id,signal);
        if(source?.id!==id||source.missing||source.readFailed)throw failure('会话状态无法核验。');
        session={id,title:source.title,archived:source.archived,running:source.running,cwd:null,
          remote:!!source.workingDirectoryHost,records:[]};
        for(const event of lease.events) {
          if(!['plugin:worktree/created','plugin:worktree/entered'].includes(event.type))continue;
          const data=event.data;
          if(event.ignorable!==true||!localPath(data?.path)||!localPath(data?.repositoryRoot)||!Number.isSafeInteger(event.seq)) {
            unresolved('存在无效的 DSH 工作树记录。');continue;
          }
          const kind=event.type.endsWith('/entered')?'entered':event.seq<lease.inheritedEventCount?'inherited':'owner';
          session.records.push({kind,data});
        }
      }finally{lease[Symbol.dispose]();}
      rows.set(id,session);
      // Foreign execution paths are not interpreted on the local machine.
      if(!source.workingDirectoryHost) {
        try{session.cwd=await canonical(source.workingDirectory);}
        catch{unresolved('有会话的本地工作目录无法确认，已禁止清理。');}
      }
      for(const {data,kind} of session.records) {
        let target;
        try {target=await canonical(data.path);}
        catch{target=resolve(data.path);}
        addRecord(records,target,session,data,kind);
      }
    }
    await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
      while(cursor<queue.length) {
        signal?.throwIfAborted();
        const id=queue[cursor++];
        try{await inspectSession(id);}
        catch(e){signal?.throwIfAborted();unresolved('有会话读取失败，无法排除遗漏关联。');}
      }
    }));
    signal?.throwIfAborted();
    return {records,rows,warnings,unknown,roots,worktrees,config};
  }
  async function review(catalog,item,signal,includeCheckout=true) {
    const {records,directory}=item;
    const owners=records.filter(r=>r.kind==='owner');
    const original=(owners[0]||records[0]).data;
    const tree={id:identity(directory),directory,mainDirectory:original.repositoryRoot,branch:original.branch||null,
      baseCommit:original.baseCommit||null,headCommit:null,sizeBytes:null,staged:null,unstaged:null,untracked:null,
      ignored:null,sessions:[],blockers:[],unknown:catalog.unknown,canClean:false};
    const deny=(msg,unknown=false)=>{warn(tree.blockers,msg);if(unknown)tree.unknown=true;};
    if(catalog.unknown)deny('当前 Host 的关联或配置未能完整核实。',true);
    if(owners.length!==1)deny('必须有且仅有一条 DSH 自有创建记录。',true);
    if(records.some(r=>!sameDirectory(r.data.repositoryRoot,tree.mainDirectory) ||
        r.data.branch && r.data.branch!==tree.branch ||
        r.data.baseCommit && r.data.baseCommit!==tree.baseCommit))deny('关联记录的来源、分支或基线不一致。',true);
    const ownerIds=new Set(owners.map(r=>r.id)),references=new Set(records.map(r=>r.id));
    for(const session of catalog.rows.values()) {
      const using=!!session.cwd && atOrBelow(directory,session.cwd);
      if(!using&&!references.has(session.id))continue;
      tree.sessions.push(normalizeRow(session,using,ownerIds.has(session.id)));
      if(activityUnknown(session))deny('关联会话的归档或活动状态未知。',true);
      if(session.remote)deny('关联会话使用远程工作目录，无法确认本机占用。',true);
      if(session.running===true)deny('关联会话或任务仍在运行。');
      if(using)deny('仍有会话的工作目录位于该检出内，包括归档会话。请先在主窗切换工作目录。');
      if(catalog.worktrees?.cleanupOf) {
        try {
          const job=await catalog.worktrees.cleanupOf(session.id,null);
          if(job && job.status!=='retained')deny('宿主存在待处理、失败或已移除的清理记录，请先核对。',true);
        }catch{deny('无法确认宿主归档清理状态。',true);}
      }
    }
    tree.sessions.sort((a,b)=>a.id.localeCompare(b.id));
    if(catalog.roots.some(root=>atOrBelow(directory,root)))deny('该目录或子目录仍是已注册项目，请先解除项目占用。');
    let safe=false;
    try {
      const root=await checkedDirectory(original.repositoryRoot);
      tree.mainDirectory=root;
      safe=catalog.roots.some(project=>atOrBelow(project,root)) && catalog.config.pool && branchValid(tree.branch)
        && sameDirectory(resolve(root,catalog.config.pool,tree.branch),directory);
      if(records.some(r=>!sameDirectory(resolve(r.data.path),directory)))safe=false;
    }catch{}
    if(!safe)deny('无法确认已注册主仓库和工作树池中的唯一目标，请在主窗核对。',true);
    let inspection=null;
    if(safe&&includeCheckout)inspection=await inspectCheckout(tree,catalog.config.pool,signal);
    tree.canClean=!!inspection&&!tree.unknown&&!tree.blockers.length;
    const relationship=hash(JSON.stringify([tree.id,tree.mainDirectory,tree.baseCommit,tree.branch,tree.sessions,catalog.config,
      records.map(r=>[r.id,r.kind]).sort()]));
    const stamp=tree.canClean?hash(JSON.stringify([inspection.stamp,relationship])):null;
    return {tree,inspection,stamp,relationship};
  }
  async function list(signal) {
    const catalog=await collect(signal),trees=[];
    for(const item of catalog.records.values()) {
      signal?.throwIfAborted();
      const {tree}=await review(catalog,item,signal);
      // Keep broken registrations visible, but a historical record for an
      // already removed checkout is not another worktree to clean.
      if(!tree.headCommit && !tree.sessions.some(s=>s.using) && catalog.config.pool &&
        catalog.roots.some(project=>atOrBelow(project,tree.mainDirectory)) &&
        branchValid(tree.branch) &&
        sameDirectory(resolve(tree.mainDirectory,catalog.config.pool,tree.branch),tree.directory)) {
        try {
          if(!await statOrNull(tree.directory)) {
            const main=await checkedDirectory(tree.mainDirectory);
            const records=await readWorktrees(main,signal);
            if(records.some(row=>row.isMain&&sameDirectory(row.directory,main)) &&
               !records.some(row=>sameDirectory(row.directory,tree.directory)||row.branch===tree.branch))continue;
          }
        }catch{signal?.throwIfAborted();}
      }
      trees.push(tree);
    }
    return {trees:trees.sort((a,b)=>a.directory.localeCompare(b.directory)),retainOnArchive:catalog.config.retain,warnings:catalog.warnings};
  }
  async function locate(id,signal) {
    if(typeof id!=='string'||!/^tree-[a-f0-9]{32}$/.test(id))return null;
    const catalog=await collect(signal);
    const item=[...catalog.records.values()].find(row=>identity(row.directory)===id);
    if(!item)return null;
    return {...await review(catalog,item,signal),config:catalog.config};
  }
  async function plan(id,signal) {
    if(deleting)return blocked(id,'有工作树正在清理，请稍后再检查。');
    const result=await locate(id,signal);
    if(!result)return blocked(id,'没有匹配的 DSH 独立工作树，请刷新。');
    const {tree,stamp}=result;
    if(!tree.canClean)return blocked(id,tree.blockers.join(' '),tree);
    const answer={id,status:'ready',canClean:true,tree,message:'仅移除此独立检出，保留主目录、分支、提交和会话。请先关闭外部工具。'};
    reviewed.set(answer,{id,stamp,directory:tree.directory,expires:Date.now()+90000});
    return answer;
  }
  async function execute(plan,signal) {
    const saved=reviewed.get(plan);
    if(saved)reviewed.delete(plan);
    if(!saved||plan.id!==saved.id||plan.status!=='ready'||plan.canClean!==true||Date.now()>saved.expires) {
      return blocked(null,'预检无效、已使用或已过期，请重新核对。');
    }
    const {id,directory}=saved;
    if(deleting || openings)return blocked(id,'工作目录正在使用或切换，请稍后重新检查。');
    deleting=directory;
    try {
      const current=await locate(id,signal);
      if(!current||!current.tree.canClean)return blocked(id,current?.tree.blockers.join(' ')||'关联已变化，请刷新。',current?.tree);
      const {tree,stamp,config,inspection}=current;
      const result={id,directory,branch:tree.branch,headCommit:tree.headCommit};
      if(saved.stamp!==stamp||openings||Date.now()>saved.expires)return {...result,status:'reconfirm',message:'工作树或关联已变化，请重新检查并确认。'};
      signal?.throwIfAborted();
      // The two OS checks may take a few seconds. Re-read the entire
      // relationship graph after those checks and before the final file scan.
      const last=await collect(signal);
      const item=last.records.get(treeKey(directory));
      if(!item)return {...result,status:'reconfirm',message:'工作树关联已消失，已停止。'};
      const latest=await review(last,item,signal,false);
      if(latest.tree.blockers.length||latest.tree.unknown)return blocked(id,latest.tree.blockers.join(' '),latest.tree);
      if(latest.relationship!==current.relationship||openings||Date.now()>saved.expires) {
        return {...result,status:'reconfirm',message:'关联、活动状态或预检时限已变化，请重新确认。'};
      }
      const outcome=await removeCheckout(tree,config.pool,inspection,signal);
      return {...result,...outcome};
    }catch(e){
      signal?.throwIfAborted();
      return blocked(id,e.treeCheck?e.message:'无法重新核实工作树，已停止操作。');
    }finally{deleting=null;}
  }
  return {list,plan,execute};
}

