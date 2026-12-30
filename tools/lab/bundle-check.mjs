// Run the copied Desktop dsh.cmd or the distribution helpers only inside a
// verified disposable profile. The daily CLI and its user directories are excluded.
import {setup,root,desktop,pkg} from './environment.mjs';
import {join,resolve,relative,isAbsolute,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [mode='version',name='distribution1',folder]=process.argv.slice(2);
assert.ok(['seed','version','install','remove','reinstall','deny','wrong-version','list','legacy-deny','manual'].includes(mode));
const opts=process.argv,synthetic=opts.includes('--data');
const ownedTemp=opts.includes('--owned-temp');
const seed=mode==='seed',peer=opts.includes('--neighbor');
const sampleDelay=Number(opts.find(t=>t.startsWith('--delay='))?.slice(8)||9000);
const box=setup(name,'desktop',root,{plugin:false,fixtures:seed,ownedTemp,stageFixture:seed,
  worktrees:seed,synthetic:seed?sampleDelay:0,approvalTest:seed,
  preserveProfile:!['seed','version','install','deny','wrong-version'].includes(mode)});
const project=fs.realpathSync.native(root);
assert.equal(fs.realpathSync.native(desktop),join(project,'.astra','desktop'));
const cli=join(desktop,'resources/runtime/cli/bin/dsh.cmd');
assert.equal(fs.realpathSync.native(cli),cli);
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const out=join(root,'evidence/ASTRA/MAIN/bundle-'+name);
fs.mkdirSync(out,{recursive:true});
const helpers=mode==='version'||mode==='list'||seed?null:fs.realpathSync.native(resolve(folder));
const staging=helpers&&dirname(dirname(helpers));
const release=staging===join(project,'.astra','pack-final')?'final':staging&&basename(staging);
if(helpers){
 assert.match(release,/^[a-z0-9-]{1,30}$/);
 assert.equal(staging,join(project,'.astra',release==='final'?'pack-final':join('packs',release)));
 assert.equal(dirname(helpers),join(staging,'解压安装 测试'));
}
const rollback=opts.includes('--verify-rollback');
const packageVersion=rollback?'0.0.1-alpha':pkg.version;
const record=rollback?'rollback-'+mode:mode;
if(rollback){
 assert.ok(['manual','list','remove'].includes(mode));
 if(mode==='manual'){
   assert.equal(release,'final');
   const pre=JSON.parse(fs.readFileSync(join(box.profile,'package.json')));
   assert.ok(!pre.dependencies?.[pkg.name]&&!pre.dsh.profile.bundles.includes(pkg.name));
   const from=JSON.parse(fs.readFileSync(join(out,'remove.json')));
   assert.equal(from.version,pkg.version);assert.equal(from.added,false);
 }
}
let command=mode==='version'||mode==='list'||mode==='manual'||seed?cli:join(helpers,mode==='remove'?'Uninstall.cmd':'Install.cmd');
assert.ok(!/["%!\r\n]/.test(command+cli));
const env={...box.env,npm_config_offline:'true',npm_config_fetch_retries:'0',npm_config_store_dir:join(box.lab,'store'),
 npm_config_cache:join(box.lab,'npm'),PNPM_HOME:join(box.lab,'pnpm'),CI:'true',LM_NO_PAUSE:'1'};

// Never let the standalone CLI rely on a renderer/development override.
for(const key of Object.keys(env)){
 if(/^(DSH_DESKTOP_|LUMINA_|DEEPSEEK_API_KEY|NODE_OPTIONS|ELECTRON_)/i.test(key))delete env[key];
}
if(seed){
  const pack=(src,expected)=>{
    const npm=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
    const res=spawnSync(process.execPath,[npm,'pack',src,'--offline','--ignore-scripts','--pack-destination',box.lab,'--json'],
      {env,cwd:box.cwd,encoding:'utf8',windowsHide:true,timeout:25000});
    assert.equal(res.status,0,String(res.stderr).slice(-220));
    const [desc]=JSON.parse(res.stdout);assert.equal(desc.name,expected);
    const tgz=join(box.lab,desc.filename);
    assert.equal(dirname(fs.realpathSync.native(tgz)),box.lab);
    assert.ok(!/["%!\r\n]/.test(tgz));
    return tgz;
  };
  const items=[['@local/lumina-synthetic-lab',join(box.lab,'fixture-src')]];
  if(peer)items.push(['@lab/dsh-neighbor',join(root,'tools/lab/neighbor')]);
  if(opts.includes('--legacy'))items.push(['@local/dsh-client-ui-skin-lumina-amber',join(root,'.astra/base')]);
  const results=[];
  if(opts.includes('--legacy')){
     // Optional test fixture for an older profile whose host peers are supplied
     // by DSH itself. No configuration is added to the released installer.
     const workspace=join(box.profile,'pnpm-workspace.yaml');
     fs.writeFileSync(workspace,'autoInstallPeers: false\n',{flag:'wx'});
  }
  for(const [id,src] of items){
    const tgz=pack(src,id);
    const run=spawnSync(join(process.env.SystemRoot,'System32/cmd.exe'),
      ['/d','/s','/c','""'+cli+'" plugin --profile desktop add "'+tgz+'" --offline --ignore-scripts"'],
      {env,cwd:box.cwd,windowsVerbatimArguments:true,encoding:'utf8',windowsHide:true,timeout:120000});
    if(run.status!==0){
      const summary=String(run.stderr+'\n'+run.stdout).replaceAll(box.lab,'<lab>').replaceAll(project,'<project>').replace(/([A-Z]:\\Users\\)[^\\]+/ig,'$1<user>');
      fs.writeFileSync(join(out,'seed-failure.log'),summary);
      console.log(summary.slice(-620));
      if(opts.includes('--expect-legacy-rejection') && id==='@local/dsh-client-ui-skin-lumina-amber'){
        assert.match(summary,/installation rejected.*0\.8\.0-dev\.2/i);
        assert.match(summary,/restored package\.json/i);
        const manifest=JSON.parse(fs.readFileSync(join(box.profile,'package.json')));
        assert.ok(!manifest.dependencies[id]&&!manifest.dsh.profile.bundles.includes(id));
        console.log('PASS legacy incompatible, DSH restored profile without version exemption');
        process.exit(0);
      }
    }
    assert.equal(run.status,0);
    const manifest=JSON.parse(fs.readFileSync(join(box.profile,'package.json')));
    assert.ok(manifest.dependencies[id].startsWith('file:')&&manifest.dsh.profile.bundles.includes(id));
    assert.ok(!manifest.dsh.profile.bundles.includes(pkg.name));
    results.push({id,digest:hash(tgz),status:run.status});
  }
  fs.writeFileSync(join(out,'seed.json'),JSON.stringify(results,null,2));
  console.log('PASS control profile without suite',results);
  process.exit(0);
}
let args=mode==='version'?'--version':mode==='list'?'plugin --profile desktop list':'"'+cli+'"';
if(mode==='manual'){
 const archive='lumi-ember-dsh-lumina-'+packageVersion+'.tgz';
 const labCache=join(box.local,'LuminaDSH','manual');
 const original=join(helpers,archive);
 assert.match(release,/^[a-z0-9-]{1,30}$/);
 const audit=JSON.parse(fs.readFileSync(join(root,'evidence/ASTRA/MAIN/release-'+release,'manifest.json')));
 assert.equal(audit.version,packageVersion);
 if(rollback)assert.equal(audit.packageSha256,'8f12ad6eb9b1a85ec2ca7455913a60424cc57646dd3c21a8bb3fe6cc519f8636');
 assert.equal(hash(original),audit.packageSha256);
 fs.mkdirSync(labCache,{recursive:true});assert.equal(fs.realpathSync.native(labCache),labCache);
 const copy=join(labCache,archive);assert.ok(!/["%!\r\n]/.test(copy));
 if(!fs.existsSync(copy))fs.copyFileSync(original,copy,fs.constants.COPYFILE_EXCL);
 assert.equal(fs.realpathSync.native(copy),copy);
 assert.equal(hash(copy),audit.packageSha256);
 args='plugin --profile desktop add "'+copy+'" --offline --ignore-scripts';
}
if(mode==='deny'){
 // Do not corrupt a verified candidate. A test-only copy of the real helper
 // sits next to an invalid, synthetic payload with the expected package name.
 const audit=JSON.parse(fs.readFileSync(join(root,'evidence/ASTRA/MAIN/release-'+release,'manifest.json')));
 const broken=join(box.lab,'checksum-test');
 fs.mkdirSync(broken);assert.equal(fs.realpathSync.native(broken),broken);
 assert.equal(hash(command),audit.entries['Install.cmd']);
 const helper=join(broken,'Install.cmd');
 fs.copyFileSync(command,helper,fs.constants.COPYFILE_EXCL);
 assert.equal(hash(helper),audit.entries['Install.cmd']);
 assert.equal(audit.package,'lumi-ember-dsh-lumina-'+pkg.version+'.tgz');
 const damaged=join(broken,audit.package);
 fs.writeFileSync(damaged,'synthetic checksum rejection',{flag:'wx'});
 assert.notEqual(hash(damaged),audit.packageSha256);
 command=helper;
}
if(mode==='wrong-version'){
 const stub=join(box.lab,'dsh.cmd');
 fs.writeFileSync(stub,'@echo off\r\nif "%~1"=="--version" echo 0.3.0\r\nexit /b 0\r\n');args='"'+stub+'"';
}
const run=spawnSync(join(process.env.SystemRoot,'System32/cmd.exe'),['/d','/s','/c','""'+command+'" '+args+'"'],
 {env,cwd:box.cwd,windowsVerbatimArguments:true,encoding:'utf8',windowsHide:true,timeout:160000});
const log=(String(run.stdout)+'\n'+String(run.stderr)+'\n'+String(run.error||'')).replace(/\x1b\[[\d;]*m/g,'')
 .replaceAll(box.lab,'<lab>').replaceAll(project,'<project>').replace(/https?:\/\/\S+/g,'<url>').replace(/([A-Z]:\\Users\\)[^\\]+/ig,'$1<user>');
console.log(mode,run.status,log.slice(-780));
fs.writeFileSync(join(out,record+'.log'),log);
const manifest=JSON.parse(fs.readFileSync(join(box.profile,'package.json')));
if(['deny','wrong-version','legacy-deny'].includes(mode)){
   if(mode==='wrong-version')assert.match(log,/Expected Desktop 0\.4\.0-rc\.1\. Detected 0\.3\.0/);
   if(mode==='deny')assert.match(log,/Archive checksum mismatch/);
   assert.equal(fs.existsSync(join(box.local,'LuminaDSH/packages')),false);
   if(mode==='legacy-deny'){
     assert.match(log,/Legacy Lumina bundle detected/);
     assert.ok(manifest.dsh.profile.bundles.includes('@local/dsh-client-ui-skin-lumina-amber'));
     assert.equal(fs.existsSync(join(box.local,'LuminaDSH/packages')),false);
   }
   assert.ok(run.status!==0&&run.status!==null);assert.ok(!manifest.dependencies?.[pkg.name]);
}else assert.equal(run.status,0);
if(['install','reinstall','manual','remove'].includes(mode)){
 const added=mode!=='remove',dest=join(box.profile,'node_modules',pkg.name);
 assert.equal(manifest.dsh.profile.bundles.includes(pkg.name),added);
 assert.equal(!!manifest.dependencies?.[pkg.name],added);
 assert.equal(fs.existsSync(dest),added);
 const data={version:packageVersion,mode,added,synthetic,code:run.status};
 if(added){
   const physical=fs.realpathSync.native(dest);
   const allowedVirtualStore=relative(join(box.profile,'node_modules','.pnpm'),physical).replaceAll('\\','/');
   assert.ok(physical===dest||/^@lumi-ember\+dsh-lumina@file_[\da-f]{32}\/node_modules\/@lumi-ember\/dsh-lumina$/.test(allowedVirtualStore));
   data.layout=physical===dest?'hoisted':'pnpm-local-virtual-store';
   assert.ok(release,'Unrecognized staging path');
   const audit=JSON.parse(fs.readFileSync(join(root,'evidence/ASTRA/MAIN/release-'+release,'manifest.json')));
   assert.equal(audit.version,packageVersion);
   assert.equal(audit.fileCount,Object.keys(audit.contents).length);
   for(const [file,{bytes,sha256}]of Object.entries(audit.contents)){
     assert.ok(file&&!isAbsolute(file)&&!file.split(/[\\/]/).includes('..'));
     const path=join(physical,file);
     assert.equal(fs.realpathSync.native(path),path);
     assert.equal(fs.statSync(path).size,bytes,file);
     assert.equal(hash(path),sha256,file);
   }
   data.verifiedFiles=audit.fileCount;
   data.stillImages=Object.keys(audit.contents).filter(p=>p.startsWith('assets/stills/lite/')).length;
   assert.equal(data.stillImages,8);
   data.verifiedPackage=audit.packageSha256;
   if(opts.includes('--legacy')) {
     const old='@local/dsh-client-ui-skin-lumina-amber';
     assert.ok(manifest.dsh.profile.bundles.includes(old));
     assert.ok(manifest.dependencies[old].startsWith('file:'));
     assert.equal(JSON.parse(fs.readFileSync(join(box.profile,'node_modules',old,'package.json'))).version,'0.8.0-dev.2');
     data.legacy=old;
   }
   const dep=manifest.dependencies[pkg.name];assert.ok(dep.startsWith('file:'));
   const file=resolve(box.profile,dep.slice(5));
   assert.ok(file.startsWith(box.local+'\\'));data.archiveHash=hash(file);assert.equal(data.archiveHash,data.verifiedPackage);
   data.packageName=JSON.parse(fs.readFileSync(join(dest,'package.json'))).name;
   assert.equal(data.packageName,pkg.name);
   assert.equal(!!manifest.dependencies['@local/lumina-synthetic-lab'],synthetic);
 }
 if(synthetic){
   for(const id of ['@local/lumina-synthetic-lab',...(peer?['@lab/dsh-neighbor']:[])]){
     assert.ok(manifest.dsh.profile.bundles.includes(id));
     const src=resolve(box.profile,manifest.dependencies[id].slice(5));
     assert.equal(dirname(fs.realpathSync.native(src)),box.lab);
     const seedRecord=JSON.parse(fs.readFileSync(join(out,'seed.json'))).find(i=>i.id===id);
     assert.equal(hash(src),seedRecord.digest);
     assert.ok(fs.existsSync(join(box.profile,'node_modules',id,'package.json')));
   }
 }
 fs.writeFileSync(join(out,record+'.json'),JSON.stringify(data,null,2));
}
console.log('PASS bundled '+mode);
