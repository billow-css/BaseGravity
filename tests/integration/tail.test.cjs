const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs');
const {kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const distance=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]));
for(const portable of [false,true])test('curved tail returns after release and stays above floor '+(portable?'portable':'native'),async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 for(let i=0;i<=9;i++){
  const pos=[0,.87-.16*Math.sin(.36*i),-.13-.077*i];
  model.bones.push({english:'',label:i?'tail'+(i+1):'tail',parent:i?model.bones.length-1:0,pos})
 }
 const r=new Function('model',kernel(portable)+';return rig(model)')(model);
 const t=r.tails,tip=t.at(-1);
 assert.equal(t.length,10);
 const chain=r.chains.find(c=>c.kind==='尾巴');
 chain.floorContact=false;assert.equal(chain.floorContact,false);
 chain.floorContact=true;
 assert.equal(chain.nodes[0].mass,0);assert.equal(chain.nodes[0].inv,0);
 for(const node of chain.nodes.slice(1)){
  assert.ok(node.mass>0);assert.ok(Math.abs(node.inv*node.mass-1)<1e-12)
 }
 const expected=chain.nodes.slice(1).reduce((sum,node,i)=>{
  const a=chain.nodes[i],radius=(a.radius+node.radius)*.5;
  return sum+150*Math.PI*radius*radius*node.l
 },0);
 assert.ok(Math.abs(chain.nodes.reduce((sum,node)=>sum+node.mass,0)-expected)<1e-12);
 const tick=drag=>{
  r.step(1/120,9.8,drag);
  for(let i=1;i<t.length;i++){
   assert.ok(Math.abs(distance(t[i].p,t[i-1].p)-t[i].l)<1e-5);
   assert.ok(t[i].p[1]>=t[i].floor-1e-5)
  }
 };
 r.drive.enabled=true;
 for(let i=0;i<155;i++)tick();
 const tail=chain;
 const error=()=>distance(tip.p,t[0].p.map((x,j)=>x+tail.base.rotation.reduce((s,v,k)=>s+v[j]*(tip.r[k]-t[0].r[k]),0)));
 const target=tip.p.map((v,j)=>v+[.53,.28,.19][j]);
 for(let i=0;i<90;i++)tick({a:tip,target});
 const pulled=error();assert.ok(pulled>.24);
 for(let i=0;i<200;i++)tick();
 assert.ok(error()<pulled*.4);
 r.drive.enabled=false;
 for(let i=0;i<270;i++)tick()
});

test('a seated palm can brush a grounded tail and release without whipping the tip',async t=>{
 t.mock.method(Math,'random',()=>.25);
 const {rig,hybridSurface}=require('../fixtures/posture-kernel.cjs')();
 const {r}=await require('../fixtures/tail-fixture.cjs')(.115,{rig,hybridSurface});
 const dt=1/120,hip=r.origin()[1],legs=r.limits.filter(l=>l.isLeg);
 Object.assign(r.drive,{enabled:true,armTrial:true,predictSteps:true,legTrial:true,coordinate:true,adaptive:true});
 for(const q of r.body){
  const [x,y,z]=q.r;
  q.p=legs.some(l=>[l.b,l.c,l.d].includes(q))?[x,.12+z,hip-y]:[x,.12+y-hip,z];
  q.old=q.p.slice()
 }
 const run=drag=>r.step(dt,9.8,drag);
 for(let i=0;i<440;i++)run();
 assert.equal(r.drive.phase,'sit');
 const nodes=r.tails,contact=nodes[4],tip=nodes.at(-1);
 const arms=r.limits.filter(l=>!l.isLeg);
 const hand=arms.map(l=>l.d).sort((a,b)=>distance(a.p,contact.p)-distance(b.p,contact.p))[0];
 const start=hand.p.slice(),goal=contact.p.slice(),rest=tip.p.slice();
 goal[1]=Math.max(hand.radius,contact.p[1]+contact.radius*.5);
 let close=Infinity,displaced=0,peak=0,late=0;
 for(let i=0;i<960;i++){
  const u=Math.min(1,i/150),target=start.map((v,j)=>v+(goal[j]-v)*u);
  if(i>300)target[2]+=.09*Math.sin(2*Math.PI*Math.min(1,(i-300)/180));
  const prev=tip.p.slice(),palm=hand.p.slice();
  run(i<630?{a:hand,target}:null);
  close=Math.min(close,distance(hand.p,contact.p));
  displaced=Math.max(displaced,distance(tip.p,rest));
  peak=Math.max(peak,distance(tip.p,prev));
  if(i>820)late=Math.max(late,distance(hand.p,palm),distance(tip.p,prev));
  for(let j=1;j<nodes.length;j++){
   assert.ok(Math.abs(distance(nodes[j].p,nodes[j-1].p)-nodes[j].l)<1e-5);
   assert.ok(nodes[j].p[1]>=nodes[j].floor-1e-5)
  }
 }
 assert.ok(close<hand.radius+contact.radius+.035,'missed tail: '+close);
 assert.ok(displaced>.015,'no tail response: '+displaced);
 assert.ok(peak<.025,'whip: '+peak);
 assert.ok(late<.004,'continued shaking: '+late);
 assert.equal(r.drive.phase,'sit')
})
