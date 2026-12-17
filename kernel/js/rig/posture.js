 // E5. Persist measured loads and timing on the actor, never point references.
 const lowNodes=[L.h,R.h,pelvis,L.k,R.k];
 function clearPosture(){
  if(drive.posture)for(const q of lowNodes)q.traction=null;
  drive.posture=null
 }
 function readContacts(dt){
  const p=drive.posture;
  for(let i=0;i<lowNodes.length;i++){
   const q=lowNodes[i];
   const load=q.inv&&q.p[1]<=q.floor+.015?q.depthSum/(dt*dt*q.inv):0;
   p.loads[i]=Math.max(load,p.loads[i]*Math.exp(-dt*30))
  }
 }
 function beginPosture(drag){
  if(!drive.recovery){
   if(drive.posture)clearPosture();
   return
  }
  if(!drive.posture)drive.posture={kind:'stand',candidate:'',age:0,idle:0,delay:0,loads:[0,0,0,0,0]};
  const p=drive.posture;
  for(const q of lowNodes){q.traction=.82;q.depthSum=0}
  if(!drag)p.seatBlocked=false;
  p.busy=drive.recovery.busy;
  if(p.busy){p.gesture=null;p.idle=0}
 }
 function matchPosture(p,kind,dt,stable,height){
  if(p.candidate!==kind){p.candidate=kind;p.age=0}
  p.age=stable?p.age+dt:0;
  if(!kind||kind===p.kind||p.age<.16)return;
  if(!p.placing||kind!=='sit')p.reach=kind==='sit'?[0,0]:null;
  p.placing=false;
  p.kind=kind;p.idle=0;p.height=height;
  if(kind!=='lying')clearBackoff()
  p.delay=kind==='kneel'?30+60*Math.random():kind==='sit'?60+60*Math.random():0
 }
 function lowSupport(dt,g,drag,center,yaw,supported){
  const p=drive.posture,hips=origin(),height=hip[1]-stance[1];
  const y=(hips[1]-center[1])/height;
  const up=(mid(L.a.p,R.a.p)[1]-hips[1])/span;
  const speed=len(sub(hips,mid(L.h.old,R.h.old)))/dt;
  const stable=speed<.47&&len(sub(waist.p,waist.old))<dt*.58;
  const landing=p.descent&&hips[1]<L.h.floor+.018&&up>.65&&speed<.52&&p.loads.slice(0,3).some(v=>v>.015);
  if(landing){
   p.descent=null;p.press=null;p.grace=.26;p.seatBlocked=!!drag;p.landing=.28
  }
  else if(lowerToSeat(p,dt,g,drag,hips,yaw,height,up,supported))return true;
  seatLanding(p,dt,drag);
  if(pressSupport(p,dt,g,drag,hips,height,up,supported,yaw))return true;
  if(!p.descent&&p.placing&&(!p.grace||hips[1]>L.h.floor+.08)){p.placing=false;p.reach=null}
  if(y>.84&&up>.65){
   p.grace=0;
   p.sitting=null;
   matchPosture(p,'stand',dt,supported&&stable,hips[1]);
   return false
  }
  const points=[];
  for(let i=0;i<4;i++)if(drive.footing.loads[i]>0&&soles[i].p[1]<=soles[i].floor+.014)points.push(soles[i].p);
  let seated=false,knees=0;
  for(let i=0;i<lowNodes.length;i++){
   const q=lowNodes[i];
   const recent=p.kind===(i<3?'sit':'kneel');
   if(q.p[1]>q.floor+(recent?.026:.016)||p.loads[i]<(recent?.015:.15))continue;
   points.push(q.p);
   if(i<3)seated=true;
   else knees++
  }
  // Once loaded, brief pelvis unloading by a resting palm is not a fall.
  if(seated)p.grace=.26;
  else if(p.grace>0){
   p.grace=Math.max(0,p.grace-dt);
   const unloading=p.kind==='kneel'?.9:1.25;
   if(up>.55&&hips[1]<L.h.floor+.045&&speed<unloading&&(!drag?.target||drag.target[1]<=drag.a.p[1]+.04)){
    seated=true;points.push(hips)
   }
  }
  // A planted hip can have zero residual penetration after a solver pass.
  // Require proximity and an upright trunk; never acquire a seat this way.
  if(!seated&&p.kind==='sit'&&up>.6&&speed<.65&&
    (L.h.p[1]<L.h.floor+.009||R.h.p[1]<R.h.floor+.009)){
   seated=true;points.push(hips)
  }
  const gap=points.length?len(supportGap(points,hips[0],hips[2])):Infinity;
  let kind='';
  if(up>.55&&gap<height*.48){
   if(seated)kind='sit';
   else if(knees&&hips[1]<height*.83)kind='kneel';
  }else if(lying())kind='lying';
  matchPosture(p,kind,dt,stable,hips[1]);
  if(kind!=='sit'||speed>1.6)p.sitting=null;
  if(!kind||kind==='lying'||speed>1.6)return false;
  const matched=p.kind===kind;
  // A folded leg must finish swinging clear before the hips can hold a seat.
  if(!matched&&!stable&&speed>.85&&(p.kind==='kneel'||kind!=='sit'||!p.grace))return false;
  drive.plan=null;drive.gain=0;drive.arms=0;drive.clock=0;drive.heading=null;drive.lead=null;
  drive.phase=matched?kind:'settling';
  if(matched){
   if(!p.busy&&stable)p.idle=Math.min(p.delay,p.idle+dt);
   if(drag&&trunk.includes(drag.a))p.height=hips[1];
   if(drive.autoRise&&!p.busy&&stable&&p.idle>=p.delay){
    p.idle=0;
    p.sitting=null;
    startRise(center,hips,kind==='sit');
    return true
   }
  }
  const level=matched?p.height:hips[1];
  if(matched&&stable)lowIdle(p,dt,yaw);
  const power=clamp(drive.strength,.25,1.4);
  const mass=mix(hips,chest.p,.34);
  const shift=points.length?supportGap(points,mass[0],mass[2]):[0,0,0];
  const anchor=sub(hips,mul(shift,.46));
  if(matched&&kind==='sit')yaw=steadySeat(p,dt,g,drag,hips,anchor,yaw);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const held=drag&&trunk.includes(drag.a);
  for(const q of motors){
   if(q===drag?.a||q===drag?.pair?.a||soles.includes(q)||q===L.k||q===R.k)continue;
   const r=sub(q.r,hip);
   const lean=kind==='sit'?(q===top?.015-.19*Math.max(0,action.pitch):-.075):.035;
   const z=r[2]+lean*r[1];
   const target=[anchor[0]+c*r[0]-s*z,level+r[1],anchor[2]+s*r[0]+c*z];
   const gain=power*(held?.36:1);
   assist(q,target,dt,(kind==='sit'?320:230)*gain,21*Math.sqrt(gain),26*gain,g*(kind==='sit'?.65:1.12))
  }
  return true
 }
 // Idle gestures run on simulation time and never generate touch input.
 function lowIdle(p,dt,yaw){
  if(p.busy||drive.rise||p.idle<.65){
   p.gesture=null;return
  }
  let a=p.gesture;
  if(!a||a.kind!==p.kind||a.time>a.duration){
   a={kind:p.kind,time:-.65-Math.random()*2.6,duration:1.6+Math.random()*1.6,
    side:Math.random()<.5?1:-1,variant:Math.random()};
   p.gesture=a
  }
  a.time+=dt;
  if(a.time<=0)return;
  const amount=Math.sin(Math.PI*a.time/a.duration)**2*clamp(drive.strength,0,1);
  const c=Math.cos(yaw),s=Math.sin(yaw),side=a.side;
  const sit=p.kind==='sit';
  if(sit&&a.variant>=.55)return;
  const move=(q,x,y,z)=>{
   const force=[c*x-s*z,y,s*x+c*z];
   q.old=sub(q.old,mul(force,amount*dt*dt))
  };
  if(a.variant<.5){
   // Keep the shift small over the loaded hips or knees.
   for(const q of upper)move(q,side*(sit?1.5:2.6),.75,.6);
   move(top,side*3.8,0,1.6)
  }else{
   move(top,side*4,-1.2,1.8);
  }
 }
