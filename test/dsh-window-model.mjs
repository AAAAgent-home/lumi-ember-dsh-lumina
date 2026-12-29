// Isolated tests only. Register a deterministic, network-free DSH adapter
// and (optionally) an inert approval request inside a real active turn.
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export const syntheticRef = { provider:'lumina-lab-model', model:'offline' };

export function installSyntheticModel(ctx, root, { delay=7500, approvalId }={}) {
  if (!root || process.env.LUMINA_LAB !== resolve(root) || process.env.DSH_HOME !== join(root, 'home')) {
    throw Error('The synthetic model requires an isolated DSH lab');
  }
  const info = { id:syntheticRef.model, name:'本地合成示例', provider:syntheticRef.provider };
  const marker = join(root,'model-state.json');
  let count = 0;
  let noteQueue=Promise.resolve();
  const note=state=>{
    const next={pid:process.pid,count,...state};
    const record=JSON.stringify(next);
    noteQueue=noteQueue.then(async()=>{
      await writeFile(marker,record);
      await appendFile(join(root,'model-phases.jsonl'),JSON.stringify({...next,time:Date.now()})+'\n');
    });
    return noteQueue;
  };
  const handle = ctx.get('llm').registerAdapter([syntheticRef.provider], {
    providerInfo:id=>({ id, name:'流眄本地合成测试' }),
    providerRetryPolicy:()=>undefined,
    imageRequestPricing:()=>undefined,
    imageRequestTarget:(_p,_m,image)=>({width:image.width,height:image.height,maxImageBytes:image.bytes,imageTargetBytes:image.bytes}),
    listModels:async()=>[info],
    resolveModel:async()=>info,
    async prepareCall() {
      return { model:info, async *stream(options) {
        const identity = JSON.parse(await readFile(join(root,'isolation.json'),'utf8'));
        if (identity.root !== root || identity.purpose !== 'lumina-synthetic-v1') throw Error('Lab marker mismatch');
        const run=++count;
        await note({ phase:'started',run });
        const active = approvalId && ctx.get('agents').get(approvalId);
        let approval, audit;
        if (active?.status === 'running' && options.messages?.some(m => m.role==='user' &&
          m.content?.some?.(p => p.type==='text' && p.text === 'C3 合成审批样本'))) {
          approval = await ctx.get('approval').request({ agent:active, toolName:'lumina_lab_view',
            reason:'C3 合成审批样本，无文件操作。请选择拒绝。', signal:options.signal });
          const log = await active.session.readEvents();
          const requests = log.filter(e=>e.type==='approval/asked' && e.data.toolName==='lumina_lab_view');
          const ids=new Set(requests.map(e=>e.data.id));
          audit={asked:requests.length,decided:log.filter(e=>e.type==='approval/decided' && ids.has(e.data.id)).length};
          await note({ phase:'answered', approval, audit });
        }
        try { await wait(delay,undefined,{signal:options.signal}); }
        catch(e) { await note({phase:'cancelled',run}); throw e; }
        const text='本地合成答复 · '+run;
        yield {type:'block-start',index:0,blockType:'text'};
        yield {type:'text-delta',index:0,text};
        yield {type:'block-end',index:0,block:{type:'text',text}};
        yield {type:'usage',usage:{inputTokens:1,outputTokens:1,totalTokens:2}};
        await note({ phase:'completed', run, approval, audit });
        yield {type:'finish',reason:{kind:'stop'}};
      }};
    },
  });
  void note({ phase:'ready' });
  return handle;
}

