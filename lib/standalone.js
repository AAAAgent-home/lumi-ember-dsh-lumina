/* Scope and the active outfit come first. Secondary choices reuse --la-* and
   the existing 8/12/16 px spacing. One close action, one native modal. */
function mountStandalone(ctx,definition,suite){
 const key='lumina:standalone:v1',listeners=[],inputs=new Map(),cards=new Map(),sections=new Map();
 let stored={},disposed=false,focusBefore=null,scrollFrame=0,dragFrame=0;
 let context=null,inSession=false,saveStatus='本机自动保存',previewFocus=null;
 try{stored=JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{}
 const defaults=Object.fromEntries(definition.settings.map(s=>[s.key,s.defaultValue]));
 const styleKeys=['--lumina-glass-opacity','--lumina-glass-blur'];
 const originalStyle=new Map(styleKeys.map(k=>[k,document.body.style.getPropertyValue(k)]));
 const restoreStyle=()=>{for(const [k,v]of originalStyle){if(v)document.body.style.setProperty(k,v);else document.body.style.removeProperty(k);}};
 let enabled=stored.enabled!==false,values={...defaults,...stored.values};
 function make(tag,parent,text){
   const el=document.createElement(tag);if(text)el.textContent=text;parent?.append(el);return el;
 }
 function button(parent,name,action){
   const b=make('button',parent,name);b.type='button';listen(b,'click',action);return b;
 }
 function listen(node,event,fn,options){
   node.addEventListener(event,fn,options);listeners.push(()=>node.removeEventListener(event,fn,options));
 }
 function persist(changed=true){
   try{
     const text=JSON.stringify({enabled,values,...audio.values()});
     localStorage.setItem(key,text);
     if(localStorage.getItem(key)!==text)throw Error();
     saveStatus=changed?'已保存到本机':'本机自动保存';
   }catch{saveStatus='未保存 · 请检查本机存储';refreshScope();return;}
   refreshScope();
   window.dispatchEvent(new CustomEvent('lumina:look-persisted'));
 }
 const motionOK=()=>!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches&&(!suite||suite.getSettings()?.motion==='auto');
 const panel=make('dialog',document.body);panel.id='lumina-settings';panel.hidden=true;
 panel.setAttribute('aria-labelledby','lm-appearance-title');panel.setAttribute('aria-modal','true');
 const header=make('header',panel),heading=make('div',header);
 const title=make('h2',heading,'全局外观');title.id='lm-appearance-title';
 const feedback=make('p',heading);feedback.setAttribute('role','status');
 const actions=make('div',header);actions.className='lumina-settings-panel-actions';
 const sessionButton=button(actions,'当前会话外观',openSession);
 sessionButton.className='lm-ap-scope';sessionButton.setAttribute('aria-controls','lm-ap-session');
 const back=button(actions,'返回全局外观',()=>backToGlobal());back.className='lm-ap-scope';back.hidden=true;
 const toggle=button(actions,'停用外观',()=>{
   if(!suite){enabled=!enabled;apply();return;}
   const data=suite.getSettings();
   if(data&&!data.error)suite.changeSettings({op:'set',id:'appearance',value:!enabled,revision:data.revision}).catch(e=>feedback.textContent=e.message);
 });
 const close=button(actions,'关闭',hide);close.className='lm-ap-close';
 const region=make('div',panel);region.className='lm-ap-region';
 const nav=make('nav',region);nav.setAttribute('aria-label','外观分类');
 const body=make('div',region);body.className='lm-ap-scroll';body.tabIndex=0;
 body.setAttribute('aria-label','外观选项');
 const session=make('div',panel);session.id='lm-ap-session';session.className='lumina-appearance-dialog';session.hidden=true;
 const sessionSummary=make('div',session);sessionSummary.className='lm-ap-current';
 const sessionArt=make('img',sessionSummary);sessionArt.alt='';sessionArt.decoding='async';
 const current=make('div',sessionSummary);
 const currentTitle=make('strong',current),currentOutfit=make('p',current),currentScene=make('p',current),currentDetails=make('p',current);
 const sessionControls=make('div',session);sessionControls.id='lm-ap-session-controls';
 const notifyRuntime=open=>window.dispatchEvent(new CustomEvent('lumina:global-appearance',{detail:{open}}));
 function scope(on){
   inSession=on;
   panel.dataset.scope=on?'session':'global';
   region.hidden=toggle.hidden=sessionButton.hidden=on;
   session.hidden=back.hidden=!on;
   title.textContent=on?'当前会话外观':'全局外观';
   refreshScope();
 }
 function openSession(){
   if(!enabled||!context?.bound||inSession)return;
   window.dispatchEvent(new CustomEvent('lumina:open-session-appearance',{detail:{from:'global'}}));
   if(!sessionControls.firstElementChild){feedback.textContent='请先打开会话再调整会话外观';return;}
   scope(true);session.scrollTop=0;back.focus({preventScroll:true});
 }
 function backToGlobal(message){
   if(!inSession)return;
   scope(false);notifyRuntime(true);scrollSections();
   if(message)feedback.textContent=message;
   (sessionButton.disabled?close:sessionButton).focus({preventScroll:true});
 }
 function hide(){
   if(panel.hidden)return;
   previewFocus=null;
   if(panel.open)panel.close();
   panel.hidden=true;
   if(inSession)scope(false);
   notifyRuntime(false);
   const target=[focusBefore,document.querySelector('.lumina-scene-control'),document.querySelector('.lumina-compact-appearance-trigger'),document.querySelector('[data-lm-launch]')].find(n=>n?.isConnected&&n.getClientRects().length&&!n.disabled);
   target?.focus({preventScroll:true});focusBefore=null;
 }
 function openPanel(opener){
   if(!panel.hidden){if(inSession)backToGlobal();return;}
   if(document.querySelector('.lumina-boot-overlay'))return;
   focusBefore=opener||document.activeElement;context=null;panel.hidden=false;scope(false);
   if(!panel.open)panel.showModal();
   notifyRuntime(true);
   for(const {image,src} of cards.values())if(!image.getAttribute('src'))image.src=src;
   void audio.open();scrollSections();
   close.focus({preventScroll:true});
 }
 listen(panel,'cancel',e=>{e.preventDefault();if(inSession)backToGlobal();else hide();});
 // Handle Back before a close request so a held Escape cannot exit both scopes.
 listen(panel,'keydown',e=>{
   if(e.key!=='Escape'||e.isComposing||!panel.open||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();
   if(e.repeat)return;
   if(inSession)backToGlobal();else hide();
 });
 listen(panel,'close',()=>{if(!panel.open&&!panel.hidden&&!previewFocus)hide();});
 function resumePreview(){
   if(!previewFocus||disposed||panel.hidden||document.querySelector('.lumina-boot-overlay'))return;
   const previous=previewFocus;previewFocus=null;
   if(!panel.open)panel.showModal();
   (previous.isConnected?previous:close).focus({preventScroll:true});
 }
 listen(window,'lumina:overlay',resumePreview);
 function playPreview(selection){
   if(!enabled||!motionOK()){feedback.textContent='请启用外观，并允许系统和套件播放动态效果';return;}
   if(!panel.open||previewFocus)return;
   previewFocus=document.activeElement;panel.close();
   window.dispatchEvent(new CustomEvent('lumina:boot-preview',{detail:selection}));
   resumePreview();
 }
 listen(panel,'click',e=>{
   if(e.target!==panel)return;
   const box=panel.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)hide();
 });
 function scrollSections(){
   if(scrollFrame)return;
   scrollFrame=requestAnimationFrame(()=>{
     scrollFrame=0;if(panel.hidden||disposed)return;
     let current;
     const top=body.getBoundingClientRect().top;
     for(const {section,anchor}of sections.values()){
       if(!current||section.getBoundingClientRect().top-top<=30||body.scrollTop+body.clientHeight>=body.scrollHeight-2)current=anchor;
     }
     for(const {anchor} of sections.values())if(anchor===current)anchor.setAttribute('aria-current','location');else anchor.removeAttribute('aria-current');
   });
 }
 listen(body,'scroll',scrollSections,{passive:true});
 for(const [id,label]of [['wall','背景场景'],['boot','启动片头'],['pet','衣装与桌宠'],['read','布局与阅读'],['audio','本地音频']]){
   const section=make('section',body);section.id='lm-ap-'+id;
   const title=make('h3',section,label);
   const anchor=button(nav,label,()=>{
     const top=section.getBoundingClientRect().top-body.getBoundingClientRect().top+body.scrollTop-12;
     body.scrollTo({top,behavior:motionOK()?'smooth':'instant'});
     title.focus({preventScroll:true});
   });
   title.tabIndex=-1;anchor.setAttribute('aria-controls',section.id);
   sections.set(id,{section,anchor});
 }
 const part=id=>sections.get(id).section;
 const wallScope=make('p',part('wall'));wallScope.className='lm-ap-wall-scope';wallScope.hidden=true;
 function wallGallery(title,detail,items,kind){
   const heading=make('h4',part('wall'),title);
   make('small',heading,detail);
   const gallery=make('div',part('wall'));gallery.className='lm-ap-gallery';
   gallery.dataset.gallery=kind;gallery.setAttribute('role','group');gallery.setAttribute('aria-label',title);
   for(const wall of items){
     const id='wall-'+wall.id;
     const card=button(gallery,'',()=>{
       // Selecting a still never alters motion, outfit, intro, pet or quiet mode.
       values.scene=true;values.sceneChoice=id;
       if(!wall.stillOnly)values.quiet=false;
       apply();
     });
     if(wall.description)card.title=wall.description;
     const image=make('img',card);image.alt='';image.decoding='async';
     image.width=384;image.height=216;
     image.style.objectPosition=wall.x+'% '+wall.y+'%';
     make('span',card,wall.label);card.dataset.lmWallChoice=id;card.setAttribute('aria-label','选择'+wall.label);
     const source=wall.stillOnly?'stills/thumbs/':'walls/thumbs/';
     cards.set(id,{card,image,src:base+source+wall.id+'.webp'});
   }
 }
 wallGallery('动态壁纸','仅在前台播放',luminaMedia.walls,'motion');
 wallGallery('静景集 01','纯静态 · 8 幅插画',luminaMedia.stills,'stills');
 const wallState=make('p',part('wall'),'动态背景仅在前台播放，减少动态时使用静态海报。');
 wallState.dataset.lmWallState='';wallState.setAttribute('role','status');
 const collection=make('div',part('pet'));collection.className='lm-ap-collection';
 const portrait=make('img',collection);portrait.alt='';portrait.decoding='async';
 const wardrobe=make('div',collection);
 const outfitName=make('strong',wardrobe),effective=make('p',wardrobe),petInfo=make('p',wardrobe),portraitInfo=make('p',wardrobe);
 const companion=make('div',collection);companion.className='lm-ap-companion';
 const mascot=make('img',companion);mascot.alt='';mascot.decoding='async';
 const rig=createLuminaHologram(companion);
 const dressName=id=>id==='field'?'外勤':'常服';
 const source=id=>base+(id==='field'?'field-portrait':'everyday')+'.webp';
 const setPicture=(img,src)=>{if(img.getAttribute('src')!==src)img.src=src;};
 const sceneName=id=>inputs.get('sceneChoice').s.options.find(o=>o.value===id)?.label||'自动';
 const sceneIndependent=id=>id==='circuit'||id?.startsWith('wall-');
 const petStatus=(dress,pet)=>{
   if(values.quiet)return '简洁模式已隐藏桌宠';
   if(suite?.getSettings()?.modules?.mascot===false)return '桌宠模块已停用';
   if(!pet)return '侧栏桌宠已关闭';
   return values.displayRig==='holo'?'全息四屏固定使用常服坐姿':'原版桌宠随衣装变化 · '+dressName(dress);
 };
 function refreshScope(){
   const bound=enabled&&context?.bound;
   const local=bound?context.overrides:[];
   const currentDress=bound?context.outfit:values.outfit;
   const currentWall=bound?context.scene:values.sceneChoice;
   const dress=dressName(currentDress);
   const ownOutfit=local.includes('outfit');
   const ownWall=local.includes('sceneChoice');
   const intro=dressName(values.outfit);
   const hidden=values.quiet||!values.scene||context?.hidden;
   const pet=bound?context.pet:values.mascot;
   const previewPet=enabled?currentDress:values.outfit;
   const sessionHint=!enabled?'外观已停用':!bound?'打开会话后可单独设置':local.length?
     (ownOutfit?'会话使用'+dress+'，':'会话')+'覆盖 '+local.length+' 项':'当前会话跟随全局';
   sessionButton.disabled=!bound;
   sessionButton.title=!bound?sessionHint:'只调整当前会话的衣装、背景和阅读设置';
   const restored=!local.length&&context?.sessionStatus==='已恢复跟随全局';
   const scopeHint=!inSession?['默认'+intro,sessionHint,saveStatus]:
     restored?['仅此会话','已恢复跟随全局','已保存到本机']:
     ['仅此会话',local.length?'已覆盖 '+local.length+' 项':'跟随全局',context?.sessionStatus||'本机自动保存'];
   const text=scopeHint.join(' · ');
   if(feedback.textContent!==text)feedback.textContent=text;
   const wallHint=!enabled?'启用外观后显示背景。':values.quiet?'简洁模式已隐藏背景，选择的场景会保留。':
     !values.scene?'主页面背景已关闭。':hidden?'对话中已隐藏背景。':
     ownWall?'当前会话单独使用「'+sceneName(currentWall)+'」。在当前会话外观中将背景改为“跟随全局”即可同步。':'';
   wallScope.hidden=!wallHint;
   if(wallScope.textContent!==wallHint)wallScope.textContent=wallHint;
   if(inSession){
     currentTitle.textContent=context?.title||'本会话';
     currentTitle.title=currentTitle.textContent;
     currentOutfit.textContent='衣装 · '+dress+(ownOutfit?'（会话覆盖，全局为'+intro+'）':'（跟随全局）');
     currentScene.textContent='背景 · '+sceneName(currentWall)+(ownWall?'（会话覆盖）':'（跟随全局）')+(hidden?' · 当前隐藏':sceneIndependent(currentWall)?' · 独立画面':'');
     currentDetails.textContent=petStatus(currentDress,pet);
     setPicture(sessionArt,source(currentDress));sessionArt.alt=dress+'立绘预览';
   }
   outfitName.textContent='全局衣装 · '+intro;
   effective.textContent=!bound?'启动片头使用'+intro:ownOutfit?'当前会话使用'+dress+' · 已单独覆盖':'当前会话跟随全局 · '+dress;
   petInfo.textContent=petStatus(previewPet,pet);
   portraitInfo.textContent=!enabled?'启用外观后可见立绘':values.quiet?'简洁模式已隐藏立绘':!values.artwork?'陪伴立绘已关闭':
    !hidden&&currentWall?.startsWith('wall-')?'独立壁纸保留原画，已隐藏立绘':'立绘仅在宽屏新会话显示';
   if(!panel.hidden&&!inSession&&artVisible){
     setPicture(portrait,source(values.outfit));portrait.alt=outfitName.textContent+'预览';
     const holo=values.displayRig==='holo';
     const mascotDress=holo?'everyday':previewPet==='field'?'field':'everyday';
     setPicture(mascot,base+mascotDress+'-mascot-normal.webp');mascot.alt=dressName(mascotDress)+'桌宠预览';
     rig.update({active:holo,motion:false});
   }else rig.update({active:false});
 }
 let artVisible=typeof IntersectionObserver==='undefined';
 const view=artVisible?null:new IntersectionObserver(([entry])=>{
   if(disposed)return;
   artVisible=entry.isIntersecting;
   if(artVisible)refreshScope();else rig.update({active:false});
 },{root:body});
 view?.observe(collection);
 const layout={
   wall:['sceneChoice','stillQuality','wallpaperMode','scene','sceneStrength','sceneDuringChat','tone'],
   boot:['motionEdition'],
   pet:['outfit','mascot','displayRig','mascotSize','motion','mood','compute','progression','artwork','size','opacity'],
   read:['theme','layout','quiet','glassOpacity','glassBlur','particleCount','icons','panels','archiveManager']
 };
 for(const [group,keys] of Object.entries(layout))for(const k of keys){
   const s=definition.settings.find(x=>x.key===k);
   if(!s)continue;
   const caption=k==='outfit'?'全局衣装':s.label;
   const label=make('label',part(group));make('span',label,caption);
   const n=make(s.type==='select'?'select':'input',label);n.dataset.key=k;n.setAttribute('aria-label',caption);
   if(s.type==='select'){
     let parent=n;
     for(const o of s.options){
       if(!o.group)parent=n;
       else if(parent===n||parent.label!==o.group){parent=make('optgroup',n);parent.label=o.group;}
       const v=make('option',parent,o.label);v.value=o.value;
     }
   }else{
     n.type=s.type==='boolean'?'checkbox':'range';
     for(const key of ['min','max','step'])if(s[key]!==undefined)n[key]=s[key];
   }
   const output=s.type==='range'?make('output',label):null;inputs.set(k,{n,output,s});
   if(output)listen(n,'input',()=>{
     values[k]=Number(n.value);output.textContent=n.value+(s.unit||'');
     if(!dragFrame)dragFrame=requestAnimationFrame(()=>{dragFrame=0;if(!disposed)render();});
   });
   listen(n,'change',()=>{values[k]=s.type==='boolean'?n.checked:s.type==='range'?Number(n.value):n.value;apply();});
 }
 const bootSection=part('boot'),bootInfo=make('p',bootSection);
 const bootLabel=make('label',bootSection);make('span',bootLabel,'启动时自动播放（默认关闭）');
 const bootAuto=make('input',bootLabel);bootAuto.type='checkbox';
 try{bootAuto.checked=localStorage.getItem('lumina:boot:enabled:v3')==='true';}catch{}
 listen(bootAuto,'change',()=>{
   const next=bootAuto.checked;
   window.dispatchEvent(new CustomEvent('lumina:boot-setting',{detail:{enabled:next}}));
   try{
     if(localStorage.getItem('lumina:boot:enabled:v3')!==String(next))throw Error();
     saveStatus='已保存到本机';
   }catch{saveStatus='片头设置未保存，请检查本机存储';}
   refreshScope();
 });
 const bootActions=make('div',bootSection);bootActions.className='lm-ap-actions';
 const preview=button(bootActions,'预览片头',()=>playPreview({outfit:values.outfit,edition:values.motionEdition}));
 const match=button(bootActions,'匹配片尾场景',()=>{
   const id=pairedWall();
   if(id){values.sceneChoice=id;values.quiet=false;values.scene=true;apply();}
 });
 function pairedWall(){
   const id=values.outfit==='field'?'wall-aurora':'wall-observatory';
   return cards.has(id)&&luminaMedia.intros.includes(values.outfit)&&values.motionEdition==='h3'?id:null;
 }
 const outfitNote=make('p',part('pet'),'换装会调整原版桌宠、立绘、观测室与启动片头。琥珀回路、动态壁纸和静景保留各自的画面。');
 collection.after(outfitNote);
 const reset=button(part('read'),'恢复默认外观',()=>{values={...defaults};apply();});
 reset.className='lm-ap-reset';
 const audio=createLuminaAudio({section:part('audio'),make,listen,settings:stored,save:persist});
 const atmosphere=make('div',document.body);atmosphere.id='lumina-particles';atmosphere.setAttribute('aria-hidden','true');
 for(let i=0;i<12;i++){
   const p=make('i',atmosphere);p.style.setProperty('--x',String((i*37+11)%100));p.style.setProperty('--delay',String(-i*1.7)+'s');
 }
 listen(document,'keydown',e=>{if(enabled)audio.type(e);});
 function pause(){
   if(document.hidden)audio.pause();
   atmosphere.classList.toggle('paused',document.hidden||!document.hasFocus());
 }
 listen(document,'visibilitychange',pause);
 listen(window,'blur',pause);listen(window,'focus',pause);
 function render(){
   if(enabled){
     document.body.style.setProperty('--lumina-glass-opacity',Math.max(80,Math.min(100,Number(values.glassOpacity)||92))+'%');
     document.body.style.setProperty('--lumina-glass-blur',Math.max(0,Math.min(24,Number(values.glassBlur)||0))+'px');
   }else restoreStyle();
   definition.apply(enabled?{values,visibility:{}}:null);
   if(!enabled)definition.nativePet?.(values);
   atmosphere.hidden=!enabled||values.quiet||values.motion===false||!motionOK();
   for(const [i,n]of [...atmosphere.children].entries())n.hidden=i>=Number(values.particleCount??6);
   pause();
 }
 function apply(changed=true){
   toggle.textContent=enabled?'停用外观':'启用外观';toggle.setAttribute('aria-pressed',String(enabled));
   window.dispatchEvent(new CustomEvent('lumina:enabled',{detail:{enabled}}));
   render();
   for(const [k,{n,output,s}]of inputs){
     if(s.type==='boolean')n.checked=values[k]===true;else n.value=String(values[k]);
     if(output)output.textContent=n.value+(s.unit||'');
   }
   for(const [id,{card}] of cards)card.setAttribute('aria-pressed',String(values.scene&&values.sceneChoice===id));
   const pair=pairedWall();
   match.hidden=!pair;match.disabled=!!(pair&&values.sceneChoice===pair&&values.scene&&!values.quiet);
   preview.disabled=!enabled;
   const intro=values.outfit==='field'?'外勤':'常服';
   bootInfo.textContent='使用全局衣装「'+intro+'」，每次启动至多自动播放一次。静音，Esc 可跳过。'+
     (pair?'片尾对应「'+cards.get(pair).card.textContent+'」。手动匹配只更改全局背景。':'');
   if(!enabled)audio.pause();
   persist(changed);
 }
 const api={
   refresh(){render();refreshScope();},
   get enabled(){return enabled;},get isOpen(){return !panel.hidden;},
   setEnabled(next){
     enabled=next!==false;context=null;
     if(!enabled&&inSession)backToGlobal('外观已停用，请启用后再调整当前会话');
     apply();
     if(!panel.hidden)notifyRuntime(true);
   },
   open:openPanel,close:hide,back:backToGlobal,preview:playPreview,
   syncSession(next){context=next;refreshScope();}
 };
 if(!Object.hasOwn(window,'__luminaGlobalSettings'))window.__luminaGlobalSettings=api;
 apply(false);
 ctx.effect(()=>()=>{
   disposed=true;cancelAnimationFrame(scrollFrame);cancelAnimationFrame(dragFrame);
   for(const f of listeners)f();audio.dispose();view?.disconnect();rig.dispose();
   if(window.__luminaGlobalSettings===api)delete window.__luminaGlobalSettings;
   if(panel.open)panel.close();panel.remove();atmosphere.remove();restoreStyle();
 },'Lumina integrated settings cleanup');
 return api;
}
