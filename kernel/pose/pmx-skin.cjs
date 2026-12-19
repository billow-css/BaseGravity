'use strict';
const {motion,axes}=require('./pmx-motion.cjs');
const {swing,apply}=require('./reference.cjs');
const {sub,add,dot,norm,rotate,unit,cross}=require('./geometry.cjs');
const {basis}=require('./clavicle.cjs');
const {perpendicular}=require('./routes.cjs');
const {mix}=require('./relations.cjs');
const {poseAt,up}=require('./path.cjs');
const I=[[1,0,0],[0,1,0],[0,0,1]],zero=[0,0,0];
// Keep each PMX matrix intact in A. For C compose only the measured
// change from the same sample of A. This preserves distributed twist,
// append bones and socket offsets when a correction is withdrawn.
function pmxSkin(layout,bones){
 const fk=motion(layout,bones),bind=layout.pmx,{meta,neck}=layout;
 const matrices=new Float32Array(16*bones.length);
 const tag=new Map([[bind.low,'base'],[bind.high,'body'],[bind.head,'body']]);
 bind.limbs.forEach(({joints,proxy},i)=>{
  for(const ids of [joints,proxy])ids.forEach((j,h)=>tag.set(j,i*3+h))
 });
 for(const [i,b] of layout.collars.entries())if(b)tag.set(b.id,'collar'+i);
 const group=bones.map((_,i)=>{
  for(let k=0;k<256&&bones[i];k++,i=bones[i].parent)if(tag.has(i))return tag.get(i);
  return 'base'
 });
 const matrix=(R,a,b)=>({R,t:sub(b,apply(R,a))});
 function changes(track,time,pose,original,turn){
  const p=pose.points,a=original.points,parts={};
  const pivots=track.chain.filter((_,i)=>!meta.limbs[i].isLeg).map(path=>path[0]);
  const ids=[...pivots,neck],before=basis(a,ids),after=basis(p,ids);
  const torso=before&&after?I.map(v=>apply(after,before.map(u=>dot(u,v)))):I;
  parts.body=matrix(torso,a[meta.chest],p[meta.chest]);
  for(const [i,{ids,isLeg}] of meta.limbs.entries()){
   if(isLeg)continue;
   const index=i>>1,pivot=pivots[index],socket=ids[0];
   if(pivot!==socket){
    const R=swing(I,sub(a[socket],a[pivot]),sub(p[socket],p[pivot]));
    parts['collar'+index]=matrix(R,a[pivot],p[pivot])
   }
   for(let j=0;j<3;j++){
    const start=ids[j],end=ids[j+1],dir=sub(a[end],a[start]),axis=unit(sub(p[end],p[start]));
    let R=swing(I,dir,axis);
    const normal=layout.palmNormals[index];
    if(j===2&&track.normals&&normal){
     const k=Math.min(track.count-1,time/track.dt),lo=Math.floor(k),hi=Math.ceil(k);
     const sample=n=>Array.from(track.normals.subarray(6*n+index*3,6*n+index*3+3));
     const target=mix(sample(lo),sample(hi),k-lo);
     if(norm(target)>.5){
      const w=world[bind.limbs[i].joints[2]],source=turn(apply(axes(w.q),normal));
      const x=perpendicular(apply(R,source),axis),y=perpendicular(turn(target),axis);
      if(x&&y){
       const angle=Math.atan2(dot(axis,cross(x,y)),dot(x,y));
       R=R.map(v=>rotate(v,axis,angle))
      }
     }
    }
    parts[i*3+j]=matrix(R,a[start],p[start])
   }
  }
  return parts
 }
 let previous,world;
 function update(keys,track,layer,time,pose,original){
  if(keys!==previous){world=fk(keys,true).world;previous=keys}
  const {theta,offset=zero}=pose,turn=v=>theta?rotate(v,up,theta):v;
  if(layer==='C'&&!original){
   const raw=poseAt(track,'A',time);
   original={points:raw.points.map(v=>add(turn(v),offset))}
  }
  const parts=layer==='C'?changes(track,time,pose,original,turn):{};
  for(let i=0,j=0;i<bones.length;i++,j+=16){
   const m=world[i],change=parts[group[i]];
   let R=axes(m.q),b=add(turn(m.p),offset);
   if(theta)R=R.map(turn);
   if(change){R=R.map(v=>apply(change.R,v));b=add(apply(change.R,b),change.t)}
   const t=sub(b,apply(R,bones[i].pos));
   matrices.set(R[0],j);matrices.set(R[1],j+4);matrices.set(R[2],j+8);
   matrices.set(t,j+12);matrices[j+15]=1
  }
  return matrices
 }
 return {matrices,update}
}
module.exports={pmxSkin};
