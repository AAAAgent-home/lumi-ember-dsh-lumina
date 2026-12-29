/* Standalone theme controls. No dependency on a community theme manager. */
function mountStandalone(ctx,definition,suite){
 const key='lumina:standalone:v1',listeners=[],urls=new Set();let settings={},audioContext=null,disposed=false;
 try{settings=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
 const defaults=Object.fromEntries(definition.settings.map(s=>[s.key,s.defaultValue]));
 const styleKeys=['--lumina-glass-opacity','--lumina-glass-blur'];const originalStyle=new Map(styleKeys.map(k=>[k,document.body.style.getPropertyValue(k)]));const restoreStyle=()=>{for(const [k,v]of originalStyle){if(v)document.body.style.setProperty(k,v);else document.body.style.removeProperty(k);}};
 let enabled=settings.enabled!==false,values={...defaults,...settings.values};
 const make=(tag,parent,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;parent?.append(n);return n;};
 const listen=(n,e,f)=>{n.addEventListener(e,f);listeners.push(()=>n.removeEventListener(e,f));};
 const controlStyle=make('style',document.head);controlStyle.textContent='#lumina-settings-backdrop{position:fixed;inset:0;z-index:1900;background:var(--dsw-alias-bg-mask-1,color-mix(in srgb,var(--lumina-ink) 28%,transparent));backdrop-filter:var(--dsw-mask-blur,blur(3px))}#lumina-settings{position:fixed;inset:0;z-index:2000;width:min(760px,calc(100vw - 48px));height:fit-content;max-height:calc(100dvh - 96px);margin:auto;overflow:auto;padding:24px;box-sizing:border-box;background:var(--lumina-popup,#11121f);color:var(--lumina-ink,#f6fbfd);border:1px solid var(--lumina-border,#35394c);border-radius:16px;box-shadow:0 24px 72px #0006}#lumina-settings[hidden],#lumina-settings-backdrop[hidden]{display:none}#lumina-settings label{display:flex;justify-content:space-between;gap:12px;margin-block:12px}#lumina-settings .lumina-settings-panel-actions{display:flex;justify-content:flex-end;gap:8px;align-items:center;flex-wrap:wrap}';
 const backdrop=make('div',document.body);backdrop.id='lumina-settings-backdrop';backdrop.hidden=true;
 const panel=make('section',document.body);panel.id='lumina-settings';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','流眄全局设置');
 make('h2',panel,'流眄 · 琥珀回路');make('p',panel,'全局外观 · 会话外观可在侧栏单独覆盖');
 const panelActions=make('div',panel);panelActions.className='lumina-settings-panel-actions';
 const toggle=make('button',panelActions,'停用流眄');toggle.type='button';toggle.setAttribute('aria-pressed','true');
 const close=make('button',panelActions,'关闭');close.type='button';
 let focusBefore=null;
 function hide(){panel.hidden=true;backdrop.hidden=true;focusBefore?.focus?.();}
 function openPanel(){focusBefore=document.activeElement;backdrop.hidden=false;panel.hidden=false;close.focus();}
 listen(close,'click',hide);listen(backdrop,'click',hide);
 const inputs=new Map();
 for(const s of definition.settings){
  if(s.type==='visibility-schedule')continue;
  const label=make('label',panel);make('span',label,s.label);const n=make(s.type==='select'?'select':'input',label);n.dataset.key=s.key;
  if(s.type==='select'){for(const o of s.options){const v=make('option',n,o.label);v.value=o.value;}}
  else{n.type=s.type==='boolean'?'checkbox':'range';if(s.min!==undefined)n.min=s.min;if(s.max!==undefined)n.max=s.max;if(s.step!==undefined)n.step=s.step;}
  const output=s.type==='range'?make('output',label):null;inputs.set(s.key,{n,output,s});
  listen(n,'change',()=>{values[s.key]=s.type==='boolean'?n.checked:s.type==='range'?Number(n.value):n.value;apply();});
 }
 const atmosphere=make('div',document.body);atmosphere.id='lumina-particles';atmosphere.setAttribute('aria-hidden','true');
 for(let i=0;i<12;i++){const p=make('i',atmosphere);p.style.setProperty('--x',String((i*37+11)%100));p.style.setProperty('--delay',`${-i*1.7}s`);}
 const bootSection=make('section',panel);make('h3',bootSection,'启动片头');const bootLabel=make('label',bootSection),bootAuto=make('input',bootLabel);bootAuto.type='checkbox';try{bootAuto.checked=localStorage.getItem('lumina:boot:enabled:v3')==='true';}catch{}bootLabel.append(document.createTextNode('启动时自动播放（默认关闭）'));listen(bootAuto,'change',()=>window.dispatchEvent(new CustomEvent('lumina:boot-setting',{detail:{enabled:bootAuto.checked}})));const bootPreview=make('button',bootSection,'预览片头'),bootStop=make('button',bootSection,'停止片头');bootPreview.type=bootStop.type='button';listen(bootPreview,'click',()=>window.dispatchEvent(new CustomEvent('lumina:boot-preview')));listen(bootStop,'click',()=>window.dispatchEvent(new CustomEvent('lumina:boot-stop')));
 const placeholder=make('p',panel,'动态壁纸待制作；当前仅显示静态封面。');placeholder.className='lumina-placeholder';
 const volumeLabel=make('label',panel);make('span',volumeLabel,'音乐音量');const volume=make('input',volumeLabel);volume.type='range';volume.min='0';volume.max='1';volume.step='.05';volume.value=String(settings.volume??.35);
 const file=make('input',panel);file.type='file';file.accept='audio/*';file.multiple=true;file.setAttribute('aria-label','导入本地音乐');
 const audio=make('audio',panel);audio.controls=true;audio.preload='none';audio.volume=Number(volume.value);audio.loop=settings.loop===true;
 const loopLabel=make('label',panel),loop=make('input',loopLabel);loop.type='checkbox';loop.checked=audio.loop;loopLabel.append(document.createTextNode('单曲循环'));
 const library=make('select',panel);library.setAttribute('aria-label','本地播放列表');
 const soundLabel=make('label',panel),sound=make('input',soundLabel);sound.type='checkbox';sound.checked=settings.typingSound===true;soundLabel.append(document.createTextNode('打字音效（默认关闭）'));
 const mediaStatus=make('p',panel,'音乐不会自动播放；导入文件仅留在本机。');mediaStatus.setAttribute('role','status');
 let db=null;const dbReady=typeof indexedDB==='undefined'?Promise.resolve(null):new Promise(resolve=>{const r=indexedDB.open('lumina-local-media',1);r.onupgradeneeded=()=>r.result.createObjectStore('tracks',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>resolve(null);});
 function addTrack(track){if(disposed)return;const url=URL.createObjectURL(track.blob);urls.add(url);const o=make('option',library,track.name);o.value=url;if(!audio.src)audio.src=url;}
 dbReady.then(d=>{if(disposed){d?.close();return;}db=d;if(!d)return;const r=d.transaction('tracks').objectStore('tracks').getAll();r.onsuccess=()=>r.result.forEach(addTrack);});
 listen(file,'change',async()=>{for(const f of file.files){if(!f.type.startsWith('audio/')||f.size>128*1024*1024){mediaStatus.textContent='仅支持不超过 128 MB 的音频文件。';continue;}const t={id:f.name+':'+f.size+':'+f.lastModified,name:f.name,blob:f};if(db){const tx=db.transaction('tracks','readwrite');tx.objectStore('tracks').put(t);await new Promise(resolve=>{tx.oncomplete=resolve;tx.onerror=resolve;});}addTrack(t);}mediaStatus.textContent=db?'已保存在本机音乐库；点击播放后开始。':'存储不可用：本次导入仅当前窗口有效。';file.value='';});
 listen(library,'change',()=>{audio.pause();audio.src=library.value;});listen(audio,'error',()=>mediaStatus.textContent='音频无法播放，请选择其他本地文件。');
 const persist=()=>{try{localStorage.setItem(key,JSON.stringify({enabled,values,volume:Number(volume.value),loop:loop.checked,typingSound:sound.checked}));}catch{mediaStatus.textContent='设置无法保存，本次窗口内仍可使用。';}};
 listen(volume,'input',()=>{audio.volume=Number(volume.value);persist();});listen(loop,'change',()=>{audio.loop=loop.checked;persist();});listen(sound,'change',persist);
 listen(document,'keydown',e=>{if(e.key==='Tab'&&!panel.hidden){const nodes=[...panel.querySelectorAll('button,input,select,audio')].filter(n=>!n.disabled);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}if(e.key==='Escape'&&!panel.hidden){hide();return;}if(!enabled||!sound.checked||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.key.length!==1||!e.target.closest?.('textarea,[contenteditable=true]'))return;try{audioContext??=new (window.AudioContext||window.webkitAudioContext)();audioContext.resume().catch(()=>{});const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(audioContext.destination);gain.gain.setValueAtTime(.012,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.035);osc.frequency.value=380;osc.start();osc.stop(audioContext.currentTime+.04);}catch{}});
 listen(document,'visibilitychange',()=>{if(document.hidden){audio.pause();audioContext?.suspend();}atmosphere.classList.toggle('paused',document.hidden);});
 function apply(){if(enabled){document.body.style.setProperty('--lumina-glass-opacity',Math.max(80,Math.min(100,Number(values.glassOpacity)||92))+'%');document.body.style.setProperty('--lumina-glass-blur',Math.max(0,Math.min(24,Number(values.glassBlur)||0))+'px');}else restoreStyle();for(const [i,n]of [...atmosphere.children].entries())n.hidden=i>=Number(values.particleCount??6);toggle.textContent=enabled?'停用流眄':'启用流眄';toggle.setAttribute('aria-pressed',String(enabled));window.dispatchEvent(new CustomEvent('lumina:enabled',{detail:{enabled}}));definition.apply(enabled?{values,visibility:{}}:null);atmosphere.hidden=!enabled||values.quiet||values.motion===false;for(const [k,{n,output,s}]of inputs){if(s.type==='boolean')n.checked=values[k]===true;else n.value=String(values[k]);if(output)output.textContent=n.value+(s.unit||'');}if(!enabled){audio.pause();audioContext?.suspend();}persist();}
 listen(toggle,'click',()=>{
  if(!suite){enabled=!enabled;apply();return;}
  const data=suite.getSettings();
  if(data&&!data.error)suite.changeSettings({op:'set',id:'appearance',value:!enabled,revision:data.revision}).catch(e=>suite.report(e.message));
 });
 const reset=make('button',panel,'恢复默认外观');reset.type='button';listen(reset,'click',()=>{values={...defaults};apply();});
 const api={refresh(){definition.apply(enabled?{values,visibility:{}}:null);},get enabled(){return enabled;},setEnabled(next){enabled=next!==false;apply();},open:openPanel,close:hide};window.__luminaGlobalSettings=api;
 apply();ctx.effect(()=>()=>{disposed=true;for(const f of listeners)f();audio.pause();audio.removeAttribute('src');audio.load();audioContext?.close();db?.close();for(const u of urls)URL.revokeObjectURL(u);if(window.__luminaGlobalSettings===api)delete window.__luminaGlobalSettings;backdrop.remove();panel.remove();atmosphere.remove();controlStyle.remove();restoreStyle();},'Lumina integrated settings cleanup');
}
