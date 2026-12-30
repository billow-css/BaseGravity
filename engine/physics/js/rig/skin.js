 // Measure tip motion in the current forearm/shin frame. Limit combined
 // flexion and side deviation to an ellipse, with no independent axial roll.
 function limitTip(tip,base,softDt=0){
  const {axis,side,flex,bend,lateral}=tip.end;
  const v=unit(sub(tip.b.p,tip.a.p)),neutral=applyR(base,axis);
  const f=applyR(base,flex),s=applyR(base,side);
  const x=dot(v,f),y=dot(v,s),r=Math.hypot(x,y),angle=Math.atan2(r,dot(v,neutral));
  if(r<1e-8)return softDt?null:neutral;
  const bound=jointProfile(tip.part).range*r/Math.hypot(x/bend,y/lateral);
  let target=bound;
  if(softDt){
   const p=jointProfile(tip.part);
   if(angle<=bound*p.freeRange)return null;
   const old=unit(sub(tip.b.old,tip.a.old)),prev=applyR(tip.end.parent.rotation,axis);
   target=angle-bandReturn(angle,bound,p,softDt,angle-Math.acos(clamp(dot(old,prev),-1,1)))
  }
  if(angle<=target)return softDt?null:v;
  return add(mul(neutral,Math.cos(target)),mul(add(mul(f,x),mul(s,y)),Math.sin(target)/r))
 }
 function solveTip(t,softDt=0){
  const {tip,b,c,d}=t;
  if(!c.inv&&!d.inv)return;
  const ref=swing(swing(t.upper.rotation,t.u,sub(b.p,t.a.p)),sub(c.r,b.r),sub(c.p,b.p));
  if(!softDt&&c.inv&&d.inv&&tip.toEye&&tip.palm){
   // A hand pointing along the sight line hides its palm even at full
   // twist. Apply a small wrist couple before enforcing the usual limits.
   const dir=unit(sub(d.p,c.p)),cos=dot(dir,tip.toEye);
   const goal=dot(tip.end.axis,tip.palm);
   const tangent=sub(tip.toEye,mul(dir,cos));
   const turn=mul(tangent,clamp((cos-goal)*.003,-.0017,.0017));
   c.p=add(c.p,turn);d.p=sub(d.p,turn)
  }
  const aim=limitTip(tip,ref,softDt);
  if(!aim)return;
  const target=mul(aim,softDt?len(sub(d.p,c.p)):tip.end.length);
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
   // Do not unwind a flexed arm to its bind plane. With an extended
   // elbow, recover gradually unless a hand is establishing a new plane.
   let gain=clamp((facing+.96)/.48,0,1);
   if(!driven&&spec.arm&&action.reach?.[a===L.a?0:2])gain=0;
   if(!driven&&spec.arm&&freeArms()){
    const {c,d}=spec.arm;
    if(armHandle(spec.arm)||!c.inv||!d.inv)gain=0;
    else{
     const straight=dot(axis,unit(sub(c.p,b.p)));
     gain*=clamp((straight-.84)/.15,0,1)*.22
    }
   }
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
 // Both hosts supply an untwisted wrist frame first. The hand may rest
 // on either face. Retain the nearer one across small contact changes.
 function orientPalms(dt,world=false){
  for(const {tip,c,d,isLeg} of limits){
   if(isLeg||!tip.palm)continue;
   const pinned=pose.fixed.has(c)&&pose.fixed.has(d);
   const gap=Math.max(c.p[1]-c.radius,d.p[1]-d.radius);
   const rest=freeArms()&&(world||!grip?.rotation)&&gap<.035;
   let aim=world?null:tip.toEye;
   if(!aim&&!rest&&!tip.twist)continue;
   const axis=unit(applyR(tip.rotation,tip.end.axis)),palm=applyR(tip.rotation,tip.palm);
   let desired=pinned?tip.twist:0,weight=1;
   if(!aim&&rest){
    const face=pose.rotate(palm,axis,tip.twist);
    // Prefer the low-torsion side once the untwisted normal is clear.
    const side=Math.abs(palm[1])>.32?palm[1]:face[1];
    aim=side<0?mul(axes[1],-1):axes[1];
    weight=clamp((.035-gap)/.025,0,1)*clamp((.8-Math.abs(axis[1]))/.4,0,1)
   }
   if(aim&&!pinned){
    const across=sub(aim,mul(axis,dot(aim,axis)));
    if(len(across)>.08){
     desired=Math.atan2(dot(axis,cross(palm,across)),dot(palm,across));
     if(Math.abs(desired-tip.twist)>Math.PI)desired-=Math.sign(desired)*2*Math.PI;
     const maxRoll=(tip.rollBones.some(id=>id>=0)?jointCalibration.foreRoll:jointCalibration.plainRoll)[1]*jointProfile(tip.part).range;
     desired=weight*clamp(desired,-maxRoll,maxRoll)
    }else desired=tip.twist
   }
   tip.twist+=clamp((desired-tip.twist)*(1-Math.exp(-dt*10)),-dt*4.5,dt*4.5);
   if(Math.abs(tip.twist)<1e-5)tip.twist=0;
   tip.rotation=tip.rotation.map(v=>pose.rotate(v,axis,tip.twist))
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
  function distribute(ids,point,axis,base,angle){
   for(const [index,id] of ids.entries()){
    if(id<0)continue;
    const bone=bones[id];
    const weight=ids[3]>=0&&bone.inherit===ids[3]&&Number.isFinite(bone.inheritWeight)?
     clamp(bone.inheritWeight,0,1):(index+1)/4;
    const R=base.map(v=>pose.rotate(v,axis,angle*weight));
    matrices.set(row(R,point.r,point.p),id*16)
   }
  }
  for(const {tip,parent,upper,a,b,c,u,fold,isLeg} of limits){
   if(isLeg)continue;
   if(upper.roll){
    const axis=unit(sub(b.p,a.p)),base=swing(upperBind.rotation,u,axis);
    const f=applyR(base,fold),to=applyR(upper.rotation,fold);
    const angle=Math.atan2(dot(axis,cross(f,to)),dot(f,to));
    // At the antipode the shortest swing and the sign of a half turn
    // are ambiguous. Fade back to the continuous physical frame there.
    const gain=clamp((1+dot(applyR(upperBind.rotation,u),axis))/.14,0,1)*
     clamp((Math.PI-Math.abs(angle))/.48,0,1);
    const split=angle*gain;
    const start=upper.rotation.map(v=>pose.rotate(v,axis,-split));
    matrices.set(row(start,a.r,a.p),upper.roll.id*16);
    distribute(upper.roll.ids,a,axis,start,split)
   }
   const roll=(tip.motionRoll||0)+tip.twist;
   if(roll)distribute(tip.rollBones,b,unit(sub(c.p,b.p)),parent.rotation,roll)
  }
  for(const part of hands.visible){
   const matrix=row(part.rot,part.a,part.p);
   matrices.set(matrix,part.id*16);
   if(part.followers)for(const id of part.followers)matrices.set(matrix,id*16)
  }
  return matrices
 }
