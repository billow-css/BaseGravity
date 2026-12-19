 // Some exports place both hip origins exactly on the centreline. In
 // that case the rear pelvic support supplies the missing lateral axis.
 function halfFrame(left,right,base,up,forward){
  let x=sub(left,right);
  if(len(cross(x,up))<1e-7)x=cross(up,sub(forward,base));
  return frame(x,up)
 }
 const lowerRest=halfFrame(L.h.r,R.h.r,pelvis.r,sub(waist.r,hip),hip);
 const upperRest=halfFrame(L.a.r,R.a.r,waist.r,sub(shoulder,waist.r),chest.r);
 function segmentFrame(rest,f){
  return axes.map(v=>applyR(f,rest.map(w=>dot(v,w))))
 }
 function hips(){
  const center=origin();
  return segmentFrame(lowerRest,halfFrame(L.h.p,R.h.p,pelvis.p,sub(waist.p,center),center))
 }
 // Clavicles can move independently in the articulated world. Anchor
 // the upper skin to the solved spine and transport its rest pitch.
 const spineRest=frame(sub(n.r,waist.r),axes[0]);
 function torso(){
  if(waist.chestAxis)return segmentFrame(spineRest,frame(sub(n.p,waist.p),waist.chestAxis));
  return segmentFrame(upperRest,halfFrame(L.a.p,R.a.p,waist.p,sub(mid(L.a.p,R.a.p),waist.p),chest.p))
 }
 const local=(rot,v)=>add(waist.p,applyR(rot,sub(v,waist.r)));
 // Express the relative rotation as a vector in the lower torso frame.
 // Its three axes have separate flexion, extension, twist and side limits.
 // Distances alone also admit a reflected tetrahedron. Keep each
 // depth marker on its authored side of the hip/shoulder plane.
 const depthStops=[[pelvis,lowerRest],[chest,upperRest]].map(([q,basis])=>
  ({q,normal:basis[2],depth:dot(sub(q.r,waist.r),basis[2])}));
 function keepDepth(lo,hi){
  for(const {q,normal,depth} of depthStops){
   if(!q.inv||Math.abs(depth)<1e-6)continue;
   const axis=applyR(q===pelvis?lo:hi,normal);
   const d=dot(sub(q.p,waist.p),axis);
   if(d/depth<.8){
    q.p=add(q.p,mul(axis,.8*depth-d));
    // During prone recovery the floor blocks the chest marker. Move
    // the shoulder frame with it so depth and contact can both hold.
    if(q===chest&&drive.rise&&q.p[1]<q.floor&&!pose.fixed.size){
     const lift=Math.min(q.floor-q.p[1],.016);
     for(const a of upperGroup)a.p[1]+=lift
    }
   }
  }
 }
 function spineStep(final=0,softDt=0){
  const lo=hips(),hi=torso();
  keepDepth(lo,hi);
  const spin=add(add(cross(lo[0],hi[0]),cross(lo[1],hi[1])),cross(lo[2],hi[2]));
  const mag=len(spin),trace=dot(lo[0],hi[0])+dot(lo[1],hi[1])+dot(lo[2],hi[2]);
  if(mag<1e-9&&trace>0)return;
  let axis;
  if(mag>1e-8)axis=mul(spin,1/mag);
  else{
   // At a half turn the skew part vanishes. The longest column of
   // I + R still gives the hinge axis, up to an arbitrary sign.
   axis=unit(lo.map((v,i)=>add(v,hi[i])).reduce((a,b)=>dot(a,a)>dot(b,b)?a:b));
   if(dot(axis,spin)<0)axis=mul(axis,-1)
  }
  const angle=Math.atan2(mag,trace-1);
  const forward=dot(axis,lo[0]),twist=dot(axis,lo[1]),side=dot(axis,lo[2]);
  const limit=jointProfile('躯干').range/Math.hypot(forward/jointCalibration.spine[forward>0?1:0],twist/jointCalibration.turn[1],side/jointCalibration.lean[1]);
  const spring=.00038+.0055*jointProfile('躯干').stiffness**2;
  const excess=Math.max(0,angle-limit);
  const yieldAngle=softDt?bandReturn(angle,limit,jointProfile('躯干'),softDt):0;
  const correction=final?excess:Math.min(.16,angle*spring+excess*.92+yieldAngle);
  if(correction<1e-8)return;
  // Use the inverse rotational inertia split. A frozen half takes no
  // jointProfile('躯干'). Compensate the net translation when the joint is free.
  function inertia(group){
   let sum=0;
   for(const q of group){
    if(!q.inv)return Infinity;
    const arm=cross(axis,sub(q.p,waist.p));
    sum+=dot(arm,arm)/q.inv
   }
   return sum||Infinity
  }
  const a=1/inertia(lower),b=1/inertia(upper);
  const free=a&&b&&waist.inv;
  // A locked neck and a locked hip can each pin just one particle.
  // Project the remaining degrees of freedom between distance passes.
  if(!a&&!b){
   if(!excess)return;
   // Project the angular gradient of the two orthonormal frames
   // onto movable points only. This also allows the pivot to move.
   let pivot=[0,0,0];
   const gradients=[];
   function contribute(l,r,sign){
    const x=sub(l.p,r.p),u=mul(sub(mid(l.p,r.p),waist.p),sign);
    const [X,Y,Z]=frame(x,u);
    const height=dot(u,Y),width=len(x);
    if(height<1e-6||width<1e-6)return;
    const tilt=dot(axis,X)/height;
    const du=mul(Z,tilt);
    const dx=mul(sub(mul(Y,dot(axis,Z)),mul(Z,dot(axis,Y)+tilt*dot(u,X))),sign/width);
    gradients.push([l,add(mul(du,.5),dx)],[r,sub(mul(du,.5),dx)]);
    pivot=sub(pivot,du)
   }
   contribute(L.h,R.h,-1);contribute(L.a,R.a,1);
   gradients.push([waist,pivot]);
   let sum=0;
   for(const [p,g] of gradients)sum+=p.inv*dot(g,g);
   if(sum<1e-9)return;
   for(const [p,g] of gradients)if(p.inv)p.p=sub(p.p,mul(g,p.inv*correction/sum));
   if(final>1)spineStep(final-1);
   return
  }
  let mass=free?1/waist.inv:0,offset=[0,0,0];
  function bend(group,angle){
   if(!angle)return;
   const c=Math.cos(angle),s=Math.sin(angle);
   for(const q of group){
    if(!q.inv)continue;
    const arm=sub(q.p,waist.p),v=cross(axis,arm);
    const change=add(mul(v,s),mul(cross(axis,v),1-c));
    q.p=add(q.p,change);
    if(free){offset=add(offset,mul(change,1/q.inv));mass+=1/q.inv}
   }
  }
  bend(lower,correction*a/(a+b));
  bend(upper,-correction*b/(a+b));
  if(free){
   const shift=mul(offset,1/mass);
   for(const q of trunk)q.p=sub(q.p,shift)
  }
 }
