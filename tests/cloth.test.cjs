const test=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('./kernel.cjs'),{glb}=require('./fixtures.cjs');
global.window={};global.self=global;require('../desktop/loaders.js');
const dt=1/120;
const brush=new Function(read('desktop/liver/cloth')+';return clothBrushVertices')();
test('cloth brush stays on the connected panel even with overlapping layers',()=>{
 const data=new Float32Array(96),m={start:0,size:6};
 const hit={m,ids:[0,1,2],w:[.6,.2,.2]};
 const ids=brush({data,faces:[0,1,2,3,4,5]},hit,.03,new WeakMap());
 assert.deepEqual(ids,[0,1,2])
});
for(const portable of [false,true]){
 const {rig,hybridSurface,activeGripResponse}=new Function(kernel(portable)+'\n'+read('hybrid/active-grip')+';return {rig,hybridSurface,activeGripResponse}')();
 test('numbered material: fixed seam, loose pull, taut wrist and release '+portable,()=>{
  const data=[],faces=[],root={r:[0,1,0],p:[0,1,0],radius:.065};
  const points={};
  for(let y=0;y<7;y++)for(let x=0;x<9;x++){
   const i=data.length/16;
   data.push((x-4)*.02,1+(y-3)*.02,.1,0,0,1,0,0,0,0,0,0,1,0,0,0);
   if(x<8&&y<6)faces.push(i,i+1,i+9,i+9,i+1,i+10);
   if(!x)points[i]='fixed';
   if(x>=3&&x<7)points[i]='grab'
  }
  const m={start:0,size:faces.length,label:'mat01',color:[1,1,1,1],tex:-1};
  const model={nv:data.length/16,data:new Float32Array(data),faces:new Uint32Array(faces),mats:[m],
   clothRegions:JSON.parse(JSON.stringify({0:{role:'collision',slack:24,points}}))};
  const body={body:[root],capsules:[{a:root,b:root,r:.065}],skin:()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),limits:[],chains:[],tails:[],active:[],top:{}};
  const s=hybridSurface(model,body),pick=x=>s.pick([x,1,.5],[0,0,-1]);
  assert.equal(s.clothRole(pick(-.078)),'fixed');
  assert.ok(s.clothGrip(pick(-.078)).blocked);
  assert.equal(s.clothRole(pick(.076)),'collision');
  assert.ok(s.clothGrip(pick(.076)).blocked);
  const g=s.clothGrip(pick(0));assert.equal(g.a,root);
  g.target=[.024,1,0];
  for(let i=0;i<10;i++)s.advance(dt,false,g);
  s.display(false);assert.ok(s.out[31*4]>.017&&s.out[31*4]<.025);
  assert.equal(g.cloth.taut,false);
  s.reset();
  g.target=[0,1,.016];
  for(let i=0;i<40;i++)s.advance(dt,false,g);
  s.display(false);
  assert.equal(g.cloth.taut,false);assert.ok(s.out[31*4+2]>.012);
  assert.equal(s.out[27*4+2],0);
  assert.ok(Math.abs(pick(0).p[2]-s.pt(31)[2])<.0001);
  g.target=[0,1,.2];s.advance(dt,false,g);assert.equal(g.cloth.taut,false);
  for(let i=0;i<30;i++)s.advance(dt,false,g);
  s.display(false);assert.ok(g.cloth.taut);
  assert.ok(g.cloth.lead.target[2]>.14&&g.cloth.lead.target[2]<.18);
  assert.ok(s.out[31*4+2]<=.029);
  for(let i=0;i<150;i++)s.advance(dt,false);
  s.display(false);assert.ok(Math.abs(s.out[31*4+2])<.0001);
  s.reset();assert.equal(s.out[31*4+2],0)
 });
 test('cuff pull leaves the wrist free until taut, then triggers active follow '+portable,async()=>{
  const {model}=await window.readAsset(new File([glb(1)],'cloth.vrm'));model.data[1]=0;
  const r=rig(model);r.drive.enabled=true;
  for(let i=0;i<240;i++)r.step(dt,9.8);
  const arm=r.limits.find(l=>!l.isLeg),w=arm.c,start=w.p.slice(),saved=r.snapshot();
  const m={label:'panel',start:0,size:3,tex:-1,color:[1,1,1,1]};
  const data=new Float32Array(48);
  for(let i=0;i<3;i++){data.set(w.r,i*16);data[16*i+i%2]+=(i-1)*.03;data[i*16+5]=1;data[i*16+12]=1}
  const mesh={nv:3,mats:[m],data,faces:new Uint32Array([0,1,2])};
  const hit={ids:[0,1,2],w:[.3,.4,.3],m,d:1};
  assert.equal(hybridSurface(mesh,r).clothGrip(hit),null);
  m.label='Sleeve';
  const automatic=hybridSurface(mesh,r),auto=automatic.clothGrip(hit);
  assert.equal(auto.a,w);
  auto.target=[start[0],start[1],start[2]+.045];
  for(let i=0;i<16;i++)automatic.advance(dt,false,auto);
  automatic.display(false);assert.equal(auto.cloth.taut,false);
  assert.ok(automatic.out[2]>.033);
  automatic.advance(dt,false);automatic.display(false);
  assert.ok(automatic.out[2]>.029);
  for(let i=0;i<160;i++)automatic.advance(dt,false);
  automatic.display(false);assert.ok(Math.abs(automatic.out[2])<.0001);
  assert.ok(hybridSurface({...mesh,clothRegions:{0:{role:'fixed'}}},r).clothGrip(hit).blocked);
  const s=hybridSurface({...mesh,clothRegions:{0:{role:'grab'}}},r);
  const g=s.clothGrip({ids:[0,1,2],w:[.3,.4,.3],m,d:1}),control=activeGripResponse();
  assert.equal(g.a,w);
  g.target=[start[0],start[1],start[2]+.015];
  s.advance(dt,false,g);control.step(r,dt,9.8,g);
  const loose=w.p.slice();
  r.restore(structuredClone(saved));r.step(dt,9.8);assert.deepEqual(w.p,loose);
  r.restore(structuredClone(saved));control.step(r,dt,9.8,{a:w,target:g.target});assert.notDeepEqual(w.p,loose);
  r.restore(structuredClone(saved));control.reset();
  let followed=false;
  for(let i=0;i<300;i++){
   g.target=[start[0],start[1],start[2]+Math.min(i*.004,1)];
   s.advance(dt,false,g);control.step(r,dt,9.8,g);
   if(r.drive.phase==='follow')followed=true
  }
  assert.ok(followed);assert.ok(r.origin()[2]>.35)
 })
}
