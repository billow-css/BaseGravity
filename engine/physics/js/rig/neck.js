 // Resolve the part of a surface moment around the neck axis separately.
 // A pair of centre particles cannot represent this degree of freedom.
 function turnHead(moment,dt){
  if(statue||pose.fixed.has(top))return [0,0,0];
  const axis=unit(sub(top.p,n.p)),axial=dot(moment,axis);
  turnSpeed+=axial*dt*top.w/(.4*top.radius*top.radius);
  return sub(moment,mul(axis,axial))
 }
 // The linear load is applied separately at the head centre.
 // Resolve yaw about the neck, then bend via a balanced head/neck couple.
 function pullFace(point,force,dt){
  if(statue||pose.fixed.has(top))return;
  const axis=unit(sub(top.p,n.p)),lever=sub(point,top.p);
  const bend=turnHead(cross(lever,force),dt);
  const impulse=mul(cross(bend,axis),dt*dt/neckLength);
  top.old=sub(top.old,mul(impulse,top.w));
  if(!pose.fixed.has(n))n.old=add(n.old,mul(impulse,n.w))
 }
 function neckAim(rot,softDt=0){
  const axis=unit(sub(top.p,n.p)),neutral=applyR(rot,neckAxis);
  const side=applyR(rot,neckSide),front=applyR(rot,neckForward);
  const x=dot(axis,side),z=dot(axis,front),radius=Math.hypot(x,z);
  if(radius<1e-7)return neutral;
  const pitch=z>0?neckLimits.forward:neckLimits.back;
  let bound=jointProfile('头颈').range*Math.PI/180*radius/Math.hypot(x/neckLimits.side,z/pitch);
  if(softDt){
   const angle=Math.atan2(radius,dot(axis,neutral));
   const give=bandReturn(angle,bound,jointProfile('头颈'),softDt);
   if(give)bound=Math.min(bound,angle-give)
  }
  if(dot(axis,neutral)>=Math.cos(bound))return axis;
  return add(mul(neutral,Math.cos(bound)),mul(add(mul(side,x),mul(front,z)),Math.sin(bound)/radius))
 }
 function constrainNeck(rot,softDt=0){
  if(!top.inv&&!n.inv)return;
  const diff=sub(mul(neckAim(rot,softDt),neckLength),sub(top.p,n.p));
  const k=Math.min(.78,.012/(len(diff)||1))/(top.inv+n.inv);
  top.p=add(top.p,mul(diff,top.inv*k));n.p=sub(n.p,mul(diff,n.inv*k))
 }
 // Compare neck motion in the moving torso frame. Resist nodding
 // without resisting translation or turning about the neck axis.
 function carriedNeck(carry,drag){
  const bow=drive.enabled?action.bow:0;
  if((!carry&&!bow)||drag?.a===top||drag?.pair?.a===top||pose.fixed.has(top)||pose.fixed.has(n))return null;
  const blend=Math.max(bow,carry?clamp(carry.age/.33,0,1)*(1-carry.lower)*(1-(carry.view?.q||0)):0);
  if(!blend)return null;
  const rot=torso(),axis=unit(sub(top.p,n.p));
  return {blend,bow,front:dot(axis,applyR(rot,neckForward)),side:dot(axis,applyR(rot,neckSide))}
 }
 function steadyNeck(rot,start,dt){
  const axis=unit(sub(top.p,n.p)),front=applyR(rot,neckForward),side=applyR(rot,neckSide);
  function correct(direction,previous,strength,damping,lean){
   const value=dot(axis,direction);
   const neutral=clamp(direction[1]*lean,-.42,.42);
   const rest=(neutral+(direction===front ? .46-neutral : 0)*start.bow)*jointProfile('头颈').range;
   const delta=(rest-value)*strength*dt*dt-(value-previous)*damping*dt;
   return mul(sub(direction,mul(axis,value)),delta)
  }
  const pitch=correct(front,start.front,630,42,.91);
  const tilt=correct(side,start.side,128,12,.46);
  const change=mul(add(pitch,tilt),neckLength*start.blend/(12*(n.w+top.w)));
  top.p=add(top.p,mul(change,top.w));n.p=sub(n.p,mul(change,n.w))
 }
 function orientHead(rot,dt){
  const axis=neckAim(rot),base=swing(rot,neckAxis,axis);
  const max=neckLimits.turn*Math.PI/180*jointProfile('头颈').range;
  const spring=3+58*jointProfile('头颈').stiffness**2,drag=3+12*jointProfile('头颈').friction;
  // Turning about the neck cannot be inferred from its two endpoints.
  const aim=grip?.rotation;
  if(aim?.reference?.head){
   // Remove the swing before measuring twist so that pitching the
   // camera near the pole cannot reverse the projected face direction.
   const aligned=swing(aim.frame,aim.reference.axis,axis);
   const front=applyR(base,neckForward),to=applyR(aligned,aim.reference.head);
   const x=dot(axis,cross(front,to)),z=dot(front,to);
   if(x*x+z*z>.001){
    const measured=Math.atan2(x,z),prior=grip.turnTarget??turn;
    const delta=measured-(grip.lastYaw??prior);
    grip.turnTarget=clamp(prior+Math.atan2(Math.sin(delta),Math.cos(delta)),-max,max);
    grip.lastYaw=measured
   }
  }
  const held=grip?.turnTarget!==undefined;
  const control=held?190:drive.enabled&&(action.headKey||action.yaw)?65:0;
  const target=clamp(held?grip.turnTarget:action.headKey+action.yaw*(action.attention>0?1:1-action.fade*.82),-max,max);
  const k=spring+control;
  turnSpeed=(turnSpeed+dt*(control*target-k*turn))/(1+dt*(drag+(held?19:0))+dt*dt*k);
  if(dt)turnSpeed-=Math.sign(turn)*bandReturn(Math.abs(turn),max,jointProfile('头颈'),dt,Math.sign(turn)*turnSpeed*dt)/dt;
  turn=clamp(turn+dt*clamp(turnSpeed,-7,7),-max,max);
  if(turn*turnSpeed>0&&Math.abs(turn)>=max)turnSpeed=0;
  function twist(angle){
   const c=Math.cos(angle),s=Math.sin(angle);
   return base.map(v=>add(add(mul(v,c),mul(cross(axis,v),s)),mul(axis,dot(axis,v)*(1-c))))
  }
  cranium.rotation=twist(turn);
  if(collar)collar.rotation=twist(turn*.48)
 }
