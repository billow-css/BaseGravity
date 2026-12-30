const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {Worker:Thread}=require('node:worker_threads');
const {glb}=require('../fixtures/fixtures.cjs');
global.window={};global.self=global;
require('../../runtime/loaders/loaders.js');
const {kernel,read}=require('../fixtures/kernel.cjs');
const source=kernel()+'\n'+read('src/app/parallel')+'\n'+read('src/scene/scene');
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
const portable=new Function(kernel(true)+';return {rig,hybridSurface,collisionMesh,contactPlanes}')();
async function actor(factory=rig){
 const {model}=await window.readAsset(new File([glb(1)],'a.vrm'));
 const r=factory(model);r.surface=hybridSurface(model,r);
 const samples=r.capsules.map(({a,b,r})=>({a,b,t:.5,radius:r}));
 return {model,r,samples,peers:[],lo:[-4,-4,-4],hi:[4,4,4]}
}
test('parallel rig matches serial substeps with changing mesh snapshots and platform',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const [a,b,peer]=await Promise.all([actor(),actor(portable.rig),actor()]);
 const platform={low:[-.3,0,-.3],high:[.3,.14,.3]};
 assert.equal(a.r.backend,'wasm');assert.equal(b.r.backend,'portable');
 a.peers=[peer];b.peers=[{...peer,query:portable.collisionMesh(peer.model,peer.r.surface)}];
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
const portableSurface=portable.hybridSurface;
async function dressed(n=6,surface=hybridSurface,factory=surface===portableSurface?portable.rig:rig){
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
test('skinned tail matches serial simulation after worker handoff',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const tail=require('../fixtures/tail-fixture.cjs');
 const [a,b]=await Promise.all([tail(.09,{rig,hybridSurface}),tail(.09,{rig,hybridSurface})]);
 const platform={low:[-.2,.5,-1],high:[.2,.8,-.3]};
 for(const actor of [a,b])Object.assign(actor,{samples:actor.r.capsules.map(({a,b,r})=>({a,b,t:.5,radius:r})),peers:[]});
 for(let i=0;i<4;i++){
  const batch=pool.start([a,b],b.r,[],platform,2,0);
  const s=b.s;s.settings.g=0;
  for(let j=0;j<2;j++){s.advance(1/120,true);b.r.step(1/120,0,null,null,null,null,null,()=>contactPlanes(b,platform,[]))}
  s.sync();s.floorContacts(2/120);s.display(true);
  await batch.done;assert.ok(batch.ready.has(a.r));
  assert.ok(a.tip.p.every((value,i)=>Math.abs(value-b.tip.p[i])<2e-6));
 }
});
test('worker cloth, released pressure, morphs, skinning and picking survive handoff',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const [a,b]=await Promise.all([dressed(),dressed(6,portableSurface)]);
 const x=a.r.surface,y=b.r.surface;
 assert.equal(x.backend,"wasm");assert.equal(y.backend,"portable");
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
 const baseline=new Function('Worker','Blob','URL',kernel(true)+'\n'+read('src/app/parallel')+
  ';return createRigPool')(Worker,class{constructor([src]){this.src=src}},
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
 const runPortable=await setup(baseline,portableSurface),wasm=await setup(createRigPool,hybridSurface);
 await runPortable(35);await wasm(35);
 for(let i=0;i<3;i++){
  const a=await runPortable(50),b=await wasm(50);
  console.log('ms/frame portable WASM',a.toFixed(2),'WASM',b.toFixed(2))
 }
});
test('12 native rounds match portable WASM through suspension, release, drag and impact',async()=>{
 const [a,b]=await Promise.all([actor(),actor(portable.rig)]);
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
test('native BVH matches portable WASM nearest points, animated refits, hidden faces and misses',async()=>{
 const {model,r}=await dressed(16),s=r.surface;
 model.mats[2].hidden=true;
 const native=collisionMesh(model,s),reference=portable.collisionMesh(model,s);
 assert.equal(native.backend,'wasm');assert.equal(reference.backend,'portable');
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
 const snapshot={base:s.base,out:s.out,outputVersion:0};const a=portable.collisionMesh(model,snapshot),b=collisionMesh(model,snapshot);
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
 for(let j=0;j<3;j++)console.log('BVH ms portable WASM',run(a,50).toFixed(2),'WASM',run(b,50).toFixed(2))
});
function spineAngle(r){
 const lo=r.trunk.hips(),hi=r.trunk.torso();
 const trace=lo.reduce((n,v,i)=>n+v.reduce((sum,x,j)=>sum+x*hi[i][j],0),0);
 return Math.acos(Math.min(1,Math.max(-1,(trace-1)/2)))*180/Math.PI
}
test('thorax and pelvis share one pivot with independent collision, skinning and locks',async()=>{
 const a=await actor(),b=await actor(portable.rig);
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
test('head contact deforms the surface without adding a skeletal impulse',async()=>{
 const {r,model}=await dressed();
 const baseline=(await dressed()).r;
 const s=r.surface;
 s.reset();
 const h=s.pick([0,s.pt(0)[1]+.06,1],[0,0,-1]);
 assert.ok(s.petTarget(h));
 assert.equal(s.petTarget(s.pick([0,1.43,2],[0,0,-1])),false);
 const neck=model.bones.findIndex(b=>b.label==='neck');
 const ids=h.ids.map(i=>i*16+8);
 for(const i of ids)model.data[i]=neck;
 assert.equal(s.petTarget(h),false);
 for(const i of ids)model.data[i]=model.bones.findIndex(b=>b.label==='head');
 const c=s.start(h);c.pet=true;c.pressureScale=.18;
 s.slide({...h,p:h.p.map((v,i)=>i?v:v+.015)});
 for(let i=0;i<12;i++){s.advance(1/120,true);baseline.surface.advance(1/120,true)}
 assert.ok(s.compression>0);
 assert.deepEqual(r.body.map(q=>q.old),baseline.body.map(q=>q.old));
});
test('waist stays within combined limits under sustained rotation and conflicting pins',async()=>{
 const {joints:J}=require('../../engine/animation/motion/calibration.cjs');
 const rigs=[(await actor()).r,(await actor(portable.rig)).r];
 for(const [locks,part,spin] of [
  [['head'],'pelvis','pitch'],[['hip','shoulder'],'chest','yaw'],
  [['head','hip'],'chest','pitch'],[['chest'],'pelvis','yaw'],[[],'chest','yaw']
 ]){
  const drags=rigs.map(r=>{
   r.tune({range:40});r.reset(4);
   const {lower,upper}=r.trunk;
   for(const key of locks)r.pose.freeze({head:r.top,hip:lower[0],shoulder:upper[0],chest:r.trunk.chest}[key]);
   const d={a:r.trunk[part]};
   r.pose.begin(d,{upV:[0,1,0],rightV:[1,0,0]});return d
  });
  for(let i=0;i<300;i++){
   for(const [j,r] of rigs.entries()){
    const d=drags[j];
    d.rotation[spin]+=.055;
    d.target=[.7*Math.cos(i*.04),3.75+.4*Math.sin(i*.04),.45*Math.sin(i*.04)];
    r.step(1/120,0,d);
    for(const [q,p] of r.pose.fixed)assert.deepEqual(q.p,p)
   }
   const r=rigs[0],lo=r.trunk.hips(),hi=r.trunk.torso();
   const at=(i,j)=>lo[i].reduce((s,x,k)=>s+x*hi[j][k],0);
   const x=at(2,1)-at(1,2),y=at(0,2)-at(2,0),z=at(1,0)-at(0,1);
   const angle=spineAngle(r)*Math.PI/180;
   const ratio=angle*Math.hypot(x/J.spine[x>0?1:0],y/J.turn[1],z/J.lean[1])/(Math.hypot(x,y,z)||1);
   assert.ok(angle<J.spine[1]*.402&&ratio<.402,locks+' '+i+' '+ratio);
   for(const [q,basis,sign] of [[r.trunk.pelvis,lo,-1],[r.trunk.chest,hi,1]]){
    const depth=q.p.reduce((a,x,j)=>a+(x-r.trunk.waist.p[j])*basis[2][j],0);
    assert.ok(depth*sign>0)
   }
  }
  assert.deepEqual(rigs[0].snapshot(),rigs[1].snapshot())
 }
});
test('offline worker and page embed the exact release WASM binary',()=>{
 for(const name of ['physics','solver']){
  const bytes=fs.readFileSync(__dirname+'/../../runtime/physics/'+name+'.wasm');
  const embedded=new Function(read('runtime/physics/physics-data')+';return '+name+'Bytes')();
  assert.deepEqual(Buffer.from(embedded,'base64'),bytes);
  const mod=new WebAssembly.Module(bytes);
  for(const key of ['name','linking','sourceMappingURL','.debug_info','.debug_line','reloc.CODE']){
   assert.equal(WebAssembly.Module.customSections(mod,key).length,0)
  }
 }
});
test('PMX custom facial handles and active weight survive worker handoff and removal',async t=>{
 const pool=createRigPool();t.after(()=>pool.clear());
 const fixture=require('../fixtures/pmx-fixture.cjs');
 const parse=new Function(read('engine/formats/pmx/pmx')+';return parsePMX')();
 const model=parse(fixture(1,1,0,2,[['cheekSquintLeft',4,1,2,[0,.02,0]]]),true);
 const r=rig(model),s=r.surface=hybridSurface(model,r,[]);
 const a={model,r,samples:[],peers:[]};
 r.reset(0);s.reset();
 s.configureFields(['自定义微笑']);
 const h=s.handles[0];
 h.fit(0,.7,[1,0,0],[0,1,0]);
 s.advance(1/120,true);h.set(0,0);
 assert.ok(h.shape.x>0);
 const before=h.shape.x;
 await pool.start([a],null,[],null,3,9.81).done;
 assert.equal(pool.completed,1);
 assert.ok(h.shape.x>0&&h.shape.x<before);
 pool.invalidate(r);s.configureFields([]);
 await pool.start([a],null,[],null,3,9.81).done;
 assert.equal(pool.completed,2);
 assert.deepEqual(s.fieldKeys,[]);
 assert.ok(s.out.every(Number.isFinite))
});
