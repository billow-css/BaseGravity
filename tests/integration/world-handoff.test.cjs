'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {actor,dt,createWorldKernel}=require('../fixtures/world-fixture.cjs');
const snapshot=points=>points.map(q=>q.p.slice());
function maxMove(points,previous){
 return Math.max(...points.map((q,i)=>Math.hypot(...q.p.map((x,j)=>x-previous[i][j]))))
}
for(const active of [false,true])test('rejoin in the current pose after prolonged accessory freeze, active='+active,async()=>{
 const a=await actor(1.4,true,true),{r}=a,w=createWorldKernel();
 w.select(2,{actors:[a]});r.drive.enabled=active;
 for(let i=0;i<50;i++)r.step(dt,9.81);
 r.pose.freeze(r.tails.at(-1));
 for(let i=0;i<420;i++)r.step(dt,9.81);
 assert.ok(w.temporary(r)&&!w.using(r));
 r.pose.thaw();
 for(let i=0;i<2;i++)r.step(dt,9.81);
 const body=snapshot(r.body),tail=snapshot(r.tails);
 assert.ok(tail.length>0&&w.temporary(r));
 r.step(dt,9.81);
 assert.ok(w.using(r)&&!w.temporary(r)&&!w.reason(r));
 assert.equal(r.drive.enabled,active);
 assert.ok(maxMove(r.body,body)<.06);
 assert.ok(maxMove(r.tails,tail)<.04);
 for(let i=0;i<30;i++)r.step(dt,9.81);
 assert.ok(r.skin().every(Number.isFinite));
 assert.equal(a.calls,422)
});
test('accessory rotation and paired grabs restart the clear interval only for their actor',async()=>{
 const a=await actor(0,true),b=await actor(2),w=createWorldKernel(),{r}=a;
 w.select(2,{actors:[a,b]});
 const grip=a=>({a,target:a.p.slice()});
 const rotate=grip(r.tails.at(-1));
 r.pose.begin(rotate,{upV:[0,1,0],rightV:[1,0,0]});
 rotate.rotation.yaw=.1;
 r.step(dt,9.81,rotate);assert.ok(w.temporary(r));
 r.step(dt,9.81);
 const arms=r.limits.filter(x=>!x.isLeg);
 r.step(dt,9.81,{...grip(arms[0].d),pair:grip(arms[1].d)});
 for(let i=0;i<2;i++){r.step(dt,9.81);assert.ok(w.temporary(r))}
 r.step(dt,9.81);
 assert.ok(w.using(r)&&w.using(b.r));
 assert.equal(a.calls,5);assert.equal(b.calls,0);
 r.restore(r.snapshot());
 for(let i=0;i<12;i++)r.step(dt,9.81);
 assert.ok(!w.temporary(r)&&!w.using(r)&&w.using(b.r));
 assert.ok(w.retry(a))
});
