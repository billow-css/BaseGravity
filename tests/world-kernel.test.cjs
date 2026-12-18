'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('./kernel.cjs');
const {glb}=require('./fixtures.cjs');
global.window={};global.self=global;
require('../desktop/loaders.js');
const source=[
 kernel(),read('hybrid/active-grip'),read('desktop/world-data'),read('desktop/world-map'),read('desktop/world'),
 'return {rig,hybridSurface,createWorldKernel,activeGripResponse,contactPlanes}'
].join('\n');
const {rig,hybridSurface,createWorldKernel,activeGripResponse,contactPlanes}=new Function(source)();
async function actor(x=0,withChains=false){
 const bytes=glb(0,{jointName:key=>key});
 const {model}=await window.readAsset(new File([bytes],'sample.glb'));
 if(withChains){
  const strand=(label,parent,n,point)=>{
   const ids=[];
   for(let i=0;i<n;i++){
    const id=model.bones.length;
    model.bones.push({label:i?label+(i+1):label,english:'',parent:i?id-1:parent,pos:point(i)});
    ids.push(id)
   }
   return ids
  };
  if(withChains!=='ears')strand('tail',0,9,i=>[0,.9,-.21-.075*i]);
  if(withChains!=='tail'){
   strand('earL',4,4,i=>[.12,1.7+.06*i,0]);
   const ids=strand('custom',2,3,i=>[.08,1.25,.29+.055*i]);
   model.manualParts=[{ids,kind:'链条',anchor:'胸部'}]
  }
 }
 const r=rig(model);
 r.surface=hybridSurface(model,r,[]);r.reset(0,x);r.surface.reset();
 const legacy=r.step,a={r,model,calls:0};
 r.step=(...args)=>{a.calls++;legacy(...args)};
 return a
}
const dt=1/120;
test('world switch replaces the skeleton solver once, releases it and preserves the host rig',async()=>{
 const a=await actor(1.83),{r}=a,w=createWorldKernel(),input=activeGripResponse();
 let cleared=0,invalid=0;
 const scene={actors:[a],pool:{clear(){cleared++},invalidate(q){assert.equal(q,r);invalid++}}};
 w.bind(a);w.bind(a);assert.equal(w.config.version,1);
 r.step(dt,9.81);assert.equal(a.calls,1);
 const start=r.origin(),mesh=r.surface;
 w.select(2,scene);assert.equal(w.reason(r),'');assert.ok(r.useWorld());
 assert.ok(Math.abs(r.origin()[0]-start[0])<1e-6);
 r.drive.enabled=true;
 const hand=r.limits.find(l=>!l.isLeg).d,grip={a:hand,target:hand.p.slice()},z=hand.p[2];
 for(let i=0;i<210;i++){
  grip.target[2]=z+.005*i;
  input.step(r,dt,9.81,i<165?grip:null)
 }
 assert.equal(a.calls,1);assert.ok(w.status(r).steps>=1);
 assert.ok(r.origin()[2]>start[2]+.2);
 mesh.sync();mesh.display(true);assert.ok(mesh.matrices.every(Number.isFinite));
 const live=r.origin();
 w.select(1,scene);assert.deepEqual(r.origin(),live);
 assert.equal(w.status(r),undefined);assert.equal(r.surface,mesh);
 assert.equal(cleared,2);assert.equal(invalid,2);
 r.step(dt,9.81);assert.equal(a.calls,2);assert.ok(r.skin().every(Number.isFinite))
});
test('world fallbacks, pose requests, reset and scene restore are actor-local',async()=>{
 const a=await actor(),b=await actor(2),w=createWorldKernel(),scene={actors:[a,b]};
 w.select(2,scene);
 const {r}=a;
 assert.equal(w.request(b,1),true);assert.ok(b.r.drive.enabled);
 // The planner first waits for the feet to take load.
 for(let i=0;i<60;i++)b.r.step(dt,9.81);
 assert.equal(w.status(b.r).busy,1);assert.equal(w.status(r).busy,0);
 r.pose.freeze(r.top);r.step(dt,9.81);
 assert.equal(a.calls,1);assert.equal(w.using(r),false);assert.ok(w.reason(r));
 assert.ok(w.using(b.r));assert.equal(b.calls,0);
 assert.equal(w.retry(a),null);
 r.pose.thaw();assert.ok(w.retry(a));assert.ok(w.using(r));
 r.reset(.3,1.5);w.ensure(a);
 assert.ok(Math.abs(r.origin()[0]-1.5)<1e-6);
 assert.ok(r.origin()[1]>b.r.origin()[1]+.24);
 const snap=r.snapshot();r.restore(snap);
 assert.ok(w.reason(r));assert.equal(w.using(r),false);
 assert.equal(w.request(a,0),false);assert.ok(w.retry(a));
 assert.equal(w.request(a,2),true);
 for(let i=0;i<60;i++)r.step(dt,9.81);
 assert.equal(w.status(r).busy,1);
 w.select(1,scene);assert.equal(w.request(a,1),false)
});
test('world consumes a mesh contact, gravity and a single push on the fixed physics clock',async()=>{
 const a=await actor(),b=await actor(),w=createWorldKernel();
 w.select(2,{actors:[a,b]});
 const {r}=a,head=r.top;
 const p=head.p.slice();
 a.samples=[{a:head,b:head,t:0,radius:head.radius}];a.peers=[];
 const prop={query:point=>[point[0]-head.radius+.012,point[1],point[2]]};
 r.step(dt,0,null,null,null,null,null,rigid=>contactPlanes(a,null,[prop],rigid));
 b.r.step(dt,0);
 assert.equal(a.contacts,1);assert.ok(head.p[0]>b.r.top.p[0]+.0002);
 assert.ok(Math.abs(b.r.top.p[1]-p[1])<.001);
 b.r.push([.4,0,0]);
 for(let i=0;i<20;i++)b.r.step(dt,9.81);
 assert.ok(b.r.origin()[0]>.01&&b.r.origin()[0]<.14);
 assert.ok(b.r.top.p[1]<p[1]-.01);
 assert.ok(w.using(r)&&w.using(b.r));assert.equal(a.calls+b.calls,0)
});
test('2.0 couples the primary tail to the body but delegates ear and manual chains to 1.x',async()=>{
 const a=await actor(1.3,true),{r}=a,w=createWorldKernel(),scene={actors:[a]};
 const plain=await actor(1.3,true),control=createWorldKernel();
 w.select(2,scene);control.select(2,{actors:[plain]});
 assert.equal(r.chains.length,3);assert.equal(r.tails.length,9);
 assert.equal(w.status(r).steps,0);
 r.drive.enabled=plain.r.drive.enabled=true;
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const home=(c,q)=>c.base.a.p.map((v,i)=>v+c.base.rotation.reduce((t,row,k)=>t+row[i]*(q.r[k]-c.base.a.r[k]),0));
 const tail=r.chains.find(c=>c.kind==='尾巴'),end=tail.nodes.at(-1);
 for(const c of r.chains.filter(c=>c!==tail)){
  assert.ok(distance(home(c,c.nodes[0]),c.nodes[0].p)<1e-8);
  const tip=c.nodes.at(-1),target=tip.p.slice();target[0]+=.22;
  const inUse={a:tip,target};
  for(let i=0;i<45;i++){r.step(dt,9.81,inUse);plain.r.step(dt,9.81)}
  assert.ok(w.using(r));assert.equal(a.calls,0);
  assert.deepEqual(r.body.map(q=>q.p),plain.r.body.map(q=>q.p));
  assert.ok(distance(tip.p,home(c,tip))>.008,c.kind+' should yield');
  for(const {a,b} of c.bones)assert.ok(Math.abs(distance(a.p,b.p)-b.l)<1e-6);
  assert.ok(distance(home(c,c.nodes[0]),c.nodes[0].p)<1e-8)
 }
 assert.deepEqual(r.tails.map(q=>q.p),plain.r.tails.map(q=>q.p));
 assert.ok(distance(end.p,home(tail,end))<.005);
 const target=end.p.slice();target[0]+=.3;
 for(let i=0;i<100;i++){
  r.step(dt,9.81,{a:end,target});plain.r.step(dt,9.81)
 }
 assert.ok(w.using(r));assert.equal(a.calls,0);
 assert.ok(distance(r.origin(),plain.r.origin())>1e-6,'the pelvis receives a reaction');
 const pulled=distance(end.p,home(tail,end));
 assert.ok(pulled>.12,'the native grip should move the tip');
 for(const {a,b} of tail.bones)assert.ok(Math.abs(distance(a.p,b.p)-b.l)<.003);
 for(let i=0;i<240;i++)r.step(dt,9.81);
 assert.ok(distance(end.p,home(tail,end))<.005,'release restores the unloaded curve');
 assert.ok(r.skin().every(Number.isFinite));
 w.select(1,scene);r.step(dt,9.81);assert.equal(a.calls,1);
 assert.ok(r.skin().every(Number.isFinite))
});
test('1.x accessory pass cannot write the 2.0 tail or host body',async()=>{
 const a=await actor(0,true),{r}=a,w=createWorldKernel();
 w.select(2,{actors:[a]});
 const start=r.body.map(q=>q.p.slice());
 const tip=r.tails.at(-1);tip.p[1]+=.044;
 const before=r.tails.map(q=>q.p.slice());
 r.stepChains(0,null);
 for(let i=0;i<30;i++)r.stepChains(dt,null);
 assert.deepEqual(r.body.map(q=>q.p),start);
 assert.deepEqual(r.tails.map(q=>q.p),before);
 const ear=r.chains.find(c=>c.kind==='耳朵');
 ear.softness=.1;ear.damping=1.7;
 const node=ear.nodes.at(-1),p=node.p.slice(),target=p.slice();target[0]+=.2;
 for(let i=0;i<30;i++)r.stepChains(dt,{a:node,target});
 assert.ok(node.p[0]>p[0]+.003);
 assert.deepEqual(r.body.map(q=>q.p),start)
});
test('tail-only rigs skip the accessory pass, tailless rigs keep it',async()=>{
 for(const kind of ['tail','ears']){
  const a=await actor(0,kind),{r}=a,w=createWorldKernel();
  let steps=0;
  const step=r.stepChains;
  r.stepChains=(...args)=>{steps++;return step(...args)};
  w.select(2,{actors:[a]});r.drive.enabled=true;
  const q=r.chains[0].nodes.at(-1),target=q.p.slice();target[0]+=.2;
  for(let i=0;i<30;i++)r.step(dt,9.81,{a:q,target});
  assert.equal(steps,kind==='tail'?0:31);
  assert.ok(w.using(r)&&r.skin().every(Number.isFinite));
  assert.equal(a.calls,0)
 }
});
test('world worker batches match direct integration and stale results cannot move a reset actor',async t=>{
 const {Worker:Thread}=require('node:worker_threads');
 const workers=[];
 class Worker{
  constructor(src){
   this.thread=new Thread(`const {parentPort}=require('node:worker_threads');
    global.self={postMessage:(v,list)=>parentPort.postMessage(v,list)};
    ${src}
    parentPort.on('message',data=>self.onmessage({data}))`,{eval:true});
   workers.push(this);
   this.thread.on('message',data=>{this.last=data;this.onmessage({data});this.done?.()});
   this.thread.on('error',e=>this.onerror({message:e.stack,preventDefault(){}}))
  }
  postMessage(msg){this.thread.postMessage(msg)}
  terminate(){this.closed=true;this.thread.terminate()}
 }
 const make=new Function('Worker','Blob','URL',source)(Worker,class{constructor([src]){this.src=src}},
   {createObjectURL:b=>b.src,revokeObjectURL(){}}).createWorldKernel;
 const w=make(),local=createWorldKernel(),a=await actor(0,true),b=await actor(0,true),actors=[a];
 t.after(()=>w.dispose(a.r));
 w.select(2,{actors});local.select(2,{actors:[b]});
 a.r.drive.enabled=b.r.drive.enabled=true;
 assert.ok(w.schedule(actors,2));assert.ok(w.threaded(a.r));
 const [worker]=workers;
 for(const n of [2,3,4]){
  const finished=new Promise(ok=>worker.done=ok);
  for(let i=0;i<n;i++)for(const {r} of [a,b]){
   r.action.viewer=[.68,1.41,1.2];
   if(n===3)r.action.touch([.48,1.13,.52]);
   const node=n===3?r.tails[3]:r.top;
   r.step(dt,9.81,{a:node,target:[.025+i*.01,n===3?.8:1.55,n===3?-.46:.04]})
  }
  assert.equal(w.schedule(actors,1),false);
  await finished;
  assert.ok(w.schedule(actors,n+1));
  assert.deepEqual(a.r.P.map(q=>q.p),b.r.P.map(q=>q.p))
 }
 for(let i=0;i<5;i++)a.r.step(dt,9.81);
 a.r.reset(.2,1);const origin=a.r.origin();
 assert.ok(worker.closed);worker.onmessage({data:worker.last});
 w.ensure(a);assert.ok(Math.abs(a.r.origin()[0]-origin[0])<1e-8);
 assert.ok(w.schedule(actors,1));assert.equal(workers.length,2);
 w.select(1,{actors});assert.ok(workers.every(q=>q.closed))
});
test('2.0 carries momentum then settles under a slowing grip and a sudden release',async()=>{
 for(const keep of [true,false]){
  const a=await actor(),{r}=a,w=createWorldKernel();
  r.drive.enabled=r.drive.autoRise=true;w.select(2,{actors:[a]});
  for(let i=0;i<180;i++)r.step(dt,9.8,null,null,null,[0,1.52,2.3]);
  const wrist=r.limits[0].c,target=wrist.p.slice(),grip={a:wrist,target};
  const origin=r.origin(),path=[],steps=[];
  for(let i=0;i<120*(keep?16:13);i++){
   const t=i/120,vel=t<2?.32*t:t<5?.64:t<10?.64+(2.39-.64)*(t-5)/5:
    keep?Math.max(0,2.39*(1-(t-10)/3)):0;
   target[2]+=vel*dt;
   const p=r.origin();
   r.step(dt,9.8,keep||t<10?grip:null,null,null,[p[0]+.24,1.52,p[2]+2.35]);
   assert.ok(w.using(r)&&w.status(r)&&!a.calls);
   path.push(r.origin());steps.push(w.status(r).steps);
  }
  const peak=path[1199],end=path.at(-1);
  assert.ok(peak[2]-origin[2]>7.5&&steps[1199]>12,'keep up with the hand before braking');
  assert.ok(path.every(p=>p[1]>.70*origin[1]),'stay upright');
  assert.ok(steps.at(-1)===steps.at(-61),'no late chase steps');
  for(const q of path.slice(-60))assert.ok(Math.hypot(...q.map((x,i)=>x-end[i]))<.05);
  if(keep)assert.ok(Math.hypot(...wrist.p.map((x,i)=>x-target[i]))<.18);
  else assert.ok(end[2]-peak[2]>.1&&end[2]-peak[2]<2.5,'coast before arresting the motion');
 }
});
test('2.0 standing keeps the face near level, turns toward a viewer and yields to touch',async()=>{
 const a=await actor(),{r}=a,w=createWorldKernel();
 r.drive.enabled=true;w.select(2,{actors:[a]});
 const step=(n,viewer=null)=>{
  for(let i=0;i<n;i++)r.step(dt,9.81,null,null,null,viewer);
  assert.ok(w.using(r)&&w.status(r)&&!a.calls);
  return r.cranium.rotation[2]
 };
 const home=r.origin();
 const idle=step(400);
 assert.equal(r.drive.phase,'stand');assert.equal(w.status(r).steps,0);
 assert.ok(Math.abs(idle[1])<.15);
 assert.ok(Math.hypot(...r.origin().map((v,i)=>v-home[i]))<.07);
 const right=[1.55,2.24,1.55],left=[-1.55,1.06,1.55];
 const high=step(135,right),low=step(135,left);
 assert.ok(high[0]>.22&&high[1]>.055&&low[0]<-.22&&low[1]<-.08);
 r.action.gaze=false;
 assert.ok(Math.abs(step(180,right)[0])<.15);
 r.action.touch([.48,r.top.p[1]-.36,.35]);
 const focus=step(65,left);
 assert.ok(focus[0]>.24&&focus[1]<-.075);
 assert.ok(Math.abs(step(198)[0])<.16);
 assert.equal(r.action.attention,0);
 r.action.gaze=true;
 assert.ok(Math.abs(step(150,[0,1.5,-1.65])[0])<.17);
 assert.equal(w.status(r).steps,0);
 assert.ok(r.skin().every(Number.isFinite))
});
test('2.0 direct head grabs own the neck, disabled gaze and response ignore input',async()=>{
 const a=await actor(),b=await actor(),w=createWorldKernel();
 a.r.drive.enabled=b.r.drive.enabled=true;
 w.select(2,{actors:[a,b]});
 const left=[-1.5,1.2,1.55],right=[1.5,1.9,1.55];
 for(const {r} of [a,b])r.action.gaze=r.action.response=false;
 for(let i=0;i<200;i++)for(const {r} of [a,b]){
  const eye=r===a.r?left:right;
  r.action.touch(eye);r.step(dt,9.81,null,null,null,eye)
 }
 assert.deepEqual(a.r.cranium.rotation,b.r.cranium.rotation);
 const target=a.r.top.p.slice();target[0]+=.055;
 for(const {r} of [a,b]){
  r.action.gaze=r.action.response=true;
  const grip={a:r.top,target},eye=r===a.r?left:right;
  for(let i=0;i<84;i++){
   r.action.touch(eye);r.step(dt,9.81,grip,null,null,eye)
  }
  assert.ok(w.using(r)&&w.status(r))
 }
 assert.deepEqual(a.r.cranium.rotation,b.r.cranium.rotation);
 assert.deepEqual(a.r.top.p,b.r.top.p)
});
