// Optional Mixamo reader for any Program. One independent mixer per playback.
import {parseTake,bindTake} from '../../animation/tracking/fbx.mjs';
import {runLoop} from '../../animation/tracking/running.mjs';
import {surfaces} from '../../animation/tracking/surface.mjs';
import {mixPose} from './motion.mjs';

export function fbxSource(bytes,{running=false}={}){
 const template=parseTake(bytes);
 const frames=Math.round(template.animations[0].duration*30);
 const instances=new WeakMap();
 return {
  fullBody:true,duration:frames/30,
  sample(seconds,ctx){
   let take=instances.get(ctx);
   if(!take){
    const binding=ctx.state.binding;
    if(!binding?.layout.pmx)throw Error('FBX 重定向需要完整的人形 PMX 骨骼');
    // Native full-body markers are relative to the standing hip. Using
    // the current (possibly prone) pelvis here bakes the fall into every
    // subsequent shoe correction, even after the body has stood back up.
    const origin=ctx.origin.slice();
    origin[1]=binding.layout.hip[1];
    const actor={...ctx,binding,origin};
    const skin=surfaces(actor);
    take=bindTake(actor,template.clone(),frames,skin,ctx.correction&&running);
    if(ctx.correction&&!running)take=aboveFloor(take,actor,skin);
    instances.set(ctx,take)
   }
   const f=Math.min(frames,seconds*30);
   return mixPose(take.frame(Math.floor(f)),take.frame(Math.ceil(f)),f%1)
  },
  drive(clip,ctx){
   if(!running||!ctx.correction)return;
   let lead;
   return (s,c,dt,reader)=>{
    lead??=runLoop({...clip},s.r.scale,5,false,null);
    return lead.drive(s,c,dt,reader)
   }
  }
 }
}

// Estimate clearance from the retargeted body, not the FBX rest mesh.
// Smooth the vertical correction over a short moving window. Do not
// mutate the take, the physical joints, or the displayed vertices.
function aboveFloor(take,actor,skin){
 const ids=[],cache=new Map();
 for(const i of new Set(actor.body.mesh.indices)){
  const name=actor.model.bones[actor.model.data[16*i+8]]?.label;
  if(!/Tail|Wings|Ears|しっぽ|尻尾/i.test(name))ids.push(3*i+1)
 }
 function gap(f){
  if(!cache.has(f)){
   skin.positions(take.frame(f),ids);
   let low=0;
   for(const j of ids)low=Math.min(low,skin.original[j]);
   cache.set(f,-low);
   if(cache.size>64)cache.delete(cache.keys().next().value)
  }
  return cache.get(f)
 }
 return {frame(f){
  let dy=0;
  for(let j=Math.max(0,f-8);j<=Math.min(take.count,f+8);j++)
   dy=Math.max(dy,gap(j)-.009*(j-f)**2);
  const keys=take.frame(f),center=keys.センター,v=center.v.slice();
  v[1]+=dy/take.scale;
  return {...keys,センター:{...center,v}}
 }}
}
