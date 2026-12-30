'use strict';
// Run the desktop adapter synchronously inside the preview worker. The
// planning rig has already been tuned for C. Never use it as the live rig.
const {playback}=require('../../../engine/animation/motion/world-worker.cjs');
const {measure,finish,allocate,probeIds,traceSize}=require('./execution-audit.cjs');
const {sub,add,rotate}=require('../../../engine/animation/motion/geometry.cjs');
const {up}=require('../../../engine/animation/motion/path.cjs');
const dt=1/120,warmup=160;
function captureSkin(r,count){
 // Several PMX bones share a rigid skin transform. Independently posed
 // fingers and distributed twist have their own slots even at rest.
 const unique=new Set(),index=new Map(),bones=[];
 for(const {upper,tip} of r.limits){
  if(upper.roll)for(const i of [upper.roll.id,...upper.roll.ids])unique.add(i);
  for(const i of tip.rollBones||[])unique.add(i)
 }
 for(const p of r.hands.visible)for(const i of [p.id,...p.followers||[]])unique.add(i);
 const slots=Uint32Array.from(r.active,(spec,i)=>{
  const key=unique.has(i)?i:spec;
  if(!index.has(key)){index.set(key,bones.length);bones.push(i)}
  return index.get(key)
 });
 const stride=bones.length*12;
 // Preserve all physics measurements even for very long, dense rigs.
 const period=Math.max(1,Math.ceil(count*stride*4/(88*1024*1024)));
 if(period>4)return {capture(){},skin:null};
 const rows=new Float32Array((1+Math.ceil((count-1)/period))*stride);
 function capture(i){
  if(i%period&&i!==count-1)return;
  const m=r.skin();
  let at=Math.ceil(i/period)*stride;
  for(const id of bones)for(let k=id*16;k<id*16+16;k+=4){
   rows[at++]=m[k];rows[at++]=m[k+1];rows[at++]=m[k+2]
  }
 }
 return {capture,skin:{slots,period,stride,rows}}
}
function executeWorld(api,bytes,motion,asset,track,progress=()=>{}){
 const path=playback(asset,track),{count,stride,points}=path;
 const model=api.parsePMX(bytes,true),r=api.rig(model);
 const clip=api.readVMDBones(motion,true),world=api.createWorldKernel(),actor={model,r};
 const scene={actors:[actor]},host=api.createMotionCompatibility(scene);
 if(!r.body.every((q,i)=>q.label===path.labels[i])||stride!==r.body.length*3)
  throw Error('D 与 C 的骨架节点不一致');
 r.step=()=>{throw Error('D 无法使用 2.0 · '+(world.reason(r)||'不支持此骨架'))};
 world.select(2,scene);
 const reactor=world.ensure(actor)?.api;
 if(!reactor?.observe||reactor.observationSize?.()!==traceSize)throw Error(world.reason(r)||'2.0 内核缺少执行诊断，请重新构建');
 r.drive.enabled=true;
 for(let i=0;i<warmup;i++)r.step(dt,9.8);
 clip.loop=false;clip.anchor=r.origin();r.action.clip=clip;
 // C is already complete. Use exactly the host's path sampler and fade,
 // without starting another background planner or changing clip time.
 host.attach(r,clip,motion,false);
 clip.layer.path=path;clip.layer.enabled=true;
 const {layout}=asset,ids=probeIds(layout);
 const {skin,capture}=captureSkin(r,count);
 const D={follow:clip.weight,dt,count,stride,ids,skin,points:new Float32Array(count*stride),
  weights:new Float32Array(6*count),modes:new Uint8Array(count),holds:[],
  ...allocate(count,ids.length)};
 const offset=reactor.observe(1);
 const view=()=>new Float64Array(reactor.memory.buffer,offset,traceSize);
 const at=(i,id)=>stride*i+3*id;
 const [left,right]=layout.lower;
 function record(i){
  capture(i);
  for(const [j,q] of r.body.entries())D.points.set(q.p,at(i,j))
 }
 record(0);
 for(let i=1;i<count;i++){
  if(i%60===1)progress(i/count);
  let trace=view();
  for(let k=0;k<3;k++){
   const root=.5*(points[at(i,left)+k]+points[at(i,right)+k]);
   for(let p=0;p<ids.length;p++)trace[3*p+k]=points[at(i,ids[p])+k]-root
  }
  let wait=0;
  for(;;){
   r.step(dt,9.8);
   const phase=world.status(r);
   if(Math.round(clip.time/dt)===i){
    D.modes[i]=phase.motion;
    if(phase.weights)D.weights.set(phase.weights,6*i);
    break
   }
   if(wait++===0)D.holds.push({index:i-1,phase:r.drive.phase,steps:0});
   D.holds.at(-1).steps++;
   if(wait>1200)throw Error('动作在 '+clip.time.toFixed(3)+' s 停表超过 10 秒 · '+r.drive.phase)
  }
  trace=view();
  if(!trace.every(Number.isFinite))throw Error('执行诊断出现无效数据');
  if(!D.frame&&D.modes[i])D.frame=Array.from(trace.subarray(-4));
  record(i);measure(D,i,trace)
 }
 if(!D.frame)throw Error('2.0 未接管动作');
 // Keep every measured point, including root travel, in C's frame.
 const [x,y,z,yaw]=D.frame;
 D.offset=sub(layout.anchor,rotate([x,y,z],up,-yaw));
 for(let j=0;j<D.points.length;j+=3){
  const p=[D.points[j],D.points[j+1],D.points[j+2]];
  D.points.set(add(rotate(p,up,-yaw),D.offset),j)
 }
 finish(D,layout,path);
 Object.assign(D.summary,{kernel:'2.0',weight:clip.weight,fullBody:clip.fullBody,warmup,skinHz:skin?120/skin.period:0});
 progress(1);
 return D
}
module.exports={executeWorld,captureSkin};
