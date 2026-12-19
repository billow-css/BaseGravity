'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {kernel,read}=require('./kernel.cjs'),fixture=require('./pmx-fixture.cjs');
const api=new Function([kernel(),read('src/pmx'),read('hybrid/app/face'),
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
