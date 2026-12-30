'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('../fixtures/kernel.cjs'),fixture=require('../fixtures/pmx-fixture.cjs');
const api=new Function([kernel(),read('engine/formats/pmx/pmx'),read('src/ui/components/face'),
 'let sim,dirty;return {parsePMX,rig,hybridSurface,mouthTarget,moveFace,faceHandle,set:r=>sim=r}'].join('\n'))();
const right=[1,0,0],up=[0,1,0];
const view={rightV:right,upV:up,forwardV:[0,0,-1],project:([x,y,z])=>[x*1000,-y*1000,2-z,1000],
 move:(x,y)=>[x/1000,-y/1000,0]};
function setup(){
 const m=api.parsePMX(fixture(1,1,0,2,[
  ['jawOpen',3,1,0,[0,-.04,0]],['mouthLeft',3,1,0,[.025,0,0]],
  ['mouthSmileLeft',3,1,2,[.01,.025,0]],['mouthPucker',3,1,2,[0,0,-.018]],
  ['mask',4,1,1,[0,.05,0]]
 ]),true);
 const r=api.rig(m),s=r.surface=api.hybridSurface(m,r,[]);
 r.reset(0);s.reset();api.set(r);
 function hit(a,b,c){
  const w=[a,b,c],ids=[0,1,2];
  const p=ids.map(k=>ids.reduce((v,i)=>v+w[i]*s.pt(i)[k],0));
  return {ids,w,p}
 }
 return {r,s,hit}
}
test('mouth picking uses hit barycentrics, not a projected handle or mask location',()=>{
 const {s,hit}=setup();
 const fixed=hit(0,1,0),a=hit(.5,.5,0),b=hit(0,.5,.5);
 assert.equal(api.mouthTarget(0,0,fixed),null);
 const left=api.mouthTarget(0,0,a).corner,right=api.mouthTarget(0,0,b).corner;
 assert.equal(left.kind,'lip');assert.deepEqual(left.point(),a.p);
 assert.ok(left.shapes.jawopen&&!right.shapes.jawopen);
 assert.ok(right.shapes.mouthsmileleft&&!left.shapes.mouthsmileleft);
 assert.equal(s.faceRegion({ids:[3],w:[1]}),null);
 s.configureFields(['自定义微笑']);
 assert.ok(s.faceRegion(fixed).custom);
 s.configureFields([]);assert.equal(s.faceRegion(fixed),null)
});
test('authored range varies across one triangle, combines directions and leaves excess travel to traction',()=>{
 const {s,hit}=setup();
 const a=hit(.9,.1,0),b=hit(.4,.6,0);
 function drag(h,x,y){
  const handle=s.faceRegion(h),d=api.faceHandle(handle,0,0,view);
  api.moveFace(d,x,y);return d
 }
 const near=drag(a,0,7),w=s.jaw.target;
 assert.ok(w>.1&&w<.4);
 near.corner.set(0,0);
 const far=drag(b,0,7);assert.ok(s.jaw.target>w*1.8);
 far.corner.set(0,0);
 const d=drag(a,6,8);
 assert.ok(d.corner.shapes.mouthleft.target>.1&&s.jaw.target>.1);
 assert.deepEqual(d.pull.start,a.p);
 api.moveFace(d,100,400);
 assert.ok(d.pull.start[1]-d.pull.target[1]>.35);
 assert.ok(Object.values(d.corner.shapes).reduce((n,o)=>n+o.target,0)<=1.000001);
 for(let i=0;i<30;i++)s.advance(1/120,true);
 d.corner.set(0,0);assert.ok(s.jaw.x>0&&s.jaw.target===0);
 for(let i=0;i<170;i++)s.advance(1/120,true);
 assert.equal(s.jaw.x,0)
});
test('depth morph responds in profile, shared lip channel survives the first release',()=>{
 const {s,hit}=setup(),h=s.faceRegion(hit(0,.15,.85));
 h.dragMeters(.01,0,[0,0,1],up);assert.ok(h.shapes.mouthpucker.target>.4);
 h.set(0,0);
 const a=s.faceRegion(hit(.85,.15,0)),b=s.faceRegion(hit(.7,.3,0));
 a.dragMeters(0,-.018,right,up);b.dragMeters(0,-.008,right,up);
 const peak=s.jaw.target;a.set(0,0);
 assert.ok(s.jaw.target<peak&&s.jaw.target>0);
 b.set(0,0);assert.equal(s.jaw.target,0)
});

// Face and mask are disconnected. The mask is stored at 1/10 size inside
// the head and a preset unfolds it to 2 mm in front of the lip triangles.
function foldedMask(build){
 const data=[],faces=[],mats=[],cover=[],jaw=[],extra=[];
 const top={r:[0,1,0],p:[0,1,0],radius:.12},bone={a:top,b:top,rotation:[right,up,[0,0,1]]};
 const rig={scale:.5,active:[bone],top,cranium:bone,body:[top],capsules:[],limits:[],chains:[],tails:[],
  skin:()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]};
 for(const layer of [0,1]){
  const start=faces.length;
  for(const center of (layer?[0,.08]:[0,.08,-.08])){
   for(const [dx,y] of [[-.004,-.004],[.004,-.004],[0,.004]]){
    const i=faces.length,x=center+dx,f=layer?.1:1;
    data.push(x*f,1+y*f,layer?0:.1,0,0,1,0,0,0,0,0,0,1,0,0,0);
    faces.push(i);jaw.push([i,0,-.02,0]);
    if(layer){
     cover.push([i,x*1.8,y*1.8,.204]);
     extra.push([i,0,0,.006])
    }
   }
  }
  mats.push({label:layer?'Overlay':'Face',start,size:faces.length-start,color:[1,1,1,1],tex:-1})
 }
 const presets=new Map([['cover',cover],['extra',extra],['BG:blend',[...cover,...extra]]]);
 const s=build({nv:faces.length,data:new Float32Array(data),faces:new Uint32Array(faces),mats,
  expressionCatalog:[{slot:'mask',key:'cover'}],presets,jaw},rig);
 const hit=x=>s.pick([x,1,1],[0,0,-1]);
 function step(n){for(let j=0;j<n;j++)s.advance(1/120,false);s.display(false)}
 return {s,hit,step,mats}
}
for(const portable of [false,true]){
 const build=portable?new Function(kernel(true)+';return hybridSurface')():api.hybridSurface;
 const mode=portable?'portable':'wasm';
 test('unfolded mask and skin share pressure and slide in preset space · '+mode,()=>{
  const {s,hit,step,mats}=foldedMask(build);
  s.settings.radius=.04;
  assert.equal(s.faceRegion(hit(0)).kind,'lip');
  assert.ok(s.setPreset('cover'));
  assert.equal(hit(0).m,mats[1]);
  assert.equal(s.faceRegion(hit(0)),null);
  assert.equal(s.faceRegion(hit(-.08)).kind,'lip');
  const c=s.start(hit(0));step(25);
  assert.ok(c.s.head&&s.compression>.009);
  assert.ok(Math.abs(s.pt(9)[2]-s.pt(0)[2]-.002)<1e-6);
  assert.ok(s.out[12*4+3]<s.compression*.4);
  assert.equal(hit(0).m,mats[1]);
  s.slide(hit(.08));assert.notEqual(s.hook,c);
  step(32);
  assert.ok(s.out[12*4+3]>.009);
  assert.ok(Math.abs(s.pt(12)[2]-s.pt(3)[2]-.002)<1e-6);
  s.end();step(180);
  assert.equal(s.active,false);assert.equal(s.pt(0)[2],s.base[2]);
  s.setPreset('');assert.equal(s.faceRegion(hit(0)).kind,'lip')
 });
 test('changing a blended mask refreshes held and migrated contacts · '+mode,()=>{
  const {s,hit,step}=foldedMask(build);
  s.settings.radius=.025;
  s.start(hit(0));step(22);
  assert.ok(s.out[9*4+3]<.0001);
  s.setPreset('BG:blend',1,['cover','extra']);
  assert.equal(s.faceRegion(hit(0)),null);
  assert.ok(Math.abs(s.pt(9)[2]-s.pt(0)[2]-.005)<1e-6);
  s.end();
  const state=structuredClone(s.captureDynamics());
  s.reset();s.applyDynamics(state);
  s.setPreset('cover',.5);
  assert.ok(s.out[9*4+3]<.003&&s.out[3]>.006);
  s.setPreset('cover',1);
  assert.ok(Math.abs(s.pt(9)[2]-s.pt(0)[2]-.002)<1e-6)
 })
}
