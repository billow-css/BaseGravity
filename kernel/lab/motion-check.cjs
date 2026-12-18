'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {asset,engine}=require('./sandbox-engine.cjs');

const paths={
 slow:t=>[0,.19*t],fast:t=>[0,.57*t],back:t=>[0,-.22*t],
 left:t=>[.22*t,.25*t],right:t=>[-.22*t,.25*t],
 reverse:t=>[Math.min(.65,t*2)-Math.min(1.2,Math.max(0,t-2)*2.4),0],
 circle:t=>[.72*(1-Math.cos(t*Math.PI/4)),.72*Math.sin(t*Math.PI/4)]
};
async function test(e,name){
 const hz=30,hand=name==='right'?11:5;
 let tick=0;
 async function advance(target,posture=null){
  const b=await e.advance({mode:tick?null:'idle',steps:240/hz,adaptive:true,posture,
   id:target?hand:-1,target:target||[0,0,0],drive:true,press:false,gain:1});
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  tick+=240/hz;
  assert.equal(a[0],tick,'session reset');
  const p=i=>Array.from(a.slice(13+i*3,16+i*3));
  return {hip:p(0),hand:p(hand),feet:[p(8),p(14)],load:[a[5],a[6]],knees:a[7]+a[8],
   seat:a[11],pose:a.at(-8),busy:a.at(-7),pitch:a.at(-6),yaw:a.at(-4),gear:a.at(-3),assist:a.at(-1)};
 }
 let a;
 for(let i=0;i<=2*hz;i++)a=await advance();
 const start=a;
 if(name==='poses'){
  for(const next of ['sit','kneel','sit','idle']){
   let changing=false;
   const seconds=next==='idle'||a.pose===0?5:8;
   for(let i=0;i<seconds*hz;i++){
    const prev=a;
    a=await advance(null,i?null:next);
    changing||=!!a.busy;
    assert(Math.abs(a.pitch)<.48&&Math.abs(a.hip[1]-prev.hip[1])<.095,'jump or fall');
   }
   console.log(name,next,a.pose,a.busy,Math.round(a.seat),Math.round(a.knees),a.load.map(Math.round));
   assert(changing&&!a.busy&&a.assist===0,'incomplete transfer');
   assert.equal(a.pose,['idle','sit','kneel'].indexOf(next));
   assert(next==='sit'?a.seat>150:next==='kneel'?a.knees>90:a.load.every(v=>v>100),'missing support');
  }
  return;
 }
 const end=name==='circle'?8:5,air=[false,false],last=start.feet.slice(),steps=[];
 let gear=0,flight=0,peak=0,stop,reach,settled;
 const dist=(p,q)=>Math.hypot(p[0]-q[0],p[2]-q[2]);
 for(let i=1;i<=(end+3)*hz;i++){
  const t=i/hz,[x,z]=paths[name](t);
  const target=start.hand.map((v,j)=>v+[x,.12,z][j]);
  a=await advance(t<=end?target:null);
  assert(a.hip[1]>.82*start.hip[1],'lost stance at '+t);
  gear=Math.max(gear,a.gear);
  peak=Math.max(peak,a.hip[0]);
  if(a.load[0]+a.load[1]<5)flight++;
  for(const k of [0,1]){
   if(a.load[k]<10&&a.load[1-k]>180&&a.feet[k][1]>a.feet[1-k][1]+.01)air[k]=true;
   if(air[k]&&a.load[k]>110){
    if(dist(a.feet[k],last[k])>.045)steps.push(k);
    last[k]=a.feet[k];air[k]=false;
   }
  }
  if(t===end){stop=a;reach=dist(target,a.hand)}
  if(t===end+2)settled=a;
 }
 const [x,,z]=a.hip;
 console.log(name,steps.join(''),gear,flight,...[x,z,a.yaw,reach,dist(stop.hip,a.hip)].map(v=>v.toFixed(3)));
 assert(a.load.every(v=>v>100)&&a.assist===0&&dist(a.hip,settled.hip)<.03,'not settled');
 assert(steps.length>=4&&steps.some((s,i)=>i&&s!==steps[i-1]),'missing steps');
 if(name==='fast')assert(gear===3&&flight&&z>1.6&&reach<.5&&dist(stop.hip,a.hip)<.65,'running');
 if(name==='slow')assert(gear<3&&z>.45&&reach<.3,'walking');
 if(name==='back')assert(z<-.5,'backward');
 if(name==='reverse')assert(peak>.15&&x<-.15,'reversal');
 if(name==='circle')assert(peak>.75&&a.yaw>3&&Math.hypot(x,z)<.85,'curve');
 if(name==='left'||name==='right'){
  const sign=name==='left'?1:-1;
  assert(x*sign>.5&&z>.5&&a.yaw*sign>.28,'diagonal');
 }
 return steps.length;
}
async function main(files){
 assert(files.length,'Pass fitted humanoid paths');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-motion-')),bin=path.join(dir,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files){
   const model=await asset(file);
   console.log(model.meta.ext);
   const names=['poses',...Object.keys(paths)];
   const results=await Promise.allSettled(names.map(async name=>{
    const e=engine(bin,model);
    try{return await test(e,name)}finally{e.close()}
   }));
   for(const [i,r] of results.entries())if(r.status==='rejected'){
    console.error(names[i],r.reason);process.exitCode=1;
   }
   if(results[1].value>=results[2].value)throw Error('no cadence increase');
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
