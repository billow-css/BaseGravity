'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rigShape,gesture,transfer}=require('../../tools/experiments/animation/gesture.cjs');
const {plan,evaluateTask}=require('../../engine/animation/motion/intent.cjs');
const {evidence,rules}=require('../../engine/animation/motion/relations.cjs');
const {sub,norm,separation}=require('../../engine/animation/motion/geometry.cjs');
const {arc}=require('../../engine/animation/motion/sweep.cjs');
const {collarSweep}=require('../../engine/animation/motion/cross.cjs');

const source=gesture(rigShape(),'cross'),{dt}=source;
const settings={dt,sourceBody:source.body,sourceFrames:source.frames};
function sample(radius,girdle=true){
 const shape=rigShape({length:.8,radius,girdle});
 return {body:shape.body,frames:transfer(source,shape)}
}
for(const radius of [.16,.20])test('short arms cross with both clavicles, radius '+radius,()=>{
 const {body,frames}=sample(radius),saved=structuredClone(frames);
 const fixed=plan(body,frames,{...settings,fixed:true}),x=plan(body,frames,settings);
 assert.deepEqual(saved,frames);
 assert.equal(fixed.status,'unresolved');assert.equal(fixed.frames,frames);
 assert.equal(x.status,'verified');
 const [attempt]=x.coordination;
 assert.equal(attempt.reason,'coordinated');
 assert.deepEqual(attempt.locked,fixed.result);
 assert.ok(attempt.control.geometry.peak>0,'same wrist goals must fail without collars');
 assert.ok(x.result.geometry.pairs>fixed.result.geometry.pairs);
 assert.equal(x.result.geometry.count+x.result.geometry.unknown,0);
 const c=x.result.collars;
 assert.ok(c.displacement>.001&&c.displacement<.052&&c.drift<1e-9);
 assert.ok(c.speed<=3&&c.violation===0);
 assert.ok(x.result.joints.miss<1e-7);
 const [task]=x.tasks;
 for(const f of x.frames){
  if(f.time>=task.start&&f.time<=task.end)assert.ok(evidence(body,f).order<=-rules.order);
 }
 if(radius===.16){
  assert.deepEqual(x.frames[0].points,frames[0].points);
  assert.deepEqual(x.frames.at(-1).points,frames.at(-1).points);
  assert.ok(c.speed>0)
 }else{
  assert.ok(attempt.chosen.enter&&attempt.chosen.exit);
  assert.ok(x.frames[0].collars[0].displacement>0)
 }
 const {points,chain}=collarSweep(body,x.frames,frames),{capsules,pairs}=body.meta;
 const ids=new Set(body.arms.flat());
 for(let k=0;k<points.length-1;k++){
  const curve=arc(points[k],points[k+1],chain);
  for(const t of [.2,.5,.8]){
   const p=curve.at(t);
   for(const path of chain)for(let j=1;j<path.length;j++){
    const a=path[j-1],b=path[j];
    assert.ok(Math.abs(norm(sub(p[a],p[b]))-norm(sub(points[0][a],points[0][b])))<1e-8)
   }
   for(const [a,b] of pairs){
    const A=capsules[a],B=capsules[b];
    if([A.a,A.b,B.a,B.b].some(id=>ids.has(id)))
     assert.ok(separation(p,A,B).gap>=-rules.compression)
   }
  }
 }
 const bad=structuredClone(x.frames);
 bad[30].collars[0].lift=.38;
 const reasons=evaluateTask(body,bad,frames,x.tasks,dt).reasons;
 assert.ok(reasons.includes('clavicle-limit')&&reasons.includes('clavicle-speed'))
});
test('an authored shoulder track, unavailable collar, or controlled arm cannot be overwritten',()=>{
 const {body,frames}=sample(.16);
 for(const missing of [true,false]){
  const b=missing?{...body,collars:[null,body.collars[1]]}:body;
  frames[18].shoulderTrack=[false,!missing];
  const x=plan(b,frames,settings);
  assert.equal(x.frames,frames);assert.equal(x.status,'unresolved');
  assert.equal(x.coordination[0].reason,missing?'no-clavicle':'shoulder-track')
 }
 assert.deepEqual(sample(.16,false).body.collars,[null,null]);
 frames[18].busy=[true,false];
 assert.equal(plan(body,frames,settings).status,'blocked')
});
test('manual cross with an already obstructed entrance covers the approach and respects earlier ownership',()=>{
 const {body,frames}=sample(.20);
 const x=plan(body,frames,source);
 assert.equal(x.status,'verified');
 assert.equal(x.coordination[0].chosen.lead,.4);
 frames[1].busy=[false,true];
 const y=plan(body,frames,source);
 assert.equal(y.coordination[0].reason,'controlled');
 assert.equal(y.frames,frames)
});
