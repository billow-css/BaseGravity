 // Express gait in the current support frame, not camera space. Measure the
 // feet because a swing can be shortened by contact, release or reversal.
 function coordinateStride(dt,c,s,h){
  const legs=drive.legs,f=drive.footing;
  if(!legs)return null;
  if(!drive.coordinate){legs.gait=null;return null}
  const v=f.velocity;
  const gait=legs.gait??={vx:v[0],vz:v[2],stride:0,shift:0,lean:0,effort:0,grip:1};
  const running=!!drive.plan;
  const load=(f.left-f.right)/(f.left+f.right||1);
  const span=sub(L.f.p,R.f.p);
  const ahead=c*span[2]-s*span[0]-baseAxis[2];
  // Ignore the unloading foot. Fade the secondary motion when the loaded
  // contact slips, and restore it more slowly than it was reduced.
  const slip=(f.slip[0]*f.loads[0]+f.slip[1]*f.loads[1]+f.slip[2]*f.loads[2]+f.slip[3]*f.loads[3])/(f.left+f.right||1);
  const grip=f.traction/(1+slip*4);
  gait.grip+=(grip-gait.grip)*(1-Math.exp(-dt*(grip<gait.grip?25:6)));
  const blend=legs.blend*gait.grip;
  const step=running?clamp(ahead/(.40*h),-1,1):0;
  const speed=c*v[2]-s*v[0];
  // Difference world velocities before projection to avoid false braking
  // during turns. Bound pitch demand and release after the last step.
  const accel=(c*(v[2]-gait.vz)-s*(v[0]-gait.vx))/dt;
  gait.vx=v[0];gait.vz=v[2];
  const pitch=running?clamp(.034*speed+.012*accel,-.055,.085):
   gait.effort*clamp(.012*accel,-.055,.055);
  const fast=1-Math.exp(-dt*17),slow=1-Math.exp(-dt*10);
  gait.effort+=((running?blend:0)-gait.effort)*slow;
  gait.stride+=(step*blend-gait.stride)*fast;
  gait.shift+=(.016*h*load*gait.effort*f.traction-gait.shift)*slow;
  gait.lean+=(pitch*blend-gait.lean)*slow;
  gait.hipYaw=.105*gait.stride;
  gait.shoulderYaw=-.13*gait.stride;
  return gait
 }
