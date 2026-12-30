'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {prepare,run,dt}=require('../../tools/experiments/animation/lab.cjs');
const {observeRig}=require('../../engine/animation/motion/trace.cjs');
const {armFrame,solveWindow}=require('../../engine/animation/motion/window.cjs');
const {evaluate,checkJacobian,norm,sub}=require('../../engine/animation/motion/geometry.cjs');
const {binding,extend,coordinate}=require('../../engine/animation/motion/clavicle.cjs');
const {arc}=require('../../engine/animation/motion/sweep.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs');
const opt={dt,tolerance:.004001};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' vs '+y);

function example(arm=0){
 const {r,bind}=prepare({girdle:true,arm}),obs=observeRig(r);
 for(let i=0;i<50;i++)r.step(dt,9.8);
 const f=armFrame(obs.meta,obs.sample(),arm);
 obs.stop();
 return extend(f,bind)
}
test('collar translates the socket without adding another humeral rotation, both sides and transported axes',()=>{
 for(const arm of [0,1]){
  const f=example(arm),[root,s,e,w]=f.chain;
  const a=[.14,.13,.05,-.07,.06,.05,0];
  const q=evaluate(f,a).points,p=evaluate(f,[0,0,...a.slice(2)]).points;
  const delta=sub(q[s],p[s]);
  assert.ok(delta[1]>0&&delta[2]>0);
  for(const k of f.dofs[0].moves)near(norm(sub(sub(q[k],p[k]),delta)),0);
  near(norm(sub(p[s],p[root])),norm(sub(q[s],q[root])));
  const mid=arc(p,q,f.chain).at(.5);
  for(const [u,v] of [[root,s],[s,e],[e,w]])near(norm(sub(q[u],q[v])),norm(sub(mid[u],mid[v])));
  for(const {A,B} of f.pairs){
   const check=checkJacobian({...f,A,B},a);
   assert.ok(check.error<1e-7,check.error)
  }
 }
});
test('a rotating shoulder parent is required and helper bones do not duplicate it',()=>{
 const {r}=prepare(),arms=r.limits.filter(l=>!l.isLeg);
 const l=arms[0],i=r.active.indexOf(l.upper);
 const bones=Array.from({length:r.active.length},()=>({label:'',parent:-1,pos:[0,0,0]}));
 bones[i]={label:'左腕',pos:l.a.r,flags:2,parent:bones.length};
 bones.push({label:'左肩C',flags:274,pos:l.a.r,parent:bones.length+1});
 const b={label:'左肩',flags:2,pos:[.06,l.a.r[1],0],parent:-1};
 bones.push(b);
 assert.equal(binding(r,{bones},0).id,bones.length-1);
 for(const changes of [{flags:0},{flags:1026},{label:'右肩'},{pos:l.a.r},{parent:i}]){
  bones[bones.length-1]={...b,...changes};
  assert.equal(binding(r,{bones},0),null)
 }
 assert.equal(prepare({girdle:true,model:fixture(1,1,0,2)}).bind,null)
});
function small(extra=false){
 const points=[[.2,0,0],[.4,0,0],[.6,0,0],[.7,0,0],[-.2,0,0],[0,.1,0],[.48,0,.05],[.48,0,-.07]];
 const A={a:1,b:2,r:.03},B={a:6,b:6,r:.04};
 const dofs=[{name:'shoulder',axis:[0,0,1],pivot:0,moves:[1,2,3],lo:0,hi:0,scale:.2}];
 const frame={points,dofs,chain:[0,1,2],pair:0,pairs:[{id:0,A,B}],A,B};
 const frames=Array(7).fill(frame),locked=solveWindow(frames,opt);
 const bind={ids:[0,4,5],sign:1,lever:[.14,0,0]};
 const meta={capsules:[A,B,{a:7,b:7,r:.04}],pairs:extra?[[0,1],[0,2]]:[[0,1]]};
 return {frames,locked,bind,meta}
}
test('coordinated lift resolves a bound-limited arm and rejects a new collision outside the original pair',()=>{
 for(const extra of [false,true]){
  const {frames,locked,meta,bind}=small(extra);
  assert.equal(locked.status,'unresolved');
  const x=coordinate(frames,locked,meta,bind,opt);
  assert.equal(x.candidate.status,'verified');
  assert.ok(x.displacement>0&&x.displacement<.04);
  assert.equal(x.reason,extra?'new-conflict':'coordinated');
  assert.deepEqual(x.introduced,extra?[1]:[]);
  assert.equal(coordinate(frames,locked,meta,null,opt).reason,'no-clavicle');
  assert.equal(coordinate(frames,x.candidate,meta,bind,opt).reason,'not-needed');
  assert.ok(locked.q.every(row=>row[0]===0))
 }
});
test('PMX control sweep preserves locked baseline, reduces both counts and audits the remaining pairs',()=>{
 let trace;
 const s=run({girdle:true,length:.8,radius:.20},row=>{if(row.type==='girdle')trace=row}).continuous;
 const g=s.girdle;
 assert.equal(g.selected,'girdle');assert.equal(g.status,'unresolved');
 assert.equal(s.window.failedKnots,69);
 assert.ok(g.window.chestFailed<s.window.chestFailed&&g.window.failedKnots<s.window.failedKnots);
 assert.ok(g.window.peak<s.window.peak&&g.after.peak<=g.before.peak);
 assert.ok(g.after.checked>0&&g.after.unknown===0&&!g.introduced.length);
 assert.ok(g.displacement<.05);
 assert.ok(trace.knots.every(({angles:[a,b]})=>a>=-.18&&a<=.30&&b>=-.24&&b<=.30));
 const safe=run({girdle:true,arm:1,seconds:.25}).continuous;
 assert.equal(safe.girdle.reason,'not-needed');assert.equal(safe.motion.cost,0)
});
