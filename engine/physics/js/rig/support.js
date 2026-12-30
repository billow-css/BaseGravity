 // Swing only free arms. Read predicted drift in the stance frame so
 // front/back counter-swing and lateral reach follow the actor's heading.
 function balanceArms(dt,g,drag,c,s,dx,dz,h,gait){
  const plan=drive.plan;
  const sideLoad=(c*dx+s*dz)/h,frontLoad=(c*dz-s*dx)/h;
  const demand=clamp((Math.hypot(sideLoad,frontLoad)-.062)*5,0,1);
  const effort=Math.max(demand,plan?(plan.follow ? .52:.87):0);
  drive.arms=effort+(drive.arms-effort)*Math.exp(-dt*(effort>drive.arms?14:4));
  if(drive.arms<.025)return;
  const amount=drive.arms*drive.gain;
  const stride=plan?clamp((c*plan.delta[2]-s*plan.delta[0])/.24,-1,1):0;
  const swing=gait?gait.stride:stride*(plan?.left?1:-1)*Math.sin(Math.min(1,drive.time/(plan?.follow ? .36:.73))*Math.PI*(plan?.follow?1:2));
  for(const side of sides){
   const held=q=>q===side.a||q===side.e||q===side.w||q===side.palm;
   if(held(drag?.a)||held(drag?.pair?.a)||action.reach?.[side===L?0:2])continue;
   const sign=side===L?1:-1;
   const spread=gait?.effort||0;
   const out=sign*(.22+amount*(.48-.22*spread+clamp(-sign*sideLoad,-.15,.24)));
   const forward=clamp(-frontLoad*(2.5-1.5*spread)-(.44+.14*spread)*sign*swing,-.72,.72);
   const down=-Math.sqrt(Math.max(.045,1-out*out-forward*forward));
   const axis=unit([c*out-s*forward,down,s*out+c*forward]);
   const upper=len(sub(side.e.r,side.a.r)),fore=len(sub(side.w.r,side.e.r));
   for(const q of [side.e,side.w]){
    const target=add(side.a.p,mul(axis,q===side.e?upper:upper+fore*.92));
    if(q===side.w){target[0]-=.075*s;target[2]+=.075*c}
    const v=sub(sub(q.p,q.old),sub(side.a.p,side.a.old));
    for(let i=0;i<3;i++){
     const accel=amount*clamp((target[i]-q.p[i])*148-15*v[i]/dt+(i===1?g:0),-28,28);
     q.old[i]-=accel*dt*dt;
     side.a.old[i]+=accel*dt*dt*side.a.w/q.w
    }
   }
  }
 }
 // Query only static support surfaces. Contacts with other actors remain
 // ordinary collisions, never anchors for a hand or a seated pose.
 function useSupport(query,dt,g,drag){
  if(!query||!drive.enabled||pose.fixed.size||g<=0||drive.rise)return false;
  const hips=mid(L.h.p,R.h.p);
  const sitHeight=hip[1]-stance[1];
  if(!drag&&hips[1]<sitHeight*.94&&chest.p[1]>hips[1]+.18){
   const seat=query(add(hips,[0,.03,0]),.21);
   if(seat&&seat[1]>.24&&hips[1]-seat[1]>.035&&hips[1]-seat[1]<.17&&
      Math.hypot(hips[0]-seat[0],hips[2]-seat[2])<.04){
    if(drive.phase!=='seat'||!drive.seat)drive.seat=hips.slice();
    const anchor=drive.seat;
    const axis=sub(L.h.p,R.h.p);
    const angle=Math.atan2(axis[2],axis[0])-Math.atan2(baseAxis[2],baseAxis[0]);
    const c=Math.cos(angle),s=Math.sin(angle);
    for(const a of motors){
     if(soles.includes(a))continue;
     const r=sub(a.r,hip);
     const knee=a===L.k||a===R.k;
     const z=knee?sitHeight*.46:r[2]+.045*r[1];
     const y=knee?-.025:r[1];
     assist(a,[anchor[0]+c*r[0]-s*z,seat[1]+.117+y,anchor[2]+s*r[0]+c*z],dt,135,17,18,g*.76)
    }
    drive.gain=0;drive.phase='seat';drive.plan=null;drive.clock=0;drive.arms=0;
    return true
   }
  }
  if(drive.phase==='seat'){drive.phase='free';drive.gain=0}
  return false
 }
 function braceNearby(query,dt,g,drag){
  if(!query||drive.arms<.15||drive.phase==='fallen'||drive.phase==='free')return;
  for(const side of sides){
   const busy=q=>q===side.a||q===side.e||q===side.w||q===side.palm;
   if(busy(drag?.a)||busy(drag?.pair?.a))continue;
   const palm=side.palm;
   const point=query(palm.p,.34);
   if(!point||point[1]<.26)continue;
   const gap=sub(palm.p,point),d=len(gap);
   if(d<.001)continue;
   const target=add(point,mul(gap,palm.radius/d));
   const reach=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r))+len(sub(side.w.r,palm.r));
   if(len(sub(target,side.a.p))>reach*1.05)continue;
   const k=clamp(drive.arms*2,0,1);
   assist(palm,target,dt,410*k,28*k,34*k,g*k);
   if(d<palm.radius+.035)assist(side.a,add(side.a.p,mul(gap,.08/d)),dt,95*k,7*k,12*k,0)
  }
 }
 // Limit only motor work. Measure relative tangential acceleration before
