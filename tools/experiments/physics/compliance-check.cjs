'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {load,rig}=require('./assets.cjs');
const {asset,engine}=require('./sandbox-engine.cjs');
const target=(p,i)=>p.map((v,j)=>v+[.15,.20,.20][j]*Math.min(1,i/15));
const mm=(a,b)=>Math.round(1000*Math.hypot(...a.map((v,j)=>v-b[j])));

async function legacy(file){
 const random=Math.random;
 let seed=7183;
 try{
  Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const r=rig((await load(file)).model);
  Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true,adaptive:true,autoRise:false});
  const hand=r.limits.find(l=>!l.isLeg).d;
  for(let i=0;i<300;i++)r.step(1/120,9.8,null);
  const p=hand.p.slice();
  for(let i=1;i<=120;i++)r.step(1/120,9.8,{a:hand,target:target(p,Math.ceil(i/4))});
  const gap=mm(hand.p,target(p,30)),phase=r.drive.phase;
  for(let i=0;i<120;i++)r.step(1/120,9.8,null);
  return {gap,phase,after:mm(hand.p,p)};
 }finally{Math.random=random}
}

async function compare(bin,file){
 const baseline=await legacy(file),model=await asset(file),e=engine(bin,model);
 async function step(steps,mode=null,mobile=true,t=null){
  const b=await e.advance({steps,mode,mobile,follow:false,target:t||[0,0,0],id:t?5:-1,gain:1,drive:true,press:false});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const point=i=>Array.from(a.slice(13+3*i,16+3*i));
  return {hand:point(5),shoulder:point(3),feet:[point(8),point(14)],load:[a[5],a[6]],height:point(0)[1]};
 }
 async function rest(mobile){
  let a=await step(0,'idle',mobile);
  for(let i=0;i<25;i++)a=await step(24);
  return a;
 }
 async function pull(mobile){
  const a=await rest(mobile);
  let r;
  for(let i=1;i<=30;i++)r=await step(8,null,mobile,target(a.hand,i));
  const gap=mm(r.hand,target(a.hand,30)),shoulder=mm(r.shoulder,a.shoulder);
  for(let i=0;i<10;i++)r=await step(24);
  return {gap,shoulder,after:mm(r.hand,a.hand)};
 }
 try{
  const old=await pull(false),flex=await pull(true);
  console.log(model.meta.ext,'mm',{baseline,old,flex});
  assert(flex.gap<old.gap&&flex.after<100&&flex.shoulder>old.shoulder,'short pull');
  const a=await rest(true),swing=[false,false];
  let r;
  for(let i=1;i<=48;i++){
   const t=a.hand.map((v,j)=>v+[0,.25,.48][j]*Math.min(1,i/15));
   r=await step(24,null,true,i<=22?t:null);
   for(const k of [0,1]){
    if(r.load[k]<10&&r.load[1-k]>300&&r.feet[k][1]-a.feet[k][1]>.005)swing[k]=true;
   }
  }
  const dz=r.feet.map((p,k)=>Math.round(1000*(p[2]-a.feet[k][2])));
  console.log('step mm',dz,'unloaded',swing,'final N',r.load.map(Math.round));
  assert(swing.some((v,k)=>v&&dz[k]>70&&Math.abs(dz[1-k])<30),'no supported step');
  assert(r.load.every(v=>v>100)&&Math.abs(r.height-a.height)<.05,'lost support');
 }finally{e.close()}
}
async function main(files){
 assert(files.length,'Pass fitted humanoid model paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-flex-')),bin=path.join(dir,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files)await compare(bin,file);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
