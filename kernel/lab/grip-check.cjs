'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {asset,engine}=require('./sandbox-engine.cjs');

// The default camera's right vector is approximately (.974,0,-.228).
const cases=[
 [5,[.59,0,-.137]], [11,[-.59,0,.137]],
 [5,[-.55,.22,.10]], [11,[.55,.22,-.16]],
 [5,[0,.20,-1.2]], [5,[0,0,-1.6]],
 [5,[.22,.12,.91],1/30], [11,[-.22,-.12,-.91],1/30],
 [5,[.59,0,-.137],.15,.45,60], [2,[0,0,-.75],.15,2,60]
];
async function trial(e,[id,d,ramp=.3,release=4.3,hz=30]){
 async function step(n,mode=null,target=null){
  const b=await e.advance({steps:n,mode,id:target?id:-1,target:target||[0,0,0],gain:1,drive:true,press:false});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const p=i=>Array.from(a.slice(13+i*3,16+i*3));
  return {waist:p(0),hand:p(id),feet:[p(8),p(14)],load:[a[5],a[6]]};
 }
 let start=await step(0,'idle');
 for(let i=0;i<25;i++)start=await step(24);
 const axis=Math.abs(d[0])>Math.abs(d[2])?0:2;
 const along=(a,b)=>(a[axis]-b[axis])*Math.sign(d[axis]);
 const steps=[],air=[false,false],loaded=[0,0],last=start.feet.slice();
 let state,hand=0,body=0;
 for(let i=1;i<=Math.round((release+3)*hz);i++){
  const t=i/hz;
  const target=start.hand.map((v,j)=>v+d[j]*Math.min(1,t/ramp));
  state=await step(240/hz,null,t<=release?target:null);
  assert(state.waist[1]>.82*start.waist[1],'lost stance at '+t);
  if(t<=release){
   hand=Math.max(hand,along(state.hand,start.hand));
   body=Math.max(body,along(state.waist,start.waist));
  }
  for(const k of [0,1]){
   const foot=state.feet[k];
   if(state.load[k]<10&&state.load[1-k]>300&&foot[1]>start.feet[k][1]+.005)air[k]=true;
   loaded[k]=state.load[k]>100?loaded[k]+1:0;
   if(air[k]&&loaded[k]>=2){
    if(along(foot,last[k])>.045){steps.push(k);last[k]=foot}
    air[k]=false;
   }
  }
 }
 const move=along(state.waist,start.waist);
 console.log(id,d.join('/'),hz,steps.join('')||'-',...[hand,body,move].map(x=>Math.round(1000*x)),state.load.map(Math.round));
 assert(state.load.every(x=>x>100),'no double support after release');
 if(release>4){
  assert(hand>.10&&body>.05&&move>.08,'insufficient reach or progress');
  assert(steps.length>=2&&steps[0]!==steps[1],'missing support exchange');
 }
}
async function main(files){
 assert(files.length,'Pass fitted humanoid paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-grip-')),bin=path.join(dir,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files){
   const model=await asset(file);
   console.log(model.meta.ext);
   const results=await Promise.allSettled(cases.map(async test=>{
    const e=engine(bin,model);
    try{await trial(e,test)}catch(err){err.message=test.join(' ')+': '+err.message;throw err}
    finally{e.close()}
   }));
   for(const r of results)if(r.status==='rejected'){console.error(r.reason);process.exitCode=1}
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
