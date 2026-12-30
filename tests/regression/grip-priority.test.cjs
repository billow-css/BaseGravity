const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const dt=1/120;
for(const portable of [false,true])test('single hand tracks beyond walking speed and clears external drive on release '+portable,async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'grip.vrm'));
 model.data[1]=0;
 const r=new Function('m',kernel(portable)+';return rig(m)')(model);
 Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true,adaptive:true});
 for(const arm of r.limits.filter(l=>!l.isLeg)){
  r.reset();
  for(let i=0;i<180;i++)r.step(dt,9.8);
  const w=arm.c,start=w.p.slice(),origin=r.origin();
  let max=0,work=0;
  for(let i=0;i<720;i++){
   const goal=start.slice();goal[2]+=.65*(i*dt)**2;
   r.step(dt,9.8,{a:w,target:goal});
   const state=r.drive.armSample;
   assert.ok(Math.hypot(...state.transport)<=44*dt+1e-6);
   assert.ok(Math.abs(state.torque)<=6.000001);
   work+=state.transportWork;
   max=Math.max(max,Math.hypot(...w.p.map((x,j)=>x-goal[j])))
  }
  assert.ok(max<.75,'peak gap '+max);
  assert.ok(Number.isFinite(work)&&work>0);
  assert.ok(r.origin()[2]-origin[2]>20);
  r.step(dt,9.8);
  assert.equal(Math.hypot(...r.drive.armSample.transport),0);
  r.step(dt,9.8,{a:w,target:start});
  assert.equal(Math.hypot(...r.drive.armSample.transport),0);
  assert.ok(r.body.every(q=>q.p.every(Number.isFinite)))
 }
});
