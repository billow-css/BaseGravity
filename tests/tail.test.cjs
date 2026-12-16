const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('./fixtures.cjs');
const {kernel}=require('./kernel.cjs');
global.window={};global.self=global;require('../desktop/loaders.js');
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
