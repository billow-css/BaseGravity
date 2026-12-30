'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {actor,dt,createWorldKernel}=require('../fixtures/world-fixture.cjs');
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const view={upV:[0,1,0],rightV:[1,0,0]};
async function world(height=0,active=false){
 const a=await actor(),{r}=a,w=createWorldKernel();
 w.select(2,{actors:[a]});r.drive.enabled=active;r.reset(height);
 const session=w.ensure(a);
 const step=d=>r.step(dt,9.81,d);
 function check(){
  assert.ok(w.using(r)&&!w.temporary(r)&&!w.reason(r));
  assert.equal(a.calls,0);assert.equal(w.ensure(a),session);
  assert.ok(r.skin().every(Number.isFinite))
 }
 return {r,w,a,step,check}
}
for(const part of ['head','neck'])test('prone '+part+' lifts the pelvis and keeps the upper skin at the neck',async()=>{
 const {r,a,w,step,check}=await world();
 r.push([0,0,2.25]);
 for(let i=0;i<420;i++)step();
 const {waist,upper}=r.trunk,n=upper[3],q=part==='head'?r.top:n;
 const start=q.p.slice(),hip=r.origin()[1],length=dist(n.p,r.top.p);
 const d={a:q,start},idx=r.active.findIndex(v=>v?.a===waist&&v.b===n);
 let lift=0,gap=0;
 assert.ok(idx>=0);
 for(let i=1;i<=320;i++){
  const t=Math.min(1,i/135);
  d.target=[start[0]+.32*t,start[1]+1.45*t,start[2]];
  step(d);
  const m=r.skin(),base=16*idx;
  const skin=n.r.map((_,k)=>m[base+12+k]+n.r.reduce((sum,x,j)=>sum+x*m[base+4*j+k],0));
  gap=Math.max(gap,dist(n.p,skin));
  assert.ok(Math.abs(dist(n.p,r.top.p)-length)<1e-6);
  lift=Math.max(lift,r.origin()[1]-hip)
 }
 assert.ok(gap<.004,'skin seam '+gap);
 assert.ok(lift>.36,'pelvis lift '+lift);
 assert.ok(dist(q.p,d.target)<.085,'grip error '+dist(q.p,d.target));
 for(let i=0;i<190;i++)step();
 assert.ok(q.p[1]<start[1]+.36);
 check();w.select(1,{actors:[a]});
 assert.equal(waist.chestAxis,null)
});
for(const part of ['head','chest','hand','foot'])test('rotate '+part+' about both view axes without changing reactors',async()=>{
 const {r,step,check}=await world(1.45);
 const [arm,leg]=r.limits;
 const q={head:r.top,chest:r.trunk.chest,hand:arm.d,foot:leg.d}[part];
 const aim=()=>part==='head'?r.cranium.rotation:part==='chest'?r.trunk.torso():part==='hand'?arm.tip.rotation:leg.tip.rotation;
 const d={a:q,target:q.p.slice(),turning:true},front=aim()[2],hip=r.trunk.hips()[2];
 r.pose.begin(d,view);
 for(let i=0;i<300;i++){
  d.rotation.yaw=1.25*Math.min(1,i/120);
  d.rotation.pitch=.36*Math.min(1,i/120);
  step(d)
 }
 assert.ok(dist(d.target,q.p)<.03);
 assert.ok(dist(front,aim()[2])>.55);
 assert.ok(dist(hip,r.trunk.hips()[2])>.15);
 if(part==='head'||part==='chest'){
  assert.ok(aim()[2][0]>.72&&aim()[2][1]<-.16);
  // A second gesture uses the current frame, including the first turn.
  r.pose.begin(d,view);
  d.rotation.yaw=-.75;
  for(let i=0;i<120;i++)step(d);
  assert.ok(aim()[2][0]<.68&&aim()[2][0]>.15)
 }
 check()
});
for(const active of [false,true])for(const part of ['hand','foot'])test('suspended '+part+' transmits load and releases, active='+active,async()=>{
 const {r,step,check}=await world(1.45,active);
 const limb=r.limits[part==='hand'?0:1],q=limb.d,hip=r.origin(),begin=q.p.slice();
 r.pose.freeze(q);
 let peak=0,travel=0;
 for(let i=0;i<360;i++){
  step();
  travel=Math.max(travel,dist(hip,r.origin()));
  for(const [node,p] of r.pose.fixed)peak=Math.max(peak,dist(node.p,p))
 }
 assert.ok(peak<.04,'pin drift '+peak);
 assert.ok(dist(begin,q.p)<.012);
 assert.ok(travel>.35,'body travel '+travel);
 r.pose.thaw(limb.c);step();
 assert.ok(!r.pose.fixed.size&&dist(begin,q.p)<.03);
 for(let i=0;i<150;i++)step();
 assert.ok(q.p[1]<begin[1]-.5);
 check()
});
test('independent locks survive a second grip and selective thaw',async()=>{
 const {r,step,check}=await world(.6);
 const [arm,,other]=r.limits,hand=arm.d;
 r.pose.freeze(hand);r.pose.freeze(other.c);
 const target=r.top.p.slice();target[0]+=.3;
 const d={a:r.top,target,turning:true};
 r.pose.begin(d,view);d.rotation.pitch=.25;
 for(let i=0;i<60;i++)step(d);
 for(const [q,p] of r.pose.fixed)assert.ok(dist(q.p,p)<.035);
 r.pose.thaw(hand);assert.ok(!r.pose.fixed.has(hand)&&r.pose.fixed.has(other.c));
 for(let i=0;i<120;i++)step();
 assert.ok(dist(other.c.p,r.pose.fixed.get(other.c))<.025);
 r.pose.thaw();step();check()
});
