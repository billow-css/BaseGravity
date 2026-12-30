const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const dt=1/120;
for(const portable of [false,true])test('coordinated wrist lead, exchange and stop '+portable,async()=>{
 const rig=new Function(kernel(portable)+';return rig')();
 const {model}=await window.readAsset(new File([glb(1)],'walk.vrm'));model.data[1]=0;
 const r=rig(model);
 Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true});
 const [held,free]=r.limits.filter(t=>!t.isLeg);
 let start,positive=false,negative=false,lean=false,shift=false;
 for(let i=0;i<780;i++){
  if(i===240)start=held.c.p.slice();
  const drag=i>=240&&i<600?{a:held.c,target:[start[0],start[1],start[2]+(i-240)*.006]}:null;
  r.step(dt,9.8,drag);
  const g=r.drive.legs?.gait;
  if(!g)continue;
  assert.ok(g.hipYaw*g.shoulderYaw<=0&&Math.abs(g.hipYaw)<=.105&&Math.abs(g.shoulderYaw)<=.13);
  assert.ok(Math.abs(g.lean)<=.085&&Math.abs(g.shift)<.03);
  if(i<240)assert.equal(g.stride,0);
  if(drag&&r.drive.plan){
   assert.equal(r.drive.armSample.part,held.part);
   const dz=free.c.p[2]-free.a.p[2];
   if(g.stride>.2&&dz>.03)positive=true;
   if(g.stride<-.2&&dz<-.03)negative=true;
   if(g.lean>.005)lean=true;
   if(Math.abs(g.shift)>.001)shift=true
  }
 }
 assert.ok(positive&&negative&&lean&&shift,JSON.stringify({positive,negative,lean,shift}));
 assert.equal(r.drive.phase,'stand');
 const g=r.drive.legs.gait;
 assert.ok(Math.hypot(g.stride,g.lean,g.shift)<.001);
 r.drive.coordinate=false;r.step(dt,9.8);
 assert.equal(r.drive.legs.gait,null)
});
test('balance swing skips both held arms',()=>{
 const balance=new Function('drive','sides','L',read('engine/physics/js/rig/math')+'\n'+read('engine/physics/js/rig/support')+';return balanceArms');
 const arms=[{w:{}},{palm:{}}];
 const run=balance({arms:.8,gain:1},arms,arms[0]);
 run(dt,9.8,{a:arms[0].w,pair:{a:arms[1].palm}},1,0,0,0,1,{stride:.7,effort:1})
});
