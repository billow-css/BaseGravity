 // Single-arm drive. Units are solver lengths, inverse node weights and seconds.
 // Apply once after free integration, before the iterative position constraints.
 function armMotor(t,state,dt,activation){
  const {a,b,c}=t,x=sub(b.p,a.p),y=sub(c.p,b.p);
  const l=len(x),r=len(y);
  if(l<1e-5||r<1e-5)return;
  const u=unit(x),v=unit(y),f=applyR(swing(t.upper.rotation,t.u,u),t.fold);
  const axis=unit(cross(u,f));
  const angle=Math.atan2(dot(v,f),dot(u,v));
  // A pair of equal and opposite segment torques. Gradients sum to zero.
  const ga=mul(cross(axis,u),1/l),gc=mul(cross(axis,v),1/r);
  const gb=mul(add(ga,gc),-1);
  const inv=a.inv*dot(ga,ga)+b.inv*dot(gb,gb)+c.inv*dot(gc,gc);
  if(inv<1e-8)return;
  const speed=(dot(ga,sub(a.p,a.old))+dot(gb,sub(b.p,b.old))+dot(gc,sub(c.p,c.old)))/dt;
  if(state.target===null)state.target=clamp(angle,0,jointCalibration.elbow[1]*t.range);
  const target=clamp(state.target,0,jointCalibration.elbow[1]*t.range);
  const kp=42*activation,kd=3.8*activation;
  const command=(kp*(target-angle)-kd*speed)/(1+dt*inv*(kd+dt*kp));
  const limit=6*activation,rate=360*dt;
  const requested=clamp(command,state.torque-rate,state.torque+rate);
  let torque=clamp(requested,-limit,limit);
  // Bound positive work including acceleration from rest:
  // P = torque * (speed + dt * inv * torque / 2).
  const along=Math.sign(torque)*speed;
  const powerLimit=(Math.sqrt(along*along+2*dt*inv*18)-along)/(dt*inv);
  torque=clamp(torque,-powerLimit,powerLimit);
  state.torque=torque;state.angle=angle;state.freeSpeed=speed;state.speed=speed+dt*inv*torque;
  state.power=torque*(speed+.5*dt*inv*torque);
  const k=torque*dt*dt;
  a.p=add(a.p,mul(ga,a.inv*k));b.p=add(b.p,mul(gb,b.inv*k));c.p=add(c.p,mul(gc,c.inv*k))
 }
 function armTrial(dt,drag,carry,palms){
  const enabled=drive.armTrial&&drive.enabled&&!carry&&!pose.fixed.size&&!action.clip&&!palms?.size&&
   !drag?.pair&&!drag?.turning&&!drag?.rotation;
  let state=drive.armSample;
  const t=enabled&&limits.find(l=>!l.isLeg&&(drag?l.c===drag.a||l.d===drag.a:l.part===state?.part));
  if(!t){drive.armSample=null;return false}
  if(!state||state.part!==t.part||(drag&&state.release>0)){
   state={part:t.part,target:null,torque:0,force:[0,0,0],age:0,release:0};
   drive.armSample=state
  }
  state.transport=[0,0,0];state.transportWork=0;
  if(drag){
   const q=grip.a;
   const v=mul(sub(q.p,q.old),1/dt);
   const error=sub(grip.p,q.p);
   const tracking=drive.adaptive;
   const k=tracking?1600:900,d=tracking?65:48;
   const request=mul(add(mul(error,k),mul(sub(grip.v,v),d)),1/(1+q.inv*dt*(d+k*dt)));
   const delta=sub(request,state.force);
   const force=add(state.force,mul(delta,Math.min(1,1800*dt/(len(delta)||1))));
   state.force=mul(force,Math.min(1,85/(len(force)||1)));
   state.impulse=mul(state.force,dt);
   state.work=dot(state.impulse,v)+.5*q.inv*dot(state.impulse,state.impulse);
   q.p=add(q.p,mul(state.impulse,q.inv*dt));
   // Resolve sustained tracking error as the translational part of
   // an external grip impulse. Loaded soles can resist it.
   if(tracking){
    const gap=len(error),load=clamp((gap-.04)/.11,0,1);
    const axis=unit(error);
    const closing=dot(sub(v,grip.v),axis);
    const speed=len(grip.v);
    const cap=26+clamp((speed-3)*4,0,18);
    const accel=clamp((gap-.04)*365-25*closing,0,cap)*load*clamp(state.age/.14,0,1);
    const dv=mul(axis,accel*dt);
    state.transport=dv;
    const stance=drive.footing;
    if(accel>0)for(const point of body)if(point.inv){
     // Grounded contacts resist horizontal assistance until they unload.
     const i=soles.indexOf(point);
     const hold=i>=0&&stance?.loads[i]>0&&drive.plan?.follow?stance.traction:0;
     const applied=hold?[dv[0]*(1-hold),dv[1],dv[2]*(1-hold)]:dv;
     const u=mul(sub(point.p,point.old),1/dt);
     state.transportWork+=(dot(applied,u)+.5*dot(applied,applied))/point.inv;
     point.p=add(point.p,mul(applied,dt))
    }
   }
   state.release=0
  }else{
   state.force=[0,0,0];state.impulse=[0,0,0];state.work=0;
   state.release+=dt;
   if(state.release>=1){drive.armSample=null;return false}
  }
  state.age+=dt;
  const strength=clamp(drive.strength,0,1)*Math.min(1,state.age/.12);
  const activation=strength*(.32+.68*Math.min(1,state.release/.2))*Math.min(1,(1-state.release)/.3);
  if(['stand','step','follow'].includes(drive.phase))armMotor(t,state,dt,activation);
  else{state.torque=0;state.power=0;state.target=null}
  return !!drag
 }
