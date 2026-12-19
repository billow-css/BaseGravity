'use strict';
// Same 17 landmarks and thresholds as the lab. No impulse tracing in the live scene.
const limits={distanceMM:150,changeMM:4};
const groups=[5,0,0,0,0,1,1,1,2,2,2,2,3,3,3,4,4];
const slots=[2,3,4,5,6,8,9,10,11,12,13,14,16,17,18,0,1];
function capture(s,clip,value,hip,cut){
 const layer=clip.layer;
 if(!layer||clip.duration>600)return null;
 const {order}=s.binding;
 let strip=layer.live;
 if(!strip||strip.path!==layer.path||strip.enabled!==layer.enabled){
  strip=layer.live={path:layer.path,enabled:layer.enabled,flags:new Uint8Array(Math.round(120*clip.duration)+1),
   revision:0,lo:Infinity,hi:-1}
 }
 // The host may queue several samples before the worker returns. Copy the
 // actual reference before its reusable pose buffer is overwritten.
 const target=new Float32Array(51);
 for(let i=0;i<slots.length;i++){
  const p=value(order[slots[i]]);
  for(let k=0;k<3;k++)target[i*3+k]=p[k]-hip[k]
 }
 return {strip,index:Math.round(clip.time*120),target,cut}
}
function record(s,frame,yaw){
 const {strip,index,target,cut}=frame;
 if(s.r.action.clip?.layer?.live!==strip)return;
 const {order}=s.binding,nodes=s.r.body;
 const a=nodes[order[7]].p,b=nodes[order[15]].p;
 const cx=.5*(a[0]+b[0]),cy=.5*(a[1]+b[1]),cz=.5*(a[2]+b[2]);
 const cos=Math.cos(yaw),sin=Math.sin(yaw),actual=new Float32Array(51);
 const prev=!cut&&s.lastLive?.strip===strip&&s.lastLive.index===index-1?s.lastLive:null;
 const before=prev?.prev;
 let flag=0,change=false;
 for(let i=0;i<slots.length;i++){
  const p=nodes[order[slots[i]]].p,j=i*3;
  const x=p[0]-cx,z=p[2]-cz;
  actual[j]=cos*x-sin*z;actual[j+1]=p[1]-cy;actual[j+2]=sin*x+cos*z;
  const group=groups[i];
  let distance=0,delta=0,gap=0;
  for(let k=j;k<j+3;k++){
   distance+=(actual[k]-target[k])**2;
   if(before){
    const d=before.actual[k]-2*prev.actual[k]+actual[k];
    delta+=d*d;gap+=(d-before.target[k]+2*prev.target[k]-target[k])**2
   }
  }
  if(s.info.weights?.[group]&&distance*1e6>=limits.distanceMM**2)flag|=1;
  if(before&&prev.weights?.[group]&&Math.min(delta,gap)*1e6>=limits.changeMM**2)change=true
 }
 function write(i,bits){
  if(strip.flags[i]===bits)return;
  strip.flags[i]=bits;strip.lo=Math.min(strip.lo,i);strip.hi=Math.max(strip.hi,i);strip.revision++
 }
 write(index,flag);
 if(change)write(index-1,strip.flags[index-1]|2);
 if(prev)prev.prev=null;
 s.lastLive={index,strip,actual,target,weights:s.info.weights,prev}
}
module.exports={capture,record,groups,limits};
