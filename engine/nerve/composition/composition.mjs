// The gait planner still owns the base pose. Stack independent, local
// angular references over it, then send a single motor request per axis.
import {fixedDelta as dt} from '../../../dist/nerve/native/soma.mjs';
import {worldVMD} from '../../../dist/nerve/native/vmd.mjs';
import {joints,curve,interpolate} from './keys.mjs';
import {bounded,rad} from '../control/sense.mjs';

const groups={
 torso:[20,21,22],head:[25,26,27],
 leftChain:[11,12,23,28,29,30,31,32],rightChain:[18,19,24,33,34,35,36,37],
 leftForearm:[12,31,32],rightForearm:[19,36,37],
 leftLeg:[6,7,8,9,10,38],rightLeg:[13,14,15,16,17,39]
};
groups.arms=[...groups.leftChain,...groups.rightChain];
groups.upper=[...groups.arms,...groups.torso,...groups.head];
const bits=new Uint8Array(40);
for(const [name,bit] of Object.entries({leftChain:1,leftLeg:2,rightChain:4,rightLeg:8,torso:16,head:32}))
 for(const j of groups[name])bits[j]=bit;
function mask(list){
 if(!Array.isArray(list)||!list.length)throw TypeError('需要非空关节列表');
 const ids=new Set();
 for(const name of list){
  if(typeof name!=='string')throw TypeError('关节名称须为字符串');
  const j=joints.indexOf(name);
  if(Object.hasOwn(groups,name))for(const i of groups[name])ids.add(i);
  else if(j>=6)ids.add(j);
  else throw RangeError('未知或非局部关节 '+name)
 }
 return [...ids]
}
const ease=u=>u*u*(3-2*u);
const strength=w=>bounded(w,0,1,'图层权重');
const span=s=>bounded(s,0,5,'淡变秒数');
const clampSpeed=x=>Math.max(-9,Math.min(9,x));
function animation(p,handle,axes){
 const {source,hooks}=p.animation.lookup(handle);
 const {r,model}=p.physics.actor;
 const g={arms:r.limits.filter(l=>!l.isLeg),legs:r.limits.filter(l=>l.isLeg),nodes:r.body};
 const state={r,model,g},ctx={state,model,body:p.body,origin:r.origin().slice(),correction:false};
 // The sampler binds PMX before calling sample. Never register this clip
 // with r.action: that path would also transfer support and root motion.
 const clip=ctx.clip={time:0,playing:false,weight:1,fullBody:false,sample:t=>source.sample(t,ctx)};
 const prev=new Float64Array(40);
 let fresh=true;
 return {name:handle.name,duration:handle.duration,hooks,handle,
  sample(t,api,write){
   clip.time=t;
   const {packet}=worldVMD.sample(state,clip,0);
   if(packet.length!==83||!packet.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6))
    throw Error('局部动画采样无效');
   const buf=new Float64Array(api.memory.buffer,api.buffer(),123);
   buf.set(packet);buf.set(prev,83);
   const ptr=api.r6Project(+fresh);
   const target=new Float64Array(api.memory.buffer,ptr,40);
   for(const j of axes){
    if(!(bits[j]&packet[0]))continue;
    // Rate-limit large seeks and wrap seams without advancing the source.
    const angle=fresh?target[j]:prev[j]+dt*clampSpeed((target[j]-prev[j])/dt);
    write(j,angle,fresh?0:clampSpeed((angle-prev[j])/dt));
    prev[j]=angle
   }
   fresh=false
  }}
}
function authored(tracks){
 const curves=Object.entries(tracks).map(([key,keys])=>{
  const finger=/^(left|right)(Thumb|Index|Middle|Ring|Pinky|Curl)$/.exec(key);
  if(!finger)return curve(key,keys,'reference',undefined,true);
  const side=finger[1]==='left'?0:1;
  const n=['Thumb','Index','Middle','Ring','Pinky','Curl'].indexOf(finger[2]);
  const c=curve('nod',keys.map(([time,x])=>[time,strength(x)/rad]),'reference',undefined,true);
  return {...c,j:40+side*6+n}
 });
 if(!curves.length)throw RangeError('空关键帧图层');
 return {name:'关键帧',duration:Math.max(...curves.map(c=>c.rows.at(-1).time)),
  sample(t,api,write){
   for(const {j,rows} of curves){
    if(t<rows[0].time)continue;
    const i=rows.findIndex(b=>b.time>t);
    const [x,v]=i<0?[rows.at(-1).x,0]:interpolate(rows[i-1],rows[i],t);
    write(j,x,v)
   }
  }}
}
function layer(p,id,{clip,tracks,passive,mask:selection,loop=false,speed=1,weight=1,fade=.22,priority=0,sync=false}){
 if(typeof id!=='string'||!id.trim())throw TypeError('图层需要名称');
 if([clip,tracks,passive].filter(x=>x!==undefined).length!==1)throw TypeError('每层只接受一种来源');
 if(typeof loop!=='boolean'||(!clip&&selection!==undefined))throw TypeError('请检查循环和关节列表');
 if(!Number.isSafeInteger(priority)||typeof sync!=='boolean'||sync&&(!p.animation.active||speed!==1))
  throw RangeError('优先级须为整数，同步层需要正在播放的主动画和默认速度');
 bounded(speed,.05,4,'播放速度');strength(weight);span(fade);
 const source=clip?animation(p,clip,mask(selection)):tracks?authored(tracks):
  {name:'被动',duration:Infinity,axes:mask(passive)};
 return {id,source,loop,speed,priority,sync,age:0,frame:0,cycle:0,last:-1,fade,
  value:fade?0:weight,from:0,to:weight,ramp:0,remove:false}
}
export class Composition{
 constructor(p){
  this.p=p;this.stack=new Map();this.rows=new Float64Array(160);this.digits=[[],[]]
 }
 get active(){return this.stack.size>0}
 get occupied(){
  if(!this.active)return [];
  const result=[];
  for(const [i,names] of [['leftChain'],['rightChain'],['leftLeg','rightLeg','torso'],['head']].entries()){
   if(this.digits[i]?.some(d=>d.weight>0)||names.some(k=>groups[k].some(j=>this.rows[80+j]||this.rows[120+j])))
    result.push(i)
  }
  return result
 }
 get state(){
  return Array.from(this.stack.values(),l=>({id:l.id,name:l.source.name,frame:l.frame,
   cycle:l.cycle,priority:l.priority,sync:l.sync,weight:l.value,removing:l.remove}))
 }
 add(id,options){
  const p=this.p,a=p.physics.actor,r=a.r;
  if(this.stack.has(id)||this.stack.size>=16||p.recital||p.clip||p.operation||
   p.physics.occupied||p.physics.raised||p.gait?.runPose||p.gait?.pending?.runPose||
   p.mode==='waking'||a.drag||r.pose.fixed.size||(r.action.clip&&r.action.clip!==p.animation.active?.clip)||r.extensions.anchorMotion||
   ['brace','fallen','rising'].includes(p.phase))return false;
  const item=layer(p,id,options);
  if(!p.control||!p.physics.api?.r6Mix)return false;
  this.stack.set(id,item);p.emit('layerStart',id);return true
 }
 weight(id,value,seconds=.2,remove=false){
  const l=this.stack.get(id);
  if(!l)return false;
  strength(value);span(seconds);
  Object.assign(l,{from:l.value,to:value,fade:seconds,ramp:0,remove});
  if(!seconds){
   l.value=value;
   if(remove)this.end(l)
  }
  return true
 }
 end(l){
  if(this.stack.get(l.id)!==l)return;
  this.stack.delete(l.id);
  if(!this.active)this.digits=[[],[]];
  this.p.emit('layerEnd',l.id)
 }
 clear(){
  if(!this.active)return false;
  this.stack.clear();this.digits=[[],[]];this.p.physics.api?.r6Mix(0);return true
 }
 prepare(){
  if(!this.active)return;
  const p=this.p,{actor:a,api,live}=p.physics;
  if(!live||a.drag||a.r.pose.fixed.size||(a.r.action.clip&&a.r.action.clip!==p.animation.active?.clip)||a.r.extensions.anchorMotion){
   p.interrupt('手动接管');return
  }
  const row=this.rows;
  row.fill(0);
  this.digits=[[],[]];
  for(const l of [...this.stack.values()].sort((a,b)=>a.priority-b.priority)){
   const {source:s,speed,loop}=l;
   const u=l.fade?Math.min(1,++l.ramp*dt/l.fade):1;
   l.value=l.from+(l.to-l.from)*ease(u);
   l.age++;
   const base=p.animation.active;
   if(l.sync&&base){
    if(base!==l.base){
     l.last=base.clip.time?Math.floor(base.clip.time*base.speed*30+1e-7):-1;l.base=base
    }
    l.time=(base.clip.time+dt)*base.speed
   }else{
    if(l.sync&&!l.remove)this.weight(l.id,0,.17,true);
    l.time=l.sync?(l.time??0):l.age*dt*speed
   }
   const time=l.time;
   const t=loop?time%s.duration:Math.min(s.duration,time);
   const w=loop||!l.fade||l.remove?l.value:
    l.value*ease(Math.min(1,Math.max(0,(s.duration-time)/(l.fade*speed))));
   // Source-over on authority, not on the solved pose. A passive layer
   // attenuates all earlier commands including the base motor.
   const write=(j,x,v)=>{
    if(j>=40){
     const fingers=this.digits[Math.floor((j-40)/6)],index=(j-40)%6;
     for(let k=0;k<5;k++)if(k===index||index===5){
      const f=fingers[k]??={weight:0,bend:0};
      const old=f.weight*(1-w);
      f.weight=old+w;
      if(f.weight)f.bend=(f.bend*old+w*x)/f.weight
     }
     return
    }
    row[j]=row[j]*(1-w)+x*w;
    // VMD and FBX use a finite difference over the last *physics*
    // interval. Only key curves give a derivative in source time.
    const rate=s.handle?1:l.sync?base?.speed??0:speed;
    row[j+40]=row[j+40]*(1-w)+clampSpeed(v*rate)*w;
    row[j+80]=row[j+80]*(1-w)+w;
    row[j+120]*=1-w
   };
   if(s.axes)for(const j of s.axes){
    row[j]*=1-w;row[j+40]*=1-w;row[j+80]*=1-w;
    row[j+120]=row[j+120]*(1-w)+w
   }
   else s.sample(t,api,write)
  }
  for(let j=6;j<40;j++){
   const drive=row[j+80];
   if(!drive)continue;
   row[j]/=drive;row[j+40]/=drive;
   row[j+80]=Math.min(1,drive/(1-row[j+120]))
  }
  if(!row.every(Number.isFinite))throw Error('局部关节目标无效');
  new Float64Array(api.memory.buffer,api.buffer(),160).set(row);
  api.r6Mix(+row.subarray(80).some(x=>x>0))
 }
 after(){
  for(const l of [...this.stack.values()]){
   if(l!==this.stack.get(l.id)||!l.age)continue;
   const {source:s,loop}=l;
   const time=l.time;
   const upto=Math.floor(time*30+1e-7);
   if(s.handle){
    const span=s.handle.frames;
    for(let i=l.last+1;i<=upto&&(loop||i<=span);i++){
     l.last=i;
     const at=loop?i%span:i;
     l.cycle=loop?Math.floor(i/span):0;l.frame=at;
     for(const frame of at===0&&i?[span,0]:[at]){
      for(const fn of [...(s.hooks.get(frame)??[])]){
       this.p.call(fn,{clip:s.handle,frame,layer:l.id,cycle:loop&&frame===span?l.cycle-1:l.cycle});
       if(l!==this.stack.get(l.id))break
      }
      if(l!==this.stack.get(l.id))break
     }
     if(l!==this.stack.get(l.id))break
    }
   }else if(!s.axes){
    l.cycle=Math.floor(time/s.duration);
    l.frame=Math.floor(30*(time%s.duration))
   }
   if(l===this.stack.get(l.id)&&((l.remove&&l.ramp*dt>=l.fade)||(!loop&&time>=s.duration-1e-9)))
    this.end(l)
  }
 }
 impulse(hand,vector){
  const i=['leftHand','rightHand'].indexOf(hand);
  if(i<0||!Array.isArray(vector)||vector.length!==3||!vector.every(Number.isFinite)||Math.hypot(...vector)>5)
   throw RangeError('需要手掌和不超过 5 N·s 的三维冲量');
  if(!this.active||!this.p.physics.live)return false;
  const r=this.p.physics.actor.r,q=r.limits.filter(l=>!l.isLeg)[i].d;
  this.p.body.applyImpulse(r.body.indexOf(q),vector);
  return true
 }
 read(name){
  const j=joints.indexOf(name),api=this.p.physics.api;
  if(j<6||!api?.r6Motor||!this.p.physics.live)return null;
  const pose=new Float64Array(api.memory.buffer,api.r4State(),40);
  const motor=new Float64Array(api.memory.buffer,api.r6Motor(),40);
  return {degrees:pose[j]/rad,torqueNm:motor[j],exitWeight:api.r6ExitWeight?.(j)??0,
   passive:this.active?this.rows[120+j]:0,
   drive:this.active?this.rows[80+j]:0}
 }
}
