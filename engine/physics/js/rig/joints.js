 function updateJoints(dt){
  // Ease live edits, especially tightening an already bent joint.
  const rate=1-Math.exp(-dt*10);
  for(const id in goal)motion[id]+=clamp((goal[id]-motion[id])*rate,-dt*1.65,dt*1.65);
  for(const name in partGoals){
   if(!partGoals[name])continue;
   for(const key of ['range','freeRange','compliance','friction','stiffness']){
    const target=partGoals[name][key]??motion[key];
    parts[name][key]??=motion[key];
    parts[name][key]+=clamp((target-parts[name][key])*rate,-dt*1.65,dt*1.65)
   }
  }
  for(const l of elastic){
   const springScale=.012+2.4*jointProfile(l.part).stiffness**2;
   l.k=l.restK*(l.restK>.01?Math.min(1.65,.18+springScale):springScale)
  }
  for(const [i,l] of stops.entries()){
   const {l1,l2,angle}=l,t=limits[i];
   t.range=jointProfile(t.part).range;t.tipRange=jointProfile(t.endPart).range;
   l.l=Math.sqrt(l1*l1+l2*l2+2*l1*l2*Math.cos(angle*t.range))
  }
  // Damp extension speed across the joint. Equal and opposite impulses
  // preserve the centre of mass and don't slow free fall.
  function damping(f){return 1-Math.exp(-dt*(1.2+29*f**2+20*Math.max(0,2*f-1)**2))}
  const globalGain=damping(motion.friction);
  for(const {a,b,stop,part} of dampers){
   const gain=parts[part]?damping(parts[part].friction):globalGain;
   const x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const r=x*x+y*y+z*z;
   if(r<1e-12||!(a.inv+b.inv))continue;
   const extension=r-x*(b.old[0]-a.old[0])-y*(b.old[1]-a.old[1])-z*(b.old[2]-a.old[2]);
   // Cushion only closing motion over the final part of the flexion arc.
   let brake=gain;
   if(stop&&extension<0){
    const proximity=clamp(1-(Math.sqrt(r)-stop.l)/(.1*(stop.l1+stop.l2)),0,1);
    brake+=(1-gain)*.42*proximity*proximity
   }
   const q=brake*extension/(r*(a.inv+b.inv));
   const u=q*a.inv,v=q*b.inv;
   a.old[0]-=u*x;a.old[1]-=u*y;a.old[2]-=u*z;
   b.old[0]+=v*x;b.old[1]+=v*y;b.old[2]+=v*z
  }
 }
 // Standing, gait and recovery have their own arm motors and support
 // feedback. Do not drive the joint plane twice during those phases.
 function freeArms(){return !drive.enabled||(!drive.autoRise&&drive.phase==='fallen')}
 function armHandle({c,d}){
  if(!grip)return null;
  if(grip.a===c||grip.a===d)return grip;
  return grip.pair?.a===c||grip.pair?.a===d?grip.pair:null
 }
 // A hand moving across the elbow plane can turn the humerus. Sample
 // once before projection, so extra constraint sweeps cannot add torque.
 function swivelArms(rot,dt){
  const free=freeArms();
  if(!free&&!action.reach)return;
  for(const [index,t] of limits.entries()){
   const guide=action.reach?.[index];
   if(!free&&!guide)continue;
   const {a,b,c,d,upper,u,fold}=t;
   if(t.isLeg||grip?.rotation?.reference?.upper===upper||!a.inv&&!b.inv)continue;
   const handle=armHandle(t);
   const x=unit(sub(b.p,a.p)),prior=swing(upper.rotation,u,x);
   const f=applyR(prior,fold),side=cross(x,f);
   // Transport the authored bend plane onto the actual humerus. A nearly
   // straight arm contributes no pole and cannot request a half turn.
   const reach=guide?applyR(swing(axes,guide.x,x),guide.y):sub(handle?handle.p:c.p,b.p);
   const along=dot(reach,f),across=dot(reach,side);
   const arc=Math.hypot(along,across)/t.l2;
   // A straight elbow has no observable swivel. A backwards load alone
   // must not be reinterpreted as a half turn of the shoulder.
   if(arc<.13||!guide&&Math.abs(across)<-along)continue;
   // When pointing opposite the bind axis, the shortest swing has
   // no unique pole. Retain the transported frame through the crossing.
   if(dot(applyR(rot,u),x)<-.96)continue;
   const ref=applyR(swing(rot,u,x),fold);
   const roll=Math.atan2(-dot(ref,side),dot(ref,f));
   const limit=jointCalibration.upperRoll[1]*t.range;
   const error=Math.atan2(across,along);
   const goal=clamp(roll+error,-limit,limit);
   // A hand pulled to full reach leaves no elbow angle to steer.
   // Fade the moment arm with the actual shortening of the chain.
   const length=t.l1+t.l2+(handle?.a===d?t.tip.end.length:0);
   const slack=handle?clamp((length-len(sub(handle.p,a.p)))/(.09*t.l2),0,1):1;
   const gain=(guide?guide.gain:slack)*clamp((arc-.13)/.23,0,1)*(1-Math.exp(-dt*(handle?23:9)));
   const relax=bandReturn(Math.abs(roll),limit,jointProfile(t.part),dt);
   const delta=clamp((goal-roll)*gain-relax*Math.sign(roll),-dt*6,dt*6);
   upper.rotation=prior.map(v=>pose.rotate(v,x,delta))
  }
 }
 // The upper bone transports its local hinge axis. A knee folds toward
 // the back of the thigh, an elbow toward the front of the upper arm.
 function hinge(t,softDt=0){
  const {a,b,c,l1,l2,isLeg,upper,u,fold}=t;
  if(!a.inv&&!b.inv&&!c.inv)return;
  const x=unit(sub(b.p,a.p)),y=unit(sub(c.p,b.p));
  const f=applyR(swing(upper.rotation,u,x),fold),side=cross(x,f);
  const sin=dot(y,f),cos=clamp(dot(x,y),-1,1);
  const alpha=Math.atan2(sin,cos);
  const bound=(isLeg?jointCalibration.knee[1]:jointCalibration.elbow[1])*t.range;
  // Project lateral and flexion errors on their own angular gradients.
  // The hip/shoulder contribution changes sign when a limb bends past 90°.
  const lateral=dot(side,y),limit=isLeg?.045:.11;
  if(!softDt&&Math.abs(lateral)>limit){
   const ratio=cos*l2/l1;
   const k=.52/Math.max(.05,c.inv+a.inv*ratio*ratio+b.inv*(1+ratio)**2);
   const shift=mul(side,clamp((lateral-clamp(lateral,-limit,limit))*l2*k,-.008,.008));
   a.p=sub(a.p,mul(shift,a.inv*ratio));
   b.p=add(b.p,mul(shift,b.inv*(1+ratio)));
   c.p=sub(c.p,mul(shift,c.inv))
  }
  let excess=alpha-clamp(alpha,-.018,bound);
  if(softDt){
   const profile=jointProfile(t.part);
   if(alpha<=bound*profile.freeRange)return;
   const previous=dot(unit(sub(b.old,a.old)),unit(sub(c.old,b.old)));
   excess=bandReturn(alpha,bound,profile,softDt,alpha-Math.acos(clamp(previous,-1,1)))
  }
  if(!excess)return;
  const ga=mul(f,l2/l1),gc=unit(cross(side,y)),sum=add(ga,gc);
  const k=.52/Math.max(.05,a.inv*dot(ga,ga)+b.inv*dot(sum,sum)+c.inv);
  const correction=clamp(excess*l2*k,-.008,.008);
  a.p=sub(a.p,mul(ga,a.inv*correction));
  b.p=add(b.p,mul(sum,b.inv*correction));
  c.p=sub(c.p,mul(gc,c.inv*correction))
 }
 function ground(a,friction=.82){
  const floor=a.floor??a.radius;
  const depth=floor-a.p[1];
  if(depth<=0)return;
  if(a.traction!==null&&a.traction!==undefined){a.depthSum+=depth;friction=a.traction}
  a.p[1]=floor;
  // Only a rising support may lift the previous position. Lowering it
  // on an intermediate contact turns a later constraint into a bounce.
  if(a.old[1]<floor)a.old[1]=floor;
  const dx=a.p[0]-a.old[0],dz=a.p[2]-a.old[2],speed=Math.sqrt(dx*dx+dz*dz);
  const k=Math.min(1,depth*friction/(speed||1));
  a.p[0]-=dx*k;a.p[2]-=dz*k;
 }
