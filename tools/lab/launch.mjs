import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import {join} from 'node:path';
import {root,nm,runtime,setup} from './environment.mjs';
export const wait=ms=>new Promise(r=>setTimeout(r,ms));
const clean=s=>s.replace(/\x1b\[[\d;]*m/g,'').replace(/(?:https?|wss?):\/\/[^\s/]+[^\s]*/g,'<address>').replace(/(token|cookie|authorization|secret|password)\s*[=:]\s*\S+/gi,'$1=<hidden>').replace(/\b[A-Za-z0-9_+=/.-]{60,}\b/g,'<hidden>');
export const playwright=createRequire(import.meta.url)('playwright');
export async function launch({kind,name,port=35811,options={},source=root,timeout=65000}){
 const box=setup(name,kind,source,options);
 const desktop=kind==='desktop';
 const log=join(box.logs,'startup.log');
 fs.writeFileSync(log,'');
 const note=s=>{const v=clean(s).replaceAll(box.lab,'<lab>');fs.appendFileSync(log,v);if(/error|fatal|fixture|warn|failed|ready/i.test(v)&&!/^http 200/.test(v))console.log(v.slice(0,380).trim())};
 let child,browser,app,page;
 const finish=async()=>{
   if(browser)await browser.close().catch(()=>{});
   if(app){
     // This test owns the Electron process and its marker. Bound the developer
     // shell's optional task-inspection prompt so test failures cannot leak a lab.
     const race=(p,ms)=>Promise.race([p.catch(()=>{}),wait(ms)]);
     await race(app.evaluate(({app})=>app.quit()),4500);
     const end=Date.now()+10000;
     while(child.exitCode===null&&child.signalCode===null&&Date.now()<end)await wait(200);
     if(child.exitCode===null&&child.signalCode===null){
       note('Lab teardown: waiting for optional Desktop prompt timed out.\n');
       await race(app.evaluate(({app},path)=>{if(!app.isPackaged&&app.getPath('userData')===path)app.exit(0);},box.userData),1700);
       await race(app.close(),3500);
     }
   }
   if(child?.pid&&child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
 };
 try{
   if(desktop){
     app=await playwright._electron.launch({
       executablePath:join(root,'.astra','electron','electron.exe'),cwd:box.cwd,env:box.env,
       args:['--user-data-dir='+box.userData,'--disable-background-networking','--disable-component-update','--lang=zh-CN',runtime],timeout
     });
     child=app.process();
     if(options.observeWall)await app.context().addInitScript(options.observeWall);
     const isolation=await app.evaluate(({app})=>({packaged:app.isPackaged,userData:app.getPath('userData'),path:app.getAppPath(),home:process.env.DSH_HOME,desktop:app.getVersion()}));
     if(isolation.userData!==box.userData||isolation.home!==box.home||isolation.packaged)throw Error('Desktop isolation failure');
     note('Desktop '+JSON.stringify(isolation)+'\n');
     child.stderr?.on('data',b=>note(b.toString()));child.stdout?.on('data',b=>note(b.toString()));
     app.on('console',m=>note('[electron] '+m.text()+'\n'));
     page=await app.firstWindow({timeout});
     if(options.models===false){
       // A stock Desktop with no account opens an extra welcome window.
       // Use only the official "later" option. Do not populate the key field.
       const until=Date.now()+timeout;
       let advanced=false;
       while(Date.now()<until){
         const current=app.windows().filter(p=>!p.isClosed());
         const primary=current.find(p=>p.url().startsWith('dsh-app://app/'));
         if(primary){page=primary;break;}
         const welcome=current.find(p=>p.url().endsWith('/renderer/welcome.html'));
         if(!advanced&&welcome){
            const view=await app.browserWindow(welcome);
            await view.evaluate(w=>{w.setFocusable(false);w.setSkipTaskbar(true);});await view.dispose();
            await welcome.locator('button#api-key').click({timeout:18000});
            await welcome.locator('button#skip-key').waitFor();
            if(await welcome.locator('input#key-input').inputValue()!=='')throw Error('Isolated welcome unexpectedly prefilled');
            const proof=join(root,'evidence','ASTRA','MAIN','welcome-'+name);
            fs.mkdirSync(proof,{recursive:true});
            await welcome.screenshot({path:join(proof,'offline.png'),scale:'css'});
            await welcome.locator('button#skip-key').click({timeout:18000});
            advanced=true;
            note('Isolated welcome: skipped API key, no sign-in.\n');
         }
         await wait(180);
       }
       if(page.isClosed()||!page.url().startsWith('dsh-app://app/'))throw Error('No isolated workspace after welcome');
     }
     if(!process.argv.includes('--native-focus')&&!process.argv.includes('--isolated-desktop')){
       // CDP drives the copied test app. Do not receive the user's keystrokes.
       const window=await app.browserWindow(page);
       await window.evaluate(w=>{w.setFocusable(false);w.setSkipTaskbar(true);});
       await window.dispose();
     }
   }else{
     let address;
     child=spawn(process.execPath,[join(nm,'dsh','lib','bin.js'),'--profile','web','--no-open','--host','127.0.0.1','--port',String(port)],{cwd:box.cwd,env:box.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
     const collect=b=>{
       const msg=b.toString().replace(/\x1b\[[\d;]*m/g,'');
       const m=msg.match(new RegExp('http://127[.]0[.]0[.]1:'+port+'/[^\\s]+'));
       if(m)address=m[0];
       note(msg);
     };
     child.stdout.on('data',collect);child.stderr.on('data',collect);
     const end=Date.now()+timeout;
     while(!address&&child.exitCode===null&&Date.now()<end)await wait(200);
     if(!address)throw Error('No isolated startup URL, exit '+child.exitCode);
     browser=await playwright.chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
     const context=await browser.newContext({locale:'zh-CN',viewport:{width:1360,height:860},permissions:['clipboard-read','clipboard-write']});
     page=await context.newPage();
     await page.goto(address,{waitUntil:'domcontentloaded'});
   }
   page.on('pageerror',e=>note('pageerror '+e.stack+'\n'));
   page.on('console',m=>{if(/warn|error/.test(m.type())||/lumina/.test(m.text()))note('client '+m.type()+' '+m.text()+'\n')});
   page.on('response',res=>{if(res.status()>=400||res.url().includes('lumina'))note('http '+res.status()+' '+new URL(res.url()).pathname+'\n')});
   return {box,child,page,browser,app,finish,note};
 }catch(e){await finish();throw new Error(clean(e.stack||e.message));}
}

