"use strict";
// An isolated copy owns the simulation cursor. It never shares the visible
// player, the WebGL context, or the mutable geometry used by picking.
function anchorBakeInput(p,scene,kernel,origin){
 const actors=p.actors.map(({model,r,samples},i)=>{
  const {bones,data,nv,faces,mats,jaw,corners,upper,presets,expressionCatalog,manualParts}=model;
  const s=r.surface,state=p.states[i],index=q=>r.P.indexOf(q);
  return {model:{bones,data,nv,faces,mats,jaw,corners,upper,presets,expressionCatalog,manualParts},
   scale:r.scale,noGravity:r.noGravity,mask:s.alphaMasks,fields:s.fieldKeys,settings:s.settings,
   fixed:[...r.pose.fixed].map(([q,v])=>[index(q),v]),
   samples:(samples||[]).map(({a,b,t,radius})=>[index(a),index(b),t,radius]),
   reference:state.origin,base:state.base,initial:state.initial,strength:state.strength,shapes:state.shapes,
   viewer:state.viewer,dynamics:state.dynamics}
 });
 const props=(scene.props||[]).map(({lo,hi,model,surface})=>({
  lo,hi,model:{faces:model.faces,mats:model.mats},surface:{base:surface.base,out:surface.out,outputVersion:surface.outputVersion}
 }));
 const platform=scene.platform&&{low:scene.platform.low,high:scene.platform.high};
 return {actors,origin,platform,props,config:kernel?.config}
}
function anchorBakeReplica(input,send){
 const kernel=createWorldKernel(true);
 Object.assign(kernel.config,input.config);
 const actors=input.actors.map(job=>{
  const model=job.model,r=rig(model,true);
  r.scale=job.scale;r.noGravity=job.noGravity;
  r.surface=hybridSurface(model,r,[],job.mask);
  const s=r.surface;
  Object.assign(s.settings,job.settings);
  if(job.fields)s.configureFields(job.fields);
  r.restore(structuredClone(job.initial));r.drive.strength=job.strength;
  for(const [q,v] of job.fixed)if(r.P[q])r.pose.fixed.set(r.P[q],v);
  s.applyDynamics(job.dynamics);s.sync();
  const samples=job.samples.map(([a,b,t,radius])=>({a:r.P[a],b:r.P[b],t,radius}));
  const actor={model,r,shapes:job.shapes,samples};
  kernel.bind(actor);return actor
 });
 const props=input.props.map(p=>({...p,query:collisionMesh(p.model,p.surface)}));
 const scene={actors,prepare(){
  for(const a of actors)kernel.ensure(a);
  prepareRigContacts(actors,input.platform,props)
 }};
 const p=createAnchorPlayer(scene,kernel,()=>{});
 input.actors.forEach((job,i)=>{
  const {base,initial,strength,viewer,dynamics}=job;
  const origin=AnchorPhysics.setOrigin(actors[i].r,job.reference);
  Object.assign(p.states[i],{base,initial,strength,viewer,dynamics,origin})
 });
 const c=p.cache;
 c.setBudget(24*1024*1024);
 let id=0,first=0,frames=[];
 function collect(f){
  if(f<first)return;
  // Only the replica needs WASM pages. The viewport receives a complete
  // display pose and cloth state, including on frames between checkpoints.
  const snap=c.capture(f,false);
  frames.push({f,snap,interrupted:c.interruptions.has(f)})
 }
 c.onFrame=collect;
 function start(job){
  id=job.id;frames=[];c.cancel();
  if(!job.sheet)return;
  p.sheet=job.sheet;first=job.from;
  const from=c.start(job.g,job.to,first,input.origin);
  collect(from)
 }
 function advance(ms){
  if(!c.busy)return;
  c.run(ms);
  const done=!c.busy;
  if(frames.length||done)send({id,frames,done,cursor:p.frame});
  frames=[]
 }
 return {start,advance,get busy(){return c.busy},get frame(){return p.frame}}
}
function anchorBakeWorker(){
 let replica,timer,id;
 function fail(err){postMessage({id,error:err.message,frame:replica?.frame||0})}
 function advance(){
  try{
   replica.advance(12);
   if(replica.busy)timer=setTimeout(advance,0)
  }catch(e){fail(e)}
 }
 self.onmessage=({data})=>{
  clearTimeout(timer);id=data.id;
  try{
   if(data.input)replica=anchorBakeReplica(data.input,message=>postMessage(message));
   replica.start(data);
   if(replica.busy)advance()
  }catch(e){fail(e)}
 }
}
function anchorBakeSource(){
 return [rigWorkerBindings(),worldMapping,createWorldKernel,
  'const worldModuleData='+JSON.stringify(worldModuleData)+';',
  prepareRigContacts,createAnchorSheet,solveAnchorIK,createAnchorPhysics,
  'const AnchorSheet=createAnchorSheet(),AnchorPhysics=createAnchorPhysics();',
  anchorInvalidation,anchorReactorSave,anchorReactorRestore,createAnchorCache,
  anchorDigitPose,createAnchorPlayer,anchorBakeReplica,'('+anchorBakeWorker+')();'].join('\n')
}
// A blocked blob worker falls back to short time slices on a separate rig.
function anchorBakeLane(input,receive){
 let worker,replica,timer,last,closed=false;
 function failed(err){receive({id:last.id,error:err.message,frame:replica?.frame||0})}
 function pump(){
  if(closed||!replica)return;
  try{
   replica.advance(4);
   if(replica.busy)timer=setTimeout(pump,8)
  }catch(e){failed(e)}
 }
 function local(job){
  clearTimeout(timer);
  if(!job.sheet){replica?.start(job);return}
  timer=setTimeout(()=>{
   try{
    replica??=anchorBakeReplica(structuredClone(input),receive);
    replica.start(structuredClone(job));pump()
   }catch(e){failed(e)}
  },0)
 }
 function fallback(){
  worker?.terminate();worker=null;
  if(!closed&&last)local(last)
 }
 if(typeof Worker==='function'&&typeof rigWorkerBindings==='function'){
  try{
   const url=URL.createObjectURL(new Blob([anchorBakeSource()],{type:'text/javascript'}));
   try{worker=new Worker(url,{name:'Anchor · 物理动画'})}finally{URL.revokeObjectURL(url)}
   worker.onmessage=e=>{if(!closed&&worker&&e.data.id===last?.id){
    if(e.data.error)fallback();else receive(e.data)
   }};
   worker.onerror=e=>{e.preventDefault();fallback()};
   worker.onmessageerror=fallback
  }catch{fallback()}
 }
 return {
  get threaded(){return !!worker},
  send(job){
   if(closed)return;
   const init=!last;last=job;
   if(!worker)return local(job);
   try{worker.postMessage(init?{...job,input}:job)}catch{fallback()}
  },
  close(){closed=true;clearTimeout(timer);worker?.terminate();worker=null;replica=null}
 }
}
