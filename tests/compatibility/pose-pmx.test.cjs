'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {solveLeg,motion,binding,turn}=require('../../engine/animation/motion/pmx-motion.cjs');
const {norm,sub,add}=require('../../engine/animation/motion/geometry.cjs');
const {skin}=require('../../tools/experiments/animation/preview-skin.cjs');
const close=(a,b,t=1e-7)=>assert.ok(norm(sub(a,b))<t,a+' ≠ '+b);
const I=[0,0,0,1],zero=[0,0,0],s=Math.SQRT1_2;
const quarter={q:[0,0,s,s]};
test('knee keeps its frame across straight, folded and above-hip ankle targets',()=>{
 const a=zero,b=[0,-.4,.015],c=[0,-.8,0];
 let last;
 for(let i=0;i<=240;i++){
  const t=i/240,target=[.04*Math.sin(12*t),t-.85,0];
  const p=solveLeg(a,b,c,a,I,target);
  close(turn(p.thigh,b),p.knee);
  close(add(p.knee,turn(p.shin,sub(c,b))),p.ankle);
  assert.ok(p.knee[2]>=-1e-8);
  if(last)assert.ok(norm(sub(p.knee,last))<.05);
  last=p.knee
 }
 const goal=[0,-.58,.16];
 close(solveLeg(a,b,c,a,I,goal).ankle,goal);
 assert.ok(solveLeg(a,b,c,a,[0,1,0,0],[0,-.6,0]).knee[2]<0)
});
function model(){
 const bones=[],rest=[],limbs=[];
 function bone(label,pos,parent=-1,inherit=-1,inheritWeight=0){
  return bones.push({label,pos,parent,inherit,inheritWeight,flags:inherit>=0?258:2})-1
 }
 const root=bone('センター',zero),low=bone('下半身',zero,root),high=bone('上半身',[0,.1,0],root);
 const neck=bone('首',[0,.6,0],high),head=bone('頭',[0,.7,0],neck);
 const layout={scale:1,anchor:zero,hip:zero,rest,lower:[],neck:0,top:1,meta:{limbs,chest:2},
  collars:[],palmNormals:[]};
 rest.push(bones[neck].pos,[0,.9,0],[0,.4,0]);
 let weighted;
 for(const side of ['左','右']){
  const sign=side==='左'?1:-1;
  function chain(isLeg,path,tip){
   const ids=[...path.map(i=>bones[i].pos),tip].map(v=>rest.push(v)-1);
   limbs.push({isLeg,ids})
  }
  const shoulder=bone(side+'肩P',[sign*.1,.5,0],high);
  const cancel=bone(side+'肩C',[sign*.2,.5,0],shoulder,shoulder,-1);
  const arm=bone(side+'腕',bones[cancel].pos,cancel);
  const elbow=bone(side+'ひじ',[sign*.4,.5,0],arm);
  const hand=bone(side+'手首',[sign*.6,.5,0],elbow);
  chain(false,[arm,elbow,hand],[sign*.7,.5,0]);
  const thigh=bone(side+'足',[sign*.1,0,0],low);
  const knee=bone(side+'ひざ',[sign*.1,-.4,.01],thigh);
  const ankle=bone(side+'足首',[sign*.1,-.8,0],knee);
  chain(true,[thigh,knee,ankle],[sign*.1,-.85,.1]);
  const parent=bone(side+'足IK親',zero);
  const ik=bone(side+'足ＩＫ',bones[ankle].pos,parent);bones[ik].ikTarget=ankle;
  const d=bone(side+'足D',bones[thigh].pos,low,thigh,1);
  const k=bone(side+'ひざD',bones[knee].pos,d,knee,1);
  bone(side+'足首D',bones[ankle].pos,k,ankle,1);
  if(sign>0)weighted=k
 }
 const data=new Float32Array(16);data[8]=weighted;data[12]=1;
 layout.pmx=binding(bones,layout,data);
 return {bones,layout,fk:motion(layout,bones)}
}
test('PMX shoulder cancellation moves the socket once; IK parent, D grants and FK switches agree',()=>{
 const {layout,fk}=model();
 const keys={左肩P:quarter,左足IK親:{v:[0,.2,.1],q:I},左足IK:{q:I}};
 const {points:p,world}=fk(keys,true);
 close(p[3],[.1,.6,0]);close(p[4],[.3,.6,0]);
 const {joints,proxy}=layout.pmx.limbs[1];assert.notDeepEqual(joints,proxy);
 for(let i=0;i<3;i++)close(world[joints[i]].p,world[proxy[i]].p);
 close(p[9],[.1,-.6,.1]);
 close(fk({...keys,ikEnabled:{左足IK:false}}).points[9],[.1,-.8,0]);
 const tilted=fk({センター:quarter,左足IK親:keys.左足IK親,左足IK:keys.左足IK});
 close(tilted.points[3],[-.5,.2,0]);
 close(tilted.points[9],[.1,-.6,.1])
});
test('untouched PMX skin matches A after a C edit, including a reverse seek and root travel',()=>{
 const {layout,bones,fk}=model(),keys={左肩P:quarter},display=skin(layout,{bones});
 const track={chain:layout.meta.limbs.map(l=>l.ids)};
 const pose={theta:0,points:fk(keys).points},m=display.update(keys,track,'A',0,pose).slice();
 const edit=structuredClone(pose);edit.points[4]=[.1,.8,0];
 const fixed=display.update(keys,track,'C',0,edit,pose).slice();
 const arm=layout.pmx.limbs[0].joints[0];
 assert.ok(Math.abs(fixed[arm*16+1]-1)<1e-6);
 display.update({センター:quarter},track,'A',0,pose);
 const back=display.update(keys,track,'C',0,pose,pose);
 for(let i=0;i<m.length;i++)assert.ok(Math.abs(back[i]-m[i])<1e-6);
 const shifted=display.update(keys,track,'A',0,{...pose,offset:[.5,0,1]});
 assert.ok(Math.abs(shifted[arm*16+12]-m[arm*16+12]-.5)<1e-6)
});
