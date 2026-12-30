const {test}=require('node:test');
const assert=require('node:assert/strict');
const {read}=require('../fixtures/kernel.cjs');
const {actor,createWorldKernel,dt,modules}=require('../fixtures/world-fixture.cjs');
const gesture=new Function('module',[
 modules,read('engine/nerve/control/nerve-arms'),read('src/explore/interaction/gestures'),'return exploreGesture'
].join('\n'))();
const eye=[0,1.6,1.2];

async function standing(){
 const a=await actor(0,false,true),{r}=a,w=createWorldKernel(true);
 w.bind(a);r.drive.enabled=true;
 for(let i=0;i<240;i++)r.step(dt,9.81);
 const arms=r.limits.filter(l=>!l.isLeg);
 const hand=arms[1].d;
 const grip={a:hand,arms:[arms[1]],other:arms[0],target:hand.p.map((v,i)=>v+[0,.22,.27][i])};
 return {r,arms,grip}
}

test('Explore sends real partial poses to the active solver, keeping the rest of the body free',async()=>{
 for(const [kind,mask] of [['reach',4],['wave',1],['nod',32],['hug',5]]){
  const {r,arms}=await standing();
  const cue=gesture(r,kind,null,eye);
  const frame=cue.sample(dt);
  assert.equal(frame.packet[0],mask);
  assert.ok(frame.packet.every(Number.isFinite));
  r.hands.digits.forEach((f,j)=>{
   const i=arms.findIndex(l=>l.d===f.hand);
   assert.equal(!!frame.digits[j],!!(mask&(1<<(i*2))))
  });
  const z=r.top.p[2],hands=arms.map(l=>l.d.p.slice());
  r.extensions.exploreMotion=cue.sample;
  for(let i=0;i<(kind==='hug'?185:85);i++)r.step(dt,9.81);
  assert.ok(cue.age>.6);
  if(kind==='nod')assert.ok(r.top.p[2]>z+.02);
  else if(kind==='wave')assert.ok(arms[0].d.p[1]>hands[0][1]+.32);
  else for(const i of kind==='hug'?[0,1]:[1])assert.ok(arms[i].d.p[2]>hands[i][2]+.16);
  assert.equal(r.pose.fixed.size,0);
  assert.equal(r.action.clip,null);
  cue.sample(cue.duration);
  assert.equal(cue.sample(dt),null)
 }
});

test('Explore waves with only the unheld arm and yields on a grip change or manual control',async()=>{
 const {r,arms,grip}=await standing();
 assert.equal(gesture(r,'hug',grip,eye),null);
 const cue=gesture(r,'wave',grip,eye);
 assert.equal(cue.arm,arms[0]);
 assert.equal(cue.sample(dt,grip).packet[0],1);
 r.extensions.exploreMotion=cue.sample;
 const y=arms[0].d.p[1];
 for(let i=0;i<90;i++)r.step(dt,9.81,grip);
 assert.ok(arms[0].d.p[1]>y+.28);
 assert.equal(r.drive.phase,'follow');
 assert.equal(cue.sample(dt,null),null);
 grip.pair={a:arms[0].d};
 assert.equal(cue.sample(dt,grip),null);
 for(const [obj,key] of [[r.action,'clip'],[r.extensions,'bake'],[r.extensions,'anchorMotion']]){
  const original=obj[key];obj[key]={};
  assert.equal(gesture(r,'wave',null,eye),null);
  obj[key]=original
 }
 r.action.response=false;
 assert.equal(gesture(r,'wave',null,eye),null);
 r.action.response=true;r.drive.enabled=false;
 assert.equal(gesture(r,'wave',null,eye),null)
});
