'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {asset,engine}=require('./sandbox-engine.cjs');

async function trial(bin,model,id,offset){
 let angles,peak=0,minimum=Infinity;
 const e=engine(bin,{...model,pose(line,live){
  const fields=line.split(' ');
  angles=fields.splice(-40).map(Number);
  return model.pose(fields.join(' '),live);
 }});
 try{
  let base;
  for(let i=0;i<=90;i++){
   const t=Math.min(1,Math.max(0,(i-20)/12));
   const drag=i>20&&i<=65;
   const b=await e.advance({mode:i?null:'idle',steps:8,adaptive:true,drive:true,
    id:drag?id:-1,target:drag?base.map((x,j)=>x+offset[j]*t):[0,0,0],gain:2.5,press:false});
   const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
   if(i===20)base=Array.from(a.slice(13+3*id,16+3*id));
   const q=angles;
   assert(q.every(Number.isFinite));
   const use=[Math.hypot(q[20]/(q[20]>0?.92:.44),q[21]/.48,q[22]/.54),
    Math.hypot(q[25]/(q[25]>0?48:40),q[26]/36)*180/Math.PI];
   for(const side of [0,1]){
    const j=side*7,k=side*5;
    use.push(Math.hypot(q[31+k]/57,q[32+k]/26)*180/Math.PI,
     Math.hypot(q[9+j]/34,q[10+j]/18)*180/Math.PI);
    assert(q[8+j]>=0&&q[8+j]<=2.36&&q[12+j]>=0&&q[12+j]<=2.48,'hinge exceeded');
   }
   peak=Math.max(peak,...use);
   minimum=Math.min(minimum,Math.hypot(...[0,1,2].map(k=>a[34+k]-a[52+k])));
   assert(peak<=1.000001,'combined stop exceeded');
   assert(minimum>.145,'knees passed through each other');
  }
  return [id,peak.toFixed(3),Math.round(minimum*1000)];
 }finally{e.close()}
}
async function main(files){
 assert(files.length,'Pass fitted humanoid paths');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-joints-')),bin=path.join(tmp,'solver');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',
   '-DLAB_CHECK_ANGLES',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const file of files){
   const m=await asset(file);
   const cases=[[2,[1,-.5,-1]],[1,[-1,-.4,1]],[5,[-1,.8,.8]],[11,[1,.8,-.8]],
    [7,[-.6,.3,.1]],[13,[.6,.3,.1]],[8,[-.7,.55,.1]],[14,[.7,.55,-.1]]];
   const results=await Promise.allSettled(cases.map(([id,d])=>trial(bin,m,id,d)));
   for(const [i,r] of results.entries()){
    if(r.status==='fulfilled')console.log(m.meta.ext,...r.value);
    else{console.error(cases[i][0],r.reason);process.exitCode=1}
   }
  }
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
