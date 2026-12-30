'use strict';
const {joints:stops}=require('./calibration.cjs');
const {add,sub,mul,norm,dot,unit,cross,rotate}=require('./geometry.cjs');
const {space,mix,clamp,rules}=require('./relations.cjs');
const dist=(a,b)=>norm(sub(a,b));
const angle=(u,v)=>Math.acos(clamp(dot(unit(u),unit(v)),-1,1));
const project=(v,n)=>sub(v,mul(n,dot(v,n)));
function perpendicular(v,n){
 const w=project(v,n);
 return norm(w)>1e-7?unit(w):null
}
function axisMix(a,b,t){
 const m=mix(a,b,t);
 return norm(m)<1e-6?null:unit(m)
}
function plane(a,b){
 const n=cross(a,b);
 return norm(n)>1e-7?unit(n):null
}
// Two links intersect on a circle. The pole selects the bending plane,
// and the hand segment keeps its own length. Never stretch to a missed task.
function reach(points,ids,target,direction,pole,range){
 const [a,b,c,d]=ids,s=points[a],u=dist(s,points[b]),v=dist(points[b],points[c]);
 const palm=dist(points[c],points[d]),delta=sub(sub(target,mul(direction,palm)),s);
 if(Math.min(u,v,palm,norm(delta))<1e-7)return null;
 const axis=unit(delta),y=perpendicular(pole,axis);
 if(!y)return null;
 const lo=Math.sqrt(u*u+v*v+2*u*v*Math.cos(stops.elbow[1]*range));
 const length=clamp(norm(delta),lo,u+v);
 const x=(length*length+u*u-v*v)/(2*length);
 const elbow=add(s,add(mul(axis,x),mul(y,Math.sqrt(Math.max(0,u*u-x*x)))));
 const wrist=add(s,mul(axis,length)),hand=add(wrist,mul(direction,palm));
 return {elbow,wrist,hand,miss:dist(target,hand)}
}
function fade(task,time,variant={}){
 const delta=Math.max(0,task.start-time,time-task.end);
 const padding=time<task.start?variant.lead:variant.trail;
 const t=clamp(1-delta/(padding??rules.padding));
 return t*t*t*(10-15*t+6*t*t)
}
function involves(task,i){return task.type!=='head'||task.side===i}
function goal(body,p,task,i,variant,time){
 const {world,vector,width}=space(body,p),sign=i?-1:1;
 const {depth=0,lateral=0,bend=0}=variant;
 const palm=body.palms[i].r,head=body.head;
 if(task.type==='head'){
  let n=unit(vector([sign*(.65+lateral),1,.10+depth]));
  if(task.anchors){
   const k=Math.round(clamp((time-task.start)/(task.end-task.start))*(task.anchors.length-1));
   n=unit(vector(task.anchors[k]))
  }
  return {target:add(p[head.a],mul(n,head.r+palm+.002)),
   direction:perpendicular(vector([-sign,.45,0]),n),normal:mul(n,-1),
   pole:vector([sign*(.8+bend),0,.1-bend])}
 }
 if(task.type==='clap'){
  const z=width*(1.12+depth);
  return {target:world([sign*(palm+.001),width*(-.12+lateral),z]),
   direction:unit(vector([0,.40,.92])),normal:vector([-sign,0,0]),
   pole:vector([sign*(.85+bend),-.85+bend,.22])}
 }
 const outer=task.side===i;
 const z=body.chest.r+width*((outer?(variant.outerDepth??.70):.55)+depth);
 return {target:world([-sign*width*(.33+lateral),width*((variant.lift??0)-(outer?.10:.52)),z]),
  direction:unit(vector([-sign,outer?.08:-.05,.24])),normal:vector([0,0,-1]),
  pole:vector([sign*(1+bend),outer?-.25+bend:-.04+bend,1.25])}
}
// Transfer the measured palm normal by the minimum hand swing, then
// apply only a bounded roll about the new hand direction.
function palmNormal(old,from,to,wanted,amount,canTwist){
 if(!old)return null;
 const n=plane(from,to),a=n?rotate(old,n,angle(from,to)):old;
 const v=perpendicular(a,to),w=perpendicular(wanted,to);
 if(!v||!w||!canTwist)return v;
 const roll=Math.atan2(dot(to,cross(v,w)),dot(v,w));
 return rotate(v,to,clamp(roll*amount,-1.0,1.0))
}
function reroute(body,source,task,variant={}){
 const t=fade(task,source.time,variant);
 if(!t)return source;
 const points=source.points.slice(),normals=source.normals.slice(),frame=space(body,source.chestRef??source.points);
 let reachError=0;
 for(const [i,ids] of body.arms.entries()){
  if(!involves(task,i))continue;
  const [a,b,c,d]=ids,p=source.points;
  const g=goal(body,source.chestRef??p,task,i,variant,source.time),dir=unit(sub(p[d],p[c]));
  if(!g.direction)return null;
  const direction=axisMix(dir,g.direction,t);
  if(!direction)return null;
  const away=4*t*(1-t)*(variant.arc??(task.type==='cross'?0:.055));
  const open=task.type==='clap'?(i?-1:1)*.075*t*(1-t):0;
  const target=add(mix(p[d],g.target,t),frame.vector([open,4*t*(1-t)*(variant.rise??0),away]));
  // Preserve the source elbow at the ends, including the original
  // direction of flexion as a straight reference starts to bend.
  const base=perpendicular(sub(p[b],p[a]),unit(sub(p[c],p[a])))||unit(g.pole);
  const pole=mix(base,unit(g.pole),t);
  const fit=reach(p,ids,target,direction,pole,source.ranges[i]);
  if(!fit)return null;
  points[b]=fit.elbow;points[c]=fit.wrist;points[d]=fit.hand;
  normals[i]=palmNormal(normals[i],dir,direction,g.normal,t,source.twist[i]);
  reachError=Math.max(reachError,fit.miss)
 }
 return {...source,points,normals,reachError}
}
function variants(task){
 const rows=[{}];
 if(task.type==='cross'){
  for(const lift of [.18,.30])for(const depth of [-.06,.02])
   rows.push({depth,bend:.43,lateral:-.056,arc:0,lift});
  for(const depth of [-.04,.02,.08])for(const bend of [.25,.6])
   rows.push({depth,bend,lateral:-.044,arc:-.012});
  return rows
 }
 if(task.type==='clap')for(const lateral of [.15,.30])for(const bend of [.1,.45])
  rows.push({depth:.02,bend,lateral,arc:.016});
 for(const depth of (task.type==='head'?[-.24,.32,.56]:[-.15,.12,.23])){
  for(const bend of [-.24,.20]){
   const lateral=task.type==='head'?.33:-.12;
   rows.push({depth,bend,lateral,arc:bend>0?.09:.03})
  }
 }
 return rows
}
module.exports={reach,reroute,variants,angle,plane,perpendicular,involves,fade};
