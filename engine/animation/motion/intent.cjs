'use strict';
const {wristUsage}=require('./joint-review.cjs');
const {joints:stops}=require('./calibration.cjs');
const {sub,norm,dot}=require('./geometry.cjs');
const {scan}=require('./sweep.cjs');
const {rules,evidence,assess,infer,validate}=require('./relations.cjs');
const {reroute,variants,angle,plane,involves,fade}=require('./routes.cjs');

const {move,shoulderSearch,collarSweep,collarQuality}=require('./cross.cjs');

function collisions(body,frames,arms,source,collars){
 const {meta}=body,moving=new Set(arms.flatMap(i=>body.arms[i].slice(collars?0:1)));
 const pairs=meta.pairs.flatMap(([a,b],id)=>{
  const A=meta.capsules[a],B=meta.capsules[b];
  return [A.a,A.b,B.a,B.b].some(k=>moving.has(k))?[{id,A,B}]:[]
 });
 const {chain,points}=collars?collarSweep(body,frames,source):
  {chain:body.arms,points:frames.map(f=>f.points)};
 const r=scan([{chain,pairs}],points,{tolerance:rules.compression});
 return {peak:r.peak,count:r.hits.length,unknown:r.unknown.length,first:r.hits[0]??r.unknown[0]??null,
  interior:r.hits.filter(h=>h.t>0).length,pairs:pairs.length}
}
function quality(body,frames,source,arms,dt){
 let wrist=0,elbow=0,jump=0,drift=0,cost=0,miss=0,roll=0,flip=false;
 for(const i of arms){
  const [a,b,c,d]=body.arms[i];
  let prior=null,previous=null;
  for(let k=0;k<frames.length;k++){
   const f=frames[k],p=f.points,ref=source[k].points;
   const u=sub(p[b],p[a]),v=sub(p[c],p[b]),h=sub(p[d],p[c]);
   const bend=angle(u,v),n=plane(u,v);
   elbow=Math.max(elbow,bend-stops.elbow[1]*f.ranges[i]);
   wrist=Math.max(wrist,(wristUsage(f,i,v,h)-1)*f.wrist[i]);
   if(n&&bend>.10&&prior)jump=Math.max(jump,angle(n,prior));
   prior=bend>.10?n:null;
   const ru=sub(ref[b],ref[a]),rv=sub(ref[c],ref[b]),rn=plane(ru,rv);
   if(n&&rn&&bend>.16&&angle(ru,rv)>.16&&dot(n,rn)<0)flip=true;
   if(k&&f.normals[i]&&frames[k-1].normals[i])roll=Math.max(roll,angle(f.normals[i],frames[k-1].normals[i]));
   const delta=[b,c,d].map(j=>sub(p[j],ref[j]));
   for(let j=0;j<3;j++){
    cost+=dot(delta[j],delta[j]);
    if(previous)cost+=(.04*norm(sub(delta[j],previous[j]))/dt)**2
   }
   previous=delta;miss=Math.max(miss,f.reachError??0);
   for(const [x,y] of [[a,b],[b,c],[c,d]])drift=Math.max(drift,Math.abs(norm(sub(p[x],p[y]))-norm(sub(ref[x],ref[y]))))
  }
 }
 return {elbow,wrist,jump,drift,miss,roll,flip,cost:cost/frames.length}
}
function evaluateTask(body,frames,source,tasks,dt){
 const arms=[0,1].filter(i=>tasks.some(t=>involves(t,i)));
 const intent=assess(frames.map(f=>evidence(body,f)),tasks,dt);
 const joints=quality(body,frames,source,arms,dt);
 const collars=frames.some(f=>f.collars)?collarQuality(body,frames,source,dt):null;
 const geometry=collisions(body,frames,arms,source,collars);
 const reasons=[];
 if(collars){
  if(collars.drift>1e-7||collars.violation>1e-7)reasons.push('clavicle-limit');
  if(collars.speed>3)reasons.push('clavicle-speed');
  joints.cost+=collars.cost
 }
 if(geometry.count)reasons.push('penetration');
 if(geometry.unknown)reasons.push('uncertain-interval');
 if(joints.drift>1e-7)reasons.push('bone-length');
 if(joints.elbow>1e-6||joints.wrist>1e-6)reasons.push('joint-limit');
 if(joints.jump>.55||joints.flip)reasons.push('elbow-flip');
 if(joints.roll>.55)reasons.push('palm-flip');
 if(!intent.kept){
  if(intent.extras.length)reasons.push('extra-beat');
  if(intent.events.some(e=>e.missing))reasons.push('unknown-palm');
  if(intent.events.some(e=>e.wrong))reasons.push('lost-relation')
 }
 return {intent,joints,geometry,collars,reasons,ok:!reasons.length}
}
function plan(body,frames,{annotations,sourceBody,sourceFrames,dt,fixed=false,confirmed}){
 const duration=(frames.length-1)*dt;
 if(!(dt>0)||!Number.isFinite(dt)||frames.length<2||frames.length>360)throw Error('Invalid intent window');
 if(sourceFrames&&(!sourceBody||sourceFrames.length!==frames.length))throw Error('Source clock mismatch');
 for(const track of [frames,sourceFrames].filter(Boolean))if(track.some((f,i)=>
  !Number.isFinite(f.time)||Math.abs(f.time-i*dt)>1e-6))throw Error('Nonuniform clock');
 const data=sourceFrames??frames,ref=sourceFrames?sourceBody:body;
 const inferred=infer(data.map(f=>evidence(ref,f)),dt,!!sourceFrames);
 const tasks=confirmed??(annotations===undefined?inferred.filter(t=>t.confidence>=.8):validate(annotations,duration,dt));
 const stay=(status,reason)=>({status,reason,inferred,tasks,frames});
 if(!tasks.length)return stay('uncertain','no-confirmed-event');
 if([frames,sourceFrames].filter(Boolean).some(track=>track.some(f=>tasks.some(t=>
  fade(t,f.time)&&[0,1].some(i=>involves(t,i)&&f.busy[i])))))
  return stay('blocked','controlled');
 const initial=evaluateTask(body,frames,frames,tasks,dt);
 if(initial.ok)return {...stay('unchanged','already-safe'),initial,result:initial};
 // Each branch spans a whole gesture. Disjoint beats share their original
 // clock; split their lead/release interval at the midpoint between beats.
 let selected=frames;
 const attempts=[],coordination=[];
 for(let i=0;i<tasks.length;i++){
  const task=tasks[i],start=i?(tasks[i-1].end+task.start)/2:-Infinity;
  const end=i+1<tasks.length?(task.end+tasks[i+1].start)/2:Infinity;
  const lo=Math.max(0,Math.floor(start/dt)),hi=Math.min(frames.length,1+Math.ceil(end/dt));
  const local={...task,start:(Math.round(task.start/dt)-lo)*dt,end:(Math.round(task.end/dt)-lo)*dt};
  if(task.type==='clap')local.start=local.end=task.start-lo*dt;
  const test=path=>evaluateTask(body,path.slice(lo,hi),frames.slice(lo,hi),[local],dt);
  let best=selected,score=test(selected);
  if(score.ok)continue;
  function pathFor(variant,route){
   return selected.map(f=>{
    if(f.time<=start||f.time>=end)return f;
    const ratio=f.time<task.start?Math.min(1,(task.start-start)/rules.padding):
     Math.min(1,(end-task.end)/rules.padding);
    const t=f.time<task.start?task.start:task.end;
    const x=route(body,{...f,time:t+(f.time-t)/ratio},task,variant);
    return x&&{...x,time:f.time}
   });
  }
  let chosen=null;
  function trial(variant,route){
   const next=pathFor(variant,route);
   if(next.some(x=>!x)){attempts.push({i,variant,reason:'singular-path'});return}
   const metric=test(next);
   attempts.push({i,variant,metric});
   if(route===move&&!metric.ok)return;
   const key=m=>[+!m.ok,+!!m.geometry.unknown,+!!(m.joints.jump>.55||m.joints.elbow>1e-6||m.joints.wrist>1e-6),
    m.geometry.peak,m.geometry.count,m.intent.loss,m.joints.cost];
   const a=key(metric),b=key(score),j=a.findIndex((x,k)=>x!==b[k]);
   if(j>=0&&a[j]<b[j]){best=next;score=metric;chosen=variant}
  }
  for(const variant of variants(task))trial(variant,reroute);
  if(!fixed&&task.type==='cross'&&!score.ok&&!score.geometry.unknown){
   const search=shoulderSearch(body,frames,task,i===0,i===tasks.length-1);
   const locked=score;
   chosen=null;
   for(const variant of search.rows??[]){
    if(chosen&&variant.shoulders[0][0]>chosen.shoulders[0][0])break;
    trial(variant,move);
   }
   // Control for the altered wrist depth and raised target: re-run
   // the selected hand goals without translating either socket.
   const paired=chosen&&pathFor(chosen,reroute);
   const control=paired&&paired.every(Boolean)?test(paired):null;
   if(control?.ok){best=paired;score=control}
   const reason=search.reason??(control?.ok?'fixed-alternative':score.ok?'coordinated':'no-safe-path');
   coordination.push({i,locked,chosen,control,reason})
  }
  selected=best
 }
 const result=evaluateTask(body,selected,frames,tasks,dt);
 return {status:result.ok?'verified':'unresolved',reason:result.ok?'replanned':result.reasons.join(','),
  inferred,tasks,initial,result,attempts,coordination,frames:result.ok?selected:frames}
}
module.exports={evaluateTask,plan};
