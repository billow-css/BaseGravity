'use strict';
// Stateless counterpart to the FK reference in rig/animation.js. No motor,
// time integration, or support state may affect the result of a seek.
const {add,sub,mul,dot,cross,unit,norm,rotate}=require('./geometry.cjs');
const {describe,mix,clamp}=require('./relations.cjs');
const {palmBinding}=require('./palm.cjs');
const {observeRig}=require('./trace.cjs');
const {spineBinding}=require('./torso.cjs');
const {perpendicular}=require('./routes.cjs');
const {wristReference}=require('./wrist.cjs');
const {joints}=require('./calibration.cjs');
const {binding}=require('./pmx-motion.cjs');
const {clusters,digits}=require('./hand-shell.cjs');
const {apply,compose,orientations,forward,sides,axes}=require('./forward.cjs');
function swing(R,rest,target){
 const from=unit(apply(R,rest)),to=unit(target),n=cross(from,to);
 if(norm(n)<1e-9&&dot(from,to)>0)return R;
 const axis=norm(n)<1e-9?unit(cross(from,Math.abs(from[0])<.8?axes[0]:axes[1])):unit(n);
 const a=Math.acos(clamp(dot(from,to),-1,1));
 return R.map(v=>rotate(v,axis,a))
}
function skeleton(api,buffer){
 const model=api.parsePMX(buffer),r=api.rig(model,false);
 return fittedSkeleton(model,r)
}
// The live adapter constructs this isolated rig from an already normalized
// mesh in its worker. Never reset, trace or step a scene actor here.
function fittedSkeleton(model,r,bands=r.limitSettings()){
 // The free band selects recoil onset. It never shortens the skeleton.
 r.tune({range:100*bands[0]});r.reset(0);
 r.step(1/120,9.8);r.reset(0);
 const observer=observeRig(r),{meta}=observer;observer.stop();
 const body=describe(meta,r,model),spine=spineBinding(r,model);
 if(spine)spine.cap=bands[3];
 const rest=r.body.map(q=>q.r.slice()),id=q=>r.body.indexOf(q);
 const lower=[...r.trunk.lower,r.trunk.waist].map(id),neck=body.ids[2],top=id(r.top);
 const hip=mix(rest[lower[0]],rest[lower[1]],.5),anchor=r.origin().slice();
 const scale=r.scale>.035&&r.scale<.22?r.scale:.09;
 const hands=sides.map(s=>palmBinding(model.bones,s));
 const cap=i=>bands[i*3];
 const ranges=r.limits.map((l,i)=>cap((i<2?2:5)+(l.isLeg?2:0)));
 const common={bands,ranges:[ranges[0],ranges[2]],wrist:[joints.wrist[1]*cap(3),joints.wrist[1]*cap(6)],twist:hands.map(h=>h.twist)};
 const soft=new Map();
 for(const chain of r.chains)for(const bone of chain.bones)soft.set(bone,chain.base);
 const groups=r.active.map(binding=>{
  const s=soft.get(binding)||binding;
  if(!s)return 'low';
  if(s.a===r.trunk.waist)return s.b===r.trunk.pelvis?'low':'high';
  if(s.a===r.body[neck])return 'face';
  for(const [i,l] of r.limits.entries()){
   const j=[l.upper,l.parent,l.tip].indexOf(s);
   if(j!==-1)return i*3+j
  }
  return 'high'
 });
 const layout={rest,lower,neck,top,groups,meta,hip,anchor,scale,collars:body.collars,palmNormals:hands.map(h=>h.normal)};
 const legs=r.limits.filter(l=>l.isLeg),mean=fn=>legs.reduce((s,l)=>s+fn(l),0)/2;
 layout.fit={back:(rest[body.arms[0][0]][1]+rest[body.arms[1][0]][1])/2-r.trunk.waist.r[1],
  headPitch:Math.atan2(rest[top][2]-rest[neck][2],rest[top][1]-rest[neck][1]),
  footPitch:Math.atan2(mean(l=>l.c.radius)-.034,mean(l=>Math.abs(l.c.r[2]-l.d.r[2])))};
 layout.pmx=binding(model.bones,layout,model.data);
 const fk=forward(layout,model.bones),shell=clusters(model,layout);
 function sample(clip,time){
  const keys=clip.sample(time),{frame,points,limbs,root}=fk(keys,shell);
  const axes=meta.limbs.map(({isLeg},i)=>{
   const s=sides[i>>1],l=r.limits[i],R=limbs[i];
   const tracked=isLeg||['腕','ひじ','手首','肩','肩P','腕捩','手捩'].some(k=>keys[s+k]);
   return {tracked,busy:false,hinge:apply(R[3],cross(l.u,l.fold))}
  });
  const normals=body.arms.map(([, ,w,h],i)=>{
   const dir=unit(sub(points[h],points[w]));
   return frame&&hands[i].normal?perpendicular(apply(limbs[i*2][2],hands[i].normal),dir):hands[i].at(keys,dir)
  });
  const wrists=sides.map((s,i)=>wristReference(r.limits[i*2],i,layout,model.bones,keys,{frame,limbs}));
  const face=compose(compose([[1,0,0],[0,1,0],[0,0,1]],keys['首']),keys['頭']);
  return {...common,wrists,soles:[limbs[1][2][1],limbs[3][2][1]],yaw:Math.atan2(face[2][0],face[2][2]),time,points,normals,axes,control:{ranges},digits:shell&&digits(shell,frame.world),
   heading:Math.atan2(root[2][0],root[2][2]),busy:axes.filter((_,i)=>!meta.limbs[i].isLeg).map(a=>!a.tracked),
   shoulderTrack:sides.map(s=>!!(keys[s+'肩']||keys[s+'肩P']))}
 }
 return {model,body,spine,layout,sample}
}
module.exports={skeleton,fittedSkeleton,apply,swing,orientations,compose};
