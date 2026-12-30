'use strict';
// One background planner at a time. Each clip keeps its own reader, clock
// and output. Scene buffers are cloned by postMessage, never transferred.
function createMotionCompatibility(scene,spawn){
 let current=null,source=null;
 const waiting=[];
 function worker(){
  source??=[rigWorkerBindings(),readVMDBones.toString(),
   pmxExpressionTable.toString(),parsePMX.toString(),
   'self.motionAPI={rig,readVMDBones,parsePMX};',motionWorkerCode].join('\n');
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{return new Worker(url,{name:'BaseGravity VMD'})}finally{URL.revokeObjectURL(url)}
 }
 function cancel(job){
  if(!job)return;
  const i=waiting.indexOf(job);
  if(i>=0)waiting.splice(i,1);
  if(current===job){
   current=null;job.worker?.terminate();
   clearTimeout(job.timer);
   queueMicrotask(next)
  }
  if(job.layer.job===job)job.layer.job=null
 }
 function valid(job){
  const {r,clip,layer}=job;
  return layer.job===job&&r.action.clip===clip&&scene.actors.some(a=>a.r===r)
 }
 function next(){
  if(current||!waiting.length)return;
  const job=current=waiting.shift(),{r,layer,clip}=job;
  if(!valid(job)){cancel(job);return}
  const {model}=scene.actors.find(a=>a.r===r);
  function fail(message){
   if(!valid(job)){cancel(job);return}
   layer.error=message||'后台求解不可用';layer.waiting=false;layer.reference=null;
   layer.enabled=!!layer.path;
   if(layer.path)clip.guide=layer.applied;
   cancel(job)
  }
  const timeout=()=>{
   clearTimeout(job.timer);
   job.timer=setTimeout(()=>fail('后台求解超时'),90000)
  };
  try{
   const w=job.worker=spawn?spawn():worker();
   w.onerror=e=>{e.preventDefault?.();fail(e.message)};
   w.onmessageerror=()=>fail('轨迹无法读取');
   w.onmessage=({data})=>{
    if(!valid(job)){cancel(job);return}
    if(data.type==='error')return fail(data.message);
    if(data.type==='progress'){
     timeout();layer.progress=data.stage+' · '+Math.round(data.value*100)+'%';return
    }
    const p=data.path,ref=data.type==='reference',rate=ref?60:120;
    if(!p||!Number.isFinite(p.duration)||Math.abs(p.duration-clip.duration)>1e-6||
       p.dt!==1/rate||p.count!==1+Math.round(clip.duration*rate)||
       p.stride!==r.body.length*3||!(p.points instanceof Float32Array)||p.points.length!==p.count*p.stride||
       !r.body.every((q,i)=>q.label===p.labels?.[i]))return fail('轨迹与当前骨架不匹配');
    if(ref){if(!layer.path)layer.reference=p;timeout();return}
    if(layer.waiting||layer.path)layer.reference=null;
    layer.applied=clip.guide;
    layer.waiting=false;layer.path=p;layer.cache=data.cache;cancel(job)
   };
   const {nv,data,faces,bones,mats,manualParts}=model;
   const mask=mats.map(({start,size,color,hidden})=>({start,size,color,hidden}));
   layer.progress='检查骨架';timeout();
   w.postMessage({model:{nv,data,faces,bones,mats:mask,manualParts},motion:layer.motion,
    source:clip.guide?.source,annotations:clip.guide?.annotations,
    bands:job.bands,scale:r.scale,version:source||'test'})
  }catch(e){fail(e.message)}
 }
 function dispose(r){
  const c=r?.action?.clip,layer=c?.layer;
  if(!layer)return;
  cancel(layer.job);layer.applied=layer.path=layer.reference=layer.motion=null;c.layer=null
 }
 function attach(r,clip,motion,enabled=true,wait=false){
  const layer=clip.layer={enabled,blend:0,route:0,motion,path:null,waiting:enabled&&wait};
  const visibility=()=>scene.actors.find(a=>a.r===r)?.model.mats.map(m=>!!m.hidden);
  function request(){
   if(!layer.enabled||layer.job||r.action.clip!==clip)return;
   if(layer.path&&layer.applied===clip.guide)return;
   layer.error='';layer.progress='排队中';
   layer.bands=r.limitSettings().slice();layer.mask=visibility();
   const job={layer,r,clip,bands:layer.bands};
   layer.job=job;waiting.push(job);next()
  }
  layer.toggle=enabled=>{
   layer.enabled=enabled;
   if(enabled)request();else{layer.waiting=false;cancel(layer.job)}
  };
  layer.setGuide=guide=>{
   if(clip.layer!==layer||r.action.clip!==clip)return;
   // Keep following the last usable input while the user replaces a
   // guide. An invalid attachment cannot displace a usable trajectory.
   cancel(layer.job);clip.guide=guide;layer.enabled=true;layer.error='';request()
  };
  layer.refresh=()=>{
   const mask=visibility(),bands=r.limitSettings();
   if(layer.bands?.every((v,i)=>v===bands[i])&&mask&&mask.length===layer.mask?.length&&
      mask.every((v,i)=>v===layer.mask[i]))return;
   cancel(layer.job);layer.path=layer.reference=null;layer.blend=layer.route=0;request()
  };
  function sample(p,time,out,velocity){
   const k=Math.max(0,Math.min(p.count-1,time/p.dt)),i=Math.floor(k);
   const a=i*p.stride,b=Math.min(i+1,p.count-1)*p.stride,t=k-i;
   const lo=Math.max(0,i-2),hi=Math.min(p.count-1,i+2);
   const rate=clip.playing&&hi>lo?1/(p.dt*(hi-lo)):0;
   for(let j=0;j<p.stride;j++){
    const x=p.points[a+j];
    out[Math.floor(j/3)][j%3]=x+t*(p.points[b+j]-x);
    velocity[Math.floor(j/3)][j%3]=(p.points[hi*p.stride+j]-p.points[lo*p.stride+j])*rate
   }
  }
  layer.sample=time=>{
   const points=()=>r.body.map(()=>[0,0,0]);
   const out=layer.pose??=points(),v=layer.velocity??=points();
   sample(layer.path||layer.reference,time,out,v);
   if(layer.reference&&layer.path){
    // Crossfade both position and velocity on the same clock. The first
    // corrected sample may have a different root or clavicle than FK.
    const t=layer.route*layer.route*(3-2*layer.route);
    if(t>=1)layer.reference=layer.raw=layer.rawVelocity=null;
    else{
     const raw=layer.raw??=points(),dv=layer.rawVelocity??=points();
     sample(layer.reference,time,raw,dv);
     for(let i=0;i<out.length;i++)for(let k=0;k<3;k++){
      out[i][k]=raw[i][k]+t*(out[i][k]-raw[i][k]);
      v[i][k]=dv[i][k]+t*(v[i][k]-dv[i][k])
     }
    }
   }
   return out
  };
  request()
 }
 return {attach,dispose}
}
window.motionCompatibility=createMotionCompatibility(window.castScene);
