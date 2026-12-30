'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {actor,dt,source,createWorldKernel,activeGripResponse,contactPlanes}=require('../fixtures/world-fixture.cjs');
test('paused finger posing immediately uses the selected hand limits without stepping the body',async()=>{
 const {r}=await actor(0,false,true);
 const [left,,,right]=r.hands.digits;
 const pose=r.body.map(q=>q.p.slice());
 r.configureParts({左手指:{range:48,freeRange:85,compliance:80}});
 for(const digit of [left,right]){
  for(let i=0;i<80;i++)r.poseFingers(dt,{digit,curl:1,spread:.22});
  if(digit===left)assert.ok(left.curl>.36&&left.curl<=.48&&left.spread<=.22*.48);
  else assert.ok(right.curl>.8&&right.spread>.16)
 }
 for(let i=0;i<240;i++)r.poseFingers(dt,null);
 assert.ok(left.curl<.01&&right.curl<.01);
 assert.deepEqual(r.body.map(q=>q.p),pose)
});
test('2.0 fingers relax by digit, leave room for individual grabs and respond locally to a palm press',async()=>{
 const a=await actor(0,false,true),{r}=a,w=createWorldKernel(),scene={actors:[a]};
 r.drive.enabled=true;w.select(2,scene);
 const fingers=r.hands.digits;
 assert.equal(fingers.length,6);
 const [index,middle,pinky,other]=fingers;
 const run=(n,touch=null)=>{
  for(let i=0;i<n;i++)r.step(dt,9.8,null,touch);
  assert.ok(w.using(r)&&!a.calls)
 };
 run(180);
 assert.ok(index.curl>.06&&index.curl<middle.curl&&middle.curl<pinky.curl);
 const rest=index.curl;
 run(120);assert.ok(Math.abs(index.curl-rest)>.005);
 run(48,{palm:{amount:.9,weights:new Map([[index,1],[middle,.55]])}});
 assert.ok(index.curl>.65&&middle.curl>.34&&middle.curl<index.curl&&other.curl<.25);
 run(36,{digit:index,curl:.55,spread:.15});
 assert.ok(Math.abs(index.curl-.55)<.06&&index.spread>.12);
 run(5);assert.ok(index.curl>.32,'release should not snap open');
 run(240);assert.ok(index.curl<.24&&Math.abs(index.spread)<.01);
 assert.deepEqual(w.status(r).palms,[0,0]);
 w.select(1,scene);assert.ok(fingers.every(f=>f.idle===0))
});
test('2.0 rises directly with palm support and never requests a seated or kneeling animation',async()=>{
 for(const dir of [1,-1]){
  const a=await actor(0,false,true),{r}=a,w=createWorldKernel();
  r.drive.enabled=r.drive.autoRise=true;w.select(2,{actors:[a]});
  for(let i=0;i<180;i++)r.step(dt,9.8);
  const height=r.origin()[1],phases=new Set();
  let force=0,fan=0,peak=0,drop=0;
  r.push([0,0,dir*2.25]);
  for(let i=0;i<1200;i++){
   r.step(dt,9.8);
   assert.ok(w.using(r)&&!a.calls);
   const state=w.status(r);
   phases.add(r.drive.phase);
   assert.equal(state.stance,0);
   assert.ok(state.action!==5&&state.action!==6,'unexpected low pose request');
   if(state.recovering){
    assert.equal(state.action,10);
    const y=r.origin()[1];
    peak=Math.max(peak,y);drop=Math.max(drop,peak-y);
    force=Math.max(force,...state.palms);
    for(const f of r.hands.digits)fan=Math.max(fan,Math.abs(f.spread))
   }
  }
  assert.ok(phases.has('fallen')&&phases.has('rising')&&!phases.has('recover'),[...phases].join(','));
  assert.ok(drop<.09*height,'unexpected second hip descent '+drop);
  assert.ok(force>8&&fan>.012,'palm reaction and finger spread '+[force,fan]);
  assert.equal(r.drive.phase,'stand');
  assert.ok(Math.abs(r.origin()[1]-height)<.05&&r.skin().every(Number.isFinite));
  assert.ok(r.hands.digits.every(f=>Math.abs(f.spread)<.008))
 }
});
test('2.0 keeps explicitly requested seated and kneeling poses separate from falling',async()=>{
 for(const pose of [1,2]){
  const a=await actor(),{r}=a,w=createWorldKernel();
  w.select(2,{actors:[a]});r.drive.enabled=r.drive.autoRise=true;
  for(let i=0;i<180;i++)r.step(dt,9.8);
  for(const next of [pose,0]){
   assert.ok(w.request(a,next));
   for(let i=0;i<600;i++){
    r.step(dt,9.8);assert.equal(w.status(r).recovering,0)
   }
   assert.equal(w.status(r).busy,0);
   assert.equal(w.status(r).stance,next);
   assert.equal(r.drive.phase,['stand','seat','kneel'][next])
  }
 }
});
test('2.0 respects auto-rise and gives a recovering arm back to the player',async()=>{
 const a=await actor(0,false,true),{r}=a,w=createWorldKernel();
 r.drive.enabled=true;r.drive.autoRise=false;w.select(2,{actors:[a]});
 const step=grip=>{r.step(dt,9.8,grip);assert.ok(w.using(r));return w.status(r)};
 for(let i=0;i<180;i++)step();
 r.push([0,0,-2.25]);
 for(let i=0;i<360;i++)assert.equal(step().recovering,0);
 assert.equal(r.drive.phase,'fallen');
 r.drive.autoRise=true;
 for(let i=0;i<120&&!w.status(r).recovering;i++)step();
 assert.equal(w.status(r).recovering,1);
 const palm=r.limits.find(l=>!l.isLeg).d;
 const hold={a:palm,target:palm.p.slice()};
 for(let i=0;i<120;i++){
  const z=step(hold);
  assert.equal(z.recovering,0);assert.equal(z.assist,0)
 }
 let restart=-1;
 for(let i=0;i<480;i++)if(step().recovering){restart=i;break}
 assert.ok(restart>30,'wait for support again after release, restarted at '+restart);
 for(let i=0;i<212;i++)assert.equal(step().recovering,1);
 assert.equal(step({a:palm,target:palm.p.slice()}).recovering,0);
 assert.equal(w.status(r).assist,0)
});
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
 const a=await actor(0,true),b=await actor(2),w=createWorldKernel(),scene={actors:[a,b]};
 w.select(2,scene);
 const {r}=a;
 assert.equal(w.request(b,1),true);assert.ok(b.r.drive.enabled);
 // The planner first waits for the feet to take load.
 for(let i=0;i<60;i++)b.r.step(dt,9.81);
 assert.equal(w.status(b.r).busy,1);assert.equal(w.status(r).busy,0);
 r.pose.freeze(r.tails.at(-1));r.step(dt,9.81);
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
test('2.0 receives accessory reactions while 1.x still deforms the grabbed strand',async()=>{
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
  const anchor=c.kind==='耳朵'?r.top:r.trunk.chest;
  const controlPoint=c.kind==='耳朵'?plain.r.top:plain.r.trunk.chest;
  const offset=anchor.p[0]-controlPoint.p[0];
  assert.ok(offset>.012,c.kind+' must lead the attachment '+offset);
  assert.ok(distance(tip.p,home(c,tip))>.008,c.kind+' should yield');
  for(const {a,b} of c.bones)assert.ok(Math.abs(distance(a.p,b.p)-b.l)<1e-6);
  assert.ok(distance(home(c,c.nodes[0]),c.nodes[0].p)<1e-8)
 }
 // Reset both poses so the native tail check is independent of earlier grips.
 w.select(1,scene);control.select(1,{actors:[plain]});
 for(const b of [a,plain])b.r.reset(0,1.3);
 w.select(2,scene);control.select(2,{actors:[plain]});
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
 const w=make(),local=createWorldKernel(),a=await actor(0,true,true),b=await actor(0,true,true),actors=[a];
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
   const touch={digit:r.hands.digits[0],curl:.46+i*.1,spread:.12};
   r.step(dt,9.81,{a:node,target:[.025+i*.01,n===3?.8:1.55,n===3?-.46:.04]},touch);
   touch.curl=0
  }
  assert.equal(w.schedule(actors,1),false);
  await finished;
  assert.ok(w.schedule(actors,n+1));
  assert.deepEqual(a.r.P.map(q=>q.p),b.r.P.map(q=>q.p));
  const fingers=r=>r.hands.digits.map(f=>[f.curl,f.spread,f.parts.at(-1).q]);
  assert.deepEqual(fingers(a.r),fingers(b.r))
 }
 const turns=[a,b].map(({r})=>{
  const d={a:r.top,target:r.top.p.slice(),turning:true};
  r.pose.begin(d,{upV:[0,1,0],rightV:[1,0,0]});
  d.rotation.yaw=.6;d.rotation.pitch=.25;
  return d
 });
 for(let k=0;k<5;k++){
  const finished=new Promise(ok=>worker.done=ok);
  for(const [index,{r}] of [a,b].entries()){
   if(k===2)r.pose.freeze(r.top);
   if(k===4)r.pose.thaw();
   for(let i=0;i<(k?4:5);i++)r.step(dt,9.81,k<2?turns[index]:null)
  }
  await finished;
  assert.ok(w.schedule(actors,4)&&w.threaded(a.r)&&!w.temporary(a.r));
  assert.deepEqual(a.r.P.map(q=>q.p),b.r.P.map(q=>q.p))
 }
 const ear=a.r.chains.find(c=>c.kind==='耳朵').nodes.at(-1);
 const initial=a.r.top.p.slice(),start=ear.p.slice();
 for(let k=0;k<22;k++){
  const finished=new Promise(ok=>worker.done=ok);
  for(let i=0;i<4;i++){
   const target=start.slice();target[0]+=.004*(k*4+i);
   a.r.step(dt,9.81,{a:ear,start,target})
  }
  await finished;
  assert.ok(w.schedule(actors,4));assert.ok(w.threaded(a.r))
 }
 assert.ok(a.r.top.p[0]>initial[0]+.08);
 for(let i=0;i<4;i++)a.r.step(dt,9.81);
 a.r.reset(.2,1);const origin=a.r.origin();
 assert.ok(worker.closed);worker.onmessage({data:worker.last});
 w.ensure(a);assert.ok(Math.abs(a.r.origin()[0]-origin[0])<1e-8);
 assert.ok(w.schedule(actors,1));assert.equal(workers.length,2);
 w.select(1,{actors});assert.ok(workers.every(q=>q.closed))
});
test('2.0 shoulders and elbows lead steps on the grabbed side without triggering fall recovery',async()=>{
 const trials=[[0,'a',0,1],[1,'b',0,-1],[1,'a',-1,0],[0,'b',-1,0],
  [1,'a',0,-1,1.25],[0,'b',1,0,1.25]];
 for(const [side,key,x,z,speed=.8] of trials){
  const a=await actor(),{r}=a,w=createWorldKernel();
  r.drive.enabled=r.drive.autoRise=true;w.select(2,{actors:[a]});
  const point=r.limits.filter(l=>!l.isLeg)[side][key];
  const step=grip=>{
   const p=r.origin();
   r.step(dt,9.8,grip,null,null,[p[0]+.24,1.52,p[2]+2.35]);
   assert.ok(w.using(r)&&!a.calls);
   return w.status(r)
  };
  for(let i=0;i<180;i++)step();
  const root=r.origin(),start=point.p.slice(),label=[side,key,x,z,speed].join('/');
  const grip={a:point,target:start.slice()};
  let first=-1;
  for(let i=0;i<480;i++){
   const t=i*dt,d=speed*(t<.5?t*t:t-.25);
   grip.target=[start[0]+d*x,start[1],start[2]+d*z];
   const state=step(grip);
   assert.equal(state.following,1,label);
   if(state.gear&&first<0)first=i;
   assert.ok(r.origin()[1]>.7*root[1]&&!state.recovering,label)
  }
  const end=r.origin();
  assert.ok(first>0&&first<90&&w.status(r).steps>=5,label);
  assert.ok(x*(end[0]-root[0])+z*(end[2]-root[2])>1.65,label);
  for(let i=0;i<180;i++){
   const state=step(null);
   assert.ok(state.action<7&&!state.recovering&&r.origin()[1]>.7*root[1],label)
  }
 }
});
test('2.0 does not use a leg or an empty input to lead walking',async()=>{
 const a=await actor(),{r}=a,w=createWorldKernel();
 r.drive.enabled=true;w.select(2,{actors:[a]});
 const knee=r.limits.find(l=>l.isLeg).b;
 for(let i=0;i<240;i++){
  r.step(dt,9.8,i<180?null:{a:knee,target:knee.p.slice()});
  assert.equal(w.status(r).following,0)
 }
 assert.equal(w.status(r).steps,0)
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
test('ear grip leaves short edits local, follows either direction and settles after release',async()=>{
 for(const sign of [-1,1]){
  const a=await actor(0,'ears'),{r}=a,w=createWorldKernel();
  r.drive.enabled=true;w.select(2,{actors:[a]});
  for(let i=0;i<180;i++)r.step(dt,9.81);
  const node=r.chains.find(c=>c.kind==='耳朵').nodes.at(-1);
  const start=node.p.slice(),hip=r.origin()[0];
  const pull=x=>r.step(dt,9.81,{a:node,start,target:[start[0]+sign*x,start[1],start[2]]});
  for(let i=0;i<120;i++)pull(.02);
  assert.equal(w.status(r).steps,0);assert.equal(r.drive.phase,'stand');
  for(let i=0;i<140;i++)pull(.02+i*.004);
  assert.ok(w.status(r).steps>0&&sign*(r.origin()[0]-hip)>.08);
  for(let i=0;i<240;i++)r.step(dt,9.81);
  assert.equal(r.drive.phase,'stand');assert.ok(w.using(r)&&!a.calls)
 }
});
test('passive V2 torso grips can lift body weight and let go',async()=>{
 for(const key of ['waist','pelvis','chest']){
  const a=await actor(),{r}=a,w=createWorldKernel(),q=r.trunk[key];
  r.drive.enabled=false;w.select(2,{actors:[a]});
  for(let i=0;i<600;i++)r.step(dt,9.8);
  const [x,y,z]=q.p,d={a:q,start:0,target:[]};
  for(let i=0;i<180;i++){d.target=[x+.65*Math.min(1,i/90),y+.86*Math.min(1,i/110),z];r.step(dt,9.8,d)}
  assert.ok(Math.hypot(...q.p.map((v,i)=>v-d.target[i]))<.09,key+' failed to lift');
  for(let i=0;i<180;i++)r.step(dt,9.8);
  assert.ok(q.p[1]<y+.35&&w.using(r)&&!a.calls&&!r.drive.enabled)
 }
});
