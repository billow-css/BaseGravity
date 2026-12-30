// A grip joins two live Programs. Sample both before the shared world step.
// Only palm observations cross the boundary; neither clock drives the other.
import {access} from '../../../dist/nerve/native/host.mjs';
import {fixedDelta as dt} from '../../../dist/nerve/native/soma.mjs';
import {arms,add,sub,scale,mix,length,ease} from '../control/arms.mjs';

const clamp=(v,l,h)=>Math.min(h,Math.max(l,v));
const cap=(v,r)=>scale(v,Math.min(1,r/(length(v)||1)));
const zero=[0,0,0];
const deg=Math.PI/180;
const forbidden=p=>p.closed||!p.physics.live||p.commands.owner!=='script'||p.operation||p.recital||
 p.physics.occupied||p.physics.actor.r.extensions.anchorMotion||p.leaning||p.physics.actor.drag||p.physics.actor.r.pose.fixed.size||
 ['brace','fallen','rising'].includes(p.phase);
function end(body,i){
 const a=access(body),arm=arms(a.r)[i];
 return {a,i,body,arm,index:a.r.body.indexOf(arm.d),side:i?'right':'left'}
}
// Invert spread, shoulder and elbow in the moving chest basis. Send only
// local joint requests, so a follower never needs a Cartesian root servo.
function reach(e,goal,w,curl){
 const {p,i,arm,a}=e,j=11+7*i,k=28+5*i;
 const delta=sub(goal,arm.a.p);
 const [x,y,z]=a.r.trunk.torso().map(axis=>delta.reduce((s,v,n)=>s+v*axis[n],0));
 const u=length(sub(arm.b.p,arm.a.p)),v=length(sub(arm.d.p,arm.b.p));
 const bend=Math.acos(clamp((x*x+y*y+z*z-u*u-v*v)/(2*u*v),-.65,.989));
 // A rolled humerus turns the bend plane too. Invert that plane first
 // so the follower can turn the palm in without displacing the grip.
 const twist=i?-deg*(49+22*ease((.88-bend)/.66)):0;
 const side=v*Math.sin(bend)*Math.sin(twist);
 const down=Math.sqrt(Math.max(1e-6,x*x+y*y-side*side));
 const offset=Math.atan2(v*Math.sin(bend)*Math.cos(twist),u+v*Math.cos(bend));
 const spread=Math.atan2(x,-y)-Math.atan2(side,down);
 const flex=i?deg*9*ease((.82-bend)/.6):0;
 const want=[Math.atan2(z,down)-offset,bend,i?-spread:spread,0,0,twist,flex,0];
 const row=e.rows??=new Float64Array(160);
 if(p.composition.active)row.set(p.composition.rows);
 else row.fill(0);
 if(!e.prev){
  const state=p.api.keyState().pose;
  e.prev=[state[e.side+'Arm'],state[e.side+'Elbow'],state[e.side+'Spread'],0,0,0,0,0].map(x=>x*deg)
 }
 for(const [n,id] of [j,j+1,23+i,k,k+1,k+2,k+3,k+4].entries()){
  const step=clamp(.18*(want[n]-e.prev[n]),-.045,.045);
  e.prev[n]+=step;
  row[id]=e.prev[n];row[id+40]=step*.50/dt;row[id+80]=w;row[id+120]=0
 }
 p.composition.digits[i]=[.54,.65,.75,.79,.83].map(b=>({weight:w,bend:b*curl}));
 const api=p.physics.api;
 new Float64Array(api.memory.buffer,api.buffer(),160).set(row);
 api.r6Mix(1)
}

export class HandLink{
 constructor(leader,follower,{span=.11}={}){
  if(!Number.isFinite(span)||span<.08||span>.20)throw RangeError('手掌间距超出范围');
  this.span=span;
  // The follower cups the leading hand slightly from below.
  this.line=cap([.9,-.32,-.38],1);
  const a=access(leader),b=access(follower);
  if(a===b||a.scene.bodies!==b.scene.bodies||a.partner||b.partner)
   throw Error('牵手需要同一场景中两名独立角色');
  this.ends=[end(leader,0),end(follower,1)];
  a.partner=b;b.partner=a;
  for(const e of this.ends)e.a.palmPatch={self:e.arm.d,other:this.ends[1-e.i].arm.d,span};
  this.stage='idle';this.age=0;this.force=zero;this.error=0
 }
 palmWeight(p,i){
  return this.ends[i]?.p===p?ease(this.age/90):0
 }
 bind(p){
  const e=this.ends.find(x=>x.body===p.body);
  if(!e||e.p)throw Error('角色未参与牵手或重复绑定');
  e.p=p;p.handLink=this;
  const owner=e.owner=p.commands;
  return Object.freeze({
   role:e.i?'follow':'lead',side:e.side,
   hold:()=>owner.current()&&this.join(e),
   release:()=>owner.current()&&this.release('松开'),
   read:()=>owner.current()?{stage:this.stage,following:!!this.moving,force:scale(this.force,e.i?1:-1),
    gap:this.error,reason:this.reason}:null
  })
 }
 join(e){
  if(this.stage!=='idle'||forbidden(e.p)||e.ready)return false;
  e.ready=true;
  if(this.ends.every(o=>o.ready))this.stage='reach';
  return true
 }
 release(reason){
  if(this.stage==='released')return false;
  this.stage='released';this.reason=reason;this.force=zero;
  for(const e of this.ends){
   const p=e.p;
   if(!p)continue;
   if(p.handLink===this)p.handLink=null;
   if(this.course&&e.a.r.extensions.course===this.course)e.a.r.extensions.course=null;
   if(e.i&&this.moving&&p.control&&!p.gait){
    // Drop the grip immediately, but keep the same bounded balance
    // couple through the current landing and any recovery steps.
    if(e.owner.current())this.landing=p.commands;
    else p.control.setAssist(false,false);
    p.physics.api?.r3Stride(0,0,0,0,1,1,1,-1,0,0,0,0,0,0,0)
   }
   if(e.prev)p.composition.digits[e.i]=[]
  }
  this.moving=false;
  for(const {p} of this.ends)if(p&&!p.closed)p.emit('unlink',reason);
  return true
 }
 dispose(){
  this.release('卸载');
  this.disposed=true;
  for(const e of this.ends)if(e.a.partner===this.ends[1-e.i].a){delete e.a.palmPatch;delete e.a.partner}
 }
 prepare(){
  if(this.stage==='idle'||this.stage==='released')return;
  const [A,B]=this.ends;
  if(this.ends.some(e=>forbidden(e.p))||B.p.clip||B.p.gait||B.p.animation.active)
   return this.release('控制权交接');
  const first=A.p.api.dynamics(),second=B.p.api.dynamics();
  const a=first.left.palm,b=second.right.palm;
  const [x,y,z]=A.body.position;
  const gap=scale(this.line,this.span);
  const target=[x+.455,y+.184,z-.078];
  const error=sub(add(a,gap),b);
  this.error=length(error);
  const w=ease(++this.age/90);
  if(this.stage==='reach'){
   if(this.age>96&&this.error<.066&&length(sub(a,b))<this.span+.008){
    this.stage='held';this.started=this.age;
    this.origin=a.slice();this.base=B.body.position;
    this.palm=a.slice();this.rest=a.slice();this.rate=zero;this.quiet=0;
    this.steps=B.p.control.status.steps;
    for(const {p} of this.ends){
     if(this.stage!=='held')return;
     p.emit('linked')
    }
    if(this.ends.some(e=>forbidden(e.p))||B.p.clip||B.p.gait||B.p.animation.active)
     return this.release('控制权交接')
   }else if(this.age>250)return this.release('无法接触')
  }
  if(this.stage==='released')return;
  const held=this.stage==='held';
  if(held&&this.error>.19)return this.release('超出臂展');
  const curl=held?ease((this.age-this.started)/24):0;
  const reachTo=add(target,gap);
  reach(A,target,w,curl);
  reach(B,held?add(a,gap):reachTo,w,curl);
  if(!held)return;
  const relative=this.prev?scale(sub(error,this.prev),1/dt):zero;
  this.prev=error;
  this.force=cap(add(scale(error,1050),scale(relative,29)),48);
  for(const e of this.ends)e.body.applyForce(e.index,scale(this.force,e.i?1:-1));
  // The body lead is an intention input with zero applied force. Derive it
  // from the gripped hand, never the leader's route, clock or root target.
  const pos=B.body.position;
  const prior=this.palm;
  this.palm=mix(prior,a,.073);
  this.rate=mix(this.rate,scale(sub(this.palm,prior),1/dt),.075);
  const speed=Math.hypot(this.rate[0],this.rate[2]);
  if(!this.moving){
   const drift=sub(this.palm,this.rest);
   if(Math.hypot(drift[0],drift[2])<.068||speed<.17)return;
   this.moving=true;this.landing=null;this.stable=0;
   B.p.control.setAssist(true,false)
  }
  const d=sub(this.palm,this.origin);
  const desired=add(this.base,[d[0]*.55,0,d[2]]);
  const delta=cap(sub(desired,pos),.39);
  this.quiet=speed<.155&&Math.hypot(delta[0],delta[2])<.29?this.quiet+1:0;
  if(this.quiet>=10){
   this.moving=false;this.quiet=0;this.rest=this.palm;
   this.landing=B.p.commands;
   B.p.physics.api.r3Stride(0,0,0,0,1,1,1,-1,0,0,0,0,0,0,0);
   return
  }
  this.course=add(pos,delta);
  B.a.r.extensions.course=this.course;
  B.p.physics.api.r3Stride(.04,0,.9,0,1,1,1,-1,0,0,0,0,Math.min(.75,speed),1,0)
 }
 after(){
  const B=this.ends[1];
  if(!this.started||this.disposed||!B.owner.current()||!B.p.control||B.p.gait)return;
  if(this.stage==='released'&&!this.landing)return;
  if(this.landing===B.p.commands){
   const quiet=B.p.phase==='stand'&&Math.min(...B.p.api.dynamics().feetN)>35;
   this.stable=quiet?(this.stable||0)+1:0;
   if(this.stable>=30){
    this.stable=0;this.landing=null;B.p.control.setAssist(false,false)
   }
  }
  const pos=B.body.position;
  B.p.distance=Math.hypot(pos[0]-this.base[0],pos[2]-this.base[2]);
  const count=B.p.control.status.steps-this.steps;
  if(count!==B.p.steps){B.p.steps=count;B.p.emit('step',count)}
 }
}
