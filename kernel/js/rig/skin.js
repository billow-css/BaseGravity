 // Measure tip motion in the current forearm/shin frame. Limit combined
 // flexion and side deviation to an ellipse, with no independent axial roll.
 function limitTip(tip,base){
  const {axis,side,flex,bend,lateral}=tip.end;
  const v=unit(sub(tip.b.p,tip.a.p)),neutral=applyR(base,axis);
  const f=applyR(base,flex),s=applyR(base,side);
  const x=dot(v,f),y=dot(v,s),r=Math.hypot(x,y),angle=Math.atan2(r,dot(v,neutral));
  if(r<1e-8)return neutral;
  const bound=jointProfile(tip.part).range*r/Math.hypot(x/bend,y/lateral);
  if(angle<=bound)return v;
  return add(mul(neutral,Math.cos(bound)),mul(add(mul(f,x),mul(s,y)),Math.sin(bound)/r))
 }
 function solveTip(t){
  const {tip,b,c,d}=t;
  if(!c.inv&&!d.inv)return;
  const ref=swing(swing(t.upper.rotation,t.u,sub(b.p,t.a.p)),sub(c.r,b.r),sub(c.p,b.p));
  if(c.inv&&d.inv&&tip.toEye&&tip.palm){
   // A hand pointing along the sight line hides its palm even at full
   // twist. Apply a small wrist couple before enforcing the usual limits.
   const dir=unit(sub(d.p,c.p)),cos=dot(dir,tip.toEye);
   const goal=dot(tip.end.axis,tip.palm);
   const tangent=sub(tip.toEye,mul(dir,cos));
   const turn=mul(tangent,clamp((cos-goal)*.003,-.0017,.0017));
   c.p=add(c.p,turn);d.p=sub(d.p,turn)
  }
  const target=mul(limitTip(tip,ref),tip.end.length);
  const diff=sub(target,sub(d.p,c.p));
  const k=.89/(c.inv+d.inv);
  d.p=add(d.p,mul(diff,k*d.inv));c.p=sub(c.p,mul(diff,k*c.inv))
 }
 // Parallel transport retains the existing twist through a 180° swing.
 // Recover the rest twist gradually, only when the reference is well defined.
 function orient(rot,dt){
  lowerBind.rotation=hips();upperBind.rotation=rot;
  if(pose.locks.has(top)){
   // The torso may swing beneath a locked head. Keep the local twist
   // current so unlocking does not replay the original torso orientation.
   const axis=unit(sub(top.p,n.p)),front=applyR(swing(rot,neckAxis,axis),neckForward);
   const held=applyR(cranium.rotation,neckForward),limit=jointProfile('头颈').range*neckLimits.turn*Math.PI/180;
   turn=clamp(Math.atan2(dot(axis,cross(front,held)),dot(front,held)),-limit,limit);
   turnSpeed=0
  }else orientHead(rot,dt);
  for(const spec of segments){
   if(spec.soft||spec===cranium||spec===collar||spec===lowerBind||spec===upperBind)continue;
   // A pinned wrist still needs a valid frame relative to a moving
   // elbow. Keep its axial roll while following the forearm's swing.
   const pinned=pose.fixed.has(spec.a)&&pose.fixed.has(spec.b);
   if(pinned&&!spec.rollBones)continue;
   const {a,b}=spec,rest=unit(sub(b.r,a.r)),axis=unit(sub(b.p,a.p));
   if(spec.end){
    const base=spec.end.parent.rotation;
    spec.rotation=swing(base,rest,limitTip(spec,base));
    if(spec.palm&&(spec.toEye||spec.twist)){
     const along=unit(applyR(spec.rotation,rest)),palm=applyR(spec.rotation,spec.palm);
     let desired=pinned?spec.twist:0;
     if(spec.toEye&&!pinned){
      const across=sub(spec.toEye,mul(along,dot(spec.toEye,along)));
      if(len(across)>.08){
       desired=Math.atan2(dot(along,cross(palm,across)),dot(palm,across));
       if(Math.abs(desired-spec.twist)>Math.PI)desired-=Math.sign(desired)*2*Math.PI;
       const maxRoll=spec.rollBones?.[3]>=0?1.97:1.36;
       desired=clamp(desired,-maxRoll,maxRoll)
      }else desired=spec.twist
     }
     spec.twist+=clamp((desired-spec.twist)*(1-Math.exp(-dt*10)),-dt*4.5,dt*4.5);
     if(Math.abs(spec.twist)<1e-5)spec.twist=0;
     spec.rotation=spec.rotation.map(v=>pose.rotate(v,along,spec.twist))
    }
    continue
   }
   if(spec.above){
    spec.rotation=swing(spec.above.rotation,rest,axis);
    continue
   }
   const prior=swing(spec.rotation||rot,rest,axis);
   // If the mouse axis runs along a limb, the endpoints alone cannot
   // describe the twist. Drive the upper frame and keep the hinge intact.
   const aim=grip?.rotation,driven=aim?.reference?.upper===spec;
   const basis=driven?aim.reference.rotation.map(v=>applyR(aim.frame,v)):
    (a===L.h||a===R.h?lowerBind.rotation:rot);
   const facing=dot(applyR(basis,rest),axis);
   const gain=clamp((facing+.96)/.48,0,1);
   if(!gain){spec.rotation=prior;continue}
   const ref=swing(basis,rest,axis);
   const u=unit(cross(rest,Math.abs(rest[0])<.8?axes[0]:axes[1]));
   const before=applyR(prior,u),after=applyR(ref,u);
   const twist=Math.atan2(dot(axis,cross(before,after)),dot(before,after));
   const angle=gain*clamp(twist*(1-Math.exp(-dt*10)),-dt*3.8,dt*3.8);
   const x=add(mul(before,Math.cos(angle)),mul(cross(axis,before),Math.sin(angle)));
   const src=frame(rest,u),dst=frame(axis,x);
   spec.rotation=axes.map(v=>applyR(dst,src.map(w=>dot(v,w))))
  }
 }
 const matrices=new Float32Array(bones.length*16);
 function skin(){
  lowerBind.rotation=hips();upperBind.rotation=torso();
  const row=(r,a,b)=>[...r[0],0,...r[1],0,...r[2],0,...sub(b,applyR(r,a)),1];
  const base=row(lowerBind.rotation,waist.r,waist.p);
  for(let spec of segments){
   let {a,b}=spec;
   spec.mat=row(spec.rotation,a.r,a.p)
  }
  active.forEach((v,i)=>matrices.set(v?v.mat:base,i*16));
  for(const {tip,parent,b,c} of limits){
   if(!tip.rollBones||!tip.twist)continue;
   const axis=unit(sub(c.p,b.p));
   for(const [index,id] of tip.rollBones.entries()){
    if(id<0)continue;
    const roll=tip.twist*.88*(index+1)/4;
    const R=parent.rotation.map(v=>pose.rotate(v,axis,roll));
    matrices.set(row(R,b.r,b.p),id*16)
   }
  }
  for(const part of hands.visible){
   const matrix=row(part.rot,part.a,part.p);
   matrices.set(matrix,part.id*16);
   if(part.followers)for(const id of part.followers)matrices.set(matrix,id*16)
  }
  return matrices
 }
