'use strict';
const {sub,add,mul,dot,cross,unit,norm,rotate}=require('./geometry.cjs');
const {angle}=require('./routes.cjs');
const {joints:J}=require('./calibration.cjs');
const {section,interpolate}=require('./wrist.cjs');
const {clamp}=require('./relations.cjs');
const names=['左肘','右肘','左腕','右腕','左前臂捩转','右前臂捩转','左膝','右膝',
 '左肩','右肩','左锁骨','右锁骨','左髋','右髋','左踝','右踝','腰','颈'];
// The fitted torso and feet are inferred from a reduced set of markers.
// Keep their projected demand separate from measured bends and PMX roll.
const measured=(1<<8)-1;
const radius=(v,k)=>v/(v<0?J[k][0]:J[k][1]);
const asin=x=>Math.asin(clamp(x,-1,1));
function basis(right,up){
 const y=unit(up),z=unit(cross(right,y));
 return [cross(y,z),y,z]
}
function wristUsage(f,i,v,h,next,t){
 const ref=f.wrists?.[i];
 if(!ref)return angle(v,h)/f.wrist[i];
 return section(next?interpolate(ref,next.wrists[i],t):ref,v,h).usage/f.bands[9+9*i]
}
function arms(body,f,p,report,next,t){
 for(const [i,[a,b,c,d]] of body.arms.entries()){
  const u=sub(p[b],p[a]),v=sub(p[c],p[b]),h=sub(p[d],p[c]);
  report(i,2+3*i,angle(u,v)/(J.elbow[1]*f.ranges[i]));
  report(2+i,3+3*i,wristUsage(f,i,v,h,next,t));
  const ref=f.wrists?.[i];
  if(ref)report(4+i,3+3*i,Math.abs(ref.roll)/((ref.has?J.foreRoll:J.plainRoll)[1]*f.bands[9+9*i]))
 }
}
// Same marker order and joint frames as VmdMotion. Only measure axes
// supported by the sample. Straight limbs do not identify an axial angle.
function bodyUsage(asset,f,p,report){
 const {layout:L,body}=asset;
 const {fit}=L;
 if(!fit||!f.bands)return;
 const legs=body.meta.limbs.filter(l=>l.isLeg).map(l=>l.ids);
 const hip=mul(add(p[legs[0][0]],p[legs[1][0]]),.5);
 const waist=p[body.meta.waist],neck=p[L.neck],head=p[L.top];
 const [left,right]=body.arms.map(ids=>p[ids[0]]);
 const [x,y,z]=basis(sub(p[legs[0][0]],p[legs[1][0]]),sub(waist,hip));
 const [X,Y,Z]=basis(sub(left,right),sub(neck,waist));
 const center=add(waist,mul(Y,fit.back));
 const pitch=Math.atan2(dot(Y,z),dot(Y,y)),lean=-asin(dot(Y,x));
 const forward=rotate(z,x,pitch),side=rotate(x,forward,lean);
 const yaw=Math.atan2(dot(Z,side),dot(Z,forward));
 const put=(id,region,value)=>report(id,region,value/f.bands[3*region]);
 put(16,1,Math.hypot(radius(pitch,'spine'),radius(lean,'lean'),radius(yaw,'turn')));
 const n=unit(sub(head,neck));
 put(17,0,Math.max(radius(f.yaw||0,'neckYaw'),Math.hypot(
  radius(Math.atan2(dot(n,Z),dot(n,Y))-fit.headPitch,'neck'),radius(-asin(dot(n,X)),'neckSide'))));
 for(let i=0;i<2;i++){
  const sign=i?-1:1,region=2+3*i;
  const [a,b]=body.arms[i],upper=unit(sub(p[b],p[a])),collar=unit(sub(p[a],center));
  const spread=Math.atan2(sign*dot(upper,X),-dot(upper,Y)),reach=asin(dot(upper,Z));
  const use=(x,y)=>Math.max(radius(x,'spread'),radius(y,'shoulder'));
  let r=use(spread,reach);
  if(reach>0)r=Math.min(r,use(spread+(spread<0?Math.PI:-Math.PI),Math.PI-reach));
  put(8+i,region,r);
  put(10+i,region,Math.max(radius(asin(dot(collar,Y)),'collar'),
   radius(Math.atan2(dot(collar,Z),sign*dot(collar,X)),'protract')));
  const [s,k,c,d]=legs[i],thigh=unit(sub(p[k],p[s])),shin=unit(sub(p[c],p[k])),toe=unit(sub(p[d],p[c]));
  const bend=angle(thigh,shin),plane=cross(thigh,shin);
  put(6+i,region+2,bend/J.knee[1]);
  let twist=Math.atan2(-dot(plane,z),dot(plane,x));
  if(Math.abs(twist)>Math.PI/2)twist+=twist>0?-Math.PI:Math.PI;
  const turn=clamp(twist,...J.hipYaw)*clamp(norm(plane)*6);
  const sx=rotate(x,y,turn),sz=rotate(z,y,turn);
  let out=Math.atan2(dot(thigh,sx),-dot(thigh,y)),lift=asin(dot(thigh,sz));
  if(Math.abs(out)>Math.PI/2){out+=out>0?-Math.PI:Math.PI;lift=Math.PI-lift}
  put(12+i,region+2,Math.max(radius(out,'hipSide'),radius(lift,'hip')));
  const axis=rotate(sx,sz,out),up=rotate(rotate(y,sz,out),axis,bend-lift);
  if(f.soles){
   const sole=f.soles[i],flex=Math.atan2(dot(sole,cross(axis,up)),dot(sole,up));
   put(14+i,region+2,Math.hypot(radius(flex,'ankle'),radius(-asin(dot(sole,axis)),'ankleSide')));
   continue
  }
  const flex=Math.atan2(-dot(toe,up),dot(toe,cross(axis,up)))-fit.footPitch;
  put(14+i,region+2,Math.hypot(radius(Math.atan2(Math.sin(flex),Math.cos(flex)),'ankle'),
   radius(asin(dot(toe,axis)),'ankleSide')))
 }
}
module.exports={names,measured,arms,wristUsage,bodyUsage};
