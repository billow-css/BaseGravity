'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs'),{glb,addFingers}=require('../fixtures/fixtures.cjs');
global.self=global;global.window={};require('../../runtime/loaders/loaders.js');
const {rig,makeCarry,sub,len,dot}=new Function(kernel()+';return {rig,makeCarry,sub,len,dot}')();
const dt=1/120;
async function roll(t,style,tilt,fingers=true){
 const {model}=await window.readAsset(new File([glb(1)],'sample.vrm'));
 model.data[1]=0;
 if(fingers)addFingers(model);
 const r=rig(model),c=makeCarry(r,style),eye=[0,1.62,1.2];
 let choice=.12;
 t.mock.method(Math,'random',()=>choice);
 c.allowWrap=true;c.attach();r.drive.enabled=true;
 function advance(seconds,drag=null,pin=null){
  for(let i=0;i<Math.round(seconds/dt);i++){
   c.step(dt,eye,[1,0,0],1.45);
   r.step(dt,9.8,drag,null,c,c.view.eye,pin);
  }
 }
 advance(3.5);assert.equal(r.extensions.sideFace,null);
 c.tilt=tilt;
 for(let i=0;i<300&&!c.idlePose;i++)advance(dt);
 assert.ok(c.idlePose);
 const arms=r.limits.filter(l=>!l.isLeg);
 const upper=arms[0].a.p[1]>arms[1].a.p[1]?0:1;
 function cue(kind,options={}){
  c.sideCue={kind,arm:upper,time:c.age,tilt,...options};advance(dt);
  return c.restMotion?.kind
 }
 const depth=q=>dot(sub(q.p,c.view.eye),c.view.forward);
 return {r,c,upper,arms,arm:arms[upper],cue,advance,depth,random:x=>choice=x}
}
for(const [style,tilt] of [['lying',1],['prone',-1]]){
 test('autonomous side hug, finger movement, release and next gesture · '+style,async t=>{
  const {r,c,arm,upper,advance,depth}=await roll(t,style,tilt);
  advance(1.3);
  const view=structuredClone(c.view);
  const m=c.restMotion;
  assert.equal(m.kind,'hug');assert.equal(m.arm,upper);
  advance(3.6);
  assert.ok(depth(arm.d)<.17,'hand crosses toward the player');
  assert.ok(r.extensions.sideFace.blink>.6&&r.extensions.sideFace.smile>.12);
  assert.ok(r.hands.digits.some(f=>f.hand===arm.d&&f.curl>.3));
  assert.ok(len(sub(c.view.eye,view.eye))<.0001);
  assert.ok(len(sub(c.view.forward,view.forward))<.02);
  assert.ok(r.skin().every(Number.isFinite));
  advance(m.duration-m.time+1.4);
  assert.equal(c.restMotion.kind,'offer','does not cycle the same embrace');
  c.tilt=0;advance(dt);
  assert.equal(c.restMotion,null);assert.equal(c.idlePose,null);
  assert.equal(r.extensions.sideFace,null);
  assert.ok(r.hands.digits.every(f=>!f.bend))
 })
}
test('same palm can flex, reach, draw back, stroke or hug, yielding to player controls',async t=>{
 const {r,c,upper,arms,arm,advance,cue,random,depth}=await roll(t,'lying',-1);
 const digits=r.hands.digits.filter(f=>f.hand===arm.d);
 for(const [i,kind] of ['grasp','pull','caress','offer','hug'].entries()){
  random([.05,.30,.51,.74,.94][i]);
  assert.equal(cue('palm'),kind);
  advance(.04);
  assert.ok(digits.find(f=>f.index===4).bend>digits.find(f=>f.index===1).bend)
 }
 assert.equal(cue('palm',{arm:1-upper}),'grasp');
 advance(.17);
 assert.ok(r.hands.digits.some(f=>f.hand===arms[1-upper].d&&f.bend>.25));
 assert.equal(cue('finger'),'grasp');
 assert.equal(cue('palm',{held:true}),'pull');
 advance(3.6);assert.ok(digits.some(f=>f.curl>.36));
 assert.equal(cue('palm',{repeat:true}),'caress');
 advance(3.6);assert.ok(depth(arm.d)<.24);
 assert.ok(len(sub(arm.d.p,c.view.eye))>=r.cameraRadius+arm.d.radius-.01);
 assert.equal(cue('shoulder'),'hug');
 const grip={a:arm.d,target:arm.d.p.slice(),eye:c.view.eye,arms:[arm],sideTilt:c.tilt};
 advance(.2,grip);
 assert.equal(c.restMotion,null);assert.ok(r.extensions.sideFace.smile>.1);
 advance(dt,null,new Map([[arm,{a:arm.d,p:arm.d.p.slice(),pull:[0,0,0]}]]));
 assert.equal(c.idlePose,null);assert.equal(r.extensions.sideFace,null);
 assert.equal(cue('place'),'hug');assert.ok(c.restMotion.continueHug);
 c.lowering=true;advance(dt);
 assert.equal(c.restMotion,null);assert.equal(r.extensions.sideFace,null)
});
test('head, leg, invalid and interrupted cues stay local to the current side and actor',async t=>{
 const {r,c,advance,cue}=await roll(t,'prone',1,false);
 assert.ok(!r.hands.digits.length);
 cue('head');advance(.92);assert.ok(r.extensions.sideFace.blink>.55);
 cue('leg');assert.equal(c.idlePose.legCue,true);advance(dt);assert.equal(c.idlePose.legCue,false);
 assert.equal(cue('palm',{repeat:true}),'caress');
 assert.equal(cue('shoulder',{tilt:-1}),'caress');
 assert.equal(cue('shoulder',{time:c.age-1}),'caress');
 r.action.response=false;assert.equal(cue('shoulder'),'caress');
 r.drive.enabled=false;advance(dt);assert.equal(r.extensions.sideFace,null);assert.equal(c.restMotion,null);
 r.drive.enabled=true;r.action.response=true;
 assert.equal(cue('shoulder'),'hug');advance(.5);
 assert.ok(r.extensions.sideFace.smile>0);
 r.restore(r.snapshot());assert.equal(r.extensions.sideFace,null);
 assert.ok(r.skin().every(Number.isFinite))
});
