const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs');
const {kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');

test('automatic rise transfers support without launching the pelvis',async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=new Function('model',kernel()+';return rig(model)')(model);
 const legs=r.limits.filter(l=>l.isLeg),arms=r.limits.filter(l=>!l.isLeg);
 const touch=q=>q.p[1]<=q.floor+.015;
 const dt=1/120;
 for(const pose of ['seat','back','front','left','right']){
  r.reset();r.drive.enabled=false;
  const hip=r.origin()[1];
  // Rotate the rest pose, then let contacts settle passively before enabling drive.
  for(const q of r.body){
   const [x,y,z]=q.r;
   const sign=pose==='back'||pose==='left'?1:-1;
   if(pose==='seat'){
    const leg=legs.some(l=>[l.b,l.c,l.d].includes(q));
    q.p=leg?[x,.17+z,hip-y]:[x,.17+y-hip,z]
   }else if(pose==='back'||pose==='front')q.p=[x,.22+sign*z,sign*(hip-y)];
   else q.p=[(y-hip)*sign,.87-x*sign,z];
   q.old=q.p.slice()
  }
  for(let i=0;i<160;i++)r.step(dt,9.8);
  r.drive.enabled=true;
  let peak=0,frames=0;
  for(let i=0;i<800;i++){
   const before=r.origin()[1];
   r.step(dt,9.8);
   if(!r.drive.rise?.ready)continue;
   frames++;
   const height=r.origin()[1];
   peak=Math.max(peak,(height-before)/dt);
   assert.ok(height<=hip+.03,pose+' overshoot');
   assert.ok(legs.some(l=>touch(l.c)||touch(l.d))||
    arms.some(l=>touch(l.b)||touch(l.c)||touch(l.d)),pose+' lost support')
  }
  assert.ok(frames>240,pose+' missed recovery');
  assert.ok(peak<.8,pose+' peak '+peak);
  assert.equal(r.drive.phase,'stand',pose);
  assert.ok(Math.abs(r.origin()[1]-hip)<.04,pose)
 }
});
