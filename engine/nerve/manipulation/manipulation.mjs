import {access,vec} from '../../../dist/nerve/native/host.mjs';
import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
import {add,sub,mix,scale,distance,length,local,arms,shoulders,ease,reference} from '../control/arms.mjs';

const holders=new WeakMap(),stands=new WeakMap();
const sideOf=i=>i===0?1:-1;
const velocity=q=>scale(sub(q.p,q.old),1/fixedDelta);
const capped=(v,limit)=>scale(v,Math.min(1,limit/(length(v)||1)));

// Only the sandbox's own stand may be unlocked on pickup. A pin created
// later by the user has a different lock object and must remain untouched.
export function sampleItem(world,body,hug=false){
 const a=access(body),r=a.r;
 const [x,y,z]=add(shoulders(r),local(r,hug?0:.2,-.19,hug?.46:.44));
 const item=world.addBall({x,z,height:Math.max(0,y-1),radius:hug?.13:.075,mass:hug?.55:.26});
 item.freeze(0);
 const o=a.scene.bodies.get(item);
 stands.set(item,o.r.pose.locks.get(o.r.top));
 return item
}
export function targetPoint(body,side){
 const r=access(body).r;
 return add(shoulders(r),local(r,side==='left'?.19:-.19,-.11,.37))
}
export class Manipulation {
 constructor(body,kind,side,target){
  this.actor=access(body);this.body=body;this.kind=kind;
  if(!['left','right'].includes(side))throw RangeError('手臂须为 left 或 right');
  if(kind==='reach')this.point=vec(target);
  else{
   const other=this.actor.scene.bodies.get(target);
   if(!other||body===target)throw Error('目标必须是同一世界中的其他物体');
   if(!other.r.ball&&kind!=='hug')throw Error('单手抓取需要球形物体');
   this.object=target;this.other=other;
   this.center=other.r.ball?other.r.top:other.r.trunk.chest
  }
  this.limbs=arms(this.actor.r);
  this.indices=kind==='hug'?[0,1]:[side==='left'?0:1];
  this.time=this.stable=this.lost=this.age=0;this.error=null;
  this.stage='approach';this.curl=0
 }
 clear(){
  const ext=this.actor.r.extensions;
  if(ext.anchorMotion===this.frame)delete ext.anchorMotion
 }
 dispose(){
  this.clear();
  if(this.object&&holders.get(this.object)===this){
   if(this.other.coupling===this.coupling)delete this.other.coupling;
   holders.delete(this.object)
  }
 }
 release(){
  if(this.stage==='release')return false;
  this.dispose();this.stage='release';this.age=0;
  return true
 }
 get state(){return {action:this.kind,stage:this.stage,error:this.error}}
 // Generate offsets in the actor's moving chest frame. Approach from outside
 // before closing the two arms, so the palms don't sweep through the target.
 offset(i,open=0){
  const radius=this.center.radius;
  const side=sideOf(i),palm=.084;
  if(this.kind==='hug')return local(this.actor.r,side*(radius+palm+.1*open),0,.035-.1*open);
  return local(this.actor.r,side*(radius+palm)*.68,-.015,-(radius+palm)*.73)
 }
 blocked(){
  const a=this.actor,o=this.other;
  if(a.drag||a.r.pose.fixed.size||a.r.action.clip||a.r.extensions.anchorMotion)return '手动操作或其他驱动';
  if(!o)return;
  if(!o.r.ball&&['brace','fallen','rising'].includes(o.r.drive.phase))return '同伴失衡';
  if(a.scene.bodies.get(this.object)!==o)return '目标已移除';
  if(o.drag||o.r.pose.fixed.size&&(!stands.has(this.object)||o.r.pose.locks.get(o.r.top)!==stands.get(this.object)))return '目标由外部控制';
  if(holders.has(this.object)&&holders.get(this.object)!==this)return '目标已被占用'
 }
 get portable(){
  return this.stage==='holding'&&!!this.other?.r.ball
 }
 get readyToCarry(){
  return this.age>=90&&this.error<.042&&distance(this.center.p,this.destination)<.05
 }
 // Keep the lift in world coordinates until gait takes over. From then on
 // the loaded arm follows the chest, including yaw and shoulder sway.
 carry(){
  if(this.carried)return;
  const r=this.actor.r,delta=sub(this.destination,shoulders(r));
  this.carried=r.trunk.torso().map(axis=>axis.reduce((sum,v,i)=>sum+v*delta[i],0));
  this.travel=0
 }
 prepare(){
  const reason=this.blocked();if(reason)return reason;
  const {r}=this.actor;
  this.time++;this.age++;
  const letting=this.stage==='release',holding=this.stage==='holding';
  const weight=letting?1-ease(this.age/40):1;
  const targets=[];
  if(!this.start)this.start=this.limbs.map(l=>l.d.p.slice());
  if(this.carried){
   const [x,y,z]=this.carried;
   const clearance=this.kind==='hug'?.065*ease(++this.travel/40):0;
   this.destination=add(shoulders(r),local(r,x,y,z+clearance))
  }
  const center=holding&&this.other?.r.ball?
   mix(this.pickup,this.destination,ease(this.age/90)):this.center?.p;
  for(const i of this.indices){
   const l=this.limbs[i],s=sideOf(i);
   let goal;
   if(letting)goal=add(this.last?.get(i)||l.d.p,local(r,s*.09*ease(this.age/22),0,-.025));
   else{
    const target=this.point||add(center,this.offset(i,1-ease((this.time-62)/55)));
    if(distance(l.a.p,target)>l.l1+l.l2+l.tip.end.length+.07)return '超出手臂可达范围';
    const t=ease(this.time/(this.kind==='hug'?100:85));
    goal=mix(this.start[i],target,t);
    if(!this.point)goal=add(goal,local(r,s*.08*Math.sin(Math.PI*t),0,0))
   }
   targets.push([i,goal])
  }
  if(!letting)this.last=new Map(targets);
  if(holding&&this.other?.r.ball){
   const fault=this.grip();if(fault)return fault
  }
  const close=holding?(this.point ? .08 : this.kind==='hug' ? .42 : .82):0;
  this.curl+=(close-this.curl)*.12;
  this.frame=reference(r,targets,this.curl,weight);
  r.extensions.anchorMotion=this.frame
 }
 grip(){
  const q=this.center;
  // A bounded spring couples actual palm and object velocities. Equal
  // reactions are submitted through the host's one-step force queue.
  const loads=[];
  for(const i of this.indices){
   const hand=this.limbs[i].d;
   const gap=sub(sub(hand.p,this.offset(i)),q.p);
   if(length(gap)>.16)return '抓取脱离';
   const k=1100/this.indices.length;
   const damping=1.4*Math.sqrt(k/q.w/this.indices.length);
   const force=capped(add(scale(gap,k),scale(sub(velocity(hand),velocity(q)),damping)),24);
   loads.push([hand,force])
  }
  for(const [hand,force] of loads){
   this.object.applyForce(0,force);
   this.body.applyForce(this.actor.r.body.indexOf(hand),scale(force,-1))
  }
 }
 measure(status){
  if(['brace','fallen','rising'].includes(status.phase))return ['interrupted','失衡保护'];
  if(this.stage==='release')return this.age>=40?['released']:null;
  let error=0;
  for(const i of this.indices){
   const hand=this.limbs[i].d;
   const target=this.point||add(this.center.p,this.offset(i));
   error=Math.max(error,distance(hand.p,target))
  }
  this.error=error;
  if(this.stage==='holding'){
   this.lost=error>.115?this.lost+1:0;
   if(this.lost>10)return ['interrupted','目标离开'];
   return
  }
  // Confirm both hands independently, including the original 12 mm
  // contact margin around the 77 mm palm capsule.
  const touching=this.point||this.indices.every(i=>
   distance(this.limbs[i].d.p,this.center.p)<=this.center.radius+.089);
  const close=touching&&error<(this.point ? .032:.042)&&status.motion===1;
  this.stable=close?this.stable+1:0;
  if(this.time>300)return ['interrupted','未到达目标'];
  if(this.stable<8)return;
  if(this.other){
   if(holders.has(this.object))return ['interrupted','目标已被占用'];
   holders.set(this.object,this);
   if(this.other.r.ball){
    const hands=new Set(this.indices.flatMap(i=>[this.limbs[i].c,this.limbs[i].d]));
    this.other.coupling=this.coupling={owner:this.actor,hands}
   }
   this.pickup=this.center.p.slice();
   this.destination=add(this.pickup,local(this.actor.r,0,this.kind==='hug'?.03:.13,this.kind==='hug'?-.036:-.035));
   if(stands.has(this.object)){
    if(this.other.r.pose.locks.get(this.center)===stands.get(this.object))this.object.unfreeze(0);
    stands.delete(this.object)
   }
  }
  this.stage='holding';this.age=0;
  return [this.kind==='reach'?'reached':this.kind==='hug'?'hugged':'grasped']
 }
}

// Set a facing pose only on fresh, unstepped sandbox bodies, before fitting
// either native solver. Never rotate a live body to manufacture an embrace.
export function facingPair(first,second){
 const a=access(first),b=access(second);
 if(a===b||a.scene.bodies!==b.scene.bodies||a.stepped||b.stepped||a.control||b.control)
  throw Error('面对面布局需要同一场景中刚重置的两名角色');
 a.partner=b;b.partner=a;
 const {x,z}=b.spawn;
 for(const node of b.r.P){
  node.p=[2*x-node.p[0],node.p[1],2*z-node.p[2]];
  node.old=node.p.slice()
 }
}
