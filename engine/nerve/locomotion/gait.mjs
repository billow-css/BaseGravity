import {runTrack,RunPose} from '../composition/keys.mjs';
import {access} from '../../../dist/nerve/native/host.mjs';
import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
import {bounded,heading,rad,scan} from '../control/sense.mjs';

// Scale reference speed, swing duration, knee lift and step length. Contacts still
// determine when the support leg can change.
const profiles={
 slow:{speed:.36,duration:1.24,lift:.87,stride:.85},
 walk:{speed:.54,duration:1,lift:1,stride:1},
 brisk:{speed:.74,duration:.90,lift:1.18,stride:1.18},
 run:{speed:1.35,duration:.82,lift:1.15,stride:1.18}
};
function track(keys){
 if(!Array.isArray(keys)||keys.length>24)throw RangeError('每步最多 24 个辅助关键帧');
 if(!keys.length)return null;
 const rows=[{phase:0,knee:0,elbow:0,twist:0}];
 for(const {phase,knee=0,elbow=0,twist=0} of keys){
  if(!Number.isFinite(phase)||phase<=rows.at(-1).phase||phase>=1)
   throw RangeError('步相须在 0 与 1 之间递增');
  rows.push({phase,knee:rad*bounded(knee,-4,12,'屈膝增量'),
   elbow:rad*bounded(elbow,-5,24,'屈肘增量'),twist:rad*bounded(twist,-6,6,'胸部转角')})
 }
 rows.push({...rows[0],phase:1});
 return rows
}

export function movement(count,{turn=0,backward=false,gait='walk',speed,armSwing=gait==='run'?1:0,hipTwist=1,keyframes=[],runPose,entrySpeed=0}={}){
 if(typeof gait!=='string'||!Object.hasOwn(profiles,gait))throw RangeError('未知步态');
 if(typeof backward!=='boolean'||backward&&gait==='run')throw RangeError('后退仅支持步行');
 const profile=profiles[gait];
 if(speed===undefined)speed=gait==='walk'&&count!==null&&count<=2 ? .65 : profile.speed;
 bounded(entrySpeed,0,1.6,'接续速度');
 if(entrySpeed&&!runPose)throw Error('接续速度需要跑姿键');
 if(runPose&&gait!=='run')throw Error('跑姿键只适用于跑步');
 const maxSpeed=gait==='run'?(runPose?2.4:1.6):.75;
 return {count,backward,profile,gait,runPose:runTrack(runPose),entrySpeed,frames:track(keyframes),armSwing:bounded(armSwing,0,1,'摆臂幅度'),
  hipTwist:bounded(hipTwist,0,1,'跑步髋部扭转'),
  turn:bounded(turn,-90,90,'转向角度'),speed:bounded(speed,gait==='run'?1.27:.35,maxSpeed,'参考速度')}
}

// Interpolate joint increments on the native swing phase. Both ends
// return to zero even if the script specifies only a single key.
function sample(frames,phase){
 let i=1;
 while(frames[i].phase<phase)i++;
 const a=frames[i-1],b=frames[i],u=(phase-a.phase)/(b.phase-a.phase);
 const w=u*u*(3-2*u);
 return [a.knee+(b.knee-a.knee)*w,a.elbow+(b.elbow-a.elbow)*w,a.twist+(b.twist-a.twist)*w]
}

const clamp=(x,k)=>Math.max(-k,Math.min(k,x));

// The native controller chooses the foot, stride and braking demand.
// No walking course, target position, duration or step count is sent.
export class ImpactRecovery {
 constructor(p){
  this.p=p;this.api=p.physics.api;this.tick=p.clock;
  this.style={gait:'recoil'};this.base=p.control.status.steps;
  const n=new Float64Array(this.api.memory.buffer,this.api.r6Impact(),3);
  const length=Math.hypot(n[0],n[2]);
  this.nx=n[0]/length;this.nz=n[2]/length;
  this.nearest=this.alongNormal();this.steps=this.progress=this.quiet=0
 }
 alongNormal(){
  const [x,,z]=this.p.body.position;
  return this.nx*x+this.nz*z
 }
 turn(){return false}
 setGait(){return false}
 stop(){this.result='stopped';return true}
 clear(final=false){if(final)this.api.r6Recoil(1)}
 prepare(){
  const {actor,live}=this.p.physics;
  if(!live||actor.drag||actor.r.pose.fixed.size||actor.r.extensions.anchorMotion)return '手动接管';
  if(this.result)return this.result
 }
 measure(status){
  if(this.p.clock===this.tick)return;
  if(['brace','fallen','rising'].includes(status.phase))return '失衡保护';
  const d=this.p.physics.read(),s=d?.recoil;
  if(!s)return '主动平衡中断';
  this.steps=status.steps-this.base;
  const offset=this.alongNormal();
  this.nearest=Math.min(this.nearest,offset);
  this.progress=Math.max(this.progress,offset-this.nearest);
  const stable=s.swing<0&&s.demand<.24&&Math.min(...d.feetN)>35&&
   Math.hypot(...s.velocity)<.20&&s.margin>-.035;
  this.quiet=stable?this.quiet+1:0;
  if(this.quiet>=12)return 'complete'
 }
}

// A world-space course, consumed by BG for exactly one step. Never take a
// mouse grip, push the pelvis or rewrite the actor's pose to hit a target.
export class Forward {
 constructor(body,options,controller,warm,operation=null){
  this.actor=access(body);this.load=operation?.center;
  this.occupied=operation?.indices??[];
  this.configure(options);
  this.pitch=this.roll=this.runMix=0;
  this.base=controller.status.steps;
  this.count=options.count;this.speed=options.gait==='run' ? .54 : options.speed;this.offset=options.turn*rad;
  // Continue from the measured approach to the next stride. Only the
  // course reference changes. The solver retains the actual momentum.
  if(warm&&options.entrySpeed>profiles.brisk.speed){
   this.speed=Math.min(options.entrySpeed,options.speed);
   this.runMix=Math.min(1,(this.speed-.74)/.53);
   this.rolling=true
  }
  this.wait=warm?0:120;
  this.time=this.steps=this.progress=this.quiet=this.idle=0;
  this.brake=Infinity;this.hold=0;this.result=null
 }
 turn(degrees){
  bounded(degrees,-90,90,'转向角度');
  if(this.result||this.stopAtPlant||this.time>=this.brake)return false;
  if(this.origin){
   this.yaw=heading(this.actor.r)+degrees*rad;
   this.line=this.actor.r.trunk.waist.p.slice();
   this.rescan=true
  }else this.offset=degrees*rad;
  return true
 }
 stop(reason='stopped'){
  if(this.result)return false;
  // A normal stop can finish the current flight. Hazards and takeovers
  // still take effect immediately, even with a stop already pending.
  if(reason==='stopped'&&this.runMix>.25&&this.count===null){
   if(this.stopAtPlant)return false;
   this.pending=null;this.stopAtPlant=this.time+120;
   return true
  }
  return this.brakeNow(reason)
 }
 brakeNow(reason){
  this.stopAtPlant=0;
  this.result=reason;this.brake=this.time;
  this.hold=this.origin&&reason==='stopped'?17:0;
  return true
 }
 configure(options){
  // Keep the previous walking envelope until the first running impulse.
  if(options.gait!=='run')this.walkProfile=options.profile;
  // Preserve the last run's twist as the speed blend fades back to walking.
  if(!this.style)this.hipTwist=options.hipTwist;
  if(options.gait==='run'||!this.style)this.twistTarget=options.hipTwist;
  if(options.runPose){
   this.runPose??=new RunPose();this.poseKeys=options.runPose
  }
  this.style=options;
  this.left=this.occupied.includes(0)?0:options.armSwing;
  this.right=this.occupied.includes(1)?0:options.armSwing;
  this.pending=null
 }
 setGait(options){
  if(this.result||this.stopAtPlant||this.time>=this.brake||this.count!==null||this.load)return false;
  const next=movement(null,options);
  if(next.backward!==this.style.backward)return false;
  // A run message during warm-up still needs a real first transfer.
  if(!this.origin&&next.gait!=='run'){this.configure(next);this.speed=next.speed}
  else this.pending=next;
  return true
 }
 drive(r,braking){
  const api=this.strideApi=r.extensions.lab.api;
  if(!api)return;
  if(!this.load){
   // Measure the skinned torso in its rest frame, including each rig's
   // built-in pitch. Limit the correction and fade it into quiet stance.
   const [right,,front]=r.trunk.torso();
   const gain=braking?1.15:.9;
   const lean=braking?0:this.style.backward?-.04:.05;
   this.pitch+=.17*(clamp(gain*(front[1]+lean),.14)-this.pitch);
   this.roll+=.17*(clamp(-.65*right[1],.08)-this.roll)
  }
  const fade=Math.max(0,1-this.quiet/60);
  const {frames}=this.style;
  const from=this.walkProfile??profiles.walk;
  const blend=k=>braking?1:from[k]+(profiles.run[k]-from[k])*this.runMix;
  let leg=-1,knee=0,elbow=0,twist=0;
  if(!braking&&frames&&!this.load){
   const cursor=api.r3Phase();
   if(cursor>=0){
    leg=cursor>=2?1:0;
    [knee,elbow,twist]=sample(frames,cursor-2*leg)
   }
  }
  if(this.runPose){
   const release=!this.style.runPose&&(this.style.gait==='run'||!this.runMix);
   const p=r.trunk.waist.p;
   const cross=(p[0]-this.line[0])*Math.cos(this.yaw)-(p[2]-this.line[2])*Math.sin(this.yaw);
   const pace=Math.min(2.2,this.style.gait==='run'?this.style.speed:this.speed);
   this.runPose.drive(api,this.poseKeys,this.runMix,braking||release,this.yaw,cross,pace);
   this.keyWeight=this.runPose.weight;
   if(release&&!this.keyWeight)this.runPose=this.poseKeys=null
  }
  api.r3Stride(this.pitch*fade,this.roll*fade,braking?0:this.left,braking?0:this.right,
   blend('duration'),blend('lift'),blend('stride'),leg,knee,elbow,twist,
   braking?0:this.runMix,braking||this.load?0:this.style.backward?-this.speed:this.speed,this.hipTwist,
   !braking&&(this.style.gait==='run'||this.pending?.gait==='run')?1:0)
 }
 clear(){
  if(this.strideApi){
   if(this.runPose)this.strideApi.r4Begin(0);
   this.strideApi.r3Stride(0,0,0,0,1,1,1,-1,0,0,0,0,0,0,0);
   this.strideApi=null
  }
  if(this.actor.r.extensions.course===this.course)this.actor.r.extensions.course=null
 }
 prepare(){
  const {r,drag}=this.actor;
  if(drag||r.pose.fixed.size)return '手动操作中断行走';
  if(++this.idle>360)return '未能继续落脚或停稳';
  if(this.wait>0&&!this.result){this.wait--;return}
  this.time++;
  if(this.stopAtPlant&&this.time>=this.stopAtPlant)this.brakeNow('stopped');
  if(!this.origin){
   this.origin=r.trunk.waist.p.slice();this.line=this.origin;this.course=this.origin.slice();
   this.yaw=heading(r)+this.offset;this.rescan=true;
   if(this.rolling){
    const lead=this.speed*.27;
    this.course[0]+=lead*Math.sin(this.yaw);this.course[2]+=lead*Math.cos(this.yaw)
   }
   if(this.count===1)this.brake=42
  }
  this.hipTwist+=clamp(this.twistTarget-this.hipTwist,4*fixedDelta);
  // Direct move({gait:'run'}) has no preceding setGait request.
  // Hold walking pace until the native solver confirms a loaded landing.
  const starting=this.style.gait==='run'&&!this.steps&&!this.rolling;
  const pace=starting||this.stopAtPlant?profiles.walk.speed:this.style.speed;
  this.speed+=clamp(pace-this.speed,(this.stopAtPlant?2.4:this.runPose?1.75:1.1)*fixedDelta);
  // Unwind the longer stride across the deceleration, before returning
  // the remaining short steps to the walking controller.
  const span=this.runPose&&this.style.gait!=='run'?1.34:.53;
  const u=Math.max(0,Math.min(1,(this.speed-.74)/span));
  this.runMix+=clamp(u*u*(3-2*u)-this.runMix,1.75*fixedDelta);
  const p=r.trunk.waist.p;
  if(this.time<=this.brake&&!this.result){
   // Only look as far as required for one swing plus braking distance.
   if(this.rescan||this.time%4===0){
    this.rescan=false;
    let reach=.24+.48*this.speed;
    if(this.load){
     const q=this.load;
     const ahead=(q.p[0]-p[0])*Math.sin(this.yaw)+(q.p[2]-p[2])*Math.cos(this.yaw);
     // The standard sweep already accounts for the torso radius.
     reach+=Math.max(0,ahead+q.radius-.235)
    }
    this.obstacle=scan(this.actor,this.yaw+(this.style.backward?Math.PI:0),reach);
    if(this.obstacle)this.stop('blocked')
   }
  }
  const braking=this.time>this.brake||!!this.result;
  this.drive(r,braking);
  if(braking){
   if(this.time>this.brake+this.hold||!this.hold)return;
   for(const i of [0,2])this.course[i]+=.15*(p[i]-this.course[i])
  }else{
   const sign=this.style.backward?-1:1;
   const dx=sign*Math.sin(this.yaw),dz=sign*Math.cos(this.yaw);
   this.course[0]+=this.speed*dx*fixedDelta;this.course[2]+=this.speed*dz*fixedDelta;
   // Recover cross-track drift without steering against normal hip sway.
   if(this.runMix){
    const across=(this.line[0]-p[0])*dz-(this.line[2]-p[2])*dx;
    const recovery=clamp(1.5*(across-clamp(across,.08)),.22)*fixedDelta*this.runMix;
    this.course[0]+=dz*recovery;this.course[2]-=dx*recovery
   }
   // Limit accumulated tracking error. Steering and braking must remain
   // responsive after long runs, including when the feet slip.
   const x=this.course[0]-p[0],z=this.course[2]-p[2],gap=Math.hypot(x,z);
   const limit=.42+.39*this.runMix;
   if(gap>limit){
    this.course[0]=p[0]+x*limit/gap;this.course[2]=p[2]+z*limit/gap
   }
  }
  r.extensions.course=this.course
 }
 measure(status){
  if(status.phase==='brace'||status.phase==='fallen')return '失衡中断行走';
  if(!this.origin)return;
  const p=this.actor.r.trunk.waist.p;
  this.progress=Math.hypot(p[0]-this.origin[0],p[2]-this.origin[2]);
  const steps=status.steps-this.base;
  if(steps!==this.steps){
   this.steps=steps;this.idle=0;
   if(this.stopAtPlant&&this.runMix<.4)this.brakeNow('stopped');
   if(this.pending&&!this.result)this.configure(this.pending);
   if(this.count!==null&&!this.result&&steps===this.count-1){
    // Leave more of the final swing for braking after a turn. The stance
    // foot must also arrest lateral travel before the soles settle.
    const lead=Math.min(8,Math.round(Math.abs(this.offset)*10));
    this.brake=this.time+24-lead
   }
  }
  if(!this.result&&this.count!==null){
   if(steps>this.count)return '发生额外补步';
   if(steps===this.count)this.brake=Math.min(this.brake,this.time)
  }
  const still=this.time>this.brake+this.hold&&status.phase==='stand'&&!status.gear&&!status.following;
  this.quiet=still?this.quiet+1:0;
  if(this.quiet>=60){
   if(this.result)return this.result;
   if(steps!==this.count)return '实际落脚不足';
   if(this.load&&this.progress<steps*.06)return '搬运位移不足';
   return this.progress>.015?'complete':'位移不足'
  }
 }
}
