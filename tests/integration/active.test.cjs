const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs');
const {kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
for(const portable of [false,true])test('active stance and recovery '+(portable?'portable':'native'),async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 // The loader fixture normally has a head-only triangle. Extend its bounds to the soles.
 model.data[1]=0;
 const r=new Function('model',kernel(portable)+';return rig(model)')(model);
 const steps=n=>{for(let i=0;i<n;i++)r.step(1/120,9.8)};
 const height=()=>r.top.p[1];
 assert.equal(r.drive.enabled,false);
 r.drive.enabled=true;
 const h=height();
 steps(240);
 assert.ok(height()>.8*h);
 const arms=r.limits.filter(l=>!l.isLeg);
 const spread=()=>arms.reduce((sum,l)=>sum+Math.abs(l.c.p[0]-l.a.p[0]),0);
 const relaxed=spread();
 const saved=r.snapshot();
 r.drive.enabled=false;r.restore(saved);
 assert.equal(r.drive.enabled,true);
 const rest=r.top.p.slice();
 r.push([0,0,1]);steps(12);
 const deviation=()=>Math.hypot(...rest.map((x,i)=>x-r.top.p[i]));
 const displaced=deviation();steps(240);
 assert.ok(displaced>.01&&deviation()<displaced);
 const feet=r.limits.filter(l=>l.isLeg).map(l=>l.c);
 const start=feet.map(f=>f.p.slice());
 r.push([2.4,1,0]);steps(20);
 assert.ok(r.drive.arms>.35);
 assert.equal(r.drive.phase,'step');
 assert.ok(feet.some((f,i)=>f.p[1]>start[i][1]+.025));
 const walking=structuredClone(r.snapshot());
 steps(40);assert.ok(spread()>relaxed+.08);
 steps(120);assert.ok(r.drive.arms<.1);
 const end=feet.map(f=>f.p.slice());
 assert.equal(r.drive.phase,'stand');
 assert.ok(feet.every((f,i)=>f.p[0]>start[i][0]+.09));
 r.restore(walking);steps(160);
 for(let i=0;i<2;i++)assert.ok(Math.abs(feet[i].p[0]-end[i][0])<.003);
 r.restore(walking);
 r.pose.freeze(r.top);steps(3);assert.equal(r.drive.phase,'free');assert.equal(r.drive.plan,null);
 r.drive.autoRise=false;
 r.reset();steps(120);r.push([0,0,6]);steps(300);
 assert.equal(r.drive.phase,'fallen');assert.ok(height()<.55*h);
 r.drive.autoRise=true;
 const states=new Set();
 let midRise;
 const palms=r.limits.filter(l=>!l.isLeg).map(l=>l.d);
 let planted=false;
 for(let i=0;i<510;i++){
  steps(1);states.add(r.drive.phase);
  if(r.drive.phase==='plant'&&palms.some(a=>a.p[1]<=a.floor+.015))planted=true;
  if(r.drive.phase==='support')assert.ok(planted);
  if(!midRise&&r.drive.phase==='rising')midRise=structuredClone(r.snapshot())
 }
 assert.ok(states.has('support')&&states.has('gather')&&states.has('rising'));
 assert.ok(height()>.8*h);
 r.restore(midRise);r.pose.freeze(r.top);steps(3);
 assert.equal(r.drive.rise,null);assert.equal(r.drive.phase,'free');
 r.reset();steps(180);assert.ok(height()>.8*h);
 r.push([0,0,-6]);const phases=new Set();
 for(let i=0;i<640;i++){steps(1);phases.add(r.drive.phase)}
 assert.ok(phases.has('brace')&&phases.has('rising'));
 assert.ok(height()>.8*h);
 r.reset();steps(150);
 const chest=r.trunk.chest,origin=chest.p.slice();
 const midpoint=()=>feet.reduce((sum,f)=>sum+f.p[0],0)/2;
 const from=midpoint();
 let cycles=0,last=null;
 for(let i=0;i<360;i++){
  r.step(1/120,9.8,{a:chest,target:[origin[0]+i*.003,origin[1],origin[2]]});
  if(i<20)assert.notEqual(r.drive.phase,'follow');
  if(r.drive.phase==='follow'&&r.drive.plan&&last!==r.drive.plan){
   cycles++;last=r.drive.plan
  }
  assert.ok(height()>.7*h)
 }
 assert.ok(cycles>=2&&midpoint()>from+.6);
 steps(130);const stopped=midpoint();steps(120);
 assert.ok(Math.abs(midpoint()-stopped)<.04);
 assert.equal(r.drive.plan,null);
 // Count actual changes of lead foot, ignoring small ankle jitter.
 r.reset();steps(150);
 const at=chest.p.slice();
 let lead=0,passes=0,travel=0;
 for(let i=0;i<410;i++){
  const before=feet.map(f=>f.p[2]);
  r.step(1/120,9.8,{a:chest,target:[at[0],at[1],at[2]+i*.004]});
  const gap=feet[0].p[2]-feet[1].p[2];
  if(Math.abs(gap)>.09&&Math.sign(gap)!==lead){
   lead=Math.sign(gap);passes++
  }
  travel+=Math.max(...feet.map((f,j)=>f.p[2]-before[j]));
 }
 assert.ok(passes>=4&&travel>1.4);
 steps(180);
 assert.ok(height()>.8*h&&Math.abs(feet[0].p[2]-feet[1].p[2])<.1);
 r.drive.enabled=false;steps(300);assert.ok(height()<.55*h);
});

for(const portable of [false,true])test('POV recovery borrows one arm and releases it '+(portable?'portable':'native'),async t=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=new Function('model',kernel(portable)+';return rig(model)')(model);
 r.drive.enabled=true;r.drive.autoRise=true;
 const shoulder=r.limits.find(l=>!l.isLeg).a;
 const roll=t.mock.method(Math,'random',()=>0);
 for(const far of [false,true]){
  r.reset();roll.mock.resetCalls();
  let eye=null,held=0;
  for(let i=-120;i<720;i++){
   if(i===0)r.push([0,0,-6]);
   if(r.drive.rise&&!eye)eye=[shoulder.p[0]+(far?2:.42),1.54,shoulder.p[2]+.25];
   if(held>=10)eye=[4,1.54,2];
   r.step(1/120,9.8,null,null,null,eye);
   if(r.drive.phase==='assisted')held++;
   assert.ok(Number.isFinite(r.top.p[1]));
  }
  assert.equal(roll.mock.callCount(),far?0:1);
  assert.equal(held,far?0:10);
  assert.equal(r.drive.phase,'stand');
 }
});

test('sustained head contact bows in stance and all carry styles, then relaxes',async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const {rig,makeCarry}=new Function(kernel()+';return {rig,makeCarry}')();
 const r=rig(model),eye=[0,1.62,1.2];
 r.drive.enabled=true;
 for(const style of [null,'cradle','upright','lying','prone']){
  r.reset();
  const carry=style?makeCarry(r,style):null;
  carry?.attach();
  const run=(n,pet)=>{for(let i=0;i<n;i++){
   carry?.step(1/120,eye,[1,0,0],1.45);
   if(pet!==null)r.action.touch(r.top.p,pet);
   r.step(1/120,9.8,null,null,carry,eye);
   assert.ok(r.top.p.every(Number.isFinite));
  }};
  run(160,false);
  assert.equal(r.action.bow,0);
  const before=r.top.p.slice();
  run(10,true);assert.equal(r.action.bow,0);
  run(130,true);
  assert.ok(r.action.bow>.95,style);
  if(!carry)assert.ok(r.top.p[2]>before[2]+.01);
  run(130,null);assert.ok(r.action.bow<.01);
 }
});

test('side rest waits for a settled roll and stops on turning back',async t=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const {rig,makeCarry}=new Function(kernel()+';return {rig,makeCarry}')();
 const r=rig(model),eye=[0,1.62,1.2];
 r.drive.enabled=true;
 let roll=.1;
 t.mock.method(Math,'random',()=>roll);
 for(const style of ['lying','prone']){
  r.reset();
  const c=makeCarry(r,style);c.attach();
  let head=false,body=false,leg=false;
  const tick=(pins=null)=>{
   c.step(1/120,eye,[1,0,0],1.45);
   r.step(1/120,9.8,null,null,c,c.view.eye,pins);
   head ||= Math.abs(r.action.headKey)>.05;
   body ||= Math.abs(c.idlePose?.shift)>.12;
   leg ||= c.idlePose?.curl>.12;
   assert.ok(r.top.p.every(Number.isFinite))
  };
  for(let i=0;i<420;i++)tick();
  assert.ok(!c.restMotion&&!c.idlePose);
  c.tilt=style==='lying'?1:-1;
  for(let i=0;i<710&&!c.restMotion?.duration;i++)tick();
  assert.equal(c.restMotion.wrap,false);
  if(style==='lying'){
   c.allowWrap=true;
   for(let i=0;i<1300&&!c.restMotion.wrap;i++)tick();
   assert.equal(c.restMotion.wrap,true);
  }
  const arms=r.limits.filter(l=>!l.isLeg);
  assert.equal(c.restMotion.arm,arms[0].a.p[1]>arms[1].a.p[1]?0:1);
  for(let i=0;i<150;i++)tick();
  if(style==='lying'){
   c.allowWrap=false;tick();
   assert.ok(!c.restMotion.wrap&&c.restMotion.time<0);
   assert.ok(c.idlePose);

  }
  for(let i=0;i<320&&!leg;i++)tick();
  assert.ok(head&&body&&leg,JSON.stringify({style,head,body,leg,pose:c.idlePose}));
  c.tilt=0;tick();assert.equal(c.restMotion,null);assert.equal(c.idlePose,null);
  roll=.8
 }
});

test('hand pull turns the shoulders toward the lead with and without G',async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=new Function('model',kernel()+';return rig(model)')(model);
 r.drive.enabled=true;
 const arms=r.limits.filter(l=>!l.isLeg);
 for(const sign of [1,-1]){
  r.reset();
  for(let i=0;i<160;i++)r.step(1/120,9.8);
  const arm=arms.find(l=>l.a.r[0]*sign>0),drag={a:arm.d};
  const start=drag.a.p.slice();
  for(let i=0;i<420;i++){
   drag.target=[start[0]+sign*i*.0035,1.13,0];
   if(sign<0){drag.arms=[arm];drag.eye=[drag.target[0]-.8,1.6,0]}
   r.step(1/120,9.8,drag,null,null,drag.eye)
  }
  const [a,b]=arms.map(l=>l.a).sort((a,b)=>b.r[0]-a.r[0]);
  const facing=()=>sign*(b.p[2]-a.p[2])/(a.r[0]-b.r[0]);
  assert.ok(facing()>.55,'turn while following '+facing());
  for(let i=0;i<90;i++)r.step(1/120,9.8);
  assert.ok(facing()>.35,'retain turn on release '+facing())
 }
});
