"use strict";
// Classic file:// scripts cannot rely on fetch, cross-origin isolation or a
// build step. Bind the same two binary modules in each worker.
function rigWorkerBindings(){
 const deps={add,sub,mul,dot,len,unit,cross,mix,mid,clamp,applyR};
 return ['"use strict";',
  ...Object.entries(deps).map(([name,f])=>'const '+name+'='+f+';'),
  ...Object.entries({axes,jointPresets,neckLimits,jointCalibration}).map(([name,v])=>'const '+name+'='+JSON.stringify(v)+';'),
  'const solverBytes='+JSON.stringify(solverBytes)+';',
  typeof createSurfaceKernel==='function'&&typeof physicsBytes==='string'
   ?'const physicsBytes='+JSON.stringify(physicsBytes)+';'+[physicsInstance,createSurfaceKernel,createRigKernel,createBVHKernel].join('\n')+'\ncreateSurfaceKernel.bindLayers='+createSurfaceKernel.bindLayers+';'
   :'const createRigKernel=undefined,createSurfaceKernel=undefined,createBVHKernel=undefined;',
  frame,carryBlend,meshPicker,instantiateSolver,
  'const {rig,hybridSurface,collisionMesh,contactPlanes}=instantiateSolver(solverBytes,{createRigKernel,createSurfaceKernel,createBVHKernel});',
 ].join('\n')
}
function rigWorkerSource(){
 const auto=typeof createWorldKernel==='function'&&typeof worldModuleData==='string';
 const parts=auto?[worldMapping,createWorldKernel,'const worldModuleData='+JSON.stringify(worldModuleData)+';']:[];
 return [rigWorkerBindings(),...parts,'('+rigWorkerMain+')();'].join('\n')
}
function rigWorkerMain(){
 const rigs=new Map(),meshes=new Map();
 const kernel=typeof createWorldKernel==='function'?createWorldKernel(true):null;
 function mesh(item){
  let m=meshes.get(item.id);
  if(item.model){
   const surface=item.surface;
   m={surface,query:collisionMesh(item.model,surface)};
   meshes.set(item.id,m)
  }else if(item.surface)Object.assign(m.surface,item.surface);
  return {query:m.query,lo:item.lo,hi:item.hi}
 }
 self.onmessage=({data:{jobs,props,platform,steps,g,dt}})=>{
  const objects=props.map(mesh),results=[],transfer=[];
  for(const job of jobs){
   if(job.model){
    const r=rig(job.model,true);
    r.scale=job.scale;
    r.surface=hybridSurface(job.model,r,[],job.mask);
    r.materials=job.model.mats;r.shapes=job.model.presets;
    if(job.automatic)kernel?.bind({r,model:job.model});
    rigs.set(job.id,r)
   }
   const r=rigs.get(job.id);
   r.restore(job.state);
   const s=r.surface;
   Object.assign(s.settings,job.settings,{g:job.noGravity?0:g});
   r.materials.forEach((m,i)=>m.hidden=job.hidden[i]);
   const fields=s.fieldKeys;
   if(job.fields.length!==fields.length||job.fields.some((k,i)=>k!==fields[i]))
    s.configureFields(job.fields);
   if(s.presetName!==job.preset){
    if(job.blend)r.shapes.set(job.preset,job.blend.flatMap(k=>r.shapes.get(k)));
    s.setPreset(job.preset,1,job.blend);
    if(job.blend)r.shapes.delete(job.preset)
   }
   // On handoff reconstruct the reference pose before cloth integration.
   if(job.dynamics){s.applyDynamics(job.dynamics);s.sync();s.out.set(job.previous)}
   const actor={r,peers:job.peers.map(mesh),samples:job.samples.map(([a,b,t,radius])=>({a:r.P[a],b:r.P[b],t,radius}))};
   const env=platform||objects.length||actor.peers.length?()=>contactPlanes(actor,platform,objects):null;
   if((platform||objects.length)&&r.drive?.enabled)env.probe=contactPlanes(actor,platform,objects,'probe');
   for(let i=0;i<steps;i++){
    s.advance(1/120,true);
    r.step(1/120,s.settings.g,null,null,null,null,null,env)
   }
   s.sync();s.floorContacts(dt);s.display(true);
   const dynamics=s.captureDynamics(),base=s.base.slice(),out=s.out.slice();
   transfer.push(base.buffer,out.buffer,dynamics.cloth.buffer);
   results.push({backend:s.backend,state:r.snapshot(),contacts:actor.contacts||0,dynamics,base,out,residual:s.residual})
  }
  self.postMessage(results,transfer)
 }
}
function createRigPool(){
 const max=Math.min(4,Math.max(1,(globalThis.navigator?.hardwareConcurrency||4)-1));
 const lanes=[],ids=new WeakMap(),versions=new WeakMap();
 let serial=0,disabled=typeof Worker==='undefined',completed=0;
 function id(obj){
  if(!ids.has(obj))ids.set(obj,++serial);
  return ids.get(obj)
 }
 function invalidate(r){versions.set(r,(versions.get(r)||0)+1)}
 function clear(){
  for(const lane of lanes){lane.worker.terminate();lane.cancel?.()}
  lanes.length=0
 }
 function disable(error){
  if(!disabled)console.warn('后台物理不可用，已切换到主线程',error);
  disabled=true;clear()
 }
 function create(){
  const url=URL.createObjectURL(new Blob([rigWorkerSource()],{type:'text/javascript'}));
  try{
   const worker=new Worker(url,{name:'PMX Physics '+(lanes.length+1)});
   const lane={worker,rigs:new Map(),meshes:new Map()};
   worker.onerror=e=>{e.preventDefault();disable(e.message)};
   worker.onmessageerror=()=>disable('消息无法解码');
   lanes.push(lane)
  }finally{URL.revokeObjectURL(url)}
 }
 function geometry(lane,obj){
  const key=id(obj),s=obj.r?.surface||obj.surface,old=lane.meshes.get(key);
  // A changed material mask invalidates the triangle index as well.
  const mask=obj.model.mats.map(m=>m.hidden?'1':'0').join('');
  const init=!old||old.mask!==mask;
  lane.meshes.set(key,{mask,version:s.outputVersion});
  return {id:key,lo:obj.lo,hi:obj.hi,
   model:init?{faces:obj.model.faces,mats:obj.model.mats.map(({hidden,expressionLayer,color,start,size})=>({hidden,expressionLayer,color,start,size}))}:null,
   surface:init||old.version!==s.outputVersion?{base:s.base,out:s.out,outputVersion:s.outputVersion}:null}
 }
 function solve(lane,group,props,platform,steps,g,dt,batch){
  return new Promise(resolve=>{
   const stamp=group.map(a=>[versions.get(a.r),a.r.surface.outputVersion]);
   // The first batch imports meshes and builds the collision hierarchy.
   const cold=group.filter(a=>!lane.rigs.has(id(a))).length;
   const timer=setTimeout(()=>disable('后台求解超时'),3000+8000*cold);
   let settled=false;
   function finish(results){
    if(settled)return;
    settled=true;
    clearTimeout(timer);lane.cancel=null;
    group.forEach((a,i)=>{
     const r=a.r;
     const s=r.surface;
     if(versions.get(r)!==stamp[i][0]||r.useWorld&&r.drive.enabled||r.statue||r.pose.fixed.size||s.outputVersion!==stamp[i][1]){
      lane.rigs.set(id(a),-1);return
     }
     if(results){
      r.restore(results[i].state);a.contacts=results[i].contacts;
      a.workerBackend=results[i].backend;s.acceptFrame(results[i]);lane.rigs.set(id(a),s.outputVersion);
      batch.ready.add(r);completed++
     }else{
      s.settings.g=r.noGravity?0:g;
      for(let k=0;k<steps;k++){
       s.advance(1/120,true);r.step(1/120,s.settings.g,null,null,null,null,null,r.environment)
      }
     }
    });
    resolve()
   }
   lane.cancel=()=>finish(null);
   lane.worker.onmessage=e=>finish(e.data);
   try{
    const jobs=group.map(a=>{
     const key=id(a),{bones,data,nv,faces,mats,jaw,corners,upper,presets}=a.model,r=a.r,s=r.surface;
     const model=lane.rigs.has(key)?null:{bones,data,nv,faces,mats,jaw,corners,upper,presets,expressionCatalog:a.model.expressionCatalog,manualParts:a.model.manualParts};
     const dynamics=lane.rigs.get(key)===s.outputVersion?null:s.captureDynamics();
     return {id:key,model,automatic:!!r.useWorld,scale:r.scale,previous:dynamics?s.out:null,mask:model?s.alphaMasks:null,dynamics,
      noGravity:r.noGravity,fields:s.fieldKeys,blend:a.shapes?.length>1?a.shapes:null,settings:s.settings,preset:s.presetName,hidden:mats.map(m=>m.hidden),state:r.snapshot(),peers:a.peers.map(b=>geometry(lane,b)),
      samples:a.samples.map(({a,b,t,radius})=>[r.P.indexOf(a),r.P.indexOf(b),t,radius])}
    });
    lane.worker.postMessage({jobs,steps,g,dt,props:props.map(p=>geometry(lane,p)),
     platform:platform?{low:platform.low,high:platform.high}:null})
   }catch(e){disable(e)}
  })
 }
 function start(actors,active,props,platform,steps,g,dt=steps/120){
  if(disabled)return null;
  const eligible=actors.filter(({r})=>r!==active&&!r.extensions.nerveOwner&&!(r.useWorld&&r.drive.enabled)&&!r.action?.clip&&!r.statue&&!r.pose.fixed.size&&!r.surface.hook);
  if(!eligible.length)return null;
  const groups=Array.from({length:Math.min(max,eligible.length)},()=>[]);
  try{while(lanes.length<groups.length)create()}catch(e){disable(e);return null}
  eligible.forEach((a,i)=>groups[i%groups.length].push(a));
  const batch=new Set();batch.ready=new Set();
  const work=[];
  for(const [i,group] of groups.entries()){
   if(disabled)break;
   for(const a of group)batch.add(a.r);
   work.push(solve(lanes[i],group,props,platform,steps,g,dt,batch))
  }
  batch.done=Promise.all(work);
  return batch
 }
 return {start,clear,invalidate,get completed(){return completed},get threads(){return lanes.length}}
}
