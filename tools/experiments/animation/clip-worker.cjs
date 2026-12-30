'use strict';
const {skeleton}=require('../../../engine/animation/motion/reference.cjs');
const {executeWorld}=require('./execution.cjs');
const {topology,extend,pack}=require('../../../engine/animation/motion/path.cjs');
const {dt,sampleAll}=require('../../../engine/animation/motion/sequence.cjs');
const {planTrack}=require('../../../engine/animation/motion/plan-track.cjs');
const {fingerprint,store,lookup}=require('../../../engine/animation/motion/clip-cache.cjs');

async function execute(api,data,emit){
 const progress=(stage,start,range)=>x=>emit({type:'progress',stage,progress:start+range*x});
 const t=performance.now();
 function ready(track,cache){
  if(!data.simulate)return emit({type:'ready',track,cache,ms:performance.now()-t});
  emit({type:'planned',track,cache});
  const step=progress('D · 2.0 物理执行',.70,.30);
  step(0);
  try{
   const D=executeWorld(api,data.model,data.motion,asset,track,step);
   const buffers=[...Object.values(D),...Object.values(D.skin||{})]
    .filter(v=>ArrayBuffer.isView(v)).map(v=>v.buffer);
   emit({type:'ready',D,cache,ms:performance.now()-t},buffers)
  }catch(e){
   emit({type:'ready',failure:e.message,cache,ms:performance.now()-t})
  }
 }
 progress('校验输入',0,.04)(.5);
 let key=null;
 try{key=await fingerprint(data,data.version)}catch{}
 const asset=skeleton(api,data.model),clip=api.readVMDBones(data.motion,true);
 const {layout,model}=asset,{nv,data:vertices,faces,textures,mats,bones}=model;
 const mesh={nv,data:vertices,faces,textures,mats,bones};
 emit({type:'mesh',mesh,layout},[vertices.buffer,faces.buffer]);
 if(key&&!data.force){
  const saved=await lookup(key).catch(()=>null);
  if(saved)return ready(saved,'hit')
 }
 const frames=sampleAll(asset,clip,progress('采样原动作',.04,.08));
 const top=topology(asset.body),A=pack(frames.map(f=>extend(f,top)));
 const original={dt,A,count:frames.length,size:top.size,chain:top.chain,duration:clip.duration,
  loop:{compatible:false,translation:[0,0,0],yaw:0}};
 emit({type:'reference',track:original},[A.buffer]);
 const track=planTrack(api,data,asset,clip,frames,progress,data.simulate ? .70 : .99);
 track.version=data.version;
 let cache='off';
 if(key)try{await store(key,track);cache='saved'}catch{}
 ready(track,cache)
}
if(typeof self!=='undefined')self.onmessage=({data})=>{
 execute(self.poseAPI,data,(message,transfer)=>self.postMessage(message,transfer??[]))
  .catch(error=>self.postMessage({type:'error',message:error.message}))
};
module.exports={execute};
