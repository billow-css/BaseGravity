 // gravity, contact and grip projection. Equal and opposite corrections
 // preserve translation, including the momentum of the player's pull.
 const motorNodes=new Map();
 function history(q){
  if(!motorNodes.has(q))motorNodes.set(q,[0,0,0]);
  return motorNodes.get(q)
 }
 const joints=[...limits.flatMap(l=>[[l.a,l.b,l.part,l.isLeg?26:7],[l.b,l.c,l.part,l.isLeg?21:4]]),
  [pelvis,waist,'躯干',16],[waist,chest,'躯干',18],[L.a,R.a,'躯干',25],[L.h,R.h,'躯干',21]]
  .map(([a,b,part,cap])=>({a,b,part,cap,va:history(a),vb:history(b)}));
 function limitMotors(dt){
  for(const {a,b,part,cap,va,vb} of joints){
   const x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const span=Math.hypot(x,y,z),inv=a.inv+b.inv;
   if(span<1e-5||!inv)continue;
   const dx=vb[0]-va[0],dy=vb[1]-va[1],dz=vb[2]-va[2];
   const scale=(x*dx+y*dy+z*dz)/(span*span);
   const sx=x*scale-dx,sy=y*scale-dy,sz=z*scale-dz;
   const speed=Math.hypot(sx,sy,sz)/(dt*span);
   const tx=dx-b.old[0]+a.old[0],ty=dy-b.old[1]+a.old[1],tz=dz-b.old[2]+a.old[2];
   const budget=cap*clamp(drive.strength,.2,1.4)*inv*dt*dt/span;
   if(speed<=6&&tx*tx+ty*ty+tz*tz<=budget*budget)continue;
   const along=(x*tx+y*ty+z*tz)/(span*span);
   const tangent=[tx-x*along,ty-y*along,tz-z*along];
   const drag=clamp(speed-6,0,10)*(1.4+jointProfile(part).friction);
   const request=sub(tangent,mul([sx,sy,sz],1-Math.exp(-dt*drag)));
   const applied=mul(request,Math.min(1,budget/(len(request)||1)));
   const trim=mul(sub(tangent,applied),1/inv);
   a.old=sub(a.old,mul(trim,a.inv));b.old=add(b.old,mul(trim,b.inv))
  }
 }
 function balance(dt,g,drag,carry,eye){
  // Estimate travel from the viewer, independent of pointer jitter, arm
  // length and hand count. The eye can update less often than physics.
  const viewer=drag?.arms&&!drag.turning&&drive.enabled&&!carry&&!pose.fixed.size&&g>0&&!action.clip?.playing&&(eye||drag.eye);
  const last=drive.walk;
  if(viewer){
   const k=1-Math.exp(-dt*14);
   const dx=last?viewer[0]-last.x:0,dz=last?viewer[2]-last.z:0;
   const scale=Math.min(1/dt,16/(Math.hypot(dx,dz)||1e-8));
   drive.walk={x:viewer[0],z:viewer[2],vx:(last?.vx||0)*(1-k)+dx*scale*k,vz:(last?.vz||0)*(1-k)+dz*scale*k}
  }else drive.walk=null;
  if(!drag&&!drive.plan||carry||!drive.enabled||pose.fixed.size||g<=0)drive.heading=null;
  if(!drag||drag.turning||carry||!drive.enabled||pose.fixed.size||g<=0)drive.lead=null;
  if(!drive.enabled||carry||pose.fixed.size||g<=0||drag){
   drive.rise=null;drive.clock=0
  }else if(drive.rise){
   getUp(dt,g,eye||drive.supportEye);return
  }
  if(!drive.enabled||carry||pose.fixed.size||g<=0){
   drive.phase=drive.enabled?'free':'off';drive.gain=0;drive.arms=0;drive.plan=null;return
  }
  const center=mid(L.f.p,R.f.p),axis=sub(L.f.p,R.f.p);
  // Keep a facing direction separate from the ankle axis: during a stride
  // the advancing foot is not a reliable measure of body orientation.
  const across=sub(L.a.p,R.a.p);
  const facing=Math.atan2(across[2],across[0])-Math.atan2(L.a.r[2]-R.a.r[2],L.a.r[0]-R.a.r[0]);
  const hand=drag&&!drag.turning&&sides.some(side=>drag.a===side.w||drag.a===side.palm);
  let angle=drive.plan?.angle??(Math.atan2(axis[2],axis[0])-Math.atan2(baseAxis[2],baseAxis[0]));
  const trunkLead=drag&&!drag.turning&&!drag.pair&&trunk.includes(drag.a)&&!action.clip?.playing;
  if(trunkLead){
   // Keep the support frame while side-stepping. The trailing ankle
   // must not become the next steering reference halfway through a pull.
   drive.heading=drive.heading??facing;drive.lead=null
  }else if(hand&&drag.target&&!action.clip?.playing){
   const at=drag.pair?.target?mid(drag.target,drag.pair.target):drag.target;
   const x=at[0]-center[0],z=at[2]-center[2];
   const reach=Math.hypot(x,z);
   // Only G offers a hand to the viewer. A pointer lead can cross the
   // camera axis, and a short lift inside the arm span is not a turn.
   const guided=viewer&&Math.hypot(viewer[0]-center[0],viewer[2]-center[2])>.2;
   const side=drag.a===L.w||drag.a===L.palm?L:R;
   const span=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r))+(drag.a===side.palm?len(sub(side.palm.r,side.w.r)):0);
   const id=side===L?1:-1;
   const prev=drive.lead?.id===id?drive.lead:null;
   const load=guided?1:clamp((reach/span-.66)/.48,0,1);
   const age=clamp((prev?.age||0)+dt*(load>.05?1:-2),0,.16);
   const weight=load*clamp((age-.045)/.09,0,1);
   let rate=prev?.rate||0;
   if(weight>0||Math.abs(rate)>.001){
    const lead=guided?viewer:at;
    const goal=Math.atan2(center[0]-lead[0],lead[2]-center[2]);
    const yaw=drive.heading??facing;
    let diff=Math.atan2(Math.sin(goal-yaw),Math.cos(goal-yaw));
    if(Math.abs(diff)>3.02)diff=Math.abs(diff)*(Math.abs(rate)>.2?Math.sign(rate):-id);
    const desired=weight*clamp(diff*4.8,-2.65,2.65);
    rate+=clamp(desired-rate,-dt*14,dt*14);
    drive.heading=yaw+rate*dt
   }
   drive.lead={id,rate,age}
  }else drive.lead=null;
  if(Number.isFinite(drive.heading)){
   angle=drive.heading;
   if(drive.plan)drive.plan.angle=angle;
   if(!hand&&!trunkLead&&!drive.plan)drive.heading=null
  }
  let c=Math.cos(angle),s=Math.sin(angle);
  const h=waist.r[1]-stance[1],rise=waist.p[1]-center[1];
  const mass=mix(waist.p,chest.p,.42);
  const neutral=sub(mix(waist.r,chest.r,.42),stance);
  const offsetX=mass[0]-center[0]-c*neutral[0]+s*neutral[2];
  const offsetZ=mass[2]-center[2]-s*neutral[0]-c*neutral[2];
  const lean=Math.hypot(offsetX,offsetZ);
  const limit=(drive.plan?.follow||trunkLead ? .44 : .32)*h+.05;
  const down=drive.phase==='fallen'||drive.phase==='brace';
  const feet=drive.footing?.ready?drive.footing:null;
  if(feet)predictFooting(dt,g,h);
  const supported=feet?feet.count>0:soles.some(a=>a.p[1]<=a.floor+.018);
  if(rise<h*(down?.87:.65)||lean>limit*(down?.48:1)||top.p[1]<waist.p[1]+.28){
   drive.gain=0;drive.arms=0;drive.plan=null;drive.heading=null;drive.lead=null;
   const hips=mid(L.h.p,R.h.p);
   if(!drag&&chest.p[1]>.28&&drive.clock<.72){
    drive.phase='brace';protect(dt,g,center)
   }else drive.phase='fallen';
   const near=body.some(a=>a.p[1]<=a.floor+.018);
   if(!drag&&near&&!drive.recovery?.busy)drive.clock+=dt;
   else if(drive.recovery)drive.clock=0;
   // The projecting chest point can retain a large contact correction
   // even as both rigid clusters settle. Check their paired joints too.
   const settled=drive.clock>1.1&&near&&(len(sub(chest.p,chest.old))<dt*.85||
    (chest.p[1]<=chest.floor+.018&&sides.every(side=>
     len(sub(side.h.p,side.h.old))<dt*.85&&len(sub(side.a.p,side.a.old))<dt*.85)));
   if(drive.autoRise&&settled&&retryRise(dt))startRise(center,hips);
   return
  }
  drive.clock=0;
  if(!supported&&feet&&drive.adaptive&&(drive.plan?.pushed||drive.plan?.chase&&drive.time<.055)&&drive.plan.run>.25&&
     drive.time<drive.plan.duration+.065&&soles.some(q=>q.p[1]<q.floor+.10)){
   // Keep the swing active in flight without ground support.
   if(feet.pace)feet.pace.last=hand&&drag.target?drag.target.slice():null;
   // A new step may briefly lose contact on impact. Coast through
   // that rebound without applying a second takeoff impulse.
   if(drive.plan.pushed)flightStride(drive.plan,dt);
   drive.time+=dt;drive.phase='air';return
  }
  if(!supported&&(feet||!(drive.walk&&drive.plan?.follow&&soles.some(a=>a.p[1]<a.floor+.055)))){
   drive.phase='air';drive.gain=0;drive.arms=0;drive.plan=null;drive.heading=null;drive.lead=null;return
  }
  drive.triedHelp=false;
  drive.phase=lean>limit*.32?'recover':'stand';
  if(drive.phase==='stand')clearBackoff();
  // Predict horizontal drift over the reaction interval. A short impulse
  // chooses a lead foot; the trailing foot then restores the stance width.
  const velocity=mul(sub(chest.p,chest.old),1/dt);
  const dx=feet?feet.gap[0]:offsetX+.14*velocity[0];
  const dz=feet?feet.gap[2]:offsetZ+.14*velocity[2];
  const reach=Math.hypot(dx,dz);
  const planted=(side)=>feet?(side===L?feet.left:feet.right)>0:side.f.p[1]<=side.f.floor+.02||side.toe.p[1]<=side.toe.floor+.02;
  const blocked=drag&&(soles.includes(drag.a)||soles.includes(drag.pair?.a)||drag.a===L.k||drag.a===R.k||drag.pair?.a===L.k||drag.pair?.a===R.k);
  // Only load transmitted through an extended arm should move the stance.
  // A freely swinging wrist, a twist or a vertical lift is not a walking cue.
  let pullX=0,pullZ=0;
  if(drag&&!blocked&&!drag.turning){
   for(const grip of [drag,drag.pair]){
    if(!grip?.target||grip.a.soft)continue;
    const a=grip.a;
    const arm=limits.find(l=>!l.isLeg&&(l.b===a||l.c===a||l.d===a));
    const base=arm?arm.a:a;
    const r=sub(base.r,stance);
    const x=grip.target[0]-center[0]-c*r[0]+s*r[2];
    const z=grip.target[2]-center[2]-s*r[0]-c*r[2];
    const horizontal=Math.hypot(x,z);
    let slack=0;
    if(arm){
     const length=arm.l1+(a===arm.b?0:arm.l2)+(a===arm.d?len(sub(arm.d.r,arm.c.r)):0);
     const drop=grip.target[1]-base.p[1];
     slack=Math.sqrt(Math.max(0,length*length-drop*drop))*.91
    }
    if(horizontal>slack){
     pullX+=x*(1-slack/horizontal);pullZ+=z*(1-slack/horizontal)
    }
   }
  }
  const walk=drive.walk;
  const pace=walk?Math.hypot(walk.vx,walk.vz):0;
  if(walk){
   if(drag.pair){pullX*=.5;pullZ*=.5}
   const ahead=walk.vx*(walk.x-center[0])+walk.vz*(walk.z-center[2]);
   if(pace>.18&&ahead>.58*pace){
    const lead=Math.min(.155,.25/pace);
    pullX+=walk.vx*lead;pullZ+=walk.vz*lead
   }
  }
  const cadence=feet?updatePace(dt,h,hand,drag):null;
  // A wide stance can keep the capture point inside the sole hull even
  // under sustained tension. Offer a voluntary step once arm slack is spent.
  const willing=cadence&&hand&&!blocked&&cadence.load>.65&&cadence.speed>.14&&
   Math.hypot(pullX,pullZ)>.065*h&&drive.armSample?.age>.2;
  if(feet&&hand&&!blocked){
   // Let wrist tension bias the forecast, never treat raw cursor travel as load.
   const f=drive.armSample?.force;
   const lead=willing&&f?.length?Math.min(.12*h,.0013*Math.hypot(f[0],f[2])):0;
   const weight=lead?lead/Math.max(1,Math.hypot(f[0],f[2])):0;
   pullX=dx+(weight?weight*f[0]:0);pullZ=dz+(weight?weight*f[2]:0)
  }
  const tension=Math.hypot(pullX,pullZ);
  const walking=walk&&pace>.2&&tension>.08*h;
  const follow=feet&&hand&&!blocked?(feet.outside||willing)&&tension>1e-6:tension>(drive.plan?.follow ? .085 : trunkLead?.125:.155)*Math.max(.85,h)&&drag&&!blocked;
  if(blocked)drive.plan=null;
  const impulse=feet?!drag&&feet.outside&&reach<.7*h:!drag&&reach>.185*Math.max(h,.92)&&reach<.55*h;
  if(!drive.plan&&!blocked&&drive.gain>=.95&&drive.cool<=0&&planted(L)&&planted(R)&&
     (follow||impulse)&&Math.hypot(velocity[0],velocity[2])<3.45){
   const size=cadence&&follow?clamp(Math.max(cadence.size,reach*.85),.12*h,.56*h):feet?clamp(reach*1.25,.18*h,.5*h):follow?clamp(tension*1.7,.35*h,walking?.54*h:.46*h):clamp(reach*.94,.16*h,.32*h);
   const delta=follow?[size*pullX/tension,0,size*pullZ/tension]:[size*dx/reach,0,size*dz/reach];
   const trailing=walking&&Math.abs(pullX*c+pullZ*s)<.58*tension&&Math.abs(dot(axis,delta))>.09*h*size;
   drive.plan={delta,angle,y:center[1],follow:!!follow,left:trailing?dot(axis,delta)<0:dot(axis,delta)>=0,feet:soles.map(a=>a.p.slice())};
   if(cadence&&follow)setCadence(drive.plan,cadence);
   if(feet)limitLanding(drive.plan,h);
   drive.time=0
  }
  if(drive.cool>.36)center[1]=Math.min(center[1],(L.f.floor+R.f.floor)*.5);
  drive.cool=Math.max(0,drive.cool-dt);
  if(drive.plan){
   const plan=drive.plan;
   // Move the trunk toward the loaded stance foot before lifting its partner.
   if(feet&&plan.follow&&!plan.started){
    const support=plan.left?R.f:L.f;
    const share=(plan.left?feet.right:feet.left)/(feet.left+feet.right||1);
    plan.wait=(plan.wait||0)+dt;
    if(share>=.55||plan.wait>=.075-.05*(plan.fast||0)||reach>.25*h)plan.started=true;
    else{
     center[0]+=(support.p[0]-center[0])*.32*feet.traction;
     center[2]+=(support.p[2]-center[2])*.32*feet.traction
    }
   }
   if(!feet||!plan.follow||plan.started)drive.time+=dt;
   // Advance only the swing foot. Keep the opposite contact in place
   // until weight has transferred, then measure the next step from it.
   const lateral=Math.abs(plan.delta[0]*c+plan.delta[2]*s)>.58*len(plan.delta);
   // Commit to a swing duration at lift-off. Recomputing it as tension
   // drops made a partially completed foot arc run backwards.
   if(!plan.duration)plan.duration=plan.follow?(walking?clamp(.39-.10*pace,.235,.34):lateral ? .245 : clamp(.475-.56*tension,.27,.38)):.73;
   const duration=plan.duration;
   const swingTime=duration*(plan.chase?.80:.86);
   // Stop the leading foot at its current horizontal progress on release
   // or reversal. Finish the landing arc and allow the trailing foot to close.
   if(plan.follow&&!plan.close&&plan.stop===undefined&&(!drag||pullX*plan.delta[0]+pullZ*plan.delta[2]<-.02*h)){
    plan.stop=clamp(drive.time/swingTime,.24,1)
   }
   if(cadence)trackLanding(plan,h,dt);
   if(plan.run)toeOff(plan,dt);
   drive.phase=plan.follow?'follow':'step';
   c=Math.cos(plan.angle);s=Math.sin(plan.angle);
   center[1]=plan.y;
   for(let j=0;j<4;j++){
    const a=soles[j],first=(j%2===0)===plan.left;
    const u=plan.follow?(first?clamp(drive.time/swingTime,0,1):0)
                       :clamp((drive.time-(first?0:.34))/.27,0,1);
    const progress=Math.min(u,plan.stop??1);
    const target=add(plan.feet[j],mul(plan.delta,progress*progress*(3-2*progress)));
    const arch=Math.sin(Math.PI*u);
    if(plan.follow)target[1]=a.floor+Math.min(plan.lift??((walk?.16:.145)*h),.43*len(plan.delta))*arch-(walk?.018:0)*(1-arch);
    else target[1]+=.14*h*arch;
    if(j<2){
     // Flex the swinging knee forward in the pre-step body frame.
     const knee=j===0?L.k:R.k;
     knee.old[0]+=s*arch*dt*dt*32;
     knee.old[2]-=c*arch*dt*dt*32
    }
    const swing=walk&&first&&plan.follow;
    const speedup=first&&plan.fast!==undefined?plan.fast:swing?1:0;
    for(let i=0;i<3;i++){
     const v=(a.p[i]-a.old[i])/dt;
     const advance=first&&plan.tracked&&i!==1&&plan.stop===undefined;
     const raise=first&&plan.tracked&&i===1&&u>0&&u<1;
     const desired=advance?plan.delta[i]*6*u*(1-u)/swingTime:
      raise?Math.cos(Math.PI*u)*Math.PI*plan.lift/swingTime:0;
     const force=(1050+800*speedup+(first?580*(plan.run||0):0))*(target[i]-a.p[i])-(50+14*speedup)*(v-desired)+(i===1&&u>0&&u<1?g:0);
     const cap=advance?320:50+48*speedup+(first?48*(plan.run||0):0);
     if(!feet||i===1||u>0&&u<1)a.old[i]-=clamp(force,-cap,cap)*dt*dt
    }
   }
   const landing=(walk||feet)&&plan.follow&&!planted(plan.left?L:R)&&drive.time<duration+.075;
   if(drive.time>=duration&&!landing){
    if(feet&&plan.landing){
     const foot=plan.left?L.f:R.f;
     feet.error=Math.hypot(foot.p[0]-plan.landing[0],foot.p[2]-plan.landing[2]);
     feet.landed=planted(plan.left?L:R)&&(!plan.tracked||feet.error<.24*h);
     feet.missed=!!plan.tracked&&!feet.landed
    }
    drive.plan=null;drive.cool=plan.follow?.085-.06*(plan.fast||0):.36;
    const chase=cadence&&hand&&plan.stop===undefined&&Math.hypot(cadence.vx,cadence.vz)>.65&&
     dot(plan.delta,[cadence.vx,0,cadence.vz])>0&&planted(plan.left?L:R);
    if(plan.follow&&!plan.close&&(!feet||feet.landed||chase)){
     const sign=plan.left?1:-1;
     const offset=[c*baseAxis[0]-s*baseAxis[2],0,s*baseAxis[0]+c*baseAxis[2]];
     const gap=mul(sub(sub(L.f.p,R.f.p),offset),sign);
     const front=plan.left?L.f:R.f;
     const room=walk?((walk.x-front.p[0])*pullX+(walk.z-front.p[2])*pullZ)/Math.max(.001,tension):0;
     const forward=chase||follow&&(!walk||(room>.68&&pace>.28)||room>1.05)&&Math.abs(pullX*c+pullZ*s)<.58*tension&&dot(gap,[pullX,0,pullZ])>0;
     const stride=cadence?cadence.size:walking?clamp(.25*pace+.14*(room-.7),.34*h,.54*h):clamp(.95*tension,.32*h,.43*h);
     const next=chase?mul(unit([cadence.vx,0,cadence.vz]),stride):forward?add(gap,mul([pullX,0,pullZ],stride/tension)):gap;
     const distance=len(next);
     if(distance>Math.max(.095,.12*h)){
      const delta=mul(next,Math.min(1,(walking?.99:.75)*h/distance));
      drive.plan={delta,angle,y:plan.y,follow:true,close:!forward,left:!plan.left,feet:soles.map(a=>a.p.slice())};
      if(cadence)setCadence(drive.plan,cadence);
      if(feet)limitLanding(drive.plan,h);
      drive.time=0
     }
    }
   }
  }
  drive.gain=Math.min(1,drive.gain+dt*6);
  if(!feet&&Number.isFinite(drive.heading)&&!drive.plan&&!trunkLead){
   for(const foot of [L.f,R.f]){
    const r=sub(foot.r,stance);
    const at=add(center,[c*r[0]-s*r[2],r[1],s*r[0]+c*r[2]]);
    assist(foot,at,dt,230,19,20,0)
   }
  }
  if(drive.legTrial)prepareLegs(dt,drag);
  const gait=drive.legTrial?coordinateStride(dt,c,s,h):null;
  balanceArms(dt,g,drag,c,s,dx,dz,h,gait);
  const resting=!drag&&drive.phase==='stand'&&drive.arms<.04;
  drive.idle=resting?(drive.idle||0)+dt:0;
  const easeIdle=clamp((drive.idle-.55)*1.5,0,1);
  const shift=.014*easeIdle*Math.sin(1.29*drive.idle);
  const breath=.009*easeIdle*Math.sin(1.71*drive.idle);
  const k=drive.strength*drive.gain,brake=18*Math.sqrt(k);
  const chestAngle=angle+(gait?.shoulderYaw||0)+clamp((drive.lead?.rate||0)*.085,-.21,.21);
  const uc=Math.cos(chestAngle),us=Math.sin(chestAngle);
  const hipAngle=angle+(gait?.hipYaw||0);
  const hc=gait?Math.cos(hipAngle):c,hs=gait?Math.sin(hipAngle):s;
  for(const a of motors){
   if(a===drag?.a||a===drag?.pair?.a)continue;
   if((walk||drive.plan?.tracked)&&drive.plan?.follow&&(a===L.toe||a===R.toe))continue;
   const high=upper.includes(a)||a===top;
   const hips=gait&&lower.includes(a);
   const ca=high?uc:hips?hc:c,sa=high?us:hips?hs:s;
   const r=sub(a.r,stance),goal=add(center,[ca*r[0]-sa*r[2],r[1],sa*r[0]+ca*r[2]]);
   if(gait&&(high||hips||a===waist)){
    const lateral=gait.shift*(high?.55:1);
    const fore=gait.lean*Math.max(0,r[1]-h*.72);
    goal[0]+=c*lateral-s*fore;goal[2]+=s*lateral+c*fore
   }
   if(easeIdle&&!soles.includes(a)&&a!==L.k&&a!==R.k){
    const depth=a===chest?breath:0;
    goal[0]+=c*shift-s*depth;goal[2]+=s*shift+c*depth;
    if(a===chest||a===n||a===top)goal[1]+=breath*.55
   }
   for(let i=0;i<3;i++){
    const v=(a.p[i]-a.old[i])/dt;
    const accel=clamp(185*k*(goal[i]-a.p[i])-brake*v+(i===1?.86*g*k:0),-32,32);
    const assistScale=drive.legs?(i===1&&!soles.includes(a)?1-drive.legs.relief:1):1;
    a.old[i]-=accel*dt*dt*assistScale*(feet&&i!==1?feet.traction:1)
   }
  }
 }
