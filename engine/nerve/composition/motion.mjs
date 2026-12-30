// A source provides poses. Only the host's physical step may advance the
// clock or issue events: the native drive can sample ahead several times.
import {worldVMD,readVMDBones} from '../../../dist/nerve/native/vmd.mjs';
import {binary} from '../../../dist/nerve/native/host.mjs';
import {ImpactRecovery} from '../locomotion/gait.mjs';

const rest={q:[0,0,0,1],v:[0,0,0]},eps=1e-7;
const roots=['センター','全ての親'];
export function mixPose(a,b,w){
 if(w<=0)return {...a};
 if(w>=1)return {...b};
 const out={};
 for(const name of new Set([...Object.keys(a),...Object.keys(b)])){
  if(name==='ikEnabled'){out[name]=(w<.5?a:b)[name];continue}
  const l=a[name]??rest,r=b[name]??rest;
  const dot=l.q.reduce((s,x,i)=>s+x*r.q[i],0);
  const arc=Math.acos(Math.min(1,Math.abs(dot)));
  const weight=t=>arc<1e-6?t:Math.sin(arc*t)/Math.sin(arc);
  const left=weight(1-w),right=weight(w)*(dot<0?-1:1);
  out[name]={q:l.q.map((x,i)=>x*left+r.q[i]*right),v:l.v.map((x,i)=>x+(r.v[i]-x)*w)}
 }
 return out
}
function offset(pose,delta){
 const out={...pose};
 for(const key of roots){
  if(!pose[key]||!delta[key])continue;
  const {q,v}=pose[key];out[key]={q,v:v.map((x,i)=>i===1?x:x+delta[key][i])}
 }
 return out
}
function difference(a,b){
 const result={};
 for(const key of roots)if(a[key]&&b[key])
  result[key]=a[key].v.map((x,i)=>x-b[key].v[i]);
 return result
}
function check(value,min,max,label){
 if(!Number.isFinite(value)||value<min||value>max)throw RangeError(label+' 超出范围');
 return value
}
export class MotionPlayer {
 constructor(program,library){
  this.p=program;this.library=library;this.clips=new Map();this.names=new Map()
 }
 load(name){
  if(this.p.closed)throw Error('脚本已卸载');
  if(this.names.has(name))return this.names.get(name);
  const entry=this.library?.get(name);
  if(!entry)throw Error('动作未装载到本机动作库 · '+name);
  const source=typeof entry.sample==='function'?entry:readVMDBones(binary(entry),true);
  const duration=Math.round(check(source.duration,1/30,36000,'动作时长')*30)/30;
  const handle=Object.freeze({name,duration,frames:Math.round(duration*30)});
  this.clips.set(handle,{source,hooks:new Map()});this.names.set(name,handle);
  return handle
 }
 lookup(handle){
  const entry=this.clips.get(handle);
  if(!entry||this.p.closed)throw Error('请使用当前角色 load 返回的动作');
  return entry
 }
 onFrame(handle,frame,fn){
  const {hooks}=this.lookup(handle);
  if(!Number.isInteger(frame)||frame<0||frame>handle.frames||typeof fn!=='function')
   throw TypeError('需要动作内的整数帧及同步回调');
  if(!hooks.has(frame))hooks.set(frame,new Set());
  const set=hooks.get(frame);
  set.add(fn);return ()=>set.delete(fn)
 }
 play(handle,seconds=0,{loop=false,weight=1,speed=1,correction=true}={}){
  const {source,hooks}=this.lookup(handle);
  check(seconds,0,60,'融合秒数');check(weight,0,1,'动作权重');check(speed,.05,4,'播放速度');
  if(typeof correction!=='boolean')throw TypeError('correction 须为布尔值');
  if(typeof loop!=='boolean')throw TypeError('loop 须为布尔值');
  const p=this.p,a=p.physics.actor,r=a.r,owner=p.commands;
  if(p.recital||p.clip||p.gait||p.operation||p.physics.occupied||p.mode==='waking'||
   a.drag||r.pose.fixed.size||r.extensions.anchorMotion||p.physics.raised)return false;
  if(!p.control&&!p.start('balance'))return false;
  if(!owner.current()||!p.control)return false;
  let prior=this.active;
  if(r.action.clip&&r.action.clip!==prior?.clip)return false;
  if(prior&&!prior.ctx.state)prior=null;
  const anchor=prior?.clip.anchor??r.origin().slice();
  const duration=handle.duration,fullBody=!!source.fullBody;
  // The native drive rebases its world origin and heading for a new
  // clip object. A transition must keep that identity and the root path.
  const clip=prior?.clip??{};
  const ctx={body:p.body,model:a.model,origin:anchor,clip,correction};
  let previous=prior?.sample,baseTime=prior?.clip.time,align,advance;
  const priorWeight=clip.weight??weight;
  if(!seconds)previous=null;
  const sample=t=>{
   const time=Math.max(0,t*speed),lap=loop?Math.floor(time/duration):0;
   const local=loop?time-lap*duration:Math.min(time,duration);
   let pose=source.sample(local,ctx);
   if(prior&&!align){
    align=difference(prior.sample(baseTime),source.sample(0,ctx));prior=null
   }
   if(align)pose=offset(pose,align);
   if(lap){
    advance??=difference(source.sample(duration,ctx),source.sample(0,ctx));
    const delta={};for(const key in advance)delta[key]=advance[key].map(v=>v*lap);
    pose=offset(pose,delta)
   }
   if(!previous||t>=seconds)return {...pose};
   const w=t/seconds;
   return mixPose(previous(baseTime+t),pose,w*w*(3-2*w))
  };
  Object.assign(clip,{sample,anchor,weight,fullBody,time:0,playing:true,loop:false,duration:loop?Infinity:duration/speed});
  const drive=source.drive?.(clip,ctx);
  const active={handle,clip,ctx,hooks,loop,speed,sample,last:-1,frame:0,cycle:0,
   finishBlend(){if(clip.time>=seconds)previous=null}};
  this.active=active;
  r.extensions.vmd={...worldVMD,sample(s,c,dt){
   if(!ctx.state&&s.clip===c&&seconds)s.clock=0;
   ctx.state=s;
   if(previous){
    const w=Math.min(1,(c.time+dt)/seconds);
    c.weight=priorWeight+(weight-priorWeight)*w*w*(3-2*w)
   }
   const frame=drive?drive(s,c,dt,worldVMD.sample):worldVMD.sample(s,c,dt);
   // Fail before the native packet validator traps on an unbounded loop.
   for(let i=3;i<63;i+=3){
    const q=frame.packet;
    if(!(q[i]**2+q[i+1]**2+q[i+2]**2<=1e6))throw Error('动作超出物理参考范围，请重置或缩短位移')
   }
   return frame
  }};
  r.action.clip=clip;p.mode='animation';
  p.emit('play',handle.name);return true
 }
 stop({balanceArms=false,recoverImpact=false}={}){
  const current=this.active;
  if(!current)return false;
  if(typeof balanceArms!=='boolean')throw TypeError('balanceArms 须为布尔值');
  if(typeof recoverImpact!=='boolean'||(balanceArms&&recoverImpact))throw TypeError('请选择一种停播交接方式');
  const p=this.p,r=p.physics.actor.r;
  if(recoverImpact){
   if(!current.clip.fullBody||!p.physics.live||p.physics.actor.drag||r.action.clip!==current.clip||
      !p.physics.api.r6Recoil?.(0))return false;
   p.composition.clear();
   p.gait=new ImpactRecovery(p);
   p.control.setAssist(true,false);
   p.steps=p.distance=0
  }
  if(balanceArms&&current.clip.fullBody&&p.physics.live)p.physics.api.r6BalanceArms();
  if(r.action.clip===current.clip){r.action.clip=null;r.extensions.vmd=null}
  this.airborne=false;this.active=null;p.mode=recoverImpact?'walking':'balance';return true
 }
 after(){
  const a=this.active,p=this.p;
  if(!a)return;
  if(p.listeners.has('land')&&p.physics.live){
   const d=p.physics.read();
   if(Math.min(...d.clearance)>.15)this.airborne=true;
   if(this.airborne&&Math.max(...d.feetN)>1){
    this.airborne=false;p.emit('land',p.body.position[2]);
    if(a!==this.active)return
   }
  }
  a.finishBlend();
  const {clip,handle,hooks,speed}=a;
  const frame=clip.time*speed*30,span=handle.frames;
  const upto=Math.floor(frame+eps);
  for(let i=a.last+1;i<=upto;i++){
   a.last=i;
   const at=a.loop?i%span:i;
   a.cycle=a.loop?Math.floor(i/span):0;a.frame=at;
   for(const f of at===0&&i>0?[span,0]:[at]){
    for(const fn of [...(hooks.get(f)??[])]){
     p.call(fn,{clip:handle,frame:f,cycle:a.loop&&f===span?a.cycle-1:a.cycle});
     if(this.active!==a)return
    }
   }
  }
  if(!a.loop&&frame>=span-eps){
   clip.playing=false;this.stop();p.emit('clipEnd',handle.name)
  }
 }
 get state(){
  const a=this.active;
  return a?{name:a.handle.name,frame:a.frame,cycle:a.cycle,seconds:a.clip.time,weight:a.clip.weight}:null
 }
}
