// Local-only audio. Opening the appearance panel lists the saved keys.
// Only an explicitly selected track is loaded into a player.
function createLuminaAudio({section,make,listen,settings,save}){
 const label=(name)=>{const l=make('label',section);make('span',l,name);return l;};
 const volume=make('input',label('播放音量'));
 volume.type='range';volume.min='0';volume.max='1';volume.step='.05';
 volume.value=String(settings.volume??.35);
 const file=make('input',label('导入本地音乐'));
 file.type='file';file.accept='audio/*';file.multiple=true;
 const library=make('select',label('本地播放列表'));
 const placeholder=make('option',library,'选择一首本地音乐');placeholder.value='';
 const audio=make('audio',section);audio.controls=true;audio.preload='none';audio.volume=Number(volume.value);
 const loop=make('input',label('单曲循环'));loop.type='checkbox';loop.checked=audio.loop=settings.loop===true;
 const sound=make('input',label('输入框打字音效'));sound.type='checkbox';sound.checked=settings.typingSound===true;
 const status=make('p',section,'默认静音。音乐仅保存在本机，选择曲目后点击播放。');status.setAttribute('role','status');
 let context,db,ready,disposed=false,activeURL='',pending=0;
 const memory=new Map(),keys=new Map();
 const note=message=>{if(!disposed)status.textContent=message;};
 const add=(id,name)=>{
   if(disposed||keys.has(id))return;
   const opt=make('option',library,name);
   opt.value=id;keys.set(id,opt);
 };
 function open(){
   if(ready)return ready;
   ready=new Promise(resolve=>{
     if(typeof indexedDB==='undefined')return resolve(null);
     try{
       const req=indexedDB.open('lumina-local-media',1);
       req.onupgradeneeded=()=>req.result.createObjectStore('tracks',{keyPath:'id'});
       req.onblocked=req.onerror=()=>resolve(null);
       req.onsuccess=()=>{
         if(disposed){req.result.close();return resolve(null);}
         db=req.result;
         db.onversionchange=()=>{db?.close();db=null;};
         try{
           const read=db.transaction('tracks','readonly').objectStore('tracks').openKeyCursor();
           read.onsuccess=()=>{
             if(disposed)return resolve(null);
             const cursor=read.result;
             if(!cursor)return resolve(db);
             const id=String(cursor.primaryKey);add(id,id.replace(/:\d+:\d+$/,''));cursor.continue();
           };
           read.onerror=()=>resolve(db);
         }catch{resolve(null);}
       };
     }catch{resolve(null);}
   });
   return ready;
 }
 const store=track=>new Promise(resolve=>{
   if(!db||disposed)return resolve(false);
   try{
     const tx=db.transaction('tracks','readwrite');
     tx.oncomplete=()=>resolve(true);tx.onerror=tx.onabort=()=>resolve(false);
     tx.objectStore('tracks').put(track);
   }catch{resolve(false);}
 });
 const get=id=>new Promise(resolve=>{
   if(memory.has(id))return resolve(memory.get(id));
   if(!db||disposed)return resolve(null);
   try{
     const req=db.transaction('tracks','readonly').objectStore('tracks').get(id);
     req.onsuccess=()=>resolve(req.result?.blob);req.onerror=()=>resolve(null);
   }catch{resolve(null);}
 });
 function release(){
   audio.pause();audio.removeAttribute('src');audio.load();
   if(activeURL)URL.revokeObjectURL(activeURL);
   activeURL='';
 }
 async function select(id){
   const ticket=++pending;
   release();
   if(!id)return;
   const blob=await get(id);
   if(disposed||ticket!==pending)return;
   if(!(blob instanceof Blob))return note('无法读取所选曲目，请重新导入。');
   activeURL=URL.createObjectURL(blob);
   audio.src=activeURL;
 }
 listen(file,'change',async()=>{
   const tracks=[...file.files];file.value='';
   await open();
   let saved=0,temporary=0,skipped=0,first;
   for(const f of tracks){
     if(disposed)return;
     if(!f.type.startsWith('audio/')||f.size>128*1024*1024){skipped++;continue;}
     const track={id:f.name+':'+f.size+':'+f.lastModified,name:f.name,blob:f};
     if(await store(track)){saved++;memory.delete(track.id);}
     else if(!disposed){memory.set(track.id,f);temporary++;}
     add(track.id,f.name);first??=track.id;
   }
   if(disposed)return;
   if(first&&!library.value){library.value=first;await select(first);}
   note(['已保存 '+saved+' 首',temporary?'限当前窗口 '+temporary+' 首':'',
     skipped?'已跳过 '+skipped+' 项，仅支持 128 MB 以内的音频':''].filter(Boolean).join(' · '));
 });
 listen(library,'change',()=>void select(library.value));
 listen(audio,'error',()=>{if(activeURL)note('音频无法播放，请选择其他本地文件。');});
 listen(volume,'input',()=>{audio.volume=Number(volume.value);save();});
 listen(loop,'change',()=>{audio.loop=loop.checked;save();});listen(sound,'change',save);
 function type(e){
   if(!sound.checked||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.key.length!==1)return;
   const target=e.target;
   if(!target.closest?.('textarea,[contenteditable=true]')||!target.closest('[class*="_composer"],[data-dsh-composer]'))return;
   try{
     context??=new (window.AudioContext||window.webkitAudioContext)();
     context.resume().catch(()=>{});
     const osc=context.createOscillator(),gain=context.createGain();
     osc.connect(gain);gain.connect(context.destination);
     gain.gain.setValueAtTime(.012,context.currentTime);
     gain.gain.exponentialRampToValueAtTime(.0001,context.currentTime+.035);
     osc.frequency.value=380;osc.start();osc.stop(context.currentTime+.04);
   }catch{}
 }
 return {
   values:()=>({volume:Number(volume.value),loop:loop.checked,typingSound:sound.checked}),
   open,note,type,pause(){audio.pause();context?.suspend().catch(()=>{});},
   dispose(){disposed=true;pending++;release();context?.close().catch(()=>{});db?.close();memory.clear();keys.clear();},
 };
}
