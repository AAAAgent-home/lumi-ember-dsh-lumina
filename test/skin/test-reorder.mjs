// Guards the reorder path: it only changes the stored order, never a path or a session file.
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=process.argv[2]||fileURLToPath(new URL('../../',import.meta.url));
const {reorderWorkspace,reorderSession}=await import(pathToFileURL(join(root,'lib/index.js')).href);
const wsA='session-00000000-0000-0000-0000-0000000000a1';
const wsB='session-00000000-0000-0000-0000-0000000000b1';
const sesX='session-00000000-0000-0000-0000-0000000000x1';
const sesY='session-00000000-0000-0000-0000-0000000000y1';
let passed=0;

// A registry whose order we can observe. insertBefore reorders the stored list.
function makeRegistry(){
 const order=[wsA,wsB];
 return {
  list:()=>order.map(id=>({id,sessionIds:[],title:id})),
  get:id=>order.includes(id)?{id,sessionIds:[],insertSessionBefore:async()=>{}}:undefined,
  archivedSessionIds:[],
  insertBefore:async(id,before)=>{
   if(!order.includes(id))throw Object.assign(new Error('workspace not found'),{status:404});
   if(before!==undefined&&!order.includes(before))throw Object.assign(new Error('anchor not found'),{status:404});
   const without=order.filter(candidate=>candidate!==id);
   const at=before===undefined?without.length:without.indexOf(before);
   const next=[...without.slice(0,at),id,...without.slice(at)];
   order.length=0;order.push(...next);
   return [...order];
  },
 };
}

// 1. Workspace reorder returns the new stored order.
const registry=makeRegistry();
const services={workspaceRegistry:registry};
const result=await reorderWorkspace(services,wsB,wsA);
assert.deepEqual(result.workspaceIds,[wsB,wsA]);passed++;

// 2. Omitted anchor appends to the end.
const registry2=makeRegistry();
const appended=await reorderWorkspace({workspaceRegistry:registry2},wsA);
assert.deepEqual(appended.workspaceIds,[wsB,wsA]);passed++;

// 3. Malformed ids are rejected before touching the registry.
await assert.rejects(reorderWorkspace({workspaceRegistry:makeRegistry()},'bad id'),/无效/);passed++;
await assert.rejects(reorderWorkspace({workspaceRegistry:makeRegistry()},wsA,wsA),/自身/);passed++;

// 4. A host without the reorder service reports unavailability, not a crash.
await assert.rejects(reorderWorkspace({workspaceRegistry:{list:()=>[],get:()=>undefined}},wsA),/排序服务/);passed++;

// 5. Session reorder validates the workspace and refuses an unknown one.
const sessionServices={workspaceRegistry:{get:id=>id===wsA?{id,sessionIds:[],insertSessionBefore:async()=>{}}:undefined}};
const moved=await reorderSession(sessionServices,wsA,sesX,sesY);
assert.equal(moved.sessionId,sesX);passed++;
await assert.rejects(reorderSession(sessionServices,wsB,sesX),/不存在/);passed++;

// 6. Session reorder rejects a malformed session id and a self anchor.
// SESSION_ID allows 3-160 word chars, so use an id with an illegal character.
await assert.rejects(reorderSession(sessionServices,wsA,'bad id!'),/无效/);passed++;
await assert.rejects(reorderSession(sessionServices,wsA,sesX,sesX),/自身/);passed++;

console.log('REORDER_PASS_'+passed);