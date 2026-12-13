const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {Worker:Thread}=require('node:worker_threads');
const {glb}=require('./fixtures.cjs');
global.window={};global.self=global;
require('../desktop/loaders.js');
const source=['hybrid/rig','hybrid/surface','hybrid/player','desktop/physics-data','desktop/physics','desktop/parallel','desktop/scene']
 .map(f=>fs.readFileSync(__dirname+'/../'+f+'.js','utf8')).join('\n');
class Worker{
 constructor(url){
  this.thread=new Thread(`const {parentPort}=require('node:worker_threads');
   global.self={postMessage:(value,list)=>parentPort.postMessage(value,list)};
   ${url}
   parentPort.on('message',data=>self.onmessage({data}))`,{eval:true});
  this.thread.on('message',data=>this.onmessage({data}));
  this.thread.on('error',e=>this.onerror({message:e.stack,preventDefault(){}}))
 }
 postMessage(d){this.thread.postMessage(d)}
 terminate(){this.thread.terminate()}
}
const {rig,hybridSurface,createRigPool,contactPlanes,collisionMesh,makeCarry}=new Function('Worker','Blob','URL',source+
 ';return {rig,hybridSurface,createRigPool,contactPlanes,collisionMesh,makeCarry}')(Worker,class{constructor([src]){this.src=src}},
 {createObjectURL:b=>b.src,revokeObjectURL(){}});
const js=new Function(['hybrid/rig','desktop/scene'].map(f=>fs.readFileSync(__dirname+'/../'+f+'.js','utf8')).join('\n')+';return {rig,collisionMesh,contactPlanes}')();
async function actor(factory=rig){
 const {model}=await window.readAsset(new File([glb(1)],'a.vrm'));
 const r=factory(model);r.surface=hybridSurface(model,r);
 const samples=r.capsules.map(({a,b,r})=>({a,b,t:.5,radius:r}));
 return {model,r,samples,peers:[],lo:[-4,-4,-4],hi:[4,4,4]}
}
test('parallel rig matches serial substeps with changing mesh snapshots and platform',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const [a,b,peer]=await Promise.all([actor(),actor(js.rig),actor()]);
 const platform={low:[-.3,0,-.3],high:[.3,.14,.3]};
 assert.equal(a.r.backend,'wasm');assert.equal(b.r.backend,'js');
 a.peers=[peer];b.peers=[{...peer,query:js.collisionMesh(peer.model,peer.r.surface)}];
 for(const {r} of [a,b]){r.reset(1.5);r.push([.1,.2,-.1]);r.tune({range:80,friction:70})}
 for(let i=0;i<40;i++){
  peer.r.surface.sync();peer.r.surface.display(true);
  const batch=pool.start([a,peer],peer.r,[],platform,3,9.8);
  for(let k=0;k<3;k++){b.r.surface.advance(1/120,true);b.r.step(1/120,9.8,null,null,null,null,null,()=>contactPlanes(b,platform,[]))}
  b.r.surface.sync();b.r.surface.floorContacts(3/120);b.r.surface.display(true);
  await batch.done;
  assert.equal(pool.completed,i+1);
  assert.deepEqual(a.r.snapshot(),b.r.snapshot());
  assert.deepEqual(a.r.skin(),b.r.skin());
  assert.deepEqual(a.r.surface.base,b.r.surface.base);assert.deepEqual(a.r.surface.out,b.r.surface.out)
 }
 const batch=pool.start([a,peer],peer.r,[],null,4,9.8);
 pool.invalidate(a.r);a.r.reset(4);
 const state=a.r.snapshot();
 await batch.done;assert.deepEqual(a.r.snapshot(),state);
 a.r.pose.freeze(a.r.top);
 assert.equal(pool.start([a,peer],peer.r,[],null,1,9.8),null)
});
const jsSurface=new Function(['hybrid/rig','hybrid/surface'].map(f=>fs.readFileSync(__dirname+'/../'+f+'.js','utf8')).join('\n')+';return hybridSurface')();
async function dressed(n=6,surface=hybridSurface,factory=surface===jsSurface?js.rig:rig){
 const {model}=await window.readAsset(new File([glb(1)],'shirt.vrm'));
 const data=Array.from(model.data),faces=Array.from(model.faces);
 const bone=model.bones.findIndex(b=>b.label==='chest');
 for(const [i,label] of ['Skin','Inner','Sleeve'].entries()){
  const start=faces.length;
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
   const j=data.length/16;
   data.push(.3*(x/n-.5),1.08+y*.3/n,.1+i*.01,0,0,1,0,0,bone,0,0,0,1,0,0,0);
   if(x<n&&y<n)faces.push(j,j+1,j+n+1,j+n+1,j+1,j+n+2)
  }
  model.mats.push({label,start,size:faces.length-start,color:[1,1,1,1],tex:-1})
 }
 Object.assign(model,{data:new Float32Array(data),faces:new Uint32Array(faces),nv:data.length/16});
 const r=factory(model);r.reset(1.3);
 const s=r.surface=surface(model,r);
 assert.ok(s.clothCount>0);
 const h=s.pick([0,1.43,2],[0,0,-1]);assert.equal(h.m.label,'Sleeve');
 s.start(h);for(let i=0;i<12;i++)s.advance(1/120,false);
 s.end();s.display(true);s.jaw.target=.8;
 return {model,r,samples:[],peers:[]}
}
test('worker cloth, released pressure, morphs, skinning and picking survive handoff',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const [a,b]=await Promise.all([dressed(),dressed(6,jsSurface)]);
 const x=a.r.surface,y=b.r.surface;
 assert.equal(x.backend,"wasm");assert.equal(y.backend,"js");
 for(let i=0;i<24;i++){
  if(i===8){a.model.mats.at(-1).hidden=b.model.mats.at(-1).hidden=true}
  if(i===14){x.settings.cloth=y.settings.cloth=.35}
  const batch=i===11?null:pool.start([a,b],b.r,[],null,2,9.8);
  for(const r of batch?[b.r]:[a.r,b.r]){
   const s=r.surface;
   for(let k=0;k<2;k++){s.advance(1/120,true);r.step(1/120,9.8)}
   s.sync();s.floorContacts(2/120);s.display(true)
  }
  if(batch){await batch.done;assert.ok(batch.ready.has(a.r));assert.equal(a.workerBackend,"wasm")}
  assert.deepEqual(x.base,y.base);assert.deepEqual(x.out,y.out);
  assert.deepEqual(x.captureDynamics(),y.captureDynamics());
  assert.deepEqual(x.pick([0,1.43,2],[0,0,-1])?.p,y.pick([0,1.43,2],[0,0,-1])?.p);
  assert.deepEqual(a.r.snapshot(),b.r.snapshot())
 }
});
if(process.env.PMX_BENCH==='1')test('four dressed actors, two fixed substeps per frame',async t=>{
 const baseline=new Function('Worker','Blob','URL',source+
  ';createRigKernel=createBVHKernel=createSurfaceKernel=undefined;return createRigPool')(Worker,class{constructor([src]){this.src=src}},
  {createObjectURL:b=>b.src,revokeObjectURL(){}});
 const previous=new Function('Worker','Blob','URL',source+
  ';createRigKernel=function createRigKernel(){return null};createBVHKernel=function createBVHKernel(){return null};return createRigPool')(Worker,class{constructor([src]){this.src=src}},
  {createObjectURL:b=>b.src,revokeObjectURL(){}});
 async function setup(factory,surface,solver){
  const pool=factory();t.after(()=>pool.clear());
  const actors=await Promise.all(Array.from({length:4},()=>dressed(90,surface,solver)));
  return async frames=>{
   const start=performance.now();
   for(let j=0;j<frames;j++){
    const r=actors[0].r,s=r.surface;
    const batch=pool.start(actors,r,[],null,2,9.8);
    for(let i=0;i<2;i++){s.advance(1/120,true);r.step(1/120,9.8)}
    s.sync();s.floorContacts(2/120);s.display(true);
    await batch.done;
    assert.equal(batch.ready.size,3)
   }
   const elapsed=performance.now()-start;
   for(const a of actors.slice(1))assert.equal(a.workerBackend,actors[0].r.surface.backend);
   return elapsed/frames
  }
 }
 const runJS=await setup(baseline,jsSurface),prior=await setup(previous,hybridSurface,js.rig),wasm=await setup(createRigPool,hybridSurface);
 await runJS(35);await prior(35);await wasm(35);
 for(let i=0;i<3;i++){
  const a=await runJS(50),old=await prior(50),b=await wasm(50);
  console.log('ms/frame JS',a.toFixed(2),'surface-only',old.toFixed(2),'WASM',b.toFixed(2))
 }
});
test('12 native rounds match JS through suspension, release, drag and impact',async()=>{
 const [a,b]=await Promise.all([actor(),actor(js.rig)]);
 for(let i=0;i<260;i++){
  for(const {r} of [a,b]){
   const wrist=r.limits[0].c;
   if(!i){r.reset(1.7);r.pose.freeze(wrist);r.push([.7,0,.25])}
   if(i===50)r.pose.thaw();
   if(i===95)r.tune({range:40,friction:80,stiffness:70});
   const drag=i>=100&&i<150?{a:wrist,target:[.6,1.6,.1]}:null;
   r.step(1/120,9.8,drag,null,null,i>150?[0,.3,.5]:null)
  }
  assert.deepEqual(a.r.snapshot(),b.r.snapshot(),'substep '+i)
 }
});
test('native BVH matches JS nearest points, animated refits, hidden faces and misses',async()=>{
 const {model,r}=await dressed(16),s=r.surface;
 model.mats[2].hidden=true;
 const native=collisionMesh(model,s),reference=js.collisionMesh(model,s);
 assert.equal(native.backend,'wasm');assert.equal(reference.backend,'js');
 let hits=0;
 for(let j=0;j<8;j++){
  s.out[2+j*4]+=j*.001;
  s.advance(1/120,true);s.display(true);
  for(let i=0;i<100;i++){
   const p=[.23*Math.cos(i),1.45+.2*Math.sin(i+j),.12+.12*Math.sin(i*2)];
   const result=native(p,.09);
   if(result)hits++;
   assert.deepEqual(result,reference(p,.09))
  }
 }
 assert.ok(hits>0&&hits<800)
});
if(process.env.PMX_BENCH==='1')test('BVH refit plus 64 closest-point queries',async()=>{
 const {r,model}=await dressed(90),s=r.surface;
 const snapshot={base:s.base,out:s.out,outputVersion:0};const a=js.collisionMesh(model,snapshot),b=collisionMesh(model,snapshot);
 const points=Array.from({length:64},(_,i)=>[.17*Math.cos(i),1.43+.12*Math.sin(i),.15]);
 function run(fn,n){
  const t=performance.now();
  for(let j=0;j<n;j++){
   snapshot.outputVersion++;
   for(const p of points)fn(p,.09)
  }
  return (performance.now()-t)/n
 }
 run(a,15);run(b,15);
 for(let j=0;j<3;j++)console.log('BVH ms JS',run(a,50).toFixed(2),'WASM',run(b,50).toFixed(2))
});
function spineAngle(r){
 const lo=r.trunk.hips(),hi=r.trunk.torso();
 const trace=lo.reduce((n,v,i)=>n+v.reduce((sum,x,j)=>sum+x*hi[i][j],0),0);
 return Math.acos(Math.min(1,Math.max(-1,(trace-1)/2)))*180/Math.PI
}
test('thorax and pelvis share one pivot with independent collision, skinning and locks',async()=>{
 const a=await actor(),b=await actor(js.rig);
 const {r,model}=a,{waist,lower,upper}=r.trunk;
 const index=name=>model.bones.findIndex(x=>x.label===name);
 assert.equal(r.active[index('hips')].b,r.trunk.pelvis);
 assert.equal(r.active[index('chest')].b,upper.at(-1));
 for(const [group,points] of [['thorax',upper],['pelvis',lower]]){
  const caps=r.capsules.filter(c=>c.group===group);
  assert.ok(caps.some(c=>c.a===waist||c.b===waist));
  for(const c of caps)for(const q of [c.a,c.b])assert.ok(q===waist||points.includes(q))
 }
 for(const link of r.links.filter(l=>l.k===1)){
  assert.ok(!([link.a,link.b].some(q=>lower.includes(q))&&[link.a,link.b].some(q=>upper.includes(q))))
 }
 for(const [lock,delta,minimum,maximum] of [
  ['pelvis',[0,-.22,.36],35,63],['pelvis',[0,-.12,-.4],15,34],
  ['pelvis',[.3,-.22,0],15,50],['chest',[0,.15,.24],20,64]
 ]){
  const rigs=[a.r,b.r];
  const drags=rigs.map(x=>{
   x.reset(2);x.pose.freeze(x.trunk[lock]);
   const q=x.trunk[lock==='chest'?'pelvis':'chest'];
   assert.ok(!x.pose.fixed.has(q));
   return {a:q,target:q.p.map((v,i)=>v+delta[i])}
  });
  for(let i=0;i<85;i++)for(let j=0;j<2;j++)rigs[j].step(1/120,0,drags[j]);
  assert.deepEqual(r.snapshot(),b.r.snapshot());
  const angle=spineAngle(r);
  assert.ok(angle>minimum&&angle<maximum,lock+' bend '+angle);
  for(const [q,p] of r.pose.fixed)assert.deepEqual(q.p,p);
  const m=r.skin();
  const joint=bone=>[0,1,2].map(i=>{
   const j=index(bone)*16+i;
   return m[j]*waist.r[0]+m[j+4]*waist.r[1]+m[j+8]*waist.r[2]+m[j+12]
  });
  for(const name of ['hips','chest'])joint(name).forEach((v,i)=>assert.ok(Math.abs(v-waist.p[i])<1e-5))
 }
});
test('partial geometry, landing and four carry styles keep the waist connected',async()=>{
 const {r}=await actor();
 for(const t of r.limits.filter(t=>t.isLeg))assert.ok(t.tip.end.length<.25);
 for(const style of [null,'cradle','upright','lying','prone']){
  r.reset(2);r.surface.reset();
  const carry=style?makeCarry(r,style):null;
  if(carry)carry.attach();else r.push([.3,0,.8]);
  for(let i=0;i<480;i++){
   carry?.step(1/120,[0,1.62,1.2],[1,0,0],1.45);
   r.step(1/120,9.8,null,null,carry);
   r.surface.sync();r.surface.floorContacts(1/120);r.surface.display(true);
   assert.ok(spineAngle(r)<70,style+' at '+i);
   for(const {a,b,k,l} of r.links)if(k===1){
    const length=Math.hypot(...a.p.map((x,j)=>x-b.p[j]));
    assert.ok(Math.abs(length-l)<.025,style+' link '+a.label+' '+b.label)
   }
  }
  if(!style)for(const q of r.body)assert.ok(Math.hypot(...q.p.map((x,i)=>x-q.old[i]))<.003)
 }
});
