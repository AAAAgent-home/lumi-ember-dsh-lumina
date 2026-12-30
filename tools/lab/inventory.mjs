// List only specifically named lab profiles. This verifier has NO deletion operation.
// The separate PowerShell remover rechecks a reviewed list, ancestry and live processes.
import {root} from './environment.mjs';
import {join,basename,dirname,resolve,relative,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {zstdDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
const area=join(root,'.astra'),temp=fs.realpathSync.native(tmpdir());
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const json=file=>JSON.parse(read(file));
const hash=value=>createHash('sha256').update(value).digest('hex');
const must=(condition,message)=>{if(!condition)throw Error(message);};
const real=file=>fs.realpathSync.native(file);
const inside=(root,file)=>{const rel=relative(root,resolve(file));return !!rel&&!rel.startsWith('..')&&!isAbsolute(rel);};
const expectedOwners={
 A:'589C5FD0E1A6DF020366710E4B018B20B10E0939C06445BA3328BD4DA657A9AB',
 B:'A5338D955B09046EC0B16F3A9625B7955C763AAE07DC722E474E6078745F932F',
 C:'2515C825F2D73AA367D6532E439F021D2C59AF7080571A2CA42A679F09273A31'
};
const batch=process.argv[2];
assert.match(batch,/^batch[0-9]{2}$/);
const input=json(join(area,batch+'.json'));
const targets=[];
for(const owner of input.teams||[]){
 const file=join(area,owner,'cleanup.json');
 assert.ok(Object.hasOwn(expectedOwners,owner));
 assert.equal(hash(fs.readFileSync(file)).toUpperCase(),expectedOwners[owner]);
 for(const row of json(file)){
   assert.equal(row.owner,owner);
   const dir=row.root,where=dirname(dir);
   let lab=dir;
   if(where===temp){
      if(owner==='A'){
        assert.match(basename(dir),/^lumina-astra-a6-[a-zA-Z0-9]{6}$/);
        assert.equal(row.marker,join(dir,'a6-owner.txt'));
        const name=read(row.marker).trim();assert.match(name,/^a6-(probe[234]|run1(guard|plain)?)$/);
        lab=join(dir,'.astra','lab-'+name);
      }else{
        assert.equal(owner,'C');assert.match(basename(dir),/^lmc4-[a-zA-Z0-9]{6}$/);
        assert.equal(row.marker,join(dir,'c4-owner.json'));
        const m=json(row.marker);assert.equal(m.owner,owner);assert.equal(m.root,dir);
        lab=join(dir,'.astra','lab-trees');
      }
   }else{
      const prefix=owner==='A'?'A/src/.astra':'C/src/.astra/c2/.astra';
      assert.equal(where,join(area,prefix));
      assert.match(basename(dir),owner==='A'?/^lab-a[3456]-[a-z0-9]+$/:/^lab-fork-[a-z0-9]+$/);
      assert.equal(row.marker,join(dir,'isolation.json'));
   }
   targets.push({dir,lab,owner,tag:owner+'-'+basename(lab)+'-'+hash(dir).slice(0,6)});
 }
}
// The workers deliver exact, per-task root inventories. Recheck every
// marker, physical parent and record header using the same path as MAIN.
for(const worker of input.round3||[]){
  const {owner,root:lab,markerSha256}=worker;
  assert.ok(owner==='A3'||owner==='B3');
  const base=join(area,'r3',owner[0],'src','.astra');
  const name=basename(lab);
  assert.equal(lab,resolve(lab));
  assert.ok(dirname(lab)===base||owner==='A3'&&dirname(lab)===join(base,'ui','.astra'));
  assert.match(name,owner==='A3'?/^lab-a3-[a-z0-9-]+$/:/^lab-(?:b3w?-[a-z0-9-]+|b3s-signal0[12])$/);
  const marker=join(lab,'isolation.json');
  assert.equal(real(marker),marker);assert.equal(real(lab),lab);
  assert.deepEqual(json(marker),{purpose:'lumina-synthetic-v1',root:lab,kind:'web'});
  assert.equal(hash(fs.readFileSync(marker)),markerSha256);
  targets.push({dir:lab,lab,owner,tag:name.slice(4)});
}
if(input.a9Search===true){
 const lab=join(area,'A','A9','.astra','lab-a9-search');
 const marker=join(lab,'isolation.json');
 assert.deepEqual(json(marker),{purpose:'lumina-synthetic-v1',root:lab,kind:'web'});
 targets.push({dir:lab,lab,owner:'A9',tag:'a9-search'});
}
for(const name of input.main){
 assert.match(name,/^[a-z][a-z0-9-]{0,40}$/);
 const ptr=join(area,'owned-'+name+'.json');
 let lab=join(area,'lab-'+name);
 if(fs.existsSync(ptr)){
   lab=json(ptr).root;
   assert.equal(dirname(lab),temp);assert.match(basename(lab),/^lumina-owner-[a-zA-Z0-9]{6}$/);
 }
 targets.push({dir:lab,lab,owner:'MAIN',tag:name,pointer:fs.existsSync(ptr)?ptr:undefined});
}
assert.ok(targets.length);assert.equal(new Set(targets.map(row=>row.dir.toLowerCase())).size,targets.length);
const verified=[],issues=[];
for(const item of targets){
 const {dir,lab,tag,owner}=item;
 try{
   assert.equal(real(dir),dir);assert.equal(real(lab),lab);
   const marker=join(lab,'isolation.json');
   assert.equal(real(marker),marker);
   const m=json(marker);
   assert.equal(m.purpose,'lumina-synthetic-v1');assert.equal(real(m.root),lab);
   assert.ok(['desktop','web'].includes(m.kind));
   const sessions=join(lab,'home','sessions'),directoryIds=new Set(),recordIds=new Set();
   let files=0,bytes=0,links=0,indexFiles=0,attachments=0;
   const junctions=[];
   const fingerprint=createHash('sha256');
   const walk=current=>{
      for(const child of fs.readdirSync(current,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
        const path=join(current,child.name);
        must(inside(dir,path),'boundary');
        const stat=fs.lstatSync(path);
        if(stat.isSymbolicLink()||child.isSymbolicLink()){
          // Never follow a junction while traversing. The only recognized
          // destinations are normal directories inside this very same lab.
          const link=relative(lab,path).replaceAll('\\','/');
          const webCache='profile/AppData/Local/Microsoft/Windows/INetCache/';
          const modules='home/profiles/desktop/node_modules/';
          let to;
          if(/^pnpm\/store\/v11\/projects\/[a-f0-9]{32}$/.test(link))to=join(lab,'home','profiles','desktop');
          else if(owner==='MAIN'&&item.pointer&&link===webCache+'Content.IE5')to=join(lab,webCache,'IE');
          else if(owner==='MAIN'&&item.pointer&&link===modules+'@local/lumina-synthetic-lab'){
            to=real(path);
            must(/^\.pnpm\/@local\+lumina-synthetic-lab_[a-f0-9]{32}\/node_modules\/@local\/lumina-synthetic-lab$/.test(
              relative(join(lab,modules),to).replaceAll('\\','/')),'unexpected synthetic pnpm target');
          }else if(owner==='MAIN'&&tag.startsWith('r3-')&&item.pointer&&link===modules+'@lumi-ember/dsh-lumina'){
            to=real(path);
            must(/^\.pnpm\/@lumi-ember\+dsh-lumina@file_[a-f0-9]{32}\/node_modules\/@lumi-ember\/dsh-lumina$/.test(
              relative(join(lab,modules),to).replaceAll('\\','/')),'unexpected Lumina pnpm target');
          }else if(owner==='MAIN'&&tag.startsWith('r3-')&&item.pointer&&link===modules+'@lab/dsh-neighbor'){
            to=real(path);
            const neighbor='.pnpm/@lab+dsh-neighbor@file+..+..+..+lab-dsh-neighbor-1.0.0.tgz/node_modules/@lab/dsh-neighbor';
            must(to===join(lab,modules,neighbor),'unexpected neighbor pnpm target');
          }else throw Error('unexpected link or junction: '+link);
          must(inside(lab,to)&&real(path)===to&&real(to)===to&&fs.lstatSync(to).isDirectory(),'unexpected link destination');
          junctions.push({path,to});continue;
        }
        if(child.isDirectory()){
          must(real(path)===path,'redirected directory: '+relative(dir,path));
          if(inside(sessions,path)&&/^session-/.test(child.name)){
            assert.match(child.name,/^session-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
            must(!directoryIds.has(child.name),'duplicate session');directoryIds.add(child.name);
          }
          walk(path);continue;
        }
        must(stat.isFile(),'special file');
        files++;bytes+=stat.size;
        if(stat.nlink>1)links++;
        if(inside(join(lab,'home','attachments'),path))attachments++;
        if(inside(join(lab,'home','cache'),path))indexFiles++;
        fingerprint.update(JSON.stringify([relative(dir,path),stat.size,stat.mtimeMs]));
        if(child.name==='.git'){
          const target=read(path).match(/^gitdir: (.+)$/m)?.[1];
          must(target&&inside(dir,resolve(current,target.trim())),'worktree points outside lab');
        }
        if(inside(sessions,path)&&/^session\.v\d+\.jsonl(?:\.zstd)?$/.test(child.name)){
          const b=fs.readFileSync(path);
          const unpacked=child.name.endsWith('.zstd')?zstdDecompressSync(b,{maxOutputLength:67108864}):b;
          const h=JSON.parse(unpacked.toString('utf8').split('\n',1)[0]);
          must(h.type==='session'&&h.id===basename(current)&&h.version===4,'session identity mismatch');
          const folder=h.cwd;
          const acceptable=typeof folder==='string'&&isAbsolute(folder)&&(inside(lab,folder)||inside(m.root,folder));
          must(acceptable,'record with non-lab working directory');
          recordIds.add(h.id);
        }
      }
   };
   walk(dir);
   must([...directoryIds].every(id=>recordIds.has(id)),'session without validated header');
   const data={...item,junctions,files,bytes,links,indexFiles,attachments,sessionCount:recordIds.size,
      marker,markerHash:hash(fs.readFileSync(marker)),fingerprint:fingerprint.digest('hex')};
   verified.push(data);
 }catch(e){issues.push({tag,code:e.code||'guard',error:String(e.message).slice(0,250)});}
}
const plan={batch,verified,issues};
const output=join(area,batch+'-plan.json');
fs.writeFileSync(output,JSON.stringify(plan,null,2)+'\n');
console.log(JSON.stringify({batch,inputs:targets.length,verified:verified.length,files:verified.reduce((n,r)=>n+r.files,0),
 records:verified.reduce((n,r)=>n+r.sessionCount,0),issues:issues.slice(0,6),digest:hash(fs.readFileSync(output))},null,2));
if(issues.length)process.exitCode=1;
