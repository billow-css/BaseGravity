 // A one-shot reach on sitting, never a resting arm motor. Store only
 // per-hand timers so a worker handoff or a brief unload cannot restart it.
 const seatArms=limits.filter(l=>!l.isLeg);
 function settleHands(dt,g,drag,finger,palms){
  const p=drive.posture;
  if(!p||p.kind!=='sit'&&!p.descent)return;
  if(drive.rise||!drive.strength||drive.phase==='stand'||drive.phase==='fallen'){p.reach=null;return}
  const reach=p.reach;
  if(!reach)return;
  const hips=origin(),axis=sub(L.h.p,R.h.p);
  const yaw=p.descent?.yaw??p.sitting?.yaw??(Math.atan2(axis[2],axis[0])-Math.atan2(L.h.r[2]-R.h.r[2],L.h.r[0]-R.h.r[0]));
  const c=Math.cos(yaw),s=Math.sin(yaw),forward=[-s,0,c];
  for(let i=0;i<2;i++){
   if(reach[i]<0)continue;
   const side=sides[i],hand=side.palm;
   const grabbed=q=>q===side.a||q===side.e||q===side.w||q===hand;
   const length=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r));
   const ahead=dot(sub(hand.p,hips),forward);
   if(grabbed(drag?.a)||grabbed(drag?.pair?.a)||drag?.arms?.includes(seatArms[i])||palms?.has(seatArms[i])||
    finger?.digit?.hand===hand||finger?.palm&&hands.digits.some(f=>f.hand===hand&&finger.palm.weights.has(f))||
    ahead>.32*length||reach[i]>1.25){
    reach[i]=-1;continue
   }
   reach[i]+=dt;
   if(drive.phase!=='sit'&&!p.descent&&!p.grace)continue;
   const w=clamp(drive.strength,0,1)*clamp(reach[i]/.24,0,1)*clamp((1.25-reach[i])/.18,0,1);
   const sideX=side.a.r[0]-hip[0];
   const trailing=ahead<-.04;
   // Absorb the backward swing relative to the descending shoulders.
   // Stop applying any assistance to this hand once it reaches the front.
   const back=dot(sub(sub(hand.p,hand.old),sub(side.a.p,side.a.old)),forward);
   if(back<0){
    const brake=mul(forward,Math.max(back,-.026)*(1-Math.exp(-dt*32))*clamp(drive.strength,0,1));
    for(const q of [hand,side.w])q.old=add(q.old,brake)
   }
   const width=sideX+Math.sign(sideX)*(trailing?.18:.045);
   const z=.43*length;
   const goal=add(hips,[c*width-s*z,(trailing?.52:.21)*length,s*width+c*z]);
   assist(hand,goal,dt,(trailing?265:155)*w,20*w,(trailing?49:24)*w,g*w);
   assist(side.w,mix(goal,side.a.p,.16),dt,(trailing?185:110)*w,17*w,(trailing?32:17)*w,g*.85*w)
  }
  if(reach[0]<0&&reach[1]<0)p.reach=null
 }
 // A deliberate downward waist pull can leave standing support before
 // the pelvis actually lands. Bridge this gap without faking a contact.
 function lowerToSeat(p,dt,g,drag,hips,yaw,height,up,supported){
  const pulling=drag?.target&&!drag.pair&&!drag.turning&&
   (lowerGroup.includes(drag.a)||drag.a===top||drag.a===n||drag.a===chest);
  let at=p.descent;
  const level=L.h.floor;
  const wanted=pulling?drag.target[1]-(drag.a.r[1]-hip[1]):hips[1];
  if(!drive.strength||p.kind==='sit'||drive.rise||up<-.3||drag&&!pulling||
     pulling&&wanted>hips[1]+.12*height&&(!at||wanted>at.low+.07*height)){
   p.descent=null;return false
  }
  if(!at){
   if(p.seatBlocked||!pulling||!['stand','kneel'].includes(p.kind)||up<.56||
     !supported&&!p.loads.some(v=>v>.1)&&!soles.some(q=>q.p[1]<q.floor+.1)||hips[1]<level+.09*height)return false;
   const kneeling=p.kind==='kneel';
   const back=dot(sub(drag.target,drag.a.p),[-Math.sin(yaw),0,Math.cos(yaw)]);
   if(wanted>level+height*(kneeling?.31:.48)||back>.27*height)return false;
   at={base:hips.slice(),yaw,age:0,kneeling,release:0,low:wanted,from:sittingNodes.map(q=>q.p.slice())};
   p.descent=at;p.placing=false
  }
  at.age+=dt;
  if(!pulling)at.release+=dt;
  else at.low=Math.min(at.low??wanted,wanted);
  const h=height;
  // A low stationary grip is not an obstruction. Time out a blocked
  // landing after release, or abandon a grip carried away from the seat.
  if(at.release>1.48||len(sub(hips,at.base))>h*1.05||
     pulling&&Math.hypot(drag.target[0]-drag.a.p[0],drag.target[2]-drag.a.p[2])>.48*h||
    at.age<.055&&!pulling){
   p.seatBlocked=!!drag;p.descent=null;return false
  }
  if(at.age<.055)return false;
  p.press=null;
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  const mixIn=clamp((at.age-.055)/.24,0,1);
  const gain=mixIn*clamp(drive.strength,.25,1);
  const t=clamp((at.age-.055)/.57,0,1);
  const blend=t*t*(3-2*t);
  if(!p.placing&&t>.32&&(!pulling||wanted<level+.065*h)){
   p.placing=true;p.reach=[0,0]
  }
  // While suspended, keep the forearms clear of the landing area.
  // This is part of the descent only; the final reach releases each hand.
  if(!p.placing){
   const front=[-s,0,c];
   for(const side of sides){
    const offset=dot(sub(side.palm.p,hips),front);
    const speed=dot(sub(sub(side.palm.p,side.palm.old),sub(side.a.p,side.a.old)),front)/dt;
    const push=clamp(140*(.14-offset)-17*speed,0,19)*gain*clamp(t*4,0,1);
    for(const q of [side.w,side.palm])q.old=sub(q.old,mul(front,push*dt*dt))
   }
  }
  const floor=level-.015;
  const aimY=Math.max(floor,pulling?wanted:floor);
  // Avoid a discontinuity when the pointer releases above the floor.
  const lastY=at.level??aimY;
  at.level=lastY+clamp(aimY-lastY,-dt*1.65*h,dt*1.65*h);
  const y=Math.min(hips[1],at.base[1]+(at.level-at.base[1])*blend);
  const pivot=at.kneeling?-.38*h:-.18*h;
  const point=(x,y,z)=>[at.base[0]+c*x-s*z,y,at.base[2]+s*x+c*z];
  // Keep the final support below the grip instead of stretching it
  // against a fixed rearward offset until the first contact.
  const align=pulling?dot(sub(drag.target,at.base),[-s,0,c])-(drag.a.r[2]-hip[2]):at.align??pivot;
  at.align=(at.align??pivot)+clamp(clamp(align,pivot,.08*h)-(at.align??pivot),-dt*h,dt*h);
  const z=(pivot+(at.align-pivot)*blend)*blend;
  drive.phase='settling';drive.clock=0;drive.gain=0;drive.arms=0;
  drive.plan=null;drive.heading=null;drive.lead=null;
  at.targets=[];
  at.weight=gain;
  for(const q of sitTorso){
   if(q===drag?.a){at.targets.push(null);continue}
   const r=sub(q.r,hip);
   const target=point(r[0],y+r[1],z+r[2]+r[1]*.055);
   at.targets.push(target);
   assist(q,target,dt,335*gain,29*gain,36*gain,g*.85*gain)
  }
  for(const side of sides){
   const {k,f,toe}=side;
   const x=side.h.r[0]-hip[0],sign=x>=0?1:-1;
   const thigh=len(sub(k.r,side.h.r)),shin=len(sub(f.r,k.r));
   const open=Math.sin(Math.PI*blend);
   const kneeY=level+.105*h+.24*h*open;
   const target=point(x+sign*.035*h,kneeY,z+.97*thigh);
   f.traction=Math.min(f.traction,.05);toe.traction=Math.min(toe.traction,.05);k.traction=.06;
   const heel=point(x+sign*.065*h,f.floor+(.065*(1-blend)+.11*open)*h,z+.964*(thigh+shin));
   const toeTarget=add(heel,[-s*.065,h*.15,c*.065]);
   const start=at.targets.length;
   const unfold=clamp((at.age-.04)/.55,0,1);
   for(const goal of [target,heel,toeTarget]){
    const from=at.from[at.targets.length];
    const path=mix(from,goal,unfold);
    if(at.kneeling){
     const swing=Math.sin(Math.PI*unfold);
     path[0]+=c*sign*h*.31*swing;
     path[2]+=s*sign*h*.31*swing
    }
    at.targets.push(path)
   }
   assist(k,at.targets[start],dt,345*gain,29*gain,32*gain,g*gain);
   assist(f,at.targets[start+1],dt,250*gain,25*gain,27*gain,g*gain);
   assist(toe,at.targets[start+2],dt,150*gain,19*gain,18*gain,g*gain)
  }
  return true
 }
 // Spread the guide over early iterations; joints and contacts finish the step.
 const sitTorso=[...trunk,top];
 const sittingNodes=[...sitTorso,L.k,L.f,L.toe,R.k,R.f,R.toe];
 function guideSeat(at){
  for(let i=0;i<sittingNodes.length;i++){
   const q=sittingNodes[i],target=at.targets[i];
   if(!target||!q.inv)continue;
   const diff=sub(target,q.p);
   const shift=mul(diff,at.weight*Math.min(.13,.006/(len(diff)||1)));
   q.p=add(q.p,shift);
   q.old=add(q.old,mul(shift,.84))
  }
 }
 // Dissipate only the released, low arm's motion relative to its shoulder.
 // No target position or collision impulse is applied to the hand.
 function restArmDrag(dt,drag,finger,palms){
  for(let i=0;i<2;i++){
   const {a,e,w,palm}=sides[i];
   if(drag?.arms?.includes(seatArms[i])||palms?.has(seatArms[i])||finger||
    [a,e,w,palm].some(q=>q===drag?.a||q===drag?.pair?.a))continue;
   let low=clamp(1-(palm.p[1]-palm.floor)/.19,0,1);
   if(!low)continue;
   let near=0;
   for(const chain of chains)if(chain.kind==='尾巴'){
    for(const b of chain.nodes){
     const gap=Math.min(len(sub(palm.p,b.p))-palm.radius,len(sub(w.p,b.p))-w.radius)-b.radius;
     near=Math.max(near,clamp(1-gap/.12,0,1))
    }
   }
   low*=near;
   if(!low)continue;
   const shoulder=sub(a.p,a.old);
   for(const q of [e,w,palm]){
    const v=sub(sub(q.p,q.old),shoulder);
    q.old=add(q.old,mul(v,1-Math.exp(-dt*low*(q===e?13:21))))
   }
  }
 }
 // Blend from guided motion into loaded contacts. Only dissipate velocity;
 // leave positions, the user's grip and the final joint solve untouched.
 function seatLanding(p,dt,drag){
  if(!p.landing)return;
  p.landing=Math.max(0,p.landing-dt);
  if(drive.rise||drag&&(!sitTorso.includes(drag.a)||drag.pair||drag.turning||!drag.target||
    drag.target[1]>drag.a.p[1]+.08)){p.landing=0;return}
  const weight=clamp(p.landing/.21,0,1);
  for(const q of sittingNodes){
   if(q===drag?.a||!q.inv)continue;
   const delta=sub(q.p,q.old);
   const decay=Math.min(Math.exp(-dt*22*weight),(.23+2*(1-weight))*dt/(len(delta)||1));
   q.old=sub(q.p,mul(delta,decay))
  }
 }
 // Ground sitting: the load can shift from hip to hip without moving the
 // entire reference frame. Do not derive facing from the free shoulders.
 function steadySeat(p,dt,g,drag,hips,anchor,yaw){
  const gain=clamp(drive.strength,.25,1)*clamp((drive.floorGrip??.82)/.82,0,1);
  const moved=drag&&[drag,drag.pair].some(grip=>grip?.target&&(trunk.includes(grip.a)||grip.a===top)&&
   (grip.turning||grip.target[1]>grip.a.p[1]+.06||Math.hypot(grip.target[0]-grip.a.p[0],grip.target[2]-grip.a.p[2])>.08));
  if(!gain||moved){p.sitting=null;return yaw}
  let at=p.sitting;
  if(!at||Math.hypot(hips[0]-at.base[0],hips[2]-at.base[2])>.095){
   const axis=sub(L.h.p,R.h.p),rest=sub(L.h.r,R.h.r);
   const angle=len(axis)>.04?Math.atan2(axis[2],axis[0])-Math.atan2(rest[2],rest[0]):yaw;
   at={base:hips.slice(),yaw:angle,legs:[null,null],air:[0,0],age:0};
   p.sitting=at
  }
  at.age+=dt;
  const blend=Math.min(1,at.age/.26)*gain;
  for(const j of [0,2])anchor[j]+=(at.base[j]-anchor[j])*blend;
  // Resist slow horizontal creep from ground contacts without lifting the hips.
  if(!drag&&hips[1]<L.h.floor+.028){
   const diff=sub(at.base,hips);diff[1]=0;
   const shift=mul(diff,blend*Math.min(.067,.00065/(len(diff)||1)));
   // Translate both time samples: the contact correction adds no momentum.
   for(const q of lowerGroup){
    q.p=add(q.p,shift);q.old=add(q.old,shift)
   }
  }
  for(let i=0;i<2;i++){
   const side=sides[i],k=side.k,f=side.f,toe=side.toe;
   const held=q=>q===k||q===f||q===toe;
   if(held(drag?.a)||held(drag?.pair?.a)){
    at.legs[i]=null;at.air[i]=0;continue
   }
   const length=len(sub(k.r,side.h.r))+len(sub(f.r,k.r));
   const sign=(L.h.r[0]>=R.h.r[0]?1:-1)*(i===0?1:-1);
   let leg=at.legs[i];
   if(!leg){
    if(f.p[1]>f.floor+.045&&toe.p[1]>toe.floor+.035&&k.p[1]>k.floor+.035){
     at.air[i]+=dt;
     if(at.air[i]<.20)continue
    }
    at.air[i]=0;
    leg=seatTarget(side,at,length,sign);
    at.legs[i]=leg
   }
   if(!leg.gather&&(len(sub(f.p,leg.f))>.14||len(sub(k.p,leg.k))>.18)){at.legs[i]=null;continue}
   leg.age+=dt;
   const weight=Math.min(1,leg.age/.35)*blend;
   if(leg.gather){
    const error=len(sub(f.p,leg.f));
    if(error<.045&&len(sub(k.p,leg.k))<.09)leg.gather=false;
    else if(leg.age>1.65){
     // A blocked leg must not keep pulling against a contact.
     leg.gather=false;leg.k=k.p.slice();leg.f=f.p.slice();leg.toe=sub(toe.p,f.p)
    }else{
     const lift=clamp((error-.012)*.52,0,leg.clear)*clamp((1.48-leg.age)*3,0,1);
     const goal=add(leg.f,[0,lift,0]);
     const tuck=clamp((leg.k[1]-k.p[1])*.54,0,.06);
     const heel=mix(goal,side.h.p,tuck/length);
     assist(f,heel,dt,220*weight,24*weight,14*weight,g*weight);
     assist(k,add(leg.k,[0,lift,0]),dt,235*weight,25*weight,15*weight,g*weight);
     assist(toe,add(heel,leg.toe),dt,170*weight,20*weight,12*weight,g*weight);
     continue
    }
   }
   const goal=seatIdle(p,side,leg,i,length,at,sign);
   const release=goal.unload||0;
   // A planted foot resists small disturbances, but slides under load.
   // Yield in the direction of the applied impulse, then keep the new pose.
   const ankleSpeed=len(sub(f.p,f.old))/dt,kneeSpeed=len(sub(k.p,k.old))/dt;
   const effort=Math.max(ankleSpeed,kneeSpeed);
   if(goal!==leg)leg.relax=.28;
   else leg.relax=Math.max(0,(leg.relax||0)-dt);
   const free=leg.age>.68&&!leg.relax;
   const shift=sub(f.p,leg.f);
   const slipping=free&&(effort>.052||Math.hypot(shift[0],shift[2])>.024);
   const wasSliding=leg.slide>0;
   if(slipping)leg.slide=.20;
   else leg.slide=Math.max(0,(leg.slide||0)-dt);
   if(wasSliding&&!leg.slide){
    const next=seatTarget(side,at,length,sign);
    if(next.gather){at.legs[i]=next;continue}
   }
   if(free&&leg.slide){
    const rate=1-Math.exp(-dt*36);
    leg.f=mix(leg.f,f.p,rate);
    leg.k=mix(leg.k,k.p,rate);
    leg.toe=mix(leg.toe,sub(toe.p,f.p),rate);
    f.traction*=.32;toe.traction*=.32;
    assist(k,k.p,dt,0,15*weight,10*weight,g*.87*weight);
    assist(f,f.p,dt,0,13*weight,8*weight,0);
    assist(toe,toe.p,dt,0,12*weight,6*weight,g*.62*weight)
   }else{
    assist(k,goal.k,dt,570*weight,42*weight,24*weight,g*.85*weight);
    assist(f,goal.f,dt,(660-400*release)*weight,42*weight,(20-12*release)*weight,g*release*weight);
    assist(toe,add(f.p,goal.toe),dt,290*weight,28*weight,8*weight,g*.65*weight)
   }
  }
  return yaw+Math.atan2(Math.sin(at.yaw-yaw),Math.cos(at.yaw-yaw))*blend
 }
 // Only correct excessive reaches. Leave compact folded legs and
 // ordinary asymmetry alone. Capture once, never chase a moving pelvis.
 function seatTarget(side,at,length,sign){
  const {h,k,f,toe}=side;
  const leg={k:k.p.slice(),f:f.p.slice(),toe:sub(toe.p,f.p),age:0,gather:false};
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  const front=[-s,0,c],out=[c*sign,0,s*sign];
  const reach=sub(f.p,h.p),thigh=sub(k.p,h.p);
  const z=dot(reach,front),x=dot(reach,out);
  const long=len(reach)>.71*length;
  const high=f.p[1]-f.floor>.15*length&&k.p[1]>k.floor+.06;
  const crossed=x<-.24*length||dot(thigh,out)<-.19*length;
  const other=side===L?R:L;
  const separation=dot(sub(f.p,other.f.p),out)-len(sub(h.r,other.h.r));
  const split=separation>.52*length&&x>.17*length&&len(sub(other.f.p,other.h.p))>.71*length;
  const wide=split||x>.36*length||dot(thigh,out)>.25*length||z<-.16*length;
  if(high||long&&(crossed||wide)){
   const off=clamp(x/length,.065,.135);
   const dir=unit(add(front,mul(out,off)));
   const l1=len(sub(k.r,h.r)),l2=length-l1;
   const height=Math.min(length*.145,l1*.55,l2*.55);
   const run=Math.sqrt(l1*l1-height*height);
   const drop=clamp(h.p[1]+height-f.floor,0,l2*.9);
   leg.k=add(h.p,mul(dir,run));leg.k[1]+=height;
   leg.f=add(h.p,mul(dir,run+Math.sqrt(l2*l2-drop*drop)));leg.f[1]=f.floor;
   leg.toe=mul(unit(add([0,1,0],mul(dir,.38))),len(leg.toe));
   leg.gather=true;
   leg.clear=crossed?.11:.05
  }else{
   const bend=clamp((z/length-.91)/.075,0,1);
   leg.k[1]+=Math.max(0,k.floor+.135*length-leg.k[1])*bend;
   leg.f=sub(leg.f,mul(reach,Math.max(0,1-.963*length/(len(reach)||1))*bend));
   leg.f[1]=f.p[1]
  }
  return leg
 }
 // Offset one leg for a single gesture. The rest targets stay immutable.
 function seatIdle(p,side,leg,i,length,at,sign){
  const a=p.gesture;
  if(leg.slide||!a||a.kind!=='sit'||a.variant<.55||a.time<=0||a.time>=a.duration||
   (a.side>0?0:1)!==i||leg.age<.75||p.busy)return leg;
  const dir=sub(leg.f,side.h.p);dir[1]=0;
  if(len(dir)<.68*length||leg.f[1]>side.f.floor+.05)return leg;
  const w=Math.sin(Math.PI*a.time/a.duration)**2*clamp(drive.strength,0,1);
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  if(a.variant<.78){
   const sideways=[c*sign,0,s*sign];
   const toe=mul(unit(add(leg.toe,mul(sideways,len(leg.toe)*.45*w))),len(leg.toe));
   return {k:leg.k,f:leg.f,toe}
  }
  // A heel against the ground must never become a second driving foot.
  // Establish the start at rest. Abort on slip, unloading or a late join.
  if(!a.start){
   if(a.time>.06||at.age<1||at.legs.some(l=>!l||l.gather)||side.f.p[1]>side.f.floor+.025)return leg;
   a.start=origin();a.heel=side.f.p.slice();a.knee=side.k.p.slice()
  }
  const hips=origin();
  if(Math.hypot(hips[0]-a.start[0],hips[2]-a.start[2])>.012||
   Math.abs(hips[1]-a.start[1])>.015||at.age<.5)a.cancelled=true;
  if(a.cancelled)return leg;
  const l1=len(sub(side.k.r,side.h.r)),l2=length-l1;
  const up=a.knee[1]-side.h.p[1],down=a.knee[1]-a.heel[1];
  if(up<-.01||up>.62*l1||down>.68*l2)return leg;
  const lift=.065*length*w,unload=.018*length*Math.sqrt(w);
  const shorten=(l,h,dy)=>Math.sqrt(Math.max(0,l*l-h*h))-Math.sqrt(Math.max(0,l*l-(h+dy)**2));
  const thigh=shorten(l1,up,lift),shin=shorten(l2,down,lift-unload);
  const axis=unit(dir);
  const f=sub(leg.f,mul(axis,thigh+shin));f[1]+=unload;
  const k=sub(leg.k,mul(axis,thigh));k[1]+=lift;
  return {k,f,toe:leg.toe,unload:Math.min(1,Math.sqrt(w)*3)}
 }

 // Keep the supporting legs loaded between standing and a deliberate sit.
 // The held point remains free; real loss of support still allows a fall.
 function pressSupport(p,dt,g,drag,hips,h,up,supported,yaw){
  const a=drag?.a,stanceFloor=(L.f.floor+R.f.floor)*.5-stance[1];
  const press=drag?.target&&!drag.turning&&!drag.pair&&(lowerGroup.includes(a)||a===top||a===n||a===chest);
  let at=p.press;
  const depth=press?a.r[1]+stanceFloor-drag.target[1]:0;
  if(p.kind!=='stand'||!drive.strength||up<.42||drag&&!press||
     !supported&&!soles.some(q=>q.p[1]<q.floor+.08)||press&&depth<-.04){
   p.press=null;return false
  }
  if(!at){
   if(p.descent||!press||depth<.14*h||up<.65||hips[1]<.65*h||Math.hypot(a.p[0]-drag.target[0],a.p[2]-drag.target[2])>.23*h)return false;
   at={base:hips.slice(),yaw,drop:0};p.press=at
  }
  if(len(sub(hips,at.base))>.64*h||press&&Math.hypot(a.p[0]-drag.target[0],a.p[2]-drag.target[2])>.34*h){p.press=null;return false}
  const wanted=clamp(depth,0,.46*h);
  at.drop+=clamp(wanted-at.drop,-1.25*h*dt,1.75*h*dt);
  if(at.drop<.002){p.press=null;return false}
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  const mixIn=clamp(at.drop/(.1*h),0,1)*clamp(drive.strength,0,1);
  drive.phase='recover';drive.plan=null;drive.arms=0;drive.clock=0;
  const y=stanceFloor+hip[1]-at.drop*.9;
  for(const q of sitTorso){
   if(q===a)continue;
   const r=sub(q.r,hip),z=r[2]-at.drop*(lower.includes(q)?.38:.12);
   const goal=[at.base[0]+c*r[0]-s*z,y+r[1],at.base[2]+s*r[0]+c*z];
   assist(q,goal,dt,430*mixIn,32*mixIn,42*mixIn,g*mixIn)
  }
  for(const {k,f} of sides){
   const bend=Math.sqrt(at.drop*h)*.46;
   const goal=add(f.p,[-s*bend,(k.r[1]-f.r[1])-at.drop*.45,c*bend]);
   assist(k,goal,dt,355*mixIn,25*mixIn,35*mixIn,g*mixIn)
  }
  return true
 }
 function finishSeat(descent,dt,drag){
  // Capture actual guided displacement, not the correction accumulated
  // against a held waist and the ground by the early projections.
  if(descent?.targets){
   const w=clamp((descent.age-.35)/.24,0,1);
   for(const q of sittingNodes)if(q!==drag?.a&&q.inv){
    const v=sub(q.p,q.old);
    const cap=dt*(.32+1.6*(1-w));
    if(len(v)>cap)q.old=sub(q.p,mul(v,cap/len(v)))
   }
  }
 }
