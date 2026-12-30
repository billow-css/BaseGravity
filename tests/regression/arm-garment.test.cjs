'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel}=require('../fixtures/kernel.cjs');

// A sleeve and a crossing arm, each skinned to its own segment. Include a
// second bone resolving to the same segment to exercise PMX twist helpers.
function sample(build,{label='Jacket',joint=0,glove=-1}={}){
 const point=(y,z)=>({r:[0,y,z],p:[0,y,z],old:[0,y,z],w:1,radius:.068});
 const limb=(group,z)=>({a:point(.85,z),b:point(1.15,z),r:.068,group});
 const arm=limb('左臂',0),other=limb('右臂',-.18),leg=limb('右腿',-.28);
 const waist=point(.7,-.2),neck=point(1.3,-.2);
 const active=[arm,arm,other,{a:waist,b:neck},{a:arm.b,b:point(1.3,0)},arm];
 const body=[arm.a,arm.b,other.a,other.b,leg.a,leg.b,waist,neck,active[4].b];
 const m=active.flatMap(()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
 const data=[],faces=[],mats=[];
 function panel(name,z,bone){
  const first=data.length/16,start=faces.length;
  for(let y=0;y<3;y++)for(let x=0;x<3;x++){
   const j=first+3*y+x;
   data.push((x-1)*.026,.974+y*.026,z,0,0,1,0,0,bone,1,0,0,bone?1:.45,bone?0:.55,0,0);
   if(x<2&&y<2)faces.push(j,j+1,j+3,j+3,j+1,j+4)
  }
  mats.push({label:name,start,size:faces.length-start,tex:-1,color:[1,1,1,1]})
 }
 panel(label,.09,joint);
 if(glove>=0)panel('Glove',.079,glove);
 const model={nv:data.length/16,data:new Float32Array(data),faces:new Uint32Array(faces),mats};
 const r={skin:()=>m,body,P:body,active,capsules:[other,arm,leg],trunk:{waist},
  top:{},limits:[],tails:[],chains:[],pose:{fixed:new Set()}};
 const s=build(model,r);
 s.settings.g=0;
 function place(segment,z){
  for(const q of [segment.a,segment.b]){
   q.old=q.p.slice();q.p[2]=z
  }
  s.sync();s.display(true);
  return s.pt(4)[2]
 }
 return {s,mats,arm,other,leg,m,place}
}

for(const portable of [false,true]){
 const build=new Function(kernel(portable)+';return hybridSurface')();
 test('weighted sleeves follow their arm through a crossing and a deep elbow bend '+portable,()=>{
  for(const label of ['Jacket','袖','上衣','Uniform']){
   const {s,place,arm,other,leg}=sample(build,{label});
   assert.equal(s.backend,portable?'portable':'wasm');
   assert.ok(Math.abs(place(other,.082)-.09)<1e-5);
   assert.ok(Math.abs(place(leg,.082)-.09)<1e-5);
   const near=place(arm,.032);
   assert.ok(near>.098&&near<.109,label+' '+near);
   const deep=place(arm,.067);
   assert.ok(deep>.09&&deep<=.108001);
   for(const id of [1,3,5,7]){
    const delta=Math.hypot(...s.pt(id).map((v,k)=>v-s.pt(4)[k]));
    assert.ok(delta<.037,'sharp edge '+delta)
   }
   assert.ok(Math.abs(place(arm,0)-.09)<1e-5)
  }
 });
 test('crossing arms do not lift the chest panel of the same coat '+portable,()=>{
  const {arm,other,place}=sample(build,{joint:3});
  assert.ok(Math.abs(place(arm,.07)-.09)<1e-5);
  assert.ok(Math.abs(place(other,.08)-.09)<1e-5)
 });
 test('long gloves support the cuff without adding cloth to the palm '+portable,()=>{
  const {s,mats,m}=sample(build,{glove:5});
  const plain=sample(build).s;
  assert.equal(s.clothCount,plain.clothCount);
  m[94]=.023;s.sync();s.display(false);
  assert.ok(s.pt(4)[2]>=.1049);
  assert.ok(Math.abs(s.pt(13)[2]-.102)<.00001);
  mats[1].hidden=true;s.display(false);
  assert.ok(Math.abs(s.pt(4)[2]-.09)<1e-5);
  mats[1].hidden=false;s.display(false);
  assert.ok(s.pt(4)[2]>=.1049);
  for(const bone of [2,4]){
   const hand=sample(build,{glove:bone});
   hand.m[bone*16+14]=.023;hand.s.sync();hand.s.display(false);
   assert.ok(Math.abs(hand.s.pt(4)[2]-.09)<1e-5)
  }
 })
}
