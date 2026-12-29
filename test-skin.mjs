import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=process.argv[2]||fileURLToPath(new URL('.',import.meta.url));const load=n=>import(pathToFileURL(join(root,'lib',n)).href);
const {staticResource}=await load('resource.js');const {previewArchived,queuePermanentDelete,visibleMessages}=await load('archive-v2.js');
const dir=await mkdtemp(join(tmpdir(),'lumina-v08-'));let passed=0;
try{
 await writeFile(join(dir,'clip.mp4'),'0123456789');
 const resource=staticResource('/assets/',pathToFileURL(dir+'/'),new Map([['clip.mp4','video/mp4']]));
 const req=(method='GET',range)=>new Request('http://localhost/assets/clip.mp4',{method,headers:range?{range}:undefined});
 let r=await resource(req());assert.equal(await r.text(),'0123456789');passed++;
 r=await resource(req('HEAD'));assert.equal(r.headers.get('Content-Length'),'10');assert.equal(await r.text(),'');passed++;
 for(const [range,body] of [['bytes=2-4','234'],['bytes=7-','789'],['bytes=-3','789'],['bytes=8-99','89']]){r=await resource(req('GET',range));assert.equal(r.status,206);assert.equal(await r.text(),body);passed++;}
 for(const range of ['bytes=10-','bytes=5-3','bytes=0-2,4-5','bytes=-0']){r=await resource(req('GET',range));assert.equal(r.status,416);passed++;}
 assert.equal((await resource(req('POST'))).status,405);passed++;
 assert.equal((await resource(new Request('http://localhost/assets/../package.json'))).status,404);passed++;
 const aborted=new AbortController();aborted.abort();await assert.rejects(resource(new Request('http://localhost/assets/clip.mp4',{signal:aborted.signal})));passed++;
 const id='session-00000000-0000-0000-0000-000000000001';let closed=0,changed=false;
 const snapshot={header:{id},sizeBytes:10};
 const services={dshHome:dir,workspaceRegistry:{archivedSessionIds:[id]},sessionPersistence:{stat:async()=>changed?undefined:snapshot,open:async(_id,mode)=>{assert.equal(mode,'read');return {read:async()=>({events:[{seq:1,data:{role:'user',content:[{type:'text',text:'<script>not executable</script>'}]}},{seq:2,data:{message:{role:'assistant',content:[{type:'text',text:'Answer'}]}}}]}),close:()=>closed++};}},sessions:{get:()=>undefined}};
 const preview=await previewArchived(services,id);assert.equal(preview.messages.length,2);assert.equal(closed,1);passed++;
 assert.equal(visibleMessages([{data:{role:'system',content:[{type:'text',text:'secret'}]}}]).length,0);passed++;
 await assert.rejects(previewArchived(services,id,-1));passed++;
 await assert.rejects(queuePermanentDelete(services,{sessionId:id,confirm:id,reviewed:false,revision:preview.revision}),/重新查看/);passed++;
 await assert.rejects(queuePermanentDelete({...services,sessions:{get:()=>({})}},{sessionId:id,confirm:id,reviewed:true,revision:preview.revision}),/使用中/);passed++;
 await assert.rejects(queuePermanentDelete(services,{sessionId:id,confirm:id,reviewed:true,revision:preview.revision}),/安全的原始/);passed++;
 changed=true;const missing=await previewArchived(services,id);assert.equal(missing.missing,true);passed++;
 const job=await queuePermanentDelete(services,{sessionId:id,confirm:id,reviewed:true,revision:null});assert.equal(job.queued,true);assert.equal(job.deleted,false);passed++;
 assert.equal((await readdir(join(dir,'cache/lumina-maintenance'))).length,1);passed++;
 const routes=[],commands=[];const {apply,listAllSessions}=await import(pathToFileURL(join(root,'lib/index.js')).href);
 const ctx={webServer:{register:r=>{routes.push(r);return ()=>{};}},connection:{fetch:{register:r=>{commands.push(r);return ()=>{};}}},...services};
 apply({inject(_n,fn){fn({get:n=>ctx[n],effect:f=>f()});}});
 assert.equal(routes.length,2);assert(routes.every(r=>typeof r.resource==='function'&&!r.handler));passed++;
 assert(commands.some(r=>r.path.endsWith('/preview'))&&commands.some(r=>r.path.endsWith('/restore')));passed++;
 // The full listing keeps archived rows visible next to active ones, deduplicated across workspaces.
 ctx.workspaceRegistry.list=()=>[{title:'A',sessionIds:[id]},{title:'B',sessionIds:[id]}];
 const all=await listAllSessions(ctx);
 assert.equal(all.length,1);assert.equal(all[0].archived,true);passed++;
 assert(commands.some(r=>r.path.endsWith('/all')));passed++;
 const cross=await commands.find(r=>r.path.endsWith('/preview')).fetch(new Request('http://localhost/api/dsh/lumina-archive/preview?sessionId='+id,{headers:{'sec-fetch-site':'cross-site'}}));assert.equal(cross.status,403);passed++;
 console.log(JSON.stringify({passed,resourceAndArchive:true}));
}finally{await rm(dir,{recursive:true,force:true});}
