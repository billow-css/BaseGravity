// One tick of external input, injected into the original Verlet history.
// A force applied off centre uses BG's own surface force distribution.
function queueLoad(body,index,value,at,scale){
 const a=state(body),q=point(a,index);
 const force=mul(vec(value),scale);
 if(!force.every(Number.isFinite))throw new RangeError('Invalid load');
 a.loads.push({q,force,at:at===undefined?null:vec(at)})
}
function applyLoads({r,loads}){
 if(!loads.length)return;
 for(const {q,at,force} of loads){
  if(r.pose.fixed.has(q))continue;
  if(at)r.surface.drive({weights:[[q,1]],head:q===r.top},at,force,fixedDelta);
  else q.old=sub(q.old,mul(force,fixedDelta*fixedDelta*q.w))
 }
 loads.length=0
}
// Physical segments controlled through force couples. Keep the exact BG
// hip reference (waist to pelvis), wrist/shin endpoints and elbow fold plane.
function jointMap(r){
 const map=new Map(),{waist,pelvis,upper}=r.trunk;
 for(const t of r.limits){
  const {a,b,c,d}=t;
  map.set(a,{parent:waist,from:t.isLeg?pelvis:upper[3],pivot:a,child:b});
  map.set(b,{parent:a,from:b,pivot:b,child:c,hinge:t});
  map.set(c,{parent:b,from:c,pivot:c,child:d})
 }
 const neck=upper[3];
 map.set(neck,{parent:waist,from:neck,pivot:neck,child:r.top});
 return map
}
function hingeFrame(t){
 const x=unit(sub(t.b.p,t.a.p)),y=unit(sub(t.c.p,t.b.p));
 const f=applyR(swing(t.upper.rotation,t.u,x),t.fold);
 const axis=unit(cross(x,f));
 const angle=Math.atan2(dot(y,f),dot(x,y));
 const w=(a,b)=>{
  const arm=sub(b.p,a.p);
  return mul(cross(arm,sub(sub(b.p,b.old),sub(a.p,a.old))),1/(fixedDelta*Math.max(1e-12,dot(arm,arm))))
 };
 return {angle,axis,speed:dot(axis,sub(w(t.b,t.c),w(t.a,t.b)))}
}
// Apply all pairs after free integration and before contact projection,
// like BG's joint motors. Accumulate displacements before moving endpoints
// so concurrent commands observe the same geometry.
function projectTorques(queue,dt){
 if(!queue.length)return;
 const shifts=new Map();
 function shift(q,d){
  if(q.inv)shifts.set(q,add(shifts.get(q)||[0,0,0],mul(d,q.inv*dt*dt)))
 }
 for(const {joint,torque} of queue){
  const {parent:a,from:b,pivot:c,child:d,hinge}=joint;
  const x=sub(b.p,a.p),y=sub(d.p,c.p),xx=dot(x,x),yy=dot(y,y);
  if(xx<1e-8||yy<1e-8)continue;
  const moment=typeof torque==='number'?mul(hingeFrame(hinge).axis,torque):torque;
  // A two-point segment cannot spin about itself. Use the common
  // transverse axis, or the full transverse plane at extension.
  const n=cross(x,y);
  const m=len(n)<1e-10?sub(moment,mul(x,dot(x,moment)/xx)):mul(n,dot(n,moment)/dot(n,n));
  const left=mul(cross(m,x),1/xx),right=mul(cross(m,y),1/yy);
  shift(a,left);shift(b,mul(left,-1));shift(c,mul(right,-1));shift(d,right)
 }
 for(const [q,d] of shifts)q.p=add(q.p,d);
 queue.length=0
}
