'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {joints:J}=require('../../engine/animation/motion/calibration.cjs');
const {prepare,run,dt}=require('../../tools/experiments/animation/lab.cjs');
const {observeRig}=require('../../engine/animation/motion/trace.cjs');
const {armFrame}=require('../../engine/animation/motion/window.cjs');
const {extend}=require('../../engine/animation/motion/clavicle.cjs');
const {evaluate,checkJacobian,norm,sub,rotate}=require('../../engine/animation/motion/geometry.cjs');
const {torsoFrame,torsoAxes,classify,reject,solveTorso}=require('../../engine/animation/motion/torso.cjs');
const {spinArc,arc}=require('../../engine/animation/motion/sweep.cjs');
const {windowReport}=require('../../tools/experiments/animation/report.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);

function sample(arm=0){
 const {r,bind,spine}=prepare({torso:true,arm});
 const obs=observeRig(r),{meta}=obs;
 for(let i=0;i<55;i++)r.step(dt,9.8);
 const frame=obs.sample(),f=extend(armFrame(meta,frame,arm),bind);
 const p=evaluate(f,[.10,.09,.05,0,0,0,0]).points;
 const {all}=classify(meta,f),t=torsoFrame(f,p,meta,spine,all);
 obs.stop();return {meta,t,spine,f,frame}
}
test('both sides: pelvis stays fixed, chest follows both arms and collar, relative derivatives match finite differences',()=>{
 for(const side of [0,1]){
  const {meta,t}=sample(side),q=[.09,-.16],p=evaluate(t,q).points;
  const upper=[...meta.upper,t.chain[0],meta.waist];
  for(const a of upper)for(const b of upper)
   near(norm(sub(p[a],p[b])),norm(sub(t.points[a],t.points[b])));
  for(let i=0;i<t.points.length;i++)if(!upper.includes(i))assert.deepEqual(p[i],t.points[i]);
  let mobile=false;
  for(const pair of t.pairs.filter(p=>p.main)){
   const {J,error}=checkJacobian({...t,...pair},q);
   assert.ok(error<1e-7);
   if(!pair.mobile)near(norm(J),0);
   else if(norm(J)>.01)mobile=true
  }
  assert.ok(mobile)
 }
});
test('reference lean and twist consume available range in the pelvis frame',()=>{
 const {meta,t,spine,f}=sample();
 const pose=q=>evaluate({...t,points:f.points},q).points.map(p=>rotate(p,[0,1,0],.6));
 const posed=pose([.43,-.48]);
 const axes=torsoFrame({...f,points:posed},posed,meta,spine,t.pairs).dofs;
 near(axes[0].angle,.43);near(axes[0].hi,J.lean[1]*Math.sqrt(1-(.48/J.turn[1])**2)-.43);
 near(axes[1].angle,-.48);near(axes[1].lo,.48-J.turn[1]*Math.sqrt(1-(.43/J.lean[1])**2));
 assert.equal(torsoAxes(pose([J.lean[1]+.01,0]),spine),null);
 assert.equal(torsoAxes(pose([0,J.turn[1]+.01]),spine),null);
 const p=structuredClone(f.points);p[meta.upper[0]]=p[meta.upper[1]];
 assert.equal(torsoAxes(p,spine),null)
});
test('interpolation preserves common upper-body distances and its speed bound',()=>{
 const {t,meta}=sample(),a=[-.13,.19],b=[.12,-.16];
 const curve=spinArc(t,t,a,b),base=arc(t.points,t.points,t.chain);
 let previous=curve.at(0);
 for(let k=0;k<=100;k++){
  const p=curve.at(k/100),ref=base.at(k/100);
  for(const id of meta.upper){
   near(norm(sub(p[id],p[meta.chest])),norm(sub(ref[id],ref[meta.chest])));
   assert.ok(norm(sub(p[id],previous[id]))*100<=curve.speed[id]+1e-9)
  }
  if(k===0||k===100){
   const expected=evaluate(t,k===0?a:b).points;
   p.forEach((v,i)=>near(norm(sub(v,expected[i])),0))
  }
  previous=p
 }
});
test('missing spine, occupied opposite hand and new or uncertain contacts prevent torso takeover',()=>{
 const {meta,frame,spine}=sample();
 assert.equal(prepare({torso:true,model:fixture(1,1,0,2)}).spine,null);
 assert.equal(solveTorso([],null,meta,null,{}).reason,'no-spine');
 const observer=windowReport(meta,1,dt,null,spine);
 frame.A.axes[0].busy=true;
 for(let i=0;i<2;i++){
  frame.time+=dt;observer.observe(i+1,frame,{angles:[0,0,0,0,0]})
 }
 assert.equal(observer.finish(()=>{}).torso.reason,'controlled');
 const old={ids:[],peak:0,failedKnots:0,interior:0};
 assert.equal(reject({opposite:old},{opposite:{...old,ids:[12]}}),'new-opposite');
 assert.equal(reject({opposite:old},{opposite:{...old,failedKnots:1}}),'worse-opposite');
 assert.equal(reject({},{unknown:1}),'uncertain')
});
test('full PMX sweep reduces forearm-pelvis conflicts without selling a failed window as safe',()=>{
 let trace;
 const {torso:t,girdle:g}=run({torso:true,length:.8,radius:.16},row=>{if(row.type==='torso')trace=row}).continuous;
 assert.equal(t.selected,'torso');assert.equal(t.status,'unresolved');
 assert.equal(t.before.primary.failedKnots,g.window.failedKnots);
 assert.ok(t.after.lower.failedKnots<t.before.lower.failedKnots);
 assert.ok(t.after.opposite.failedKnots===0&&t.after.unknown===0);
 assert.ok(t.lean>0&&t.lean<=.14&&t.twist>0&&t.twist<=.20);
 assert.ok(t.motion.speed<=2.4+1e-8&&t.motion.acceleration<=65+1e-8);
 assert.equal(trace.knots.length,168);
 assert.deepEqual(trace.knots[0].angles,[0,0]);
 assert.deepEqual(trace.knots.at(-1).angles,[0,0]);
 const safe=run({torso:true,seconds:.25}).continuous.torso;
 assert.equal(safe.reason,'not-needed');assert.equal(safe.selected,'fixed')
});
