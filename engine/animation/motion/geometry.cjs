'use strict';
// Isolated stage 1. World vectors in metres, incremental joint bounds in
// radians. Inputs are detached numbers, never a mutable simulation rig.
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,t)=>a.map(x=>x*t),dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const norm=a=>Math.hypot(...a),clip=(x,l=0,h=1)=>Math.min(h,Math.max(l,x));
function unit(a){
 const n=norm(a);
 if(!(n>1e-12)||!Number.isFinite(n))throw Error('Invalid rotation axis');
 return mul(a,1/n)
}
function rotate(v,axis,angle){
 const c=Math.cos(angle);
 return add(add(mul(v,c),mul(cross(axis,v),Math.sin(angle))),mul(axis,dot(axis,v)*(1-c)))
}
// Segment distance including sphere endpoints and parallel capsules.
// Check the interior stationary point and the minima on all four edges.
function separation(p,A,B){
 const a=p[A.a],b=p[B.a],u=sub(p[A.b],a),v=sub(p[B.b],b),r=sub(a,b);
 const uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),ur=dot(u,r),vr=dot(v,r);
 const det=uu*vv-uv*uv;
 let best=Infinity,s=0,t=0;
 function test(i,j){
  const x=r[0]+u[0]*i-v[0]*j,y=r[1]+u[1]*i-v[1]*j,z=r[2]+u[2]*i-v[2]*j;
  const d2=x*x+y*y+z*z;
  if(d2<best){best=d2;s=i;t=j}
 }
 if(det>1e-13*uu*vv){
  const i=(uv*vr-vv*ur)/det,j=(uu*vr-uv*ur)/det;
  if(i>=0&&i<=1&&j>=0&&j<=1)test(i,j)
 }
 for(const k of [0,1]){
  test(k,vv?clip((vr+uv*k)/vv):0);
  test(uu?clip((uv*k-ur)/uu):0,k)
 }
 const x=add(a,mul(u,s)),y=add(b,mul(v,t)),distance=Math.sqrt(best);
 return {gap:distance-A.r-B.r,x,y,s,t,normal:distance>1e-10?mul(sub(x,y),1/distance):null}
}
// Minimize 1/2 sum (d_i/scale_i)^2 subject to Jd >= need and lo<=d<=hi.
// d_i(lambda) = clamp(lambda * scale_i^2 * J_i,lo,hi). Each pass fixes
// at least one saturated variable or solves the remaining equality exactly.
function boundedStep(J,need,dofs){
 if(!Number.isFinite(need)||dofs.length!==J.length||!J.every(Number.isFinite))throw Error('Invalid linear constraint');
 const free=[],delta=J.map(()=>0),zero=[];
 let capacity=0;
 dofs.forEach(({lo,hi,scale},i)=>{
  if(![lo,hi,scale].every(Number.isFinite)||lo>0||hi<0||scale<=0)throw Error('Invalid joint bounds');
  if(Math.abs(J[i])<1e-12){zero.push(i);return}
  free.push(i);capacity+=J[i]*(J[i]>0?hi:lo)
 });
 let left=Math.max(0,need);
 while(free.length&&left>1e-13){
  const denom=free.reduce((v,i)=>v+(J[i]*dofs[i].scale)**2,0);
  const lambda=left/denom;
  let saturated=false;
  for(let k=free.length-1;k>=0;k--){
   const i=free[k],{lo,hi,scale}=dofs[i],value=lambda*J[i]*scale*scale;
   delta[i]=clip(value,lo,hi);
   if(value!==delta[i]){
    left-=J[i]*delta[i];free.splice(k,1);saturated=true
   }
  }
  if(!saturated)break;
  for(const i of free)delta[i]=0
 }
 const contributions=delta.map((x,i)=>x*J[i]);
 const shortfall=Math.max(0,need-dot(J,delta));
 return {delta,contributions,capacity,shortfall,feasible:shortfall<=1e-10,zero}
}
// Parent-before-child revolute chain. A joint moves its entire subtree,
// including the obstacle if both capsules have a common moving ancestor.
function evaluate(problem,angles){
 const {points,A,B,dofs}=problem;
 const p=points.map(v=>v.slice()),axes=dofs.map(j=>unit(j.axis));
 for(let i=0;i<dofs.length;i++){
  const j=dofs[i],origin=p[j.pivot],axis=axes[i],angle=angles[i];
  if(!Number.isFinite(angle))throw Error('Invalid angle');
  if(angle===0)continue;
  if(j.socket!==undefined){
   // As in V2, collar motion translates the socket. The humerus is
   // chest-relative, so do not add the same rotation to the arm twice.
   const lever=sub(p[j.socket],origin),delta=sub(rotate(lever,axis,angle),lever);
   for(const k of j.moves)p[k]=add(p[k],delta)
  }else for(const k of j.moves)p[k]=add(origin,rotate(sub(p[k],origin),axis,angle));
  for(let k=i+1;k<dofs.length;k++)
   if(j.pivot===dofs[k].pivot||(j.socket===undefined&&j.moves.includes(dofs[k].pivot)))
    axes[k]=rotate(axes[k],axis,angle)
 }
 const pair=separation(p,A,B);
 const J=pair.normal&&dofs.map((j,i)=>{
  const velocity=k=>j.moves.includes(k)?cross(axes[i],sub(p[j.socket??k],p[j.pivot])):[0,0,0];
  const along=(cap,s)=>add(mul(velocity(cap.a),1-s),mul(velocity(cap.b),s));
  return dot(pair.normal,sub(along(A,pair.s),along(B,pair.t)))
 });
 return {...pair,J,points:p}
}
function checkJacobian(problem,angles=problem.dofs.map(()=>0),h=1e-6){
 const {J}=evaluate(problem,angles);
 if(!J)return null;
 const numeric=angles.map((a,i)=>{
  const step=v=>evaluate(problem,angles.map((q,j)=>j===i?v:q)).gap;
  return (step(a+h)-step(a-h))/(2*h)
 });
 return {J,numeric,error:Math.max(0,...sub(numeric,J).map(Math.abs))}
}
function solvePair(problem,{tolerance=.004,epsilon=1e-6,maxStep=.08,iterations=24}={}){
 const {dofs,points,A,B}=problem;
 if(![tolerance,epsilon,maxStep].every(Number.isFinite)||tolerance<0||epsilon<=0||maxStep<=0||
    !Number.isInteger(iterations)||iterations<1)throw Error('Invalid solve budget');
 if(!points.every(p=>p.length===3&&p.every(Number.isFinite))||
    ![A,B].every(c=>points[c.a]&&points[c.b]&&Number.isFinite(c.r)&&c.r>=0))throw Error('Invalid geometry');
 const angles=dofs.map(()=>0),sum=dofs.map(()=>0);
 let state=evaluate(problem,angles);
 const initial=state.gap,history=[];
 function result(status){
  return {status,initial,gap:state.gap,residual:Math.max(0,-tolerance-state.gap),
   angles,contributions:sum,points:state.points,history}
 }
 if(state.gap>=-tolerance-epsilon)return result('unchanged');
 for(let it=0;it<iterations;it++){
  if(!state.J)return result('ambiguous-normal');
  const {J,gap}=state;
  const plan=boundedStep(J,-tolerance-gap,dofs.map((j,i)=>({...j,lo:j.lo-angles[i],hi:j.hi-angles[i]})));
  const log={gap,J,plan,accepted:0};history.push(log);
  const biggest=Math.max(0,...plan.delta.map(Math.abs));
  if(biggest<1e-12)return result('locally-infeasible');
  // A failed linear step is not proof of global infeasibility. Move only
  // through nonlinear improvements and re-evaluate the active feature.
  for(let t=Math.min(1,maxStep/biggest);t>=1e-6;t*=.5){
   const trial=angles.map((v,i)=>clip(v+t*plan.delta[i],dofs[i].lo,dofs[i].hi));
   const next=evaluate(problem,trial);
   if(next.gap<=gap+1e-12||dot(next.normal||[0,0,0],state.normal)<=0)continue;
   for(let i=0;i<angles.length;i++){
    sum[i]+=(trial[i]-angles[i])*J[i];angles[i]=trial[i]
   }
   state=next;log.accepted=t;break
  }
  if(!log.accepted)return result(plan.feasible?'stalled':'locally-infeasible');
  if(state.gap>=-tolerance-epsilon)return result('resolved')
 }
 return result('budget')
}
module.exports={rotate,separation,boundedStep,evaluate,checkJacobian,solvePair,add,sub,mul,dot,cross,norm,unit};
