const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const engines=[false,true].map(p=>new Function(kernel(p)+';return {rig,hybridSurface}')());
const tail=require('../fixtures/tail-fixture.cjs');
for(const engine of engines){
 test('tail skin compresses locally and recovers without moving its skeleton',async()=>{
  const {r,s,tip,model}=await tail(.06,engine);
  const v=model.nv-12,base=s.pt(v)[0],far=s.pt(v-60)[0];
  const hit=s.pick([.5,tip.p[1]+.003,tip.p[2]+.012],[-1,0,0]);
  Object.assign(s.settings,{pressure:1,radius:.07,stiffness:160});s.start(hit);
  for(let j=0;j<60;j++)s.advance(1/120,false);
  s.display(false);const depth=base-s.pt(v)[0];
  assert.ok(depth>.001,`compression ${depth}`);assert.ok(Math.abs(s.pt(v-60)[0]-far)<.001);
  s.end();for(let j=0;j<240;j++)s.advance(1/120,false);
  s.display(false);assert.ok(Math.abs(base-s.pt(v)[0])<.001)
 });
 test('skinned tail uses the original solver step after surface creation',async()=>{
  let original;
  const {r,tip}=await tail(.06,{...engine,rig:model=>{const r=engine.rig(model);original=r.step;return r}});
  assert.equal(r.step,original);
  for(let i=0;i<60;i++)r.step(1/120,0,{a:tip,target:[1,.83,-1]});
  assert.ok(tip.p[0]>.1);assert.ok(Math.abs(r.origin()[0])<.01)
 })
}
