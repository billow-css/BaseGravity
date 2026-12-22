'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read}=require('./kernel.cjs'),{actor,modules}=require('./world-fixture.cjs');
const {P,S,poses,add,sub,len,axes,unit,dot,applyR,J}=new Function([
 modules,...['sheet','ik','physics','pose'].map(s=>read('desktop/anchor/'+s)),
 'return {P:AnchorPhysics,S:AnchorSheet,poses:anchorPoses,add,sub,len,axes,unit,dot,applyR,J:jointCalibration}'
].join('\n'))();
const dist=(a,b)=>len(sub(a,b));
function near(a,b,tol=1e-6){assert.ok(Math.abs(a-b)<tol,a+' vs '+b)}
async function fixture(){
 const a=await actor(0,true,true),r=a.r;
 const [left,leg,right,other]=r.limits;
 r.reset(leg.c.floor-leg.c.p[1]);r.surface.reset();
 function pick(name,delta=[0,0,0],turn){
  const slot=typeof name==='string'?r.capsules.findIndex(c=>P.control(r,c)===name):name;
  const t={name:String(name),kind:'body',slot,t:+(name!=='骨盆'),offset:[0,0,0],actor:0,keys:[]};
  if(typeof name==='string'){
   t.space=name==='骨盆'?'world':name.endsWith('脚')?'root':'chest';
   t.palm=P.basis(r,r.capsules[slot]).map(v=>P.space(r,t,v,true,true))
  }
  const v=[...add(P.point(r,t),delta),0,0,0,1];
  return [t,{v,turn:turn&&S.turnXYZ(turn)}]
 }
 const move=(sol,q)=>dist(sol.points.get(q),q.p);
 return {r,a,pick,move,left,right,leg,other}
}
test('all six controls and the elbow and knee use a common full-body pose',async()=>{
 const {r,pick,move,left,leg,other}=await fixture();
 const before=structuredClone(r.snapshot());
 const names=['左手','右手','左脚','右脚','骨盆','头部'];
 assert.deepEqual([...new Set(r.capsules.map(c=>P.control(r,c)).filter(Boolean))].sort(),names.sort());
 const arm=P.solveIK(r,[pick('左手',[0,.35,.1])]);
 assert.ok(move(arm,left.b)>.08&&move(arm,left.a)>.02&&move(arm,r.trunk.chest)>.01&&move(arm,r.trunk.pelvis)>.01);
 assert.ok(arm.errors[0].gap<.032);
 const elbow=P.solveIK(r,[pick(r.capsules.findIndex(c=>c.b===left.b),[0,.15,.15])]);
 assert.ok(move(elbow,left.a)>.02&&move(elbow,left.b)>.16);
 const knee=P.solveIK(r,[pick(r.capsules.findIndex(c=>c.b===leg.b),[0,.08,.22])]);
 assert.ok(move(knee,leg.b)>.15&&move(knee,other.d)<.005);
 const foot=P.solveIK(r,[pick('左脚',[0,.22,.2])]);
 assert.ok(foot.errors[0].gap<.035&&move(foot,leg.b)>.07&&move(foot,other.d)<.005);
 const hip=P.solveIK(r,[pick('骨盆',[0,-.19,.02])]);
 assert.ok(move(hip,r.trunk.pelvis)>.15&&move(hip,leg.b)>.15);
 for(const q of [leg.c,leg.d,other.c,other.d])assert.ok(move(hip,q)<.004);
 const head=P.solveIK(r,[pick('头部',[.2,0,0])]);
 assert.ok(move(head,r.top)>.15&&move(head,r.trunk.chest)>.03);
 for(const chain of r.chains){
  const q=chain.nodes[0],base=chain.base.a;
  near(dist(head.points.get(q),head.points.get(base)),dist(q.p,base.p))
 }
 assert.deepEqual(r.snapshot(),before)
});
test('far goals keep the intent, planted feet, fixed lengths and the current hinge side',async()=>{
 const {r,pick,move,leg,other}=await fixture();
 const goal=pick('左手',[2,1,1]),copy=structuredClone(goal);
 const plan=P.solveIK(r,[goal]);
 assert.ok(plan.errors[0].gap>1);assert.deepEqual(goal,copy);
 for(const q of [leg.c,leg.d,other.c,other.d])assert.ok(move(plan,q)<.01);
 for(const l of r.limits){
  const [A,B,C,D]=[l.a,l.b,l.c,l.d].map(q=>plan.points.get(q));
  near(dist(A,B),l.l1);near(dist(B,C),l.l2);near(dist(C,D),l.tip.end.length);
  const u=unit(sub(B,A)),v=unit(sub(C,B));
  assert.ok(Math.acos(Math.min(1,dot(u,v)))<=(l.isLeg?J.knee:J.elbow)[1]+1e-5)
 }
 goal[1].v[6]=0;assert.equal(P.solveIK(r,[goal]),null)
});
test('simultaneous chest turn, hand to chest and wave are invariant to track order',async()=>{
 const {r,pick,left,right}=await fixture(),chest=r.trunk.chest;
 const rows=[pick('左手',sub(add(chest.p,[.08,.01,.18]),left.d.p)),
  pick('右手',sub(add(chest.p,[-.38,.26,.21]),right.d.p)),
  pick(r.capsules.findIndex(c=>c.a===chest&&c.b===chest),[0,0,0],[0,25,0])];
 const sol=P.solveIK(r,rows);
 assert.deepEqual([...sol.points.values()],[...P.solveIK(r,rows.slice().reverse()).points.values()]);
 assert.ok(sol.errors.every(e=>e.gap<.035));
 const s=sol.errors.find(e=>e.t===rows[0][0]);
 assert.ok(dist(s.target,rows[0][1].v.slice(0,3))>.025);
 near(dist(sol.points.get(chest),sol.points.get(left.d)),Math.hypot(.08,.01,.18),.018)
});
test('view axes give a signed roll, a palm half-turn uses the forearm and a neck turn is bounded',async()=>{
 const {r,pick,left,move}=await fixture(),c={rightV:axes[0],upV:axes[1],forwardV:[0,0,-1]};
 const roll=S.turnRoll(null,c,Math.PI/2);
 near(dist(applyR(P.rotationFrame(roll),axes[1]),axes[0]),0);
 const q=S.turnView(roll,c,25,-18);near(Math.hypot(...q),1);
 for(const pitch of [90,-90]){
  const start=S.turnXYZ([27,pitch,14]);
  const end=S.turnXYZ(S.angles(start));
  near(Math.abs(start.reduce((n,x,i)=>n+x*end[i],0)),1)
 }
 const flip=P.solveIK(r,[pick('左手',[0,0,0],[180,0,0])]);
 assert.ok(flip.errors[0].angle<.18&&move(flip,left.d)<.008);
 assert.ok(Math.abs(flip.rolls.get(left.tip))>.35&&Math.abs(flip.rolls.get(left.tip))<=J.plainRoll[1]+1e-6);
 r.configureParts({'头颈':{range:25}});
 const tilt=P.solveIK(r,[pick('头部',[0,0,0],[0,0,80])]);
 const ribs=r.active.find(s=>s?.a===r.trunk.waist&&s.b===r.trunk.upper[3]);
 const facing=dot(tilt.frames.get(ribs)[1],tilt.frames.get(r.cranium)[1]);
 assert.ok(Math.acos(facing)<.24&&tilt.errors[0].angle>.1)
});
test('preview survives switching controls and a failed draw without writing points, dynamics or velocity',async()=>{
 const {r,a,pick}=await fixture(),[t,s]=pick('左脚',[0,.19,.2]),[u,v]=pick('右手',[0,.3,.18]);
 const p={frame:0,sheet:S.fresh([]),actors:[a],sample:()=>null};
 p.sheet.tracks.push(t);
 const edit={p,actor:0,item:t,preview:true,draft:s.v,base:P.basis(r,r.capsules[t.slot])};
 const ui=poses(edit);
 ui.store(t,s.v,'I');
 const before=structuredClone(r.snapshot()),sample=()=>r.body.map(q=>q.p.slice());
 const first=ui.render(sample);
 assert.notDeepEqual(first,sample());
 edit.item=u;edit.draft=v.v;
 assert.deepEqual(ui.render(sample),first);
 edit.staged=true;edit.turn=S.turnXYZ([0,0,20]);
 assert.throws(()=>ui.render(()=>{throw Error('paint')}),/paint/);
 assert.deepEqual(r.snapshot(),before);assert.equal(edit.ik,null);
 assert.equal(p.frame,0);assert.equal(p.sheet.tracks.length,1);assert.equal(t.keys.length,1)
});
test('local turns follow the torso, a later world turn stays put and an older delta remains readable',async()=>{
 const {r,a,pick}=await fixture(),[t,s]=pick('头部',[0,0,0],[0,0,32]);
 const cast=[{caps:r.capsules.length}],p={frame:0,sheet:S.fresh(cast),actors:[a]};
 t.id=S.id(p.sheet);p.sheet.tracks.push(t);
 const edit={p,actor:0,item:t,space:'chest',turn:s.turn,base:P.basis(r,r.capsules[t.slot])};
 const ui=poses(edit);ui.store(t,s.v,'I');
 const first=S.copy(t.keys[0].turn);p.frame=12;edit.space='world';ui.store(t,s.v,'edit');
 assert.deepEqual(t.keys[0].turn,first);
 assert.deepEqual(S.validate(S.copy(p.sheet),cast),p.sheet);
 const q=S.turnXYZ([0,45,0]),R=P.rotationFrame(q);
 for(const x of r.P)x.p=applyR(R,x.p);
 const [local,world]=t.keys.map(k=>P.worldKey(r,t,k));
 near(dist(local.turn.slice(0,3),applyR(R,first)),0);
 assert.deepEqual(world.turn,s.turn);
 S.sample(t,0,k=>P.worldKey(r,t,k)).turn.forEach((x,i)=>near(x,local.turn[i],1e-12));
 delete t.keys[0].localTurn;
 assert.deepEqual(P.worldKey(r,t,t.keys[0]).turn,first)
});
test('zero strength remains passive and an off-centre pick rotates about a stable frame',async()=>{
 const {r,a,pick}=await fixture(),[t]=pick(0);
 t.offset=[.03,.02,.08];
 const p={actors:[a],sheet:S.fresh([]),frame:0},edit={p,turn:S.turnXYZ([0,35,0])};
 const v=[...P.point(r,t),0,0,0,1];
 const ui=poses(edit);
 ui.store(t,v,'I');
 const initial=P.solveIK(r,[[t,{a:t.keys[0],v,turn:edit.turn}]]);
 assert.ok(initial.errors[0].gap<.02);
 assert.equal(P.solveIK(r,[[t,{v:[...v.slice(0,6),0],turn:edit.turn}]]),null);
 const saved=S.copy(t.keys[0].basis);
 r.cranium.rotation=P.rotationFrame(edit.turn);
 ui.store(t,v,'edit');assert.deepEqual(t.keys[0].basis,saved)
});
test('a mesh pick retains its local contact, curve, strength and turn across a model transform',async()=>{
 const {r,a,left}=await fixture(),cast=[{caps:r.capsules.length}];
 const p={actors:[a],frame:0,sheet:S.fresh(cast)};
 const t=P.modelTrack(r,P.attach(r,add(left.b.p,[.01,.02,.03])),0);
 assert.equal(t.space,'root');assert.equal(P.isPose(t),false);
 t.id=S.id(p.sheet);p.sheet.tracks.push(t);
 const start=P.point(r,t),turn=S.turnXYZ([21,13,9]),edit={p,space:t.space,turn,base:P.basis(r,r.capsules[t.slot])};
 const ui=poses(edit),v=[...start,.1,.9,.2,1.3];
 const c=ui.store(t,v,'I');c.out=[.07,.02,.08];const before=P.worldKey(r,t,c);
 assert.ok(dist(c.v,start)>.1);near(dist(before.v,start),0);
 p.frame=15;ui.store(t,[...add(start,[.13,.17,.2]),0,0,0,1],'edit');
 p.frame=8;const sample=()=>S.sample(t,p.frame,k=>P.worldKey(r,t,k)).v;
 const mid=sample();ui.store(t,mid,'edit');near(dist(mid,sample()),0);
 const shift=[2,.6,-.3],R=P.rotationFrame(S.turnXYZ([0,68,0]));
 for(const q of r.P)q.p=add(shift,applyR(R,q.p));
 const current=P.worldKey(r,t,t.keys[0]);
 near(dist(sample(),add(shift,applyR(R,mid))),0);
 near(dist(current.v,add(shift,applyR(R,start))),0);
 near(dist(current.v.slice(3,6),applyR(R,v.slice(3,6))),0);
 near(dist(current.turn,applyR(R,turn)),0);
 near(dist(current.out,applyR(R,before.out).map(x=>x*8/15)),0);
 assert.equal(current.v[6],1.3);
 const end={...P.attach(r,r.top.p),actor:0,id:S.id(p.sheet)};
 p.sheet.ends.push(end);S.bind(t,8,end.id);
 assert.deepEqual(S.validate(S.copy(p.sheet),cast),p.sheet)
});
test('a pelvis anchor uses the per-actor entry frame and cannot chase itself',async()=>{
 const {r,pick}=await fixture(),[part]=pick('骨盆');
 const R=P.rotationFrame(S.turnXYZ([0,-43,0]));
 for(const q of r.P)q.p=add([7,1,2],applyR(R,q.p));
 const ref=P.setOrigin(r),t=P.modelTrack(r,part,0,false);
 assert.equal(t.space,'origin');assert.ok(P.isPose(t));
 const local=[.1,-.21,.13],target=P.space(r,t,local);
 near(dist(target,add(ref.p,applyR(ref.R,local))),0);
 for(const q of r.P)q.p=add(q.p,[.35,.4,.1]);
 near(dist(P.space(r,t,local),target),0);
 near(dist(P.space(r,t,target,true),local),0);
 const second=await fixture();P.setOrigin(second.r,structuredClone(ref));
 near(dist(P.space(second.r,t,local),target),0)
});
test('switching an old world mesh track to model space converts only the confirmed frame',async()=>{
 const {a,r,left}=await fixture(),cast=[{caps:r.capsules.length}];
 const p={actors:[a],frame:0,sheet:S.fresh(cast)};
 const t={...P.attach(r,left.c.p),actor:0,kind:'body',keys:[],id:S.id(p.sheet)};
 p.sheet.tracks.push(t);
 const edit={p,turn:S.turnXYZ([11,0,-8]),base:P.basis(r,r.capsules[t.slot])},ui=poses(edit);
 const v=[...P.point(r,t),0,0,0,1];ui.store(t,v,'I');p.frame=9;ui.store(t,v,'edit');
 const old=S.copy(t.keys[0]);edit.space='root';ui.store(t,v,'edit');
 assert.deepEqual(t.keys[0],old);assert.equal(t.space,'world');assert.equal(t.keys[1].space,'root');
 for(const q of r.P)q.p=add(q.p,[1,0,0]);
 assert.deepEqual(P.worldKey(r,t,t.keys[0]).v,v);
 near(dist(P.worldKey(r,t,t.keys[1]).v,add(v,[1,0,0])),0);
 assert.deepEqual(S.validate(S.copy(p.sheet),cast),p.sheet)
});
test('picking a second anchor on a posed character applies the pelvis transform exactly once',async()=>{
 const {r,a,pick,left}=await fixture(),[part]=pick('骨盆');
 P.setOrigin(r);
 const hip=P.modelTrack(r,part,0,false);
 const p={frame:0,sheet:S.fresh([]),actors:[a],sample:()=>null,endDrag(){}};
 const edit={p,actor:0,item:hip,preview:true,space:hip.space,base:P.basis(r,r.capsules[hip.slot]),
  turn:S.turnXYZ([0,18,0]),sync(){},stagePose(){this.staged=true},render(){}};
 const ui=poses(edit);p.sheet.tracks.push(hip);
 ui.store(hip,[...add(r.trunk.pelvis.p,[.12,-.11,.05]),0,0,0,1],'I');
 const {hit,t}=ui.render(()=>{
  const hit=add(left.b.p,[.02,.02,.01]);
  return {hit,t:P.modelTrack(r,P.attach(r,hit),0)}
 });
 edit.item=t;edit.space=t.space;edit.turn=null;
 edit.draft=[...P.point(r,t),0,0,0,1];
 ui.seed(t,hit);
 assert.ok(dist(edit.draft,hit)>.04);
 const visible=()=>ui.render(()=>edit.ik.get(t)?.target||edit.visibleDraft);
 near(dist(visible(),hit),0);
 edit.staged=true;
 near(dist(visible(),hit),0,2e-4);
 ui.change(t,'world');
 near(dist(visible(),hit),0,2e-4);
 ui.change(t,'root');
 near(dist(visible(),hit),0,.001)
});
test('the R trial follows the moving actor without changing the frozen draft',async()=>{
 const {r,left}=await fixture(),reference=P.reference(r,{space:'root'});
 const v=[...left.d.p,0,0,0,1],turn=S.turnXYZ([2,29,0]);
 const edit={v,space:'root',turn,reference,base:left.tip.rotation};
 const before=structuredClone(edit),shift=[2,.1,1],R=P.rotationFrame(S.turnXYZ([0,60,0]));
 for(const q of r.P)q.p=add(shift,applyR(R,q.p));
 const trial=P.trial(r,edit);
 near(dist(trial.v,left.d.p),0);near(dist(trial.turn,applyR(R,turn)),0);
 trial.base.forEach((d,i)=>near(dist(d,applyR(R,edit.base[i])),0));
 assert.deepEqual(edit,before);assert.deepEqual(P.trial(r,{v,space:'world'}).v,v)
});
test('a re-picked hand continues its own take across C0 R30 C73 H95 R115',async()=>{
 const {r,left}=await fixture(),sheet=S.fresh([]),slot=r.capsules.findIndex(c=>c.b===left.d);
 const t=P.modelTrack(r,{slot,t:.75,offset:[.01,0,.05],name:'palm'},0);
 t.id=S.id(sheet);sheet.tracks.push(t);
 const point=[.25,.18,.13,0,0,0,1];
 for(const [f,how] of [[0,'I'],[30,'edit'],[73,'I'],[95,'edit'],[115,'edit']]){
  const found=S.bodyTrack(sheet.tracks,0,slot,f);
  assert.equal(found,t);S.record(sheet,found,f,point,how)
 }
 assert.deepEqual(t.keys.map(k=>k.type+k.f),['C0','R30','C73','H95','R115']);
 assert.equal(S.bodyTrack(sheet.tracks,1,slot,73),undefined);
 assert.equal(S.bodyTrack(sheet.tracks,0,slot+1,73),undefined);
 const old=t.keys.map((k,i)=>({...t,id:i+1,keys:[k]})).filter((_,i)=>i===2||i===3);
 const first={...t,keys:t.keys.slice(0,2)},tracks=[first,...old],copy=S.copy(tracks);
 assert.equal(S.lanes(tracks).length,1);
 assert.equal(S.bodyTrack(tracks,0,slot,115,first),old[1]);
 assert.equal(S.bodyTrack(tracks,0,slot,15,old[1]),first);
 assert.equal(S.lanes([...tracks,{...first,id:6}]).length,2);
 assert.deepEqual(tracks,copy)
});
test('the active shoulder and elbow motor only takes local arm tracks, preserving the world grip',async()=>{
 const {r,pick}=await fixture(),left=pick('左手',[0,.32,.02]),right=pick('右手',[.15,.3,.12]);
 left[0].contact=true;
 const motion=P.armMotion(r,[left,right]);
 assert.equal(motion.packet[0],512|1|4);
 assert.equal(motion.packet.length,83);
 assert.ok(motion.packet.every(Number.isFinite));
 assert.deepEqual(motion.driven,new Set([left[0],right[0]]));
 left[1].v[6]=.35;
 assert.equal(P.armMotion(r,[left]).packet[1],.35);
 left[1].v[6]=0;assert.equal(P.armMotion(r,[left]),undefined);
 left[1].v[6]=1;
 left[1].space='world';right[1].endpoint=2;
 assert.equal(P.armMotion(r,[left,right]),undefined)
});

test('F pins only the selected anchor for one second and retimes the release without editing the original curve',async()=>{
 const {r,pick}=await fixture();
 for(const fps of [24,30,60]){
  const s=S.fresh([{caps:r.capsules.length}]);s.fps=fps;
  const [t,a]=pick('左手'),[other]=pick('右手');
  for(const row of [t,other]){
   row.id=S.id(s);s.tracks.push(row);
   S.record(s,row,0,a.v,'I');S.record(s,row,120,[.1,.4,.1,0,0,0,1])
  }
  const before=S.copy(s),point=P.point(r,t),pair=S.pin(s,t,30,point);
  const [c,end]=pair;
  assert.equal(c.f,30);assert.equal(end.f,30+fps);
  assert.deepEqual(c.v,end.v);assert.notEqual(c.v,end.v);
  assert.equal(S.sample(other,31).pin,undefined);
  const check=()=>S.validate(S.copy(s),s.cast);
  check();assert.equal(S.sample(t,29).pin,undefined);
  assert.deepEqual(S.sample(t,30,()=>{throw Error('must not project a world pin')}).v.slice(0,3),point);
  assert.equal(S.sample(t,end.f-.001).pin,true);
  assert.equal(S.sample(t,end.f).pin,undefined);
  assert.equal(S.record(s,t,33,a.v,'edit'),null);
  assert.throws(()=>S.pin(s,t,40,point));
  assert.throws(()=>S.extend(s,t,end,150));
  S.move(s,t,end,108);assert.equal(end.f,108);assert.equal(c.f,30);
  assert.deepEqual(end.v.slice(0,3),point);
  S.move(s,t,end,14);assert.equal(end.f,31);
  S.move(s,t,end,78);
  S.setPin(pair,[.1,.3,.5]);
  assert.deepEqual(c.v,end.v);assert.deepEqual(c.v.slice(0,3),[.1,.3,.5]);
  end.v[1]+=.1;assert.throws(check);S.setPin(pair,point);
  const tail=S.pin(s,t,295,point);
  assert.equal(tail[1].f,300);
  S.move(s,t,end,300);assert.equal(end.f,294);check();
  S.remove(t,tail[0]);S.remove(t,end);assert.deepEqual(s,before)
 }
});
