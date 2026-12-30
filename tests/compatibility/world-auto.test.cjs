'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {actor,dt,createWorldKernel,modules}=require('../fixtures/world-fixture.cjs');
const {read}=require('../fixtures/kernel.cjs');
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
 assert.equal(w.nativeTail(r),false);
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
test('passive primary tail uses classic contact, respects local locks and survives resets',async()=>{
 const a=await actor(0,true),{r}=a,w=createWorldKernel(true);
 w.bind(a);const t=r.tails,q=t.at(-1),locks=r.pose;
 let peak=0;
 for(let i=0;i<320;i++){
  tick(r);
  for(let j=1;j<t.length;j++)peak=Math.max(peak,Math.abs(distance(t[j-1].p,t[j].p)-t[j].l))
 }
 assert.ok(peak<.04,'length error '+peak);
 assert.ok(q.p[1]>0);
 locks.freeze(q);const pin=q.p.slice();
 for(let i=0;i<18;i++)tick(r);
 assert.deepEqual(q.p,pin);locks.thaw();
 tick(r);assert.ok(q.p.every(Number.isFinite));
 r.reset(1.5);tick(r);
 const start=q.p.slice();
 for(let i=0;i<90;i++)r.step(dt,0,{a:q,start,target:[start[0]+.32,start[1]+.14,start[2]]});
 assert.ok(distance(start,q.p)>.06&&q.p.every(Number.isFinite));
 assert.ok(!w.using(r));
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
test('passive pool retains classic tail and shared hands and excludes active actors',async t=>{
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
 const build=modules+'\n'+read('src/app/parallel')+'\nreturn createRigPool';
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
 const api=new Function([modules,read('runtime/animation/motion-data'),read('engine/animation/motion/motion'),
  'return {createWorldKernel,readVMDBones}'].join('\n'))();
 const a=await actor(),{r}=a,w=api.createWorldKernel(true);
 w.bind(a);r.reset(1.45);
 for(let i=0;i<430;i++)tick(r);
 const clip=api.readVMDBones(require('../../tools/experiments/animation/lab.cjs').sweep(),true);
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
test('automatic routing keeps classic passive contact and couples active pulls to the native pelvis',async()=>{
 const a=await actor(0,'tail'),b=await actor(0,'tail'),{r}=a,w=createWorldKernel(true);
 const classic=await actor(0,'tail');
 w.bind(a);w.bind(b);
 for(const x of [r,b.r,classic.r]){x.reset(1.4);for(let i=0;i<150;i++)tick(x)}
 assert.deepEqual(r.tails.map(q=>q.p),classic.r.tails.map(q=>q.p));
 b.r.drive.enabled=true;w.ensure(b);
 r.drive.enabled=true;const s=w.ensure(a);
 assert.ok(!s.chains&&s.tail&&s.size===116+3*r.tails.length);
 assert.ok(w.nativeTail(r)&&s.ids.get(r.tails.at(-1))===15);
 for(let i=0;i<650;i++){tick(r);tick(b.r)}
 const q=r.tails.at(-1),start=q.p.slice();
 assert.deepEqual(r.origin(),b.r.origin());
 for(let i=0;i<192;i++){
  tick(r,{a:q,start,target:[start[0]+i/115,start[1]+.36,start[2]]});tick(b.r)
 }
 // A balanced actor can resist the native tip force without taking a step.
 // Compare lateral pelvis response to the same idle motion without a pull.
 assert.ok(w.nativeTail(r)&&r.origin()[0]-b.r.origin()[0]>.003);
 assert.ok(distance(start,q.p)>.35);
 for(const [i,p] of r.tails.entries())if(i)assert.ok(Math.abs(distance(p.p,r.tails[i-1].p)-p.l)<.025)
});
test('narrow shoulders retain measured width and coincident sockets remain incompatible',async()=>{
 for(const width of [.295,.238,.12]){
  const a=await actor(),{r}=a,w=createWorldKernel(true);
  const arms=r.limits.filter(l=>!l.isLeg);
  // Adjust the synthetic bind markers before fitting, not the solver output.
  for(const {a:q} of arms)q.r[0]=Math.sign(q.r[0])*width/2;
  w.bind(a);r.drive.enabled=true;
  const log=console.warn;
  let session;
  try{console.warn=()=>{};session=w.ensure(a)}finally{console.warn=log}
  if(width<.166){
   assert.equal(session,null);assert.match(w.reason(r),/肩关节/);continue
  }
  assert.ok(session&&Math.abs(2*session.data[1]-width)<1e-6);
  for(let i=0;i<240;i++)tick(r);
  assert.ok(w.using(r)&&r.skin().every(Number.isFinite))
 }
});

test('active accessories skip the native tail and thaw restores it',async()=>{
 const a=await actor(0,true,true),{r}=a,w=createWorldKernel(true);
 w.bind(a);r.drive.enabled=true;
 const s=w.ensure(a),step=r.stepChains;
 assert.ok(w.nativeTail(r)&&s.chains);
 let count=0;
 r.stepChains=(dt,drag,classic)=>{
  const before=r.tails.map(q=>q.p.slice());
  assert.equal(classic,false);step(dt,drag,classic);
  assert.deepEqual(r.tails.map(q=>q.p),before);count++
 };
 for(let i=0;i<12;i++)tick(r);
 assert.equal(count,12);r.stepChains=step;
 r.pose.freeze(r.tails.at(-1));tick(r);
 assert.ok(w.temporary(r)&&!w.nativeTail(r));
 r.pose.thaw();for(let i=0;i<3;i++)tick(r);
 assert.ok(w.nativeTail(r));
 r.drive.enabled=false;tick(r);
 assert.ok(!w.nativeTail(r)&&!w.using(r))
});
test('a degenerate tail stays classic without disabling the active body',async()=>{
 const a=await actor(0,'tail'),{r}=a,w=createWorldKernel(true);
 r.tails[1].r=r.tails[0].r.slice();
 w.bind(a);r.drive.enabled=true;
 const s=w.ensure(a);
 assert.ok(w.using(r)&&!w.nativeTail(r)&&s.chains&&s.size===116);
 for(let i=0;i<12;i++)tick(r);
 assert.ok(w.using(r)&&r.tails.every(q=>q.p.every(Number.isFinite)))
});
