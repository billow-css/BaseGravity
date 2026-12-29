 // Ground-supported pose servo. Track the current stance, never a world-space spawn point.
 const action={clip:null,fade:0,gaze:true,response:true,viewer:null,focus:null,attention:0,
  yaw:0,pitch:0,tilt:0,idleHead:null,headKey:0,weights:[0,0,0,0],petTime:0,bow:0,petting:false,touch(point,pet=false){
   if(drive.enabled&&point)drive.touched=true;
   if(!drive.enabled||!action.response||!point)return;
   if(pet)action.petting=true;
   if(action.attention<.35){
    action.flare=.24;action.touchSide=dot(sub(point,chest.p),torso()[0])>=0?1:-1
   }
   action.focus=point.slice();action.attention=.95
  }};
 // Head gestures run on their own clock.
 function idleHead(dt,rest){
  if(!rest){action.idleHead=null;return null}
  let m=action.idleHead;
  if(!m||m.time>=m.span){
   m={time:-1.5-3*Math.random(),span:1.9+Math.random()*1.4,kind:Math.floor(Math.random()*4)};
   action.idleHead=m
  }
  m.time+=dt;
  return m.time>0?m:null
 }
 function look(dt,grab,carry,eye,busy){
  const a=action;
  if(grab&&!grab.arms)a.touch(grab.a.p);
  a.attention=Math.max(0,a.attention-dt);
  const contact=a.attention>0&&a.response;
  if(a.flare>0){
   a.flare=Math.max(0,a.flare-dt);
   if(contact&&!carry&&!grab&&!pose.fixed.size&&drive.phase==='stand'){
    const shoulder=a.touchSide>0?L.a:R.a;
    const nearHead=len(sub(a.focus,top.p))<top.radius*1.5;
    const amount=Math.sin(Math.PI*a.flare/.24)*dt*dt;
    if(nearHead)top.old[1]+=amount*1.85;
    else if(len(sub(a.focus,shoulder.p))<.43)shoulder.old[1]-=amount*4.8
   }
  }
  // A sustained head contact invites a nod. Consume the contact each tick
  // so releasing, switching actors or taking a grip cannot latch the gesture.
  const free=a.response&&!grab&&!pose.fixed.has(top)&&!pose.fixed.has(n)&&
   (carry?!carry.lowering:drive.phase==='stand'||drive.phase==='recover');
  a.petTime=free&&a.petting?Math.min(.72,a.petTime+dt):0;
  a.petting=false;
  const u=clamp((a.petTime-.14)/.58,0,1);
  a.bow=free?a.bow+(u*u*(3-2*u)-a.bow)*(1-Math.exp(-dt*(u?10:5))):0;
  if(a.bow<.0001&&!u)a.bow=0;
  const viewer=eye||a.viewer;
  const target=a.bow?(a.gaze||a.petTime?viewer:null):contact?a.focus:a.gaze?viewer:null;
  let yaw=0,pitch=0,tilt=0;
  const movable=!pose.fixed.has(top)&&!pose.fixed.has(n)&&
   ![grab?.a,grab?.pair?.a].some(q=>q===top||q===n);
  if(target&&movable){
   const base=torso(),delta=sub(target,top.p);
   const x=dot(delta,base[0]),y=dot(delta,base[1]),z=dot(delta,base[2]);
   const distance=Math.hypot(x,z);
   const weight=contact?clamp(a.attention*4,0,1):1;
   if(Math.hypot(distance,y)>.025&&(contact||z>=-.25*distance)){
    yaw=clamp(Math.atan2(x,Math.max(.06,z)),-1.08,1.08)*weight;
    pitch=clamp(Math.atan2(y,distance),-.59,.48)*weight;
    tilt=.17*yaw
   }
  }
  const rest=drive.adaptive&&movable&&!contact&&!a.bow&&!grab&&!carry&&!busy&&!drive.rise&&!drive.plan&&
   !a.clip?.playing&&!pose.fixed.size&&drive.phase==='stand';
  const m=idleHead(dt,rest);
  if(m){
   const wave=Math.sin(Math.PI*m.time/m.span)**2*(target?.72:1);
   if(m.kind<2)pitch+=(m.kind===0?.24:-.27)*wave;
   else tilt+=(m.kind===2?.2:-.2)*wave
  }
  if(a.bow){
   tilt*=1-a.bow;
   pitch+=(-.52-pitch)*a.bow;
   if(viewer&&!carry){
    const delta=sub(viewer,chest.p);delta[1]=0;
    const toward=mul(delta,1/Math.max(.45,len(delta)));
    const impulse=mul(toward,dt*dt*a.bow*3.5);
    for(const q of [chest,L.a,R.a])if(q.inv)q.old=sub(q.old,impulse)
   }
  }
  const gain=1-Math.exp(-dt*6);
  a.yaw+=(yaw*.65-a.yaw)*gain;
  const track=movable&&!drive.rise&&!a.clip?.playing&&
   ['stand','recover','step','follow'].includes(drive.phase);
  a.pitch+=((track?clamp(pitch*.82,-.5,.42):0)-a.pitch)*gain;
  a.tilt+=((track?clamp(tilt,-.22,.22):0)-a.tilt)*gain;
  if(!track||carry||a.bow||!drive.strength)return;
  // Retain the light tracking response while a hand is leading a stride.
  if(grab&&sides.some(l=>grab.a===l.w||grab.a===l.palm)){
   if(target&&Math.abs(a.pitch)>.005){
    const forward=torso()[2];
    const v=dot(sub(sub(top.p,top.old),sub(n.p,n.old)),forward)/dt;
    const push=clamp(-a.pitch*neckLength*96*.53/.82-6*v,-5,5)*dt*dt;
    top.old=sub(top.old,mul(forward,push))
   }
   return
  }
  const weight=clamp((Math.abs(a.pitch)+Math.abs(a.tilt))/.14,0,1);
  if(!weight)return;
  const rot=torso(),axis=unit(sub(top.p,n.p));
  const velocity=sub(sub(top.p,top.old),sub(n.p,n.old));
  function bend(direction,angle){
   const value=dot(axis,direction);
   const error=Math.sin(angle)-value*weight;
   const speed=dot(velocity,direction)/dt;
   const force=clamp(error*neckLength*640-speed*24*weight,-32,32);
   return mul(sub(direction,mul(axis,value)),force)
  }
  const push=add(bend(applyR(rot,neckForward),-a.pitch),bend(applyR(rot,neckSide),a.tilt));
  const impulse=mul(push,dt*dt*clamp(drive.strength,0,1)/(top.w+n.w));
  top.old=sub(top.old,mul(impulse,top.w));n.old=add(n.old,mul(impulse,n.w))
 }
