'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('../fixtures/fixtures.cjs'),{kernel}=require('../fixtures/kernel.cjs');
global.window={};global.self=global;require('../../runtime/loaders/loaders.js');
const {rig,makeCarry,hybridSurface}=new Function(kernel()+';return {rig,makeCarry,hybridSurface}')();

// An open skirt with a coarsely triangulated hem. The waistband follows
// the hips and the lower rows partly follow the thigh on their own side.
function skirt(model){
 const data=[],faces=[];
 for(let row=0;row<=10;row++)for(let i=0;i<32;i++){
  const t=row/10,a=i*Math.PI/16,x=Math.cos(a),z=Math.sin(a),w=.25+.75*(1-t)**2;
  data.push((.25+.05*t)*x,.83-.40*t,(.16+.035*t)*z,x,0,z,0,0,0,x>=0?8:14,0,0,w,1-w,0,0);
  if(row<10){
   const k=row*32+i,j=row*32+(i+1)%32;
   faces.push(k,j,k+32,j,j+32,k+32)
  }
 }
 return {...model,data:new Float32Array(data),nv:data.length/16,faces:new Uint32Array(faces),
  mats:[{label:'Skirt',start:0,size:faces.length,tex:-1,color:[1,1,1,1]}]}
}

test('reclined right roll with a leg drape keeps skirt vertices and triangle centres clear',async t=>{
 t.mock.method(Math,'random',()=>.4);
 const {model}=await window.readAsset(new File([glb(1)],'actor.vrm'));
 model.data[1]=0;
 const r=rig(model),mesh=skirt(model),s=hybridSurface(mesh,r);
 r.surface=s;r.drive.enabled=true;
 const carry=makeCarry(r,'lying'),dt=1/120,eye=[0,1.62,1.2];
 carry.attach();carry.allowWrap=true;
 const legs=r.capsules.filter(c=>c.group.endsWith('腿'));
 const frame=()=>{
  for(let step=0;step<2;step++){
   s.advance(dt,true);carry.step(dt,eye,[1,0,0],1.45);
   r.step(dt,9.8,null,null,carry,carry.view.eye)
  }
  s.sync();s.floorContacts(2*dt);s.display(true)
 };
 let overlap=0,lift=0;
 function sample(p){
  for(const {a,b,r} of legs){
   const x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const u=p[0]-a.p[0],v=p[1]-a.p[1],w=p[2]-a.p[2];
   const t=Math.min(1,Math.max(0,(x*u+y*v+z*w)/(x*x+y*y+z*z)));
   overlap=Math.max(overlap,r-Math.sqrt((u-t*x)**2+(v-t*y)**2+(w-t*z)**2))
  }
 }
 s.sync();s.display(true);
 for(let i=0;i<210;i++)frame();
 carry.tilt=1;
 for(let i=0;i<120&&!carry.idlePose;i++)frame();
 assert.ok(carry.idlePose&&legs.length);
 carry.sideCue={kind:'leg',tilt:1,time:carry.age};
 for(let i=0;i<318;i++){
  frame();
  if(carry.idlePose?.drape)lift++;
  const points=Array.from({length:mesh.nv},(_,k)=>s.pt(k));
  for(const p of points)sample(p);
  for(let k=0;k<mesh.faces.length;k+=3){
   const a=points[mesh.faces[k]],b=points[mesh.faces[k+1]],c=points[mesh.faces[k+2]];
   sample([(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3,(a[2]+b[2]+c[2])/3])
  }
 }
 assert.ok(lift>120);
 assert.ok(overlap<.001,'peak sampled overlap in mm: '+1000*overlap)
});
