'use strict';
// One stateless reference pose for offline planning and the native
// player's first tick, including IK when no complete PMX binding exists.
const {add,sub,mul,cross}=require('./geometry.cjs');
const {motion,solveLeg}=require('./pmx-motion.cjs');
const axes=[[1,0,0],[0,1,0],[0,0,1]],sides=['左','右'];
const apply=(R,v)=>R.reduce((sum,a,i)=>add(sum,mul(a,v[i])),[0,0,0]);
function compose(R,key){
 if(!key)return R;
 const {q}=key;
 return axes.map(v=>{
  const u=cross(q,v);
  return apply(R,add(v,mul(add(mul(u,q[3]),cross(q,u)),2)))
 })
}
function orientations(keys){
 const root=compose(compose(axes,keys['全ての親']),keys['センター']);
 const high=compose(compose(root,keys['上半身']),keys['上半身2']);
 const low=compose(root,keys['下半身']);
 const face=compose(compose(high,keys['首']),keys['頭']);
 const limbs=[];
 for(const s of sides){
  const shoulder=compose(compose(high,keys[s+'肩P']),keys[s+'肩']);
  const arm=compose(shoulder,keys[s+'腕']),elbow=compose(arm,keys[s+'腕捩']);
  const fore=compose(elbow,keys[s+'ひじ']);
  limbs.push([arm,fore,compose(compose(fore,keys[s+'手捩']),keys[s+'手首']),elbow]);
  const thigh=compose(low,keys[s+'足']),shin=compose(thigh,keys[s+'ひざ']);
  limbs.push([thigh,shin,keys[s+'足IK']?compose(root,keys[s+'足IK']):compose(shin,keys[s+'足首']),thigh])
 }
 return {root,high,low,face,limbs}
}
function forward(layout,bones){
 const {anchor,scale,meta,lower,hip,top,neck,rest}=layout,fk=motion(layout,bones);
 return (keys,shell)=>{
  const frame=fk?.(keys,false,shell);
  const {root,high,low,face,limbs}=frame??orientations(keys);
  const offset=['全ての親','センター','グルーブ'].reduce((p,k)=>add(p,mul(keys[k]?.v||[0,0,0],scale)),anchor);
  const points=frame?.points??rest.map((p,k)=>add(offset,apply(lower.includes(k)?low:high,sub(p,hip))));
  if(!frame)points[top]=add(points[neck],apply(face,sub(rest[top],rest[neck])));
  if(!frame)meta.limbs.forEach(({ids,isLeg},i)=>{
   const [a,b,c,d]=ids,s=sides[i>>1],R=limbs[i];
   points[b]=add(points[a],apply(R[0],sub(rest[b],rest[a])));
   points[c]=add(points[b],apply(R[1],sub(rest[c],rest[b])));
   const ik=isLeg&&keys[s+'足IK'];
   if(ik&&keys.ikEnabled?.[s+'足IK']!==false){
    const goal=add(add(anchor,sub(rest[c],hip)),mul(ik.v,scale));
    const leg=solveLeg(rest[a],rest[b],rest[c],points[a],[0,0,0,1],goal,Math.PI,R[0]);
    points[b]=leg.knee;points[c]=leg.ankle
   }
   points[d]=add(points[c],apply(R[2],sub(rest[d],rest[c])))
  });
  return {frame,points,limbs,root}
 }
}
module.exports={apply,compose,orientations,forward,sides,axes};
