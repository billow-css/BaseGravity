const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
for(const portable of [false,true])test('limited single-arm pull and release '+portable,async()=>{
 const {rig,wristDemo}=new Function(kernel(portable)+'\n'+read('src/explore/interaction/active-grip')+';return {rig,wristDemo}')();
 const {model}=await window.readAsset(new File([glb(1)],'arm.vrm'));model.data[1]=0;
 const r=rig(model),dt=1/120;
 r.drive.enabled=true;r.drive.armTrial=true;
 for(const arm of r.limits.filter(l=>!l.isLeg)){
  r.reset();const sample=wristDemo(arm);
  let peak=0,motor=0,last=[0,0,0],start;
  for(let i=0;i<490;i++){
   const drag=sample()||null;
   if(i===180)start=arm.c.p[1];
   r.step(dt,9.8,drag);
   const s=r.drive.armSample;
   if(drag){
    assert.equal(s.part,arm.part);
    assert.ok(Math.hypot(...s.force)<=85.000001);
    assert.ok(Math.hypot(...s.force.map((v,j)=>v-last[j]))<=1800*dt+1e-6);
    assert.ok(Number.isFinite(s.work));last=s.force;
    peak=Math.max(peak,arm.c.p[1]-start)
   }else if(s)assert.equal(Math.hypot(...s.force),0);
   if(s){
    assert.ok(Math.abs(s.torque)<=6&&s.power<=18.000001);
    motor=Math.max(motor,Math.abs(s.torque))
   }
  }
  assert.ok(peak>.08&&motor>.01,JSON.stringify({peak,motor}));
  assert.equal(r.drive.armSample,null);
  assert.ok(r.P.every(q=>q.p.every(Number.isFinite)));
  assert.equal(r.drive.phase,'stand')
 }
});
// Isolate the same source used in WASM. Fixed vertical upper arm, unit wrist
// mass and horizontal forearm. Project only its length after each impulse.
const motor=new Function('jointCalibration',read('engine/physics/js/rig/math')+'\n'+read('engine/physics/js/rig/pose').split('// Each pose anchor')[0]+read('engine/physics/js/rig/arm-drive')+';return armMotor')(require('../../engine/animation/motion/calibration.cjs').joints);
for(const hz of [60,120,240])test('fixed upper arm yields and recovers at '+hz+' Hz',()=>{
 const dt=1/hz,point=(p,inv)=>({p,old:p.slice(),inv});
 const a=point([0,-.3,0],0),b=point([0,0,0],0),c=point([.3,0,0],1);
 const t={a,b,c,u:[0,1,0],fold:[1,0,0],upper:{rotation:[[1,0,0],[0,1,0],[0,0,1]]},range:1};
 const state={target:Math.PI/2,torque:0};
 let peak=0;
 for(let i=0;i<hz*4;i++){
  const load=i>=hz&&i<hz*1.15?19:0;
  const p=c.p;c.p=p.map((v,j)=>2*v-c.old[j]);c.old=p;
  c.p[1]-=(9.8+load)*dt*dt;
  motor(t,state,dt,1);
  const length=Math.hypot(...c.p);c.p=c.p.map(x=>x*.3/length);
  assert.ok(Math.abs(state.torque)<=6&&state.power<=18.00001);
  if(i===hz-1)assert.ok(Math.abs(state.angle-state.target)<.09);
  peak=Math.max(peak,state.angle-state.target)
 }
 assert.ok(peak>.15&&Math.abs(state.angle-state.target)<.09&&Math.hypot(...c.p.map((v,j)=>v-c.old[j]))/(dt*.3)<.15,
  JSON.stringify({peak,state}))
});
test('elbow impulses conserve free linear and angular momentum on both sides',()=>{
 for(const side of [-1,1]){
  const pts=[[0,-.3,0],[0,0,0],[side*.2,.1,0]].map((p,i)=>({p,old:p.slice(),inv:i+1}));
  const [a,b,c]=pts,state={target:.45,torque:0};
  motor({a,b,c,u:[0,1,0],fold:[side,0,0],upper:{rotation:[[1,0,0],[0,1,0],[0,0,1]]},range:1},state,1/120,1);
  assert.ok(state.torque<0);
  let px=0,py=0,angular=0;
  for(const q of pts){
   const x=(q.p[0]-q.old[0])/q.inv,y=(q.p[1]-q.old[1])/q.inv;
   px+=x;py+=y;angular+=q.old[0]*y-q.old[1]*x
  }
  assert.ok(Math.hypot(px,py,angular)<1e-12)
 }
});
