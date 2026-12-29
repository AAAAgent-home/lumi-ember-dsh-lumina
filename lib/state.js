/* Pure presentation state. No message, model or persona mutations. */
(function(global){
 'use strict';
 const oneOf=(v,list,fallback)=>list.includes(v)?v:fallback;
 const moods=['energetic','normal','tired'];
 function evaluate({hour,minutes=0,fatigueMinutes=minutes,busy=false,effort='',values={}}){
  let mood=hour>=7&&hour<11?'energetic':hour>=11&&hour<22?'normal':'tired';
  if(fatigueMinutes>=50)mood=mood==='energetic'?'normal':'tired';
  if(values.mood&&values.mood!=='auto')mood=oneOf(values.mood,moods,'normal');
  const high=['high','xhigh','max','ultra'].includes(String(effort).toLowerCase());
  const ceiling=oneOf(values.compute,['auto','normal','high'],'auto');
  return {mood,compute:busy?(ceiling==='high'||ceiling==='auto'&&high?'overclock':'working'):'idle',
   tone:values.tone&&values.tone!=='auto'?oneOf(values.tone,['day','dusk','night'],'day'):hour>=7&&hour<17?'day':hour>=17&&hour<20?'dusk':'night',
   scene:values.sceneChoice&&values.sceneChoice!=='auto'?oneOf(values.sceneChoice,['observatory','wide','circuit'],'observatory'):values.progression===true?(minutes<20?'observatory':minutes<50?'wide':'circuit'):'observatory'};
 }
 class SessionClock{
  constructor(){this.sessions=new Map();this.last=null;this.key=null;this.eligible=false;}
  step({now,key,foreground,busy=false,input=false}){
   const eligible=!!key&&foreground===true;
   let s=key?this.sessions.get(key):null;
   if(key&&!s){s={sceneMs:0,fatigueMs:0,lastActivity:now};this.sessions.set(key,s);}
   const delta=this.last===null?0:now-this.last;
   // Discard suspend/debugger gaps; never charge a newly selected session for another one.
   if(s&&this.key===key&&this.eligible&&eligible&&delta>=0&&delta<=5000){s.sceneMs+=delta;s.fatigueMs+=delta;}
   if(s){if(input||busy)s.lastActivity=now;else if(now-s.lastActivity>=600000)s.fatigueMs=0;}
   this.last=now;this.key=key;this.eligible=eligible;
   return s?{minutes:s.sceneMs/60000,fatigueMinutes:s.fatigueMs/60000}:{minutes:0,fatigueMinutes:0};
  }
 }
 class Presentation{
  constructor(){this.reset(null);}
  reset(key){this.key=key;this.shown=null;this.changedAt=-Infinity;this.exitAt=null;this.wasBusy=false;this.busyCompute='working';}
  step({now,key,busy,desired,preview=null}){
   if(key!==this.key)this.reset(key);
   if(busy){this.exitAt=null;this.busyCompute=desired.compute;}
   else if(this.wasBusy)this.exitAt=now+3000;
   this.wasBusy=busy;
   const next={...desired};
   if(!busy&&this.exitAt!==null&&now<this.exitAt)next.compute=this.busyCompute;
   if(preview){next.mood=preview.mood;next.compute=preview.compute;}
   const changed=!this.shown||next.mood!==this.shown.mood||next.compute!==this.shown.compute;
   if(changed&&(!this.shown||preview||now-this.changedAt>=8000)){this.shown={mood:next.mood,compute:next.compute};this.changedAt=now;}
   return {...next,...this.shown,canChangeScene:!busy&&this.shown.compute==='idle'};
  }
 }
 global.LuminaState={evaluate,SessionClock,Presentation,oneOf,moods};
})(window);
