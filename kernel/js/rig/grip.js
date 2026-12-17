 // A frozen ear or tail must support its attachment when the rest of
 // the character falls. Limit the root's distance from the nearest pin.
 function strandPins(pull){
  const pins=[];
  for(const chain of chains){
   let reach=0;
   for(const b of chain.nodes.slice(1)){
    reach+=b.l;
    // A local pull can move the body once the flexible chain is taut.
    if(pull===b){pins.push({chain,reach,p:grip.p,pull:true});break}
    if(pose.fixed.has(b)){pins.push({chain,reach,p:pose.fixed.get(b)});break}
   }
  }
  return pins
 }
 function supportStrand({chain,reach,p},rot){
  const root=chain.nodes[0],base=chain.base;
  const axis=base&&sub(base.b.r,base.a.r);
  const anchor=base?add(base.a.p,applyR(swing(base.rotation,axis,sub(base.b.p,base.a.p)),sub(root.r,base.a.r))):local(rot,root.r);
  const delta=sub(p,anchor),gap=len(delta);
  if(gap<=reach)return;
  const shift=mul(delta,Math.min(.008,.72*(gap-reach))/gap);
  for(const q of base?[base.a,base.b]:[L.h,R.h])if(!pose.fixed.has(q))q.p=add(q.p,shift)
 }
 function alignStrand({chain}){
  const {nodes,bones}=chain;
  for(const b of nodes)if(pose.fixed.has(b))b.p=pose.fixed.get(b).slice();
  // Relax the free spans in both directions while retaining the pins.
  for(let pass=0;pass<20;pass++){
   for(let j=1;j<nodes.length;j++){
    const i=pass%2?nodes.length-j:j,a=nodes[i-1],b=nodes[i];
    const u=pose.fixed.has(a)?0:a.w,v=pose.fixed.has(b)?0:b.w;
    if(!u&&!v)continue;
    const d=sub(b.p,a.p),l=len(d);
    if(l<1e-9)continue;
    const shift=mul(d,(l-b.l)/(l*(u+v)));
    if(u)a.p=add(a.p,mul(shift,u));
    if(v)b.p=sub(b.p,mul(shift,v))
   }
  }
  for(const spec of bones){
   const {a,b}=spec;
   spec.rotation=swing(spec.rotation,b.delta,sub(b.p,a.p));
   if(pose.fixed.has(b))b.old=b.p.slice()
  }
 }
 function followGrip(handle,target,dt,speed){
  const gap=sub(target,handle.p),rate=1-Math.exp(-dt*65);
  const desired=mul(gap,Math.min(30,speed/(len(gap)||1)));
  handle.v=mix(handle.v,desired,rate);
  handle.p=add(handle.p,mul(handle.v,dt));
  handle.pull=[0,0,0]
 }
 // Let each newly captured hand gain speed independently. Small tracking
 // movements still use the full response rate inside the speed limit.
 function followHand(handle,target,dt,eye){
  handle.age=(handle.age||0)+dt;
  const t=Math.min(1,handle.age/.24);
  let speed=.48+1.62*t*t*(3-2*t);
  // Preserve the initial reach. Allow a sustained single-hand lead to
  // keep up with the viewer after the palm has been acquired.
  if(drive.adaptive&&drive.armTrial&&drive.enabled&&handle===grip&&!handle.pair){
   const pace=drive.footing?.pace;
   if(pace)speed+=clamp((handle.age-.24)*4,0,1)*clamp(Math.hypot(pace.vx,pace.vz)*(waist.r[1]-stance[1])-1.7,0,2)
  }
  followGrip(handle,gripGoal(handle.a,target,eye),dt,speed)
 }
 // Limit the total correction per physics step, independently for each hand.
 function constrainGrip(handle,cap,rate){
  const {a,p,pull}=handle;
  if(!a.inv)return;
  const request=mul(add(sub(p,a.p),pull),rate);
  const next=mul(request,Math.min(1,cap/(len(request)||1)));
  a.p=add(a.p,sub(next,pull));handle.pull=next
 }
 // Player head volume. Resolve hands, wrists and face against the
 // same sphere as the grip target, retaining tangential sliding.
 const handPoints=sides.flatMap(t=>[t.w,t.palm]);
 const cameraRadius=.25,contactsAtEye=[top,...handPoints];
 function outsideEye(point,p,eye){
  if(!eye||!contactsAtEye.includes(point))return p;
  const delta=sub(p,eye),d=len(delta),r=cameraRadius+point.radius;
  if(d>=r)return p;
  return add(eye,mul(d>1e-6?mul(delta,1/d):unit(sub(point.old,eye)),r))
 }
 // The spring needs a little preload at the stop to balance gravity
 // and the arm's tension. Only its target can pass inside the sphere.
 function gripGoal(q,p,eye){
  const target=outsideEye(q,p,eye);
  if(!eye||!contactsAtEye.includes(q))return target;
  const delta=sub(target,eye),gap=len(delta)-cameraRadius-q.radius;
  const inward=(q===top?.015:.026)*clamp(1-gap/.03,0,1);
  return sub(target,mul(unit(delta),inward))
 }
 function blockEye(next,paused){
  for(const q of contactsAtEye)if(paused||pose.fixed.has(q)){
   const delta=sub(next,q.p),r=cameraRadius+q.radius;
   if(dot(delta,delta)<r*r)next=add(q.p,mul(unit(delta),r))
  }
  return next
 }
 function eyeContact(eye){
  for(const q of contactsAtEye){
   if(pose.fixed.has(q))continue;
   const next=outsideEye(q,q.p,eye);
   if(next===q.p)continue;
   const step=sub(next,q.p),size=len(step);
   q.p=add(q.p,mul(step,Math.min(1,.009/(size||1))))
  }
 }
 // With only a wrist/ankle as support, gravity can swing the body but
 // cannot drive yaw about the vertical line through the joint. Measure
 // angular momentum before projections and remove only solver-added yaw.
 function yawMomentum(p){
  let L=0;
  for(const q of body)if(q.inv){
   L+=((q.old[2]-p[2])*(q.p[0]-q.old[0])-(q.old[0]-p[0])*(q.p[2]-q.old[2]))/q.inv
  }
  return L
 }
 function correctYaw(p,before,eye){
  if(eye&&contactsAtEye.some(q=>len(sub(q.p,eye))<=cameraRadius+q.radius+.001))return;
  let inertia=0;
  for(const q of body)if(q.inv){
   if(q.p[1]<=q.floor+.0001||q.old[1]<=q.floor+.0001)return;
   inertia+=((q.old[0]-p[0])*(q.p[0]-p[0])+(q.old[2]-p[2])*(q.p[2]-p[2]))/q.inv
  }
  if(inertia<1e-6)return;
  const angle=clamp((before-yawMomentum(p))/inertia,-.025,.025);
  const c=Math.cos(angle),s=Math.sin(angle);
  for(const q of body)if(q.inv){
   const x=q.p[0]-p[0],z=q.p[2]-p[2];
   q.p[0]=p[0]+x*c+z*s;q.p[2]=p[2]+z*c-x*s
  }
 }
