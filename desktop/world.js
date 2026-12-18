'use strict';
// There is one reactor per fitted actor. Rig objects, picking, mesh surfaces
// and scene ownership stay in the host, including when the solver changes.
function createWorldKernel(){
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
 const state=new WeakMap(),config={version:1,assist:true,transfer:true,idle:50,gain:1};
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
  let reactor,size,chainSteps;
  self.onmessage=({data:d})=>{
   if(d.module){
    chainSteps=d.chainSteps;
    reactor=instantiate(d.module);
    size=reactor.create(input(reactor,d.data),...d.origin);
    if(!size||size!==d.size)throw Error('Invalid world binding');
    return
   }
   const pose=new Float64Array(size*(chainSteps?d.length:1));
   for(const [index,[cmd,contact]] of d.entries()){
    const n=reactor.advance(...cmd,contact?input(reactor,contact):0);
    if(n!==size)throw Error('Unexpected world frame');
    if(chainSteps||index===d.length-1)
     pose.set(new Float64Array(reactor.memory.buffer,reactor.result(),size),chainSteps?index*size:0)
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
    if(data.length!==s.size*(s.pulls?.length||1)||!data.every(Number.isFinite))return fail();
    s.pending=false;s.output=data
   };
   worker.postMessage({module,data:s.data,origin:s.origin,size:s.size,chainSteps:!!s.pulls});
   s.worker=worker;s.api=null;s.data=null;s.fail=fail
  }catch(error){
   worker?.terminate();
   console.warn('2.0 使用同步求解',error)
  }finally{if(url)URL.revokeObjectURL(url)}
 }
 function schedule(actors,steps){
  if(!steps||actors.some(a=>state.get(a.r)?.session?.pending))return false;
  for(const a of actors){
   bind(a);
   const s=ensure(a);
   if(!s)continue;
   const {r}=s,reason=blocked(r);
   if(reason){drop(r,reason);continue}
   if(!s.started)launch(s);
   if(!s.worker)continue;
   if(s.output){
    // Preserve taps that arrived while the previous batch was running.
    const deltas=r.body.map((q,i)=>s.old[i]===q.old?null:sub(q.old,s.old[i]));
    // Feed each chain the corresponding 120 Hz pose, not one large root jump.
    if(s.pulls){
     for(let i=0;i<s.pulls.length;i++)
      apply(s,s.output.subarray(i*s.size,(i+1)*s.size),1/120,null,s.pulls[i]);
     s.pulls.length=0
    }else apply(s,s.output,s.elapsed);
    for(let i=0;i<deltas.length;i++)if(deltas[i]){
     const q=r.body[i];q.old=add(q.old,deltas[i])
    }
    s.output=null
   }
   s.jobs=[];s.remaining=steps;s.elapsed=0
  }
  return true
 }
 function submit(s,cmd,contact,dt,fingers,drag){
  s.jobs.push([cmd,contact]);s.elapsed+=dt;
  if(s.pulls)s.pulls.push(drag?.a.soft&&!s.ids.has(drag.a)?{a:drag.a,target:drag.target.slice()}:null);
  stepHands(s.r,dt,fingers,drag);
  if(--s.remaining)return;
  s.pending=true;
  s.timer=setTimeout(s.fail,8000);
  s.worker.postMessage(s.jobs);s.jobs=null
 }
 function stepHands(r,dt,fingers,drag){
  const motion={range:.94,stiffness:.32,friction:.32};
  r.hands.step(dt,0,motion,fingers,true,drag?.arms)
 }
 function fit(actor){
  const r=actor.r,arms=r.limits.filter(t=>!t.isLeg),legs=r.limits.filter(t=>t.isLeg);
  const g={arms,legs,nodes:r.body};
  const tail=r.chains.find(c=>c.nodes[0]===r.tails[0]);
  const data=map.packet(map.fit(r,g),map.chainInput(r,g),null).concat(map.rigLimits(r,g));
  data.push(r.top.r[2]-r.trunk.upper[3].r[2]);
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
  for(const q of r.tails)ids.set(q,15);
  return {r,g,data,ids,specs,tail,pulls:r.chains.some(c=>c!==tail)?[]:null}
 }
 function view(s,n){
  const count=104+3*s.r.tails.length;
  check(n===count,'内核返回的数据长度异常');
  const row=new Float64Array(s.api.memory.buffer,s.api.result(),count);
  check(row.every(Number.isFinite),'物理计算异常');
  return row
 }
 function apply(s,row,dt,fingers,drag){
  const {r,g}=s,drive=r.drive;
  const vector=i=>[row[i*3],row[i*3+1],row[i*3+2]];
  const points=Array.from({length:23},(_,i)=>vector(i));
  const basis=Array.from({length:9},(_,i)=>vector(points.length+r.tails.length+i));
  const pose=map.frame(r,g,points,[]);
  const place=(q,p)=>{q.old=dt?q.p:p.slice();q.p=p};
  g.nodes.forEach((q,i)=>place(q,pose[i]));
  r.tails.forEach((q,i)=>place(q,vector(23+i)));
  const rotations=map.rotations(r,g,basis);
  const {waist,pelvis,hips,torso}=r.trunk;
  const hip=hips(),chest=torso();
  for(const spec of s.specs){
   const {a,b}=spec;
   if(spec.soft||!a||!b||!s.ids.has(a)||!s.ids.has(b))continue;
   spec.rotation=a===waist&&b===pelvis?hip:rotations.get(a)||
    (a===waist?chest:swing(axes,sub(b.r,a.r),sub(b.p,a.p)));
   spec.twist=0
  }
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
  if(s.pulls)r.stepChains(dt,drag?.a.soft&&!s.ids.has(drag.a)?drag:null);
  const [stance,busy,action,steps,gear,assist,recovering,following]=row.slice(-8);
  s.info={stance,busy,action,steps,gear,assist,recovering,following};
  drive.phase=!drive.enabled?'off':recovering?'rising':busy?'recover':action===11?'fallen':
   action>=7&&action<=9?'brace':stance===1?'seat':stance===2?'kneel':gear?'step':following?'follow':'stand';
  drive.idle=(drive.idle||0)+dt;
  if(dt&&!s.worker)stepHands(r,dt,fingers,drag);
  else for(const digit of r.hands.digits)r.hands.pose(digit);
  s.old=r.body.map(q=>q.old);
 }
 function create(a,state){
  module??=new WebAssembly.Module(Uint8Array.from(atob(worldModuleData),c=>c.charCodeAt(0)));
  const s=fit(a),r=a.r,api=instantiate(module);
  const [x,,z]=r.origin(),forward=r.trunk.hips()[2];
  const yaw=Math.atan2(forward[0],forward[2]);
  s.origin=[0,x,state.height||0,z,yaw];
  const count=s.size=api.create(input(api,s.data),...s.origin);
  s.api=api;
  const row=view(s,count);
  clearDrive(r);apply(s,row,0);
  state.session=s;state.height=0;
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
  const id=drag?(s.ids.get(drag.a)??(drag.a.soft?-1:undefined)):-1;
  check(Number.isInteger(id),'当前部件没有 2.0 抓点');
  // Measure the tip offset once at acquisition, even if the caller
  // creates a fresh input packet for every step in the same batch.
  if(s.held!==drag?.a||s.start!==drag?.start){
   s.held=drag?.a;s.start=drag?.start;
   if(id>=0){
    const anchor=id===15?r.tails.at(-1):id===0?r.trunk.waist:id===2?r.top:
     s.g.arms.find(l=>l.c===drag.a)?.d||s.g.legs.find(l=>l.d===drag.a)?.c||drag.a;
    s.bias=sub(anchor.p,drag.a.p)
   }
  }
  const target=id>=0?add(drag.target,s.bias):[0,0,0];
  const a=r.action,active=r.drive.enabled&&gravity>0;
  const eye=active&&a?.gaze&&(viewer||a.viewer);
  if(a){
   a.attention=active?Math.max(0,a.attention-dt):0;
   a.flare=0;a.petting=false
  }
  const flags=+config.assist+2*config.transfer+4*(r.drive.autoRise!==false)
   +8*(a?.gaze===false)+16*(a?.response===false)+32*!!eye;
  const contact=samples(s,env,dt,eye,a);
  const cmd=[2,id,...target,config.gain,r.drive.enabled?r.drive.strength:0,
   gravity,config.idle/100,flags,record.pose,...record.push];
  record.push=[0,0,0];record.pose=-1;
  if(s.worker)return submit(s,cmd,contact,dt,fingers,drag);
  s.started=true;
  const count=api.advance(...cmd,contact?input(api,contact):0);
  apply(s,view(s,count),dt,fingers,drag)
 }
 function blocked(r,drag,support,palms){
  if(r.statue||r.pose.fixed.size)return '雕像或冻结';
  if(r.action?.clip?.playing)return 'VMD 播放';
  if(support||palms?.size||drag?.pair)return '多点约束';
  if(drag?.rotation||drag?.turning)return '手动旋转';
  return ''
 }
 function resetState(r,height=0){
  const st=state.get(r);
  if(!st)return;
  if(st.session?.worker){
   clearTimeout(st.session.timer);
   st.session.worker.terminate()
  }
  Object.assign(st,{height,pose:-1,push:[0,0,0],reason:'',session:null});
 }
 function clearDrive(r){
  Object.assign(r.drive,{plan:null,rise:null,recovery:null,legs:null,footing:null,lead:null,walk:null,
   heading:null,armSample:null,clock:0,phase:'off',gain:0,arms:0,touched:false});
  for(const leg of r.limits)if(leg.isLeg)leg.c.traction=leg.d.traction=null
 }
 function drop(r,why=''){
  const st=state.get(r);
  if(!st)return;
  if(st.session){
   for(const q of r.P)q.old=q.p.slice();
   clearDrive(r);
   r.wake()
  }
  resetState(r);st.reason=why;
  if(why)api.notice?.(r,why)
 }
 function ensure(a){
  const r=a.r,st=state.get(r);
  if(!st||config.version!==2||st.reason)return null;
  if(st.session)return st.session;
  try{
   const reason=blocked(r);
   if(reason){drop(r,reason);return null}
   return create(a,st)
  }catch(err){
   console.warn('BaseGravity 2.0',err);
   drop(r,'无法拟合此角色');return null
  }
 }
 function bind(a){
  const r=a.r;
  if(state.has(r))return;
  const reset=r.reset,push=r.push,restore=r.restore;
  const st={};state.set(r,st);resetState(r);
  r.reset=(height,...args)=>{resetState(r,height);return reset(height,...args)};
  r.restore=data=>{
   resetState(r);restore(data);
   if(config.version===2)drop(r,'还原的场景姿势')
  };
  r.push=velocity=>{
   if(config.version===2&&!st.reason&&ensure(a))st.push=add(st.push,velocity);
   else push(velocity)
  };
  const legacy=r.step;
  r.useWorld=()=>api.using(r);
  r.step=(...args)=>{
   if(run(...args))return;
   st.height=0;
   if(st.reason&&r.surface)r.surface.settings.g=args[1];
   return legacy(...args)
  };
  function run(dt,gravity,drag,fingers,support,eye,palms,env){
   if(config.version!==2||st.reason)return false;
   const reason=blocked(r,drag,support,palms);
   if(reason){drop(r,reason);return false}
   const s=ensure(a);
   if(!s)return false;
   try{advance(s,st,dt,gravity,drag,fingers,env,eye);return true}
   catch(err){console.warn('BaseGravity 2.0',err);drop(r,'求解中断');return false}
  }
 }
 const api={
  config,bind,ensure,schedule,dispose:r=>resetState(r),
  threaded:r=>!!state.get(r)?.session?.worker,
  retry(a){bind(a);drop(a.r);return ensure(a)},
  status:r=>state.get(r)?.session?.info,
  reason:r=>state.get(r)?.reason,
  using:r=>config.version===2&&state.has(r)&&!state.get(r)?.reason,
  select(version,scene){
   check(version===1||version===2,'未知内核');
   for(const {r} of scene.actors)scene.pool?.invalidate(r);
   scene.pool?.clear();
   for(const a of scene.actors){
    bind(a);
    const st=state.get(a.r);
    if(st.session||st.reason)drop(a.r)
   }
   config.version=version;
   if(version===2)for(const a of scene.actors)ensure(a)
  },
  request(a,pose){
   if(!a||config.version!==2||![0,1,2].includes(pose))return false;
   bind(a);
   if(!ensure(a))return false;
   a.r.drive.enabled=true;state.get(a.r).pose=pose;return true
  }
 };
 return api
}
