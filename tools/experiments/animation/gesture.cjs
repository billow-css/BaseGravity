'use strict';
const {joints:stops}=require('../../../engine/animation/motion/calibration.cjs');
const {describe,space,validate}=require('../../../engine/animation/motion/relations.cjs');
const {reach,perpendicular,reroute}=require('../../../engine/animation/motion/routes.cjs');
const {add,sub,mul,norm,unit}=require('../../../engine/animation/motion/geometry.cjs');
const {observeRig}=require('../../../engine/animation/motion/trace.cjs');
const {prepare}=require('./lab.cjs');

function rigShape(options={}){
 const {r,model}=prepare({girdle:true,...options}),watch=observeRig(r);
 r.step(1/120,9.8);
 const {meta}=watch,points=watch.sample().A.points;
 watch.stop();
 const limits=r.limits.filter(l=>!l.isLeg);
 return {body:describe(meta,r,model),points,ranges:limits.map(l=>l.range),wrist:limits.map(l=>l.tipRange*stops.wrist[1])}
}
const gestures={
 head:{type:'head',start:.4,end:.6,hand:'left'},
 cross:{type:'cross',start:.4,end:.6,outer:'right'},
 clap:{type:'clap',at:.5}
};
// Controlled geometric clips. Author once on the nominal rig, then copy
// directions to the target rig while retaining each target segment length.
function gesture(shape,name,variant={}){
 const {body,points:rest,wrist,ranges}=shape,points=structuredClone(rest);
 const {world,vector}=space(body,points),dt=1/60;
 const [task]=validate([gestures[name]],1,dt);
 const normals=body.arms.map((ids,i)=>{
  const sign=i?-1:1;
  const dir=unit(vector(name==='head'&&i===0?[-.8,.59,-.05]:name==='cross'?[-sign,.04,.27]:[0,.4,.92]));
  const target=world(name==='head'&&i===0?[.30,.355,.085]:name==='cross'?[sign*.01,i?-.025:-.228,i?.465:.425]:[sign*.27,-.06,.43]);
  const pole=vector(name==='head'&&i===0?[sign,0,0]:name==='cross'?[sign,i?-.25:-.85,.65]:[sign,-.6,.5]);
  const {elbow,wrist,hand}=reach(points,ids,target,dir,pole,ranges[i]);
  points[ids[1]]=elbow;points[ids[2]]=wrist;points[ids[3]]=hand;
  const n=vector(name==='head'&&i===0?[0,-1,0]:name==='cross'?[0,0,-1]:[-sign,0,0]);
  return perpendicular(n,dir)
 });
 const frames=Array.from({length:61},(_,k)=>reroute(body,{points,normals,ranges,wrist,
  time:k*dt,busy:[false,false],twist:[true,true]},task,variant));
 return {frames,body,dt,annotations:[gestures[name]]}
}
function transfer(source,shape){
 const {body,points:rest,ranges,wrist}=shape;
 return source.frames.map(f=>{
  const points=rest.slice();
  for(let i=0;i<2;i++){
   const ids=body.arms[i],from=source.body.arms[i];
   for(let j=1;j<4;j++){
    const a=ids[j-1],b=ids[j];
    const direction=unit(sub(f.points[from[j]],f.points[from[j-1]]));
    points[b]=add(points[a],mul(direction,norm(sub(rest[b],rest[a]))))
   }
  }
  return {...f,points,wrist,ranges,reachError:0}
 })
}
module.exports={rigShape,gestures,gesture,transfer};
