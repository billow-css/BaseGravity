'use strict';
const {add,sub,norm,rotate,separation}=require('./geometry.cjs');
const {joint,limits}=require('./clavicle.cjs');
const {rules}=require('./relations.cjs');
const {reroute,fade}=require('./routes.cjs');

// Both levers use the original chest basis. Rebuilding it from the shifted
// shoulders would move the target and tilt the plane used to check order.
function move(body,source,task,variant){
 const t=fade(task,source.time,variant);
 const preload=source.time<task.start?variant.enter:variant.exit;
 const weight=preload?1:t;
 if(!weight)return source;
 const points=source.points.slice(),collars=[];
 for(const [i,arm] of body.arms.entries()){
  const bind=body.collars[i];
  if(!bind||source.shoulderTrack?.[i]||source.busy[i])return null;
  const ref=joint(source.points,arm[0],bind);
  if(!ref)return null;
  const {origin,lever,lift,reach}=ref;
  const [a,b]=variant.shoulders[i===task.side?1:0].map(q=>q*weight);
  // Reach around the transported up axis, as in stage 2.
  const v=rotate(rotate(lever,reach,b),lift,a);
  const shift=sub(v,lever);
  for(const k of arm)points[k]=add(points[k],shift);
  collars.push({origin,lift:a,reach:b,displacement:norm(shift)})
 }
 return reroute(body,{...source,points,collars,chestRef:source.points},task,variant)
}

// A trimmed clip may already be in collision at its boundary. Only allow
// nonzero boundary corrections on that side, never across another event.
function edgeConflict(body,frame){
 const {pairs,capsules}=body.meta,ids=new Set(body.arms.flat());
 return pairs.some(([a,b])=>{
  const A=capsules[a],B=capsules[b];
  return [A.a,A.b,B.a,B.b].some(k=>ids.has(k))&&
   separation(frame.points,A,B).gap< -rules.compression
 })
}
function shoulderSearch(body,frames,task,first,last){
 if(!body.collars?.every(Boolean))return {reason:'no-clavicle'};
 // Extend the lead or release only through an already obstructed edge.
 const end=frames.at(-1).time,span=rules.padding;
 const enter=first&&task.start<=2*span&&frames.filter(f=>f.time<=Math.max(0,task.start-span)).every(f=>edgeConflict(body,f));
 const exit=last&&end-task.end<=2*span&&frames.filter(f=>f.time>=Math.min(end,task.end+span)).every(f=>edgeConflict(body,f));
 const lead=enter?Math.max(span,task.start):span,trail=exit?Math.max(span,end-task.end):span;
 const rise=Math.max(lead,trail)>span+1e-8 ? .012 : 0;
 const window=frames.filter(f=>f.time>=task.start-lead-1e-8&&f.time<=task.end+trail+1e-8);
 if(window.some(f=>f.shoulderTrack?.some(Boolean)))return {reason:'shoulder-track'};
 if(window.some(f=>f.busy.some(Boolean)))return {reason:'controlled'};
 const rows=[];
 // Lift the crossed forearms together and keep the outer wrist within
 // reach by trying a shallower crossing. Compare entire paths per load.
 for(const load of [.25,.50,.75,1]){
  const q=[limits.lift[1]*load,limits.reach[1]*load];
  for(const lift of [.18,.24,.30,.375])for(const outerDepth of [.70,.65])
   rows.push({enter,exit,lead,trail,rise,shoulders:[q,q],lift,outerDepth,depth:-.06,bend:.43,lateral:-.056,arc:.010})
 }
 return {rows}
}

// Add the two fixed inner pivots only to the sweep, not the rig. This
// makes the interpolated shoulder follow an arc even at the fade edges.
function collarSweep(body,frames,source){
 const offset=source[0].points.length;
 const chain=body.arms.map((arm,i)=>[offset+i,...arm]);
 const points=frames.map((f,k)=>[...f.points,...body.arms.map(([s],i)=>
  joint(source[k].points,s,body.collars[i]).origin)]);
 return {chain,points}
}
function collarQuality(body,frames,source,dt){
 let displacement=0,speed=0,drift=0,violation=0,cost=0;
 for(const [i,[socket]] of body.arms.entries()){
  let previous=null;
  for(const [k,f] of frames.entries()){
   const q=f.collars?.[i]??{lift:0,reach:0};
   const ref=source[k].points,delta=sub(f.points[socket],ref[socket]);
   const {origin,lever}=joint(ref,socket,body.collars[i]);
   drift=Math.max(drift,Math.abs(norm(sub(f.points[socket],origin))-norm(lever)));
   displacement=Math.max(displacement,norm(delta));
   for(const [axis,[lo,hi]] of Object.entries(limits)){
    violation=Math.max(violation,q[axis]-hi,lo-q[axis]);
    if(previous)speed=Math.max(speed,Math.abs(q[axis]-previous[axis])/dt);
    cost+=(q[axis]*norm(lever))**2
   }
   previous=q
  }
 }
 return {displacement,speed,drift,violation,cost:cost/frames.length}
}
module.exports={move,shoulderSearch,collarSweep,collarQuality};
