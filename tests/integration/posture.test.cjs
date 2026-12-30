const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs'),{kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const postureKernel=require('../fixtures/posture-kernel.cjs');
const dt=1/120;
async function actor(kind,portable=false,desktop=false){
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const rig=desktop?new Function(kernel(portable)+';return rig')():postureKernel(portable).rig;
 const r=rig(model);
 const legs=r.limits.filter(l=>l.isLeg),hip=r.origin()[1];
 Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true,adaptive:true});
 if(kind==='stand')return r;
 const height=kind==='kneel'?legs[0].l1+.092:.12;
 for(const q of r.body){
  const [x,y,z]=q.r;
  const limb=legs.find(l=>[l.b,l.c,l.d].includes(q));
  q.p=[x,height+y-hip,z];
  if(kind==='front')q.p=[x,.21-z,y-hip];
  else if(kind==='lying')q.p=[x,.21+z,hip-y];
  else if(limb){
   const knee=q===limb.b,toe=q===limb.d;
   if(kind==='sit')q.p=[x,.12+z,hip-y];
   if(kind==='kneel')q.p=[x,q.floor,knee?0:-limb.l2+(toe?.13:0)];
  }
  q.old=q.p.slice()
 }
 return r
}

function run(r,n,drag){
 for(let i=0;i<n;i++)r.step(dt,9.8,drag?.(i))
}
for(const portable of [false,true]){
 test('a deep waist pull recovers without a squat hold '+portable,async()=>{
  const r=await actor('stand',portable);
  run(r,90);
  const a=r.trunk.waist,[x,y,z]=a.p;
  run(r,210,i=>({a,target:[x,y-.34*Math.min(1,i/130),z]}));
  assert.ok(a.p[1]<y-.12);
  for(let i=0;i<900;i++){
   run(r,1);
   assert.notEqual(r.drive.phase,'crouch');
   assert.notEqual(r.drive.posture.kind,'crouch');
   if(r.drive.phase==='stand'&&a.p[1]>y-.03&&i>90)break
  }
  assert.equal(r.drive.phase,'stand');
  assert.ok(a.p[1]>y-.05)
 })
}
for(const [kind,min,max] of [['kneel',30,90],['sit',60,120]]){
 test(kind+' holds, resets on a tap and stands after the same idle interval',async()=>{
  const r=await actor(kind),d=r.drive;
  run(r,420);
  assert.equal(d.phase,kind);
  const p=d.posture,delay=p.delay;
  assert.ok(delay>=min&&delay<=max&&p.idle>1);
  p.idle=delay-dt/2;
  r.action.response=false;r.action.touch(r.top.p);
  run(r,1);
  assert.equal(p.idle,0);assert.equal(p.delay,delay);
  assert.equal(d.rise,null);
  d.autoRise=false;p.idle=delay-dt/2;
  run(r,40);
  assert.equal(d.phase,kind);
  assert.equal(p.delay,delay);
  d.autoRise=true;run(r,5);
  assert.ok(d.rise||d.phase==='rising');
  run(r,580);
  assert.equal(d.phase,'stand');
  assert.equal(p.kind,'stand')
 })
}
test('only interrupted lying attempts back off, per actor and across handoff',async()=>{
 const r=await actor('lying',false,true),other=await actor('stand',false,true),d=r.drive;
 run(other,100);run(r,100);
 const p=d.recovery;
 assert.equal(p.backoff,0);assert.equal(d.rise,null);
 for(let n=1;n<=5;n++){
  for(let i=0;i<1200&&!d.rise;i++)run(r,1);
  assert.ok(d.rise,'attempt '+n);
  assert.ok(!d.rise.route);
  r.action.touch(r.top.p);run(r,1);
  const delay=p.backoff;
  assert.equal(d.rise,null);assert.equal(p.conflicts,n);
  assert.ok(delay>=0&&delay<=Math.min(8,2**(n-1)));
  for(let i=0;i<28;i++){r.action.touch(r.top.p);run(r,1)}
  assert.equal(p.conflicts,n);assert.equal(p.backoff,delay);
  run(r,120);
  assert.equal(d.rise,null);
  assert.equal(p.retry,0);
  r.action.touch(r.top.p);run(r,1);
  assert.equal(p.backoff,delay);assert.equal(p.conflicts,n);
  assert.equal(d.clock,0);
  if(delay>.12){
   run(r,138);assert.ok(p.retry>0&&p.retry<delay);
   r.action.touch(r.top.p);run(r,1);
   assert.equal(p.retry,0);assert.equal(p.backoff,delay)
  }
  // Skip the rest of the random wait, keeping contact and each real attempt.
  d.clock=1.15;p.retry=delay
 }
 assert.equal(other.drive.recovery.conflicts,0);assert.equal(other.drive.phase,'stand');
 const copy=await actor('stand',false,true);
 copy.restore(structuredClone(r.snapshot()));
 assert.equal(copy.drive.recovery.backoff,p.backoff);
 run(copy,900);
 assert.equal(copy.drive.phase,'stand');assert.equal(copy.drive.recovery.conflicts,0);
 r.reset();assert.equal(d.recovery,null)
})

for(const [kind,waypoint] of [['lying','sit'],['front','kneel']]){
 test(kind+' transfers weight to '+waypoint+' and rises directly to standing',async t=>{
  t.mock.method(Math,'random',()=>.25);
  const r=await actor(kind),d=r.drive;
  const legs=r.limits.filter(l=>l.isLeg);
  let first=null;
  for(let i=0;i<900;i++){
   run(r,1);
   if(!first&&d.posture.kind===waypoint&&d.phase===waypoint){
    const supports=waypoint==='sit'?[r.trunk.pelvis,...legs.map(l=>l.a)]:legs.map(l=>l.b);
    assert.ok(supports.some(q=>q.p[1]<q.floor+.02));
    assert.ok(r.top.p[1]>r.origin()[1]+.42);
    first=structuredClone(r.snapshot())
   }
   assert.notEqual(d.phase,'crouch');
   assert.notEqual(d.posture.kind,'crouch')
  }
  assert.ok(first);
  assert.equal(d.phase,'stand');
  r.restore(first);r.action.touch(r.top.p);run(r,160);
  assert.equal(d.phase,waypoint);assert.equal(d.recovery.conflicts,0);
  assert.equal(d.rise,null)
 })
}

for(const kind of ['sit','lying']){
 test('ground seat stays planted and allows independent foot drag: '+kind,async t=>{
  t.mock.method(Math,'random',()=>.25);
  const r=await actor(kind),legs=r.limits.filter(l=>l.isLeg);
  for(let i=0;i<600&&r.drive.phase!=='sit';i++)run(r,1);
  assert.equal(r.drive.phase,'sit');
  r.action.touch(r.top.p);run(r,240);
  const points=()=>[r.origin(),...legs.flatMap(l=>[l.b.p,l.c.p,l.d.p])];
  const start=points().map(v=>v.slice());
  let drift=0;
  for(let i=0;i<1200;i++){
   run(r,1);
   assert.equal(r.drive.phase,'sit');
   points().forEach((v,j)=>{drift=Math.max(drift,Math.hypot(...v.map((x,k)=>x-start[j][k])))})
  }
  assert.ok(drift<.008,'seat drift '+drift);
  assert.ok(legs.every(l=>l.b.p[1]>l.b.floor+.035&&l.c.p[1]<l.c.floor+.02));
  const a=legs[0].c,[x,y,z]=a.p;
  run(r,55,()=>({a,target:[x,y+.16,z-.12]}));
  assert.ok(a.p[1]>y+.08);
  assert.ok(legs[1].c.p[1]<legs[1].c.floor+.035)
 })
}

test('idle gestures yield to touch without restarting the posture timer',async t=>{
 t.mock.method(Math,'random',()=>.25);
 for(const kind of ['sit','kneel']){
  const r=await actor(kind);
  run(r,130);
  const d=r.drive,p=d.posture,delay=p.delay;
  let peak=0,seen=false;
  const ref=r.top.p.slice();
  for(let i=0;i<420;i++){
   run(r,1);
   if(p.gesture?.time>.45){
    seen=true;
    peak=Math.max(peak,Math.hypot(...r.top.p.map((v,k)=>v-ref[k])))
   }
  }
  assert.ok(seen&&peak>.002,kind+' head movement '+peak);
  assert.equal(d.phase,kind);assert.ok(p.idle>2);
  r.action.touch(r.top.p);run(r,1);
  assert.equal(p.idle,0);assert.equal(p.delay,delay);assert.equal(p.gesture,null)
 }
})

test('a seated leg released far outside the hip returns without pulling the other leg',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const r=await actor('sit'),legs=r.limits.filter(l=>l.isLeg);
 run(r,300);
 const a=legs[0].c,[x,y,z]=a.p;
 run(r,170,i=>{
  const u=Math.min(1,i/130)*1.17;
  return {a,target:[x+.68*Math.sin(u),y+.055,z-.68*(1-Math.cos(u))]}
 });
 const wide=a.p[0]-legs[1].c.p[0];
 assert.ok(wide>.61,'drag must remain free: '+wide);
 run(r,420);
 const width=a.p[0]-legs[1].c.p[0];
 assert.ok(width<wide-.18,'released width '+width+' from '+wide);
 assert.equal(r.drive.phase,'sit')
})

const distance=(a,b)=>Math.hypot(...a.map((v,j)=>v-b[j]));
test('alternating seated leg gestures leave the support and pelvis in place',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const r=await actor('sit'),legs=r.limits.filter(l=>l.isLeg);
 run(r,420);
 const start=r.origin(),p=r.drive.posture,idle=p.idle;
 for(const [side,variant] of [[1,.92],[-1,.92],[1,.65],[-1,.92]]){
  const i=side===1?0:1,l=legs[i],support=legs[1-i].c;
  const planted=support.p.slice(),k=l.b.p.slice(),foot=l.c.p.slice(),tip=l.d.p.slice();
  p.gesture={time:0,kind:'sit',duration:2.5,side,variant};
  let bend=0,turn=0;
  for(let n=0;n<410;n++){
   run(r,1);
   assert.equal(r.drive.phase,'sit');
   assert.ok(distance(start,r.origin())<.014,'pelvis moved');
   assert.ok(distance(planted,support.p)<.012,'support slid');
   bend=Math.max(bend,l.b.p[1]-k[1]);
   turn=Math.max(turn,Math.abs(l.d.p[0]-tip[0]))
  }
  assert.ok(variant>.78?bend>.022:turn>.022,'motion '+bend+' / '+turn);
  assert.ok(distance(l.c.p,foot)<.01&&distance(l.d.p,tip)<.012,'return to rest')
 }
 assert.ok(p.idle>idle+12)
})
test('release after crossing or raising a seated ankle returns it to its own side',async t=>{
 t.mock.method(Math,'random',()=>.25);
 for(const high of [false,true]){
  const r=await actor('sit'),l=r.limits.find(l=>l.isLeg);
  run(r,420);
  const a=l.c,[x,y,z]=a.p;
  run(r,160,i=>{
   const u=Math.min(1,i/130);
   return {a,target:high?[x,y+.66*u,z-.42*u]:[x-.58*u,y+.145*u,z-.26*u]}
  });
  assert.ok(high?a.p[1]>y+.42:a.p[0]<-.22);
  run(r,340);
  assert.equal(r.drive.phase,'sit');
  assert.ok(a.p[1]<a.floor+.03&&a.p[0]>r.origin()[0]&&a.p[2]>r.origin()[2]+.4)
 }
})

for(const [kind,drop,back] of [['stand',.54,.15],['stand',.65,0],['kneel',.28,0]]){
 test('downward waist drag settles directly into a loaded seat: '+kind+' '+drop,async t=>{
  t.mock.method(Math,'random',()=>.25);
  const r=await actor(kind);
  run(r,270);
  assert.equal(r.drive.phase,kind);
  const a=r.trunk.waist,[x,y,z]=a.p;
  run(r,160,i=>{
   const u=Math.min(1,i/125);
   return {a,target:[x,y-drop*u,z-back*u]}
  });
  for(let i=0;i<330;i++){
   run(r,1);
   assert.equal(r.drive.rise,null);
   if(i>120)assert.equal(r.drive.phase,'sit')
  }
  const p=r.drive.posture;
  assert.ok(p.loads.slice(0,3).some(v=>v>.015));
  assert.ok(r.origin()[1]<.15&&r.top.p[1]>r.origin()[1]+.4);
  assert.ok(p.idle>1&&p.delay>=60)
 })
}
test('lifting the waist cancels the pending descent',async()=>{
 const r=await actor('stand');
 run(r,270);
 const a=r.trunk.waist,[x,y,z]=a.p;
 run(r,115,i=>({a,target:[x,y-.54*Math.min(1,i/125),z-.15*Math.min(1,i/125)]}));
 assert.ok(r.drive.posture.descent);
 run(r,100,()=>({a,target:[x,y+.1,z]}));
 assert.equal(r.drive.posture.descent,null);
 assert.ok(a.p[1]>y-.09)
})

test('seated hands come forward once, and a manual grip cancels only its side',async t=>{
 t.mock.method(Math,'random',()=>.25);
 for(const held of [false,true]){
  const r=await actor('sit'),arms=r.limits.filter(l=>!l.isLeg);
  for(let i=0;i<180&&!r.drive.posture?.reach;i++)run(r,1);
  const p=r.drive.posture,a=arms[0].d,target=a.p.slice();
  assert.ok(p.reach);
  if(held){
   run(r,1,()=>({a,target}));
   assert.ok(p.reach[0]<0&&p.reach[1]>0)
  }
  for(let i=0;i<120&&p.reach;i++)run(r,1,held?()=>({a,target}):null);
  assert.equal(p.reach,null);
  for(const arm of arms.slice(held?1:0))assert.ok(arm.d.p[2]>r.origin()[2]+.12);
  run(r,200);
  assert.equal(r.drive.phase,'sit');assert.equal(p.reach,null)
 }
})
const headAxis=(r,j)=>r.cranium.rotation[1].reduce((s,v,i)=>s+v*r.trunk.torso()[j][i],0);
test('viewer elevation and side change the physical head angle relative to the torso',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const r=await actor('stand',false,true);
 run(r,180);
 function follow(x,y,j){
  r.action.viewer=[x,r.top.p[1]+y,1];
  r.action.idleHead=null;run(r,150);
  return headAxis(r,j)
 }
 assert.ok(follow(0,1,2)<-.14);
 assert.ok(follow(0,-1,2)>.14);
 assert.ok(follow(1,0,0)>.035);
 assert.ok(follow(-1,0,0)<-.035);
 r.action.gaze=false;run(r,130);
 assert.ok(Math.abs(r.action.tilt)<.005)
})
test('idle head motion pitches both ways and tilts, then yields on interaction',async t=>{
 t.mock.method(Math,'random',()=>.25);
 for(const kind of ['sit','kneel','stand']){
  const r=await actor(kind);
  run(r,240);
  const sample=i=>{
   r.action.idleHead={kind:i,span:2.6,time:0};
   run(r,175);
   return headAxis(r,i<2?2:0)
  };
  assert.ok(sample(1)-sample(0)>.10,kind+' pitch');
  assert.ok(sample(2)-sample(3)>.10,kind+' tilt');
  const copy=await actor('stand');
  copy.restore(structuredClone(r.snapshot()));
  assert.deepEqual(copy.action.idleHead,r.action.idleHead);
  r.action.touch(r.top.p);run(r,1);
  assert.equal(r.action.idleHead,null);
  assert.equal(r.drive.phase,kind)
 }
})

for(const part of ['waist','head']){
 test('downward pressure retains support through release or sitting: '+part,async t=>{
  t.mock.method(Math,'random',()=>.25);
  const r=await actor('stand');
  r.action.viewer=[0,1.6,2.8];
  run(r,270);
  for(const drop of [.30,.56]){
   const a=part==='head'?r.top:r.trunk.waist,[x,y,z]=a.p;
   for(let i=0;i<420;i++){
    const u=Math.min(1,i/120);
    r.step(dt,9.8,i<160?{a,target:[x,y-drop*u,z]}:null);
    assert.ok(!['fallen','brace'].includes(r.drive.phase),part+' '+drop+' frame '+i);
    assert.ok(r.top.p[1]-r.origin()[1]>.36)
   }
   assert.equal(r.drive.phase,drop<.4?'stand':'sit')
  }
 })
}

test('a long low grip releases into a quiet seat with no heel rebound or renewed arm drive',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const r=await actor('stand'),legs=r.limits.filter(l=>l.isLeg),arms=r.limits.filter(l=>!l.isLeg);
 r.action.viewer=[0,1.6,2.8];
 run(r,270);
 const a=r.trunk.waist,[x,y,z]=a.p;
 let planted=null,maxStep=0,maxRise=0;
 for(let i=0;i<1500;i++){
  const before=legs.map(l=>l.b.p.slice());
  r.step(dt,9.8,i<480?{a,target:[x,y-.54*Math.min(1,i/120),z]}:null);
  assert.ok(!['fallen','brace'].includes(r.drive.phase),'lost support at '+i);
  if(i<480)continue;
  if(!planted&&r.drive.phase==='sit')planted=r.origin();
  if(planted){
   assert.equal(r.drive.phase,'sit');
   const hip=r.origin();
   assert.ok(Math.hypot(hip[0]-planted[0],hip[2]-planted[2])<.012,'seat slid');
   for(const l of legs)maxRise=Math.max(maxRise,l.c.p[1]-l.c.floor)
  }
  if(i>720){
   assert.ok(planted);
   assert.equal(r.drive.posture.reach,null);
   for(const arm of arms)assert.ok(arm.d.p[2]>r.origin()[2]+.025,'palm swung behind');
   for(let j=0;j<2;j++)maxStep=Math.max(maxStep,distance(before[j],legs[j].b.p))
  }
 }
 assert.ok(maxRise<.035,'heel rebound '+maxRise);
 assert.ok(maxStep<.004,'knee jerk '+maxStep)
})

test('a lateral load can shift one seated leg without dragging the hips back or springing home',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const r=await actor('sit');
 run(r,430);
 const [leg,other]=r.limits.filter(l=>l.isLeg);
 const start=leg.c.p.slice(),hip=r.origin(),support=other.c.p.slice();
 const dir=Math.sign(start[0]-hip[0]);
 // Apply a distributed force, not a grab: contact must also release the resting pose.
 for(let i=0;i<60;i++){
  leg.c.old[0]-=dir*9*dt*dt;
  leg.b.old[0]-=dir*5*dt*dt;
  run(r,1)
 }
 const travel=(leg.c.p[0]-start[0])*dir;
 assert.ok(travel>.038&&travel<.22,'loaded travel '+travel);
 run(r,460);
 assert.equal(r.drive.phase,'sit');
 assert.ok((leg.c.p[0]-start[0])*dir>travel*.65,'leg returned to the old position');
 assert.ok(distance(hip,r.origin())<.012);
 assert.ok(distance(support,other.c.p)<.015)
})

test('desktop gait discards old floor targets and recovers without a sit or kneel waypoint',async t=>{
 t.mock.method(Math,'random',()=>.25);
 for(const kind of ['sit','kneel','lying','front']){
  const r=await actor(kind,false,true);
  const old=structuredClone(r.snapshot());
  old.drive.posture={kind,delay:90,descent:{targets:[]}};
  old.drive.phase=kind==='front'?'kneelUp':kind==='lying'?'sitUp':kind;
  if(kind==='front'||kind==='lying')old.drive.rise={route:kind==='front'?'kneel':'sit'};
  r.restore(old);
  assert.deepEqual(r.snapshot().points,old.points);
  assert.equal(r.drive.rise,null);
  const phases=new Set();
  for(let i=0;i<850;i++){
   run(r,1);phases.add(r.drive.phase);
   assert.equal(r.drive.posture,undefined);
   assert.ok(!r.drive.rise?.route);
  }
  for(const phase of ['sit','kneel','settling','sitUp','kneelUp'])assert.ok(!phases.has(phase));
  if(kind==='front'||kind==='lying'){
   assert.ok(phases.has('plant'));
   assert.equal(r.drive.phase,'stand',kind)
  }
 }
})
