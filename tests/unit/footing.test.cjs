const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const gap=new Function(read('engine/physics/js/rig/math')+read('engine/physics/js/rig/footing')+';return supportGap')();
test('support hull covers toe and ankle contacts, including degenerate stance',()=>{
 const p=[[-1,0,0],[1,0,0],[-1,0,1],[1,0,1]];
 assert.deepEqual(gap(p,.2,.6),[0,0,0]);
 assert.deepEqual(gap(p,2,.5),[1,0,0]);
 assert.deepEqual(gap([p[0],p[0]],0,1),[1,0,1]);
 assert.deepEqual(gap(p.slice(0,2),0,-1),[0,0,-1])
});
for(const portable of [false,true]){
 const rig=new Function(kernel(portable)+';return rig')(),dt=1/120;
 async function actor(){
  const {model}=await window.readAsset(new File([glb(1)],'arm.vrm'));model.data[1]=0;
  const r=rig(model);
  Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true});
  for(let i=0;i<240;i++)r.step(dt,9.8);
  assert.equal(r.backend,portable?'portable':'wasm');
  return r
 }
 test('support, friction, airborne reset '+portable,async()=>{
  const r=await actor(),f=r.drive.footing;
  assert.ok(f.left>0&&f.right>0&&f.capture);
  const saved=structuredClone(r.snapshot()),travel=[];
  for(const mu of [.82,0]){
   r.restore(structuredClone(saved));r.drive.floorGrip=mu;
   for(const q of r.body)q.old[0]-=dt*.45;
   let slip=0;
   for(let i=0;i<15;i++){
    r.step(dt,9.8);slip+=r.drive.footing.slip.reduce((a,b)=>a+b,0)
   }
   travel.push(slip)
  }
  assert.ok(travel[1]>travel[0],String(travel));
  for(const q of r.body){q.p[1]+=.45;q.old[1]+=.45}
  r.step(dt,9.8);
  assert.equal(r.drive.phase,'air');assert.equal(r.drive.footing.capture,null);
  assert.deepEqual(r.drive.footing.loads,[0,0,0,0]);
  r.drive.predictSteps=false;r.step(dt,9.8);assert.equal(r.drive.footing,null)
 });
 test('measured hand load leads to bounded steps and reversal '+portable,async()=>{
  const r=await actor(),w=r.limits[0].c,start=w.p.slice();
  let positive=false,negative=false,single=false,landed=false;
  for(let i=0;i<480;i++){
   const x=start[0]+(i<180?i:360-i)*.011;
   r.step(dt,9.8,i<360?{a:w,target:[x,start[1],start[2]]}:null);
   const f=r.drive.footing,d=r.drive.plan?.delta;
   if(d){
    assert.ok(Math.hypot(...d)<.6);
    if(i<180&&d[0]>.05)positive=true;
    if(i>=180&&d[0]<-.05)negative=true
   }
   if((f.left>0)!==(f.right>0))single=true;
   if(f.landed&&Number.isFinite(f.error))landed=true
  }
  assert.ok(positive&&negative&&single&&landed,JSON.stringify({positive,negative,single,landed}));
  assert.equal(r.drive.phase,'stand')
 })
}
