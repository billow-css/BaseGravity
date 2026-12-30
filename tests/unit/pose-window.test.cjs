'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {solveWindow}=require('../../engine/animation/motion/window.cjs');
const {arc,scan}=require('../../engine/animation/motion/sweep.cjs');
const {separation}=require('../../engine/animation/motion/geometry.cjs');
const {run}=require('../../tools/experiments/animation/lab.cjs');
function frame(angle,obstacles,bound=.28){
 const c=Math.cos(angle),s=Math.sin(angle);
 const points=[[0,0,0],[c*.4,s*.4,0],[c*.8,s*.8,0],...obstacles];
 const dofs=[{name:'tilt',axis:[0,1,0],pivot:0,moves:[1,2],lo:-bound,hi:bound,scale:.2}];
 const A={a:1,b:2,r:.025},pairs=obstacles.map((_,i)=>({id:i,A,B:{a:3+i,b:3+i,r:.035}}));
 return {points,dofs,chain:[0,1,2],pairs,A,B:pairs[0].B}
}
const fast=[-.5,.5].map(x=>frame(x,[[.58,0,0]]));
const dual=Array.from({length:91},(_,i)=>frame((i-45)*.012,[[.53,0,.012+.002*(-1)**i],[.64,0,-.012+.002*(-1)**i]]));
function dense(frames,p){
 let min=Infinity;
 for(let i=1;i<p.length;i++){
  const segment=arc(p[i-1],p[i],frames[i].chain);
  for(let k=0;k<=100;k++){
   const x=segment.at(k/100);
   assert.ok(Math.abs(Math.hypot(...x[1])-.4)<1e-10);
   assert.ok(Math.abs(Math.hypot(...x[2].map((v,j)=>v-x[1][j]))-.4)<1e-10);
   for(const {A,B} of frames[i].pairs)min=Math.min(min,separation(x,A,B).gap)
  }
 }
 return min
}
test('an interior crossing with two clear endpoints is repaired and checked again along the actual arc',()=>{
 const copy=structuredClone(fast),r=solveWindow(fast);
 assert.deepEqual(fast,copy);
 assert.ok(r.initial.knots.every(g=>g[0]>0));
 assert.equal(r.initial.hits.length,1);assert.equal(r.initial.hits[0].t,.5);
 assert.equal(r.status,'verified');
 assert.ok(dense(fast,r.points)>=-.004);
 assert.ok(r.q[0][0]*r.q[1][0]>0);
 // Arc crosses a sphere just inside the reach limit. A straight chord
 // interpolation of the wrist would not reach this sphere at all.
 const outer=[-.7,.7].map(x=>frame(x,[[.799,0,0]]));
 const hit=solveWindow(outer);assert.ok(hit.initial.hits.length);
 assert.equal(hit.status,'verified');assert.ok(dense(outer,hit.points)>=-.004)
});
test('off-midpoint sweeps are detected, ambiguity and subdivision exhaustion never count as safe',()=>{
 const off=[-.13,.87].map(x=>frame(x,[[.58,0,0]]));
 const r=solveWindow(off);
 assert.ok(r.initial.hits.some(h=>h.t>0&&h.t<.5));
 const budget=solveWindow(off,{depth:0});
 assert.equal(budget.status,'unknown');assert.equal(budget.report.unknown[0].reason,'depth');
 const antipodal=[0,Math.PI].map(x=>frame(x,[[.1,1,0]]));
 assert.equal(solveWindow(antipodal).status,'unknown');
 const blocked=solveWindow([-.5,.5].map(x=>frame(x,[[.58,0,0]],0)));
 assert.equal(blocked.status,'unresolved');assert.ok(blocked.diagnostic.loss>.05);
 assert.equal(blocked.diagnostic.t,.5);
 assert.throws(()=>solveWindow([fast[0],dual[0]]),/Inconsistent/);
 assert.throws(()=>solveWindow(fast,{dt:0}),/budget/)
});
test('alternating obstacles retain a single side, prepare before impact, and release smoothly',()=>{
 const r=solveWindow(dual);
 assert.equal(r.status,'verified');
 assert.equal(new Set(r.initial.hits.map(h=>h.id)).size,2);
 assert.equal(r.report.unknown.length,0);
 assert.ok(dense(dual,r.points)>=-.004);
 const first=r.initial.hits[0].i,last=r.initial.hits.at(-1).i;
 const side=Math.sign(r.q[first][0]);
 assert.ok(side&&r.q.slice(first,last+1).every(x=>side*x[0]>.03));
 assert.ok(side*r.q[first-6][0]>.01&&side*r.q[last+6][0]>.01);
 assert.equal(r.q[0][0],0);assert.equal(r.q.at(-1)[0],0);
 assert.ok(r.motion.speed<2&&r.motion.acceleration<50);
 assert.deepEqual(solveWindow(dual).q,r.q)
});
test('a safe gesture is bit-identical and an obstacle moving through a stationary arm is measured',()=>{
 const safe=dual.map((_,i)=>frame(Math.sin(i*.1),[[.7,0,.35]]));
 const result=solveWindow(safe);
 assert.equal(result.status,'unchanged');assert.equal(result.motion.cost,0);
 assert.deepEqual(result.points,safe.map(f=>f.points));
 const moving=[-.25,.25].map(y=>frame(0,[[.55,y,0]]));
 assert.ok(scan(moving,moving.map(f=>f.points)).hits.some(h=>h.t===.5))
});
test('joint position on a second capsule is distinct from time inside a frame',()=>{
 const f=frame(0,[[.6,-.2,.01],[.6,.2,.01]]);
 f.pairs[0].B.b=4;f.pairs.pop();
 const hit=scan([f],[f.points]).hits[0];
 assert.equal(hit.t,0);assert.equal(hit.alongB,.5)
});
test('compiled PMX sweep reports failures, all torso pairs and common stage 1/2 baselines',()=>{
 let sample;
 const result=run({window:true,length:.8,radius:.16},row=>{if(row.type==='window')sample=row});
 const s=result.continuous;
 assert.equal(s.status,'unresolved');assert.ok(sample.diagnostic.loss>0);
 assert.equal(sample.knots.length,168);
 assert.ok(sample.pairs.length>1&&sample.knots.every(k=>k.gaps.length===sample.pairs.length));
 assert.equal(s.single.chestFailed,result.status['locally-infeasible']);
 assert.ok(s.window.peak<s.single.peak&&s.motion.acceleration<s.singleMotion.acceleration);
 assert.ok(s.start<s.first);
 assert.equal(run({window:true,seconds:1.5}).continuous.skip.reason,'clock-break')
});
test('32 sweep timings with clear ends detect even very thin transient intersections',()=>{
 for(let k=0;k<32;k++){
  const fraction=.05+.9*(k+.4)/32;
  const angles=[-fraction,1-fraction];
  if(k%2)angles.reverse();
  const frames=angles.map(x=>frame(x,[[.51+.007*k,0,0]]));
  for(const f of frames){f.A.r=.003;f.B.r=.004}
  const points=frames.map(f=>f.points);
  const r=scan(frames,points,{depth:10});
  assert.ok(r.knots.every(g=>g[0]>0));
  assert.ok(r.hits.some(h=>h.t>0&&h.t<1&&h.loss>0),'phase '+fraction)
 }
});
