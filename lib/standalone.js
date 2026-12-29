/* Standalone local appearance controls. Suite module switches stay server-owned. */
function mountStandalone(ctx,definition,suite){
 const key='lumina:standalone:v1',listeners=[],inputs=new Map(),cards=new Map(),sections=new Map();
 let stored={},disposed=false,focusBefore=null,scrollFrame=0,dragFrame=0;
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
 function persist(){
   try{localStorage.setItem(key,JSON.stringify({enabled,values,...audio.values()}));}
   catch{feedback.textContent='外观无法写入本机存储，本次调整仅当前窗口有效。';return;}
   window.dispatchEvent(new CustomEvent('lumina:look-persisted'));
 }
 const motionOK=()=>!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches&&(!suite||suite.getSettings()?.motion==='auto');
 const panel=make('dialog',document.body);panel.id='lumina-settings';panel.hidden=true;
 panel.setAttribute('aria-labelledby','lm-appearance-title');panel.setAttribute('aria-modal','true');
 const header=make('header',panel),heading=make('div',header);
 make('h2',heading,'全局外观').id='lm-appearance-title';
 const feedback=make('p',heading,'流眄 · 本机自动保存，会话外观可单独覆盖');feedback.setAttribute('role','status');
 const actions=make('div',header);actions.className='lumina-settings-panel-actions';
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
 function hide(){
   if(panel.hidden)return;
   if(panel.open)panel.close();
   panel.hidden=true;
   if(focusBefore?.isConnected)focusBefore.focus({preventScroll:true});focusBefore=null;
 }
 function openPanel(){
   if(!panel.hidden)return;
   focusBefore=document.activeElement;panel.hidden=false;
   if(!panel.open)panel.showModal();
   for(const {image,src} of cards.values())if(!image.getAttribute('src'))image.src=src;
   void audio.open();scrollSections();
   close.focus({preventScroll:true});
 }
 listen(panel,'cancel',e=>{e.preventDefault();hide();});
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
 const layout={
   wall:['sceneChoice','stillQuality','wallpaperMode','scene','sceneStrength','sceneDuringChat','tone'],
   boot:['motionEdition'],
   pet:['outfit','mascot','displayRig','mascotSize','motion','mood','compute','progression','artwork','size','opacity'],
   read:['theme','layout','quiet','glassOpacity','glassBlur','particleCount','icons','panels','archiveManager']
 };
 for(const [group,keys] of Object.entries(layout))for(const k of keys){
   const s=definition.settings.find(x=>x.key===k);
   if(!s)continue;
   const label=make('label',part(group));make('span',label,s.label);
   const n=make(s.type==='select'?'select':'input',label);n.dataset.key=k;n.setAttribute('aria-label',s.label);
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
 listen(bootAuto,'change',()=>window.dispatchEvent(new CustomEvent('lumina:boot-setting',{detail:{enabled:bootAuto.checked}})));
 const bootActions=make('div',bootSection);bootActions.className='lm-ap-actions';
 const preview=button(bootActions,'预览片头',()=>{
   if(!enabled||!motionOK()){bootInfo.textContent='请启用流眄外观并允许动态效果后重试。';return;}
   window.dispatchEvent(new CustomEvent('lumina:boot-preview',{detail:{outfit:values.outfit,edition:values.motionEdition}}));
 });
 const match=button(bootActions,'匹配片尾场景',()=>{
   const id=pairedWall();
   if(id){values.sceneChoice=id;values.quiet=false;values.scene=true;apply();}
 });
 function pairedWall(){
   const id=values.outfit==='field'?'wall-aurora':'wall-observatory';
   return cards.has(id)&&luminaMedia.intros.includes(values.outfit)&&values.motionEdition==='h3'?id:null;
 }
 make('p',part('pet'),'全息四屏保留常服坐姿。衣装仍会影响立绘与片头。');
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
 function apply(){
   toggle.textContent=enabled?'停用外观':'启用外观';toggle.setAttribute('aria-pressed',String(enabled));
   window.dispatchEvent(new CustomEvent('lumina:enabled',{detail:{enabled}}));
   render();
   for(const [k,{n,output,s}]of inputs){
     if(s.type==='boolean')n.checked=values[k]===true;else n.value=String(values[k]);
     if(output)output.textContent=n.value+(s.unit||'');
   }
   for(const [id,{card}] of cards)card.setAttribute('aria-pressed',String(values.scene&&values.sceneChoice===id));
   feedback.textContent=values.quiet?'安静模式已隐藏背景，所选场景已保留。':'流眄 · 本机自动保存，会话外观可单独覆盖';
   const pair=pairedWall();
   match.hidden=!pair;match.disabled=!!(pair&&values.sceneChoice===pair&&values.scene&&!values.quiet);
   preview.disabled=!enabled;
   const intro=values.outfit==='field'?'外勤':'常服';
   bootInfo.textContent=intro+' · 静音，Esc 可跳过。每次软件启动至多播放一次。'+
     (pair?'片尾衔接「'+cards.get(pair).card.textContent+'」。':'');
   if(!enabled)audio.pause();
   persist();
 }
 const api={refresh:render,get enabled(){return enabled;},setEnabled(next){enabled=next!==false;apply();},open:openPanel,close:hide};
 if(!Object.hasOwn(window,'__luminaGlobalSettings'))window.__luminaGlobalSettings=api;
 apply();
 ctx.effect(()=>()=>{
   disposed=true;cancelAnimationFrame(scrollFrame);cancelAnimationFrame(dragFrame);
   for(const f of listeners)f();audio.dispose();
   if(window.__luminaGlobalSettings===api)delete window.__luminaGlobalSettings;
   if(panel.open)panel.close();panel.remove();atmosphere.remove();restoreStyle();
 },'Lumina integrated settings cleanup');
 return api;
}
