'use strict';
const {joints:stops}=require('../../../engine/animation/motion/calibration.cjs');
const fs=require('node:fs'),{parseArgs}=require('node:util');
const {prepare,dt}=require('./lab.cjs');
const {observeRig}=require('../../../engine/animation/motion/trace.cjs');
const {describe,evidence}=require('../../../engine/animation/motion/relations.cjs');
const {rigShape,gesture,transfer}=require('./gesture.cjs');
const {plan}=require('../../../engine/animation/motion/intent.cjs');
const {sub,unit}=require('../../../engine/animation/motion/geometry.cjs');

const {palmBinding}=require('../../../engine/animation/motion/palm.cjs');
function capture({model,motion,seconds=3}={}){
 const {r,model:m}=prepare({model,motion}),obs=observeRig(r),frames=[];
 try{
  const body=describe(obs.meta,r,m),hands=['左','右'].map(s=>palmBinding(m.bones,s));
  const {clip}=r.action;
  const count=Math.floor(Math.min(seconds,clip.duration)/dt+1e-7);
  if(count<2||count>360||!Number.isFinite(count))throw Error('Invalid motion duration');
  const arms=r.limits.filter(l=>!l.isLeg);
  for(let k=0;k<count;k++){
   r.step(dt,9.8);
   const {A,time,control}=obs.sample();
   if(!A||Math.abs(time-(k+1)*dt)>1e-6)throw Error('Missing reference at tick '+(k+1));
   const axes=A.axes.filter((_,j)=>!obs.meta.limbs[j].isLeg);
   const {points}=A;
   const normals=body.arms.map(([, ,c,d],i)=>hands[i].at(r.action.fingers,unit(sub(points[d],points[c]))));
   frames.push({time:k*dt,points,normals,twist:hands.map(h=>h.twist),
    ranges:arms.map(l=>l.range),wrist:arms.map(l=>stops.wrist[1]*l.tipRange),
    shoulderTrack:['左','右'].map(side=>!!(r.action.fingers[side+'肩']||r.action.fingers[side+'肩P'])),
    busy:axes.map((a,i)=>!a?.tracked||a.busy||body.arms[i].some(j=>control.fixed.includes(j)))})
  }
  return {body,frames,dt,offset:dt,calibrated:hands.map(h=>h.calibrated)}
 }finally{obs.stop()}
}
function report(target,source,annotations,info={},write,fixed=false){
 const {body,frames,dt,offset=0,calibrated}=target;
 const x=plan(body,frames,{annotations,sourceBody:source?.body,sourceFrames:source?.frames,dt,fixed});
 const {status,reason,inferred,tasks,initial,result,attempts,coordination}=x;
 const summary={...info,fixed,shoulders:coordination?.map(c=>c.reason),status,reason,samples:frames.length,offset,dt,calibrated,
  inferred,tasks,before:initial?.reasons,after:result?.reasons,keptOriginal:x.frames===frames};
 if(write){
  write({type:'meta',...info,dt,offset,meta:body.meta,collars:body.collars});
  for(let k=0;k<frames.length;k++){
   const A=frames[k],C=x.frames[k];
   write({type:'frame',time:A.time,A,C,before:evidence(body,A),after:evidence(body,C)})
  }
  write({type:'summary',...summary,initial,result,attempts,coordination})
 }
 return summary
}
function matrix(write,fixed=false){
 const nominal=rigShape(),rows=[];
 const clips=['head','cross','clap'].map(name=>[name,gesture(nominal,name)]);
 for(const length of [.8,1.1])for(const radius of [.12,.16,.20]){
  const shape=rigShape({length,radius});
  for(const [name,source] of clips){
   const frames=transfer(source,shape);
   rows.push(report({body:shape.body,frames,dt:source.dt},source,undefined,{name,length,radius},write,fixed))
  }
 }
 return rows
}
function main(){
 const str={type:'string'};
 const {values:o}=parseArgs({options:{fixed:{type:'boolean'},model:str,vmd:str,source:str,annotations:str,seconds:str,out:str}});
 const seconds=Number(o.seconds??3);
 if(!(seconds>0&&seconds<=3))throw Error('短窗时长应在 (0,3] 秒内');
 if(!!o.model!==!!o.vmd||(!o.model&&(o.annotations||o.source||o.seconds)))throw Error('请同时提供 --model 和 --vmd');
 const buffer=file=>Uint8Array.from(fs.readFileSync(file)).buffer;
 const fd=o.out===undefined?null:fs.openSync(o.out,'wx',0o600);
 const write=fd===null?null:row=>fs.writeSync(fd,JSON.stringify(row)+'\n');
 try{
  if(!o.model){
   for(const row of matrix(write,o.fixed))console.log(row.name,row.length,row.radius,row.status,row.shoulders?.join()||row.reason);
   return
  }
  const motion=buffer(o.vmd);
  const read=file=>capture({model:buffer(file),motion,seconds});
  const annotations=o.annotations?JSON.parse(fs.readFileSync(o.annotations,'utf8')):undefined;
  console.log(JSON.stringify(report(read(o.model),o.source?read(o.source):null,annotations,{},write,o.fixed)))
 }finally{if(fd!==null)fs.closeSync(fd)}
}
module.exports={palmBinding,capture,report,matrix};
if(require.main===module)try{main()}catch(error){console.error(error.message);process.exitCode=1}
