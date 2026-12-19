'use strict';
const {sub,dot,cross,unit,norm}=require('./geometry.cjs');
const {apply,compose,sides}=require('./forward.cjs');
const {align,turn,axes}=require('./pmx-motion.cjs');
const {joints}=require('./calibration.cjs');

// The parent of 手首 includes 手捩 and inherited rotations. Preserve the
// authored neutral offset between the forearm and the middle finger.
function wristReference(l,i,layout,bones,keys,{frame,limbs}){
 const R=limbs[2*i],side=sides[i],{axis,flex,side:lateral}=l.tip.end;
 const wrist=layout.pmx?.limbs[2*i].joints[2];
 const parent=frame?.world[bones[wrist]?.parent];
 const T=parent?axes(parent.q):compose(R[1],keys[side+'手捩']);
 const shaft=unit(sub(l.c.r,l.b.r));
 const q=frame?.world[l.tip.rollBones[3]]?.local??keys[side+'手捩']?.q;
 let roll=0;
 if(q){
  const v=q[0]*shaft[0]+q[1]*shaft[1]+q[2]*shaft[2];
  const a=2*Math.atan2(v,q[3]);
  roll=Math.atan2(Math.sin(a),Math.cos(a))
 }
 const has=l.tip.rollBones.some(id=>id>=0);
 return {shaft:apply(T,shaft),axis:apply(T,axis),flex:apply(T,flex),side:apply(T,lateral),
  pole:apply(R[3],l.fold),roll,has}
}
function section(ref,shaft,direction){
 // Carry the whole rest plane with C's corrected forearm. Changing the
 // shoulder or elbow alone must not manufacture an extra wrist bend.
 const q=align(shaft,ref.shaft),v=turn(q,unit(direction));
 const bend=Math.atan2(dot(v,ref.flex),dot(v,ref.axis));
 const lateral=Math.asin(Math.max(-1,Math.min(1,dot(v,ref.side))));
 return {bend,lateral,usage:Math.hypot(bend/joints.wrist[1],lateral/joints.wristSide[1])}
}
function interpolate(a,b,t){
 const mix=(x,y)=>x.map((v,i)=>v+(y[i]-v)*t);
 const shaft=mix(a.shaft,b.shaft),axis=mix(a.axis,b.axis),side=mix(a.side,b.side);
 if(norm(shaft)<1e-6||norm(axis)<1e-6||norm(cross(axis,side))<1e-6)return t<.5?a:b;
 const flex=unit(cross(axis,side));
 return {...a,shaft:unit(shaft),axis:unit(axis),flex,side:unit(cross(flex,axis)),roll:a.roll+(b.roll-a.roll)*t}
}
module.exports={wristReference,section,interpolate};
