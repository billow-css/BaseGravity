'use strict';
const {joints:stops}=require('./calibration.cjs');
const {separation,sub,dot,cross,unit}=require('./geometry.cjs');

function observeRig(r){
 const id=q=>r.body.indexOf(q);
 const capsules=r.capsules.map(({a,b,r,group})=>({a:id(a),b:id(b),r,group}));
 const limbs=r.limits.map(l=>({name:l.part,isLeg:l.isLeg,ids:[l.a,l.b,l.c,l.d].map(id)}));
 const {waist,pelvis,chest,upper}=r.trunk;
 const meta={nodes:r.body.map(q=>q.label),capsules,limbs,waist:id(waist),pelvis:id(pelvis),
  chest:id(chest),upper:[...upper.map(id),id(r.top),...limbs.filter(l=>!l.isLeg).flatMap(l=>l.ids.slice(1))],
  pairs:r.traceMotion(true)};
 function gaps(points){
  const values=meta.pairs.map(([a,b])=>separation(points,capsules[a],capsules[b]).gap);
  const min=Math.min(...values);
  return {values,min:values.length?min:null,index:values.indexOf(min)}
 }
 function sample(){
  const {action:a,motionFrame:m}=r,c=a.clip;
  const actual=r.body.map(q=>q.p.slice());
  // A missing motor step (air, drive off, zero weight) has no reference
  // observation. Do not repeat the preceding frame or sample a paused clip.
  const frame={time:c?.time??null,phase:c?.duration?c.time/c.duration:null,playing:!!c?.playing,
   control:{drive:r.drive.phase,enabled:r.drive.enabled,fade:a.fade,weights:a.weights?.slice(),
    fixed:[...r.pose.fixed.keys()].map(id),ranges:r.limits.map(l=>l.range??1)},
   A:null,B:{actual,gaps:gaps(actual)}};
  if(m){
   const {reference,axes,...targets}=structuredClone(m);
   frame.A={points:reference,axes,gaps:gaps(reference)};
   Object.assign(frame.B,targets)
  }
  return frame
 }
 return {meta,sample,stop:()=>r.traceMotion(false)}
}

// Freeze all other joints. Rotating the entire upper body must not create
// artificial clearance between the chest and an arm attached to that chest.
function armProblem(meta,frame,{arm=0,relative=false,target='chest',radius}={}){
 if(!frame.A)return null;
 const {points,axes}=frame.A,{capsules,pairs,limbs,waist}=meta;
 const index=limbs.indexOf(limbs.filter(l=>!l.isLeg)[arm]);
 if(index<0||!['chest','pelvis'].includes(target))throw Error('Unknown arm or target');
 const [s,e,w,h]=limbs[index].ids;
 const a=capsules.findIndex(c=>c.a===e&&c.b===w);
 const b=capsules.findIndex(c=>target==='chest'?c.a===meta.chest&&c.b===meta.chest:
  c.a===meta.pelvis&&c.b===waist);
 const pair=pairs.findIndex(p=>p.includes(a)&&p.includes(b));
 if(pair<0)return null;
 const A=capsules[a],B={...capsules[b],r:radius??capsules[b].r};
 const hinge=unit(axes[index].hinge),u=sub(points[e],points[s]),v=sub(points[w],points[e]);
 const bend=Math.atan2(dot(hinge,cross(u,v)),dot(u,v));
 const limit=stops.elbow[1]*frame.control.ranges[index];
 const dofs=[];
 function joint(name,pivot,moves,axis,scale,lo=-scale,hi=scale){
  dofs.push({name,pivot,moves,axis,scale,lo,hi})
 }
 const basis=[[1,0,0],[0,1,0],[0,0,1]];
 if(relative)basis.forEach((axis,i)=>joint('trunk'+i,waist,meta.upper,axis,.10));
 basis.forEach((axis,i)=>joint('shoulder'+i,s,[e,w,h],axis,.20));
 // If the reference already exceeds the hinge interval, permit only
 // correction toward it. Report the initial violation separately.
 joint('elbow',e,[w,h],hinge,.20,Math.max(-.20,Math.min(0,-bend)),Math.min(.20,Math.max(0,limit-bend)));
 joint('wrist',w,[h],hinge,.30);
 return {points,A,B,dofs,pair,bend,limit,violation:Math.max(0,-bend,bend-limit)}
}
module.exports={observeRig,armProblem};
