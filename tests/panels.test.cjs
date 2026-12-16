const test=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('./kernel.cjs');
const factories=[false,true].map(portable=>new Function(kernel(portable)+';return hybridSurface')());
const dt=1/120;
function jacket(factory,explicit=true,capsuleRadius=.09){
 const data=[],faces=[],points={},root={r:[0,1.2,0],p:[0,1.2,0],radius:capsuleRadius};
 for(const side of [-1,1])for(let y=0;y<=10;y++)for(let x=0;x<=4;x++){
  const i=data.length/16;
  data.push(side*(.012+x*.04),.85+y*.05,.13,0,0,1,0,0,0,0,0,0,1,0,0,0);
  if(x<4&&y<10)faces.push(i,i+1,i+5,i+5,i+1,i+6);
  if(explicit&&y===10)points[i]='fixed';
  if(explicit&&y===9)points[i]='transition'
 }
 const m={start:0,size:faces.length,label:'Jacket',color:[1,1,1,1],tex:-1};
 const model={nv:data.length/16,data:new Float32Array(data),faces:new Uint32Array(faces),mats:[m],
  clothRegions:{0:{role:'free',points}}};
 const body={body:[root],capsules:[{a:root,b:root,r:.09}],skin:()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),limits:[],chains:[],tails:[],active:[],top:{}};
 const s=factory(model,body);
 const hit=s.pick([-.013,.851,.5],[0,0,-1]),g=s.clothGrip(hit);
 assert.equal(g.a,root);
 return {s,g,root}
}
test('unzip: lift one front, keep shoulder and opposite panel still, release under gravity',()=>{
 const {s,g}=jacket(factories[0]);assert.equal(s.backend,'wasm');
 const run=(n,drag)=>{for(let k=0;k<n;k++)s.advance(dt,true,drag);s.display(true)};
 for(let i=1;i<=70;i++){
  g.target=[g.start[0],g.start[1]+.34*i/70,g.start[2]+.15*i/70];run(1,g)
 }
 run(24,g);
 const control=jacket(factories[0]).s;
 for(let i=0;i<94;i++)control.advance(dt,true);control.display(true);
 assert.ok(s.pt(0)[1]>1.14);assert.ok(s.pt(15)[1]>1.06);
 assert.ok(Math.hypot(...s.pt(55).map((x,k)=>x-control.pt(55)[k]))<.02);
 assert.ok(Math.abs(s.pt(50)[1]-1.35)<.00001);
 assert.equal(g.cloth.taut,false);
 run(1);assert.ok(s.pt(0)[1]>1.12);
 run(260);assert.ok(s.pt(0)[1]<.89);
 g.target=[0,1,2];run(25,g);assert.ok(g.cloth.taut);
 assert.ok(g.cloth.lead.target[2]>1);assert.ok(s.pt(0)[2]<.68);
 s.settings.cloth=0;run(1,g);assert.equal(g.cloth.taut,false);
 assert.equal(s.out[2],0);s.reset();assert.equal(s.captureDynamics().panel,null)
});
test('cloth already inside a coarse bind-pose capsule is not expelled by the capsule approximation',()=>{
 for(const factory of factories){
  const {s}=jacket(factory,true,.2);
  const before=Array.from({length:55},(_,i)=>s.pt(i));
  for(let i=0;i<30;i++)s.advance(dt,false);
  s.display(false);
  for(let i=0;i<55;i++)
   assert.ok(Math.hypot(...s.pt(i).map((v,k)=>v-before[i][k]))<.001);
 }
});
test('unpainted top pins, moving capsule contact and native / portable handoff',()=>{
 const a=jacket(factories[0],false),b=jacket(factories[1],false);
 for(const {s,g,root} of [a,b]){
  root.p=[-.012,1.10,.075];
  g.target=[-.012,1.04,.22];
  for(let i=0;i<10;i++)s.advance(dt,true,g);
  s.display(true);
  assert.ok(Math.abs(s.pt(50)[1]-1.35)<.00001);
  for(let j=0;j<110;j++)assert.ok(Math.hypot(...s.pt(j).map((x,k)=>x-root.p[k]))>.0939);
 }
 assert.deepEqual(a.s.out,b.s.out);
 b.s.reset();b.s.applyDynamics(structuredClone(a.s.captureDynamics()));
 for(const {s} of [a,b]){s.advance(dt,true);s.display(true)}
 assert.deepEqual(a.s.out,b.s.out)
});
test('separate garment fronts stay independent until their boundary is explicitly stitched',()=>{
 const observed=new Map();
 for(const factory of factories)for(const sameMat of [false,true])for(const stitched of [false,true]){
  const data=[],faces=[],fixed={};
  for(const side of [-1,1]){
   const start=faces.length,first=data.length/16,seam=[];
   for(let y=0;y<=8;y++)for(let x=0;x<=4;x++){
    const id=data.length/16,px=side<0?-.08+x*.02:x*.02;
    data.push(px,.8+y*.05,.14,0,0,side,0,0,0,0,0,0,1,0,0,0);
    if(x<4&&y<8){const a=id,b=id+1,c=id+5;faces.push(a,b,c,c,b,c+1)}
    if(side<0&&y===8)fixed[id]='fixed';
    if(side<0?x===4:x===0)seam.push(id)
   }
   if(side<0)var leftFirst=first,leftStart=start,leftSize=faces.length-start,leftSeam=seam;
   else var rightFirst=first,rightStart=start,rightSize=faces.length-start,rightSeam=seam
  }
  const mats=sameMat
   ?[{label:'Jacket',start:leftStart,size:leftSize+rightSize,color:[1,1,1,1],tex:-1}]
   :[{label:'Jacket L',start:leftStart,size:leftSize,color:[1,1,1,1],tex:-1},
    {label:'Jacket R',start:rightStart,size:rightSize,color:[1,1,1,1],tex:-1}];
  const model={nv:data.length/16,data:new Float32Array(data),faces:new Uint32Array(faces),mats,
   clothRegions:{0:{role:'free',points:fixed}},clothMerges:stitched?[{regions:[0,1],pairs:leftSeam.map((id,i)=>[id,rightSeam[i]])}]:[]};
  const root={r:[0,1,0],p:[0,1,0],radius:.04},body={body:[root],capsules:[{a:root,b:root,r:.04}],skin:()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),limits:[],chains:[],tails:[],active:[],top:{}};
  const s=factory(model,body),hit=s.pick([-.07,.81,.5],[0,0,-1]),g=s.clothGrip(hit);
  assert.ok(g?.cloth?.panel);
  for(let i=0;i<60;i++){g.target=[-.2,1.08,.26];s.advance(dt,false,g)}
  s.display(false);
  observed.set(`${factory===factories[0]}:${sameMat}:${stitched}`,Array.from({length:45},(_,i)=>s.pt(rightFirst+i)));
 }
 for(const factory of [true,false])for(const sameMat of [false,true]){
  const separate=observed.get(`${factory}:${sameMat}:false`),joined=observed.get(`${factory}:${sameMat}:true`);
  assert.ok(Math.max(...separate.map((p,i)=>Math.hypot(...p.map((v,k)=>v-joined[i][k]))))>.01)
 }
});
