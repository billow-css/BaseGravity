 // Speed in standing hip heights per second. Names have hysteresis;
 // the controller interpolates physical parameters independently of labels.
 const strideProfiles=[
  [0,.09,.52,.045,'对抗'],[.22,.17,.44,.065,'踱步'],
  [.48,.20,.30,.083,'碎步'],[.89,.34,.31,.12,'行走'],
  [1.44,.46,.247,.15,'疾行'],[2.04,.55,.204,.18,'跑步']
 ];
 function updatePace(dt,h,hand,drag){
  const f=drive.footing;
  if(!drive.adaptive||!drive.legTrial||!f?.count)return null;
  if(drag&&(!hand||drag.pair||drag.rotation)){f.pace=null;return null}
  const p=f.pace??={speed:0,vx:0,vz:0,index:0,load:0};
  const active=hand&&drag.target;
  const target=active?drag.target:null;
  let x=0,z=0;
  if(target&&p.id===drag.a.label&&p.last){
   x=(target[0]-p.last[0])/(dt*h);z=(target[2]-p.last[2])/(dt*h)
  }
  p.id=active?drag.a.label:null;p.last=target?target.slice():null;
  const scale=Math.min(1,8/(Math.hypot(x,z)||1));
  const response=1-Math.exp(-dt*11);
  p.vx+=(x*scale-p.vx)*response;p.vz+=(z*scale-p.vz)*response;
  const force=active&&drive.armSample?.force;
  const load=force?clamp((Math.hypot(force[0],force[2])-8)/52,0,1):0;
  p.load+=(load-p.load)*response;
  const moving=Math.hypot(f.velocity[0],f.velocity[2])/h;
  const input=Math.min(2.5,Math.hypot(p.vx,p.vz));
  const desired=active?Math.min(.78+1.55*moving,input*(.35+.45*p.load)+.32*moving+.14*p.load):0;
  p.speed+=clamp((desired-p.speed)*response,-4*dt,3*dt);
  const table=strideProfiles;
  let i=0;
  while(i<4&&p.speed>table[i+1][0])i++;
  const a=table[i],b=table[i+1],t=clamp((p.speed-a[0])/(b[0]-a[0]),0,1);
  const j=p.index;
  if(j<5&&p.speed>(table[j][0]+table[j+1][0])*.5+.03)p.index=j+1;
  else if(j>0&&p.speed<(table[j-1][0]+table[j][0])*.5-.03)p.index--;
  p.name=table[p.index][4];
  p.size=h*(a[1]+(b[1]-a[1])*t);
  p.duration=a[2]+(b[2]-a[2])*t;
  p.lift=h*(a[3]+(b[3]-a[3])*t);
  p.run=clamp((p.speed-1.48)/.56,0,1)*f.traction;
  return p
 }
 function setCadence(plan,p){
  plan.duration=p.duration;
  const v=Math.hypot(p.vx,p.vz);
  if(!plan.close&&v>.65&&p.id!==null&&dot(plan.delta,[p.vx,0,p.vz])>0){
   plan.chase=true;
   plan.duration=Math.min(p.duration,clamp(.36-.072*v,.20,.32))
  }
  plan.lift=p.lift;
  plan.run=plan.close?0:p.run;
  plan.stage=plan.close?'收步':p.name;
  plan.fast=clamp((p.speed-.6)/1.35,0,1);
  if(plan.close)plan.duration=Math.min(.34,p.duration);
 }
 // Push against an actually loaded foot, with an equal opposite impulse.
 // The ground solver decides whether there is sufficient reaction to lift off.
 function toeOff(plan,dt){
  const f=drive.footing;
  if(!plan.run||plan.stop!==undefined||!drive.adaptive||!f)return;
  const side=plan.left?R:L,idx=plan.left?1:0;
  const phase=drive.time/plan.duration;
  if(phase<.30||phase>.82||!f.traction)return;
  if(phase>.62&&plan.pushed){
   // Recover the trailing foot by flexing the leg, not by lifting the root.
   for(const q of [side.f,side.toe]){
    const lift=plan.run*dt*dt*42;
    q.old[1]-=lift*q.inv;
    side.h.old[1]+=lift*side.h.inv
   }
   return
  }
  const foot=f.loads[idx+2]>0?side.toe:f.loads[idx]>0?side.f:null;
  if(!foot||!foot.inv||!side.h.inv)return;
  plan.pushed=true;
  const impulse=plan.run*Math.sin(Math.PI*(phase-.30)/.32)*dt*dt*235;
  side.h.old[1]-=impulse*side.h.inv;
  foot.old[1]+=impulse*foot.inv
 }

 // The same foot returns two steps later. Limit reach relative to the
 // predicted hip at touchdown, not the ankle at the start of its swing.
 function trackLanding(plan,h,dt){
  const f=drive.footing,p=f.pace;
  if(!plan.chase||!drive.adaptive||!p||plan.stop!==undefined)return;
  const j=plan.left?0:1,foot=plan.left?L:R;
  const u=drive.time/plan.duration;
  if(u>.72)return;
  const v=[.6*f.velocity[0]+.4*p.vx*h,0,.6*f.velocity[2]+.4*p.vz*h];
  const speed=len(v);
  if(speed<.22*h||dot(v,plan.delta)<0)return;
  const center=add(foot.h.p,mul(v,Math.max(0,.94-u)*plan.duration));
  const lead=mul(v,Math.min(.56*plan.duration,.36*h/speed));
  const target=add(center,lead);
  const start=plan.feet[j];
  let delta=sub(target,start);delta[1]=0;
  delta=mul(delta,Math.min(1,1.65*h/(len(delta)||1)));
  const rate=plan.tracked?1-Math.exp(-dt*19):1;
  plan.delta=mix(plan.delta,delta,rate);
  plan.tracked=true;
  plan.landing=add(start,plan.delta);
  f.target=plan.landing.slice()
 }
 // Internal leg motion during flight: prepare the leading foot for
 // contact and tuck the trailing foot without accelerating the body.
 function flightStride(plan,dt){
  const u=clamp(drive.time/plan.duration,0,1);
  for(const side of sides){
   const first=(side===L)===plan.left;
   for(const q of [side.f,side.toe]){
    if(first&&plan.tracked&&plan.stop===undefined){
     const j=(plan.left?0:1)+(q===side.toe?2:0);
     const t=clamp(u/.80,0,1);
     for(const i of [0,2]){
      const goal=plan.feet[j][i]+plan.delta[i]*t*t*(3-2*t);
      const desired=plan.delta[i]*6*t*(1-t)/(.80*plan.duration);
      const v=(q.p[i]-q.old[i])/dt;
      const corr=clamp(1600*(goal-q.p[i])+65*(desired-v),-240,240)*dt*dt/(q.inv+side.h.inv);
      q.old[i]-=corr*q.inv;
      side.h.old[i]+=corr*side.h.inv
     }
    }
    const impulse=dt*dt*plan.run*(first?-32*u:28*(1-u));
    q.old[1]-=impulse*q.inv;
    side.h.old[1]+=impulse*side.h.inv
   }
  }
 }
