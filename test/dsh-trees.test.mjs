import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdir,mkdtemp,writeFile,symlink,realpath,rm,open} from 'node:fs/promises';
import {createDshTrees} from '../suite/dsh-trees.js';
import {checkedDirectory,localPath,probeOccupancy} from '../suite/dsh-trees-inspect.js';

async function fixture(t) {
  const parent=await realpath(tmpdir());
  const path=await mkdtemp(join(parent,'lm-tree-verify-'));
  assert.equal(dirname(path),parent);
  t.after(async()=>{
    assert.equal(await realpath(path),path);
    assert.match(path.slice(parent.length+1),/^lm-tree-verify-[A-Za-z0-9]{6}$/);
    await rm(path,{recursive:true,maxRetries:3});
  });
  return path;
}

test('客户端不能指定任意路径、伪造清理计划或绕过预检',async()=>{
  let count=0;
  const service=createDshTrees({get(){}},{list(){count++;},sourceFor(){count++;}});
  for(const id of ['../main','c:\\data','tree-invalid',undefined]) {
    assert.equal((await service.plan(id)).status,'blocked');
  }
  assert.equal((await service.execute({id:'tree-'+'a'.repeat(32),status:'ready',canClean:true})).status,'blocked');
  assert.equal(count,0);
  await assert.rejects(service.list(),{code:'trees/unavailable'});
  assert.equal(localPath('../main'),false);
  if(process.platform==='win32')assert.equal(localPath('\\\\remote\\share'),false);
});

test('路径含目录连接时拒绝，包括祖先目录中的连接',async t=>{
  const root=await fixture(t),original=join(root,'original'),link=join(root,'link');
  await mkdir(join(original,'safe'),{recursive:true});
  await symlink(original,link,process.platform==='win32'?'junction':'dir');
  await assert.rejects(checkedDirectory(link),/链接/);
  await assert.rejects(checkedDirectory(join(link,'safe')),/链接/);
  assert.equal(await checkedDirectory(original),original);
});

test('即使普通列表没有侧会话，原始存储侧会话仍阻止占用目录的清理',async t=>{
  const root=await fixture(t),target=join(root,'.agents','worktrees','case');
  await mkdir(target,{recursive:true});
  const sessions=[
    {id:'owner',title:'历史所有者',workingDirectory:root,running:false,archived:true},
    {id:'side',title:'仍在使用',workingDirectory:target,running:false,archived:true},
  ];
  const record={type:'plugin:worktree/created',ignorable:true,seq:0,
    data:{path:target,repositoryRoot:root,branch:'case',baseCommit:'a'.repeat(40)}};
  const services={
    workingDirectory:{get(){}},
    worktrees:{create(){},config:{directory:'.agents/worktrees',retainOnArchive:{get:()=>true}},cleanupOf:async()=>null},
    workspaceRegistry:{list:()=>[{path:root,sessionIds:['owner']}],archivedSessionIds:[]},
    sessions:{list:()=>[]},
    sessionPersistence:{list:async()=>sessions.map(row=>({header:{id:row.id}}))},
    sessionQuery:{observeSession:async id=>({header:{id},inheritedEventCount:0,events:id==='owner'?[record]:[],[Symbol.dispose](){}})},
  };
  const trees=createDshTrees({get:key=>services[key],on(){}},{
    list:async()=>({sessions:sessions.slice(0,1)}),
    sourceFor:async id=>sessions.find(row=>row.id===id),
  });
  const result=await trees.list();
  assert.equal(result.trees.length,1);
  const row=result.trees[0];
  assert.equal(row.canClean,false);
  assert.equal(row.sessions.length,2);
  assert.equal(row.sessions.find(s=>s.id==='side').using,true);
  assert.match(row.blockers.join(' '),/归档会话/);
  sessions[1].running=null;
  const unknown=await trees.plan(row.id);
  assert.equal(unknown.status,'blocked');
  assert.match(unknown.message,/状态未知/);
  services.sessionPersistence.list=async()=>{throw Error('incomplete');};
  const incomplete=await trees.list();
  assert.equal(incomplete.trees[0].unknown,true);
  assert.match(incomplete.warnings.join(' '),/无法完整/);
});

test('Windows 探针识别打开的文件、链接及额外数据流，失败时不能清理',
  {skip:process.platform!=='win32'||process.env.LUMINA_TEST_TREE_PROBE!=='1'},async t=>{
  const root=await fixture(t);
  await writeFile(join(root,'draft.txt'),'synthetic');
  assert.equal(await probeOccupancy(root,['draft.txt']),'ok');
  const handle=await open(join(root,'draft.txt'),'r');
  try {assert.equal(await probeOccupancy(root,['draft.txt']),'occupied');}
  finally{await handle.close();}
  await mkdir(join(root,'outside'));
  await symlink(join(root,'outside'),join(root,'detour'),'junction');
  assert.equal(await probeOccupancy(root,['detour']),'reparse');
  await writeFile(join(root,'draft.txt:synthetic-note'),'non-executable test text');
  assert.equal(await probeOccupancy(root,['draft.txt']),'stream');
});

