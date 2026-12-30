'use strict';
function createWorldKernel(automatic=false){
 const check=(ok,text)=>{if(!ok)throw Error(text)};
 function swing(base,rest,aim){
  const a=unit(applyR(base,rest)),b=unit(aim),v=cross(a,b),c=dot(a,b);
  if(c<-.99999){
   const n=unit(cross(a,Math.abs(a[0])<.8?axes[0]:axes[1]));
   return base.map(x=>sub(mul(n,2*dot(n,x)),x))
  }
  return base.map(x=>add(add(x,cross(v,x)),mul(cross(v,cross(v,x)),1/(1+c))))
 }
 const map=worldMapping({sub,add,len,mul,check,axes,applyR,neckLimits,swing});
 const state=new WeakMap(),config={version:automatic?2:1,automatic,assist:true,transfer:true,idle:50,gain:1};
 let module;
 function instantiate(compiled){
  const denied=()=>8;
  const api=new WebAssembly.Instance(compiled,{wasi_snapshot_preview1:{
   fd_close:denied,fd_seek:denied,fd_write:denied
  }}).exports;
  api._initialize();
  return api
 }
 function input(api,data){
  check(data.length<=131072&&data.every(Number.isFinite),'模型物理数据超出范围');
  new Float64Array(api.memory.buffer,api.buffer(),data.length).set(data);
  return data.length
 }
 // One in-flight frame, one owner of integration. The UI never waits on
 // a worker promise and a paused scene only accepts results on resume.
 function thread(){
  let reactor,size;
  self.onmessage=({data:d})=>{
   if(d.module){
    reactor=instantiate(d.module);
    size=reactor.create(input(reactor,d.data),...d.origin);
    if(!size||size!==d.size)throw Error('Invalid world binding');
    return
   }
   const allFrames=d[0][2];
   const pose=new Float64Array(size*(allFrames?d.length:1));
   for(const [index,[cmd,contact]] of d.entries()){
    const n=reactor.advance(...cmd,contact?input(reactor,contact):0);
    if(n!==size)throw Error('Unexpected world frame');
    if(allFrames||index===d.length-1)
     pose.set(new Float64Array(reactor.memory.buffer,reactor.result(),size),allFrames?index*size:0)
   }
   self.postMessage(pose,[pose.buffer])
  }
 }
 function launch(s){
  s.started=true;
  if(typeof Worker!=='function')return;
  let worker,url;
  try{
   const src=['"use strict";','const check='+check+';',instantiate,input,'('+thread+')();'].join('\n');
   url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
   worker=new Worker(url,{name:'BaseGravity 2.0'});
   const fail=()=>{
    if(state.get(s.r)?.session===s)drop(s.r,'后台求解中断')
   };
   worker.onerror=e=>{e.preventDefault();fail()};
   worker.onmessageerror=fail;
   worker.onmessage=({data})=>{
    if(state.get(s.r)?.session!==s)return;
    clearTimeout(s.timer);
    if(data.length!==s.size*(s.frames?.length||1)||!data.every(Number.isFinite))return fail();
    s.pending=false;s.output=data
   };
   worker.postMessage({module,data:s.data,origin:s.origin,size:s.size});
   s.worker=worker;s.api=null;s.data=null;s.fail=fail
  }catch(error){
   worker?.terminate();
   console.warn('2.0 使用同步求解',error)
  }finally{if(url)URL.revokeObjectURL(url)}
 }
 function schedule(actors,steps){
  if(!steps||actors.some(a=>wants(a.r)&&state.get(a.r)?.session?.pending))return false;
  for(const a of actors){
   bind(a);
   const st=state.get(a.r);
   // Do not instantiate mid-batch or the resumed actor would stay on
   // the main thread instead of returning to its own worker.
   if(st.resume)st.resume.batch=steps;
   const s=ensure(a);
   if(!s)continue;
   const {r}=s,reason=blocked(r);
   if(reason){drop(r,reason,true);continue}
   if(!s.started)launch(s);
   if(!s.worker)continue;
   if(s.output){
    // Preserve taps that arrived while the previous batch was running.
    const deltas=r.body.map((q,i)=>s.old[i]===q.old?null:sub(q.old,s.old[i]));
    // Match each 120 Hz input to its solved wrist, palm load and chain roots.
    if(s.frames){
     for(let i=0;i<s.frames.length;i++){
      const {dt,fingers,drag,active,frame,bake}=s.frames[i];
      apply(s,s.output.subarray(i*s.size,(i+1)*s.size),dt,fingers,drag,active,frame);
      if(bake&&bake===r.extensions.bake)bake()
     }
     s.frames.length=0
    }else apply(s,s.output,s.elapsed);
    for(let i=0;i<deltas.length;i++)if(deltas[i]){
     const q=r.body[i];q.old=add(q.old,deltas[i])
    }
    s.output=null
   }
   if(!s.chains&&!s.tail&&!r.hands.digits.length)s.frames=r.action?.clip||r.extensions.bake?[]:null;
   s.jobs=[];s.remaining=steps;s.elapsed=0
  }
  return true
 }
 function submit(s,cmd,contact,dt,fingers,drag,active,frame){
  s.jobs.push([cmd,contact]);s.elapsed+=dt;
  if(s.frames){
   // The controller reuses the pointer objects until the next paint.
   const touch=fingers?{...fingers,palm:fingers.palm?{...fingers.palm}:null}:null;
   const pull=drag?.a?.soft&&!s.ids.has(drag.a)?{a:drag.a,target:drag.target.slice()}:
    drag?.arms?{arms:drag.arms.slice()}:null;
   s.frames.push({dt,fingers:touch,drag:pull,active,frame,bake:s.r.extensions.bake})
  }
  if(--s.remaining)return;
  s.pending=true;
  s.timer=setTimeout(s.fail,8000);
  s.jobs[0][2]=!!s.frames;
  s.worker.postMessage(s.jobs);s.jobs=null
 }
 function fit(actor){
  const r=actor.r,arms=r.limits.filter(t=>!t.isLeg),legs=r.limits.filter(t=>t.isLeg);
  const g={arms,legs,nodes:r.body};
  const tails=automatic&&!map.supportsTail(r.tails)?[]:r.tails;
  const tail=tails.length?r.chains.find(c=>c.nodes[0]===tails[0]):null;
  const shape=map.fit(r,g);
  const data=map.packet(shape,tail?map.chainInput(r,g):[],null).concat(map.rigLimits(r,g));
  data.push(r.top.r[2]-r.trunk.upper[3].r[2]);
  for(const {a,b,c,tip} of arms){
   const down=[0,-1,0],upper=swing(axes,sub(b.r,a.r),down);
   const fore=swing(upper,sub(c.r,b.r),down);
   const side=applyR(fore,tip.end.side),axis=applyR(fore,tip.end.axis);
   data.push(...side,...mul(axis,-1),+tip.rollBones.some(id=>id>=0))
  }
  const {waist,pelvis,chest,upper}=r.trunk;
  const ids=new Map([[waist,0],[pelvis,0],[chest,1],[upper[3],2],[r.top,2]]);
  for(const i of [0,1]){
   let id=3+6*i;
   for(const l of [arms[i],legs[i]]){
    ids.set(l.a,id++);ids.set(l.b,id++);ids.set(l.c,id);ids.set(l.d,id++)
   }
  }
  const specs=new Set([...r.active,r.cranium,...r.limits.flatMap(l=>[l.upper,l.parent,l.tip])]);
  specs.delete(null);specs.delete(undefined);
  for(const q of tails)ids.set(q,15);
  const chains=r.chains.some(c=>c!==tail);
  return {r,g,data,ids,specs,tail,tails,chains,model:actor.model,chestHeight:.82*shape.back-shape.waist,frames:chains||tail||r.hands.digits.length?[]:null,
   ...map.handState()}
 }
 function view(s,n){
  const count=116+3*s.tails.length;
  check(n===count,'内核返回的数据长度异常');
  const row=new Float64Array(s.api.memory.buffer,s.api.result(),count);
  check(row.every(Number.isFinite),'物理计算异常');
  return row
 }
 function apply(s,row,dt,fingers,drag,active,frameData){
  const {r,g}=s,drive=r.drive;
  const vector=i=>[row[i*3],row[i*3+1],row[i*3+2]];
  const points=Array.from({length:23},(_,i)=>vector(i));
  const basis=Array.from({length:9},(_,i)=>vector(points.length+s.tails.length+i));
  const pose=map.frame(r,g,points,[],basis[0]);
  // The two skeletons need not have identical bone lengths or stops.
  // Keep C0 continuity at the interface and fade only the fit residual.
  // Never send this residual back to WASM as a contact impulse.
  const bridge=s.bridge;
  let weight=0;
  if(bridge){
   bridge.time+=dt;
   const t=Math.min(1,bridge.time/bridge.duration);
   weight=(1-t)*(1-t)*(1+2*t);
   if(t===1)s.bridge=null
  }
  const place=(q,p)=>{
   if(bridge&&weight){
    if(!dt){
     const gap=sub(q.p,p);
     bridge.offsets.set(q,gap);
     bridge.duration=Math.max(bridge.duration,Math.min(.24,len(gap)/1.8))
    }
    p=add(p,mul(bridge.offsets.get(q),weight))
   }
   q.old=dt?q.p:p.slice();q.p=p
  };
  g.nodes.forEach((q,i)=>place(q,pose[i]));
  s.tails.forEach((q,i)=>place(q,vector(23+i)));
  for(const [i,l] of g.arms.entries())l.tip.motionRoll=row.at(-19+i);
  const rotations=map.rotations(r,g,basis);
  const {waist,pelvis,hips,torso}=r.trunk;
  waist.chestAxis=basis[0];
  const hip=hips(),chest=torso();
  for(const spec of s.specs){
   const {a,b}=spec;
   if(spec.soft||!a||!b||!s.ids.has(a)||!s.ids.has(b))continue;
   spec.rotation=a===waist&&b===pelvis?hip:rotations.get(a)||
    (a===waist?chest:swing(axes,sub(b.r,a.r),sub(b.p,a.p)));
   if(!dt||!spec.palm)spec.twist=0
  }
  if(dt)r.orientPalms(dt,true);
  if(s.tail){
   // Transport the skin frame along the solved tail. Never project its
   // points a second time in the accessory pass.
   // Use the fitted pelvis axes that define the tail rest offsets.
   // hips() includes a separate rest correction for the 1.x skin.
   let parent=frame(sub(points[4],points[12]),sub(points[20],points[0]));
   for(const bone of s.tail.bones){
    const {a,b}=bone;
    bone.rotation=parent=swing(parent,b.delta,sub(b.p,a.p))
   }
  }
  if(s.chains&&(dt||!bridge))r.stepChains(dt,drag?.a?.soft&&!s.ids.has(drag.a)?drag:null,!s.tail);
  const [left,right,stance,busy,action,steps,gear,assist,recovering,following]=row.subarray(-10);
  const motion=Math.max(0,row.at(-17)),settling=row.at(-17)<0;
  s.info={stance,busy,action,steps,gear,assist,recovering,following,palms:[left,right],
   motion,settling,weights:motion?Array.from(row.subarray(-16,-10)):null};
  drive.phase=!drive.enabled?'off':settling?'recover':motion===2?'motion':recovering?'rising':busy?'recover':action===11?'fallen':
   action>=7&&action<=9?'brace':stance===1?'seat':stance===2?'kneel':gear?'step':following?'follow':'stand';
  drive.idle=(drive.idle||0)+dt;
  if(frameData?.live)worldVMD.record(s,frameData.live,row.at(-20));
  else s.lastLive=null;
  if(dt)map.stepHands(s,dt,fingers,drag,active,frameData?.digits);
  else for(const digit of r.hands.digits)r.hands.pose(digit);
  s.old=r.body.map(q=>q.old);
 }
 function reactor(){
  module??=new WebAssembly.Module(Uint8Array.from(atob(worldModuleData),c=>c.charCodeAt(0)));
  return instantiate(module)
 }
 function create(a,state){
  const s=fit(a),r=a.r,api=reactor();
  const [x,,z]=r.origin(),forward=r.trunk.hips()[2];
  const yaw=Math.atan2(forward[0],forward[2]);
  s.origin=[state.resume?.stance||0,x,state.height||0,z,yaw];
  const fitPose=state.resume||r.pose.fixed.size||state.live;
  if(fitPose)s.data.push(...map.handoff(r,s.g,s.chestHeight,state.resume?.dt||1/120,s.tails));
  const count=s.size=api.create(input(api,s.data),...s.origin);
  s.api=api;
  const row=view(s,count);
  if(fitPose)s.bridge={offsets:new Map(),time:0,duration:.075};
  clearDrive(r);apply(s,row,0);
  state.session=s;state.height=0;state.resume=null;state.reason='';
  r.surface?.sync();r.surface?.display(false);
  return s
 }
 function samples(s,env,dt,eye,action){
  const {r,ids}=s,impulses=new Map(),data=[0,0];
  // Surface presses edit the Verlet history. Translate their delta to
  // a single impulse, without reapplying the reactor's own movement.
  r.body.forEach((q,i)=>{
   if(s.old[i]===q.old||!q.w)return;
   const id=ids.get(q);
   if(id==null)return;
   const delta=mul(sub(s.old[i],q.old),1/(dt*q.w));
   s.old[i]=q.old;
   impulses.set(id,add(impulses.get(id)||[0,0,0],delta))
  });
  for(const [id,v] of impulses){data.push(id,...v);data[0]++}
  if(env)for(const {a,b,t,n,target} of env(true)||[]){
   const first=ids.get(a),second=ids.get(b);
   if(!(first<15&&second<15))continue;
   const gap=dot(mix(a.p,b.p,t),n)-target;
   data.push(first,second,t,...n,gap);
   if(++data[1]===256)break
  }
  // Capture attention on the host clock. Worker batches receive a copy
  // of each target, including a touch that expired before the batch ended.
  if(eye)data.push(...eye);
  if(action?.attention>0&&action.response&&action.focus)
   data.push(...action.focus,Math.min(1,action.attention*4));
  return data.length===2?null:data
 }
 function advance(s,record,dt,gravity,drag,fingers,env,viewer){
  const {r,api}=s;
  // Keep the original soft grip for the host chain, but let the body
  // solver see its attachment. The native tail already reacts internally.
  const load=drag&&s.ids.get(drag.a)!==15?r.attachment(drag,!s.tail):null;
  // The neck base belongs to the rib cage, not to the swivelling skull.
  const neck=!r.drive.enabled&&drag?.a===r.trunk.upper[3];
  const id=load?s.ids.get(load.a):neck?1:drag?(s.ids.get(drag.a)??(drag.a.soft?-1:undefined)):-1;
  check(Number.isInteger(id),'当前部件没有 2.0 抓点');
  // Measure the tip offset once at acquisition, even if the caller
  // creates a fresh input packet for every step in the same batch.
  if(s.held!==drag?.a||s.start!==drag?.start){
   s.held=drag?.a;s.start=drag?.start;
   if(id>=0&&!load){
    const anchor=id===15?r.tails.at(-1):id===0?r.trunk.waist:id===2?r.top:
     s.g.arms.find(l=>l.c===drag.a)?.d||s.g.legs.find(l=>l.d===drag.a)?.c||drag.a;
    s.bias=sub(anchor.p,drag.a.p)
   }
  }
  const passive=!r.drive.enabled&&!load&&id>=0&&id<=2;
  let bias=s.bias;
  if(passive){
   // Reproject the offset between the picked landmark and its mass point.
   const {waist,upper}=r.trunk;
   const anchor=id===0?waist.p:id===2?r.top.p:add(waist.p,mul(unit(sub(upper[3].p,waist.p)),s.chestHeight));
   bias=sub(anchor,drag.a.p)
  }
  const target=load?load.target:id>=0?add(drag.target,bias):[0,0,0];
  const a=r.action,active=r.drive.enabled&&gravity>0;
  const eye=active&&a?.gaze&&(viewer||a.viewer);
  if(a){
   a.attention=active?Math.max(0,a.attention-dt):0;
   a.flare=0;a.petting=false
  }
  const flags=+config.assist+2*config.transfer+4*(r.drive.autoRise!==false)
   +8*(a?.gaze===false)+16*(a?.response===false)+32*!!eye;
  let contact=samples(s,env,dt,eye,a);
  if(load){
   contact??=[0,0];
   contact.splice(2,0,load.travel,load.strength,...load.lever,...load.a.p)
  }
  // Send changes with the next physics sample, not a new actor. A batch
  // can contain both old and new samples across a live inspector edit.
  const next=r.limitSettings(),changed=s.bands!==next;
  if(changed){
   s.bands=next;
   contact??=[0,0];contact.splice(2,0,...next.slice(0,24));
   map.handLimits(s,next)
  }
  let frame=null;
  // Finish returning to standing before starting a full-body clip.
  const full=!!a?.clip?.fullBody;
  if(full&&active&&s.loaded!==a.clip&&record.pose<0&&s.info?.stance)record.pose=0;
  s.loaded=a?.clip;
  const transitioning=waitReason(s.info,r);
  // A cold import should start at the same beat as D. Keep the live
  // character free to stand, recover and accept input while C is built.
  if(a?.clip&&!a.clip.layer?.waiting&&active&&!transitioning&&!(full&&(s.info?.stance||record.pose>0))){
   frame=worldVMD.sample(s,a.clip,dt);
   contact??=[0,0];contact.splice(2,0,...frame.packet);
   const side=id>=3&&id<=5?0:id>=9&&id<=11?1:-1;
   if(side!==-1)r.hands.digits.forEach((f,i)=>{
    if(f.hand===s.g.arms[side].d)frame.digits[i]=0
   })
  }else s.clip=null;
  if(!frame&&active&&!transitioning&&(frame=r.extensions.anchorMotion||(r.extensions.exploreMotion||r.extensions.workMotion)?.(dt,drag))){
   contact??=[0,0];contact.splice(2,0,...frame.packet)
  }
  const control=map.controls(s,drag,dt);
  if(control){contact??=[0,0];contact.splice(2,0,...control)}
  const cmd=[2,id,...target,config.gain,r.drive.enabled?r.drive.strength:0,
   gravity,config.idle/100,flags+(load?64:0)+(passive?128:0)+(changed?256:0)+(frame?512:0)+(control?1024:0),record.pose,...record.push];
  record.push=[0,0,0];record.pose=-1;
  if(s.worker)return submit(s,cmd,contact,dt,fingers,drag,active,frame);
  s.started=true;
  const count=api.advance(...cmd,contact?input(api,contact):0);
  apply(s,view(s,count),dt,fingers,drag,active,frame);r.extensions.bake?.()
 }
 function waitReason(info,r){
  if(info?.recovering)return '起身中';
  if(info?.busy)return '换姿中';
  if(info?.action===11)return r.drive.autoRise===false?'已倒地，等待手动起身':'等待起身';
  if(info?.action===10)return '起身收稳';
  return info?.action>=7&&info.action<=9?'落地保护中':''
 }
 const {blocked}=map;
 function resetState(r,height=0){
  const st=state.get(r);
  if(!st)return;
  if(st.session?.worker){
   clearTimeout(st.session.timer);
   st.session.worker.terminate()
  }
  if(r.trunk)r.trunk.waist.chestAxis=null;
  for(const {tip} of r.limits)tip.motionRoll=0;
  Object.assign(st,{height,live:false,pose:-1,push:[0,0,0],reason:'',session:null,resume:null});
 }
 function clearDrive(r){
  for(const f of r.hands.digits){f.splay=f.idle=f.bend=0;f.track=null}
  Object.assign(r.drive,{plan:null,rise:null,recovery:null,legs:null,footing:null,lead:null,walk:null,
   heading:null,armSample:null,clock:0,phase:'off',gain:0,arms:0,touched:false});
  for(const leg of r.limits)if(leg.isLeg)leg.c.traction=leg.d.traction=null
 }
 function drop(r,why='',temporary=false){
  const st=state.get(r);
  if(!st)return;
  const stance=st.session?.info?.stance||0;
  if(st.session){
   // Automatic handoff retains the last solved velocities.
   if(!automatic)for(const q of r.P)q.old=q.p.slice();
   clearDrive(r);
   r.wake()
  }
  if(why&&r.action?.clip?.layer)r.action.clip.layer.waiting=false;
  resetState(r);st.reason=why;st.live=automatic;
  if(temporary)st.resume={stance,clear:0,batch:0};
  if(why)api.notice?.(r,why)
 }
 function wants(r){return config.version===2&&(!automatic||!!r.drive?.enabled)}
 function enabled(r,st){
  if(wants(r))return true;
  if(automatic&&(st.session||st.reason))drop(r);
  return false
 }
 function ensure(a){
  const r=a.r,st=state.get(r);
  if(!st||r.extensions.nerveOwner||!enabled(r,st))return null;
  if(st.reason&&(!st.resume||st.resume.clear<2||blocked(r)))return null;
  if(st.session)return st.session;
  try{
   const reason=blocked(r);
   if(reason){drop(r,reason,true);return null}
   return create(a,st)
  }catch(err){
   console.warn('BaseGravity 2.0',err);
   drop(r,err.fitReason?'无法拟合 · '+err.fitReason:'无法拟合此角色');return null
  }
 }
 function bind(a){
  const r=a.r;
  if(state.has(r))return;
  const reset=r.reset,push=r.push,restore=r.restore;
  const st={};state.set(r,st);resetState(r);
  if(automatic)map.installParts(r);
  r.reset=(height,...args)=>{r.extensions.nerveOwner?.stop();r.extensions.bake?.stop();resetState(r,height);return reset(height,...args)};
  r.restore=data=>{
   r.extensions.bake?.stop();resetState(r);restore(data);
   if(automatic)st.live=true;
   else if(config.version===2)drop(r,'还原的场景姿势')
  };
  r.push=velocity=>{
   if(wants(r)&&!st.reason&&ensure(a))st.push=add(st.push,velocity);
   else push(velocity)
  };
  const legacy=r.step;
  r.useWorld=()=>api.using(r);
  r.step=(...args)=>{
   if(r.extensions.nerveOwner){if(args[2]||args[3]||args[4]||args[6]?.size||r.pose.fixed.size)r.extensions.nerveOwner.stop();else return}
   if(run(...args))return;
   st.height=0;st.live=automatic;
   if(st.reason&&r.surface)r.surface.settings.g=args[1];
   legacy(...args);r.extensions.bake?.()
  };
  function run(dt,gravity,drag,fingers,support,eye,palms,env){
   if(!enabled(r,st)||(st.reason&&!st.resume))return false;
   const reason=blocked(r,drag,support,palms);
   if(reason){
    if(!st.resume)drop(r,reason,true);
    st.reason=reason;st.resume.clear=0;
    return false
   }
   if(st.resume){
    const h=st.resume;h.dt=dt;
    if(h.batch>0){h.batch--;h.clear++;return false}
    if(h.clear++<2)return false
   }
   const s=ensure(a);
   if(!s)return false;
   try{advance(s,st,dt,gravity,drag,fingers,env,eye);return true}
   catch(err){console.warn('BaseGravity 2.0',err);drop(r,'求解中断');return false}
  }
 }
 const api={
  config,bind,ensure,schedule,dispose:r=>{r.extensions.bake?.stop();resetState(r)},
  preview(r,grip,controller,assist){
   const s=r.surface,gravity=s.settings.g;
   if(api.using(r))s.settings.g=0;
   try{s.advance(1/120,true)}finally{s.settings.g=gravity}
   controller.step(r,1/120,gravity,grip,assist)
  },
  threaded:r=>!!state.get(r)?.session?.worker,
  retry(a){bind(a);drop(a.r);return ensure(a)},
  status:r=>state.get(r)?.session?.info,
  nativeTail:r=>api.using(r)&&!!state.get(r)?.session?.tail,
  waitReason:r=>waitReason(api.status(r),r),
  reason:r=>state.get(r)?.reason,
  temporary:r=>!!state.get(r)?.resume,
  using:r=>!!r&&state.has(r)&&wants(r)&&!state.get(r).reason,
  select(version,scene){
   check(version===1||version===2,'未知内核');
   for(const {r} of scene.actors)scene.pool?.invalidate(r);
   scene.pool?.clear();
   for(const a of scene.actors){
    bind(a);
    if(version===1&&a.r.action?.clip?.layer)a.r.action.clip.layer.waiting=false;
    const st=state.get(a.r);
    if(st.session||st.reason)drop(a.r)
   }
   config.version=version;
   if(version===2)for(const a of scene.actors)ensure(a)
  },
  request(a,pose){
   if(!a||config.version!==2||![0,1,2].includes(pose))return false;
   bind(a);
   const before=a.r.drive.enabled;
   a.r.drive.enabled=true;
   if(!ensure(a)){a.r.drive.enabled=before;return false}
   state.get(a.r).pose=pose;return true
  }
 };
 return api
}
