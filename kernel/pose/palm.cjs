'use strict';
const {perpendicular}=require('./routes.cjs');
const {add,sub,cross,norm,mul,unit}=require('./geometry.cjs');
// A bind-pose estimate, never substitute a face normal from the target.
function palmBinding(bones,side){
 const byName=new Map(bones.map(b=>[b.label.normalize('NFKC').replace('捻','捩'),b]));
 const find=key=>byName.get(side+key);
 const w=find('手首'),a=find('人指1')||find('人差指1'),b=find('小指1');
 const twist=['手捩','腕捩'].some(k=>!!(find(k)?.flags&2));
 let normal=null;
 if(w&&a&&b){
  const n=cross(sub(a.pos,w.pos),sub(b.pos,w.pos));
  if(norm(n)>1e-9&&Math.abs(n[1])>.32*norm(n))normal=mul(unit(n),n[1]>0?-1:1)
 }
 const order=['手首','手捩','ひじ','腕捩','腕','肩','肩P'].map(s=>side+s)
  .concat(['上半身2','上半身','センター','全ての親']);
 function at(keys,dir){
  if(!normal)return null;
  let v=normal;
  for(const name of order){
   const q=keys[name]?.q;
   if(!q)continue;
   const u=cross(q,v);
   v=add(v,mul(add(mul(u,q[3]),cross(q,u)),2))
  }
  return perpendicular(v,dir)
 }
 return {twist,at,normal,calibrated:!!normal}
}
module.exports={palmBinding};
