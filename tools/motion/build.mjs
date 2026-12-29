// The build samples the same deterministic springs for every UI. Browsers
// interpolate at the display's own refresh rate, even with JS off the main frame.
import {spring} from 'remotion';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const output=new URL('../../assets/suite-springs.css',import.meta.url);
const fps=120;
const specs=[
  ['panel',32,{mass:1,damping:24,stiffness:209}],
  ['control',23,{mass:0.84,damping:20,stiffness:235}],
  ['mark',28,{mass:0.85,damping:18,stiffness:275}],
  ['read',20,{mass:1,damping:30,stiffness:235,overshootClamping:true}],
];
const lines=['/* Generated with Remotion spring(), 120 fps. Source: tools/motion/build.mjs */',':root[data-lm-motion]{'];
for(const [key,frames,config] of specs){
  const samples=Array.from({length:frames+1},(_,frame)=>Number(spring({frame,fps,config,
    durationInFrames:frames,durationRestThreshold:.003}).toFixed(5)));
  assert.equal(samples[0],0);assert.ok(Math.abs(samples.at(-1)-1)<.01);
  assert.ok(samples.every(x=>x>=0&&x<1.12));
  samples[frames]=1;
  const ms=Math.round(frames/fps*1000);
  lines.push('  --lm-'+key+'-duration:'+ms+'ms;','  --lm-'+key+'-ease:linear('+samples.join(',')+');');
  console.log(key,{ms,samples:samples.length,peak:Math.max(...samples)});
}
const css=lines.join('\n')+'\n}\n';
if(process.argv.includes('--check'))assert.equal(css,readFileSync(output,'utf8').replace(/\r\n/g,'\n'));
else writeFileSync(output,css);
