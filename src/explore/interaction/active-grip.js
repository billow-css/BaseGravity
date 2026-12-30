"use strict";
// Keep the original grip object: the surface and skeleton share this reference.
// Filter only live, single-arm inputs. No pose or idle state persists after release.
function activeGripResponse(){
 let state=null;
 function reset(){state=null}
 function prepare(r,grip,dt,assist=false){
  const drive=r.drive;
  if(!grip?.target||!drive?.enabled||drive.armTrial||r.statue||grip.pair||grip.turning||r.pose.fixed.size||
     !['stand','step','follow'].includes(drive.phase)){
   reset();return null
  }
  if(!state||state.r!==r||state.grip!==grip||state.node!==grip.a){
   const arm=r.limits.find(l=>!l.isLeg&&(l.c===grip.a||l.d===grip.a));
   if(!arm){reset();return null}
   const feet=r.limits.filter(l=>l.isLeg).map(l=>l.c);
   const reach=arm.l1+arm.l2+(arm.d===grip.a?len(sub(arm.d.r,arm.c.r)):0);
   state={r,grip,node:grip.a,arm,feet,reach,goal:grip.a.p.slice(),load:0,leading:false}
  }
  const {arm,feet,reach}=state;
  const raw=grip.target,delta=sub(raw,arm.a.p),distance=len(delta);
  // Estimate how far the predicted pelvis is outside the ankle support segment.
  // Use only grounded feet. Leave airborne / recovering characters to the solver.
  const grounded=feet.filter(q=>q.p[1]<=q.floor+.035*r.height);
  if(!grounded.length){reset();return null}
  const a=grounded[0].p,b=grounded.at(-1).p,pelvis=r.trunk.pelvis||r.trunk.chest;
  const center=r.origin(),v=sub(pelvis.p,pelvis.old),ahead=add(center,mul(v,.09/dt));
  const dx=b[0]-a[0],dz=b[2]-a[2];
  const t=clamp(((ahead[0]-a[0])*dx+(ahead[2]-a[2])*dz)/(dx*dx+dz*dz||1),0,1);
  const margin=Math.hypot(ahead[0]-a[0]-t*dx,ahead[2]-a[2]-t*dz);
  const stretch=distance/reach;
  // Hysteresis prevents repeated changes of response close to full extension.
  const sustained=stretch>(state.leading?1.01:1.075);
  state.load=clamp(state.load+(sustained?dt:-dt*1.5),0,.09);
  if(state.load>=.08)state.leading=true;
  if(state.load<=.01)state.leading=false;
  const balance=margin>r.height*.075||drive.phase==='step'||drive.phase==='follow';
  const follow=state.leading||balance;
  const strength=clamp(drive.strength??1,0,1.5);
  // A short compliant grip resists the first pull. Its offset is bounded even
  // for a distant target; a sustained lead gives the gait planner full range.
  const slack=follow?0:Math.min(reach*.085*strength,Math.max(0,distance-reach*.96)*.45);
  const goal=slack?sub(raw,mul(delta,slack/distance)):raw;
  const error=sub(goal,state.goal),magnitude=len(error);
  const rate=follow?32:22/(1+.55*strength);
  const gain=Math.min(1-Math.exp(-dt*rate),dt*reach*(follow?5.5:3)/(magnitude||1));
  state.goal=add(state.goal,mul(error,gain));
  if(assist&&!r.action?.clip&&drive.phase==='stand'){
   // Elbow flexion in the plane perpendicular to the shoulder–wrist axis.
   const wrist=arm.c===grip.a?state.goal:sub(state.goal,sub(arm.d.p,arm.c.p));
   const axis=sub(wrist,arm.a.p),span=len(axis),lift=(wrist[1]-arm.a.p[1])/reach;
   if(span>.15*reach&&span<arm.l1+arm.l2&&lift>-.82){
    const u=mul(axis,1/span),along=(arm.l1**2-arm.l2**2+span**2)/(2*span);
    const radius=Math.sqrt(Math.max(0,arm.l1**2-along**2));
    const pole=sub([0,-1,0],mul(u,-u[1]));
    if(len(pole)>.18){
     const target=add(add(arm.a.p,mul(u,along)),mul(unit(pole),radius));
     const correction=sub(target,arm.b.p),weight=clamp((lift+.82)/.45,0,1);
     const impulse=mul(correction,Math.min(165,16/(len(correction)||1))*weight*dt*dt);
     arm.b.old=sub(arm.b.old,impulse);
     arm.a.old=add(arm.a.old,mul(impulse,.5*arm.a.w/arm.b.w));
     arm.c.old=add(arm.c.old,mul(impulse,.5*arm.c.w/arm.b.w))
    }
   }
  }
  return state.goal
 }
 function step(r,dt,g,grip,assist=false,fingers=null,support=null,eye=null,palms=null,environment=null){
  if(r.useWorld?.()){
   reset();return r.step(dt,g,grip,fingers,support,eye,palms,environment)
  }
  const raw=grip?.target;
  const filtered=prepare(r,support||palms?.size||fingers&&!fingers.palm?null:grip,dt,assist);
  if(filtered)grip.target=filtered;
  try{return r.step(dt,g,grip,fingers,support,eye,palms,environment)}
  finally{if(filtered)grip.target=raw}
 }
 return {step,reset}
}

// The demo uses the same single-wrist input as a live drag, on a preview rig only.
function wristDemo(arm){
 const grip={a:arm.c},reach=arm.l1+arm.l2;
 let origin,frame=0;
 return function sample(){
  frame++;
  if(frame<=180)return null;
  if(frame>480)return false;
  if(frame>360)return null;
  origin??=arm.c.p.slice();
  const t=clamp((frame-180)/96,0,1),lift=t*t*(3-2*t);
  grip.target=add(origin,[0,reach*.76*lift,reach*.61*lift]);
  return grip
 }
}
