'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {asset,engine}=require('./sandbox-engine.cjs');

async function trial(e,dx,dz,rate,pursuit,lift=.25){
 async function step(steps,mode=null,target=null){
  const b=await e.advance({steps,mode,mobile:true,follow:true,target:target||[0,0,0],
   id:target?5:-1,gain:1,drive:true,press:false});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const p=i=>Array.from(a.slice(13+3*i,16+3*i));
  return {hip:p(0),hand:p(5),feet:[p(8),p(14)],load:[a[5],a[6]],
   yaw:Math.atan2(p(12)[2]-p(6)[2],p(6)[0]-p(12)[0])*180/Math.PI};
 }
 let a=await step(0,'idle');
 for(let i=0;i<25;i++)a=await step(24);
 const stride=[],flight=[false,false],last=a.feet.slice(),loaded=[0,0];
 const along=(p,q)=>((p[0]-q[0])*dx+(p[2]-q[2])*dz)/Math.hypot(dx,dz);
 const ramp=pursuit?5:8,release=pursuit?7:9.3,end=pursuit?10:13;
 let r,settled,progress,gap,heldGap;
 for(let i=1;i<=end*rate;i++){
  const t=i/rate;
  const target=a.hand.map((v,j)=>v+[dx,lift,dz][j]*Math.min(1,t/(j===1?2:ramp)));
  r=await step(240/rate,null,t<=release?target:null);
  assert(r.hip[1]>.85*a.hip[1],'lost stance');
  for(const k of [0,1]){
   const p=r.feet[k];
   if(r.load[k]<10&&r.load[1-k]>300&&p[1]-a.feet[k][1]>.005)flight[k]=true;
   loaded[k]=r.load[k]>100?loaded[k]+1:0;
   if(flight[k]&&loaded[k]>=2){
    // Recontact without changing the foothold is not a new step.
    if(along(p,last[k])>.045){
     stride.push(k);last[k]=p;
    }
    flight[k]=false;
   }
  }
  if(t===ramp){
   progress=along(r.hip,a.hip);
   gap=Math.hypot(...target.map((x,j)=>x-r.hand[j]));
  }
  if(t===release)heldGap=Math.hypot(...target.map((x,j)=>x-r.hand[j]));
  if(t===end-1)settled=r.hip;
 }
 const move=along(r.hip,a.hip),yaw=r.yaw-a.yaw;
 if(pursuit)console.log('lift',lift,'waist/gap/hold mm',...[progress,gap,heldGap].map(v=>Math.round(v*1000)));
 console.log({dx,rate,steps:stride.join(''),mm:Math.round(move*1000),yaw:Math.round(yaw),N:r.load.map(Math.round)});
 if(pursuit){
  assert(progress>.13&&move>.33,'lagging pelvis');
  assert(gap<.65&&heldGap<.56,'lagging hand');
 }
 assert(stride.length>=(pursuit?4:3)&&stride.every((k,i)=>!i||k!==stride[i-1]),'no alternating steps');
 assert(move>.16&&r.load.every(x=>x>100),'insufficient progress or support');
 assert(dx?Math.sign(dx)*yaw>12&&Math.abs(yaw)<55:Math.abs(yaw)<(pursuit?22:10),'steering');
 assert(Math.hypot(...r.hip.map((v,i)=>v-settled[i]))<.02,'drifting after release');
}
async function main(files){
 const pursuit=files[0]==='--pursuit';
 if(pursuit)files.shift();
 const rate=files[0]==='--30hz'?30:10;
 if(rate===30)files.shift();
 assert(files.length,'Pass fitted humanoid paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-lead-')),bin=path.join(dir,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files){
   const model=await asset(file);
   console.log(model.meta.ext);
   const cases=pursuit?[[0,1.2,0],[0,1.2,.2]]:[[0,.92],[.42,.81],[-.42,.81]];
   const results=await Promise.allSettled(cases.map(async ([dx,dz,lift])=>{
    const e=engine(bin,model);
    try{await trial(e,dx,dz,rate,pursuit,lift)}finally{e.close()}
   }));
   for(const result of results)if(result.status==='rejected')throw result.reason;
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
