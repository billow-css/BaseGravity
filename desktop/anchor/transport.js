"use strict";
// World permission and playhead motion are independent. Once a frame belongs
// to a shot, only the transport may present it. Pausing must not add gravity
// or let an asynchronous result advance the visible actor.
function createAnchorTransport(p,scene,kernel,report,notify,makeLane=anchorBakeLane){
 const c=p.cache;
 let held=false,origin,lane,job,seq=0,timer=0,closed=false,g=9.81;
 let pending=null,remainder=0,failure=null,cursor=0;
 const api={update,seek,hold,home,play,world,tick,reset,close,
  get held(){return held},get busy(){return !!job},get cursor(){return cursor},
  get goal(){return job?.to},get pending(){return pending},get failed(){return failure},
  get threaded(){return !!lane?.threaded},get live(){return p.world&&!held&&!p.playing}};
 p.transport=api;p.world=true;
 const authored=()=>p.sheet.tracks.some(t=>t.keys.length||t.pins?.length)||p.sheet.planes.length;
 function stop(){
  const sent=job?.sent;
  seq++;clearTimeout(timer);timer=0;job=null;
  if(sent)lane?.send({id:seq})
 }
 function reset(){
  stop();lane?.close();lane=null;origin=null;failure=null;pending=null;
  cursor=remainder=0;held=false;c.clear();
  const enabled=p.world;p.reset();p.world=enabled
 }
 function close(){
  closed=true;stop();lane?.close();lane=null;origin=null
 }
 function hold(){
  held=true;p.playing=false;remainder=0
 }
 function begin(){
  held=true;
  if(origin)return;
  origin=c.capture(0);
  c.accept(0,origin)
 }
 function error(err,f){
  stop();failure=f;p.playing=false;pending=null;
  report('自动演算暂停 · '+err.message);notify(true)
 }
 // An authoring frame is shared by all targets at this time. Re-baking
 // a changed arrival must not change the IK's initial joint configuration.
 function referenceAt(f){
  if(!p.ikPreview||p.playing)return;
  const record=c.records.get(f);
  if(record?.manual&&record.ids.some(id=>p.sheet.tracks.some(t=>t.id===id&&t.kind==='body'&&t.keys.some(k=>k.f===f))))return record
 }
 function show(f,snap){
  const base=referenceAt(f);
  c.load(f,base||snap);pending=null;held=true;
  if((base||f===0)&&!p.playing)for(let i=0;i<p.actors.length;i++)p.previewPose(i)
 }
 function receive(m){
  if(closed||!job||m.id!==seq||!p.world)return;
  if(m.error)return error(Error(m.error),m.frame);
  let changed=false;
  try{
   for(const {f,snap,interrupted} of m.frames){
    if(f!==0)c.accept(f,snap);
    if(interrupted)c.interruptions.add(f);
    if(!p.frozen&&!p.drag&&!p.editing&&pending===f&&p.frame===f){
     show(f,snap);changed=true
    }
   }
   cursor=m.cursor;
   if(m.done){
    job=null;
    if(c.valid<p.sheet.end)queue(c.valid,p.sheet.end)
   }
   notify(changed)
  }catch(e){error(e,m.cursor)}
 }
 function dispatch(){
  clearTimeout(timer);timer=0;
  if(!job||job.sent||closed||!p.world)return;
  const work=job;
  try{
   lane??=makeLane(anchorBakeInput(p,scene,kernel,origin),receive);
   work.sent=true;
   lane.send({id:work.id,g,from:work.from,to:work.to,sheet:p.sheet})
  }catch(e){error(e,work.from)}
 }
 function queue(from,to,delay=0){
  if(!p.world||closed)return;
  stop();failure=null;cursor=from;
  job={id:seq,from,to,sent:false};
  if(delay)timer=setTimeout(dispatch,delay);else dispatch()
 }
 // If the requested frame was evicted, regenerate its neighbourhood from the
 // nearest resumable checkpoint. The replica retains the earlier valid prefix.
 function request(f){
  if(!p.world||failure!==null)return;
  if(job&&f>=job.from&&f<=job.to&&cursor<=f){
   if(p.playing)dispatch();
   return
  }
  if(f<=c.valid)queue(f,Math.min(p.sheet.end,f+2*p.sheet.fps));
  else queue(c.valid,p.sheet.end)
 }
 function update(gravity,mark=null){
  g=gravity;
  const changed=c.update(g);
  if(!origin&&!authored()&&mark===null)return;
  begin();
  if(!changed&&pending===p.frame&&!p.frozen&&!p.drag&&!p.editing&&c.memory.has(p.frame)){
   show(p.frame,c.memory.get(p.frame));notify(true)
  }
  if(mark!==null&&(pending===null||p.ikPreview))c.mark(mark);
  if(!changed)return;
  stop();failure=null;
  // While a replacement is pending, keep the current display instead of
  // moving the playhead to an earlier simulation checkpoint.
  pending=p.frame>c.valid&&!referenceAt(p.frame)?p.frame:null;
  if(p.world&&c.valid<p.sheet.end)queue(c.valid,p.sheet.end,p.playing?0:115)
 }
 function seek(f,reference=false){
  hold();pending=null;p.seek(f);
  const at=p.frame;
  if(!origin&&at===0&&!authored())return;
  begin();
  if(reference&&c.records.has(at)){c.preview(at);return}
  const snap=referenceAt(at)||(at===0?origin:c.memory.get(at));
  if(snap){show(at,snap);return}
  pending=at;request(at)
 }
 function home(){
  if(origin||authored())seek(0,false);
  else reset()
 }
 function play(){
  p.endDrag();
  if(p.playing){hold();return}
  if(p.frame>=p.sheet.end)seek(0,false);
  if(p.world){
   begin();
   if(p.frame===0&&!c.memory.has(0))c.accept(0,origin);
   if(!c.memory.has(p.frame)){
    pending=p.frame;request(p.frame)
   }else if(!job&&c.valid<p.sheet.end)queue(c.valid,p.sheet.end);
   dispatch()
  }
  held=true;p.playing=true;remainder=0;
  if(p.ikPreview&&c.memory.has(p.frame))show(p.frame,c.memory.get(p.frame))
 }
 function world(){
  p.endDrag();
  p.world=!p.world;
  if(!p.world){stop();return}
  failure=null;
  if(!origin&&!authored()&&!p.playing&&p.frame===0){held=false;pending=null;return}
  begin();
  const snap=c.memory.get(p.frame);
  if(!snap){pending=p.frame;request(p.frame)}
  else{
   if(pending!==null)show(p.frame,snap);
   if(c.valid<p.sheet.end)queue(c.valid,p.sheet.end)
  }
 }
 function tick(dt){
  if(api.live){p.tick(dt,g);return true}
  if(!p.playing||p.world&&pending!==null)return false;
  const fps=p.sheet.fps;
  remainder+=Math.min(.1,dt)*fps;
  const n=Math.floor(remainder+1e-7);
  if(!n)return false;
  let f=Math.min(p.sheet.end,p.frame+n);
  // Never skip an uncomputed interval or double-apply a live physics step.
  // On a slow first pass the animation waits at the last complete frame.
  if(p.world){
   for(let i=p.frame+1;i<=f;i++)if(!c.memory.has(i)){
    request(i);f=i-1;remainder=Math.min(remainder,f-p.frame+1);break
   }
  }
  if(f===p.frame)return false;
  remainder=Math.max(0,remainder-(f-p.frame));
  const snap=c.memory.get(f);
  if(snap)show(f,snap);
  else{p.frame=f;pending=f}
  if(f>=p.sheet.end){p.playing=false;remainder=0}
  return true
 }
 return api
}
