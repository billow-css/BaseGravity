'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),{glb}=require('../fixtures/fixtures.cjs');
global.window={};global.self=global;
require('../../runtime/loaders/loaders.js');
const source=[kernel(),read('runtime/physics/world-data'),read('engine/physics/world/world-map'),read('engine/physics/world/world'),
 read('src/explore/interaction/active-grip'),read('src/ui/components/face'),
 'let sim,dirty;return {rig,hybridSurface,createWorldKernel,activeGripResponse,moveFace,faceGrip,set:r=>sim=r}'].join('\n');
const view={rightV:[1,0,0],upV:[0,1,0],forwardV:[0,0,-1],
 project:()=>[0,0,1,1000],move:(x,y,d)=>[x*d/1000,-y*d/1000,0]};
async function setup(version){
 const api=new Function(source)();
 const {model}=await window.readAsset(new File([glb(0,{jointName:x=>x})],'face.glb'));
 model.data[1]=0; // Ground the synthetic triangle for the classic spawn.
 const r=api.rig(model),w=api.createWorldKernel(version==='auto'),live=api.activeGripResponse();
 r.surface=api.hybridSurface(model,r,[]);r.reset(0);r.surface.reset();
 api.set(r);r.drive.enabled=true;
 if(version==='auto'){r.drive.enabled=false;w.bind({r,model})}
 else w.select(version,{actors:[{r,model}]});
 const tick=d=>{
  live.step(r,1/120,9.81,api.faceGrip(d));
  assert.equal(w.using(r),version===2)
 };
 for(let i=0;i<180;i++)tick();
 const handle=x=>({corner:{point:()=>[r.top.p[0]+x,r.top.p[1]-.04,r.top.p[2]+.10],
  set:(a,b)=>{r.surface.jaw.target=Math.min(1,Math.abs(a))}},
  out:[1,0,0],up:[0,-1,0],x:0,y:0,span:32,view});
 return {r,w,api,tick,handle}
}
for(const version of [1,2])test('expression handle retains local control while leading the head '+version,async()=>{
 const {api,r,w,tick,handle}=await setup(version);
 const d=handle(.04),home=r.top.p.slice(),base=r.origin()[0];
 api.moveFace(d,20,0);
 for(let i=0;i<36;i++){r.surface.advance(1/120,true);tick(d)}
 assert.ok(r.surface.jaw.x>.45);
 assert.ok(Math.abs(r.top.p[0]-home[0])<.032);
 if(version===2)assert.equal(w.status(r).steps,0);
 for(let i=0;i<140;i++){
  api.moveFace(d,20+i*4,0);tick(d);
  assert.notEqual(r.drive.phase,'fallen')
 }
 assert.ok(r.top.p[0]>home[0]+.17);
 assert.ok(r.origin()[0]>base+.07);
 if(version===2)assert.ok(w.status(r).steps>0);
 assert.equal(api.faceGrip(null),null);
 for(let i=0;i<240;i++)tick();
 assert.ok(r.skin().every(Number.isFinite));
 if(version===2)assert.equal(r.drive.phase,'stand')
});
test('opposing facial grips cancel, a shared pull leads, zero pressure stays local',async()=>{
 const {r,api,handle}=await setup(2);
 const d=handle(.04);d.second=handle(-.04);
 api.moveFace(d,60,0);api.moveFace(d.second,-60,0);
 const target=()=>r.attachment(api.faceGrip(d)).target;
 assert.ok(Math.abs(target()[0]-r.top.p[0])<1e-8);
 api.moveFace(d.second,60,0);
 assert.ok(Math.abs(target()[0]-r.top.p[0]-.06)<1e-8);
 r.surface.settings.pressure=0;assert.equal(api.faceGrip(d),null)
});
test('passive automatic routing forwards face handles to the shared expression surface',async()=>{
 const {api,r,w,tick,handle}=await setup('auto');
 const d=handle(.04);
 for(let i=0;i<36;i++){
  api.moveFace(d,22,0);r.surface.advance(1/120,true);tick(d)
 }
 assert.ok(r.surface.jaw.x>.45);
 assert.ok(!r.drive.enabled&&!w.using(r));
 assert.ok(r.skin().every(Number.isFinite))
});
