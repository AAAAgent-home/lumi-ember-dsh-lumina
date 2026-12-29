// Only an exact DSH-owned checkout below the configured pool can be
// considered. All paths come from the local Host, never the browser.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstat,readFile,readdir,realpath} from 'node:fs/promises';
import {dirname,isAbsolute,join,normalize,parse,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {atOrBelow,fields,git,hash,readWorktrees,sameDirectory,statOrNull,text} from './git-commands.js';

const PROBE = fileURLToPath(new URL('./dsh-trees-probe.ps1',import.meta.url));
const limit = 24000;
const fullOid = s => typeof s==='string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
export const treeKey = s => process.platform==='win32' ? normalize(s).toLowerCase() : normalize(s);
export const branchValid = s => typeof s==='string' && /^[^./\-\\:\0-\x1f][^\\:\0-\x1f]*$/.test(s)
  && s.split('/').every(part=>part && !['.','..','.git'].includes(part.toLowerCase()) && !/[. ]$/.test(part));
export function localPath(value) {
  return typeof value==='string' && isAbsolute(value) && !/[\x00-\x1f]/.test(value)
    && (process.platform!=='win32' || /^[a-z]:[\\/][^:]+$/i.test(value));
}
function check(condition,message) { if(!condition)throw Object.assign(Error(message),{treeCheck:true}); }
export async function checkedDirectory(value) {
  check(localPath(value),'无法确认本地绝对路径。');
  const path=resolve(value), root=parse(path).root;
  check(path!==root,'根目录不允许作为工作树。');
  for(let here=path;here!==root;here=dirname(here)) {
    const info=await lstat(here);
    check(info.isDirectory()&&!info.isSymbolicLink(),'路径含链接、重解析点或非目录。');
  }
  return await realpath(path);
}
async function plainFile(file,max=8192) {
  const info=await lstat(file);
  check(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1&&info.size<max,'Git 登记文件不安全或过大。');
  return text(await readFile(file));
}
export async function probeOccupancy(root,paths,signal) {
  if(process.platform!=='win32')return 'unsupported';
  signal?.throwIfAborted();
  const info=await lstat(PROBE).catch(()=>null);
  if(!info?.isFile()||info.size>65536||info.isSymbolicLink())return 'unavailable';
  const source=await readFile(PROBE,'utf8');
  if(!/^\ufeff# Lumina Worktree Probe\/1\r?\n/.test(source))return 'unavailable';
  const system=process.env.SystemRoot||process.env.SYSTEMROOT, env=Object.create(null);
  if(!system || !isAbsolute(system))return 'unavailable';
  const shell=join(system,'System32','WindowsPowerShell','v1.0');
  for(const [key,value] of Object.entries(process.env)) {
    if(/^(systemroot|windir|temp|tmp|localappdata|appdata|programfiles|programdata|userprofile|systemdrive|public|os)$/i.test(key))env[key]=value;
  }
  env.PATH=join(system,'System32')+';'+shell;env.PSModulePath=join(shell,'Modules');
  const request=JSON.stringify({root,paths})+'\n';
  if(request.length>4194304)return 'unknown';
  const answer=await new Promise(resolveAnswer=>{
    const proc=execFile(join(shell,'powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-File',PROBE],
      {env,cwd:dirname(PROBE),signal,windowsHide:true,shell:false,timeout:20000,maxBuffer:24000,encoding:'utf8'},
      (err,stdout,stderr)=>{
        if(err)resolveAnswer(/ExecutionPolicy|UnauthorizedAccess|PSSecurityException/i.test(stderr)?'policy':'unknown');
        else resolveAnswer(['ok','occupied','reparse','stream'].includes(stdout.trim())?stdout.trim():'unknown');
      });
    proc.stdin?.on('error',()=>{});proc.stdin?.end(request);
  });
  signal?.throwIfAborted();
  return answer;
}
const reasons={
  unsupported:'当前平台缺少可靠的占用探针，已阻止清理。',
  unavailable:'占用探针缺失或版本不匹配，请重新安装同一版本插件。',
  occupied:'有进程正在使用工作树内的目录或文件，请先关闭相关工具。',
  policy:'系统执行策略不允许占用探针运行，已保留现有策略并阻止清理。',
  stream:'工作树含额外数据流，移除检出可能丢失内容。',
  reparse:'工作树含重解析点，不允许移除。',
  unknown:'文件访问、外部使用或数据流状态无法确认，已阻止清理。',
};
function checkStatus(bytes,tree) {
  const lines=fields(bytes);tree.staged=tree.unstaged=tree.untracked=tree.ignored=0;
  for(let i=0;i<lines.length;i++) {
    const item=lines[i],code=item.slice(0,2);
    check(item.length>=4 && item[2]===' ','Git 状态清单异常。');
    if(code==='??')tree.untracked++;
    else if(code==='!!')tree.ignored++;
    else {
      if(code[0]!==' ')tree.staged++;
      if(code[1]!==' ')tree.unstaged++;
      if(/[RC]/.test(code))i++;
    }
  }
  if(tree.staged||tree.unstaged||tree.untracked)tree.blockers.push('还有暂存、未暂存或未跟踪的变更。');
  if(tree.ignored)tree.blockers.push('工作树包含被忽略的文件，请先自行保存或移出。');
}
function indexEntries(bytes,tree) {
  const map=new Map();
  let flags=false;
  for(const item of fields(bytes)) {
    const matched=/^(\S) (\d+) ([0-9a-f]+) (\d+)\t([^\t]+)\t(.+)$/s.exec(item);
    check(matched,'无法核实 Git 索引条目。');
    const [,tag,mode,oid,stage,eol,name]=matched;
    if(tag!=='H'||!['100644','100755'].includes(mode)||stage!=='0'||!fullOid(oid))flags=true;
    if(name.split('/').some(p=>p===''||p==='.'||p==='..'||p.toLowerCase()==='.git'))flags=true;
    const key=treeKey(name);
    if(map.has(key))flags=true;
    map.set(key,{oid,eol});
  }
  if(flags)tree.blockers.push('索引含冲突、跳过检查、假定未变、链接、子模块或路径冲突。');
  return map;
}
function gitBlob(data,oid) {
  return createHash(oid.length===64?'sha256':'sha1').update('blob '+data.length+'\0').update(data).digest('hex');
}
function matchesBlob(data,{oid,eol}) {
  if (gitBlob(data,oid)===oid)return true;
  // On a verified CRLF checkout permit only the canonical LF transformation,
  // never an arbitrary clean filter or working-tree-encoding conversion.
  if(!/^i\/lf\s+w\/crlf\s+/.test(eol) || data.includes(0))return false;
  const lf=Buffer.from(data.toString('latin1').replaceAll('\r\n','\n'),'latin1');
  return gitBlob(lf,oid)===oid;
}
async function inventory(root,index,signal,{metadata=false,verify=false}={}) {
  const snapshots=[],names=[],missing=new Set(index.keys());
  const allowedAdmin=new Set(['HEAD','ORIG_HEAD','gitdir','commondir','index','logs/HEAD','COMMIT_EDITMSG']);
  const rootStat=await lstat(root,{bigint:true});
  check(rootStat.isDirectory()&&!rootStat.isSymbolicLink(),'工作树根目录不安全。');
  snapshots.push(['',String(rootStat.dev),String(rootStat.ino),String(rootStat.mtimeNs),String(rootStat.ctimeNs)]);
  const stack=[''];let bytes=0,unexpected=false,empty=false,unsafe=false;
  while(stack.length) {
    signal?.throwIfAborted();
    const part=stack.pop(),dir=join(root,part);
    const children=await readdir(dir,{encoding:'buffer'});
    if(part && !children.length && !(metadata && part==='refs'))empty=true;
    for(const encoded of children) {
      signal?.throwIfAborted();
      check(names.length<limit,'工作树文件过多，无法完整核实。');
      const name=new TextDecoder('utf-8',{fatal:true}).decode(encoded);
      check(name&&name!=='.'&&name!=='..'&&!/[\\/:]/.test(name),'目录含异常文件名。');
      const entry=part?part+'/'+name:name;
      const abs=join(root,entry);
      const stat=await lstat(abs,{bigint:true});
      check(!stat.isSymbolicLink() && (stat.isFile()||stat.isDirectory()),'工作树含链接或特殊文件。');
      names.push(entry);
      snapshots.push([entry,String(stat.dev),String(stat.ino),String(stat.size),String(stat.mtimeNs),String(stat.ctimeNs),String(stat.mode)]);
      if(stat.isDirectory()) {
        if(metadata)check(['logs','refs'].includes(entry),'Git 工作树登记目录含额外状态。');
        else check(name.toLowerCase()!=='.git','工作树含嵌套 Git 仓库。');
        stack.push(entry);
        continue;
      }
      check(stat.nlink===1n,'工作树中存在硬链接。');
      bytes+=Number(stat.size);
      if(metadata) {
        check(allowedAdmin.has(entry),'Git 登记目录还有用户文件、子模块、锁或操作状态。');
        continue;
      }
      if(entry==='.git')continue;
      const key=treeKey(entry),expected=index.get(key);
      if(!expected || !missing.delete(key)) {unexpected=true;continue;}
      if(!verify)continue;
      check(stat.size<=67108864n && bytes<=536870912,'文件过大，无法逐项验证内容。');
      const body=await readFile(abs,{signal});
      if(!matchesBlob(body,expected))unsafe=true;
    }
  }
  return {signature:hash(JSON.stringify(snapshots.sort(([a],[b])=>a.localeCompare(b)))),names,bytes,
    unknown:!metadata&&(unexpected||missing.size>0||empty||unsafe)};
}
async function identity(tree,config,signal) {
  const {directory,mainDirectory,branch,baseCommit}=tree;
  check(branchValid(branch)&&fullOid(baseCommit),'无法核实原始分支或基线提交。');
  check(typeof config==='string'&&!isAbsolute(config)&&config.split(/[\\/]/).every(p=>p&&!['.','..','.git'].includes(p.toLowerCase())),
    '工作树池配置无效。');
  const main=await checkedDirectory(mainDirectory);
  const target=await checkedDirectory(directory);
  check(sameDirectory(main,mainDirectory)&&sameDirectory(target,directory),'检出目录身份已变化。');
  const pool=resolve(main,config);
  check(atOrBelow(main,pool)&&!sameDirectory(main,pool)&&atOrBelow(pool,target)&&!sameDirectory(pool,target)
      && sameDirectory(resolve(pool,branch),target),'登记目录不在 DSH 工作树池内或与分支不对应。');
  const common=await checkedDirectory(join(main,'.git'));
  const back=await plainFile(join(target,'.git'));
  check(back.startsWith('gitdir: '),'目标不是独立 Git 检出。');
  const ptr=resolve(target,back.slice(8));
  const store=await checkedDirectory(join(common,'worktrees'));
  check(sameDirectory(dirname(ptr),store),'工作树管理目录不属于主仓库。');
  const admin=await checkedDirectory(ptr);
  check(sameDirectory(dirname(admin),store),'工作树管理目录已变化。');
  const backRef=resolve(admin,await plainFile(join(admin,'gitdir')));
  check(sameDirectory(backRef,join(target,'.git')),'Git 工作树反向引用不匹配。');
  const shared=resolve(admin,await plainFile(join(admin,'commondir')));
  check(sameDirectory(common,shared),'Git 工作树所属仓库不匹配。');
  const [listing,top,actualTop,ref,head,commit]=await Promise.all([
    readWorktrees(main,signal),
    git(main,['rev-parse','--show-toplevel'],{signal}),
    git(target,['rev-parse','--show-toplevel'],{signal}),
    git(target,['symbolic-ref','HEAD'],{signal}),
    git(main,['rev-parse','--verify','refs/heads/'+branch+'^{commit}'],{signal}),
    git(main,['rev-parse','--verify',baseCommit+'^{commit}'],{signal}),
  ]);
  check(sameDirectory(await realpath(text(top)),main)&&sameDirectory(await realpath(text(actualTop)),target)
    &&text(ref)==='refs/heads/'+branch&&text(commit)===baseCommit,'Git 实际目录、分支或基线已变化。');
  const primary=listing.find(row=>row.isMain);
  check(primary&&!primary.bare&&sameDirectory(await realpath(primary.directory),main),'无法确认主检出目录。');
  const found=[];
  for(const row of listing) {
    let path;
    try{path=await realpath(row.directory);}catch(e){if(e.code==='ENOENT')continue;throw e;}
    if(sameDirectory(path,target))found.push(row);
    else if(atOrBelow(target,path))throw Object.assign(Error('目标内包含另一工作树。'),{treeCheck:true});
  }
  const entry=found[0];
  check(found.length===1&&!entry.isMain&&!entry.detached&&!entry.locked&&!entry.bare&&!entry.prunable
    &&entry.branch===branch&&entry.head===text(head)&&fullOid(entry.head),'不是唯一、未锁定且分支与提交一致的独立检出。');
  return {admin,head:entry.head};
}
async function verifyLocalHistory(tree,admin,signal) {
  const {directory,baseCommit,headCommit}=tree;
  const draft=join(admin,'COMMIT_EDITMSG');
  if(await statOrNull(draft)) {
    const expected=await git(directory,['cat-file','commit',headCommit],{signal});
    const at=expected.indexOf('\n\n');
    const file=await lstat(draft);
    check(file.isFile()&&file.size<=1048576&&!file.isSymbolicLink()&&at>=0 &&
      (await readFile(draft,{signal})).equals(expected.subarray(at+2)),
      '检出目录内保留了未确认的提交说明草稿。');
  }
  // Removal also drops the checkout-local reflog. Refuse if it or
  // ORIG_HEAD names a commit not reachable from the surviving branch.
  const tips=new Set([baseCommit]);
  const old=join(admin,'ORIG_HEAD');
  if(await statOrNull(old))tips.add(await plainFile(old));
  const history=text(await git(directory,['reflog','show','--format=%H','HEAD'],{signal}));
  for(const item of history.split(/\r?\n/))if(item)tips.add(item);
  check(tips.size<=200&&[...tips].every(fullOid),'本地检出历史过多或无法确认。');
  check(!text(await git(directory,['rev-list','--max-count=1',...tips,'^'+headCommit],{signal})),
    '检出日志中有当前分支不能保留的提交。请先自行建立可达分支。');
}
function deny(tree,message,unknown=true) {
  if(!tree.blockers.includes(message))tree.blockers.push(message);
  if(unknown)tree.unknown=true;
}
export async function inspectCheckout(tree,config,signal) {
  try {
    const {admin,head}=await identity(tree,config,signal);
    tree.headCommit=head;
    const [status,indexData]=await Promise.all([
      git(tree.directory,['status','--porcelain=v1','-z','--untracked-files=all','--ignored=traditional','--ignore-submodules=none'],{signal}),
      git(tree.directory,['ls-files','--stage','-v','--eol','-z'],{signal}),
    ]);
    checkStatus(status,tree);
    const index=indexEntries(indexData,tree);
    const verify=tree.blockers.length===0;
    const files=await inventory(tree.directory,index,signal,{verify});
    tree.sizeBytes=files.bytes;
    if(files.unknown && !status.length)deny(tree,'存在索引未记录的内容、空目录或无法还原的文件。');
    if(tree.blockers.length)return null;
    const meta=await inventory(admin,new Map(),signal,{metadata:true});
    await verifyLocalHistory(tree,admin,signal);
    const probe=await probeOccupancy(tree.directory,files.names,signal);
    if(probe!=='ok') {
      deny(tree,reasons[probe]||reasons.unknown,probe!=='occupied');
      return null;
    }
    // Recheck the admin area independently, including ADS and external locks.
    const adminProbe=await probeOccupancy(admin,meta.names,signal);
    if(adminProbe!=='ok') {
      deny(tree,reasons[adminProbe]||reasons.unknown,adminProbe!=='occupied');
      return null;
    }
    const stamp=hash(JSON.stringify({directory:tree.directory,head,branch:tree.branch,base:tree.baseCommit,index:hash(indexData),
      files:files.signature,meta:meta.signature,admin}));
    return {stamp,admin,index,files:files.signature,meta:meta.signature};
  } catch(e) {
    signal?.throwIfAborted();
    deny(tree,e.treeCheck?e.message:'Git 登记、目录或文件访问无法核实，请检查权限与目录是否仍存在。');
    return null;
  }
}
export async function removeCheckout(tree,config,inspection,signal) {
  const {admin,head}=await identity(tree,config,signal);
  check(sameDirectory(admin,inspection.admin)&&head===tree.headCommit,'工作树身份已变化，请重新确认。');
  const [files,meta]=await Promise.all([inventory(tree.directory,inspection.index,signal,{verify:true}),
    inventory(admin,new Map(),signal,{metadata:true})]);
  check(!files.unknown&&files.signature===inspection.files&&meta.signature===inspection.meta,'文件在检查后已变化，已阻止移除。');
  const finalProbe=await probeOccupancy(tree.directory,files.names,signal);
  check(finalProbe==='ok',reasons[finalProbe]||reasons.unknown);
  // A new ignored file must be caught even when Git would accept removal.
  const finalFiles=await inventory(tree.directory,inspection.index,signal,{verify:true});
  check(!finalFiles.unknown&&finalFiles.signature===inspection.files,'占用检查期间目录发生变化，已停止。');
  signal?.throwIfAborted();
  // Git is the only removal primitive. Never pass --force or delete a
  // branch. Once started, wait for its result even on client disconnect.
  try {
    await git(tree.mainDirectory,['worktree','remove','--',tree.directory],{timeout:60000});
    const [records,head]=await Promise.all([readWorktrees(tree.mainDirectory),
      git(tree.mainDirectory,['rev-parse','--verify','refs/heads/'+tree.branch+'^{commit}'])]);
    check(!await statOrNull(tree.directory)&&!await statOrNull(admin)&&text(head)===tree.headCommit&&
      !records.some(item=>sameDirectory(item.directory,tree.directory))&&records.some(item=>item.isMain),
      '移除后的目录、分支或提交状态无法确认。');
    return {status:'done',message:'独立检出已移除。主目录、分支、提交和原会话均保留。'};
  } catch(e) {
    return {status:'partial',message:'Git 未能完整确认移除结果。请核对工作树及分支，不会强制移除或自动重试。'};
  }
}

