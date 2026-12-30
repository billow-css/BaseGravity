 function step(dt,g,drag,fingerDrag,carry,eye,palms,environment){
  extensions.sideFace=null;
  if(tracing)motionFrame=null;
  if(!drive.enabled||statue){stopPreview();action.reach=null}
  if(statue)resetRecovery();
  if(!drive.enabled||statue){action.idleHead=null;action.petting=false;action.pitch=action.tilt=action.bow=action.petTime=0}
  if(statue){drive.legs=null;drive.armSample=null;drive.footing=null;for(const q of soles)q.traction=null}
  if(statue)return rigidStep(dt,g,drag,eye,environment);
  if(pose.fixed.size)pose.hold();
  // Solver inverse mass is zero for pinned endpoints. Keep the original
  // weight for picking, unlocking and the material properties of the rig.
  for(const q of body)q.inv=pose.fixed.has(q)?0:q.w;
  const load=attachment(drag);
  const lead=load&&transmit(load,dt);
  if(drag?.faceLocal&&drag.a===top)drag=null;
  beginFooting(g,carry);
  if(drive.footing&&!drive.adaptive)drive.footing.pace=null;
  recoveryInput(dt,drag,fingerDrag);
  const probe=drive.enabled&&!carry&&environment?.probe;
  const regulating=drive.enabled&&g>0&&!carry&&!pose.fixed.size&&!action.clip?.playing&&
   (drag&&!drag.turning&&!drag.a.soft||drive.plan||drive.rise);
  if(regulating)for(const [q,v] of motorNodes){
   v[0]=q.old[0];v[1]=q.old[1];v[2]=q.old[2]
  }
  if(!motionSupport(g,carry)&&!useSupport(probe,dt,g,drag)){
   balance(dt,g,lead?load:drag,carry,eye);
   braceNearby(probe,dt,g,drag)
  }
  if(drive.legs&&(!drive.legTrial||!drive.footing||drive.rise||!['stand','recover','step','follow'].includes(drive.phase)))drive.legs=null;
  if(regulating&&drive.phase!=='air'&&drive.phase!=='fallen')limitMotors(dt);
  updateJoints(dt);
  if(drive.enabled){
   animation(dt,g,lead?load:drag,carry,palms);
   look(dt,drag,carry,eye,fingerDrag||palms?.size||drive.recovery?.busy);
  }
  const gesture=sideRest(dt,g,carry,drag||fingerDrag||palms?.size);
  const sideHand=gesture?sides[gesture.arm].palm:null;
  const support=carriedNeck(carry,drag);
  // A low hand trapped against the floor can prop up the entire pelvis.
  // Let it slide during a side roll and regain traction as the turn ends.
  const rolling=Math.min(1,Math.abs(carry?.view?.rollSpeed||0));
  const handFriction=.82-.70*rolling;
  for(const limb of limits)if(!limb.isLeg){
   const held=drag?.arms?.includes(limb)&&(!carry||carry.lying||len(sub(limb.d.p,drag.eye))<.67);
   const facing=held?drag.eye:palms?.has(limb)?eye:sideHand===limb.d?gesture.face:null;
   limb.tip.toEye=facing?unit(sub(facing,mid(limb.c.p,limb.d.p))):null
  }
  if(drag){
   if(drag.rotation)pose.prepare(drag,dt);
   // Interpolate sparse pointer events once per physics step. Limit the
   // drive speed even if the browser delivers a large pointer jump.
   if(grip?.a!==drag.a){
    grip={a:drag.a,p:drag.a.p.slice(),v:[0,0,0]};
    if(drag.a===top&&drag.lever){
     const tangent=cross(unit(sub(top.p,n.p)),drag.lever);
     // A grab close to the neck axis has little leverage. Normalizing
     // a tiny radius made a near-centre drag twist as hard as a cheek.
     grip.radius=Math.max(.65*top.radius,len(tangent));
     grip.tangent=mul(tangent,1/grip.radius);grip.initial=turn
    }
   }
   if(grip.rotation!==drag.rotation)grip.lastYaw=undefined;
   grip.rotation=drag.rotation;
   let target=drag.target;
   if(grip.tangent&&drag.offset){
    // Keep the existing cheek-drag compensation fixed while Z changes
    // the orientation. Recomputing it would translate the head as it turns.
    if(!drag.rotation){
     const travel=dot(drag.offset,grip.tangent);
     const maxTurn=neckLimits.turn*Math.PI/180*jointProfile('头颈').range;
     grip.turnTarget=clamp(grip.initial+travel/grip.radius,-maxTurn,maxTurn);
     grip.turnShift=grip.radius*Math.sin(turn-grip.initial)
    }
    target=sub(target,mul(grip.tangent,grip.turnShift||0))
   }
   // Two hits on one bone share the translational constraint. The
   // two surface patches can still shear independently.
   if(drag.pair&&!drag.arms&&drag.pair.a===drag.a){
    target=mid(target,drag.pair.target);grip.pair=null
   }else if(drag.pair){
    const {a,target}=drag.pair;
    if(grip.pair?.a!==a)grip.pair={a,p:a.p.slice(),v:[0,0,0]};
    if(drag.arms)followHand(grip.pair,target,dt,eye);
    else followGrip(grip.pair,gripGoal(a,target,eye),dt,4.1)
   }else grip.pair=null
   if(drag.arms)followHand(grip,target,dt,eye);
   else{
    const tracking=drive.enabled&&drive.armTrial&&drive.adaptive&&!drag.pair&&!drag.turning&&!drag.rotation&&
     !carry&&!pose.fixed.size&&!action.clip&&!palms?.size&&handPoints.includes(grip.a);
    followGrip(grip,gripGoal(grip.a,target,eye),dt,tracking?8:4.1)
   }
  }else grip=null;
  // Damping acts on local motion. A resting shoulder never brakes a free ankle.
  // At high damping brake relative motion of the linked endpoints.
  // Apply paired impulses, so uniform translation is unchanged.
  const visc=1-Math.exp(-dt*12*Math.max(0,2*motion.friction-1)**2);
  if(visc>0)for(const {a,b,c,d} of limits){
   for(const [x,y] of [[a,b],[b,c],[c,d]]){
    if(!x.inv&&!y.inv)continue;
    const k=visc/(x.inv+y.inv);
    for(let j=0;j<3;j++){
     const q=(x.p[j]-x.old[j]-y.p[j]+y.old[j])*k;
     x.old[j]+=x.inv*q;y.old[j]-=y.inv*q
    }
   }
  }
  // A held point provides an external reaction for high grip damping.
  // Once released it must not retard the centre of mass.
  const gripBrake=drag&&!drag.a.soft?Math.max(0,2*motion.friction-1)**2:0;
  const damping=drag ? .98*Math.exp(-dt*2*gripBrake) : Math.exp(-.14*dt);
  // Joint dampers see extension but not rotation around a lock. Dissipate
  // only the transverse velocity about the anchored segment; gravity and
  // movement along the radius remain unconstrained.
  let pivot=null;
  if(pose.fixed.size){
   let count=0,sum=[0,0,0];
   for(const [q,p] of pose.fixed)if(!q.soft){sum=add(sum,p);count++}
   if(count)pivot=mul(sum,1/count)
  }
  const suspension=pose.locks.size===1&&!drag&&!carry&&!palms?.size
   ?(pose.locks.has(top)?n.p:limits.find(({c,d})=>pose.fixed.has(c)&&pose.fixed.has(d))?.c.p):null;
  if(suspension)pivot=suspension;
  const swingLoss=pivot?1-Math.exp(-dt*(1.8+1.6*motion.friction)):0;
  for(let a of body){
   if(!a.inv)continue;
   const v=sub(a.p,a.old),speed=len(v);
   a.old=a.p.slice();
   // Dissipate slip locally in the ground contact patch.
   const slip=drive.footing&&soles.includes(a)?0:a.p[1]<(a.floor??a.radius)+.001?Math.min(.28,.0015/(speed||1)):0;
   const velocity=mul(v,Math.min(damping,dt*10/(speed||1)));
   if(pivot){
    const r=sub(a.p,pivot),radial=dot(r,velocity)/Math.max(1e-10,dot(r,r));
    for(let i=0;i<3;i++)velocity[i]-=swingLoss*(velocity[i]-r[i]*radial)
   }
   velocity[0]*=1-slip;velocity[2]*=1-slip;
   a.p=add(a.p,velocity);
   a.p[1]-=g*dt*dt
  }
  const trial=(drive.armTrial||drive.armSample)&&armTrial(dt,drag,carry,palms);
  if(drive.legs)driveLegs(dt);
  const contact=environment?.();
  const yawBefore=suspension&&!contact?yawMomentum(suspension):0;
  let rot=torso();
  swivelArms(rot,dt);
  // Sample the elastic band once, before the shared 12 hard projections.
  for(const t of limits){
   hinge(t,dt);
   solveTip(t,dt)
  }
  const pullPoint=drag?.pull&&drag.a.soft?drag.a:null;
  const pins=pose.fixed.size||pullPoint?strandPins(pullPoint):[];
  function interact(j){
   if(!trial&&drag&&!drag.a.soft){
    if(drag.arms){
     constrainGrip(grip,.0135,.23);
     if(drag.pair)constrainGrip(grip.pair,.0135,.23)
    }else constrainGrip(grip,drag.rotation?.055:.029,drag.rotation?.76:.32);
    if(drag.rotation)pose.steer(drag)
   }
   if(drag?.pair&&!drag.arms&&grip.pair&&!drag.pair.a.soft)constrainGrip(grip.pair,.029,.32);
   if(palms)for(const pin of palms.values())constrainGrip(pin,.017,.54);
   if(carry&&j%3===1)carry.solve();
  }
  function neckStep(j){
   if(j%3===2){spineStep(0,j===2?dt:0);rot=torso()}
   if(support)steadyNeck(rot,support,dt);
   constrainNeck(rot,j===0?dt:0);
  }
  function environmentStep(j){
   for(const pin of pins)supportStrand(pin,rot);
   if(contact&&j%3===2)contact();
   if(eye)eyeContact(eye);
  }
  if(project){
   const hooks=(drag||palms||carry?1:0)|(pins.length||contact||eye?2:0)|(pose.fixed.size?4:0);
   project(dt,motion.range,rolling?handFriction:.82,hooks,(j,stage)=>{
    if(stage===-1)rot=torso();
    else if(stage===0)interact(j);
    else if(stage===1)neckStep(j);
    else if(stage===2)environmentStep(j);
    else pose.hold()
   },!!drive.footing)
  }else for(let j=0;j<12;j++){
   if(j%3===0){
    rot=torso();
    for(const s of springs)solve(s);
   }
   interact(j);
   for(const stop of stops)solve(stop,true);
   if(j%2===0)collide();
   for(const limb of limits)hinge(limb);
   for(let link of links)solve(link);
   neckStep(j);
   for(const limb of limits){
    solveTip(limb);
    // Limit a single step's angular travel under a suddenly displaced grip.
    // Only brake differential motion, never an entire falling segment.
    const {c,d,tip}=limb;
    const diff=sub(sub(d.p,c.p),sub(d.old,c.old)),l=len(diff);
    const max=tip.end.length*dt*27;
    if(l>max&&(c.inv||d.inv)){
     const k=(l-max)/(l*(c.inv+d.inv));
     c.p=add(c.p,mul(diff,c.inv*k));d.p=sub(d.p,mul(diff,d.inv*k))
    }
   }
   environmentStep(j);
   for(const a of body)if(a.inv)ground(a,rolling&&handPoints.includes(a)?handFriction:.82);
   if(pose.fixed.size)pose.hold()
  }
  if(drive.footing)readFooting(dt);
  if(suspension&&!contact)correctYaw(suspension,yawBefore,eye);
  // Neck, environment and floor constraints run after the last joint
  // pass. Remove their residual overtravel before skinning or freezing.
  spineStep(5);
  const rootRotation=torso();
  orient(rootRotation,dt);
  orientPalms(dt);
  const grasping=drive.rise?.help?.grasp?sides[drive.rise.help.index].palm:null;
  if(sideHand||grasping||action.clip||action.fingers||hands.digits.some(f=>f.track||f.bend||f.splay)){
   for(const f of hands.digits){
    const rows=drive.enabled&&action.clip&&action.fade?action.fingers:null;
    const ref=hands.reference(f,rows,rows?action.fade*action.clip.weight:0);
    f.bend=sideHand===f.hand?sideCurl(gesture,f):grasping===f.hand?Math.max(.54,ref.bend):ref.bend;
    f.splay=grasping===f.hand?0:ref.fan;
    f.track=grasping!==f.hand&&ref.turns?ref:null
   }
   if(!action.clip)action.fingers=null
  }
  if(!drive.enabled&&extensions.hands)extensions.hands(dt,fingerDrag,drag);
  else{
   if(hands.digits.length)hands.idle(dt,drive,action.clip);
   hands.step(dt,g,motion,fingerDrag,true,drive.enabled?drag?.arms:null,parts)
  }
  secondary(dt,g,rootRotation,drag);
  for(const pin of pins)if(!pin.pull)alignStrand(pin);
 }
 function push(v){
  if(drive.enabled)drive.touched=true;
  wake();
  for(let a of P)if(a.w)a.old=sub(a.old,mul(v,clamp((a.p[1]-origin()[1])+.62,.15,1.3)/120))
 }
 function poseFingers(dt,drag){
  // Paused editing has no body ticks to interpolate per-hand settings.
  const overrides={};
  for(const key of ['左手指','右手指'])if(partGoals[key])overrides[key]={...goal,...partGoals[key]};
  hands.step(dt,0,goal,drag,false,null,overrides)
 }
 // Only dynamic values cross the worker boundary. Keep the original point
 // and segment identities used by picking, locks and skinning.
 function snapshot(){
  return {...(drive.enabled?{drive:{...drive},attention:{bow:action.bow,petTime:action.petTime,gaze:action.gaze,response:action.response,viewer:action.viewer,focus:action.focus,attention:action.attention,yaw:action.yaw,pitch:action.pitch,tilt:action.tilt,idleHead:action.idleHead,flare:action.flare,touchSide:action.touchSide}}:{}),turn,turnSpeed,goal:{...goal},motion:{...motion},
   partGoals:{...partGoals},parts:{...parts},chainSettings:chains.map(c=>[c.softness,c.damping,c.floorContact]),
   points:P.map(q=>[...q.p,...q.old,q.floor,q.slide]),
   frames:segments.map(s=>[...s.rotation.flat(),s.twist]),
   fingers:hands.digits.map(f=>[f.curl,f.spread,f.v,f.lateral,f.relax,
    f.play?{weight:f.play.weight,angles:f.play.angles.map(v=>v.slice())}:null])}
 }
 function restore(state){
  extensions.sideFace=null;
  motionFrame=null;leaders=null;
  resetRecovery();
  drive.legs=null;drive.legTrial=false;drive.coordinate=false;drive.adaptive=false;drive.footing=null;drive.predictSteps=false;for(const q of soles)q.traction=null;
  drive.armSample=null;drive.armTrial=false;drive.lead=null;drive.heading=null;drive.walk=null;
  Object.assign(drive,restoreDrive(state.drive)||{enabled:false,gain:0,phase:"off",arms:0,idle:0,plan:null,time:0,cool:0,rise:null,clock:0,autoRise:true});
  action.tilt=0;action.idleHead=null;
  if(state.attention)Object.assign(action,state.attention);
  if(state.parts){Object.assign(parts,state.parts);Object.assign(partGoals,state.partGoals)}
  if(state.chainSettings)chains.forEach((c,i)=>{
   const v=state.chainSettings[i];
   c.softness=Number.isFinite(v?.[0])?clamp(v[0],0,1):null;
   c.damping=Number.isFinite(v?.[1])?clamp(v[1],.2,2):null;
   c.floorContact=typeof v?.[2]==='boolean'?v[2]:null
  });
  turn=state.turn;turnSpeed=state.turnSpeed;grip=null;
  bands=null;Object.assign(goal,state.goal);Object.assign(motion,state.motion);
  state.points.forEach((v,i)=>{
   const q=P[i];q.p=v.slice(0,3);q.old=v.slice(3,6);q.floor=v[6];q.slide=v[7];
   // Strand masses are fitted at bind time. Their picking weight is not inverse mass.
   q.inv=q.mass>0?1/q.mass:q.w
  });
  state.frames.forEach((v,i)=>{
   const s=segments[i];s.rotation=[v.slice(0,3),v.slice(3,6),v.slice(6,9)];s.twist=v[9];s.toEye=null
  });
  state.fingers.forEach((v,i)=>{
   const f=hands.digits[i];[f.curl,f.spread,f.v,f.lateral,f.relax]=v;
   f.paused=f.track=null;f.play=v[5]?{weight:v[5].weight,angles:v[5].angles.map(x=>x.slice())}:null;
   hands.pose(f)
  })
 }
