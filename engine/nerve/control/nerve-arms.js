'use strict';
// Shared with the Nerve JS module. The desktop uses classic scripts, also offline.
const nerveArms=(()=>{
// Anchor-compatible marker references. The BG servos own all actual joints.
const sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]);
const scale=(a,t)=>a.map(x=>x*t),length=a=>Math.hypot(...a);
const unit=a=>scale(a,1/(length(a)||1)),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const mix=(a,b,t)=>add(a,scale(sub(b,a),t));
const distance=(a,b)=>length(sub(a,b));
const ease=t=>t>=1?1:t<=0?0:t*t*(3-2*t);
function local(r,x,y,z){
 const [right,up,front]=r.trunk.torso();
 return add(scale(right,x),add(scale(up,y),scale(front,z)))
}
function shoulders(r){return mix(r.trunk.upper[0].p,r.trunk.upper[1].p,.5)}
function arms(r){return r.limits.filter(l=>!l.isLeg)}

function solve(r,l,side,target,points,wristPose){
 const a=l.a.p,u=distance(a,l.b.p),v=distance(l.b.p,l.c.p),w=distance(l.c.p,l.d.p);
 const delta=sub(target,a),axis=unit(delta);
 const reach=Math.min(u+v+w-.004,Math.max(Math.abs(u-v-w)+.015,length(delta)));
 // The palm follows the forearm. Bend down and out around the reach axis.
 const pole=local(r,.54*side,-1,-.27);
 let normal=sub(pole,scale(axis,dot(axis,pole)));
 if(length(normal)<.03)normal=local(r,side,0,0);
 const along=(u*u+reach*reach-(v+w)**2)/(2*reach);
 let elbow=add(a,add(scale(axis,along),scale(unit(normal),Math.sqrt(Math.max(0,u*u-along*along)))));
 const hand=add(a,scale(axis,reach));
 let wrist=mix(elbow,hand,v/(v+w));
 if(wristPose?.weight>0){
  const {pitch,weight}=wristPose;
  // Solve the elbow again with the palm removed from the reach budget.
  const fore=sub(hand,elbow),flat=unit([fore[0],0,fore[2]]);
  const aim=unit(mix(unit(fore),add(scale(flat,Math.cos(pitch)),[0,Math.sin(pitch),0]),weight));
  const d=sub(sub(hand,scale(aim,w)),a),dir=unit(d);
  const n=unit(sub(pole,scale(dir,dot(dir,pole))));
  const span=Math.min(u+v-.002,Math.max(Math.abs(u-v)+.012,length(d)));
  const x=(u*u+span*span-v*v)/(2*span);
  elbow=add(a,add(scale(dir,x),scale(n,Math.sqrt(Math.max(0,u*u-x*x)))));
  wrist=add(a,scale(dir,span));
  points.set(l.d,add(wrist,scale(aim,w)))
 }else points.set(l.d,hand);
 points.set(l.b,elbow);points.set(l.c,wrist)
}

function reference(r,targets,curl=0,weight=1){
 const limbs=arms(r),points=new Map(),legs=r.limits.filter(l=>l.isLeg);
 let mask=0;
 for(const [i,goal,wristPose] of targets){
  solve(r,limbs[i],i?-1:1,goal,points,wristPose);mask|=1<<(2*i)
 }
 const hip=mix(legs[0].a.p,legs[1].a.p,.5);
 const packet=[mask,weight,0,0,0,0];
 for(const q of [r.trunk.waist,r.trunk.upper[3],r.top,...r.limits.flatMap(l=>[l.a,l.b,l.c,l.d])])
  packet.push(...sub(points.get(q)||q.p,hip));
 const digits=r.hands.digits.map(f=>targets.some(([i])=>limbs[i].d===f.hand)?
  {bend:curl*(f.index===0?.62:1),fan:(1-curl)*.04}:null);
 return {packet,digits}
}
return {sub,add,scale,length,mix,distance,ease,local,shoulders,arms,reference};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=nerveArms;
