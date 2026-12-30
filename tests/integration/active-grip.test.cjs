const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const dt=1/120;
for(const portable of [false,true]){
 const {rig,activeGripResponse,wristDemo}=new Function(kernel(portable)+'\n'+read('src/explore/interaction/active-grip')+';return {rig,activeGripResponse,wristDemo}')();
 async function actor(){
  const {model}=await window.readAsset(new File([glb(1)],'arm.vrm'));model.data[1]=0;
  const r=rig(model);r.drive.enabled=true;
  for(let i=0;i<240;i++)r.step(dt,9.8);
  return r
 }
 test('short wrist pulls yield without a follow step, sustained leads still walk '+portable,async()=>{
  const r=await actor(),saved=r.snapshot(),feet=r.limits.filter(l=>l.isLeg).map(l=>l.c);
  for(const arm of r.limits.filter(l=>!l.isLeg)){
   r.restore(structuredClone(saved));const c=activeGripResponse(),w=arm.c,start=w.p.slice(),grip={a:w};
   const target=[start[0],start[1],start[2]+.25];grip.target=target;
   for(let i=0;i<10;i++){c.step(r,dt,9.8,grip);assert.equal(grip.target,target);assert.equal(r.drive.phase,'stand')}
   assert.ok(w.p[2]-start[2]>.01&&w.p[2]-start[2]<.15);
   for(let i=0;i<120;i++)c.step(r,dt,9.8,null);
   assert.ok(feet.every(f=>Math.abs(f.p[2])<.01));assert.ok(Math.abs(w.p[2]-start[2])<.05);
   let followed=false;
   for(let i=0;i<300;i++){
    grip.target=[start[0],start[1],start[2]+Math.min(i*.004,1)];c.step(r,dt,9.8,grip);
    if(r.drive.phase==='follow')followed=true
   }
   assert.ok(followed);assert.ok(feet.some(f=>f.p[2]>.5));
   for(let i=0;i<180;i++)c.step(r,dt,9.8,null);
   assert.equal(r.drive.phase,'stand');assert.equal(r.drive.plan,null)
  }
 });
 test('POV side pulls turn hips and shoulders independently of camera '+portable,async()=>{
  const r=await actor(),saved=structuredClone(r.snapshot());
  const bySide=leg=>r.limits.filter(l=>!!l.isLeg===leg).sort((a,b)=>b.a.r[0]-a.a.r[0]);
  const arms=bySide(false),legs=bySide(true),eye=[0,1.6,2];
  const facing=([l,r])=>(r.a.p[2]-l.a.p[2])/(l.a.r[0]-r.a.r[0]);
  for(const sign of [1,-1]){
   r.restore(structuredClone(saved));
   const c=activeGripResponse(),a=arms[sign>0?0:1].d,start=a.p.slice(),grip={a};
   for(let i=0;i<390;i++){
    grip.target=[start[0]+sign*Math.min(i*.004,1.45),1.12,start[2]];
    c.step(r,dt,9.8,grip,false,null,null,eye);
    if(i===9)assert.ok(Math.abs(facing(arms))<.1);
   }
   assert.ok(sign*facing(arms)>.65&&sign*facing(legs)>.65);
   assert.ok(sign*r.origin()[0]>.75);
   for(let i=0;i<180;i++)c.step(r,dt,9.8,null);
   assert.equal(r.drive.phase,'stand');assert.equal(r.drive.plan,null);
   assert.ok(sign*facing(arms)>.5)
  }
 });
 test('G keeps alternating feet at POV walking speed and settles while held '+portable,async()=>{
  const r=await actor(),saved=structuredClone(r.snapshot());
  const arms=r.limits.filter(l=>!l.isLeg).sort((a,b)=>b.a.r[0]-a.a.r[0]);
  const feet=r.limits.filter(l=>l.isLeg).map(l=>l.c);
  for(const pair of [false,true]){
   r.restore(structuredClone(saved));
   const c=activeGripResponse(),d={a:arms[0].d,arms:arms.slice(0,pair?2:1)};
   if(pair)d.pair={a:arms[1].d};
   let lead=0,passes=0,from,stopped;
   for(let i=-120;i<540;i++){
    // 60 Hz camera updates, physics at 120 Hz, 3 s of walking backwards.
    const z=.98+Math.max(0,Math.min(360,i-i%2))*1.5*dt;
    d.eye=r.action.viewer=[0,1.64,z];d.target=[pair?.13:0,1.52,z-.33];
    if(pair)d.pair.target=[-.13,1.52,z-.33];
    c.step(r,dt,9.8,d,false,null,null,d.eye);
    if(i===0)from=r.origin()[2];
    if(i>=0&&i<360){
     const gap=feet[0].p[2]-feet[1].p[2];
     if(Math.abs(gap)>.20&&Math.sign(gap)!==lead){lead=Math.sign(gap);passes++}
    }
    if(i===359)assert.ok(r.origin()[2]-from>3.5,'keep pace with the player');
    if(i===490)stopped=r.origin()[2]
   }
   assert.ok(passes>=8,'full strides: '+passes);
   assert.equal(r.drive.phase,'stand');assert.equal(r.drive.plan,null);
   assert.ok(Math.abs(r.origin()[2]-stopped)<.04)
  }
 });
 test('wrist demo is finite, releases and changes elbow trajectory '+portable,async()=>{
  const r=await actor(),saved=r.snapshot(),arm=r.limits.find(l=>!l.isLeg),traces=[];
  for(const enabled of [false,true]){
   r.restore(structuredClone(saved));const c=activeGripResponse(),sample=wristDemo(arm),trace=[];
   for(let i=0;i<480;i++){
    const grip=sample();assert.equal(!!grip,i>=180&&i<360);c.step(r,dt,9.8,grip,enabled);
    if(grip)trace.push(arm.b.p.slice())
   }
   assert.equal(sample(),false);assert.ok(r.P.every(q=>q.p.every(Number.isFinite)));
   assert.equal(r.drive.phase,'stand');traces.push(trace)
  }
  const difference=Math.max(...traces[0].map((p,i)=>Math.hypot(...p.map((v,j)=>v-traces[1][i][j]))));
  assert.ok(difference>.002&&difference<.2,String(difference))
 });
 test('passive grabs preserve baseline solver state '+portable,async()=>{
  const r=await actor();r.drive.enabled=false;
  const saved=r.snapshot(),grip={a:r.limits[0].c,target:[.2,1,.23]};
  r.step(dt,9.8,grip);const original=r.snapshot();r.restore(saved);
  activeGripResponse().step(r,dt,9.8,grip,true);assert.deepEqual(r.snapshot(),original)
 })
}
