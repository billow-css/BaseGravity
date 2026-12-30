'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const dt=1/120;
function setup(portable=false,twists=false){
 const api=new Function([kernel(portable),read('engine/formats/pmx/pmx'),read('src/explore/interaction/active-grip'),
  read('runtime/physics/world-data'),read('engine/physics/world/world-map'),read('engine/physics/world/world'),
  'return {parsePMX,rig,createWorldKernel,hybridSurface,sub,unit,dot,len,applyR,add,mul,cross}'].join('\n'))();
 const model=api.parsePMX(fixture(1,1,0,2));
 if(twists)for(const [name,parent] of [['腕',4],['手',5]]){
  const start=model.bones[parent],id=model.bones.length;
  const bone={label:'左'+name+'捩',english:'',parent,pos:start.pos.slice(),inherit:-1};
  model.bones.push(bone,{...bone,label:bone.label+'１',inherit:id,inheritWeight:.36})
 }
 const r=api.rig(model),arms=r.limits.filter(t=>!t.isLeg);
 return {...api,r,arms,model}
}
function flat({r,arms,add}){
 // Rotate the whole bind pose onto its back. Start both elbows straight.
 for(const q of r.P){q.p=[q.r[0],.14+q.r[2],-q.r[1]];q.old=q.p.slice()}
 for(const [i,{a,b,c,d,l1,l2,tip,upper}] of arms.entries()){
  const sign=i?-1:1;
  upper.rotation=[[1,0,0],[0,0,-1],[0,1,0]];
  b.p=add(a.p,[sign*l1,0,0]);c.p=add(b.p,[sign*l2,0,0]);
  d.p=add(c.p,[sign*tip.end.length,0,0]);
  for(const q of [b,c,d])q.old=q.p.slice()
 }
 r.pose.freeze(r.trunk.chest);r.pose.freeze(r.trunk.pelvis)
}
for(const portable of [false,true])test('supine two-hand drag turns the elbow planes and releases without unwinding '+portable,()=>{
 const api=setup(portable),{r,arms,unit,sub,dot,add,len,applyR}=api;
 flat(api);
 for(let i=0;i<310;i++){
  const angle=Math.min(1,i/108)*Math.PI/2;
  const pulls=arms.map(({a,c,d,l1,l2,tip},k)=>{
   const q=k?c:d,L=l2+(k?0:tip.end.length);
   return {a:q,target:add(a.p,[(k?-1:1)*(l1+Math.cos(angle)*L),q.radius-a.p[1],-Math.sin(angle)*L])}
  });
  r.step(dt,9.8,i<172?{...pulls[0],pair:pulls[1]}:null);
  if(i!==171&&i!==309)continue;
  for(const {a,b,c,d,l1,l2,upper,fold} of arms){
   const x=unit(sub(b.p,a.p)),y=unit(sub(c.p,b.p));
   assert.ok(Math.abs(x[0])>.88&&y[2]<-.94,'upper arm out and forearm toward head');
   assert.ok(Math.abs(dot(x,y))<.32&&dot(y,applyR(upper.rotation,fold))>.91);
   assert.ok(Math.abs(len(sub(b.p,a.p))-l1)<.006&&Math.abs(len(sub(c.p,b.p))-l2)<.006);
   assert.ok(d.p[1]<d.radius+.025);
  }
 }
 const saved=r.snapshot(),skin=r.skin().slice();
 r.reset();r.restore(saved);assert.deepEqual(r.skin(),skin)
});
test('a backwards load does not flip a straight elbow around the upper arm',()=>{
 const api=setup(),{arms,r,sub,dot,add,applyR,unit}=api;
 flat(api);
 const {a,b,c,d,upper,fold}=arms[0],target=add(d.p,[0,-.075,0]);
 for(let i=0;i<120;i++){
  r.step(dt,0,{a:d,target});
  const f=applyR(upper.rotation,fold);
  assert.ok(f[1]>.85&&dot(f,unit(sub(c.p,b.p)))>-.055);
  assert.ok(Math.abs(unit(sub(b.p,a.p))[0])>.9)
 }
});
test('PMX arm and forearm twist weights distribute independent rotations without moving the elbow',()=>{
 const api=setup(false,true),{r,arms,model,applyR,unit,sub,dot,cross}=api;
 const {a,b,c,upper,tip,u,fold,parent}=arms[0];
 const upperAxis=unit(sub(b.p,a.p)),foreAxis=unit(sub(c.p,b.p));
 const turn=(m,x,t)=>m.map(v=>r.pose.rotate(v,x,t));
 upper.rotation=turn(upper.rotation,upperAxis,1.3);
 tip.twist=-.8;
 const skin=r.skin(),rotation=id=>[0,4,8].map(k=>Array.from(skin.slice(id*16+k,id*16+k+3)));
 const angle=(p,q,x)=>Math.atan2(dot(x,cross(p,q)),dot(p,q));
 assert.equal(model.bones[4].label,'左腕');
 for(const [first,axis,base,twist] of [[13,u,rotation(4),1.3],[15,foreAxis,parent.rotation,-.8]]){
  for(const [id,weight] of [[first,1],[first+1,.36]]){
   const from=applyR(base,fold),to=applyR(rotation(id),fold);
   assert.ok(Math.abs(angle(from,to,axis)-twist*weight)<.001);
   assert.ok(dot(applyR(rotation(id),axis),axis)>.9999)
  }
 }
 assert.ok(dot(applyR(upper.rotation,fold),applyR(rotation(13),fold))>.9999)
});
test('2.0 passive floor pose accepts sequential hand pulls on both sides without fallback',()=>{
 const {r,model,arms,createWorldKernel,hybridSurface,dot,sub,unit,add,mul}=setup();
 const w=createWorldKernel();r.surface=hybridSurface(model,r,[]);r.surface.reset();
 w.select(2,{actors:[{r,model}]});r.push([0,0,-2.25]);
 const step=drag=>{r.step(dt,9.8,drag);assert.ok(w.using(r),w.reason(r))};
 for(let i=0;i<360;i++)step();
 assert.ok(r.trunk.torso()[2][1]>.85);
 for(const [i,{a,d,l1,l2,tip}] of arms.entries()){
  const start=d.p.slice(),rot=r.trunk.torso();
  for(let j=0;j<240;j++){
   const target=add(add(a.p,mul(rot[0],i?-l1:l1)),mul(rot[1],l2+tip.end.length));
   target[1]=d.radius;
   step({a:d,target:add(start,mul(sub(target,start),Math.min(1,j/135)))})
  }
 }
 for(let i=0;i<240;i++)step();
 for(const {a,b,c} of arms){
  const y=unit(sub(c.p,b.p));
  assert.ok(dot(y,r.trunk.torso()[1])>.83);
  assert.ok(Math.abs(dot(y,unit(sub(b.p,a.p))))<.48)
 }
});
test('floor contact rolls a resting palm gently and keeps a frozen hand or an explicit aim in control',()=>{
 const {arms,r,add,mul,unit,cross,applyR,dot}=setup(false,true);
 const {c,d,tip}=arms[0],axis=tip.end.axis;
 const flatPalm=unit(cross(axis,[0,0,1]));
 tip.palm=r.pose.rotate(flatPalm,axis,1.15);
 const base=tip.rotation.map(v=>r.pose.rotate(v,[0,0,1],-Math.atan2(axis[1],axis[0])));
 c.p=[0,.068,0];d.p=add(c.p,mul(applyR(base,axis),tip.end.length));
 function step(){
  const before=tip.twist;
  tip.rotation=base;r.orientPalms(dt);
  assert.ok(Math.abs(tip.twist-before)<=4.5*dt+1e-8&&Math.abs(tip.twist)<=1.97)
 }
 for(let i=0;i<96;i++)step();
 assert.ok(dot(applyR(tip.rotation,tip.palm),applyR(base,flatPalm))>.99);
 r.pose.freeze(c);
 const held=tip.twist;
 tip.toEye=applyR(base,r.pose.rotate(flatPalm,axis,1.65));
 for(let i=0;i<48;i++)step();
 assert.equal(tip.twist,held);
 r.pose.thaw();for(let i=0;i<108;i++)step();
 assert.ok(dot(applyR(tip.rotation,tip.palm),tip.toEye)>.99);
 tip.toEye=null;c.p[1]=d.p[1]=1;
 for(let i=0;i<150;i++)step();
 assert.equal(tip.twist,0)
});
