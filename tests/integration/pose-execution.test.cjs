'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs'),{sweep}=require('../../tools/experiments/animation/lab.cjs');
const {execute}=require('../../tools/experiments/animation/clip-worker.cjs');
const {skeleton}=require('../../engine/animation/motion/reference.cjs');
const {playback}=require('../../engine/animation/motion/world-worker.cjs');
const {executeWorld}=require('../../tools/experiments/animation/execution.cjs');
const {frame,matrices,sample}=require('../../tools/experiments/animation/execution-view.cjs');
const audit=require('../../tools/experiments/animation/execution-audit.cjs');
const {rotate,add}=require('../../engine/animation/motion/geometry.cjs');
const {up}=require('../../engine/animation/motion/path.cjs');
function runtime(){
 return new Function('window',[kernel(),read('engine/formats/pmx/pmx'),read('engine/animation/motion/motion'),
  read('runtime/animation/motion-data'),read('engine/animation/motion/playback'),read('engine/physics/world/world-map'),
  read('runtime/physics/world-data'),read('engine/physics/world/world'),
  'return {rig,parsePMX,createWorldKernel,createMotionCompatibility,readVMDBones}'].join('\n'))({})
}
function full(){
 const src=sweep(-.89),data=new Uint8Array(src.byteLength+444),v=new DataView(data.buffer);
 data.set(new Uint8Array(src));v.setUint32(50,v.getUint32(50,true)+4,true);
 for(const [i,name] of [[131,90,131,147,131,94,129,91],[141,182,145,171],[137,69,145,171],[137,69,152,114]].entries()){
  const k=src.byteLength+111*i;data.set(name,k);v.setFloat32(k+43,1,true)
 }
 return data.buffer
}
const bytes=fixture(1,1,0,2);
async function simulate(api,motion){
 const updates=[];
 await execute(api,{model:bytes,motion,simulate:true},(data,transfer=[])=>{
  updates.push(structuredClone(data,{transfer}))
 });
 const progress=updates.filter(m=>m.type==='progress').map(m=>m.progress);
 assert.deepEqual(progress,[...progress].sort((x,y)=>x-y));
 assert.ok(updates.find(m=>m.type==='reference'));
 const C=updates.find(m=>m.type==='planned').track;
 const {D,failure}=updates.at(-1);
 return {D,C,failure}
}
test('D matches every uninstrumented native desktop sample, including skin and off-axis travel',async()=>{
 const api=runtime(),motion=full(),{D,C,failure}=await simulate(api,motion);
 assert.ok(D,failure);assert.equal(D.summary.fullBody,true);
 assert.equal(D.count,169);assert.equal(D.dt,1/120);
 assert.ok(D.modes.slice(1).every(x=>x===2));
 assert.equal(D.holds.length,0);
 const path=playback(skeleton(api,bytes),C),model=api.parsePMX(bytes,true);
 const r=api.rig(model),actor={model,r},world=api.createWorldKernel(),scene={actors:[actor]};
 const host=api.createMotionCompatibility(scene);
 world.select(2,scene);r.drive.enabled=true;
 for(let k=0;k<160;k++)r.step(D.dt,9.8);
 const clip=api.readVMDBones(motion,true);
 r.action.clip=clip;clip.anchor=r.origin();clip.loop=false;
 host.attach(r,clip,motion,false);clip.layer.path=path;clip.layer.enabled=true;
 const out=new Float32Array(model.bones.length*16);
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
 for(let i=0;i<D.count;i++){
  if(i)r.step(D.dt,9.8);
  assert.ok(world.using(r));
  const pose=sample(D,i*D.dt);
  assert.equal(pose.index,i);
  for(const [j,q] of r.body.entries()){
   const position=add(rotate(q.p,up,-D.frame[3]),D.offset);
   for(const k of [0,1,2])close(pose.points[j][k],position[k])
  }
  matrices(D,i,out);
  const m=r.skin();
  for(let k=0;k<m.length;k+=4){
   const p=rotate(Array.from(m.subarray(k,k+3)),up,-D.frame[3]);
   for(let j=0;j<3;j++)close(out[k+j],p[j]+(k%16===12?D.offset[j]:0));
   close(out[k+3],m[k+3])
  }
 }
 assert.ok(D.causes.some(Boolean));
 assert.ok(D.summary.events.every(e=>e.evidence.every(c=>c.location&&c.kind)));
 assert.equal(frame(D,100),168);assert.equal(frame(D,-1),0);
 const p=sample(D,.6);sample(D,.9);assert.deepEqual(sample(D,.6),p)
});
test('partial playback keeps passive limbs inspectable without using them for automatic warnings',async()=>{
 const api=runtime(),motion=sweep(-.89),{D,C}=await simulate(api,motion);
 assert.equal(D.summary.fullBody,false);
 assert.ok(D.modes.slice(1).every(x=>x===1));
 assert.ok(D.selected.slice(1).every(p=>p>=1&&p<=4));
 assert.equal(audit.read(D,55,6).state,'该部位无驱动');
 assert.ok(D.summary.events.length);
 const asset=skeleton(api,bytes);
 const replay=executeWorld(api,bytes,motion,asset,C);
 assert.deepEqual(replay.points,D.points);
 assert.deepEqual(replay.summary,D.summary);
 C.flags[3]|=8;
 assert.throws(()=>executeWorld(api,bytes,motion,asset,C),/骨长/)
});
test('a missing reactor cannot substitute C or run the legacy player as D',async()=>{
 const api=runtime();
 api.createWorldKernel=()=>({select(){},ensure(){return null},reason(){return '无原生实例'}});
 const {D,C,failure}=await simulate(api,sweep(-.89));
 assert.ok(C.A&&C.C);assert.equal(D,undefined);assert.equal(failure,'无原生实例')
});
test('hip compensation, shared authored changes, observed contact and missing evidence are separate',()=>{
 const count=10,stride=9,layout={lower:[0,1],anchor:[0,0,0]};
 const path={points:new Float32Array(count*stride)};
 const D={dt:1/120,count,stride,ids:[2],points:path.points.slice(),modes:new Uint8Array(count).fill(2),
  selected:new Uint8Array(count),weights:new Float32Array(6*count).fill(.8),holds:[],...audit.allocate(count,1)};
 for(let i=0;i<count;i++){
  const base=i*stride;
  for(let j=0;j<3;j++)D.points[base+3*j]=.2;
  path.points[base+7]=D.points[base+7]=i===3?.06:0
 }
 D.points[7*stride+8]=.035;
 const trace=new Float64Array(audit.traceSize);
 trace.set([.04,4*16,1.2,.005,10,3],3*audit.names.length);
 audit.measure(D,7,trace);audit.finish(D,layout,path);
 assert.ok(Math.abs(D.root[3]-200)<.01&&D.errors[3]<.01);
 assert.equal(audit.flagged(D,3),false);
 assert.ok(audit.flagged(D,7));
 assert.deepEqual(audit.peaks(D),[7]);
 const row=audit.read(D,7);
 assert.equal(row.evidence.length,1);assert.equal(row.evidence[0].location,'左掌 / 头');
 assert.equal(row.evidence[0].kind,'自碰撞');
 assert.equal(row.actualChangeMM,70);assert.equal(row.targetChangeMM,0);
 assert.deepEqual(audit.read(D,6).evidence,[])
});

function desktopClip(t,guide){
 const api=runtime(),motion=full(),model=api.parsePMX(bytes,true);
 const r=api.rig(model),scene={actors:[{r,model}]},world=api.createWorldKernel();
 const jobs=[],host=api.createMotionCompatibility(scene,()=>{
  const job={postMessage(data){this.data=structuredClone(data)},terminate(){this.closed=true}};
  jobs.push(job);return job
 });
 world.select(2,scene);r.drive.enabled=true;
 const clip=r.action.clip=api.readVMDBones(motion,true);
 clip.guide=guide;clip.anchor=r.origin();clip.loop=false;
 host.attach(r,clip,motion,true,true);
 t.after(()=>{host.dispose(r);world.dispose(r)});
 const step=n=>{for(let j=0;j<n;j++)r.step(1/120,9.8)};
 return {api,clip,layer:clip.layer,step,motion,world,r,jobs,scene,host}
}
test('a cold desktop import stays live at zero until the same guided C path as D is ready',async t=>{
 const {prepareWorldMotion,cacheKey}=require('../../engine/animation/motion/world-worker.cjs');
 const guide={source:fixture(1,2,3,2),annotations:new TextEncoder().encode('[{"type":"clap","at":0.5}]').buffer};
 const {api,clip,layer,step,motion,world,r,jobs}=desktopClip(t,guide);
 const [job]=jobs,key=await cacheKey(job.data);
 for(const field of ['source','annotations'])assert.notEqual(key,await cacheKey({...job.data,[field]:null}));
 let reference=false;
 await prepareWorldMotion(api,job.data,data=>{
  job.onmessage({data});
  if(data.type==='reference'){
   reference=true;step(160);
   assert.ok(world.using(r)&&!world.status(r).motion&&layer.waiting);
   assert.equal(clip.time,0);assert.ok(r.body.every(q=>q.p.every(Number.isFinite)));
  }
 });
 assert.ok(reference&&job.closed&&!layer.waiting&&!layer.reference);
 let planned;
 await execute(api,{model:bytes,motion,...guide},m=>{if(m.type==='ready')planned=m.track});
 assert.equal(layer.path.events,1);
 assert.deepEqual(layer.path,playback(skeleton(api,bytes),planned));
 step(1);assert.equal(clip.time,1/120);
 step(40);assert.equal(world.status(r).motion,2);assert.equal(layer.route,1);
 const valid=layer.path;
 clip.playing=false;
 layer.setGuide({annotations:new ArrayBuffer(1)});
 const failed=jobs.at(-1);
 assert.equal(layer.path,valid);
 await assert.rejects(prepareWorldMotion(api,failed.data,()=>{}),/JSON/);
 failed.onmessage({data:{type:'error',message:'bad annotation'}});
 assert.equal(clip.guide,guide);assert.ok(layer.enabled);assert.equal(layer.path,valid);
 const time=clip.time;
 layer.setGuide(null);const pending=jobs.at(-1);
 layer.setGuide(guide);assert.ok(pending.closed);
 pending.onmessage({data:{type:'ready',path:{}}});
 step(5);
 assert.equal(clip.time,time);assert.ok(layer.enabled&&layer.path===valid&&!layer.job)
});
test('native import releases its start gate on cancellation, worker failure and a kernel switch',async t=>{
 for(const action of ['cancel','failure','switch']){
  const {clip,layer,step,r,jobs,world,scene}=desktopClip(t);
  step(10);assert.ok(layer.waiting);assert.equal(clip.time,0);
  if(action==='switch'){
   world.select(1,scene);
   assert.ok(!layer.waiting&&!world.using(r));
   continue
  }
  if(action==='cancel')layer.toggle(false);
  else jobs[0].onerror({message:'unavailable'});
  assert.ok(!layer.waiting);
  step(15);
  assert.ok(world.using(r));
  assert.ok(clip.time>0&&!layer.enabled&&jobs[0].closed)
 }
});
