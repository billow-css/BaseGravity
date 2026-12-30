 // Route once per attempt. Use the chest frame, not the leg direction:
 // bent legs can end up on either side of the pelvis after a fall.
 function floorRoute(){
  if(!drive.posture||!lying())return '';
  const up=torso()[2][1];
  if(Math.abs(up)<.46||Math.random()>=.85)return '';
  return up>0?'sit':'kneel'
 }
 function riseWaypoint(plan,dt,g){
  const seat=plan.route==='sit',hips=origin();
  const c=Math.cos(plan.angle),s=Math.sin(plan.angle),h=hip[1]-stance[1];
  const p=drive.posture;
  const t=plan.elapsed+dt;
  plan.elapsed=t;
  const smooth=v=>{const u=clamp(v,0,1);return u*u*(3-2*u)};
  const blend=smooth(t/(seat?.95:1.08));
  const anchor=plan.base;
  const thigh=.5*(len(sub(L.h.r,L.k.r))+len(sub(R.h.r,R.k.r)));
  const level=seat?L.h.floor-.012:L.k.floor+thigh*.93;
  const gain=clamp(drive.strength,.6,1.3)*smooth(t/.32);
  const contact=seat?p.loads[0]+p.loads[1]+p.loads[2]:p.loads[3]+p.loads[4];
  const bearing=seat?[L.h,R.h,pelvis]:[L.k,R.k];
  const upright=mid(L.a.p,R.a.p)[1]-hips[1]>.63*span;
  const stable=contact>.1&&bearing.some(a=>a.p[1]<=a.floor+.016)&&upright&&
   Math.abs(hips[1]-level)<h*.16&&len(sub(hips,mid(L.h.old,R.h.old)))<dt*.45;
  plan.rest=stable?plan.rest+dt:0;
  drive.phase=plan.rest>.12?plan.route:seat?'sitUp':'kneelUp';
  matchPosture(p,plan.route,dt,stable,hips[1]);
  if((plan.rest>.38&&t>1.16)||t>2.15){
   // Rebase E4 on the actual contacts. Never teleport a hand or hip to
   // a planned waypoint if the character is obstructed.
   const center=mid(L.f.p,R.f.p);
   const at=mix(hips,center,seat?.43:.26);
   plan.x=at[0];plan.z=at[2];plan.start=body.map(q=>q.p.slice());
   plan.fromSit=seat;plan.seated=seat;plan.back=false;
   plan.plants=sides.map(side=>[side.palm.p[0],side.palm.floor-.04,side.palm.p[2]]);
   plan.transfer=true;
   return
  }
  for(let i=0;i<body.length;i++){
   const q=body[i],r=sub(q.r,hip);
   const knee=q===L.k||q===R.k,foot=soles.includes(q);
   const palm=q===L.palm||q===R.palm,wrist=q===L.w||q===R.w,elbow=q===L.e||q===R.e;
   let x=r[0],y=level+r[1],z=r[2]+r[1]*(seat?.09:.20);
   if(knee||foot){
    const toe=q===L.toe||q===R.toe;
    y=q.floor+(seat&&knee?.14*h:-.012);
    z=seat?(knee?thigh*.96:h*.95)+(toe?.10:0):(knee?.07*h:thigh-h+(toe?.095:0))
   }else if(palm||wrist||elbow){
    const side=q===L.palm||q===L.w||q===L.e?L:R;
    x=(side.a.r[0]-hip[0])*1.35;
    y=elbow?level+.15:wrist?.15:q.floor-.025;
    z=seat?-.11*h:(elbow?.31:.52)*h;
    if(!seat)y+=smooth((t-.58)/.55)*h*.38
   }
   const target=[anchor[0]+c*x-s*z,y,anchor[2]+s*x+c*z];
   const goal=mix(plan.initial[i],target,blend);
   if(palm)goal[1]=Math.min(goal[1],y);
   assist(q,goal,dt,(knee||foot?380:245)*gain,27*Math.sqrt(gain),34*gain,g*(knee||foot?0:.83))
  }
 }
 function chooseRiseRoute(hips,center){
    const route=floorRoute();
    if(route){
     const base=route==='sit'?hips:mix(hips,center,.32);
     Object.assign(drive.rise,{route,base,rest:0,elapsed:0})
    }
 }
