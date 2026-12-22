'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read}=require('./kernel.cjs');
const {actor,dt,modules,createWorldKernel}=require('./world-fixture.cjs');
const {S,P,create,anchorOrtho,anchorRay,anchorHandles,AnchorGizmo,anchorInvalidation}=
 new Function([modules,...['sheet','ik','physics','handles','cache','player','navigation','gizmo'].map(s=>read('desktop/anchor/'+s)),
 'return {S:AnchorSheet,P:AnchorPhysics,create:createAnchorPlayer,anchorOrtho,anchorRay,anchorHandles,AnchorGizmo,anchorInvalidation}'].join('\n'))();
const here=[0,1,0,0,0,0,1],near=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,x+' vs '+y);
const plane={id:1,name:'field',n:[1,0,0],p:[0,0,0],width:2,height:2,force:42,depth:0};
const track=(s,kind='body',slot=0,actor=0)=>{
 const t={id:S.id(s),actor,kind,slot,name:kind,keys:[]};s.tracks.push(t);return t
};
async function fixture(n=1){
 const actors=[];
 for(let i=0;i<n;i++){
  const a=await actor(i*2,true,true);
  a.model.presets??=new Map();
  for(let j=0;j<2;j++)a.model.presets.set('morph'+j,[[j,.02,.01,0]]);
  a.samples=a.r.capsules.map(c=>({...c,radius:c.r,t:.5}));
  actors.push(a)
 }
 const w=createWorldKernel(true),messages=[];
 const p=create({actors,prepare(){for(const a of actors)w.ensure(a)}},w,m=>messages.push(m));
 return {w,p,actors,s:p.sheet,r:actors[0].r,messages}
}
test('C/R, Bezier handles, duplicated release, clamping and deletion retain complete intervals',()=>{
 const s=S.fresh([]),t=track(s),c=S.put(s,t,4,here);
 assert.equal(S.sample(t,3),null);
 const r=t.keys[1];r.v[0]=4;c.out=[0,1,0];r.in=[0,1,0];
 const v=S.sample(t,19).v;near(v[0],2);near(v[1],1.75);
 assert.equal(S.sample(t,34),null);
 const end=S.extend(s,t,r,65);assert.equal(r.type,'H');
 end.v[0]=8;assert.equal(S.sample(t,56).v[0],4);
 S.move(s,t,r,2);assert.equal(r.f,5);
 S.remove(t,r);S.put(s,t,20,here);
 assert.deepEqual(t.keys.map(k=>k.f),[4,20]);
 S.remove(t,c);assert.equal(t.keys.length,0);
 assert.throws(()=>S.put(s,t,9,here,'H'))
});
test('actor changes step at K, three independent scalars interpolate',()=>{
 const s=S.fresh([]),t=track(s,'actor');
 S.put(s,t,0,[0,0,1,2]);S.put(s,t,24,[1,2,.5,1]);
 assert.deepEqual(S.sample(t,12).v,[0,1,.75,1.5]);
 assert.equal(S.sample(t,24).v[0],1)
});
test('finite double-sided barriers stop a swept point and allow passage beyond edges',()=>{
 const q={p:[-.1,0,0],old:[.2,0,0],w:1};
 const f=()=>P.environment({r:{},samples:[{a:q,b:q,radius:.05,t:0}]},[plane],dt);
 const wall=f();assert.equal(wall(true).length,1);
 wall()();near(q.p[0],.05);
 q.old=[-.1,0,0];f()()();near(q.p[0],-.05);
 q.p=[.1,3,0];q.old=[-.1,3,0];f()()();near(q.p[0],.1);
 assert.ok(P.crosses(plane,[.5,0,0],[-.5,0,0]))
});
test('drag rises with depth, leaves outward travel alone and never reverses it',()=>{
 function ratio(x,d){
  const q={p:[x,0,0],old:[x+d,0,0],w:1};
  P.environment({r:{},samples:[{a:q,b:q,radius:.05,t:0}]},[{...plane,depth:.5}],dt);
  return (q.old[0]-x)/d
 }
 assert.ok(ratio(-.4,.02)<ratio(-.1,.02));assert.ok(ratio(-.4,.02)>0);
 near(ratio(-.2,-.02),1)
});
test('one passive endpoint follows its own actor, two bindings and a timed unbind survive a file roundtrip',async()=>{
 const {p,r,s,actors}=await fixture(2),host=actors[1].r;
 const e={...P.attach(host,host.top.p),id:S.id(s),actor:1};s.ends.push(e);
 for(const l of r.limits.slice(0,2)){
  const t=Object.assign(track(s),P.attach(r,l.d.p));
  S.put(s,t,0,here);S.bind(t,2,e.id);S.bind(t,11,0)
 }
 assert.deepEqual(S.validate(S.copy(s),p.cast),s);
 const bad=S.copy(s);bad.tracks[0].keys.pop();assert.throws(()=>S.validate(bad,p.cast));
 const mismatch=S.copy(s);mismatch.cast[0].vertices++;assert.throws(()=>S.validate(mismatch,p.cast));
 host.top.p[2]+=.32;
 for(const t of s.tracks){
  assert.deepEqual(p.sample(t,3).v.slice(0,3),host.top.p);
  assert.deepEqual(p.sample(t,11).v,here)
 }
 p.dispose()
});
test('independent clocks, simultaneous fingers, face mix, and return to the exact initial points',async()=>{
 const {p,r,s}=await fixture(),initial=r.snapshot().points;
 S.put(s,track(s,'digit'),0,[.6,.2]);
 S.put(s,track(s,'digit',1),0,[.23,0]);
 for(const k of ['morph0','morph1'])S.put(s,track(s,'face',k),0,[.75]);
 p.playing=true;p.tick(.1);near(p.frame,3);
 assert.deepEqual(r.snapshot().points,initial);
 p.playing=false;p.world=true;p.tick(.1);near(p.frame,3);
 assert.equal(r.hands.digits[0].curl,.6);assert.equal(r.hands.digits[1].curl,.23);
 assert.match(r.surface.presetName,/Anchor/);
 p.seek(30);p.tick(dt);assert.equal(r.surface.presetName,'');assert.equal(r.hands.digits[0].curl,0);
 p.reset();assert.deepEqual(r.snapshot().points,initial);
 p.tick(.05);assert.equal(p.frame,0);p.dispose()
});
test('active and passive switches preserve the host position and velocity, release keeps moving',async()=>{
 const {p,r,s,actors,w}=await fixture(),q=r.limits[0].d;
 q.old[0]-=.005;
 const before=r.snapshot().points;
 for(const enabled of [true,false,true]){
  P.handoff(actors[0],w,enabled);
  assert.equal(w.using(r),enabled);
  assert.deepEqual(r.snapshot().points,before)
 }
 const t=Object.assign(track(s),P.attach(r,q.p)),k=track(s,'actor');
 S.put(s,t,0,[...q.p,0,0,0,1]);t.keys[1].v[1]+=.25;
 for(const f of [0,20,46])S.put(s,k,f,[+(f!==20),1,.8,1.2]);
 p.playing=p.world=true;
 const heights=[];
 for(let i=0;i<120;i++){
  p.tick(dt*2);heights.push(q.p[1]);
  if(i===8||i===102)assert.equal(w.using(r),true);
  if(i===62)assert.equal(w.using(r),false);
  assert.ok(r.P.every(q=>q.p.every(Number.isFinite)))
 }
 assert.ok(heights[40]>heights[0]+.05);
 assert.ok(heights[62]>heights[84]+.035);
 p.dispose();assert.equal(r.drive.enabled,false)
});
test('persistent obstruction interrupts only the live catch and rewind can replay it',async()=>{
 const {p,r,s,messages}=await fixture(),q=r.limits[0].d;
 const t=Object.assign(track(s),P.attach(r,q.p));
 const goal=q.p.slice();goal[0]+=.5;
 S.put(s,t,0,[...goal,0,0,0,1]);
 s.planes.push({...plane,id:S.id(s),p:[q.p[0]+.10,q.p[1],q.p[2]],height:4});
 const contents=S.copy(s);
 p.world=true;
 for(let i=0;i<200&&!p.stops.size;i++)p.tick(dt);
 assert.ok(p.stops.has(t.id));assert.match(messages[0],/中断/);
 assert.deepEqual(s,contents);
 p.reset();assert.equal(p.stops.size,0);
 s.planes.length=0;p.world=true;p.tick(dt);assert.ok(p.sample(t));
 p.dispose()
});
test('below-baseline damping cannot accelerate free travel and friction removes no translation',()=>{
 const q=x=>({p:[x,0,0],old:[x,-.02,0],w:1});
 const l={a:q(0),b:q(1),c:q(2),d:q(3)},r={limits:[l]};
 const frozen=S.copy(r);
 P.losses(r,dt,2,2)();assert.deepEqual(r,frozen);
 l.a.old[1]=.1;const before=S.copy(r);
 P.losses(r,dt,0,0)();assert.deepEqual(r,before);
 P.losses(r,dt,2,2)();assert.ok(l.a.old[1]<.1);
 near(Object.values(l).reduce((s,a)=>s+a.old[1],0),.04)
});
for(const active of [false,true])test('incremental state anchors retain the prefix and match uninterrupted playback '+active,async()=>{
 const {p,r,s}=await fixture();
 s.end=45;
 S.put(s,track(s,'actor'),0,[+active,1,1,1]);
 const t=Object.assign(track(s),P.attach(r,r.limits[0].d.p));
 S.put(s,t,0,[...r.limits[0].d.p,0,0,0,1]);
 S.move(s,t,t.keys[1],15);t.keys[1].v[1]+=.15;
 S.put(s,t,25,[...r.limits[0].d.p,0,0,0,1]);t.keys.at(-1).v[1]+=.25;
 const bake=()=>{const from=p.cache.start(9.81);while(p.cache.busy)p.cache.run(100);return from};
 assert.equal(bake(),0);
 for(const k of t.keys)assert.ok(p.cache.memory.has(k.f));
 const old=p.cache.memory.get(15);
 t.keys.at(-1).v[1]+=.1;p.cache.update();
 assert.equal(p.cache.valid,25);assert.equal(bake(),25);
 assert.equal(old,p.cache.memory.get(15));
 const result=r.snapshot().points;
 p.cache.clear();bake();
 const diff=Math.max(...result.flatMap((x,i)=>x.slice(0,6).map((v,j)=>Math.abs(v-r.P[i][j<3?'p':'old'][j%3]))));
 assert.ok(diff<1e-5,'trajectory drift '+diff);
 s.planes.push({...plane,id:S.id(s)});p.cache.update();assert.equal(p.cache.valid,0);
 p.dispose()
});

test('orthographic picking and wall edits preserve depth, opposite corner and orthonormal axes',()=>{
 const c=anchorOrtho([0,0,3],[0,0,-1],[0,1,0],500,300,3);
 const [x,y]=c.project([.5,.7,0]),[origin,n]=anchorRay(c,x,y);
 near(origin[0],.5);near(origin[1],.7);near(origin[2],3);near(n[2],-1);
 const t={...plane,n:[0,0,1]},planeState=AnchorGizmo.begin(t);
 const move=(part,dx,dy)=>AnchorGizmo.move({cam:c,t,plane:planeState,part},c.move(dx,dy),dx,dy,false,
  {pose:{rotate:([a,b,z],_,angle)=>[a*Math.cos(angle)-b*Math.sin(angle),b*Math.cos(angle)+a*Math.sin(angle),z]}});
 move({mode:'corner',sign:[1,1]},25,-55);
 near(t.p[0]-t.width/2,-1);near(t.p[1]-t.height/2,-1);near(t.width,2.25);near(t.height,2.55);
 move({mode:'depth'},0,38);near(t.depth,.38);
 move({mode:'turn',axis:[0,0,1]},30,0);
 const [u,v]=P.planeBasis(t);near(u[0],Math.cos(.36));near(u[0]*v[0]+u[1]*v[1],0)
});
test('invalidation follows incoming interpolation, holds, endpoint binding and field edits',()=>{
 const s=S.fresh([]),t=track(s),e={...plane,id:S.id(s),offset:[0,0,0]};s.ends.push(e);
 S.put(s,t,3,here);S.put(s,t,13,here,'H');S.bind(t,7,e.id);
 const change=f=>{const next=S.copy(s);f(next,next.tracks[0]);return anchorInvalidation(s,next)};
 assert.equal(change(()=>{}),Infinity);
 assert.equal(change((_,t)=>t.keys[1].in=[0,1,0]),3);
 assert.equal(change((_,t)=>t.keys[2].v[0]=.1),13);
 t.keys[1].mode='hold';
 assert.equal(change((_,t)=>t.keys[2].v[0]=.1),33);
 assert.equal(change(next=>next.ends[0].offset[0]=1),7);
 assert.equal(change(next=>next.planes.push(plane)),0);
 assert.equal(change(next=>next.fps=60),0)
});
test('segment picks through mesh, simultaneous bends and old finger key widths can mix',async()=>{
 const {p,r,s}=await fixture(),tracks=[0,1].map(i=>track(s,'digit',i));
 tracks.forEach(t=>S.put(s,t,0,[.2,.1]));
 const a={actor:0,p,tool:'digit',item:tracks[0],draft:[.2,.1],channel:(_,i,j)=>tracks[j],
  write(t,v){t.keys[0].v=v;if(t===a.item)a.draft=v}};
 const h=anchorHandles(a),f=r.hands.digits[0];
 h.choose(tracks[0],0);h.choose(tracks[1],0,true);
 assert.equal(h.fingers().size,2);
 h.bend(h.groupValues(),.2,null,0);
 for(const t of tracks){
  near(t.keys[0].v[2],.2);near(S.sample(t,15).v[2],.1);
  assert.ok(r.hands.digits[t.slot].play.angles.every(j=>j.every(Number.isFinite)))
 }
 const pt=f.parts.at(-1).q;
 const c={hand:f.hand,project:q=>[(q[0]-pt[0])*2000,(q[1]-pt[1])*2000,1,2000]};
 const picked=h.digitAt(c,0,0,true);assert.equal(picked.part,-1);
 assert.deepEqual(S.validate(S.copy(s),p.cast),s);
 p.dispose()
});
test('face solo, composite and zero are paused visual edits with no timeline or body advance',async()=>{
 const {p,r,s}=await fixture(),t=track(s,'face','morph0');
 S.put(s,t,0,[.42]);S.put(s,track(s,'face','morph1'),0,[.7]);
 const before=r.snapshot().points;
 p.previewPose(0,'morph0');assert.equal(r.surface.presetName,'morph0');
 p.previewPose(0);assert.match(r.surface.presetName,/Anchor/);
 t.keys[0].v[0]=0;p.previewPose(0);assert.equal(r.surface.presetName,'morph1');
 assert.deepEqual(r.snapshot().points,before);assert.equal(p.frame,0);p.dispose()
});
for(const active of [false,true])test('24 fps checkpoints remain integral with a barrier, drag and restored velocity '+active,async()=>{
 const {p,r,s}=await fixture();
 s.fps=24;s.end=12;
 const x=r.top.p.slice();x[0]+=.15;
 s.planes.push({...plane,id:S.id(s),p:x},{...plane,id:S.id(s),depth:.32});
 const tr=track(s,'actor');S.put(s,tr,0,[+active,1,1,1]);S.put(s,tr,6,[+active,.85,1,1]);
 p.cache.start(9.81);while(p.cache.busy)p.cache.run(100);
 assert.equal(p.frame,12);assert.equal(p.cache.valid,12);assert.ok(p.cache.memory.has(6));
 const saved=p.cache.memory.get(6).actors[0].pose;
 assert.ok(p.cache.preview(6));
 assert.deepEqual(r.snapshot().points,saved.points);
 assert.ok(r.P.every(q=>q.p.every(Number.isFinite)));
 p.cache.clear();p.reset();p.world=p.playing=true;
 for(let i=0;i<60;i++)p.tick(dt);
 assert.equal(p.frame,12);assert.equal(p.cache.valid,12);assert.ok(p.cache.memory.has(6));p.dispose()
});

for(const active of [false,true])test('returning to C and H restores the recorded pose with the world running '+active,async()=>{
 const {p,r,s}=await fixture(),a=track(s,'actor');
 S.put(s,a,0,[+active,1,1,1]);
 const t=Object.assign(track(s),P.attach(r,r.limits[0].d.p));
 S.put(s,t,0,[...r.limits[0].d.p,0,0,0,1]);
 t.keys[1].v[0]+=.3;
 S.put(s,t,8,[...r.limits[0].d.p,0,0,0,1],'H');
 const digit=track(s,'digit',0);
 S.put(s,digit,0,[.5,.22,.1,0,0]);S.put(s,track(s,'face','morph0'),0,[.6]);
 p.cache.update(9.81);p.world=true;p.tick(.05);
 const measure=()=>{const q=r.snapshot();return [q.points,q.frames,q.fingers,r.surface.presetName]};
 const zero=structuredClone(measure());p.cache.mark(0);
 p.playing=true;
 for(let i=0;i<32;i++)p.tick(dt);
 const hold=structuredClone(measure());
 assert.equal(p.frame,8);assert.ok(p.cache.records.has(8));assert.equal(p.cache.valid,0);
 for(let i=0;i<45;i++)p.tick(dt);
 assert.notDeepEqual(measure(),hold);
 t.keys.at(-1).f+=4;p.cache.update(9.81);
 for(const [f,pose] of [[8,hold],[0,zero],[8,hold]]){
  p.world=true;p.seek(f);
  assert.ok(p.cache.preview(f));assert.equal(p.world,false);assert.equal(p.playing,false);
  p.tick(.05);assert.deepEqual(measure(),pose)
 }
 p.world=true;p.tick(.04);p.cache.mark(8);const updated=structuredClone(measure());
 p.cache.start(9.81,8);while(p.cache.busy)p.cache.run(100);
 assert.ok(p.cache.preview(8));assert.deepEqual(measure(),updated);
 p.cache.clear();assert.equal(p.cache.bytes,0);assert.equal(p.cache.records.size,0);
 p.dispose()
});

for(const active of [false,true])test('hand poses share a reference and ignore authoring order '+active,async()=>{
 const {p,r,s}=await fixture();
 S.put(s,track(s,'actor'),0,[+active,1,1,1]);
 const hands=['左','右'].map((side,i)=>{
  const slot=r.capsules.findIndex(c=>c.group===side+'掌');
  const t=Object.assign(track(s,'body',slot),{space:'chest',offset:[0,0,0],t:1});
  const l=P.hand(r,t);t.palm=l.tip.rotation.map(d=>P.space(r,t,d,true,true));
  const target=r.trunk.chest.p.map((x,j)=>x+(i?[-.38,.26,.21]:[.08,0,.18])[j]);
  const local=P.space(r,t,[...target,0,0,0,1],true);
  P.space(r,t,local).slice(0,3).forEach((x,j)=>near(x,target[j]));
  S.put(s,t,0,local);return t
 });
 S.validate(S.copy(s),p.cast);
 const row=hands.map(t=>[t,p.sample(t)]);
 const plan=P.solveIK(r,row);
 assert.equal(plan.errors.length,2);
 assert.deepEqual([...plan.points.values()],[...P.solveIK(r,row.reverse()).points.values()]);
 for(const {a,b,c,d} of r.limits){
  for(const [start,end] of [[a,b],[b,c],[c,d]]){
   const delta=plan.points.get(end).map((x,i)=>x-plan.points.get(start)[i]);
   near(Math.hypot(...delta),Math.hypot(...end.r.map((x,i)=>x-start.r[i])))
  }
 }
 const run=()=>{
  p.cache.clear();p.cache.start(9.81,16);while(p.cache.busy)p.cache.run(100);
  assert.equal(p.frame,16);return r.snapshot().points
 };
 const first=run();s.tracks.reverse();assert.deepEqual(run(),first);
 s.tracks=s.tracks.filter(t=>!t.space);assert.notDeepEqual(run(),first);
 p.dispose()
});

test('explicit C survives a roundtrip, subsequent edits roll only the last R forward',async()=>{
 const {p,r,s}=await fixture();
 for(const [kind,v] of [['body',here],['digit',[0,0]],['face',[0]]]){
  const t=track(s,kind,kind==='face'?'morph0':0);
  if(kind==='body')Object.assign(t,P.attach(r,r.top.p));
  assert.equal(S.record(s,t,0,v),null);
  S.record(s,t,0,v,'I');
  assert.equal(S.sample(t,0),null);
  assert.deepEqual(S.validate(S.copy(s),p.cast).tracks.at(-1).keys.map(k=>k.type),['C']);
  S.record(s,t,10,v);S.record(s,t,10,v);
  assert.equal(t.keys.map(k=>k.type).join(''),'CR');
  S.record(s,t,18,v);S.record(s,t,7,v);
  assert.equal(t.keys.map(k=>k.type).join(''),'CHHR');
  S.record(s,t,25,v,'I');S.record(s,t,30,v);
  assert.equal(t.keys.map(k=>k.type).join(''),'CHHRCR');
  S.validate(S.copy(s),p.cast)
 }
 p.dispose()
});
for(const active of [false,true])test('live pull runs without advancing the sheet or committing wall time '+active,async()=>{
 const {p,r,s}=await fixture();
 S.put(s,track(s,'actor'),0,[+active,1,1,1]);
 const t=Object.assign(track(s),P.attach(r,r.top.p));
 const before=r.snapshot().points,start=p.point(t),v=[...start,0,0,0,1];v[0]+=.24;
 S.record(s,t,0,v,'I');p.world=true;p.beginDrag(t);p.drag.v=v;
 for(let i=0;i<18;i++)p.tick(dt);
 assert.equal(p.frame,0);assert.notDeepEqual(p.point(t),start);
 p.endDrag();assert.deepEqual(r.snapshot().points,before);assert.equal(p.cache.valid,0);
 p.dispose()
});

test('mixed references preserve earlier hand keys and evaluate each endpoint in its own frame',async()=>{
 const {r,p,s}=await fixture();
 const poses=new Function('AnchorPhysics','AnchorSheet',read('desktop/anchor/pose')+';return anchorPoses')(P,S);
 const l=r.limits.find(l=>!l.isLeg),slot=r.capsules.findIndex(c=>c.a===l.c&&c.b===l.d);
 const t=Object.assign(track(s,'body',slot),{space:'chest',t:1,offset:[0,0,0],
  palm:l.tip.rotation.map(d=>P.space(r,{space:'chest'},d,true,true))});
 const a={p,item:t,space:'chest',base:l.tip.rotation};
 const ui=poses(a),start=[...l.d.p,0,0,0,1],dest=[.6,1.1,.35,0,0,0,1];
 ui.store(t,start,'I');const first=S.copy(t.keys[0]);
 p.frame=24;a.space='world';ui.store(t,dest,'edit');
 assert.equal(first.pending,true);delete first.pending;
 assert.deepEqual(S.copy(t.keys[0]),first);
 assert.deepEqual(t.keys[1].v,dest);
 const before=p.sample(t,12).v;
 p.frame=12;a.space='root';ui.store(t,before,'edit');
 near(p.sample(t,12).v[0],before[0]);
 S.validate(S.copy(s),p.cast);
 for(const q of r.P)q.p[0]+=.3;
 near(p.sample(t,0).v[0],start[0]+.3);
 near(p.sample(t,12).v[0],before[0]+.3);
 near(P.worldKey(r,t,t.keys[2]).v[0],dest[0]);
 assert.deepEqual(t.keys.map(k=>k.space),['chest','root','world']);
 p.dispose()
});
