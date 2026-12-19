'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {actor,dt,createWorldKernel,modules}=require('./world-fixture.cjs');
const {read}=require('./kernel.cjs');
const {Worker:Thread}=require('node:worker_threads');
const distance=(p,q)=>Math.hypot(...p.map((x,i)=>x-q[i]));
const copy=r=>r.body.map(q=>q.p.slice());
const movement=(r,p)=>Math.max(...r.body.map((q,i)=>distance(q.p,p[i])));
function tick(r,d=null){r.step(dt,9.81,d)}
test('automatic passive limbs match classic constraint trajectories without starting a body reactor',async()=>{
 const a=await actor(),b=await actor(),w=createWorldKernel(true);
 w.bind(a);const {r}=a;
 for(const rig of [r,b.r])rig.reset(1.4);
 for(let i=0;i<280;i++){tick(r);tick(b.r)}
 const hip=r.origin();
 for(const [j,key] of [[0,'d'],[1,'c'],[2,'b'],[3,'b']]){
  const pair=[r,b.r].map(x=>({a:x.limits[j][key],start:x.limits[j][key].p.slice()}));
  for(let i=0;i<190;i++)for(const [k,rig] of [r,b.r].entries()){
   const d=pair[k];
   d.target=d.start.map((x,n)=>x+[.65,1.15,.15][n]*Math.min(1,i/130));tick(rig,d)
  }
  assert.deepEqual(copy(r),copy(b.r));assert.ok(distance(hip,r.origin())>.2);
  assert.ok(distance(pair[0].target,pair[0].a.p)<.17)
 }
 assert.equal(a.calls,1040);assert.equal(w.using(r),false);assert.equal(w.ensure(a),null)
});
test('changing one actor preserves pose, velocity, tail and other actors',async()=>{
 const a=await actor(0,true,true),b=await actor(3),w=createWorldKernel(true),{r}=a;
 for(const x of [a,b]){w.bind(x);x.r.reset(1.45)}
 b.r.drive.enabled=true;
 const other=w.ensure(b);
 for(let i=0;i<270;i++)tick(r);
 assert.ok(r.extensions.tailNative);
 const fallen=copy(r),tip=r.tails.at(-1).p.slice();
 r.drive.enabled=true;
 const active=w.ensure(a);assert.ok(active&&w.using(r));
 assert.ok(movement(r,fallen)<1e-6);
 tick(r);assert.ok(movement(r,fallen)<.08&&distance(r.tails.at(-1).p,tip)<.08);
 assert.equal(a.calls,270);
 for(let i=0;i<32;i++)tick(r);
 const live=copy(r),old=r.body.map(q=>q.old.slice());
 r.drive.enabled=false;
 assert.equal(w.ensure(a),null);
 assert.deepEqual(copy(r),live);assert.deepEqual(r.body.map(q=>q.old),old);
 tick(r);assert.equal(a.calls,271);assert.ok(!w.using(r)&&!w.temporary(r));
 assert.ok(r.skin().every(Number.isFinite));assert.equal(w.ensure(b),other);
 assert.ok(w.request(a,1)&&r.drive.enabled&&w.using(r))
});
test('passive primary tail uses native contact, respects local locks and survives resets',async()=>{
 const a=await actor(0,true),{r}=a,w=createWorldKernel(true);
 w.bind(a);const t=r.tails,q=t.at(-1),locks=r.pose;
 let peak=0;
 for(let i=0;i<320;i++){
  tick(r);
  for(let j=1;j<t.length;j++)peak=Math.max(peak,Math.abs(distance(t[j-1].p,t[j].p)-t[j].l))
 }
 assert.ok(r.extensions.tailNative&&peak<.04,'length error '+peak);
 assert.ok(q.p[1]>0);
 locks.freeze(q);const pin=q.p.slice();
 for(let i=0;i<18;i++)tick(r);
 assert.deepEqual(q.p,pin);assert.equal(r.extensions.tailNative,false);locks.thaw();
 tick(r);assert.equal(r.extensions.tailNative,true);
 r.reset(1.5);tick(r);
 const start=q.p.slice();
 for(let i=0;i<90;i++)r.step(dt,0,{a:q,start,target:[start[0]+.32,start[1]+.14,start[2]]});
 assert.ok(distance(start,q.p)>.06&&q.p.every(Number.isFinite));
 assert.ok(r.extensions.tailNative&&!w.using(r));
});
test('same finger controller runs once per tick in passive, active and preview',async()=>{
 const a=await actor(0,false,true),w=createWorldKernel(true),{r}=a;
 w.bind(a);r.reset(1.45);
 const f=r.hands.digits[1],finger={digit:f,curl:.8,spread:.1};
 const step=r.hands.step;let count=0;
 r.hands.step=(...args)=>{assert.equal(args[1],0);count++;return step(...args)};
 for(let i=0;i<26;i++)r.step(dt,9.81,null,finger);
 assert.ok(f.curl>.2);assert.equal(count,26);
 r.drive.enabled=true;r.step(dt,9.81,null,finger);assert.equal(count,27);
 r.drive.enabled=false;
 const g=r.surface.settings.g;
 w.preview(r,null,{step:(x,h,gravity)=>x.step(h,gravity,null,finger)},false);
 assert.equal(count,28);assert.equal(r.surface.settings.g,g)
});
test('passive pool retains native tail and hands and excludes active actors',async t=>{
 class Worker{
  constructor(code){
   this.w=new Thread(`const {parentPort}=require('node:worker_threads');
    global.self={postMessage:(value,list)=>parentPort.postMessage(value,list)};
    ${code}
    parentPort.on('message',data=>self.onmessage({data}))`,{eval:true});
   this.w.on('message',data=>this.onmessage({data}));
   this.w.on('error',e=>this.onerror({message:e.stack,preventDefault(){}}))
  }
  postMessage(m){this.w.postMessage(m)}
  terminate(){this.w.terminate()}
 }
 const build=modules+'\n'+read('desktop/parallel')+'\nreturn createRigPool';
 const pool=new Function('Worker','Blob','URL',build)(Worker,class{constructor([src]){this.src=src}},
  {createObjectURL:b=>b.src,revokeObjectURL(){}})();
 t.after(()=>pool.clear());
 const a=await actor(0,true,true),b=await actor(0,true,true),c=await actor(2),w=createWorldKernel(true);
 for(const x of [a,b,c]){w.bind(x);x.samples=[];x.peers=[];x.r.reset(1.5);x.r.surface.reset()}
 c.r.drive.enabled=true;
 for(let i=0;i<4;i++){
  const batch=pool.start([a,c],null,[],null,3,9.81);
  assert.ok(batch.has(a.r)&&!batch.has(c.r));
  const s=b.r.surface;
  for(let j=0;j<3;j++){s.advance(dt,true);tick(b.r)}
  s.sync();s.floorContacts(dt*3);s.display(true);
  await batch.done;
  assert.equal(pool.completed,i+1);
  assert.deepEqual(a.r.tails.map(q=>q.p),b.r.tails.map(q=>q.p))
 }
});
test('a clip loaded on the ground waits for recovery and resumes at the held playhead',async()=>{
 const api=new Function([modules,read('desktop/motion-data'),read('hybrid/motion'),
  'return {createWorldKernel,readVMDBones}'].join('\n'))();
 const a=await actor(),{r}=a,w=api.createWorldKernel(true);
 w.bind(a);r.reset(1.45);
 for(let i=0;i<430;i++)tick(r);
 const clip=api.readVMDBones(require('../kernel/pose/lab.cjs').sweep(),true);
 r.action.clip=clip;clip.anchor=r.origin();clip.time=.25;clip.playing=true;r.drive.enabled=true;
 tick(r);const held=clip.time,reasons=new Set();
 for(let i=0;i<850&&w.waitReason(r);i++){
  reasons.add(w.waitReason(r));tick(r);
  assert.equal(clip.time,held)
 }
 assert.ok(reasons.has('落地保护中')&&reasons.has('起身中'));
 assert.equal(w.waitReason(r),'');
 tick(r);assert.ok(Math.abs(clip.time-held-dt)<1e-7&&w.using(r))
});
