// Guards the separation of reading from archiving: an unarchived conversation stays readable,
// while the destructive paths keep their archived-only precondition.
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=process.argv[2]||fileURLToPath(new URL('../../',import.meta.url));
const {readConversation,readConversationImage,previewArchived,archivedImage,visibleMessages}=await import(pathToFileURL(join(root,'lib/archive-v2.js')).href);
const id='session-00000000-0000-0000-0000-000000000001';
const other='session-00000000-0000-0000-0000-000000000002';
const event={type:'user/message',surfaceOp:'append',seq:3,data:{message:{role:'user',content:[{type:'text',text:'hello'},{type:'image',attachment:{attachmentId:'a1',mediaType:'image/png'}}]}}};
let passed=0,closed=0;
const services={
 workspaceRegistry:{archivedSessionIds:[id]},
 sessionPersistence:{
  stat:async target=>target===id||target===other?{header:{id:target},sizeBytes:20}:undefined,
  open:async()=>({read:async()=>({events:[event]}),close:()=>closed++}),
 },
 attachments:{readImage:async()=>({ref:{mediaType:'image/png'},data:Buffer.from('fixture')})},
};

// 1. An unarchived conversation is readable without restoring it first.
const open=await readConversation(services,other);
assert.equal(open.missing,false);assert.equal(open.archived,false);assert.equal(open.messages.length,1);passed++;

// 2. An archived conversation reports its archived state so the UI can offer deletion.
const archived=await readConversation(services,id);
assert.equal(archived.archived,true);assert.ok(archived.revision);passed++;

// 3. The archived-only aliases still refuse unarchived ids.
await assert.rejects(previewArchived(services,other),/归档/);passed++;
await assert.rejects(archivedImage(services,other,3,1),/归档/);passed++;

// 4. Reading an unarchived image works, and the handle is always closed.
const before=closed;
const image=await readConversationImage(services,other,3,1);
assert.equal(image.headers.get('Content-Type'),'image/png');
assert.equal(closed,before+1);passed++;

// 5. A missing record is reported, not thrown.
assert.equal((await readConversation(services,'session-00000000-0000-0000-0000-0000000000ff')).missing,true);passed++;

// 6. Malformed ids and bad offsets are still rejected.
await assert.rejects(readConversation(services,'not-a-session'),/无效/);passed++;
await assert.rejects(readConversation(services,id,-1),/分页/);passed++;

console.log('ARCHIVED_READ_SEPARATION_PASS_'+passed);