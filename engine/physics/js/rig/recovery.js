 // A prior scene may contain motor targets from an experimental floor pose.
 // Restore the actual node positions below, but never resume those targets.
 function restoreDrive(saved){
  if(!saved)return saved;
  const retired=saved.rise?.route||['sit','kneel','sitUp','kneelUp','settling'].includes(saved.phase);
  if(!retired&&saved.posture===undefined)return saved;
  const clean={};
  for(const key of Object.keys(saved))if(key!=='posture')clean[key]=saved[key];
  if(retired){
   clean.phase='free';clean.clock=0;clean.rise=null;clean.plan=null;
   clean.gain=0;clean.arms=0;clean.recovery=null
  }
  return clean
 }
 function resetRecovery(){
  drive.recovery=null;drive.touched=false;drive.fingerTime=0
 }
 function lying(){
  return mid(L.a.p,R.a.p)[1]-origin()[1]<span*.46&&
   [chest,L.a,R.a,L.h,R.h,pelvis].some(q=>q.p[1]<q.floor+.05)
 }
 // Lying recovery can be interrupted independently of locomotion.
 function recoveryInput(dt,drag,finger){
  if(!drive.adaptive||!drive.footing){
   drive.recovery=null;drive.touched=false;return
  }
  if(!drive.recovery)drive.recovery={conflicts:0,backoff:0,retry:0,brake:0};
  const r=drive.recovery;
  r.busy=!!(drive.touched||drag||finger);
  drive.touched=false;
  if(r.busy){
   r.retry=0;drive.clock=0;
   if(drive.rise){
    if(lying()){
     r.conflicts++;
     r.backoff=Math.random()*Math.min(8,2**(r.conflicts-1))
    }
    drive.rise=null;drive.phase='fallen';r.brake=.14
   }
  }
  if(r.brake>0){
   for(const q of trunk)if(q!==drag?.a)assist(q,q.p,dt,0,9*r.brake/.14,6,0);
   r.brake-=dt
  }
 }
 function clearBackoff(){
  const r=drive.recovery;
  if(r)r.conflicts=r.retry=r.backoff=0
 }
 function retryRise(dt){
  const r=drive.recovery;
  if(!r)return true;
  if(r.busy)return false;
  r.retry+=dt;
  return r.retry>=r.backoff
 }
 // Apply bounded acceleration before Verlet integration. Contacts and joint
 // constraints still own the final pose, including when the reach is blocked.
 function assist(a,target,dt,k,damping,cap,g){
  for(let i=0;i<3;i++){
   const v=(a.p[i]-a.old[i])/dt;
   const force=k*(target[i]-a.p[i])-damping*v+(i===1?g:0);
   a.old[i]-=clamp(force,-cap,cap)*dt*dt
  }
 }
 function protect(dt,g,center){
  const travel=sub(chest.p,center);
  travel[1]=0;
  const dir=unit(travel);
  for(const side of sides){
   const shoulder=side.a.p;
   const reach=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r));
   const palm=add(shoulder,mul(dir,reach*.72));
   palm[1]=side.palm.radius;
   assist(side.palm,palm,dt,540,26,85,g);
   assist(side.w,add(palm,[0,.083,0]),dt,395,22,68,g)
  }
 }
 // In POV, approximate an offered forearm below the player's shoulder.
 // Let one palm take the support while the other remains available to brace.
 function offeredArm(side,eye){
  if(!eye||eye[1]<.6||eye[1]>1.97)return null;
  const delta=sub(side.a.p,eye);delta[1]=0;
  const distance=len(delta);
  if(distance>.98)return null;
  const reach=len(sub(side.e.r,side.a.r))+len(sub(side.w.r,side.e.r))+len(sub(side.palm.r,side.w.r));
  const target=add(eye,mul(delta,Math.min(.37/(distance||1),.75)));
  target[1]=clamp(side.a.p[1]+.10,Math.max(.35,eye[1]-.99),eye[1]-.24);
  if(len(sub(side.a.p,target))>reach*1.08)return null;
  return target
 }
 function trySupport(eye){
  if(!eye||drive.triedHelp)return null;
  drive.triedHelp=true;
  let best=null,cost=Infinity;
  for(let i=0;i<2;i++){
   const side=sides[i],target=offeredArm(side,eye);
   if(!target)continue;
   const distance=len(sub(target,side.palm.p))+len(sub(target,side.a.p));
   if(distance<cost){
    cost=distance;
    best={index:i,target,grasp:false}
   }
  }
  return best&&Math.random()<.5?best:null
 }
 function getUp(dt,g,eye){
  const plan=drive.rise;
  if(!drive.autoRise||!body.some(a=>a.p[1]<=a.floor+.045)){
   drive.rise=null;drive.clock=0;drive.phase='free';return
  }
  // Establish a palm contact before loading the torso. The targets are
  // stored in world space so a planted hand does not chase the shoulder.
  const c=Math.cos(plan.angle),s=Math.sin(plan.angle);
  const palms=[L.palm,R.palm];
  const touching=palms.some(a=>a.p[1]<=a.floor+.012);
  const brace=plan.plants;
  if(!plan.ready){
   drive.phase='plant';
   // A folded arm can be trapped under the shoulder. Transfer weight
   // through a planted elbow until the palm can reach the floor.
   const elbowSupport=!touching&&plan.wait>.32&&sides.some(side=>side.e.p[1]<=side.e.floor+.012);
   const contact=touching||elbowSupport?plan.contact+dt:0;
   const ready=contact>=.09&&plan.wait>=.21;
   const plants=ready?palms.map((a,i)=>a.p[1]<=a.floor+.018?[a.p[0],a.floor-.065,a.p[2]]:brace[i]):brace;
   drive.rise={...plan,plants,contact,ready,wait:plan.wait+dt,help:ready&&touching?trySupport(eye):null};
   for(let j=0;j<2;j++){
    const a=palms[j];
    assist(a,brace[j],dt,510,37,35,g)
   }
   if(plan.wait>1.35){drive.phase='fallen';drive.rise=null;drive.clock=0}
   return
  }
  const t=drive.clock;
  const seated=plan.seated;
  const height=hip[1]-stance[1];
  const support=mid(L.f.p,R.f.p),hips=mid(L.h.p,R.h.p);
  const grounded=soles.some(a=>a.p[1]<=a.floor+.018);
  const offset=Math.hypot(hips[0]-support[0],hips[2]-support[2])/height;
  // A sustained contact is required before transferring load. Retain the
  // tuck targets on a missed plant instead of continuing to straighten.
  plan.planted=clamp((plan.planted||0)+(grounded?dt:-2*dt),0,.14);
  const gated=t>=(seated?1.35:1.14)&&t<2.6;
  // With straight legs the pelvis must still travel toward the planted
  // feet. Stalling the transfer itself leaves a seated actor stuck.
  const waiting=gated&&(plan.planted<.07||offset>(plan.fromSit?.80:seated?.62:.55));
  plan.blocked=waiting?(plan.blocked||0)+dt:0;
  if(plan.blocked>1.25){drive.rise=null;drive.phase='fallen';drive.clock=0;return}
  const velocity=(hips[1]-(L.h.old[1]+R.h.old[1])*.5)/dt;
  const pace=clamp(1-Math.max(0,velocity/height-.68)*.65,.45,1);
  drive.clock+=dt*(waiting?0:pace);
  const smooth=v=>{const u=clamp(v,0,1);return u*u*(3-2*u)};
  let helper=null,target=null,supportBlend=0;
  if(plan.help){
   const side=sides[plan.help.index],next=offeredArm(side,eye);
   if(next&&t<2.36&&len(sub(next,plan.help.target))<.3){
    helper=side;
    target=mix(plan.help.target,next,1-Math.exp(-dt*14));
    const distance=len(sub(target,side.palm.p));
    const grasp=distance<(plan.help.grasp ? .24 : .14);
    supportBlend=smooth(t/.46)*(1-smooth((t-1.77)/.59));
    if(grasp){
     // Share the upward supportBlend only after the hand reaches the support.
     const axis=unit(sub(target,side.a.p));
     const pull=add(mul(axis,3.8),[0,3.2,0]);
     side.a.old=sub(side.a.old,mul(pull,dt*dt*supportBlend))
    }
    drive.rise={...plan,help:{index:plan.help.index,target,grasp}}
   }else drive.rise={...plan,help:null}
  }
  const leading=plan.leftLast?R:L;
  const delay=plan.lateral?.19:.135;
  const gather=smooth((t-.18)/1.10);
  const lift=smooth((t-.89)/1.83);
  const straight=seated?smooth((t-1.40)/1.42):smooth((t-1.26)/1.18);
  const blend=smooth(t/(plan.back?1.36:1.25));
  const release=smooth((.55-offset)/.30)*smooth(plan.planted/.12);
  plan.unload=(plan.unload||0)+(release-(plan.unload||0))*(1-Math.exp(-dt*12));
  const settle=smooth((t-(seated?2.69:2.36))/.49);
  const fold=1-straight;
  // Ground friction may leave the feet ahead of the planned stance.
  // Shift the upper body over the actual feet before straightening.
  const transfer=seated?smooth((t-.58)/1.58):smooth((t-1.15)/1.30);
  const handsFree=plan.unload;
  drive.phase=helper&&supportBlend>.08?(drive.rise.help.grasp?'assisted':'reachPlayer'):t<.62?'support':t<1.26?'gather':'rising';
  const power=clamp(drive.strength,.6,1.3)*clamp(t/.38,.05,1);
  for(let index=0;index<body.length;index++){
   const a=body[index],r=sub(a.r,stance);
   let y=r[1]+plan.floor,z=r[2],x=r[0];
   const first=a===leading.f||a===leading.toe||a===leading.k;
   const tuck=smooth((t-.18-(first?0:delay))/.94);
   const late=helper?!(a===helper.e||a===helper.w||a===helper.palm):
    !(a===leading.e||a===leading.w||a===leading.palm);
   const handsUp=smooth((t-(late?1.19:.95))/.98)*(late?handsFree:1);
   if(soles.includes(a)){
    y=a.floor-.012;
    if(seated)y+=.075*height*Math.sin(Math.PI*tuck)
   }else if(a===L.k||a===R.k){
    if(seated){
     y-=height*.08*fold;z+=height*(.25+.07*tuck)*fold
    }else{y-=height*.21*fold;z+=height*.32*Math.sqrt(fold)}
   }else if(a===L.e||a===R.e||a===L.w||a===R.w||a===L.palm||a===R.palm){
    const side=a===L.e||a===L.w||a===L.palm?L:R;
    x=(side.a.r[0]-stance[0])*1.34;
    const elbow=a===side.e;
    y=plan.floor+height*((elbow?.62:.06)*(1-handsUp)+(elbow?1.14:.81)*handsUp);
    z=height*(elbow?.42:.64)*(1-handsUp)+.08
   }else{
    const above=r[1]-height;
    if(seated){
     y-=height*.80*(1-lift)+above*.23*fold;
     z+=above*.59*fold-height*.30*(1-lift)
    }else{
    y-=(height*(.60-.05*gather)+above*.32)*fold;
    z+=(above*.72-height*.12)*fold}
   }
   const goal=mix(plan.start[index],[plan.x+c*x-s*z,y,plan.z+s*x+c*z],seated&&soles.includes(a)?tuck:blend);
   if(transfer>0){
    goal[0]+=(support[0]-plan.x)*transfer;
    goal[2]+=(support[2]-plan.z)*transfer
   }
   // Extend the arms progressively; do not yank a planted palm through
   // the floor while its shoulder moves ahead of the wrist.
   const palm=palms.includes(a);
   const isWrist=a===L.w||a===R.w;
   let anchor=null;
   if(palm||isWrist){
    anchor=brace[a===L.palm||a===L.w?0:1];
    // Move each wrist with its palm from behind the shoulder to the hip.
    if(plan.back){
     const shift=smooth((t-(late?.51:.21))/.64);
     anchor=mix(anchor,[plan.x+c*x,anchor[1],plan.z+s*x],shift)
    }
   }
   if(palm){
    const unload=smooth((t-.75)/.75);
    const contact=[anchor[0],a.floor-.035*(1-unload),anchor[2]];
    const normal=mix(contact,goal,handsUp);
    assist(a,helper?.palm===a?mix(normal,target,supportBlend):normal,dt,820-600*handsUp+360*(helper?.palm===a?supportBlend:0),45-23*handsUp,60*(1-settle),g)
   }else if(isWrist){
    const hand=a===L.w?L.palm:R.palm;
    if(helper?.w===a){
     const wrist=add(target,mul(unit(sub(helper.a.p,target)),len(sub(helper.palm.r,helper.w.r))));
     assist(a,mix(goal,wrist,supportBlend),dt,320*power,29,42*(1-settle),g*.78);
     continue
    }
    const support=add(anchor,[0,.13,0]);
    const load=clamp((hand.p[1]-hand.floor-.04)*4,0,1)*(1-handsUp);
    assist(a,mix(goal,support,load),dt,(230+310*load)*power,27,38*(1-settle),g*.78)
   }else if(soles.includes(a)){
    const load=power*(seated?.52+.48*smooth((t-.62)/.86):1);
    assist(a,goal,dt,420*load,32*Math.sqrt(load),38*load,0)
   }
   else{
    const gain=power*(motors.includes(a)?1-.22*settle:1-settle);
    const rising=lowerGroup.includes(a)&&t>.35;
    if(rising){
     const cap=height*(.48+.30*smooth((t-1.15)/.65));
     goal[1]=Math.min(goal[1],a.p[1]+cap*.085);
     const excess=(a.p[1]-a.old[1])/dt-cap;
     if(excess>0)a.old[1]+=excess*dt*(1-Math.exp(-dt*35))
    }
    assist(a,goal,dt,230*gain,(rising?26:22)*Math.sqrt(gain),32*gain,g*.78)
   }
  }
  if(t>(seated?3.18:2.85)){
   drive.rise=null;drive.clock=0;drive.cool=.65;
   drive.phase='recover';drive.gain=.85
  }
 }
 function startRise(center,hips,fromSeat=false){
  const across=sub(L.a.p,R.a.p);
  const yaw=Math.atan2(across[2],across[0])-Math.atan2(L.a.r[2]-R.a.r[2],L.a.r[0]-R.a.r[0]);
  const seated=fromSeat||dot(sub(center,hips),[-Math.sin(yaw),0,Math.cos(yaw)])>.27;
  const at=mix(hips,center,seated ? .43 : .26);
  const plants=sides.map(side=>{
   const palm=side.palm,shoulder=side.a.p;
   const out=side===L ? .10 : -.10;
   return [shoulder[0]+out*Math.cos(yaw),palm.floor-.055,shoulder[2]+out*Math.sin(yaw)]
  });
  // Keep the lower arm as the last brace when starting on one side.
  const lateral=Math.abs(across[1])>.38*len(across);
  const leftLast=lateral?across[1]<0:L.palm.p[1]<=R.palm.p[1];
  const back=seated&&chest.p[1]-hips[1]<.12;
  drive.rise={fromSit:fromSeat,seated,back,lateral,leftLast,plants,contact:0,wait:0,ready:false,start:body.map(a=>a.p.slice()),x:at[0],z:at[2],angle:yaw,floor:Math.max(L.f.radius,R.f.radius)};
  drive.clock=0
 }
