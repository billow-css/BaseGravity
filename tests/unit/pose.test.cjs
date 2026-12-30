'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {boundedStep,checkJacobian,solvePair,evaluate,separation}=require('../../engine/animation/motion/geometry.cjs');
const {observeRig,armProblem}=require('../../engine/animation/motion/trace.cjs');
const {setup,run,dt}=require('../../tools/experiments/animation/lab.cjs');

function example(){
 const joint=(name,pivot,moves,scale)=>({name,pivot,moves,scale,axis:[0,0,1],lo:-scale,hi:scale});
 return {points:[[0,0,0],[.1,0,0],[.5,0,0],[.6,0,0],[.3,-.08,0],[.2,-.3,0]],
  A:{a:1,b:2,r:.06},B:{a:4,b:4,r:.10},
  dofs:[joint('trunk',5,[0,1,2,3],.1),joint('shoulder',0,[1,2,3],.2),
   joint('elbow',1,[2,3],.2),joint('wrist',2,[3],.3)]}
}
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
test('pose §2: 76 mm normal motion, zero wrist authority, 28 mm local shortfall',()=>{
 const p=example(),{J,error}=checkJacobian(p);
 assert.ok(error<1e-8);
 const order=[1,2,0,3],row=order.map(i=>J[i]),joints=order.map(i=>p.dofs[i]);
 row.forEach((x,i)=>near(x,[.30,.20,.10,0][i]));
 const step=boundedStep(row,.076,joints);
 assert.ok(step.feasible);assert.deepEqual(step.zero,[3]);
 step.contributions.forEach((x,i)=>near(x*1000,[51.62,22.94,1.43,0][i],.005));
 step.delta.forEach((x,i)=>near(x*180/Math.PI,[9.86,6.57,.82,0][i],.005));
 joints.forEach((j,i)=>j.hi=[.08,.10,.04,.3][i]);
 const blocked=boundedStep(row,.076,joints);
 near(blocked.capacity,.048);near(blocked.shortfall,.028);
 assert.ok(!blocked.feasible);
 const result=solvePair(p);
 assert.equal(result.status,'locally-infeasible');assert.ok(result.residual>.02);
 const mixed=boundedStep([-1,1],.15,[{lo:-.02,hi:.5,scale:1},{lo:0,hi:.2,scale:1}]);
 near(mixed.delta[0],-.02);near(mixed.delta[1],.13);
 assert.throws(()=>boundedStep([1],1,[{lo:1,hi:2,scale:1}]),/bounds/)
});
test('both sides of the distance Jacobian move, preserving common motion and bone lengths',()=>{
 const p=example(),angles=[.04,.08,-.04,.12];
 assert.ok(checkJacobian(p,angles).error<1e-8);
 const input=structuredClone(p),result=solvePair(p);
 assert.deepEqual(p,input);assert.equal(result.status,'resolved');
 assert.ok(result.residual<=1e-6);
 result.angles.forEach((x,i)=>assert.ok(x>=p.dofs[i].lo&&x<=p.dofs[i].hi));
 result.history.forEach(({gap},i)=>assert.ok(gap>(result.history[i-1]?.gap??-Infinity)));
 near(Math.hypot(...result.points[1].map((v,i)=>v-result.points[2][i])),.4);
 p.dofs[0].moves.push(4);
 const shared=checkJacobian(p,angles);
 near(shared.J[0],0);assert.ok(shared.error<1e-8);
 p.A={a:2,b:3,r:.02};p.points[4]=[.58,-.04,0];
 near(evaluate(p,[0,0,0,0]).J[3],.08);
 p.points[4]=[.58,-1,0];
 const idle=solvePair(p);
 assert.equal(idle.status,'unchanged');assert.deepEqual(idle.points,p.points)
});
test('degenerate geometry stays explicit and finite',()=>{
 const p=example();p.points[4]=[.3,0,0];
 assert.equal(solvePair(p).status,'ambiguous-normal');assert.equal(checkJacobian(p),null);
 const pair=separation([[0,0,0],[1,0,0],[.5,1,0],[2,1,0]],{a:0,b:1,r:.1},{a:2,b:3,r:.2});
 near(pair.gap,.7);
 p.points[0][1]=NaN;assert.throws(()=>solvePair(p),/geometry/)
});
test('trace on/off: identical simulation, clock, contacts and control through grab, release, seek and pause',()=>{
 const a=setup(),b=setup(),obs=observeRig(b);
 let busy=0,dominant=0,recovered=0,shift=0;
 for(let i=0;i<170;i++){
  for(const r of [a,b]){
   if(i===105)r.action.clip.time=.18;
   if(i===136)r.action.clip.playing=false;
   const wrist=r.limits[0].c;
   r.step(dt,9.8,i>=73&&i<89?{a:wrist,target:[.32,1.1,.13],start:1}:null)
  }
  const f=obs.sample();
  assert.equal(a.motionFrame,null);
  assert.deepEqual(a.snapshot(),b.snapshot());
  for(const k of ['weights','compat','fade'])assert.deepEqual(a.action[k],b.action[k]);
  assert.equal(f.time,a.action.clip.time);assert.equal(f.playing,a.action.clip.playing);
  if(!f.A)continue;
  if(f.A.axes[0].busy){busy++;assert.equal(f.B.raw[0],null);assert.equal(f.control.weights[0],0)}
  if(i>=89&&f.control.weights[0]===1)recovered++;
  if(f.B.dominant?.[0])dominant++;
  if(f.B.adjusted[0]?.relief<1)shift++;
  assert.equal(f.A.gaps.values.length,obs.meta.pairs.length);
  assert.equal(f.B.gaps.min,Math.min(...f.B.gaps.values));
  f.B.actual[0][0]=NaN;f.A.points[0][0]=NaN;
  if(f.B.commands.length)f.B.commands[0].target[0]=NaN;
  assert.ok(Number.isFinite(obs.sample().A.points[0][0]))
 }
 assert.ok(busy&&dominant&&recovered&&shift,[busy,dominant,recovered,shift].join(','));
 b.restore(b.snapshot());assert.equal(b.motionFrame,null);
 b.drive.enabled=false;b.step(dt,9.8);assert.equal(obs.sample().A,null);
 obs.stop();assert.equal(b.motionFrame,null)
});
test('3 chest radii × 2 arm lengths: observed sweep, true relative trunk and untouched safe frames',()=>{
 for(const length of [.8,1.1]){
  let previous=Infinity;
  for(const radius of [.12,.16,.20]){
   let lower=false,elbow=false;
   const stats=run({length,radius},f=>{
    if(f.type!=='frame')return;
    const {relative,lower:hip,fixed}=f;
    assert.ok(relative.zero.includes(7)&&relative.zero.slice(0,3).join()==='0,1,2');
    if(hip.J.slice(0,3).some(x=>Math.abs(x)>.001))lower=true;
    if(Math.abs(fixed.contributions[3])>1e-8)elbow=true;
    near(relative.initial,f.A.gaps.values[relative.pair]);
    near(relative.gap,fixed.gap,1e-7);
    if(fixed.status==='unchanged')assert.ok(fixed.angles.every(x=>x===0))
   });
   assert.ok(lower);if(length===.8)assert.ok(elbow);
   assert.ok(stats.first>0&&stats.first<previous);previous=stats.first;
   assert.equal(stats.measured,168);assert.ok(stats.maxError<1e-7);
   assert.ok(stats.status.unchanged&&stats.status.resolved&&stats.status['locally-infeasible'])
  }
 }
 const r=setup(),obs=observeRig(r);r.step(dt,9.8);
 assert.ok(armProblem(obs.meta,obs.sample(),{arm:1}));
 obs.stop()
});
