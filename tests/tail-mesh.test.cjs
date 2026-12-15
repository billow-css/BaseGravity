const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('./kernel.cjs');
global.window={};global.self=global;require('../desktop/loaders.js');
const engines=[false,true].map(p=>new Function(kernel(p)+';return {rig,hybridSurface,contactPlanes,collisionMesh}')());
const tail=require('./tail-fixture.cjs');
for(const engine of engines){
 test('tail mesh radius controls contact and hidden parts stop sampling',async()=>{
  const results=[];
  for(const width of [.016,.09]){
   const {r,mat,tip}=await tail(width,engine),samples=r.tailMesh.samples;
   assert.ok(Math.abs(samples.at(-1).radius-width*r.scale)<1e-5);
   const actor={r,peers:[],samples},platform={low:[-.2,.5,-1],high:[.2,.8,-.3]};
   const env=()=>engine.contactPlanes(actor,platform,[]);
   for(let i=0;i<24;i++)r.step(1/120,0,null,null,null,null,null,env);
   results.push(tip.p[1]);mat.hidden=true;r.tailMesh.refresh();assert.equal(samples.length,0)
  }
  assert.ok(results[1]>results[0]+.03,JSON.stringify(results))
 });
 test('tail samples contact a triangle mesh prop at the fitted radius',async()=>{
  const base=new Float32Array([-.3,.8,-1,.3,.8,-1,.3,.8,-.3,-.3,.8,-.3]);
  const query=engine.collisionMesh({faces:new Uint32Array([0,2,1,0,3,2]),mats:[{start:0,size:6,color:[1,1,1,1]}]},{base,out:new Float32Array(16),outputVersion:1});
  const prop={lo:[-.3,.8,-1],hi:[.3,.8,-.3],query};
  const heights=[];
  for(const width of [.016,.09]){
   const {r,tip}=await tail(width,engine),actor={r,peers:[],samples:r.tailMesh.samples};
   const env=()=>engine.contactPlanes(actor,null,[prop]);
   for(let j=0;j<24;j++)r.step(1/120,0,null,null,null,null,null,env);
   heights.push(tip.p[1])
  }
  assert.ok(heights[1]>heights[0]+.03,JSON.stringify(heights))
 });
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
 test('tail surface grip transmits tension to pelvis then releases',async()=>{
  const {r,s,tip}=await tail(.06,engine);
  const hit=s.pick([.5,tip.p[1]+.003,tip.p[2]+.012],[-1,0,0]);
  assert.ok(hit);assert.equal(r.tailMesh.pick(hit),tip);
  const contact=s.start(hit),grip={a:tip,target:tip.p.slice()};
  s.bindGrab(grip,contact,grip.target);grip.target=[1,.83,-1];
  for(let i=0;i<100;i++){s.advance(1/120,true);r.step(1/120,0,grip);s.sync();s.display(true)}
  assert.ok(r.origin()[0]>.02,JSON.stringify(r.origin()));assert.ok(tip.p[0]>.2);
  s.end();for(let i=0;i<120;i++){s.advance(1/120,true);r.step(1/120,0);s.sync();s.display(true)}
  assert.ok(r.P.every(n=>n.p.every(Number.isFinite)));assert.ok(s.out.every(Number.isFinite));assert.ok(!s.hook)
 })
}
