 // Three relative joint angles per leg. The hip uses separate trunk and
 // thigh endpoints; knee and ankle share their middle point.
 function legAngle(x,y,side){
  const n=cross(x,y);
  return Math.atan2(len(n)*(dot(n,side)<0?-1:1),dot(x,y))
 }
 const legChains=limits.filter(t=>t.isLeg).map(t=>{
  const {a,b,c,d}=t;
  const reference=(i,j,k,l)=>legAngle(sub(j.r,i.r),sub(l.r,k.r),sub(L.h.r,R.h.r));
  return {t,hip:reference(waist,pelvis,a,b),ankle:reference(b,c,c,d)}
 });
 function jointState(){return {angle:0,target:0,torque:0,power:0}}
 function newLeg(){return {hip:jointState(),knee:jointState(),ankle:jointState(),load:0}}
 function prepareLegs(dt,drag){
  const f=drive.footing;
  if(!drive.legTrial||!f?.ready||!f.count||drive.rise||drive.strength<=0||
     !['stand','recover','step','follow'].includes(drive.phase)){
   drive.legs=null;return
  }
  const legs=drive.legs??={left:newLeg(),right:newLeg(),blend:0};
  legs.blend=clamp(legs.blend+dt*3,0,1);
  const total=f.left+f.right;
  for(const part of legChains){
   const t=part.t,left=t.a===L.h,leg=left?legs.left:legs.right;
   const held=drag&&[t.a,t.b,t.c,t.d].includes(drag.a);
   const load=left?f.left:f.right;
   leg.load=load>0&&!held?clamp(2*load/total,0,1):0;
   leg.held=!!held
  }
  legs.relief=.32*legs.blend*Math.min(1,(legs.left.load+legs.right.load)*.65);
 }
 function legJoint(a,b,c,d,side,state,goal,dt,activation,kp,kd,maxTorque,maxPower){
  const x=sub(b.p,a.p),y=sub(d.p,c.p),xx=dot(x,x),yy=dot(y,y);
  if(activation<=0||xx<1e-8||yy<1e-8){state.torque=0;state.power=0;return}
  const n=cross(x,y),sign=dot(n,side)<0?-1:1;
  // At full extension use the hip axis projected onto the transverse plane.
  const axis=len(n)<1e-7?unit(sub(side,mul(x,dot(side,x)/xx))):mul(unit(n),sign);
  const angle=legAngle(x,y,side);
  const ga=mul(cross(axis,x),1/xx),gd=mul(cross(axis,y),1/yy);
  const gb=mul(ga,-1),gc=mul(gd,-1);
  const inv=(a.inv+b.inv)*dot(ga,ga)+(c.inv+d.inv)*dot(gd,gd)+(b===c?2*b.inv*dot(gb,gc):0);
  if(inv<1e-8){state.torque=0;state.power=0;return}
  const speed=(dot(ga,sub(a.p,a.old))+dot(gb,sub(b.p,b.old))+dot(gc,sub(c.p,c.old))+dot(gd,sub(d.p,d.old)))/dt;
  const error=Math.atan2(Math.sin(goal-angle),Math.cos(goal-angle));
  const request=activation*(kp*error-kd*speed)/(1+activation*dt*inv*(kd+kp*dt));
  const rate=dt*maxTorque*24,cap=activation*maxTorque;
  let torque=clamp(clamp(request,state.torque-rate,state.torque+rate),-cap,cap);
  const along=Math.sign(torque)*speed;
  const powerCap=(Math.sqrt(along*along+2*dt*inv*maxPower)-along)/(dt*inv);
  torque=clamp(torque,-powerCap,powerCap);
  state.angle=angle;state.target=goal;state.torque=torque;
  state.power=torque*(speed+.5*dt*inv*torque);
  const h=torque*dt*dt;
  a.p=add(a.p,mul(ga,a.inv*h));b.p=add(b.p,mul(gb,b.inv*h));
  c.p=add(c.p,mul(gc,c.inv*h));d.p=add(d.p,mul(gd,d.inv*h))
 }
 function driveLegs(dt){
  const legs=drive.legs,plan=drive.plan;
  const side=unit(sub(L.h.p,R.h.p));
  const strength=legs.blend*clamp(drive.strength,0,1);
  for(const part of legChains){
   const {a,b,c,d,range}=part.t,left=a===L.h;
   const leg=left?legs.left:legs.right;
   const u=!plan?.duration?0:plan.follow?(left===plan.left?drive.time/(.86*plan.duration):0):
    (drive.time-(left===plan.left?0:.34))/.27;
   const swing=Math.sin(Math.PI*clamp(u,0,1));
   const load=leg.load,weight=leg.held?0:strength;
   const impact=clamp((a.old[1]-a.p[1])/dt,0,1.4)*load;
   const bend=clamp(.055+.53*swing+.12*impact,0,jointCalibration.knee[1]*range);
   const stride=plan?clamp(dot(plan.delta,[-Math.sin(plan.angle),0,Math.cos(plan.angle)])/(part.t.l1+part.t.l2),-.5,.5):0;
   legJoint(waist,pelvis,a,b,side,leg.hip,part.hip-swing*stride-.35*bend,dt,weight*(.18+.5*load+.22*swing),58,5,10,30);
   legJoint(a,b,b,c,side,leg.knee,bend,dt,weight*(.22+.7*load+.2*swing),92,6,14,42);
   legJoint(b,c,c,d,side,leg.ankle,part.ankle-.35*bend,dt,weight*load*drive.footing.traction,36,2.8,5,14)
  }
 }
