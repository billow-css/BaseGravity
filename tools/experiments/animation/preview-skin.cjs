'use strict';
const {orientations,swing,apply,compose}=require('../../../engine/animation/motion/reference.cjs');
const {basis}=require('../../../engine/animation/motion/clavicle.cjs');
const {sub,add,dot,cross,norm,unit,rotate}=require('../../../engine/animation/motion/geometry.cjs');
const {perpendicular}=require('../../../engine/animation/motion/routes.cjs');
const {up}=require('../../../engine/animation/motion/path.cjs');
const {mix}=require('../../../engine/animation/motion/relations.cjs');
function skin(layout,mesh){
 if(layout.pmx)return require('../../../engine/animation/motion/pmx-skin.cjs').pmxSkin(layout,mesh.bones);
 const {meta,rest,groups,lower,neck,top}=layout;
 const matrices=new Float32Array(groups.length*16);
 const fingers=mesh.bones.flatMap(({label,pos,parent},i)=>{
  const key=label.normalize('NFKC');
  return /^[左右](親指|人指|中指|薬指|小指)[0-3]$/.test(key)?[{key,pos,parent,i}]:[]
 });
 function matrix(R,a,b){return {R,t:sub(b,apply(R,a))}}
 function write(i,{R,t}){matrices.set([...R[0],0,...R[1],0,...R[2],0,...t,1],16*i)}
 function update(keys,track,layer,time,pose){
  const {points:p,theta}=pose,turn=v=>rotate(v,up,theta);
  const {low,high,face,limbs}=orientations(keys);
  const parts={low:matrix(low.map(turn),rest[lower[0]],p[lower[0]])};
  // Use the inner collar pivots to recover the chest rotation. A
  // protracted shoulder must not rotate the rib cage a second time.
  const pivots=track.chain.filter((_,i)=>!meta.limbs[i].isLeg).map(path=>path[0]);
  const ids=[...pivots,neck],frame=basis(p,ids);
  const original=rest.slice();
  for(const [i,k] of pivots.entries())if(k>=rest.length){
   const bind=layout.collars[i],base=basis(rest,bind.ids);
   original[k]=sub(rest[bind.ids[i]],apply(base,bind.lever))
  }
  const start=basis(original,ids);
  const torso=start&&frame?high.map((_,j)=>apply(frame,start.map(v=>v[j]))):high.map(turn);
  parts.high=matrix(torso,rest[meta.chest],p[meta.chest]);
  const head=face.map(v=>apply(torso,high.map(u=>dot(u,v))));
  parts.face=matrix(swing(head,sub(rest[top],rest[neck]),sub(p[top],p[neck])),rest[neck],p[neck]);
  for(const [i,{ids,isLeg}] of meta.limbs.entries()){
   for(let j=0;j<3;j++){
    const a=ids[j],b=ids[j+1],axis=unit(sub(p[b],p[a]));
    let R=swing(limbs[i][j].map(turn),sub(rest[b],rest[a]),axis);
    if(!isLeg&&j===2&&layer==='C'&&track.normals){
     const k=Math.min(track.count-1,time/track.dt),a=Math.floor(k),b=Math.ceil(k);
     const sample=j=>{
      const index=6*j+3*(i>>1);
      return Array.from(track.normals.subarray(index,index+3))
     };
     const n=mix(sample(a),sample(b),k-a);
     const bind=layout.palmNormals[i>>1];
     if(bind&&norm(n)>.5){
      const v=perpendicular(apply(R,bind),axis),u=perpendicular(turn(n),axis);
      if(v&&u){
       const roll=Math.atan2(dot(axis,cross(v,u)),dot(v,u));
       R=R.map(x=>rotate(x,axis,roll))
      }
     }
    }
    parts[i*3+j]=matrix(R,rest[a],p[a])
   }
  }
  groups.forEach((key,i)=>write(i,parts[key]));
  const posed=new Map();
  for(const {key,i,parent,pos} of fingers){
   const base=posed.get(parent)??parts[groups[i]];
   const m=matrix(compose(base.R,keys[key]),pos,add(apply(base.R,pos),base.t));
   posed.set(i,m);write(i,m)
  }
  return matrices
 }
 return {matrices,update}
}
module.exports={skin};
