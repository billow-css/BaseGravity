import {Composition} from '../composition/composition.mjs';
import {MotionPlayer} from '../composition/motion.mjs';
import {Pursuit} from '../locomotion/pursuit.mjs';
import {KeyClip,keyState} from '../composition/keys.mjs';
import {Face} from '../composition/face.mjs';
import {Recital} from '../scenes/desk.mjs';
import {Dynamics} from '../control/dynamics.mjs';
import {Scheduler} from '../scheduler/scheduler.mjs';
import {Manipulation,targetPoint} from '../manipulation/manipulation.mjs';
import {attach} from '../../../dist/nerve/native/recovery.mjs';
import {access} from '../../../dist/nerve/native/host.mjs';
import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
import {sense} from '../control/sense.mjs';
import {commands} from '../scheduler/authority.mjs';
import {Forward,movement} from '../locomotion/gait.mjs';

// 1.x projects different joint and floor constraints. Avoid feeding that
// initial position correction back as a launch velocity in Verlet history.
const settleTicks=8,blendTicks=24,runLean=6;
class Landing {
 constructor(body){
  this.actor=access(body);
  this.age=0;
  this.pose=body.writePositions();
  this.history=this.actor.r.body.map(q=>q.old)
 }
 prepare(){
  const {r,drag,loads,torques}=this.actor;
  if(drag||r.pose.fixed.size||loads.length||torques.length)return false;
  // push() replaces history directly, unlike queued forces.
  if(r.body.some((q,i)=>q.old!==this.history[i]))return false;
  if(this.age<settleTicks)this.speed=r.body.map(q=>Math.hypot(...q.p.map((x,k)=>x-q.old[k])));
  return true
 }
 settle(){
  const {r}=this.actor;
  if(this.age++<settleTicks){
   const gravity=r.surface.settings.g*fixedDelta**2;
   for(const [i,q] of r.body.entries()){
    const v=q.p.map((x,k)=>x-q.old[k]),d=Math.hypot(...v);
    const limit=this.speed[i]+gravity;
    if(d>limit&&q.inv)q.old=q.p.map((x,k)=>x-v[k]*limit/d)
   }
  }
  r.body.forEach((q,i)=>this.history[i]=q.old);
  return this.age<blendTicks
 }
 blend(out){
  const t=this.age/blendTicks,w=t*t*(3-2*t);
  for(let i=0;i<out.length;i++)out[i]=this.pose[i]+(out[i]-this.pose[i])*w
 }
}

// One synchronous program per actor. The host owns the physical clock.
export class Program {
 constructor(body,setup,report=()=>{},item=null,{raised=false,stagger=true,obstacle=null,motions=null,environment=null,handLink=null}={}){
  this.body=body;this.report=report;this.listeners=new Map();this.queue=[];
  this.clock=0;this.phase='waiting';this.steps=0;this.distance=0;this.mode='waiting';
  this.tasks=new Scheduler(this);this.physics=new Dynamics(this);
  this.physics.raised=raised;this.physics.stagger=stagger;
  this.animation=new MotionPlayer(this,motions);
  this.environment=environment;this.composition=new Composition(this);
  this.commands=commands(this,'script');
  const script=fn=>(...args)=>this.commands.owner==='script'&&this.commands[fn](...args);
  this.api=Object.freeze({
   hand:handLink?.bind(this),
   compose:script('compose'),removeLayer:script('removeLayer'),layerWeight:script('layerWeight'),
   layers:()=>this.composition.state,joint:name=>this.composition.read(name),impulse:script('impulse'),
   load:name=>this.animation.load(name),
   onFrame:(...args)=>this.animation.onFrame(...args),
   play:script('play'),blend:script('blend'),motion:()=>this.animation.state,
   physics:Object.freeze({enable:script('enable'),release:script('off')}),
   environment:environment?.api,
   on:(key,fn)=>{
    if(typeof fn!=='function')throw TypeError('事件处理器须为函数');
    if(!this.listeners.has(key))this.listeners.set(key,[]);
    this.listeners.get(key).push(fn)
   },
   stance:()=>this.control?.status.phase??this.phase,
   sense:(offset,range)=>{if(this.closed)throw Error('脚本已卸载');return sense(body,offset,range)},
   face:script('face'),faceChannels:()=>this.closed?[]:[...this.facial().shapes.keys()],
   cue:name=>{
    if(!this.closed&&this.commands.owner==='script'&&typeof name==='string'){
     this.cue=name;this.emit('cue',name)
    }
   },
   obstacle:()=>obstacle&&{...obstacle},
   keyframes:script('keyframes'),
   keyState:()=>this.physics.live?keyState(this.physics.api):null,
   catchForward:script('catchForward'),jumpForward:script('jumpForward'),fallForward:script('fallForward'),seated:script('seated'),balance:script('balance'),wake:script('wake'),off:script('off'),
   item:()=>this.closed?null:item,
   partner:()=>{
    if(this.closed)return null;
    const a=access(body);
    for(const [b,other] of a.scene.bodies)if(a.partner===other)return b;
    return null
   },
   reach:script('reach'),grasp:script('grasp'),hug:script('hug'),letGo:script('letGo'),
   setGait:script('setGait'),walk:script('walk'),move:script('move'),turn:script('turn'),stop:script('stop'),
   dynamics:()=>this.closed?null:this.physics.read(),
   limits:script('limits'),gripBar:script('gripBar'),releaseBar:script('releaseBar'),
   schedule:script('schedule'),cancel:script('cancel'),
   interrupt:script('interrupt'),handoff:script('handoff')
  });
  try{
   if(typeof setup!=='function')throw TypeError('需要 export default function setup(actor)');
   environment?.install(this);
   this.call(setup,this.api);
   environment?.ready(this);
   if(this.mode==='waiting')this.emit('waiting')
  }catch(e){this.dispose();throw e}
 }
 call(fn,value){
  const result=fn(value);
  if(result?.then)throw TypeError('控制脚本须同步执行')
 }
 emit(name,value){
  this.tasks.signal(name);
  this.report({name,value,tick:this.clock});
  for(const fn of this.listeners.get(name)||[])this.call(fn,value)
 }
 facial(){
  return this.face??=new Face(this.physics.actor)
 }
 express(values,seconds){
  if(this.closed||!this.control)return false;
  return this.facial().set(values,seconds)
 }
 keyframes(options){
  if(!this.physics.live||this.physics.seated||this.clip||this.operation||this.physics.occupied||
    this.physics.actor.drag||this.physics.actor.r.pose.fixed.size||this.physics.actor.r.action.clip||
    this.physics.actor.r.extensions.anchorMotion||
    this.mode==='waking'||['brace','fallen','rising'].includes(this.phase))return false;
  const clip=new KeyClip(options);
  if(this.gait&&!clip.flight)return false;
  if(this.gait){
   this.gait.clear(true);this.gait=null;this.mode='balance';this.control.setAssist(false,false)
  }
  this.keyStats={peak:[0,0],both:0,force:0};
  this.clip=clip;this.emit('keysStart');return true
 }
 dropClip(){
  if(!this.clip)return;
  this.physics.api?.r4Begin(0);this.clip=null;this.keyStats.force=0
 }
 seated(duration,score){
  if(this.closed||this.control||this.physics.raised)return false;
  const recital=new Recital(this,duration,score);
  this.physics.seated=true;this.recital=recital;
  return this.start('balance')
 }
 start(mode){
  if(this.closed||this.control)return false;
  if(!this.recital)this.physics.seated=false;
  this.landing=null;
  this.physics.install();
  this.control=attach(this.body,{walkAssist:mode==='walking',transferAssist:mode==='waking',autoRise:mode==='waking'});
  this.mode=mode;this.phase=this.control.status.phase;this.guard=this.fallen=this.rising=false;
  this.since=this.clock;this.stable=this.rest=this.retries=this.resumeAt=0;
  this.steps=0;this.distance=0;this.emit(mode);
  return true
 }
 move(count,options,carry=false){
  if(this.physics.seated&&this.control)return false;
  if(this.clip||this.closed||this.physics.occupied||this.gait||(this.operation&&!(carry&&this.operation.portable))||this.mode==='waking')return false;
  const owner=this.commands,config=movement(count,options);
  if(this.composition.active&&config.runPose)return false;
  if(config.gait==='run'&&this.operation)return false;
  if(!this.control&&!this.start('balance'))return false;
  if(!owner.current()||!this.control||this.gait||(this.operation&&!carry))return false;
  if(this.phase==='fallen'||this.phase==='brace')return false;
  this.operation?.carry();
  this.control.setAssist(true,false);
  this.mode='walking';this.steps=this.distance=0;
  this.gait=new Forward(this.body,config,this.control,this.clock-this.since>=120&&this.phase==='stand',this.operation);
  this.emit('walking');return true
 }
 manipulate(kind,side,target){
  if(this.clip||this.closed||this.physics.occupied||this.gait||this.operation||this.mode==='waking')return false;
  if(kind==='reach'&&target===undefined)target=targetPoint(this.body,side);
  const op=new Manipulation(this.body,kind,side,target),owner=this.commands;
  if(!this.control&&!this.start('balance'))return false;
  if(this.recital||!owner.current()||!this.control||this.gait||this.operation)return false;
  if(this.phase==='fallen'||this.phase==='brace')return false;
  this.operation=op;
  this.emit(kind);return true
 }
 endOperation(event,value){
  this.operation.dispose();this.operation=null;
  this.emit(event,value)
 }
 fallForward(jump=false,catchStep=false){
  const d=this.physics.read();
  if(!d||this.mode!=='balance'||this.phase!=='stand'||this.physics.seated||
    this.clip||this.operation||this.gait||this.physics.occupied||this.physics.raised||
    Math.min(...d.feetN)<20)return false;
  this.leaning=this.clock;this.runner=catchStep==='run'?new Pursuit():null;
  this.twoSteps=catchStep===2||!!this.runner;
  if(this.twoSteps){this.trailingAir=this.leadingAir=this.extending=false;this.steps=this.distance=0;this.startZ=keyState(this.physics.api).pose.z}
  this.fallStage=catchStep?'hinge':jump?'load':'lean';
  return true
 }
 prepareFall(){
  const {api,actor:a,live}=this.physics;
  if(!live||a.drag||a.r.pose.fixed.size||a.r.action.clip||a.r.extensions.anchorMotion)
   return this.interrupt('手动接管');
  const {pose:q,height,speed}=keyState(api);
  if((this.fallStage!=='hold'&&this.clock-this.leaning>300)||q.pitch< -12||
    Math.abs(q.roll)>(['swing','hold'].includes(this.fallStage)?48:22))
   return this.interrupt('偏离前扑方向或超时');
  const d=this.physics.read();
  if(this.phase!=='stand'||q.pitch>=80||Math.max(...d.armFloorN)>10){
   this.clearLean();
   this.emit('fallRelease');
   return
  }
  if(this.twoSteps)this.distance=q.z-this.startZ;
  if(this.fallStage==='hinge'){
   if(q.pitch<=(this.runner?15:25))return api.r5Lean(this.runner?runLean:1);
   this.fallStage='swing';this.peakClearance=0;
   this.emit('catchStep',q.pitch);
   if(!this.leaning)return
  }
  if(this.fallStage==='swing'||this.fallStage==='hold'){
   if(this.runner)return this.runner.advance(this,api,d);
   if(this.twoSteps)return this.catchTwo(q,speed,height,d);
   // Two leg-length calibrations. Radians, joint servo requests only.
   const [hip,knee,extend,ankle,trail,spine,arms,reach,front,bend,toe,back,
    flex,heel,rest,side,twist,split,stance]=height>.8?
    [2.142,1.485,1.248,-0.049,0.373,-0.031,1.33,1.806,1.145,0.675,0.43,-0.437,0.135,-0.301,-0.025,-0.368,0.657,0.853,-0.186]:
    [2.327,1.558,1.273,-0.422,0.355,0.12,1.618,1.981,1.135,0.687,0.453,-0.627,0.083,-0.236,0.016,-0.45,0.481,1.219,-0.04];
   const hipAngle=q.leftHip*Math.PI/180;
   this.peakClearance=Math.max(this.peakClearance,d.clearance[0]);
   if(this.fallStage==='swing'&&this.peakClearance>.015&&d.feetN[0]>100&&
      q.leftHip-q.pitch-q.leftKnee/2>12){
    this.fallStage='hold';this.plantedAt=this.clock;
    this.emit('plant');
    if(!this.leaning)return
   }
   if(this.fallStage==='swing'&&hipAngle<reach){
    api.r5Catch(hip,hipAngle<extend?knee:.1,ankle,trail,.1,-.35,spine,arms,side,twist,split,0,0,0)
   }else{
    // Keep the split stance. Ease ankle feedback in after impact.
    const gain=this.fallStage==='hold'?Math.max(0,Math.min(1,(this.clock-this.plantedAt-46)/18)):0;
    const bank=gain*Math.max(-.14,Math.min(.14,(q.roll*.45+speed.roll*.14)*Math.PI/180));
    api.r5Catch(front,bend,toe+gain*(front-bend-.22-toe),back,flex,heel+gain*(-.7-heel),
     rest,.23,stance,0,0,bank-stance*gain,bank,
     this.fallStage==='hold'&&this.clock-this.plantedAt>140?1:0)
   }
   return
  }
  // Match native lean modes. Only measured rotation and contact switch stages.
  if(this.fallStage==='load'&&q.pitch>=32&&Math.min(q.leftKnee,q.rightKnee)>45){
   this.fallStage='push';this.emit('pushOff')
  }else if(this.fallStage==='push'&&d.floorN<1){
   this.fallStage='flight';this.emit('takeoff')
  }
  if(this.leaning)api.r5Lean({lean:1,load:2,push:3,flight:4}[this.fallStage])
 }
 // Short lead step, opposite leg through, then double support.
 // These are bounded joint motor demands (radians); contact determines
 // the handoffs. Keep tracking both feet after the second impact.
 catchTwo(q,speed,height,d){
  const api=this.physics.api,rad=Math.PI/180;
  const {lead,pass,brake,stand,settled}=height>.8?longLegs:shortLegs;
  const [hip,knee,extend,ankle,trail,backFoot,spine,arms,side,turn,lower]=lead;
  if(d.clearance[1]>.015)this.trailingAir=true;
  if(this.steps===0){
   if(d.clearance[0]>.015)this.leadingAir=true;
   if(!this.leadingAir||d.feetN[0]<=60){
    const lifting=q.leftHip*rad<extend;
    return api.r5Catch(lifting?hip:lower,lifting?knee:.12,ankle,trail,.1,backFoot,
     spine,arms,side,turn,.95,0,0,0)
   }
   this.steps=1;this.plantedAt=this.clock;this.emit('plant');
   if(!this.leaning)return
  }
  if(this.steps===1){
   const [support,bend,toe,open,fold,spread,twist,edge,reach,heel,rest,swing,
    push,drop,curl,split]=pass;
   if(!this.trailingAir||d.feetN[1]<=60){
    if(this.clock-this.plantedAt>100)return this.interrupt('右脚未接地');
    if(q.rightHip*rad>=open)this.extending=true;
    const tuck=!this.extending;
    return api.r5Catch(tuck?support:push,tuck?bend:drop,toe,tuck?2.33:reach,
     tuck?1.89:curl,tuck?-.48:heel,tuck?fold:rest,swing,spread,twist,split,edge,0,0)
   }
   this.fallStage='hold';this.steps=2;this.secondAt=this.clock;
   this.emit('secondPlant');
   if(!this.leaning)return
  }
  const [rear,flex,front,bent,width,bankRight,foot,lean,bankLeft]=brake;
  const [back,soft,forward,bend,stance,sole,torso]=stand;
  const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
  const age=this.clock-this.secondAt;
  const gain=height>.8?clamp((age-20)/63,0,1):clamp((age-52)/36,0,1);
  const mix=(a,b)=>a+gain*(b-a);
  const bank=clamp(.4*(q.roll*rad)+.13*(speed.roll*rad),-.16,.16);
  // Unload the spine gradually once both legs have absorbed the impact.
  const relief=height>.8?clamp((age-155)/95,0,1):clamp((age-126)/71,0,1);
  const relax=(a,b)=>a+relief*(b-a);
  const [hipL,kneeL,hipR,kneeR,wide,ankleR,body]=settled;
  const left=relax(mix(rear,back),hipL),k=relax(mix(flex,soft),kneeL);
  api.r5Catch(left,k,left-k-.1,relax(mix(front,forward),hipR),relax(mix(bent,bend),kneeR),
   relax(mix(foot,sole),ankleR),relax(mix(lean,torso),body),.23,relax(mix(width,stance),wide),
   0,0,relax(mix(bankLeft,-stance+bank),-wide+bank),mix(bankRight,bank),0)
 }
 clearLean(){
  if(!this.leaning)return false;
  this.physics.api?.r5Lean(0);this.runner=null;this.leaning=null;this.fallStage=null;return true
 }
 interrupt(reason){
  const unlinked=this.handLink?.release(reason);
  const layers=this.composition.clear(),motion=this.animation.stop()||layers;
  const lean=this.clearLean();
  const released=this.physics.release()||lean;
  if(!unlinked&&!motion&&!this.clip&&!this.face?.active&&!this.recital&&!released&&!this.operation&&!this.gait&&!this.tasks.busy)return false;
  this.dropClip();this.face?.clear();this.recital?.stop();
  this.tasks.reset();
  this.operation?.dispose();this.operation=null;
  if(this.gait)this.finish(reason,true);
  else this.emit('interrupted',reason);
  return true
 }
 transfer(name){
  const next=commands(this,name);
  this.commands=next;
  this.interrupt('控制权交接');
  if(next.current())this.emit('owner',name);
  return next
 }
 off(){
  this.handLink?.release('卸载');
  this.composition.clear();this.animation.stop();this.clearLean();
  const refresh=this.face?.active;
  this.dropClip();this.face?.clear();this.recital?.stop();
  if(refresh)this.physics.actor.r.surface.display(true);
  this.tasks.reset();
  this.physics.release();this.physics.detach();
  if(!this.control)return;
  this.operation?.dispose();this.operation=null;
  this.gait?.clear(true);this.gait=null;
  if(this.protecting&&this.phase==='fallen'&&!this.closed)this.landing=new Landing(this.body);
  this.control.detach();this.control=null;
  this.mode=this.phase='passive';this.guard=false;this.resumeAt=0;this.emit('off')
 }
 dispose(){
  this.closed=true;this.landing=null;this.queue=[];this.listeners.clear();this.off();this.environment?.dispose()
 }
 send(message){
  if(!this.closed)this.queue.push(message)
 }
 before(){
  this.clock++;
  for(const msg of this.queue.splice(0))this.emit('message',msg);
  if(this.landing&&!this.landing.prepare())this.landing=null;
  if(this.resumeAt&&this.clock>=this.resumeAt&&this.control){
   this.control.resume();this.resumeAt=0
  }
  if(this.physics.touching&&(this.physics.actor.drag||this.physics.actor.r.pose.fixed.size))this.physics.release();
  if(this.listeners.has('physics')&&this.control&&this.commands.owner==='script')
   for(const fn of this.listeners.get('physics'))this.call(fn,this.clock*fixedDelta);
  if(this.animation.active){
   const a=this.physics.actor;
   if(a.drag||a.r.pose.fixed.size||a.r.extensions.anchorMotion)this.interrupt('手动接管')
  }
  if(this.leaning)this.prepareFall();
  if(this.clip){
   const a=this.physics.actor;
   if(!this.physics.live||a.drag||a.r.pose.fixed.size||a.r.action.clip||a.r.extensions.anchorMotion)this.interrupt('手动接管');
   else if(!this.clip.prepare(this.physics.api)){
    this.dropClip();this.emit('keysEnd')
   }
  }
  this.tasks.tick();this.recital?.prepare();this.face?.step();
  const op=this.operation,problem=op?.prepare();
  if(problem)this.interrupt(problem);
  const moving=this.gait,wasBlocked=moving?.obstacle;
  const reason=moving?.prepare();
  if(!wasBlocked&&moving?.obstacle)this.emit('obstacle',moving.obstacle.kind);
  if(reason&&moving===this.gait)this.finish(reason);
  this.composition.prepare()
 }
 finish(reason,forced=false){
  if(!forced&&!['complete','stopped','blocked'].includes(reason))return this.interrupt(reason);
  this.gait.clear(true);this.gait=null;this.mode='balance';
  this.control.setAssist(false,false);
  if(!forced&&['complete','stopped','blocked'].includes(reason))this.emit(reason);
  else this.emit('interrupted',reason)
 }
 get done(){return this.environment?.done}
 after(){
  this.advance();
  this.environment?.after(this)
 }
 advance(){
  if(this.landing&&!this.landing.settle())this.landing=null;
  this.recital?.clear();this.gait?.clear();this.operation?.clear();
  if(!this.control)return;
  const status=this.control.status;
  if(status.state==='fallback')throw Error(status.reason||'主动控制回退');
  if(this.resumeAt)return;
  if(this.composition.active)this.composition.after();
  if(this.listeners.has('contact'))this.physics.contact();
  if(!this.control)return;
  if(this.animation.active){
   this.phase=status.phase;
   this.animation.after();
   return
  }
  if(this.clip&&this.physics.live){
   const {support,force,both}=keyState(this.physics.api),m=this.keyStats;
   m.force=force;
   m.both+=both;
   support.forEach((n,i)=>m.peak[i]=Math.max(m.peak[i],n))
  }
  this.phase=this.physics.occupied?'hang':status.phase;
  if((this.composition.active||this.clip||this.recital||this.tasks.busy)&&['brace','fallen','rising'].includes(status.phase))this.interrupt('失衡保护');
  if(!this.control)return;
  if(this.operation?.frame){
   const result=this.operation.measure(status);
   if(result){
    if(result[0]==='interrupted')this.interrupt(result[1]);
    else if(result[0]==='released')this.endOperation(...result);
    else this.emit(...result);
    if(!this.control)return
   }
  }
  if(this.gait){
   const moving=this.gait;
   const prior=moving.steps;
   const reason=moving.measure(status);
   this.steps=moving.steps;this.distance=moving.progress;
   if(prior!==this.steps)this.emit('step',this.steps);
   if(reason&&this.gait===moving)this.finish(reason);
   if(!this.control)return
  }
  if(this.mode==='waking'){
   this.waking(status);return
  }
  if(status.phase==='brace'&&!this.guard){this.guard=true;this.emit('brace')}
  if(status.phase==='fallen'||(this.guard&&status.phase==='stand')){
   if(this.phase==='fallen'&&!this.guard&&this.fallen)return;
   this.guard=false;this.fallen=true;this.protecting=true;
   try{this.emit('protected')}finally{this.protecting=false}
  }else this.fallen=false
 }
 waking(status){
  // Only allow recovery while waking. Do not confuse a prone handoff with
  // a new fall after the actor has regained support.
  this.stable=status.phase==='stand'&&!status.busy&&!status.recovering?this.stable+1:0;
  if(this.stable>=45){
   this.control.setRecovery(false);this.control.setAssist(false,false);
   this.mode='balance';this.emit('awake');return
  }
  if(status.recovering&&!this.rising)this.emit('rising');
  this.rising=status.recovering;
  this.rest=status.phase==='fallen'?this.rest+1:0;
  // A trapped tail can prevent the planner from certifying torso support.
  // Briefly let the same passive joints settle before another native fit.
  if(this.rest>=180&&this.retries<3){
   this.control.pause();this.resumeAt=this.clock+[3,12,90][this.retries++]+1;
   this.rest=0;this.emit('retry',this.retries)
  }
  if(this.clock-this.since>2400&&!status.recovering){
   this.off();this.emit('interrupted','苏醒未能站稳，可重新发送 wake')
  }
 }
 get state(){
  const gait=this.gait,braking=!!gait&&(!!gait.result||gait.time>gait.brake);
  return {mode:this.mode,layers:this.composition.state,motion:this.animation.state,environment:this.environment?.state,gait:gait?.style.gait,runMix:braking?0:gait?.runMix??0,braking,runWeight:gait?.keyWeight??0,
   waitingForPlant:!!gait&&!braking&&(gait.pending?.gait==='run'||(gait.style.gait==='run'&&!gait.steps&&!gait.rolling)),
   decelerating:!!gait?.stopAtPlant,hipTwist:gait?.style.hipTwist??0,
   cue:this.cue,guide:this.keyStats,keyframes:!!this.clip||!!gait?.keyWeight||!!gait?.style.frames&&!gait?.load&&!braking,dynamics:this.physics.read(),
   tasks:this.tasks.state,operation:this.operation?.state,owner:this.commands.owner,
   phase:this.phase,steps:this.steps,distance:this.distance,solver:this.body.solver}
 }
}

// Two-step recovery. Lead, pass, impact absorption and standing demands.
const longLegs={
 lead:[1.598,1.604,1.122,-0.307,0.31,-0.296,0.177,0.464,-0.302,0.421,1.622],
 pass:[0.801,0.859,0.059,2.016,-0.036,-0.291,0.729,0.05,2.002,0.514,-0.492,1.08,0.836,1.397,-0.08,-0.595],
 brake:[-0.41,0.271,1.56,0.787,-0.147,-0.068,0.655,0.031,-0.244],
 stand:[-0.495,0.273,1.044,0.572,0.02,-0.078,0.138],
 settled:[-0.476,0.146,1.088,0.492,-0.046,-0.121,-0.083]
};
const shortLegs={
 lead:[1.437,1.173,1.233,-0.486,0.26,-0.502,0.191,0.033,-0.541,0.636,1.458],
 pass:[0.695,0.769,0.096,1.827,-0.16,-0.366,0.357,0.201,1.99,0.592,-0.413,0.714,0.833,1.653,0.198,-1.979],
 brake:[-0.393,0.274,1.156,1.077,0.01,0.053,0.721,-0.323,-0.009],
 stand:[-0.536,0.184,0.836,0.915,0.007,-0.066,-0.105],
 settled:[-0.503,0.219,0.87,0.896,-0.012,0.009,0.03]
};
