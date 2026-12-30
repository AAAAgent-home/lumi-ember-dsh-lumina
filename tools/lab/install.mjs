import fs from 'node:fs';
import {join,resolve,relative,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setup,root,pkg} from './environment.mjs';
const [action='add',name='trialinstall',file]=process.argv.slice(2).filter(v=>v!=='--owned-temp');
const kind='desktop',ownedTemp=process.argv.includes('--owned-temp');
const box=setup(name,kind,root,{plugin:false,fixtures:false,preserveProfile:action!=='add',ownedTemp});
const dir=box.profile,dest=join(dir,'node_modules',...pkg.name.split('/'));
const manifest=()=>JSON.parse(fs.readFileSync(join(dir,'package.json')));
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const output=join(root,'evidence','ASTRA','MAIN','install-'+name);
fs.mkdirSync(output,{recursive:true});
const clean=s=>s.replace(/\x1b\[[\d;]*m/g,'').replaceAll(box.lab,'<lab>').replaceAll(root,'<project>').replace(/https?:\/\/\S+/g,'<registry>').replace(/([A-Z]:\\Users\\)[^\\]+/ig,'$1<user>');
const before=manifest();
const staged=join(root,'.astra','packs','final-'+pkg.version.replace(/[^a-z0-9-]/g,'-'),pkg.name.replace(/^@/,'').replace('/','-')+'-'+pkg.version+'.tgz');
const args=action==='remove'?['remove',pkg.name]:['add',resolve(file||staged),'--offline','--ignore-scripts'];
if(!['add','upgrade','remove'].includes(action))throw Error('invalid test action');
if(action==='add')fs.writeFileSync(join(dir,'pnpm-workspace.yaml'),'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n');
if(!fs.existsSync(join(dir,'pnpm-workspace.yaml')))throw Error('Invalid isolated profile');
const env={...box.env,npm_config_offline:'true',npm_config_fetch_retries:'0',npm_config_store_dir:join(box.lab,'store'),
 npm_config_cache:join(box.lab,'npm'),PNPM_HOME:join(box.lab,'pnpm'),CI:'true'};
const cmd=['--expose-internals',join(root,'tools/lab/desktop-cli.mjs'),'plugin','--profile','desktop',...args];
const run=spawnSync(process.execPath,cmd,{env,cwd:box.cwd,encoding:'utf8',windowsHide:true,timeout:90000});
const log=clean(String(run.stdout)+'\n'+String(run.stderr)+'\n'+(run.error||''));
console.log(log.slice(-1170));
fs.writeFileSync(join(output,action+'.log'),log);
assert.equal(run.status,0);
const after=manifest(),enabled=after.dsh.profile.bundles.includes(pkg.name);
const spec=after.dependencies?.[pkg.name];
const result={action,version:pkg.version,code:run.status,enabled,spec:spec?.split(/[\\/]/).at(-1),bundles:after.dsh.profile.bundles};
for(const other of before.dsh.profile.bundles.filter(k=>k!==pkg.name))assert.ok(after.dsh.profile.bundles.includes(other));
if(action==='remove'){
  assert.equal(enabled,false);assert.ok(!spec);assert.equal(fs.existsSync(dest),false);
}else{
  assert.ok(enabled&&spec);assert.ok(!spec.startsWith('link:'));
  assert.equal(fs.realpathSync(dest),dest);
  const m=JSON.parse(fs.readFileSync(join(dest,'package.json')));
  assert.equal(m.version,pkg.version);assert.equal(m.name,pkg.name);
  for(const rel of ['lib/index.js','lib/client.js','suite/server.js','assets/suite.css'])assert.equal(digest(join(root,rel)),digest(join(dest,rel)));
  result.digest=digest(args[1]);result.bytes=fs.statSync(args[1]).size;
}
fs.writeFileSync(join(output,action+'.json'),JSON.stringify(result,null,2));
console.log('OFFICIAL_CLI_OK',JSON.stringify(result));
