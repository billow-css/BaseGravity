'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const dt=1/120;
const recoil=new Function(read('engine/physics/js/rig/math')+'\n'+read('engine/physics/js/rig/bands')+'\nreturn bandReturn')();
function setup(portable=false){
 const api=new Function([kernel(portable),read('engine/formats/pmx/pmx'),read('src/explore/interaction/active-grip'),
  read('runtime/physics/world-data'),read('engine/physics/world/world-map'),read('engine/physics/world/world'),
  'return {parsePMX,rig,createWorldKernel,hybridSurface,sub,unit,dot,add,mul}'].join('\n'))();
 const model=api.parsePMX(fixture(1,1,0,2)),r=api.rig(model);
 return {...api,r,arms:r.limits.filter(t=>!t.isLeg),model}
}
test('natural arc is quiet, elastic return grows progressively and cannot kick a returning joint',()=>{
 const measure=(x,v=0)=>recoil(x,1,{freeRange:.7,compliance:.4},dt,v);
 assert.equal(measure(.7),0);assert.equal(measure(.65,.1),0);
 assert.ok(measure(.9)>2*measure(.8));
 assert.ok(measure(.9,.01)>measure(.9));assert.equal(measure(.9,-.12),0);
 assert.equal(recoil(2,1,{freeRange:1},dt),0);
 assert.ok(measure(2)<=.301)
});
for(const portable of [false,true])test('the same loaded elbow yields in the elastic arc and stops at its cap '+portable,()=>{
 function angle(freeRange,compliance,range=100){
  const {r,arms,add,mul,unit,sub,dot}=setup(portable);
  r.tune({range,freeRange,compliance});r.reset(3);
  const {a,b,c,d,l2,tip,fold}=arms[0];
  c.p=add(b.p,mul(fold,l2));d.p=add(c.p,mul(fold,tip.end.length));
  c.old=c.p.slice();d.old=d.p.slice();r.pose.freeze(a);
  for(let i=0;i<5;i++)r.step(dt,0);
  return Math.acos(dot(unit(sub(b.p,a.p)),unit(sub(c.p,b.p))))
 }
 const stiff=angle(40,0),soft=angle(40,100),natural=angle(100,0);
 assert.ok(stiff>2.48*.4&&stiff+.1<soft&&soft+.02<natural);
 assert.equal(natural,angle(100,100));
 assert.ok(angle(40,100,40)<2.48*.4+.01)
});
test('Liver migrates legacy caps and patches only edited limits on a placed copy',()=>{
 const ui=new Function('$',[read('engine/renderer/webgl/math'),read('src/liver/liver'),read('src/liver/inspector/inspector'),
  'return {liverSettings,liverSyncBands}'].join('\n'))(()=>({min:0,max:100}));
 const {r}=setup(),old={physics:{range:72},chainConfig:{joints:{左臂:{range:45}}}};
 const values=ui.liverSettings(old);
 assert.deepEqual([values.range,values.freeRange,values.compliance],[72,94,60]);
 const profile={physics:{range:81},chainConfig:{joints:{左臂:{range:45,stiffness:7},右腿:{freeRange:35}}}};
 r.tune(profile.physics);r.configureParts(profile.chainConfig.joints);
 const before=r.limitSettings(),snapshot=r.snapshot();
 assert.equal(r.limitSettings(),before);
 ui.liverSyncBands({profile,r},old,{physics:{...values,compliance:83},chainConfig:{joints:{左臂:{freeRange:62}}}});
 assert.deepEqual(profile.chainConfig.joints.左臂,{stiffness:7,freeRange:62});
 assert.deepEqual(profile.physics,{range:81,compliance:83});
 assert.deepEqual(r.limitSettings().slice(6,9),[.81,.62,.83]);
 assert.deepEqual(r.limitSettings().slice(21,24),[.81,.35,.83]);
 assert.deepEqual(before.slice(6,9),[.45,.94,.6]);
 r.restore(snapshot);assert.deepEqual(r.limitSettings(),before);
 r.configureParts({左手指:{freeRange:120,compliance:-50,range:0}});
 assert.deepEqual(r.limitSettings().slice(24,27),[.1,1,0])
});
test('2.0 receives a live one-sided cap with eased motion and leaves the other elbow bent',()=>{
 const {r,model,arms,createWorldKernel,hybridSurface,dot,sub,unit,add,mul}=setup();
 const w=createWorldKernel();r.surface=hybridSurface(model,r,[]);r.surface.reset();
 w.select(2,{actors:[{r,model}]});r.push([0,0,-2.25]);
 const step=drag=>{r.step(dt,9.8,drag);assert.ok(w.using(r),w.reason(r))};
 for(let i=0;i<360;i++)step();
 for(const [i,{a,d,l1,l2,tip}] of arms.entries()){
  const start=d.p.slice(),rot=r.trunk.torso();
  for(let j=0;j<240;j++){
   const target=add(add(a.p,mul(rot[0],i?-l1:l1)),mul(rot[1],l2+tip.end.length));
   target[1]=d.radius;
   step({a:d,target:add(start,mul(sub(target,start),Math.min(1,j/135)))})
  }
 }
 const bend=({a,b,c})=>Math.acos(dot(unit(sub(b.p,a.p)),unit(sub(c.p,b.p))));
 assert.ok(arms.every(t=>bend(t)>1.2));
 r.configureParts({左臂:{range:28,freeRange:50,compliance:60}});
 step();assert.ok(bend(arms[0])>1.2);
 for(let i=0;i<120;i++)step();
 assert.ok(bend(arms[0])<=2.48*.28+.001&&bend(arms[1])>1.2)
});
