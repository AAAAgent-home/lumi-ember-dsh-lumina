// Isolated runs require a dedicated home, agents directory, profile, userData and temporary project.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
export const root=fileURLToPath(new URL('../../',import.meta.url));
export const runtime=process.env.LUMINA_RUNTIME||path.join(root,'.astra','runtime');
export const desktop=process.env.LUMINA_DESKTOP||path.join(root,'.astra','desktop');
export const nm=path.join(runtime,'dsh','node_modules','@deepseek-ai');
export const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')));
const dir=p=>{fs.mkdirSync(p,{recursive:true});return p};
const json=(f,d)=>fs.writeFileSync(f,JSON.stringify(d,null,2)+'\n');
export function setup(name,kind='web',source=root,{plugin=true,fixtures=true,worktrees=false,models=true,sampleSize=0,family=false,redirected=false,stageFixture=false,preserveProfile=false,ownedTemp=false,synthetic=0,approvalTest=false}={}){
 if(!/^[a-z][a-z0-9-]{0,40}$/.test(name)||!['desktop','web'].includes(kind))throw Error('Invalid isolated profile');
 const index=path.join(root,'.astra','owned-'+name+'.json');
 let lab=ownedTemp?null:dir(path.join(root,'.astra','lab-'+name));
 if(ownedTemp){
   const tmp=fs.realpathSync.native(process.env.TEMP);
   if(fs.existsSync(index)){
     lab=JSON.parse(fs.readFileSync(index)).root;
     if(path.dirname(lab)!==tmp||!/^lumina-owner-[a-zA-Z0-9]{6}$/.test(path.basename(lab)))throw Error('Unexpected owned lab');
   }else{
     lab=fs.mkdtempSync(path.join(tmp,'lumina-owner-'));
     fs.writeFileSync(index,JSON.stringify({root:lab}),{flag:'wx'});
   }
 }
 const home=path.join(lab,'home'), marker=path.join(lab,'isolation.json');
 if(fs.realpathSync(lab)!==lab)throw Error('Redirected lab');
 if(fs.existsSync(marker)){
   const m=JSON.parse(fs.readFileSync(marker));
   if(m.purpose!=='lumina-synthetic-v1'||m.root!==lab||m.kind!==kind)throw Error('Not a lab created here');
 }else{
   if(fs.readdirSync(lab).length)throw Error('Non-empty lab not owned by this runner');
   json(marker,{purpose:'lumina-synthetic-v1',root:lab,kind});
 }
 const folders=Object.fromEntries(['home','agents','profile','tmp','projects','userData','local','roaming','logs'].map(k=>[k,dir(path.join(lab,k))]));
 for(const folder of Object.values(folders))if(fs.realpathSync(folder)!==folder)throw Error('Redirected '+folder);
 const env={};
 for(const [k,v] of Object.entries(process.env))if(/^(systemroot|windir|path|pathext|comspec|programfiles(\(x86\))?|programdata|processor_architecture|number_of_processors|systemdrive|public|os|lang|username|userdomain)$/i.test(k))env[k]=v;
 Object.assign(env,{DSH_HOME:home,DSH_AGENTS_HOME:folders.agents,DSH_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',LUMINA_LAB:lab,
   HOME:folders.profile,USERPROFILE:folders.profile,LOCALAPPDATA:folders.local,APPDATA:folders.roaming,TEMP:folders.tmp,TMP:folders.tmp,
   XDG_CONFIG_HOME:folders.roaming,XDG_CACHE_HOME:folders.local,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(lab,'gitconfig'),
   DSH_DESKTOP_DSH_DIR:path.join(runtime,'dsh'),DSH_DESKTOP_OPEN_DEVTOOLS:'0',DSH_DESKTOP_PRIMARY_RUNTIME_DIR:path.join(desktop,'resources','runtime','primary-runtime'),
   DSH_DESKTOP_PNPM_ENTRY:path.join(desktop,'resources','runtime','primary-runtime','dependencies','pnpm','bin','pnpm.mjs'),
   DSH_DESKTOP_DIAGNOSTIC_FILE:path.join(lab,'logs','desktop-error.log')});
 for(const sub of ['AppData/Local','AppData/Roaming','AppData/LocalLow','Desktop','Documents','Downloads'])dir(path.join(folders.profile,sub));
 if(redirected&&fixtures)env.LUMINA_LAB_REDIRECTED='1';
 if(family&&fixtures)env.LUMINA_LAB_FAMILY='1';
 if(sampleSize)env.LUMINA_LAB_ROWS=String(sampleSize);
 if(models&&kind==='desktop')env.DEEPSEEK_API_KEY='lumina-isolated-dummy-not-a-credential';
 const cwd=dir(path.join(lab,'projects','sociology')), gitDir=dir(path.join(lab,'projects','git-source'));
 if(fixtures&&!preserveProfile&&!fs.existsSync(path.join(gitDir,'.git'))){
   const git=args=>execFileSync('git',args,{cwd:gitDir,env,windowsHide:true,stdio:'pipe'});
   git(['init','-b','main']);git(['config','user.name','Lumina lab']);git(['config','user.email','lab@example.invalid']);
   fs.writeFileSync(path.join(gitDir,'notes.md'),'base\n');fs.writeFileSync(path.join(gitDir,'.gitignore'),'.agents/\n*.tmp\n');
   git(['add','.']);git(['commit','-m','synthetic baseline']);
   fs.writeFileSync(path.join(gitDir,'notes.md'),'staged\n');git(['add','notes.md']);
   fs.writeFileSync(path.join(gitDir,'notes.md'),'staged\nunstaged\n');
   for(const f of ['选中.txt','excluded.txt','keep.tmp'])fs.writeFileSync(path.join(gitDir,f),f+'\n');
 }
 const profile=dir(path.join(home,'profiles',kind));
 if(preserveProfile){
    if(!fs.existsSync(path.join(profile,'package.json')))throw Error('Expected preinstalled profile');
    return {lab,cwd,env,...folders,profile};
 }
 const bundles=['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app',...(kind==='desktop'?['@deepseek-ai/dsh-desktop-host']:[])];
 const deps={};
 function install(name,version){
    const target=dir(path.join(profile,'node_modules',...name.split('/')));
    if(fs.realpathSync(target)!==target)throw Error('Refusing linked install');
    bundles.push(name);deps[name]=version;return target;
 }
 if(fixtures){
   const name='@local/lumina-synthetic-lab', target=stageFixture?dir(path.join(lab,'fixture-src')):install(name,'1.0.0');
   json(path.join(target,'package.json'),{name,version:'1.0.0',private:true,type:'module',main:'index.mjs',dsh:{bundle:{patch:'./cordis.patch.yml'}}});
   fs.writeFileSync(path.join(target,'cordis.patch.yml'),'- insert:\n    - id: lumina-synthetic-lab\n      name: '+JSON.stringify(name)+'\n');
   fs.copyFileSync(new URL('./fixture.mjs',import.meta.url),path.join(target,'index.mjs'));
   if(synthetic){
     if(!Number.isInteger(synthetic)||synthetic<1||synthetic>60000)throw Error('Synthetic delay out of range');
     const file=path.join(target,'index.mjs');
     fs.copyFileSync(path.join(root,'test/dsh-window-model.mjs'),path.join(target,'model.mjs'));
     const fixture="import {syntheticRef,installSyntheticModel} from './model.mjs';\n"+fs.readFileSync(file,'utf8')
       .replace("{provider:'deepseek-official',model:'deepseek-flash'}","syntheticRef")
       .replace("['workspaceRegistry','sessionPersistence','attachments']","['workspaceRegistry','sessionPersistence','attachments','llm','agents','approval']")
       .replace("seed(inner,root).catch","installSyntheticModel(inner,root,{delay:"+synthetic+(approvalTest?",approvalId:sid(7)":"")+"});\n     seed(inner,root).catch");
     if(!fixture.includes('const ref = syntheticRef;')||!fixture.includes('installSyntheticModel(inner,root'))throw Error('Synthetic model unresolved');
     fs.writeFileSync(file,fixture.replace("'llm','agents','approval'","'llm','agents','approval','sessionQuery'").replace(
       'seed(inner,root).catch','seed(inner,root).then(()=>auditFixture(inner,root)).catch')+
       '\n'+auditFixture.toString()+'\n');
   }
   fs.copyFileSync(path.join(source,'assets','lumina-icon.png'),path.join(lab,'sample.png'));
 }
 if(plugin){
   const manifest=JSON.parse(fs.readFileSync(path.join(source,'package.json')));
   const dest=install(manifest.name,manifest.version);
   for(const sub of ['lib','suite','assets','skin.json','package.json','cordis.patch.yml']){
     fs.cpSync(path.join(source,sub),path.join(dest,sub),{recursive:true,force:true});
   }
 }
 json(path.join(profile,'package.json'),{name:'dsh-profile-'+kind,private:true,dependencies:deps,dsh:{profile:{bundles}}});
 let patch='- id: desktop-product-telemetry\n  disabled: true\n- id: session-title-llm\n  disabled: true\n';
 patch+="- id: llm-deepseek\n  config:\n    baseURL: 'http://127.0.0.1:35819/'\n";
 if(synthetic)patch+="- id: agent-default-model\n  config:\n    provider: lumina-lab-model\n    model: offline\n";
 if(worktrees)patch+="- insert:\n    - id: lumina-lab-worktree\n      name: '@deepseek-ai/dsh-experimental-worktree'\n      config:\n        retainOnArchive: true\n";
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),patch);
 return {lab,cwd,env,...folders,profile};
}


// Read-only diagnostics in marked synthetic runs. Never save conversation content.
async function auditFixture(ctx,root){
 const results=[];
 const query=ctx.get('sessionQuery');
 for(const n of [7,11,12,13,14,15,16,17,18]){
   try{
     const observation=await query.observeSession(sid(n),{projectionMode:'none'});
     try{results.push({n,count:observation.events.length});}finally{observation[Symbol.dispose]();}
   }catch(e){results.push({n,code:e.code,error:String(e.message).slice(0,360),cause:String(e.cause||'').slice(0,330)});}
 }
 await writeFile(join(root,'fixture-observations.json'),JSON.stringify(results,null,2));
}
