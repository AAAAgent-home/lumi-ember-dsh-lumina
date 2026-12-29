import {setup,root} from './environment.mjs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const box=setup('check','desktop',root,{plugin:false,fixtures:false,models:false});
const run=spawnSync(join(root,'.astra','electron','electron.exe'),['--user-data-dir='+box.userData,'--disable-background-networking','--disable-component-update',join(root,'tools','lab','check.cjs')],{env:box.env,cwd:box.cwd,windowsHide:true,timeout:15000,encoding:'utf8'});
console.log(run.stdout,run.stderr,run.status);
const paths=JSON.parse(run.stdout.split('ISOLATION ')[1].split('\n')[0]);
if(paths.packaged||paths.userData!==box.userData||!paths.logs.startsWith(box.lab)||!paths.temp.startsWith(box.lab))throw Error('Unexpected Electron home');
