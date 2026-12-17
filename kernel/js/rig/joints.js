 function updateJoints(dt){
  // Ease live edits, especially tightening an already bent joint.
  const rate=1-Math.exp(-dt*10);
  for(const id in goal)motion[id]+=clamp((goal[id]-motion[id])*rate,-dt*1.65,dt*1.65);
  for(const name in partGoals){
   if(!partGoals[name])continue;
   for(const key of ['range','friction','stiffness']){
    const target=partGoals[name][key]??motion[key];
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
 // The upper bone transports its local hinge axis. A knee folds toward
 // the back of the thigh, an elbow toward the front of the upper arm.
 function hinge(t){
  const {a,b,c,l1,l2,isLeg,upper,u,fold}=t;
  if(!a.inv&&!b.inv&&!c.inv)return;
  const x=unit(sub(b.p,a.p)),y=unit(sub(c.p,b.p));
  const f=applyR(swing(upper.rotation,u,x),fold),side=cross(x,f);
  const sin=dot(y,f),cos=clamp(dot(x,y),-1,1);
  const alpha=Math.atan2(sin,cos);
  const bound=(isLeg?2.36:2.48)*t.range;
  // Project lateral and flexion errors on their own angular gradients.
  // The hip/shoulder contribution changes sign when a limb bends past 90°.
  const lateral=dot(side,y),limit=isLeg?.045:.11;
  if(Math.abs(lateral)>limit){
   const ratio=cos*l2/l1;
   const k=.52/Math.max(.05,c.inv+a.inv*ratio*ratio+b.inv*(1+ratio)**2);
   const shift=mul(side,clamp((lateral-clamp(lateral,-limit,limit))*l2*k,-.008,.008));
   a.p=sub(a.p,mul(shift,a.inv*ratio));
   b.p=add(b.p,mul(shift,b.inv*(1+ratio)));
   c.p=sub(c.p,mul(shift,c.inv))
  }
  const excess=alpha-clamp(alpha,-.018,bound);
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
