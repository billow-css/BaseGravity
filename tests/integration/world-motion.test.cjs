'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Worker:Thread}=require('node:worker_threads');
const {kernel,read}=require('../fixtures/kernel.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs'),{sweep}=require('../../tools/experiments/animation/lab.cjs');
const {prepareWorldMotion,cacheKey}=require('../../engine/animation/motion/world-worker.cjs');
const {bundle}=require('../../tools/build/build-motion.cjs');
const dt=1/120;
function setup(portable=false,asset){
 const api=new Function('window','Worker','Blob','URL',[kernel(portable),
  read('engine/formats/pmx/pmx'),read('engine/animation/motion/motion'),read('src/app/parallel'),read('runtime/animation/motion-data'),
  read('engine/animation/motion/playback'),read('engine/physics/world/world-map'),read('runtime/physics/world-data'),read('engine/physics/world/world'),
  'return {rig,readVMDBones,parsePMX,createMotionCompatibility,createWorldKernel,hybridSurface}'].join('\n')
 )({},Worker,class{constructor([src]){this.src=src}},{createObjectURL:b=>b.src,revokeObjectURL(){}});
 const model=asset??api.parsePMX(fixture(1,1,0,2)),r=api.rig(model);
 const actor={r,model},scene={actors:[actor]};
 const tick=(drag,palms)=>r.step(dt,9.8,drag,null,null,null,palms);
 const run=n=>{for(let j=0;j<n;j++)tick()};
 function load(bytes){
  const c=api.readVMDBones(bytes,true);
  c.anchor=r.origin();r.action.clip=c;r.drive.enabled=true;r.traceMotion(true);
  return c
 }
 return {...api,model,r,scene,actor,tick,run,load}
}
// Same offline Blob payload that starts from index.html.
class Worker{
 constructor(src){
  this.thread=new Thread(`const {parentPort}=require('node:worker_threads');
   global.self={postMessage:(value,list)=>parentPort.postMessage(value,list)};
   ${src}
   parentPort.on('message',data=>self.onmessage({data}))`,{eval:true});
  this.thread.on('message',data=>this.onmessage({data}));
  this.thread.on('error',e=>this.onerror({message:e.stack}))
 }
 postMessage(d){this.thread.postMessage(d)}
 terminate(){this.thread.terminate()}
}
function full(){
 const motion=sweep(-.89),data=new Uint8Array(motion.byteLength+444),view=new DataView(data.buffer);
 data.set(new Uint8Array(motion));view.setUint32(50,view.getUint32(50,true)+4,true);
 // センター / 左足 / 右足 / 右腕
 const names=[[131,90,131,147,131,94,129,91],[141,182,145,171],[137,69,145,171],[137,69,152,114]];
 names.forEach((key,i)=>{const k=motion.byteLength+111*i;data.set(key,k);view.setFloat32(k+43,1,true)});
 return data.buffer
}
function harness(api){
 const jobs=[];
 const ctrl=api.createMotionCompatibility(api.scene,()=>{
  const w={postMessage(input){this.input=structuredClone(input)},terminate(){this.dead=true}};
  jobs.push(w);return w
 });
 return {jobs,ctrl}
}
test('distributed worker prepares offline, keeps the actor mesh local and feeds one motor target per joint',async()=>{
 assert.equal(read('runtime/animation/motion-data'),bundle());
 const api=setup(),{r,model,scene,load,run}=api;
 const motion=sweep(),c=load(motion),size=model.data.length;
 const host=api.createMotionCompatibility(scene);
 host.attach(r,c,motion);
 try{
  for(let i=0;i<500&&c.layer.job;i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.ok(c.layer.path?.corrected>0,c.layer.error||'no correction');
  const {alerts,duration}=c.layer.path;
  assert.ok(alerts.A.some(row=>row.mask&1));
  for(const row of [...alerts.A,...alerts.C]){
   assert.ok(row.start>=0&&row.end>=row.start&&row.end<=duration+1e-6);
   assert.equal(row.mask&~13,0);
   assert.deepEqual(Object.keys(row),['start','end','mask'])
  }
  assert.equal(model.data.length,size);assert.ok(size>0&&motion.byteLength>0);
  assert.ok(!c.fullBody);
  run(60);
  const m=r.motionFrame;
  assert.equal(m.blend,1);assert.ok(!r.action.compat);
  const commanded=m.commands.map(row=>row.point);
  assert.equal(new Set(commanded).size,commanded.length);
  assert.ok(!m.adjusted[2],'untracked right arm stays free');
  const l=r.limits[0],q=c.layer.sample(c.time),at=p=>q[r.body.indexOf(p)];
  const base=m.before[r.body.indexOf(l.a)];
  assert.ok(m.adjusted[0].end.every((x,j)=>Math.abs(x-base[j]-at(l.c)[j]+at(l.a)[j])<1e-9));
  assert.ok(Math.hypot(...m.raw[0].end.map((x,j)=>x-m.adjusted[0].end[j]))>.001);
  c.playing=false;const clock=c.time;
  c.layer.toggle(false);run(35);assert.ok(r.action.compat);assert.equal(r.motionFrame.blend,0);
  c.layer.toggle(true);run(35);assert.equal(c.time,clock);assert.equal(r.motionFrame.blend,1);
  assert.ok(r.skin().every(Number.isFinite))
 }finally{host.dispose(r)}
});
for(const portable of [false,true])test('VMD hands yield locally, resume on the current beat and follow freeze and seek '+portable,async()=>{
 const api=setup(portable),{r,load,tick,run}=api;
 const motion=full(),c=load(motion),{ctrl,jobs}=harness(api);
 assert.ok(c.fullBody);ctrl.attach(r,c,motion);
 let stages=[];
 await prepareWorldMotion(api,jobs[0].input,data=>{
  jobs[0].onmessage({data});
  if(data.type==='reference'){
   stages.push(data.type);run(32);
   assert.equal(r.drive.phase,'motion');assert.equal(r.motionFrame.blend,0);
   assert.ok(r.action.compat)
  }
  if(data.type==='ready')stages.push(data.type)
 });
 assert.deepEqual(stages,['reference','ready']);assert.ok(jobs[0].dead);
 run(36);assert.equal(r.motionFrame.blend,1);
 const [l,,other]=r.limits,time=c.time;
 const target=l.c.p.slice();target[1]+=.06;
 const original=c.layer.path.points.slice();
 for(let i=0;i<24;i++){
  tick({a:l.c,target});
  assert.equal(r.motionFrame.adjusted[0],null);assert.equal(r.motionFrame.adjusted[2].gain,1)
 }
 assert.ok(c.time>time+.19);
 tick();assert.ok(r.action.weights[0]>0&&r.action.weights[0]<.05);
 run(43);assert.equal(r.action.weights[0],1);
 c.playing=false;c.time=.3;tick(null,new Map([[other,{a:other.d,p:other.d.p.slice(),pull:[0,0,0]}]]));
 assert.equal(r.motionFrame.adjusted[2],null);
 r.pose.freeze(l.c);const pin=l.c.p.slice();c.playing=true;run(12);
 assert.ok(c.time>.39);assert.equal(r.action.weights[0],0);
 assert.deepEqual(l.c.p,pin);r.pose.thaw();
 c.playing=false;c.time=.15;run(4);
 assert.equal(r.motionFrame.time,.15);assert.deepEqual(c.layer.path.points,original);
 c.playing=true;c.loop=false;c.time=c.duration-.001;tick();assert.equal(c.playing,false);
 assert.ok(r.skin().every(Number.isFinite));ctrl.dispose(r)
});
test('cancel, replacement, per-actor queuing, changed limits and worker failure never install stale data',async()=>{
 const api=setup(),{r,scene,load}=api,{ctrl,jobs}=harness(api);
 const motion=sweep(),old=load(motion);
 ctrl.attach(r,old,motion);
 const other=setup(),second=other.load(motion);scene.actors.push(other.actor);
 ctrl.attach(other.r,second,motion);assert.equal(jobs.length,1);
 ctrl.dispose(r);await Promise.resolve();assert.equal(jobs.length,2);
 const c=load(motion);ctrl.attach(r,c,motion);
 jobs[0].onmessage({data:{type:'error',message:'late'}});assert.equal(c.layer.error,'');
 jobs[1].onerror({message:'fail'});await Promise.resolve();
 assert.equal(second.layer.enabled,false);assert.equal(second.layer.error,'fail');
 const job=jobs[2];r.configureParts({左臂:{range:70}});c.layer.refresh();
 assert.ok(job.dead);assert.equal(jobs[3].input.bands[6],.7);
 assert.notEqual(await cacheKey(job.input),await cacheKey(jobs[3].input));
 api.model.mats[0].hidden=!api.model.mats[0].hidden;c.layer.refresh();
 assert.ok(jobs[3].dead);assert.notEqual(await cacheKey(jobs[3].input),await cacheKey(jobs[4].input));
 c.layer.refresh();assert.equal(jobs.length,5);
 jobs[4].onmessage({data:{type:'ready',path:{}}});assert.equal(c.layer.path,null);
 assert.ok(!c.layer.enabled);api.run(15);assert.ok(r.action.compat);
 ctrl.dispose(r);ctrl.dispose(other.r);
 ctrl.attach(r,c,motion,false);assert.equal(jobs.length,5);c.layer.toggle(true);
 assert.equal(jobs.length,6);ctrl.dispose(r)
});
function native(api){
 const w=api.createWorldKernel(),{r,model,scene}=api;
 r.surface=api.hybridSurface(model,r,[]);r.surface.reset();
 r.step=()=>assert.fail('unexpected classic step '+w.reason(r));
 r.drive.enabled=true;w.select(2,scene);
 assert.ok(w.using(r));return w
}
test('native VMD sends the selected arm to the reactor while standing, paused and seeking',()=>{
 const a=setup(),b=setup(),w=native(a),{r,run}=a;
 w.bind(b.actor);w.ensure(b.actor);
 const c=a.load(sweep(-1.1)),hand=r.limits[0].c;
 c.playing=false;c.time=0;run(180);
 const first=hand.p.slice();
 assert.equal(w.status(r).motion,1);
 assert.deepEqual(w.status(r).weights,[.8,0,0,0,0,0]);
 c.time=.6;run(140);
 assert.equal(c.time,.6);assert.ok(Math.hypot(...hand.p.map((v,i)=>v-first[i]))>.08);
 assert.equal(w.status(b.r).motion,0);
 assert.ok(w.using(r)&&w.using(b.r));
 c.weight=0;run(4);assert.ok(w.status(r).weights.every(x=>!x));
 c.weight=.8;c.loop=false;c.playing=true;c.time=c.duration-.002;run(2);
 assert.ok(!c.playing&&w.using(r));
 r.action.clip=null;run(3);assert.equal(w.status(r).motion,0);assert.equal(w.reason(r),'')
});
test('native full-body playback uses the corrected trajectory and hands off only a grabbed chain',async()=>{
 const api=setup(),w=native(api),{r,tick,run}=api;
 const bytes=full(),c=api.load(bytes),{jobs,ctrl}=harness(api);
 ctrl.attach(r,c,bytes);
 run(38);assert.equal(w.status(r).motion,2);
 await prepareWorldMotion(api,jobs[0].input,data=>jobs[0].onmessage({data}));
 run(30);assert.equal(c.layer.route,1);
 assert.deepEqual(w.status(r).weights,[.8,.8,.8,.8,.8,0]);
 const hand=r.limits[0].c,near=hand.p.slice(),time=c.time;
 const target=near.slice();target[1]+=.19;
 for(let i=0;i<35;i++){
  tick({a:hand,target});
  assert.deepEqual(w.status(r).weights,[0,.8,.8,.8,.8,0])
 }
 assert.ok(c.time>time+.27);
 tick();assert.ok(w.status(r).weights[0]>0&&w.status(r).weights[0]<.05);
 run(42);assert.equal(w.status(r).weights[0],.8);
 r.pose.freeze(hand);const hold=hand.p.slice();
 run(18);
 assert.ok(w.using(r)&&!w.temporary(r));
 assert.deepEqual(w.status(r).weights,[0,.8,.8,.8,.8,0]);
 assert.ok(Math.hypot(...hand.p.map((v,i)=>v-hold[i]))<.025);
 r.pose.thaw();tick();assert.ok(w.status(r).weights[0]>0&&w.status(r).weights[0]<.05);
 run(42);assert.equal(w.status(r).weights[0],.8);
 c.layer.toggle(false);run(30);assert.equal(c.layer.route,0);
 c.layer.toggle(true);run(30);assert.equal(c.layer.route,1);
 assert.ok(w.using(r)&&r.skin().every(Number.isFinite));
 ctrl.dispose(r)
});
test('native playback advances once per host step with identical worker commands, limits and seeks',async t=>{
 const a=setup(),b=setup(),sync=native(a),asyncWorld=native(b);
 const local=a.load(full()),remote=b.load(full()),session=asyncWorld.ensure(b.actor);
 for(const c of [local,remote]){c.monitor=true;c.layer={enabled:false,path:null}}
 t.after(()=>asyncWorld.dispose(b.r));
 assert.ok(asyncWorld.schedule([b.actor],4)&&asyncWorld.threaded(b.r));
 for(let k=0;k<19;k++){
  if(k===8)for(const c of [local,remote]){c.playing=false;c.time=.79}
  if(k===12)for(const c of [local,remote])c.playing=true;
  const result=require('node:events').once(session.worker.thread,'message');
  for(let i=0;i<4;i++)for(const api of [a,b]){
   if(k===5&&i===1)api.r.configureParts({左臂:{range:70}});
   api.r.action.viewer=[.4,1.56,1.2];
   api.tick()
  }
  await result;
  assert.ok(asyncWorld.schedule([b.actor],4));
  assert.deepEqual(a.r.body.map(q=>q.p),b.r.body.map(q=>q.p));
  assert.equal(remote.time,local.time);
  assert.deepEqual(local.layer.live.flags,remote.layer.live.flags);
  if(k>=8&&k<12)assert.equal(session.lastLive,null);
  else assert.equal(session.lastLive.index,Math.round(local.time/dt));
  assert.equal(sync.status(a.r).motion,2);
  assert.deepEqual(asyncWorld.status(b.r).weights,sync.status(a.r).weights)
 }
});
test('pelvis follows a translated full track with bounded travel, and zero weight relinquishes support',()=>{
 const api=setup(),w=native(api),{r,run,tick}=api;
 const c=api.load(full()),sample=c.sample,origin=r.origin();
 c.playing=false;
 c.sample=seconds=>{
  const keys=sample(seconds);keys['センター']={...keys['センター'],v:[seconds*3,0,0]};return keys
 };
 run(80);
 const before=r.origin()[0];
 c.time=1;tick();
 assert.ok(Math.abs(r.origin()[0]-before)<.015);
 run(140);
 assert.ok(r.origin()[0]-origin[0]>.065);
 assert.equal(w.status(r).motion,2);
 c.weight=0;run(4);assert.equal(w.status(r).motion,0);
 assert.ok(w.using(r)&&r.body.every(q=>q.p.every(Number.isFinite)))
});
test('native VMD keeps the finger channel responsive to a direct finger grab',async()=>{
 const {glb,addFingers}=require('../fixtures/fixtures.cjs'),host={};
 new Function('window','self',read('runtime/loaders/loaders'))(host,global);
 const {model}=await host.readAsset(new File([glb(0,{jointName:key=>key})],'sample.glb'));
 addFingers(model);
 const api=setup(false,model),{r}=api;
 const w=native(api),digit=r.hands.digits[0];
 assert.ok(digit);
 r.action.clip={playing:true,time:0,duration:2,loop:false,weight:1,
  sample:()=>({[digit.channel+'1']:{q:[1,0,0,0],v:[0,0,0]}})};
 for(let i=0;i<120;i++)r.step(dt,9.81);
 assert.ok(digit.bend>.8&&digit.curl>.6);
 for(let i=0;i<48;i++)r.step(dt,9.81,null,{digit,curl:.15,spread:0});
 assert.ok(digit.curl<.25&&w.using(r));
 r.action.clip=null;r.step(dt,9.81);assert.equal(digit.bend,0)
});
function turning(api){
 const c=api.load(full()),sample=c.sample;
 c.sample=time=>{
  const keys=sample(time),angle=Math.min(1,time)*1.45;
  const turn=(a,axis=1)=>{const q=[0,0,0,Math.cos(a/2)];q[axis]=Math.sin(a/2);return {q,v:[0,0,0]}};
  keys['センター']=turn(angle);keys['センター'].v=[Math.sin(5*time)*1.1,-.6,0];
  keys['左足']=turn(-.9,0);keys['左ひざ']=turn(1.3,0);keys['右足']=turn(-.36,2);
  keys['上半身']=turn(.25,2);keys['頭']=turn(.25,0);
  return keys
 };
 return c
}
test('unload brakes a turning one-leg pose on the same native body before returning support',()=>{
 const api=setup(),w=native(api),{r,tick,run}=api;
 const height=r.origin()[1],session=w.ensure(api.actor);
 turning(api);run(93);assert.equal(w.status(r).motion,2);
 const pre=r.origin();r.action.clip=null;tick();
 assert.ok(w.status(r).settling&&w.status(r).motion===0);
 assert.ok(Math.hypot(...r.origin().map((x,i)=>x-pre[i]))<.04);
 for(let i=0;i<375;i++){
  tick();
  const state=w.status(r);
  assert.ok(state.action!==11&&!state.recovering);
  if(i>100)assert.ok(r.origin()[1]>.86*height)
 }
 assert.equal(r.drive.phase,'stand');assert.equal(w.status(r).settling,false);
 assert.equal(w.ensure(api.actor),session);assert.ok(w.using(r))
});
test('native seek settles all body points without sleeping or overriding a new grip',()=>{
 const api=setup(),w=native(api),{r,tick,run}=api,c=turning(api);
 run(120);c.playing=false;c.time=.12;run(185);
 const rest=r.body.map(q=>q.p.slice());
 let peak=0;
 for(let k=0;k<30;k++){
  tick();
  r.body.forEach((q,i)=>{peak=Math.max(peak,Math.hypot(...q.p.map((v,j)=>v-rest[i][j])))})
 }
 assert.ok(peak<.01,'residual motion '+peak);
 assert.equal(c.time,.12);
 const hand=r.limits[0].c;
 const target=hand.p.slice();target[1]+=.2;
 tick({a:hand,target});assert.equal(w.status(r).weights[0],0);
 r.action.clip=null;tick();assert.ok(w.status(r).settling);
 tick({a:hand,target});assert.ok(!w.status(r).settling&&w.using(r))
});
test('2.0 transports a pure forearm twist to PMX skin and releases it on grip and unload',()=>{
 const model=setup().parsePMX(fixture(1,1,0,2)),id=model.bones.length;
 const bone={label:'左手捻',english:'',pos:model.bones[5].pos.slice(),parent:5,flags:2,inherit:-1};
 model.bones.push(bone,{...bone,label:'左手捻１',inherit:id,inheritWeight:.36});
 const a=setup(false,model),w=native(a),{r,run,tick}=a;
 const arm=r.limits[0],{tip,b,c}=arm;
 const {dot,cross,unit,sub}=require('../../engine/animation/motion/geometry.cjs');
 const axis=unit(sub(c.r,b.r)),turn=1.30;
 assert.equal(tip.rollBones[3],id);
 const clip=a.load(sweep(-.8));
 clip.playing=false;clip.weight=1;
 clip.sample=()=>({左手捩:{v:[0,0,0],q:[...axis.map(x=>x*Math.sin(turn/2)),Math.cos(turn/2)]}});
 run(150);
 assert.ok(w.using(r)&&r.body.every(q=>q.p.every(v=>Math.abs(v)<3)));
 assert.ok(Math.abs(tip.motionRoll-turn)<.025,String(tip.motionRoll));
 const skin=r.skin(),dir=unit(sub(c.p,b.p)),side=arm.parent.rotation[2];
 for(const [k,fraction] of [[id,1],[id+1,.36]]){
  const v=Array.from(skin.subarray(k*16+8,k*16+11));
  assert.ok(Math.abs(Math.atan2(dot(dir,cross(side,v)),dot(side,v))-turn*fraction)<.03)
 }
 const target=c.p.slice();
 for(let k=0;k<32;k++)tick({a:c,target});
 assert.ok(Math.abs(tip.motionRoll)<.04);
 r.configureParts({左手掌:{range:30,freeRange:80,compliance:40}});run(130);
 assert.ok(tip.motionRoll>.5&&tip.motionRoll<.60);
 r.action.clip=null;run(110);
 assert.ok(Math.abs(tip.motionRoll)<.001&&w.using(r))
});

// Synthetic full-body C trajectory. A foot changes sides under the pelvis in
// 300 ms while the other knee bends to support the drop into a deep lunge.
function lunge(api,side,mode='step'){
 const {r,load}=api,c=load(full()),{ctrl}=harness(api);
 c.duration=2;c.loop=false;ctrl.attach(r,c,null,false);
 const stride=r.body.length*3,count=241,points=new Float32Array(count*stride);
 const legs=r.limits.filter(l=>l.isLeg),height=legs[0].a.r[1];
 const ease=x=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(x,1)));
 for(let i=0;i<count;i++){
  const wind=ease((i-42)/47),phase=ease((i-90)/36),down=ease((i-107)/38);
  const drop=.38*down,base=i*stride;
  for(const [n,q] of r.body.entries()){
   points.set([q.r[0],q.r[1]-height-drop,q.r[2]],base+3*n)
  }
  for(const [j,l] of legs.entries()){
   const p=q=>base+3*r.body.indexOf(q);
   const bend=Math.acos(1-drop/(l.l1+l.l2));
   const lift=j===side?-.42*wind+1.94*phase:bend;
   const knee=j===side?.85*wind+1.63*Math.sin(Math.PI*phase)-.48*phase:2*bend;
   for(const [start,end,len,a] of [[l.a,l.b,l.l1,lift],[l.b,l.c,l.l2,lift-knee]]){
    points[p(end)+1]=points[p(start)+1]-len*Math.cos(a);
    points[p(end)+2]=points[p(start)+2]+len*Math.sin(a)
   }
   points[p(l.d)+1]=points[p(l.c)+1];
   points[p(l.d)+2]=points[p(l.c)+2]+.14
  }
  if(mode==='stage')for(let k=0;k<stride;k+=3)points[base+k]+=phase*1.5;
  if(mode!=='step'){
   const ankle=base+3*r.body.indexOf(legs[side].c);
   if(mode==='dive')points[ankle+1]=(i<110?-.7:-1.18)*(legs[side].l1+legs[side].l2);
   else if(mode==='ground')points[ankle+1]=-legs[side].l1-legs[side].l2;
   else points[ankle+2]=0
  }
 }
 c.layer.path={dt,count,stride,points};c.layer.enabled=true;
 return c
}
for(const side of [0,1])test('native VMD prepares a wide swing before taking weight '+side,()=>{
 const api=setup(),w=native(api),{r,run,tick}=api;
 const c=lunge(api,side),s=w.ensure(api.actor),{points,stride}=c.layer.path;
 const saved=points.slice(),leg=s.g.legs[side],ankle=r.body.indexOf(leg.c);
 run(86);
 const {sample}=require('../../engine/animation/motion/world-frame.cjs');
 const inspect=changes=>{
  const clip={...c,...changes};
  return sample({...s,clip},clip,dt).packet
 };
 const packet=inspect({});
 assert.equal(packet[0]&3072,1024<<side);
 assert.equal(packet.length,102);assert.ok(packet.every(Number.isFinite));
 assert.equal(inspect({playing:false}).length,83);
 assert.equal(inspect({time:c.time+dt}).length,83);
 assert.equal(inspect({fullBody:false}).length,83);
 assert.equal(inspect({loop:true,time:c.duration-.5*dt}).length,83);
 assert.equal(inspect({layer:null}).length,83);
 let peak=0,settled=0;
 for(let i=87;i<=205;i++){
  tick();
  const d=Math.hypot(...leg.c.p.map((v,k)=>v-leg.a.p[k]-
   (points[i*stride+3*ankle+k]-points[i*stride+3*r.body.indexOf(leg.a)+k])));
  if(i>=120&&i<=132)peak=Math.max(peak,d);
  if(i>=145)settled+=d
 }
 assert.ok(peak<.12,'touchdown error '+peak);
 assert.ok(settled/61<.07);
 assert.ok(Math.abs(c.time-205*dt)<1e-10);
 assert.deepEqual(points,saved);
 assert.ok(w.using(r)&&r.skin().every(Number.isFinite))
});
test('stationary lift, planted slide, ground crossing and moving stage leave the leg clock alone',()=>{
 const {swing}=require('../../engine/animation/motion/landing.cjs');
 for(const mode of ['lift','ground','stage','dive','step']){
  const api=setup(),w=native(api),c=lunge(api,0,mode),s=w.ensure(api.actor);
  api.tick();
  const {order}=s.binding,{l1,l2}=s.g.legs[0],curve=[];
  for(let i=0;i<c.layer.path.count;i++)curve.push(swing(c.layer.path,i,order,order[9],l1+l2));
  if(mode!=='step'){assert.ok(curve.every(x=>x===0),mode);continue}
  assert.equal(curve[0],0);assert.equal(curve.at(-1),0);
  assert.ok(Math.max(...curve)>.9);
  for(let i=1;i<curve.length;i++)assert.ok(Math.abs(curve[i]-curve[i-1])<=1/15+1e-9)
 }
});

// Fold forward and raise the head again while the trunk is still loaded.
// All targets are relative to the hips and are evaluated continuously.
function bow(api){
 const c=lunge(api,0),{r}=api,{points,stride,count}=c.layer.path;
 const {waist,upper}=r.trunk,neck=upper[3],height=r.limits[1].a.r[1];
 const sample=c.sample;
 c.sample=t=>({...sample(t),'頭':{v:[0,0,0],q:[0,0,0,1]}});
 const ease=v=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,v)));
 const turn=(p,a,o)=>{
  const y=p[1]-o[1],z=p[2]-o[2];
  return [p[0],o[1]+y*Math.cos(a)-z*Math.sin(a),o[2]+y*Math.sin(a)+z*Math.cos(a)]
 };
 const above=new Set(r.limits.filter(l=>!l.isLeg).flatMap(l=>[l.a,l.b,l.c,l.d]));
 above.add(neck);above.add(r.top);
 for(let i=0;i<count;i++){
  const back=.92*(ease((i-45)/43)-ease((i-94)/68));
  const nod=.64*ease((i-47)/40)-1.21*ease((i-91)/40)+.57*ease((i-148)/32);
  for(const [j,b] of r.body.entries()){
   let p=b===r.top?turn(b.r,nod,neck.r):b.r;
   if(above.has(b))p=turn(p,back,waist.r);
   points.set([p[0],p[1]-height,p[2]],i*stride+3*j)
  }
  for(const l of r.limits.filter(l=>l.isLeg)){
   points[i*stride+3*r.body.indexOf(l.b)+2]=.02
  }
 }
 return c
}
for(const lever of [.168,.26])test('native VMD shares a deep bow and head reversal at lever '+lever,()=>{
 const api=setup();
 api.r.top.r[1]=api.r.trunk.upper[3].r[1]+lever;
 const w=native(api),{r,run,tick}=api,c=bow(api),s=w.ensure(api.actor);
 const {points,stride}=c.layer.path,saved=points.slice(),head=r.body.indexOf(r.top);
 const {sample}=require('../../engine/animation/motion/world-frame.cjs');
 const inspect=overrides=>{
  const clip={...c,...overrides};
  return sample({...s,clip},clip,dt).packet
 };
 run(48);
 assert.equal(inspect({})[0]&4096,4096);
 for(const change of [{playing:false},{time:.1},{fullBody:false},{layer:null}])
  assert.equal(inspect(change)[0]&4096,0);
 const d=[];
 for(let i=49;i<=214;i++){
  tick();
  const hip=s.g.legs.map(l=>l.a.p);
  d.push(Math.hypot(...r.top.p.map((v,k)=>v-(hip[0][k]+hip[1][k])/2-points[i*stride+3*head+k])))
 }
 const mean=d.reduce((sum,x)=>sum+x,0)/d.length;
 assert.ok(mean<(lever<.2 ? .025:.045),'mean head error '+mean);
 assert.ok(Math.max(...d)<(lever<.2 ? .075:.13),'peak head error '+Math.max(...d));
 assert.deepEqual(points,saved);
 const target=r.top.p.slice();target[0]+=.12;
 tick({a:r.top,target});
 assert.equal(w.status(r).weights[5],0);
 assert.ok(w.status(r).weights[4]>.7&&w.using(r));
 tick();assert.ok(w.status(r).weights[5]<.05)
});

for(const selected of [1,2])test('VMD fan, manual override and release share one finger channel '+selected,()=>{
 const {addFingers}=require('../fixtures/fixtures.cjs');
 const model=setup().parsePMX(fixture(1,1,3,2));
 for(const b of model.bones)if(b.label.endsWith('Hand'))b.label=b.label[0].toLowerCase()+b.label.slice(1);
 addFingers(model);
 const api=setup(false,model),{r}=api;
 if(selected===2)native(api);
 const digit=r.hands.digits[0],q=[...digit.palm.map(x=>x*Math.sin(.17)),Math.cos(.17)];
 r.drive.enabled=true;
 r.action.clip={playing:true,time:0,duration:3,loop:false,weight:1,anchor:r.origin(),
  sample:()=>({[digit.channel+'1']:{q,v:[0,0,0]}})};
 api.run(100);
 assert.ok(digit.spread>.14&&digit.curl<.25,[digit.curl,digit.spread].join());
 for(let i=0;i<42;i++)r.step(dt,9.8,null,{digit,curl:.7,spread:-.18});
 assert.ok(digit.spread<-.15&&digit.curl>.6);
 api.run(110);
 assert.ok(digit.spread>.14&&digit.curl<.27);
 r.action.clip=null;api.run(140);
 assert.ok(Math.abs(digit.spread)<.01)
});
