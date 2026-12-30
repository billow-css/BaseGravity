'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {asset,engine}=require('./sandbox-engine.cjs');

// Keep one hand grabbed throughout. Positive distances point outwards.
const cases=[ // hand, reversal time, destination, input Hz
 [5,.30,-.55,60],[11,.30,-.55,60],
 [5,.70,-.55,30],[11,.70,-.55,30],
 [5,3.2,-.55,30],[11,3.2,-.55,30],
 [5,6,0,60],[11,6,0,60]
];
async function trial(e,[id,turn,end,hz]){
 const sign=id===5?1:-1,release=turn+6;
 async function step(n,mode=null,target=null){
  const b=await e.advance({steps:n,mode,id:target?id:-1,target:target||[0,0,0],gain:1,drive:true,press:false});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const p=i=>Array.from(a.slice(13+i*3,16+i*3));
  return {waist:p(0),hand:p(id),feet:[p(8),p(14)],load:[a[5],a[6]]};
 }
 let start=await step(0,'idle');
 for(let i=0;i<25;i++)start=await step(24);

 const x=(p,q)=>sign*(p[0]-q[0]);
 const mm=v=>Math.round(1000*v);
 const steps=[],air=[false,false],loaded=[0,0],last=start.feet.slice();
 let state,peak=0,hand=0,gap=0;
 for(let i=1;i<=Math.round((release+3)*hz);i++){
  const t=i/hz;
  const d=.65*Math.min(1,t/.3)+(end-.65)*Math.min(1,Math.max(0,t-turn)/.5);
  const target=start.hand.map((v,j)=>v+sign*d*[1,0,-.23][j]);
  state=await step(240/hz,null,t<=release?target:null);
  assert(state.waist[1]>.82*start.waist[1],'lost stance at '+t);
  if(t<=turn)peak=Math.max(peak,x(state.waist,start.waist));
  if(t<=release){
   hand=Math.max(hand,x(start.hand,state.hand));
   gap=Math.abs(x(target,state.hand));
  }
  for(const k of [0,1]){
   const foot=state.feet[k];
   if(state.load[k]<10&&state.load[1-k]>300&&foot[1]>start.feet[k][1]+.005)air[k]=true;
   loaded[k]=state.load[k]>100?loaded[k]+1:0;
   if(air[k]&&loaded[k]>=2){
    const dx=x(foot,last[k]);
    if(Math.abs(dx)>.045)steps.push({k,t,dx});
    last[k]=foot;
    air[k]=false;
   }
  }
 }
 const move=x(state.waist,start.waist);
 const back=steps.filter(s=>s.t>turn&&s.t<=release&&s.dx<0);
 console.log(id,turn,end,steps.map(s=>(s.dx<0?'-':'+')+s.k+'@'+s.t.toFixed(2)).join(' '),...[peak,move,hand,gap].map(mm),state.load.map(Math.round));
 assert(back.length>=2&&back.some(s=>s.k!==back[0].k),'missing return steps');
 assert(back[0].t-turn<2.5,'slow reversal');
 assert(gap<.16,'hand still too far from the cursor');
 if(end===0){
  assert(peak>.15&&peak-move>.12&&Math.abs(move)<.13,'failed to return to origin');
 }else{
  assert(hand>.35&&move<-.08,'body did not follow the hand back across the start');
  if(turn===.30)assert(steps[0].dx<0,'initial step not cancelled');
 }
 assert(state.load.every(x=>x>100),'no double support after release');
}
async function main(files){
 assert(files.length,'Pass fitted humanoid paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-reversal-')),bin=path.join(dir,'solver');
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
