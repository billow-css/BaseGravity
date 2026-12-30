'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {asset,engine}=require('./sandbox-engine.cjs');
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=a=>Math.hypot(...a);
function knee(p,k){
 const u=sub(p[k],p[k-1]),v=sub(p[k+1],p[k]);
 const cos=u.reduce((s,x,j)=>s+x*v[j],0)/norm(u)/norm(v);
 return Math.acos(Math.min(1,Math.max(-1,cos)))*180/Math.PI;
}
const trials=[
 ['idle',8,[.10,.19,-.10]],['idle',14,[-.10,.19,-.10]],['idle',7,[0,0,.18]],
 ['sit',8,[.18,.10,-.10]],['sit',7,[.14,.09,0]],
 ['kneel',8,[.16,.08,.07]],['kneel',7,[.15,.05,0]],
 ['idle',5,[.14,.10,.12],5,10,20],['idle',5,[0,0,.90],15,35,65],
 ['idle',5,[0,0,-1.60],10,35,65],['idle',11,[0,0,.90],15,35,65],
 ['idle',11,[0,0,-1.60],10,35,65],
 // Sweep release across transfer, swing and prolonged loading.
 ...[25,40,45,65].map(t=>['idle',5,[0,0,.90],15,t,t+30])
];
async function trial(e,[mode,id,d,ramp=8,hold=13,end=30],rate){
 const factor=rate/10;
 ramp*=factor;hold*=factor;end*=factor;
 async function step(reset=false,target=null){
  const b=await e.advance({mode:reset?mode:null,steps:reset?0:24/factor,id:target?id:-1,
   target:target||[0,0,0],gain:1,drive:true,press:false});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  assert(a.every(Number.isFinite));
  const p=Array.from({length:15},(_,i)=>Array.from(a.slice(13+3*i,16+3*i)));
  return {p,force:a[1],feet:[a[5],a[6]],knees:a[7]+a[8],seat:a[11]};
 }
 let start=await step(true);
 for(let i=0;i<25*factor;i++)start=await step();
 let r,pull,peak=0,drift,atRamp;
 for(let i=1;i<=end;i++){
  const target=start.p[id].map((x,j)=>x+d[j]*Math.min(1,i/ramp));
  r=await step(false,i<=hold?target:null);
  if(i===ramp)atRamp=norm(sub(target,r.p[id]));
  if(i===hold)pull=r;
  if(i===end-5*factor)drift=r.p[0];
  peak=Math.max(peak,r.force);
  if(mode==='idle')assert(r.p[0][1]>.82*start.p[0][1],'lost stance');
 }
 const delta=sub(pull.p[id],start.p[id]),gap=norm(sub(delta,d));
 const progress=sub(r.p[0],start.p[0])[2];
 const angle=knee(pull.p,id>8?13:7);
 console.log(mode,id,d.join('/'),'release',hold/rate,'ramp mm',Math.round(atRamp*1000),'gap mm',Math.round(gap*1000),'N',Math.round(pull.force),
  'knee deg',Math.round(angle),'waist dz mm',Math.round(progress*1000));
 if(mode==='idle'){
  assert(r.feet.every(x=>x>100),'no double support after release');
  if(id===5||id===11){
   if(d[2]<0)assert(progress<-.12&&gap<.71,'backward reach or recovery');
   else if(d[2]>.5){
    assert(progress>.12&&atRamp<.49,'forward reach or recovery');
    if(hold>=3.5*rate)assert(gap<.32,'hand lag after sustained pull');
   }
   else assert(gap<.018&&pull.force<11,'short hand pull');
  }else if(id===7)assert(angle>40&&delta[2]>.10,'stiff knees');
  else{
   assert(angle>50&&delta[1]>.12&&gap<.08&&peak<100,'stiff ankle');
   assert(pull.feet[id===8?1:0]>300,'no stance transfer');
  }
 }else{
  assert(mode==='sit'?r.seat>140:r.knees>100,'lost low support');
  assert(delta[0]>.08&&gap<.12&&peak<95,'leg resisted drag');
  assert(sub(r.p[id],start.p[id])[0]>.035,'snapped back');
 }
 assert(norm(sub(r.p[0],drift))<.04,'unstable after release');
}
async function main(files){
 const rate=files[0]==='--30hz'?30:10;
 if(rate===30)files.shift();
 assert(files.length,'Pass fitted humanoid paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-yield-')),bin=path.join(dir,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files){
   const model=await asset(file);
   console.log(model.meta.ext);
   const results=await Promise.allSettled(trials.filter(t=>rate===10||t[4]===35).map(async test=>{
    const e=engine(bin,model);
    try{await trial(e,test,rate)}catch(err){err.message=test.join(' ')+': '+err.message;throw err}
    finally{e.close()}
   }));
   for(const result of results)if(result.status==='rejected'){
    console.error(result.reason);process.exitCode=1;
   }
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
