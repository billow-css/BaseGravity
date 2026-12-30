'use strict';
const {fittedSkeleton}=require('./reference.cjs');
const {dt,sampleAll}=require('./sequence.cjs');
const {planTrack}=require('./plan-track.cjs');
const {poseAt}=require('./path.cjs');
const {fingerprint,lookup,store}=require('./clip-cache.cjs');

async function cacheKey(data){
 const {model:{data:positions,faces,bones,mats,manualParts},scale,bands,motion,version}=data;
 const description=JSON.stringify({bones,mats,manualParts,bands,scale});
 return fingerprint({model:positions,motion,source:faces,annotations:description},version,[data.source,data.annotations])
}
// Interpolate along the same bone arcs as the preview. Only send points at
// physics ticks, relative to this rig's bind hip. No textures, mesh or A
// trajectory need to survive the worker.
function playback(asset,track){
 const {anchor,rest,meta}=asset.layout;
 const count=2*track.count-1,stride=3*rest.length;
 const points=new Float32Array(count*stride);
 if(track.flags.some(v=>v&8))throw Error('轨迹骨长异常');
 for(let i=0;i<count;i++){
  const p=poseAt(track,'C',i*track.dt/2).points;
  for(let j=0;j<rest.length;j++)for(let k=0;k<3;k++){
   const x=p[j][k]-anchor[k];
   if(!Number.isFinite(x)||Math.abs(x)>1000)throw Error('轨迹坐标异常');
   points[i*stride+3*j+k]=x
  }
 }
 const {corrected,C}=track.audit;
 // Filter before grouping. An uncertain span adjoining a collision
 // must not extend the painted warning into otherwise valid samples.
 function runs(flags){
  const result=[];
  for(let i=0;i<flags.length;i++){
   const mask=flags[i]&13;
   if(!mask)continue;
   const start=i*track.dt;
   while((flags[i+1]&13)===mask)i++;
   result.push({start,end:Math.min(track.duration,(i+1)*track.dt),mask})
  }
  return result
 }
 return {points,count,stride,duration:track.duration,dt:track.dt/2,labels:meta.nodes,
  compatible:track.loop.compatible,corrected,deep:C.clearance.deep,alerts:{A:runs(track.rawFlags),C:runs(track.flags)},
  events:track.tasks.length,intent:track.audit.checks.intent,
  review:track.status!=='verified',failed:C.failed}
}
async function prepareWorldMotion(api,data,emit){
 const progress=(stage,start,amount)=>x=>emit({type:'progress',stage,value:start+amount*x});
 const ready=(path,cache)=>emit({type:'ready',path,cache},[path.points.buffer]);
 const {model,motion,bands,scale}=data;
 progress('检查骨架',0,.03)(0);
 const clip=api.readVMDBones(motion,true);
 if(clip.duration<=0||clip.duration>600)throw Error('兼容轨迹支持有时长且不超过 10 分钟的动作');
 let key=null;
 try{
  key=await cacheKey(data);
  const saved=await lookup(key);
  if(saved?.alerts)return ready(saved,true)
 }catch{} // Storage is optional on file URLs and private windows.
 const r=api.rig(model,true);r.scale=scale;
 const asset=fittedSkeleton(model,r,bands);
 const frames=sampleAll(asset,clip,progress('采样动作',.03,.09));
 // Do not leave deep crouches to the standing controller while the
 // long-window pass runs. This provisional FK sample has no new routing.
 if(clip.fullBody){
  const {anchor,meta,rest}=asset.layout,stride=3*rest.length,count=frames.length;
  const points=new Float32Array(count*stride);
  for(let i=0;i<count;i++)for(let j=0;j<rest.length;j++)for(let k=0;k<3;k++){
   const x=frames[i].points[j][k]-anchor[k];
   if(!Number.isFinite(x)||Math.abs(x)>1000)throw Error('参考骨架坐标异常');
   points[i*stride+j*3+k]=x
  }
  emit({type:'reference',path:{count,stride,points,labels:meta.nodes,duration:clip.duration,dt}},[points.buffer])
 }
 const track=planTrack(api,data,asset,clip,frames,progress,.95);
 progress('准备播放',.95,.05)(0);
 const path=playback(asset,track);
 if(key)try{await store(key,path)}catch{}
 ready(path,false)
}
if(typeof self!=='undefined')self.onmessage=({data})=>{
 prepareWorldMotion(self.motionAPI,data,(msg,transfer)=>self.postMessage(msg,transfer||[]))
  .catch(e=>self.postMessage({type:'error',message:e.message}))
};
module.exports={prepareWorldMotion,playback,cacheKey};
