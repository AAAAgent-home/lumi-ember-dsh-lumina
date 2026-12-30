// Test-only acquisition of synthetic records via native DSH stores. Never in the published plugin.
import { readFile, writeFile, mkdir, realpath, symlink, rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const sid = n => 'session-10000000-0000-4000-8000-' + String(n).padStart(12,'0');
const ref = {provider:'deepseek-official',model:'deepseek-flash'};
const block = text => ({type:'text',text});
const rows = [
 [1,0,'读书札记 · 青石桥','比较两段访谈中的叙述视角。','先按人物关系排列线索。'],
 [2,1,'走访提纲','青石桥附近有哪些聚落？','按距离和交通方式记录。'],
 [3,2,'编码手册','访谈的开放编码怎么做？','先从青石桥这一地名切入。'],
 [4,0,'参与观察','今天收集了哪些标签？','汇总田野笔记和照片索引。'],
 [5,3,'材料核查','检查附件目录。','只在工具输出出现。',{tool:'青石桥'}],
 [6,1,'归档图文 · 河岸样本','照片拍摄点在哪里？','图像是合成的插件图标。',{archived:true,image:true}],
 [7,0,'整理访谈 · 多轮','第一轮提问','第一轮答复',{rounds:3}],
 [8,1,'长会话 · 分页核验','访谈轮次','编号答复',{rounds:65}],
 [9,0,'交叉校验 · 第二归档','只读查看。','保留原归档状态。',{archived:true}],
 [11,0,'删除样本 A','主条目甲','含两条侧对话。'],
 [12,0,'删除样本 A1','甲的侧对话一','合成数据。',{origin:'side',parent:11}],
 [13,0,'删除样本 A2','甲的侧对话二','合成数据。',{origin:'side',parent:11}],
 [14,1,'删除样本 B','主条目乙','可以单独删除。'],
 [15,2,'删除样本 C','主条目丙','用于运行中测试。'],
 [16,0,'保留样本 · 普通分叉','普通分叉','不得随甲删除。',{parent:11}],
 [17,0,'归档待删样本','仅用合成数据。','已归档。',{archived:true}],
 [18,4,'Git 项目 · 迁移','核对第一版','来自独立的临时仓库。',{rounds:2}],
 [19,0,'关联子代理 · 主任务','关联删除核验','含子代理。'],
 [20,0,'关联子代理 · 子任务','关联删除核验','子代理。',{origin:'subagent',parent:19}],
];
if(process.env.LUMINA_LAB_FAMILY==='1')rows.push(
 [21,0,'三级关系 · 侧对话','第三层复测','已完成。',{origin:'side',parent:20}]
);
const many=Number(process.env.LUMINA_LAB_ROWS||0);
if(!Number.isSafeInteger(many)||many<0||many>500)throw Error('Invalid isolated performance sample');
for(let i=0;i<many;i++){
 const key=String(i+1).padStart(3,'0');
 rows.push([100+i,i%3,'滑动样本 '+key,'卷宗检索 '+key,'离线核查记录 '+key+'。']);
}
function buildEvents(title,q,a,extra,attachment,now) {
 const events=[];
 function append(type,data,surface=false){events.push({seq:events.length,time:now+events.length,type,data,...(surface?{surfaceOp:'append'}:{})});}
 append('model/selection',ref);
 append('session/title',{title,source:{kind:'user'},messageSeqs:[]});
 for(let turn=1;turn<=(extra.rounds||1);turn++){
   const suffix=extra.rounds?' · '+turn:'';
   let step=1;
   append('turn/start',{turn});
   append('step/start',{turn,step});
   if(turn===1&&ref.provider==='lumina-lab-model'){
     append('system/message',{turn,step,message:{id:randomUUID(),role:'system',source:{kind:'system-prompt',sections:[{name:'lumina:fixture',order:0,state:'active',contentIndex:0}]},content:[block('合成隔离测试系统说明')]}},true);
   }
   append('user/message',{id:randomUUID(),role:'user',source:{kind:'user'},content:[block(q+suffix),...(attachment?[{type:'image',attachment}]:[])]},true);
   if(extra.tool){
     const callId='fixture-'+turn;
     append('assistant/message',{turn,step,message:{id:randomUUID(),role:'assistant',source:{kind:'model',...ref},content:[{type:'tool-call',id:callId,name:'read',arguments:'{}'}]},stream:[]},true);
     append('tool/call',{turn,step,callId,name:'read',arguments:'{}'});
     append('tool/result',{turn,step,message:{id:randomUUID(),role:'tool',source:{kind:'tool',callId},toolCallId:callId,isError:false,content:[block(extra.tool)]}},true);
     append('step/end',{turn,step});
     append('step/start',{turn,step:++step});
   }
   append('assistant/message',{turn,step,message:{id:randomUUID(),role:'assistant',source:{kind:'model',...ref},content:[block(a+suffix)]},stream:[]},true);
   append('step/end',{turn,step});
   append('turn/end',{turn,reason:{kind:'completed'}});
 }
 return events;
}

export function apply(ctx){
 ctx.inject(['workspaceRegistry','sessionPersistence','attachments'], inner=>{
   inner.effect(()=>{
     const home=process.env.DSH_HOME, root=process.env.LUMINA_LAB;
     if(!root || !home || resolve(home)!==join(root,'home'))throw new Error('Missing isolated lab');
     seed(inner,root).catch(async e=>{
       console.error('[fixture] '+String(e.message));
       await writeFile(join(root,'seed-error.log'),String(e.stack));
     });
     return ()=>{};
   },'Synthetic lab sessions');
 });
}
async function seed(ctx,root){
 const marker=JSON.parse(await readFile(join(root,'isolation.json'),'utf8'));
 if(marker.root!==root||marker.purpose!=='lumina-synthetic-v1'||await realpath(join(root,'home'))!==join(root,'home')) throw new Error('Refusing unmarked or redirected profile');
 const p=ctx.get('sessionPersistence'),w=ctx.get('workspaceRegistry');
 if(await readFile(join(root,'seed.json'),'utf8').catch(()=>''))return;
 const stored=await p.list();
 if(stored.some(x=>!rows.some(([n])=>sid(n)===x.header.id)))throw new Error('Unexpected existing session in fixture profile');
 const projects=[];
 for(const rel of ['sociology','sociology/fairagent-polarization','sociology/fairagent-polarization/notes','sociology-extra','git-source']){
   const folder=join(root,'projects',rel);
   await mkdir(folder,{recursive:true});
   let ws=w.list().find(x=>w.environments.mainDirectory(x.defaultEnvironmentId)===folder);
   if(!ws)ws=await w.create(folder,rel.split('/').at(-1));
   projects.push({id:ws.id,path:folder});
 }
 const image=await ctx.get('attachments').saveImage({data:await readFile(join(root,'sample.png')),mediaType:'image/png',name:'sample.png'});
 const results=[];
 for(const [n,i,title,q,a,extra={}] of rows){
   const id=sid(n),ws=w.get(projects[i].id),now=Date.now()-3600000+(n>=100?-n:n)*60000;
   if(!await p.stat(id)){
     const header={version:4,id,createdAt:now,cwd:projects[i].path,isSeeded:false,agentPreset:'standard',...(extra.parent?{parentSession:sid(extra.parent)}:{}),...(extra.origin?{origin:extra.origin}:{}),...(extra.origin==='subagent'?{delegationDepth:1}:{})};
     if(n===4&&process.env.LUMINA_LAB_REDIRECTED==='1'){
       const alias=join(root,'projects','former-location');
       await symlink(header.cwd,alias,'junction');
       header.cwd=alias;
     }
     const h=await p.create(header);
     try{await h.append(buildEvents(title,q,a,extra,extra.image?image:null,now));await h.flush();}finally{await h.close();}
   }
   if(!ws.accounts(id))await ws.attachSession(id);
   if(extra.archived&&!w.archivedSessionIds.includes(id))await w.archiveSession(id);
   results.push({n,id,title,projectId:ws.id,archived:!!extra.archived});
 }
 await p.flush();
 await writeFile(join(root,'seed.tmp'),JSON.stringify({projects,results},null,2));
 await rename(join(root,'seed.tmp'),join(root,'seed.json'));
 console.log('[fixture] synthetic sessions ready '+results.length);
}

