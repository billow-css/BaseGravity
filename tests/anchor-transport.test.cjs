'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read}=require('./kernel.cjs');
const {actor,modules,createWorldKernel}=require('./world-fixture.cjs');
const {S,P,player,replica,transport,lane,poses}=new Function([
 modules,read('desktop/scene').split('function makeScene()')[0],
 ...['sheet','ik','physics','handles','cache','player','bake','transport','pose'].map(name=>read('desktop/anchor/'+name)),
 'return {S:AnchorSheet,P:AnchorPhysics,player:createAnchorPlayer,replica:anchorBakeReplica,transport:createAnchorTransport,lane:anchorBakeLane,poses:anchorPoses}'
].join('\n'))();
const track=(s,kind,slot=0)=>{const t={id:S.id(s),name:kind,kind,actor:0,slot,keys:[]};s.tracks.push(t);return t};
async function project(active=false,local=false,standing=false){
 const a=await actor(0,true,true),r=a.r,kernel=createWorldKernel(true);
 a.model.presets??=new Map();
 a.model.presets.set('mouth',[[0,.01,.01,0]]);
 a.samples=r.capsules.map(c=>({...c,radius:c.r,t:.5}));
 const scene={actors:[a],prepare(){kernel.ensure(a)}},log=[],jobs=[],replies=[];
 if(standing){
  kernel.bind(a);r.drive.enabled=true;kernel.ensure(a);
  for(let i=0;i<120;i++)r.step(1/120,9.81)
 }
 const p=player(scene,kernel,m=>log.push(m)),s=p.sheet;
 let run,reply;
 const fake=(input,receive)=>{
  run=replica(structuredClone(input),m=>replies.push(m));reply=receive;
  return {send(job){if(job.sheet)jobs.push(structuredClone(job))},close(){}}
 };
 const t=transport(p,scene,kernel,m=>log.push(m),()=>{},local?lane:fake);
 s.end=38;
 const action=track(s,'actor');
 S.put(s,action,0,[+active,1,1,1]);
 const h=r.limits[0].d.p;
 const b=Object.assign(track(s,'body'),P.attach(r,h));
 S.put(s,b,0,[...h,0,0,0,1]);S.move(s,b,b.keys[1],12);b.keys[1].v[1]+=.1;
 S.put(s,b,22,[...h,0,0,0,1]);b.keys.at(-1).v[1]+=.21;
 S.put(s,track(s,'digit'),5,[.45,.12]);
 S.put(s,track(s,'face','mouth'),3,[.55]);
 const flush=()=>{t.play();t.hold()};
 const simulate=job=>{
  run.start(job);
  while(run.busy)run.advance(100);
  return replies.splice(0)
 };
 const deliver=out=>{for(const m of out)reply(m)};
 const finish=()=>deliver(simulate(jobs.shift()));
 const close=()=>{t.close();p.dispose()};
 return {s,r,p,t,b,jobs,log,flush,simulate,deliver,finish,close}
}
for(const active of [false,true])test('background full-body bake leaves the playhead and all actors alone, active='+active,async()=>{
 const {r,p,t,b,jobs,flush,finish,close}=await project(active);
 const initial=r.snapshot().points;
 assert.equal(p.world,true);t.update(9.81);flush();
 assert.equal(jobs[0].from,0);finish();
 assert.equal(p.frame,0);assert.deepEqual(r.snapshot().points,initial);
 assert.equal(p.cache.memory.size,39);
 const prefix=p.cache.memory.get(10);
 b.keys.at(-1).v[1]+=.25;t.update(9.81);
 assert.equal(p.cache.valid,22);flush();assert.equal(jobs[0].from,22);finish();
 assert.equal(p.cache.memory.get(10),prefix);
 t.seek(10);assert.deepEqual(r.snapshot().points,prefix.actors[0].pose.points);
 assert.equal(r.surface.presetName,'mouth');
 assert.equal(r.hands.digits[0].curl,.45);
 const screen=r.snapshot().points;
 t.tick(.1);assert.deepEqual(r.snapshot().points,screen);assert.equal(p.world,true);
 t.world();assert.equal(p.world,false);t.home();t.play();
 for(let i=0;i<10;i++)t.tick(1/30);
 assert.equal(p.frame,10);assert.deepEqual(r.snapshot().points,screen);
 t.world();assert.equal(p.world,true);assert.deepEqual(r.snapshot().points,screen);
 t.play();assert.equal(p.playing,false);t.tick(.08);assert.deepEqual(r.snapshot().points,screen);
 t.play();for(let i=0;i<28;i++)t.tick(1/30);
 assert.equal(p.frame,38);assert.equal(p.playing,false);assert.equal(p.world,true);
 const end=r.snapshot().points;t.tick(.1);assert.deepEqual(r.snapshot().points,end);
 assert.equal(jobs.length,0);
 const origin=p.cache.memory.get(0);
 p.cache.clear();p.cache.start(9.81,38,0,origin);while(p.cache.busy)p.cache.run(100);
 const diff=Math.max(...end.flatMap((q,i)=>q.slice(0,6).map((v,j)=>Math.abs(v-r.P[i][j<3?'p':'old'][j%3]))));
 assert.ok(diff<1e-5,'incremental vs full pass '+diff);
 close()
});
test('retargeting, switching off the world and leaving the editor reject late results',async()=>{
 const {p,t,b,r,jobs,flush,simulate,deliver,close}=await project();
 t.update(9.81);flush();const first=simulate(jobs.shift());
 const initial=r.snapshot().points;
 b.keys[1].v[1]+=.35;t.update(9.81);flush();deliver(first);
 assert.equal(p.cache.valid,0);assert.equal(p.cache.memory.size,1);
 const next=simulate(jobs.shift());
 t.world();deliver(next);assert.equal(p.cache.valid,0);
 t.play();t.tick(.1);assert.equal(p.frame,3);assert.deepEqual(r.snapshot().points,initial);
 t.world();assert.equal(t.pending,3);t.tick(.05);assert.equal(p.frame,3);
 const current=simulate(jobs.shift());deliver(current);assert.equal(t.pending,null);
 assert.deepEqual(r.snapshot().points,p.cache.memory.get(3).actors[0].pose.points);
 t.seek(12);assert.equal(p.world,true);
 b.keys[1].v[1]+=.1;t.update(9.81);flush();
 const late=simulate(jobs.shift());close();deliver(late);
 assert.deepEqual(r.snapshot().points,initial);assert.equal(p.cache.memory.size,0)
});
test('uncached playback waits at the frontier, and a seek only presents the latest requested pose',async()=>{
 const {p,t,r,jobs,simulate,deliver,close}=await project(true);
 t.update(9.81);t.play();const replies=simulate(jobs.shift()),all=replies.flatMap(m=>m.frames);
 const part=(from,to,done=false)=>deliver([{id:replies[0].id,frames:all.slice(from,to+1),cursor:to,done}]);
 part(0,2);t.tick(.1);assert.equal(p.frame,2);
 t.tick(.1);assert.equal(p.frame,2);assert.equal(jobs.length,0);
 t.seek(15);t.seek(29);const screen=r.snapshot().points;
 part(3,28);assert.deepEqual(r.snapshot().points,screen);assert.equal(t.pending,29);
 part(29,38,true);assert.equal(t.pending,null);assert.equal(p.frame,29);
 assert.deepEqual(r.snapshot().points,all[29].snap.actors[0].pose.points);
 assert.equal(t.busy,false);close()
});
test('no-worker fallback automatically starts on edit, coalesces repeat changes and cleans up',async()=>{
 const {p,t,b,r,close,log}=await project(false,true);
 try{
  p.sheet.end=38;t.update(9.81);
  b.keys.at(-1).v[1]+=.1;t.update(9.81);
  const original=r.snapshot().points;
  const deadline=Date.now()+20000;
  while(t.busy&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(t.failed,null,log.join());assert.equal(p.cache.valid,38);
  assert.equal(p.frame,0);assert.deepEqual(r.snapshot().points,original);
  assert.equal(t.threaded,false)
 }finally{close()}
});
test('registered poses keep one editing reference across a rebake and physical playback',async()=>{
 const {p,r,t,b,jobs,simulate,deliver,close}=await project(true);
 p.ikPreview=true;
 t.update(9.81);t.play();t.hold();deliver(simulate(jobs.shift()));
 t.seek(12);
 const captured=structuredClone(r.snapshot().points);
 b.keys[1].v[2]+=.35;t.update(9.81,12);
 assert.deepEqual(p.cache.records.get(12).actors[0].pose.points,captured);
 assert.equal(t.pending,null);
 t.play();t.hold();deliver(simulate(jobs.shift()));
 assert.notDeepEqual(p.cache.memory.get(12).actors[0].pose.points,captured);
 t.seek(0);t.seek(12);
 assert.deepEqual(r.snapshot().points,captured);
 p.ikPreview=false;t.seek(12);
 assert.deepEqual(r.snapshot().points,p.cache.memory.get(12).actors[0].pose.points);
 p.ikPreview=true;t.seek(12);t.play();
 assert.deepEqual(r.snapshot().points,p.cache.memory.get(12).actors[0].pose.points);
 close()
});
test('F29 follows the local palm raise into F30 without pulling over the standing actor',async()=>{
 const {s,r,p,t,flush,finish,close}=await project(true,false,true);
 try{
  s.tracks=s.tracks.filter(t=>t.kind==='actor');
  const c=r.capsules.find(c=>P.control(r,c)==='左手');
  const row=P.modelTrack(r,{slot:r.capsules.indexOf(c),t:.64,offset:[0,0,.071],name:'left'},0);
  row.id=S.id(s);s.tracks.push(row);
  const edit={p,item:row,actor:0,preview:true,space:'root',base:P.basis(r,c)};
  const view=poses(edit);
  p.ikPreview=true;
  view.store(row,[...p.point(row),0,0,0,1],'I');t.update(9.81,0);flush();finish();
  t.seek(30);
  const goal=P.worldKey(r,row,row.keys[0]).v;
  goal[0]-=.06;goal[1]+=.58;
  edit.base=P.palmAt(r,row,{a:row.keys[0]});
  view.store(row,goal,'edit');
  assert.ok(row.keys.every(k=>k.arm));S.validate(S.copy(s),p.cast);
  const sample=()=>({hand:p.point(row),elbow:c.a.p.slice(),head:r.top.p.slice(),
   tilt:Math.abs(r.trunk.upper[3].p[0]-r.trunk.pelvis.p[0])});
  const key=view.render(sample);
  t.update(9.81,30);flush();finish();t.seek(29);
  const previous=view.render(sample);
  const delta=(x,y)=>Math.hypot(...x.map((v,i)=>v-y[i]));
  assert.ok(previous.tilt<.08,previous.tilt);
  assert.ok(delta(key.hand,previous.hand)<.09,JSON.stringify([key,previous]));
  assert.ok(delta(key.elbow,previous.elbow)<.14,JSON.stringify([key,previous]));
  assert.ok(delta(key.head,previous.head)<.12,JSON.stringify([key,previous]));
  t.seek(30);assert.deepEqual(view.render(sample),key);
  p.ikPreview=false;t.seek(29);
  const actual=sample();assert.ok(actual.tilt<.07&&actual.hand[1]>1.05,JSON.stringify(actual));
  t.seek(30);assert.ok(delta(actual.hand,sample().hand)<.08);
  assert.equal(t.failed,null)
 }finally{close()}
});

for(const active of [false,true])test('pin survives the replica, releases and retimes only the changed suffix, active='+active,async()=>{
 const {s,r,p,t,flush,finish,close,jobs}=await project(active,false,true);
 try{
  s.tracks=s.tracks.filter(t=>t.kind==='actor');
  const hand=name=>{
   const slot=r.capsules.findIndex(c=>P.control(r,c)===name);
   const row=P.modelTrack(r,{slot,t:1,offset:[0,0,0],name},0,false);
   row.id=S.id(s);s.tracks.push(row);return row
  };
  const left=hand('左手'),right=hand('右手'),start=p.point(left),free=p.point(right);
  const pair=S.pin(s,left,0,start),[c,end]=pair;
  S.validate(s,p.cast);
  t.update(9.81);flush();finish();
  const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const samples=[];
  for(const f of [1,8,16,29,30,38]){
   t.seek(f);samples.push([f,dist(start,p.point(left)),dist(free,p.point(right))]);
   assert.equal(r.pose.fixed.size,0);assert.equal(r.pose.locks.size,0)
  }
  assert.ok(samples.slice(0,-1).every(v=>v[1]<.018),JSON.stringify(samples));
  assert.ok(samples.at(-1)[1]>.012,JSON.stringify(samples));
  assert.ok(samples[3][2]>.01,JSON.stringify(samples));
  const old=p.cache.memory.get(15);
  S.move(s,left,end,20);t.update(9.81);flush();
  assert.equal(jobs[0].from,20);finish();assert.equal(p.cache.memory.get(15),old);
  t.seek(29);assert.ok(dist(start,p.point(left))>.012);assert.deepEqual(c.v,end.v);
  assert.equal(t.failed,null)
 }finally{close()}
});

test('pinning a picked surface point at an existing release preserves the arm take and the other hand',async()=>{
 const {s,r,p,t,flush,finish,close}=await project(true,false,true);
 try{
  s.end=64;s.tracks=s.tracks.filter(t=>t.kind==='actor');
  const make=name=>{
   const slot=r.capsules.findIndex(c=>P.control(r,c)===name);
   const row=P.modelTrack(r,{slot,t:.64,offset:[0,0,.055],name},0);
   row.id=S.id(s);s.tracks.push(row);return row
  };
  const left=make('左手'),right=make('右手');
  for(const row of [left,right]){
   const c=r.capsules[row.slot],start=p.point(row);
   const edit={p,item:row,actor:0,preview:true,space:'root',base:P.basis(r,c)};
   const view=poses(edit);
   p.seek(0);view.store(row,[...start,0,0,0,1],'I');
   p.seek(row===left?30:54);
   view.store(row,[start[0],start[1]+.36,start[2]+.1,0,0,0,1],'edit')
  }
  const before=S.copy(s),goal=P.worldKey(r,left,left.keys[1]).v.slice(0,3);
  const [c]=S.pin(s,left,30,goal);
  t.update(9.81);flush();finish();t.seek(55);
  const diff=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  const gap=diff(p.point(left),goal);
  assert.ok(gap<.025,'off-center pin '+gap);
  assert.ok(p.point(right)[1]>P.worldKey(r,right,right.keys[0]).v[1]+.12);
  assert.equal(t.failed,null);
  S.remove(left,c);assert.deepEqual(s,before)
 }finally{close()}
});
