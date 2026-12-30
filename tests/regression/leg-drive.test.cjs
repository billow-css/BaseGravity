const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
for(const portable of [false,true]){
 const rig=new Function(kernel(portable)+';return rig')(),dt=1/120;
 async function actor(){
  const {model}=await window.readAsset(new File([glb(1)],'leg.vrm'));model.data[1]=0;
  const r=rig(model);
  Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true});
  for(let i=0;i<240;i++)r.step(dt,9.8);
  return r
 }
 test('brief wrist input leaves stance planted '+portable,async()=>{
  const r=await actor(),w=r.limits.find(l=>!l.isLeg).c;
  const grip={a:w,target:[w.p[0]+.25,w.p[1],w.p[2]]};
  for(let i=0;i<90;i++){
   r.step(dt,9.8,i<10?grip:null);
   assert.equal(r.drive.plan,null)
  }
  assert.equal(r.drive.footing.strain,0);
  r.drive.legTrial=false;r.step(dt,9.8);assert.equal(r.drive.legs,null)
 });
 test('lower-body trial supports stance, flexes under load and releases '+portable,async()=>{
  const r=await actor(),start=r.origin(),base=r.drive.legs.left.knee.angle;
  assert.equal(r.drive.phase,'stand');assert.equal(r.drive.legs.relief,.32);
  let bend=0,peak=0,low=0;
  for(let i=0;i<200;i++){
   if(i<15)for(const q of r.trunk.lower)q.old[1]+=dt*.14;
   r.step(dt,9.8);
   bend=Math.max(bend,r.drive.legs?.left.knee.angle||0);
   peak=Math.max(peak,r.origin()[1]-start[1]);low=Math.min(low,r.origin()[1]-start[1])
  }
  assert.ok(bend>base+.01&&peak<.04&&low>-.15,JSON.stringify({bend,base,peak,low}));
  assert.ok(Math.hypot(...r.origin().map((x,i)=>x-start[i]))<.05);
  for(const q of r.body){q.p[1]+=.4;q.old[1]+=.4}
  r.step(dt,9.8);assert.equal(r.drive.legs,null);
  r.reset();assert.equal(r.drive.legs,null)
 });
 test('limited bilateral joint drive through step handoff and reversal '+portable,async()=>{
  const r=await actor(),w=r.limits[0].c,start=w.p.slice();
  let swung=false,switched=false,first=null;
  for(let i=0;i<480;i++){
   const x=start[0]+(i<180?i:360-i)*.011;
   r.step(dt,9.8,i<360?{a:w,target:[x,start[1],start[2]]}:null);
   const state=r.drive.legs;
   assert.ok(r.body.every(q=>q.p.every(Number.isFinite)));
   if(!state)continue;
   if(r.drive.plan){
    first??=r.drive.plan.left;
    if(first!==r.drive.plan.left)switched=true
   }
   for(const leg of [state.left,state.right]){
    if(!leg.load)assert.equal(leg.ankle.torque,0);
    if(leg.knee.angle>.25)swung=true;
    for(const [j,t,p] of [[leg.hip,10,30],[leg.knee,14,42],[leg.ankle,5,14]]){
     assert.ok(Math.abs(j.torque)<=t&&j.power<=p+1e-6)
    }
   }
  }
  assert.ok(switched&&swung);
  assert.equal(r.drive.phase,'stand');
  r.pose.freeze(w);r.step(dt,9.8);assert.equal(r.drive.legs,null);
  r.pose.thaw();r.drive.legTrial=false;r.step(dt,9.8);assert.equal(r.drive.legs,null)
 })
}
