// Local conversion only. FBX contains an animation and bind skeleton, no mesh.
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {AnimationMixer,Vector3 as V,Quaternion as Q,LoopOnce} from 'three';
import {surfaces} from './surface.mjs';
export function parseTake(fbx){
 const root=new FBXLoader().parse(fbx.buffer.slice(fbx.byteOffset,fbx.byteOffset+fbx.length),'');
 const animation=root.animations[0];
 if(!animation||!(animation.duration>0))throw Error('FBX 没有可用的动作轨道');
 return root
}
export function bindTake(actor,fbx,expected,skin=surfaces(actor),shoeCorrection=expected===24){
const root=fbx.isObject3D?fbx:parseTake(fbx);
const animation=root.animations[0],count=Math.round(animation.duration*30);
if(expected!=null&&count!==expected)throw Error('Unexpected Mixamo take');
const {model,binding,origin}=actor,scale=binding.layout.scale;
const src={},rest={},target={};
const rot=o=>o.getWorldQuaternion(new Q()),pos=o=>o.getWorldPosition(new V());
root.traverse(o=>{
 if(!o.isBone)return;
 const key=o.name.replace(/^mixamorig/,'');
 src[key]=o;rest[key]={q:rot(o),p:pos(o)}
});
for(const b of model.bones)target[b.label.normalize('NFKC')]=new V(...b.pos);
for(const name of ['Hips','Spine','Spine2','Neck','Head',...['Left','Right'].flatMap(side=>
 ['Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot',...(shoeCorrection?['ToeBase','Toe_End']:[])].map(k=>side+k))])
 if(!src[name])throw Error('缺少 Mixamo 骨骼 '+name);
const dir=(dict,a,b)=>dict[b].clone().sub(dict[a]).normalize();
const bind=Object.fromEntries(Object.entries(rest).map(([k,m])=>[k,m.p]));
const delta=k=>rot(src[k]).multiply(rest[k].q.clone().invert());
const sides=[['左','Left'],['右','Right']];
const leg=(a,b,c)=>a.distanceTo(b)+b.distanceTo(c);
const ratio=leg(target.左足,target.左ひざ,target.左足首)/leg(bind.LeftUpLeg,bind.LeftLeg,bind.LeftFoot);
const mixer=new AnimationMixer(root);
const action=mixer.clipAction(animation).setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();
const midpoint=(a,b)=>a.clone().lerp(b,.5);
const hips=()=>midpoint(pos(src.LeftUpLeg),pos(src.RightUpLeg));
const center=midpoint(target.左足,target.右足);
mixer.setTime(0);
const initial=hips(),shoes=[];
for(const j of new Set(actor.body.mesh.indices))if(model.data[16*j+1]<.18)shoes.push(3*j+1);
const identity=new Q();
function readFrame(f){
 action.paused=false;
 mixer.setTime(Math.min(f/30,animation.duration));
 const keys={},q={};
 function add(k,parent,world){
  q[k]=world;keys[k]={q:(q[parent]??identity).clone().invert().multiply(world).normalize().toArray(),v:[0,0,0]}
 }
 add('下半身','',delta('Hips'));
 add('上半身','',delta('Spine'));add('上半身2','上半身',delta('Spine2'));
 add('首','上半身2',delta('Neck'));add('頭','首',delta('Head'));
 for(const [s,p] of sides){
  // Rotate the A-pose arm into the source bind basis before applying
  // world-space deltas. Then recover local PMX rotations from the parent.
  const segment=(a,b,c,d)=>delta(p+c).multiply(new Q().setFromUnitVectors(
   dir(target,s+a,s+b),dir(bind,p+c,p+d)));
  const handBind=new Q().setFromUnitVectors(dir(target,s+'ひじ',s+'手首'),dir(bind,p+'ForeArm',p+'Hand'));
  add(s+'肩','上半身2',delta(p+'Shoulder'));
  add(s+'腕',s+'肩',segment('腕','ひじ','Arm','ForeArm'));
  add(s+'ひじ',s+'腕',segment('ひじ','手首','ForeArm','Hand'));
  add(s+'手首',s+'ひじ',delta(p+'Hand').multiply(handBind));
  add(s+'足','下半身',segment('足','ひざ','UpLeg','Leg'));
  add(s+'ひざ',s+'足',segment('ひざ','足首','Leg','Foot'));
  add(s+'足首',s+'ひざ',delta(p+'Foot'))
 }
 const hip=hips();

 const shift=hip.clone().sub(initial).multiplyScalar(ratio);
 shift.y=(hip.y-bind.LeftUpLeg.y)*ratio;
 // The PMX lower-body pivot sits above the actual hip sockets.
 const lever=center.clone().sub(target.下半身);
 shift.add(lever).sub(lever.clone().applyQuaternion(q.下半身));
 keys.センター={q:[0,0,0,1],v:shift.divideScalar(scale).toArray()};
 if(!shoeCorrection)return keys;
 skin.positions(keys,shoes);
 let min=Infinity;
 for(const j of shoes)min=Math.min(min,skin.original[j]);
 const clearance=Math.min(...sides.flatMap(([,p])=>['ToeBase','Toe_End','Foot'].map(k=>
  (pos(src[p+k]).y-bind[p+k].y)*ratio)));
 keys.センター.v[1]+=(Math.max(0,clearance)-min)/scale;
 return keys
}


// Cache only input poses actually sampled. No course data enters the FBX reader.
const cache=new Map();
function frame(f){
 if(!cache.has(f))cache.set(f,readFrame(f));
 if(cache.size>128)cache.delete(cache.keys().next().value);
 return cache.get(f)
}
return {frame,count,ratio,scale}
}
