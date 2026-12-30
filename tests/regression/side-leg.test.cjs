'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs'),{kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const {rig,makeCarry,sub,len,dot}=new Function(kernel()+';return {rig,makeCarry,sub,len,dot}')();
const dt=1/120,eye=[0,1.62,1.2];

async function setup(style,tilt,reach=.77){
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=rig(model),carry=makeCarry(r,style),legs=r.limits.filter(l=>l.isLeg);
 r.drive.enabled=true;carry.allowWrap=true;carry.reach=reach;carry.attach();
 function step(drag=null,environment=null){
  carry.step(dt,eye,[1,0,0],1.45);
  r.step(dt,9.8,drag,null,carry,carry.view.eye,null,environment)
 }
 for(let i=0;i<420;i++)step();
 assert.ok(!carry.idlePose);
 carry.tilt=tilt;
 for(let i=0;i<240&&!carry.idlePose;i++)step();
 assert.ok(carry.idlePose);
 const upper=legs[0].a.p[1]>legs[1].a.p[1]?0:1;
 function cue(){
  carry.sideCue={kind:'leg',tilt,time:carry.age};
  step();step();
  assert.equal(carry.idlePose.legCue,false)
 }
 return {r,carry,step,cue,upper,leg:legs[upper]}
}

for(const style of ['lying','prone'])test(style+' lifts the upper leg on either side, rests and slides off',async t=>{
 t.mock.method(Math,'random',()=>.4);
 for(const tilt of [-1,1]){
  const {carry,step,cue,upper,leg}=await setup(style,tilt);
  const ankle=leg.c,start=ankle.p[1];
  cue();
  assert.equal(carry.idlePose.drape.upper,upper);
  let lift=0,peak=0,contact=0;
  for(let i=0;i<780;i++){
   step();
   if(i<210)lift=Math.max(lift,ankle.p[1]);
   const depth=dot(sub(ankle.p,carry.view.eye),carry.view.forward);
   if(Math.abs(depth)<.10&&ankle.p[1]>.28&&ankle.p[1]<.37)contact++;
   for(const q of [leg.b,ankle,leg.d]){
    assert.ok(q.p[1]>=q.floor-.002);
    peak=Math.max(peak,len(sub(q.p,q.old))/dt)
   }
   assert.ok(Math.abs(len(sub(leg.a.p,leg.b.p))-leg.l1)<.004);
   assert.ok(Math.abs(len(sub(leg.b.p,ankle.p))-leg.l2)<.004)
  }
  assert.ok(lift>start+.15&&lift<.6,'ankle clears the support');
  assert.ok(contact>120,'at least one second over the player leg');
  assert.ok(peak<2.5,'bounded speed '+peak);
  assert.ok(!carry.idlePose.drape&&ankle.p[1]<.27);
  assert.deepEqual(eye,[0,1.62,1.2])
 }
});

test('a hug gets one chance to rest a leg and cannot reach across a wide gap',async t=>{
 t.mock.method(Math,'random',()=>.12);
 const {carry,step}=await setup('lying',1);
 let first=null;
 for(let i=0;i<970;i++){
  step();
  const d=carry.idlePose.drape;
  if(d){
   assert.equal(carry.restMotion.kind,'hug');
   first??=d;
   assert.equal(d,first)
  }
 }
 assert.ok(first&&!carry.idlePose.drape);
 const far=await setup('prone',-1,1.35);
 far.cue();
 assert.ok(!far.carry.idlePose.drape)
});

test('direct input, rolling back and lowering cancel the leg gesture',async t=>{
 t.mock.method(Math,'random',()=>.72);
 const {r,carry,step,cue,leg}=await setup('prone',1);
 cue();
 for(let i=0;i<260;i++)step();
 assert.ok(carry.idlePose.drape);
 step({a:leg.c,target:leg.c.p.slice()});
 assert.ok(!carry.idlePose);
 for(let i=0;i<160;i++){
  step();
  assert.ok(!carry.idlePose?.drape);
  assert.ok(len(sub(leg.c.p,leg.c.old))/dt<3)
 }
 cue();carry.allowWrap=false;step();
 assert.ok(!carry.idlePose?.drape);
 carry.allowWrap=true;cue();carry.tilt=0;step();
 assert.ok(!carry.idlePose);
 carry.tilt=1;
 for(let i=0;i<120&&!carry.idlePose;i++)step();
 cue();carry.lowering=true;step();
 assert.ok(!carry.idlePose);
 assert.ok(r.skin().every(Number.isFinite))
});

test('a blocked ankle gives up before the resting phase',async t=>{
 t.mock.method(Math,'random',()=>.72);
 const {carry,step,cue,leg}=await setup('prone',1);
 cue();
 assert.ok(carry.idlePose.drape);
 const wall=()=>()=>{
  leg.c.p[0]=Math.max(leg.c.p[0],carry.view.eye[0]+.36)
 };
 for(let i=0;i<270;i++)step(null,wall);
 assert.ok(!carry.idlePose.drape);
 assert.ok(leg.c.p.every(Number.isFinite))
});
