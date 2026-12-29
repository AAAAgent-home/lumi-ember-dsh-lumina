// Window ids in the UI are independent of the private owner poll keys.
// No caller can supply a screen, position, process or OS window handle.
import {randomUUID} from 'node:crypto';
const single=new Set(['focus','minimize','close']);
const group=new Set(['tile','cascade']);
const invalid=message=>Object.assign(new Error(message),{status:409,code:'windows/layout'});
const clean=text=>typeof text==='string'?text.replace(/[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,150):'';
export function windowLayout(views,write,onChange){
  let serial=0, prior='',version=0,pending=false,lastScreen;
  const peers=()=>Array.from(views.values()).filter(v=>v.panelId&&!v.closed);
  function attach(v){
    v.panelId=randomUUID();v.windowNo=++serial;changed();
  }
  function state(v,data){
    if(!v || v.closed || !['visible','focused','draft'].every(k=>typeof data?.[k]==='boolean'))return;
    const screen=typeof data.screen==='string' && /^\\\\\.\\DISPLAY\d{1,5}$/i.test(data.screen)?data.screen:undefined;
    if(data.visible && data.focused && screen)lastScreen=screen;
    v.windowState={visible:data.visible,focused:data.visible && data.focused,draft:data.draft,screen};
    changed();
  }
  function entries(){
    return peers().map(v=>({
      id:v.panelId,no:v.windowNo,workspace:v.workspace,
      label:clean(v.label)||(v.selected?'未命名会话':'新工作区'),
      focused:v.windowState?.focused===true,minimized:v.windowState?.visible===false,
      draft:v.windowState?.draft===true,running:v.isRunning===true,approval:!!v.approval
    }));
  }
  const packet=(items,source)=>({type:'windows',version,current:source?.panelId??null,items});
  function publish(){
    pending=false;
    const items=entries(), value=JSON.stringify(items);
    if(prior===value)return;
    prior=value;version++;
    onChange?.();
    for(const v of peers())if(v.workspace)write(v,packet(items,v));
  }
  function changed(){
    if(!pending){pending=true;queueMicrotask(publish);}
  }
  function action({action,target},source){
    if(source?.closed)throw invalid('操作窗口已关闭。');
    if(single.has(action)){
      const view=peers().find(v=>v.panelId===target);
      if(!view)throw invalid('此窗口已关闭，请重新选择。');
      if(action==='close'&&view.command)throw invalid('窗口正在确认操作，请稍后再关。');
      // Native close is cancellable. Only the subsequent closed event detaches a view.
      write(view,{type:'placement',action,slot:0,total:1});
    }else if(group.has(action)){
      const windows=peers().filter(v=>v.workspace);
      if(windows.length<2)throw invalid('请先打开两个工作区窗口。');
      const screen=source?.windowState?.screen||lastScreen||windows.find(v=>v.windowState?.screen)?.windowState.screen;
      // Send the initiating window last, keeping its position in the layout.
      const packets=windows.map((v,slot)=>[v,{type:'placement',action,slot,total:windows.length,screen}]);
      for(const [view,event]of packets)if(view!==source)write(view,event);
      if(source&&windows.includes(source))write(source,packets[windows.indexOf(source)][1]);
    }else if(action!=='refresh')throw invalid('请从窗口管理中选择操作。');
    return packet(entries(),source);
  }
  return {state,attach,action,changed,get version(){return version;}};
}
