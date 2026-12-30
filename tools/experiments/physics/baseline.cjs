// Replay the shipping solver and the quarantined E5 fixture independently.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {kernel} = require('../../../tests/fixtures/kernel.cjs');
const {glb} = require('../../../tests/fixtures/fixtures.cjs');
const {rig: source, read} = require('../../build/compiler/source.cjs');
const versions = require('../../../runtime/manifest.json');
const hash = x => createHash('sha256').update(x).digest('hex');
const dt = 1/120, seed = 7183;
const program = {seed, dt, gravity:9.8, settle:240, rest:1200, pull:120, release:360, delta:[.28,.12,.22]};
const desktop = new Function(kernel()+';return rig')();
const e5 = require('../../../tests/fixtures/posture-kernel.cjs')().rig;
global.window={}; global.self=global;
require('../../../runtime/loaders/loaders.js');

function replay(model, mode) {
 const saved = Math.random;
 let state=seed;
 Math.random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
 try {
  const seated=mode==='e5';
  const r=(seated?e5:desktop)(structuredClone(model));
  Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,
   coordinate:true,adaptive:true,autoRise:false});
  if(seated){
   const hip=r.origin()[1],legs=r.limits.filter(l=>l.isLeg);
   for(const q of r.body){
    const [x,y,z]=q.r;
    q.p=legs.some(l=>[l.b,l.c,l.d].includes(q))?[x,.12+z,hip-y]:[x,.12+y-hip,z];
    q.old=q.p.slice();
   }
  }
  const wrist=r.limits.find(l=>!l.isLeg).c, frames=[];
  const {settle,rest,pull,release,delta,gravity}=program;
  let anchor,grip,drift=0,firstDrift=null,peakError=0,firstChange=null,footDrift=0,feet;
  const soles=r.limits.filter(l=>l.isLeg).flatMap(l=>[l.c,l.d]);
  const distance=(a,b)=>Math.hypot(...a.map((x,j)=>x-b[j]));
  for(let i=0;i<settle+rest+pull+release;i++){
   const k=i-settle-rest;
   if(k===0)grip=wrist.p.slice();
   const drag=k>=0&&k<pull?{a:wrist,target:grip.map((x,j)=>x+delta[j]*(k+1)/pull)}:null;
   if(mode==='quiet'){
    r.drive.idle=0;
    r.action.idleHead=null;
   }
   r.step(dt,gravity,drag);
   if(drag)peakError=Math.max(peakError,distance(wrist.p,drag.target));
   const pos=r.body.flatMap(q=>[...q.p,...q.old]);
   if(!pos.every(Number.isFinite))throw Error(mode+' nonfinite at step '+i);
   frames.push(hash(JSON.stringify([r.drive.phase,pos])));
   if(i===settle-1){anchor=r.origin().slice();feet=soles.map(q=>q.p.slice());}
   if(i>=settle&&k<0){
    drift=Math.max(drift,distance(anchor,r.origin()));
    if(!seated)soles.forEach((q,j)=>{footDrift=Math.max(footDrift,distance(q.p,feet[j]));});
    if(drift>.002*r.height)firstDrift??=i;
    if(r.drive.phase!==(seated?'sit':'stand'))firstChange??=i;
   }
  }
  return {frames,metrics:{height:r.height,drift,footDrift:seated?null:footDrift,firstDrift,firstChange,peakError,end:r.drive.phase}};
 } finally { Math.random=saved; }
}

module.exports=async function baseline(){
 for(const [name,expected] of Object.entries(versions.sha256)){
  if(hash(fs.readFileSync(path.join(__dirname,'../../..',versions.files[name])))!==expected)
   throw Error('1.x artifact mismatch: '+name);
 }
 const asset=glb(1);
 const {model}=await window.readAsset(new File([asset],'lab.vrm'));
 model.data[1]=0;
 const report={versions,program,asset:hash(asset),source:hash(source+
   ['posture','seat','rise-route'].map(n=>read('rig/'+n)).join('')+
   fs.readFileSync(require.resolve('../../../tests/fixtures/posture-kernel.cjs'),'utf8'))};
 for(const mode of ['desktop','quiet','e5']){
  const a=replay(model,mode),b=replay(model,mode);
  const i=a.frames.findIndex((f,j)=>f!==b.frames[j]);
  if(i!==-1)throw Error(mode+' replay diverged at step '+i);
  if(mode==='quiet'&&(a.metrics.firstDrift!==null||a.metrics.footDrift>.002*a.metrics.height))
   throw Error('Quiet standing exceeded displacement budget: '+JSON.stringify(a.metrics));
  if(a.metrics.firstChange!==null)throw Error(mode+' lost rest pose at '+a.metrics.firstChange);
  report[mode]={...a.metrics,steps:a.frames.length,digest:hash(a.frames.join(''))};
 }
 return report;
};
