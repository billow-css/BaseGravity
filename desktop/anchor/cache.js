"use strict";
// Snapshots stay in this process, on this cast and this solver build. Nothing
// from WASM memory is ever written to a project file or accepted from one.
function anchorInvalidation(a,b,interpolate=true){
 const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 if(a.fps!==b.fps||!eq(a.planes,b.planes))return 0;
 let from=Infinity;
 const changed=f=>{from=Math.min(from,f)};
 const prior=new Map(a.tracks.map(t=>[t.id,t]));
 const ends=new Set([...a.ends,...b.ends].filter(e=>
  !eq(a.ends.find(q=>q.id===e.id),b.ends.find(q=>q.id===e.id))).map(e=>e.id));
 for(const t of b.tracks){
  const old=prior.get(t.id);prior.delete(t.id);
  for(const k of t.binds||[])if(ends.has(k.id))changed(k.f);
  if(!old){changed(AnchorSheet.events(t)[0]?.f??Infinity);continue}
  const {keys,binds=[],pins=[],...identity}=t,{keys:before,binds:prev=[],pins:priorPins=[],...original}=old;
  for(let i=0;i<Math.max(pins.length,priorPins.length);i++){
   if(eq(pins[i],priorPins[i]))continue;
   const a=pins[i],b=priorPins[i];
   const j=eq(a?.[0],b?.[0])?1:0;
   changed(Math.min(a?.[j].f??Infinity,b?.[j].f??Infinity));break
  }
  if(!eq(identity,original))changed(0);
  for(let i=0;i<Math.max(binds.length,prev.length);i++){
   if(!eq(binds[i],prev[i])){changed(Math.min(binds[i]?.f??Infinity,prev[i]?.f??Infinity));break}
  }
  for(let i=0;i<Math.max(keys.length,before.length);i++){
   if(eq(keys[i],before[i]))continue;
   const left=keys[i-1];
   // A moved arrival or incoming tangent changes the preceding interpolation.
   const moving=left&&(['K','C'].includes(left.type)||left.type==='H'&&left.mode==='move');
   const sameArrival=(a,b)=>a&&b&&a.f===b.f&&a.space===b.space&&a.localTurn===b.localTurn&&eq(a.arm,b.arm)&&eq(a.basis,b.basis)&&eq(a.palm,b.palm)&&eq(a.v,b.v)&&eq(a.in,b.in)&&eq(a.turn,b.turn);
   if(interpolate&&moving&&!sameArrival(keys[i],before[i]))changed(left.f);
   else changed(Math.min(keys[i]?.f??Infinity,before[i]?.f??Infinity));
   break
  }
 }
 for(const t of prior.values())changed(AnchorSheet.events(t)[0]?.f??Infinity);
 return from
}
function anchorReactorSave(s,p,actor){
 if(!s?.api?.memory||s.worker)return null;
 const bytes=new Uint8Array(s.api.memory.buffer),pages=[];
 // Preserve even negative zero and subnormal values. Skip only all-zero pages.
 for(let i=0;i<bytes.length;i+=4096){
  if(new Uint32Array(bytes.buffer,i,1024).some(Boolean))pages.push([i,bytes.slice(i,i+4096)])
 }
 const index=q=>actor.r.P.indexOf(q);
 const bridge=s.bridge&&{...s.bridge,offsets:[...s.bridge.offsets].map(([q,v])=>[index(q),v])};
 return {pages,size:bytes.length,info:structuredClone(s.info),held:index(s.held),
  start:p.sheet.tracks.find(t=>t.offset===s.start)?.id,bias:s.bias?.slice(),bridge,
  old:s.old.map((v,i)=>v===actor.r.body[i].old?null:v.slice()),
  parts:structuredClone(s.parts),fingerTime:s.fingerTime}
}
function anchorReactorRestore(s,saved,p,r){
 if(!s?.api?.memory||s.worker)throw Error('当前求解器与状态锚不匹配');
 const pages=(saved.size-s.api.memory.buffer.byteLength)/65536;
 if(pages>0)s.api.memory.grow(pages);
 const bytes=new Uint8Array(s.api.memory.buffer);bytes.fill(0);
 for(const [i,page] of saved.pages)bytes.set(page,i);
 s.info=structuredClone(saved.info);s.parts=structuredClone(saved.parts);
 s.held=r.P[saved.held];s.bias=saved.bias?.slice();
 s.start=p.sheet.tracks.find(t=>t.id===saved.start)?.offset;
 s.bridge=saved.bridge&&{...saved.bridge,offsets:new Map(saved.bridge.offsets.map(([i,v])=>[r.P[i],v]))};
 s.fingerTime=saved.fingerTime;s.bands=r.limitSettings();s.started=true;
 s.old=saved.old.map((v,i)=>v?v.slice():r.body[i].old)
}
function createAnchorCache(p,kernel,blocked,restore,step,finish,report){
 const memory=new Map(),records=new Map(),copy=structuredClone,interruptions=new Set();
 let previous,marks=new Set(),budget=0,gravity,valid=0,dirty=0,job=null,failed=null;
 let limit=96*1024*1024;
 const cache={memory,records,update,start,run,cancel,preview,clear,interruptions,mark,automatic,
  load,capture,accept,forget,setBudget(bytes){limit=bytes},
  get busy(){return !!job},get goal(){return job?.to},get valid(){return valid},
  get dirty(){return dirty},get failed(){return failed},get bytes(){return budget},get marks(){return marks}};
 function forget(f){
  for(const [k,v] of memory)if(k>f){budget-=v.bytes;memory.delete(k)}
  dirty=Math.min(p.sheet.end,Math.max(dirty,valid));valid=Math.min(valid,f);
  for(const k of interruptions)if(k>=f)interruptions.delete(k);
  failed=null
 }
 function clear(){
  cancel();memory.clear();records.clear();interruptions.clear();budget=valid=dirty=0;failed=previous=null
 }
 function update(g=gravity){
  const s=p.sheet;
  let changed=!previous;
  if(previous){
   const from=g!==gravity?0:anchorInvalidation(previous,s);
   changed=from!==Infinity||s.end!==previous.end;
   if(from!==Infinity||s.end<previous.end){
    cancel();forget(Math.min(from,s.end));
    // Incoming handles can dirty a whole curve, but the artist's earlier
    // observed poses must not move when the later destination is edited.
    const direct=g!==gravity?0:anchorInvalidation(previous,s,false);
    for(const [k,v] of records){
     if(k>s.end||k>=direct&&(!v.manual||k>direct||!v.ids.some(id=>s.tracks.some(t=>t.id===id&&t.keys.some(a=>a.f===k))))){
      records.delete(k);budget-=v.bytes
     }
    }
   }
  }
  gravity=g;previous=copy(s);
  marks=new Set(s.tracks.flatMap(t=>[...AnchorSheet.events(t),...t.binds||[]].map(k=>k.f)));
  marks.add(0);marks.add(s.end);
  return changed
 }
 function save(f,store=memory,manual=false){
  const old=store.get(f);
  if(old&&(store===memory||old.manual&&!manual))return;
  // The viewport holds display poses only. Asking a dormant solver for a
  // session here would refit the rig just as the artist records the frame.
  put(store,f,capture(f,!p.transport,manual))
 }
 function capture(f,full=true,manual=false){
  const ids=manual?p.sheet.tracks.filter(t=>t.keys.some(k=>k.f===f)).map(t=>t.id):[];
  const snap={bytes:0,manual,ids,exact:true,stops:copy(p.stops),blocked:copy(blocked),actors:[]};
  p.actors.forEach((a,i)=>{
   const r=a.r,state=p.states[i];
   const reactor=full&&kernel?.using(r)?anchorReactorSave(kernel.ensure(a),p,a):null;
   const dynamics=r.surface.captureDynamics();
   if(dynamics.trail.length)dynamics.trail=copy(dynamics.trail);
   const grip=p.sheet.tracks.some(t=>t.kind==='body'&&t.actor===i&&AnchorSheet.sample(t,f-.001));
   if(!reactor&&(r.drive.enabled||grip&&p.sheet.tracks.some(t=>t.kind==='body'&&t.actor===i&&AnchorSheet.sample(t,f))))snap.exact=false;
   const pose=copy(r.snapshot());
   snap.bytes+=dynamics.cloth.byteLength+(reactor?.pages.length||0)*4096+
    32768+pose.points.length*160+pose.frames.length*200+4096*dynamics.trail.length;
   snap.actors.push({pose,reactor,dynamics,faces:copy(state.faces),strength:r.drive.strength,
    turns:reactor?AnchorPhysics.saveTurns(r,state):null,
    axis:r.trunk.waist.chestAxis?.slice(),rolls:r.limits.map(l=>l.tip.motionRoll),
    digits:r.hands.digits.map(d=>[d.idle,d.bend,d.splay])})
  });
  return snap
 }
 function put(store,f,snap){
  const old=store.get(f);
  if(snap.bytes>limit)throw Error('单帧超过可用缓存，建议减少角色数量');
  if(old){store.delete(f);budget-=old.bytes}
  while(budget+snap.bytes>limit){
   const list=[memory,records];
   const evict=test=>{
    for(const m of list)for(const [k,v] of m)if(test(k,v)){
     m.delete(k);budget-=v.bytes;return true
    }
   };
   if(!evict((k,v)=>!marks.has(k)&&!v.manual)&&!evict((k,v)=>!v.manual))evict(()=>true)
  }
  store.set(f,snap);budget+=snap.bytes
 }
 function accept(f,snap){
  put(memory,f,snap);valid=Math.max(valid,f)
 }
 function load(f,snap=memory.get(f)){
  if(!snap){restore(false);return}
  p.actors.forEach((a,i)=>{
   const {r}=a,s=r.surface,v=snap.actors[i],state=p.states[i];
   r.restore(copy(v.pose));r.drive.strength=v.strength;
   state.turns=null;
   if(v.reactor){
    // A new reactor fits its default pose and resets velocities. Keep the
    // incoming rig intact before hooking up the reactor's previous positions.
    const drive={...r.drive};
    AnchorPhysics.handoff(a,kernel,true);
    Object.assign(r.drive,drive);
    const session=kernel.ensure(a);
    anchorReactorRestore(session,v.reactor,p,r);
    AnchorPhysics.restoreTurns(r,state,session,v.turns)
   }
   r.trunk.waist.chestAxis=v.axis?.slice();
   r.limits.forEach((l,j)=>{l.tip.motionRoll=v.rolls[j]});
   r.hands.digits.forEach((d,j)=>{[d.idle,d.bend,d.splay]=v.digits[j];r.hands.pose(d)});
   s.applyDynamics(v.dynamics);state.faces=copy(v.faces);state.cache=null
  });
  for(const [list,saved] of [[blocked,snap.blocked],[p.stops,snap.stops]]){
   list.clear();for(const [id,v] of saved)list.set(id,copy(v))
  }
  p.frame=f;finish(0)
 }
 function preview(f){
  const recorded=records.get(f),snap=recorded||memory.get(f);
  if(job||p.playing||!snap)return false;
  // The transport holds this frame without changing the user's world switch.
  if(!p.transport)p.world=false;
  load(f,snap);
  report(f+' 帧 · '+(recorded?(recorded.manual?'已还原记帧姿态':'已还原实时姿态'):'已还原演算状态')+(p.transport?'':' · 世界已暂停'));
  return true
 }
 // Live observations are independent of the deterministic prefix. Never
 // continue an offline bake from a world that ran with the playhead stopped.
 function mark(f){
  if(!job&&Math.round(p.frame)===f&&marks.has(f)){
   try{save(f,records,true)}catch(e){report(e.message)}
  }
 }
 function automatic(g,canonical){
  const f=p.frame;
  if(job||!Number.isInteger(f))return;
  const next=canonical&&g===gravity&&f===valid+1;
  if(marks.has(f)||f%p.sheet.fps===0){
   if(next||canonical&&g===gravity&&f<=valid)save(f);
   else save(f,records)
  }
  if(next)valid=f
 }
 function cancel(){job=null}
 function start(g,to=p.sheet.end,through=to,origin=null){
  cancel();update(g);p.world=p.playing=false;
  to=clamp(Math.round(to),0,p.sheet.end);
  const from=Math.max(0,...[...memory].filter(([k,v])=>k<=through&&k<=to&&k<=valid&&(k===to||v.exact)).map(([k])=>k));
  if(from===0&&!origin)restore(false);else load(from,from?memory.get(from):origin);
  if(!memory.has(from))save(from);
  job={from,to,gravity:g};failed=null;
  report('从 '+from+' 帧续算至 '+to+' 帧');
  return from
 }
 function run(ms=10){
  if(!job)return;
  const stop=performance.now()+ms;
  try{
   while(p.frame<job.to){
    const steps=120/p.sheet.fps,base=p.frame;
    for(let i=1;i<=steps;i++){
     step(job.gravity);p.frame=base+i/steps
    }
    finish(1/p.sheet.fps);
    if(!p.actors.every(a=>a.r.P.every(q=>q.p.every(Number.isFinite))))throw Error('检测到无效位置');
    if(marks.has(p.frame)||p.frame===job.to||p.frame%p.sheet.fps===0)save(p.frame);
    valid=Math.max(valid,p.frame);
    cache.onFrame?.(p.frame);
    if(performance.now()>=stop)break
   }
   if(p.frame>=job.to){
    report('已烘焙 '+job.from+' → '+job.to+' 帧 · '+memory.size+' 个世界状态');job=null
   }
  }catch(err){
   failed=Math.floor(p.frame);cancel();throw err
  }
 }
 return cache
}
