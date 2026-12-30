const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const dt=1/120;
for(const portable of [false,true]){
 const rig=new Function(kernel(portable)+';return rig')();
 async function actor(){
  const {model}=await window.readAsset(new File([glb(1)],'pace.vrm'));model.data[1]=0;
  const r=rig(model);
  Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true,adaptive:true});
  for(let i=0;i<240;i++)r.step(dt,9.8);
  return r
 }
 test('single wrist ramp, loaded takeoff, landing and deceleration '+portable,async()=>{
  const r=await actor(),w=r.limits[0].c,start=w.p.slice(),stages=new Set();
  let z=0,air=0,landed=false,last=null,duration=0;
  for(let i=0;i<1600;i++){
   const v=i<400?.17:i<1080?.17+(i-400)*.003:Math.max(0,2.172-(i-1080)*.008);
   z+=v*dt;
   const drag=i<1350?{a:w,target:[start[0],start[1],start[2]+z]}:null;
   r.step(dt,9.8,drag);
   const {plan,phase,footing}=r.drive;
   assert.ok(r.body.every(q=>q.p.every(Number.isFinite)));
   if(i===0)assert.equal(footing.pace.name,'对抗');
   if(plan?.stage){
    if(plan.stage!=='收步')stages.add(plan.stage);
    if(plan===last)assert.equal(plan.duration,duration);
    duration=plan.duration;
    assert.ok(duration>=.20&&duration<=.53)
   }
   if(phase==='air'&&plan?.pushed){
    assert.equal(footing.count,0);
    assert.equal(r.drive.legs,null);air++
   }
   if(air&&footing.count>0)landed=true;
   last=plan
  }
  assert.deepEqual([...stages],['踱步','碎步','行走','疾行','跑步']);
  assert.ok(air>0&&landed&&r.origin()[2]>4);
  assert.equal(r.drive.phase,'stand');assert.equal(r.drive.plan,null);
  assert.equal(r.drive.footing.pace.name,'对抗')
 });
 if(!portable)test('both wrists sustain running with alternating support at 3 m/s',async()=>{
  for(const side of [0,2]){
   const r=await actor(),w=r.limits[side].c,target=w.p.slice();
   let last=0,changes=0,peak=0;
   for(let i=0;i<600;i++){
    target[2]+=3*Math.min(i/120,1)*dt;
    r.step(dt,9.8,{a:w,target});
    assert.notEqual(r.drive.phase,'fallen');
    if(i<240)continue;
    assert.ok(r.origin()[1]>.58);
    peak=Math.max(peak,Math.hypot(...w.p.map((x,k)=>x-target[k])));
    const {left,right}=r.drive.footing;
    const support=left>0&&!right?1:right>0&&!left?-1:0;
    if(support&&last&&support!==last)changes++;
    if(support)last=support
   }
   assert.ok(changes>=8,'support changes '+changes);
   assert.ok(peak<.6,'wrist error '+peak);
   assert.ok(r.origin()[2]>12)
  }
 });
 test('pointer spike and abrupt release do not launch a run '+portable,async()=>{
  const r=await actor(),w=r.limits[2].c;
  for(let i=0;i<180;i++){
   r.step(dt,9.8,i<6?{a:w,target:[0,1,15]}:null);
   assert.ok(!r.drive.plan?.run)
  }
  assert.equal(r.drive.phase,'stand');
  r.drive.adaptive=false;r.step(dt,9.8);
  assert.equal(r.drive.footing.pace,null)
 })
}
