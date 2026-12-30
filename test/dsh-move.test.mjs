// 只读目录权限检查使用测试副本已有的 test、suite 目录。写操作均由下列内存服务实现。
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {createDshMove} from '../suite/dsh-move.js';

const srcPath=resolve(fileURLToPath(new URL('.',import.meta.url)));
const dstPath=resolve(fileURLToPath(new URL('../suite',import.meta.url)));
const ID='case-01', move={projectId:'dst'}, sync={...move,switchDirectory:true};
const before=['a',ID,'c'];

function fixture(flags={}) {
  const original=flags.source||srcPath;
  const history=[{seq:0,type:'session/title',data:{title:'保持历史'}}], header={id:ID,cwd:original};
  const trace=[], paths={src:original,dst:dstPath,third:srcPath};
  const workspace=(id,sessionIds=[])=>({
    id,defaultEnvironmentId:id,sessionIds,
    accounts(key){return sessionIds.includes(key);},
    async detachSession(key){
      trace.push('detach:'+id);
      const at=sessionIds.indexOf(key);
      if(at>=0)sessionIds.splice(at,1);
      await flags.detached?.(id);
    },
    async attachSession(key){
      trace.push('attach:'+id);
      await flags.attach?.(id);
      if (owner())throw Object.assign(new Error('another owner'),{code:'WORKSPACE_SESSION_OWNED'});
      sessionIds.unshift(key);
      await flags.attached?.(id);
    },
    async insertSessionBefore(key,next){
      trace.push('position:'+id);
      sessionIds.splice(sessionIds.indexOf(key),1);
      sessionIds.splice(next===undefined?sessionIds.length:sessionIds.indexOf(next),0,key);
    },
  });
  const src=workspace('src',[...before]),dst=workspace('dst'),third=workspace('third');
  const registry={
    archivedSessionIds:[],pinnedSessionIds:[ID],list:()=>[src,dst,third],
    get:id=>registry.list().find(ws=>ws.id===id),
    environments:{mainDirectory:id=>paths[id]},
  };
  const owner=()=>registry.list().find(ws=>ws.accounts(ID))?.id;
  const session={id:ID,header};
  let active=false,held=false,cwd=original;
  const agent={
    id:ID,session,status:'idle',
    async runMaintenance(job){trace.push('maintenance');return job(new AbortController().signal);},
  };
  const storage={
    async stat(){return {header,formatStatus:'current',revision:'r'+history.length};},
    async open(id,access){
      assert.equal(id,ID);
      if (access==='write') {
        if (held || active || flags.external) throw Object.assign(new Error('locked'),{name:'SessionAlreadyOwnedError'});
        held=true;trace.push('claimed');
      }
      return {
        header,access,
        async read(){return {events:structuredClone(history)};},
        async close(){
          if(access==='write') {
            held=false;trace.push('released');
            if(flags.release)throw new Error('release failed');
          }
        },
      };
    },
  };
  const sessions={
    get:key=>active && key===ID ? session:undefined,
    async flush(value){assert.equal(value,session);trace.push('flush');return flags.flush?flags.flush():true;},
  };
  const services={
    sessions,agents:{get:key=>active && key===ID ? agent:undefined},sessionPersistence:storage,workspaceRegistry:registry,
    workingDirectory:{
      get:value=>{assert.equal(value,session);return cwd;},
      host:()=>flags.remote,
      async set(a,path){
        assert.equal(a,agent);
        trace.push(path===dstPath?'set:target':'set:source');
        await flags.set?.(path);
        cwd=path;
        if (!flags.skipRecord) history.push({seq:history.length,type:'workspace-root/change',data:{cwd}});
        await flags.didSet?.(path);
        return cwd;
      },
    },
    sessionController:{async resolveAgent(id){
      assert.equal(id,ID);trace.push('resolve');
      if(flags.lookup)return {error:new Error('no agent')};
      active=true;
      return {agent};
    }},
  };
  const ctx={
    get:key=>services[key],
    waterfall:async(name,{sessionId},next)=>{
      assert.equal(name,'workspace/session-activity');assert.equal(sessionId,ID);
      return flags.activity ? flags.activity() : next();
    },
  };
  const sourceFor=async id=>({id,title:'保持历史',projectId:owner()??null,workingDirectory:cwd,
    archived:registry.archivedSessionIds.includes(id),workingDirectoryHost:flags.remote,live:active,running:false,...flags.row});
  const service=()=>createDshMove(ctx,{sourceFor});
  const f={...service(),service,paths,registry,src,dst,third,trace,owner,history,agent,services,
    current:()=>cwd,held:()=>held,live:()=>{active=true;},
    async run(req=move,signal){return f.execute(await f.plan(ID,req),signal);},
  };
  return f;
}

test('移动 · 默认只更改归属，不恢复 Agent，不改变执行目录、会话历史或置顶',async()=>{
  const f=fixture();
  const plan=await f.plan(ID,move);
  assert.equal(plan.status,'ready');
  assert.equal(plan.switchDirectory,false);
  assert.equal(plan.sourcePath,srcPath);
  assert.equal(plan.targetPath,dstPath);
  assert.deepEqual(f.trace,[]);
  const result=await f.execute(plan);
  assert.equal(result.status,'done',JSON.stringify(result));
  assert.equal(result.sessionId,ID);assert.equal(result.projectId,'dst');
  assert.equal(result.workingDirectory,srcPath);
  assert.equal(f.history.length,1);
  assert.deepEqual(f.trace,['claimed','detach:src','attach:dst','released']);
  assert.deepEqual(f.registry.pinnedSessionIds,[ID]);
});

test('移动 · 同步目录使用真实签名、维护锁、写盘确认和原历史前缀检查',async()=>{
  const f=fixture();
  const result=await f.run(sync);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.workingDirectory,dstPath);assert.equal(f.owner(),'dst');
  assert.deepEqual(f.trace,['resolve','maintenance','set:target','flush','detach:src','attach:dst']);
  assert.equal(f.history[0].data.title,'保持历史');
});

test('移动 · 已打开的空闲 Agent 复用维护边界，不能自行停止或销毁',async()=>{
  const f=fixture();f.live();
  assert.equal((await f.run(sync)).ok,true);
  assert.equal(f.trace.includes('resolve'),false);
  assert.equal(f.trace.includes('maintenance'),true);
});

test('移动 · 归档记录仅允许改归属，不唤起会话',async()=>{
  const f=fixture();f.registry.archivedSessionIds=[ID];
  assert.equal((await f.plan(ID,sync)).canMove,false);
  assert.equal((await f.run()).status,'done');
  assert.deepEqual(f.registry.archivedSessionIds,[ID]);
  assert.equal(f.trace.includes('resolve'),false);
});

for(const [name,options] of [
  ['缺失',{row:{missing:true}}],['损坏',{row:{readFailed:true}}],
  ['执行中',{row:{running:true}}],['运行状态未知',{row:{running:null}}],
  ['子任务运行中',{activity:()=>[{kind:'job'}]}],['活动查询异常',{activity:()=>{throw new Error('bad state');}}],
  ['远程执行',{remote:{id:'other',cwd:dstPath}}],
])test('移动 · 预检拒绝'+name,async()=>{
  const f=fixture(options);
  const plan=await f.plan(ID,sync);
  assert.equal(plan.canMove,false);assert.match(plan.message,/\p{Script=Han}/u);
  assert.deepEqual(f.trace,[]);
});

test('移动 · 不接受外部路径、错误对象和非布尔开关',async()=>{
  const f=fixture();
  for(const request of [null,{path:'x'}, {...move,path:dstPath}, {...move,switchDirectory:'yes'}, {projectId:'unknown'}]) {
    assert.equal((await f.plan(ID,request)).canMove,false);
  }
  assert.equal((await f.plan(ID,{projectId:'src'})).canMove,false);
  assert.deepEqual(f.trace,[]);
});

test('移动 · 计划不能复制、跨实例提交、篡改或重放',async()=>{
  const f=fixture(), plan=await f.plan(ID,move);
  assert.equal((await f.execute(structuredClone(plan))).reason,'invalid-plan');
  assert.equal((await f.service().execute(plan)).reason,'invalid-plan');
  plan.targetProjectId='third';
  assert.equal((await f.execute(plan)).reason,'invalid-plan');
  assert.deepEqual(f.trace,[]);
  const next=await f.plan(ID,move);
  assert.equal((await f.execute(next)).ok,true);
  assert.equal((await f.execute(next)).reason,'invalid-plan');
});

for(const [description,mutation] of [
  ['换序',f=>f.src.sessionIds.reverse()],['替换目标路径',f=>f.paths.dst=srcPath],
  ['新增会话事件',f=>f.history.push({seq:1,type:'test'})],['置顶状态变化',f=>f.registry.pinnedSessionIds=[]],
  ['目标不可达',f=>f.paths.dst=join(dstPath,'not-an-existing-fixture-folder')],
  ['进程开始运行',f=>{f.live();f.agent.status='running';}],
])test('移动 · 确认后'+description+'不执行写入',async()=>{
  const f=fixture(),plan=await f.plan(ID,sync);
  mutation(f);
  const result=await f.execute(plan);
  assert.equal(result.ok,false);assert.equal(f.owner(),'src');
  assert.deepEqual(f.trace,[]);
});

test('移动 · 原生独占写锁冲突不动归属',async()=>{
  const f=fixture({external:true});
  assert.equal((await f.run()).reason,'busy');
  assert.deepEqual(f.src.sessionIds,before);assert.deepEqual(f.trace,[]);
});

test('移动 · 权限拒绝不改项目和目录',async()=>{
  const f=fixture({set:()=>{throw Object.assign(new Error('policy'),{code:'EACCES'});}});
  const result=await f.run(sync);
  assert.equal(result.status,'blocked');assert.equal(result.reason,'denied');
  assert.equal(result.projectId,'src');assert.equal(result.workingDirectory,srcPath);
  assert.equal(f.trace.includes('detach:src'),false);
});

test('移动 · 附加目标项目失败时恢复原项目、排序和目录',async()=>{
  const f=fixture({attach:id=>{if(id==='dst')throw new Error('attach');}});
  const result=await f.run(sync);
  assert.equal(result.status,'restored',JSON.stringify(result));
  assert.equal(result.restored,true);assert.equal(result.restoreError,null);
  assert.equal(result.projectId,'src');assert.equal(result.workingDirectory,srcPath);
  assert.deepEqual(f.src.sessionIds,before);assert.equal(f.dst.sessionIds.length,0);
  assert.deepEqual(f.trace.slice(-4),['attach:src','position:src','set:source','flush']);
});

test('移动 · 截断在原项目解绑后取消，仍执行补偿并释放写句柄',async()=>{
  const controller=new AbortController(),f=fixture({detached:()=>controller.abort()});
  const result=await f.run(move,controller.signal);
  assert.equal(result.status,'restored');assert.equal(result.reason,'cancelled');
  assert.deepEqual(f.src.sessionIds,before);assert.equal(f.held(),false);
});

test('移动 · 恢复目录也失败时回报实际位置和恢复错误',async()=>{
  const f=fixture({
    attach:id=>{if(id==='dst')throw new Error('attach');},
    set:path=>{if(path===srcPath)throw Object.assign(new Error('rollback'),{code:'EACCES'});},
  });
  const result=await f.run(sync);
  assert.equal(result.status,'partial');assert.equal(result.restored,false);
  assert.match(result.restoreError,/回退失败/);
  assert.equal(result.projectId,'src');assert.equal(result.workingDirectory,dstPath);
  assert.deepEqual(f.src.sessionIds,before);
});

test('移动 · 无法恢复项目时回报实际未归属，目录保持',async()=>{
  const f=fixture({attach:()=>{throw new Error('attach');}});
  const result=await f.run();
  assert.equal(result.status,'partial');assert.equal(result.projectId,null);
  assert.equal(result.workingDirectory,srcPath);assert.equal(f.held(),false);
});

test('移动 · 第三方并发取得归属后不能强夺',async()=>{
  let f;
  f=fixture({detached:()=>f.third.sessionIds.push(ID)});
  const result=await f.run();
  assert.equal(result.status,'partial');assert.equal(result.projectId,'third');
  assert.equal(f.trace.includes('detach:third'),false);assert.equal(f.trace.includes('attach:src'),false);
});

test('移动 · 附加请求响应丢失，不擅自撤销无法核实的登记',async()=>{
  const f=fixture({attached:()=>{throw new Error('unknown commit');}});
  const result=await f.run();
  assert.equal(result.status,'partial');assert.equal(result.projectId,'dst');
  assert.equal(f.trace.includes('detach:dst'),false);
});

test('移动 · flush 未确认时回退，不能把内存变化当成持久化成功',async()=>{
  let n=0;
  const f=fixture({flush:()=>++n>1});
  const result=await f.run(sync);
  assert.equal(result.status,'restored');
  assert.equal(result.reason,'flush');
  assert.equal(f.current(),srcPath);assert.equal(f.owner(),'src');
  assert.equal(n,2);
});

test('移动 · flush 返回成功但实际日志未记录新目录时仍拒绝',async()=>{
  const f=fixture({skipRecord:true});
  const result=await f.run(sync);
  assert.equal(result.status,'restored');
  assert.equal(result.reason,'directory-unverified');
  assert.equal(f.current(),srcPath);assert.equal(f.owner(),'src');
});

test('移动 · 句柄释放异常和 Agent 不可用拒绝报告成功',async()=>{
  const f=fixture({release:true}),g=fixture({lookup:true});
  const result=await f.run();
  assert.equal(result.status,'partial');assert.equal(result.ok,false);
  assert.equal(result.projectId,'dst');
  assert.equal((await g.run(sync)).ok,false);assert.equal(g.owner(),'src');
});

test('移动 · 旧目录联接可同步、回退，确认后改向须重新核对',async t=>{
  const {mkdtemp,symlink,unlink,rmdir,realpath}=await import('node:fs/promises');
  const dir=await mkdtemp(join((await import('node:os')).tmpdir(),'lumina-move-'));
  const source=join(dir,'old');
  t.after(async()=>{await unlink(source).catch(e=>{if(e.code!=='ENOENT')throw e;});await rmdir(dir);});
  await symlink(srcPath,source,'junction');
  const f=fixture({source}), plan=await f.plan(ID,sync);
  assert.equal(plan.resolvedSource,await realpath(srcPath));
  assert.equal((await f.execute(plan)).status,'done');
  assert.equal(f.current(),dstPath);
  const failed=fixture({source,attach:id=>{if(id==='dst')throw Error('test');}});
  assert.equal((await failed.run(sync)).status,'restored');
  assert.equal(failed.current(),await realpath(srcPath));
  const moved=fixture({source}), old=await moved.plan(ID,sync);
  await unlink(source);
  await symlink(dstPath,source,'junction');
  assert.equal((await moved.execute(old)).status,'reconfirm');
  assert.equal(moved.owner(),'src');
  const same=fixture({source});
  assert.equal((await same.run(sync)).status,'done');
  assert.equal(same.current(),source);
  assert.equal(same.owner(),'dst');
});
