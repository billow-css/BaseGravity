'use strict';
// The certified curve is defined by the corrected knots, not by a chord
// through the elbow. Interpolate each bone direction on the unit sphere.
const {rotate,separation,add,sub,mul,dot,norm}=require('./geometry.cjs');

function arc(left,right,chain){
 const speed=left.map((x,i)=>norm(sub(right[i],x))),bones=[];
 // A bimanual window has two independent chains. Never interpolate
 // across the gap from one palm back to the other shoulder.
 for(const path of Array.isArray(chain[0])?chain:[chain])for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i];
  const u=sub(left[b],left[a]),v=sub(right[b],right[a]),l=norm(u),r=norm(v);
  if(Math.min(l,r)<1e-10)return null;
  const x=mul(u,1/l),y=mul(v,1/r);
  const cos=Math.min(1,Math.max(-1,dot(x,y)));
  if(cos< -1+1e-9)return null;
  const angle=Math.acos(cos),sin=Math.sin(angle);
  speed[b]=speed[a]+Math.abs(l-r)+Math.max(l,r)*(angle+1e-7);
  bones.push({a,b,x,y,l,r,angle,sin})
 }
 function at(t){
  const p=left.map((x,i)=>add(mul(x,1-t),mul(right[i],t)));
  for(const {a,b,x,y,l,r,angle,sin} of bones){
   const w=s=>angle<1e-8?s:Math.sin(s*angle)/sin;
   p[b]=add(p[a],mul(add(mul(x,w(1-t)),mul(y,w(t))),l*(1-t)+r*t))
  }
  return p
 }
 return {speed,at}
}

// Interpolate a rigid correction on top of the previous arm curve.
// Interpolating corrected points separately would bend the chest and
// falsely change distances between points on the same rotating body.
function spinArc(a,b,qa,qb){
 const base=arc(a.points,b.points,a.chain);
 if(!base)return null;
 const {pivot,moves}=a.dofs[0],speed=base.speed.slice();
 const rotations=a.dofs.map((d,j)=>{
  const start=mul(d.axis,qa[j]);
  return {start,delta:sub(mul(b.dofs[j].axis,qb[j]),start)}
 }).reverse();
 // The angular speed of exp(v(t)) is bounded by |v'(t)|. Bound the
 // radius over the full interval, including motion of the pivot.
 const omega=rotations.reduce((s,x)=>s+norm(x.delta),0);
 for(const k of moves){
  const radius=norm(sub(a.points[k],a.points[pivot]))+base.speed[k]+base.speed[pivot];
  speed[k]+=2*base.speed[pivot]+radius*omega
 }
 function at(t){
  const p=base.at(t),o=p[pivot];
  for(const {start,delta} of rotations){
   const v=add(start,mul(delta,t)),angle=norm(v);
   if(angle===0)continue;
   const axis=mul(v,1/angle);
   for(const k of moves)p[k]=add(o,rotate(sub(p[k],o),axis,angle))
  }
  return p
 }
 return {at,speed}
}

// Speeds bound distance change over normalized time. A certificate only
// covers the current curve. Every trial and the final result are rescanned.
function scan(frames,points,{tolerance=.004,depth=9}={},angles){
 const pairs=frames[0].pairs,chain=frames[0].chain;
 const knots=[],hits=[],unknown=[];
 let min=Infinity,peak=0,cost=0,checks=0;
 function measure(p,pair){
  const s=separation(p,pair.A,pair.B);
  checks++;min=Math.min(min,s.gap);
  return s
 }
 function hit(i,t,pair,s){
  const loss=Math.max(0,-tolerance-s.gap);
  cost+=loss*loss;peak=Math.max(peak,loss);
  hits.push({i,id:pair.id,...s,alongB:s.t,t,loss})
 }
 for(let i=0;i<points.length;i++){
  knots.push(pairs.map(pair=>{
   const s=measure(points[i],pair);
   if(s.gap< -tolerance)hit(i,0,pair,s);
   return s.gap
  }))
 }
 for(let i=0;i+1<points.length;i++){
  const curve=frames[0].spin?spinArc(frames[i],frames[i+1],angles[i],angles[i+1]):
   arc(points[i],points[i+1],chain);
  if(!curve){unknown.push({i,lo:0,hi:1,reason:'undefined-arc'});continue}
  const cache=new Map();
  const speed=c=>Math.max(curve.speed[c.a],curve.speed[c.b]);
  for(let j=0;j<pairs.length;j++){
   const pair=pairs[j],L=speed(pair.A)+speed(pair.B);
   const left=knots[i][j],right=knots[i+1][j];
   // A failing endpoint already rejects this interval. Once both ends
   // clear, a new sweep checks for any remaining interior violation.
   if(Math.min(left,right)< -tolerance)continue;
   let worst=null,pending=null;
   function visit(lo,hi,a,b,budget){
    if(Math.min(a,b)-L*(hi-lo)*.5>=-tolerance)return;
    if(!budget){pending??={i,lo,hi,id:pair.id,reason:'depth'};return}
    const t=(lo+hi)*.5;
    if(!cache.has(t))cache.set(t,curve.at(t));
    const s=measure(cache.get(t),pair);
    if(s.gap< -tolerance){
     if(!worst||worst.s.gap>s.gap)worst={s,t};
     return
    }
    visit(lo,t,a,s.gap,budget-1);visit(t,hi,s.gap,b,budget-1)
   }
   visit(0,1,left,right,depth);
   if(worst)hit(i,worst.t,pair,worst.s);
   else if(pending)unknown.push(pending)
  }
 }
 hits.sort((a,b)=>a.i+a.t-b.i-b.t);
 return {knots,hits,unknown,checks,min,peak,cost}
}
module.exports={arc,spinArc,scan};
