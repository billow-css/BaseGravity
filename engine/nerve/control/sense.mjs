import {access} from '../../../dist/nerve/native/host.mjs';

export const rad=Math.PI/180;
export function heading(r){
 const [x,,z]=r.trunk.hips()[2];
 return Math.atan2(x,z)
}
export function bounded(value,min,max,label){
 if(!Number.isFinite(value)||value<min||value>max)throw RangeError(label+' 应在 '+min+' 到 '+max+' 之间');
 return value
}
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
const width=.235;

// Sphere tracing against the same nearest-triangle BVH as contactPlanes.
// The reported distance is remaining travel for the probe, not a ray depth.
function sweep(prop,x,y,z,dx,dz,range){
 let t=0;
 for(let i=0;i<20&&t<=range;i++){
  const px=x+dx*t,pz=z+dz*t;
  const hit=prop.query([px,y,pz],range-t+width+.001);
  if(!hit)break;
  const gap=Math.hypot(hit[0]-px,hit[1]-y,hit[2]-pz)-width;
  if(gap<=.003)return {kind:'mesh',distance:t,point:hit.slice()};
  t+=gap
 }
 return null
}

// A workspace can supply the other live actors as read-only capsule samples.
function* neighbors(scene){
 yield* scene.bodies.values();
 if(scene.probes)yield* scene.probes
}
// Dynamic bodies use Soma's sampled collision capsules. No mesh refit or
// per-step scene copy, and a newly added ball is visible before first impact.
export function scan(a,yaw,range=3){
 const {scene,r}=a,[x,y,z]=r.trunk.waist.p;
 const dx=Math.sin(yaw),dz=Math.cos(yaw);
 let nearest=null;
 function consider(h){if(h&&(!nearest||h.distance<nearest.distance))nearest=h}
 const foot=Math.min(...r.limits.filter(t=>t.isLeg).map(t=>Math.min(t.c.p[1]-t.c.radius,t.d.p[1]-t.d.radius)));
 const bottom=Math.max(0,foot),top=Math.max(y,r.top.p[1]);
 for(const prop of scene.props){
  const levels=Math.max(1,Math.ceil((top-bottom-width)/.32));
  for(let i=0;i<=levels;i++){
   const height=bottom+width+.035+Math.max(0,top-bottom-width)*i/levels;
   consider(sweep(prop,x,height,z,dx,dz,nearest?.distance??range))
  }
 }
 for(const other of neighbors(scene)){
  if(other===a||other.coupling?.owner===a)continue;
  for(const {a:u,b:v,t,radius} of other.samples){
   const py=u.p[1]+(v.p[1]-u.p[1])*t;
   if(py+radius<bottom||py-radius>top+width)continue;
   const px=u.p[0]+(v.p[0]-u.p[0])*t-x,pz=u.p[2]+(v.p[2]-u.p[2])*t-z;
   const lateral=px*dz-pz*dx,along=px*dx+pz*dz;
   const d2=(radius+width)**2-lateral*lateral;
   if(d2<0||along<0)continue;
   const distance=Math.max(0,along-Math.sqrt(d2));
   if(distance<=range&&(!nearest||nearest.distance>distance))
    consider({kind:other.r.ball?'ball':'actor',distance,point:[px+x,py,pz+z]})
  }
 }
 return nearest
}

export function sense(body,offset=0,range=3){
 bounded(offset,-180,180,'相对角度');bounded(range,.1,12,'感知距离');
 const a=access(body),r=a.r,yaw=heading(r),dir=yaw+offset*rad;
 const position=r.trunk.waist.p.slice(),nearby=[];
 for(const other of neighbors(a.scene)){
  if(other===a)continue;
  const p=other.position??other.r.origin(),dx=p[0]-position[0],dz=p[2]-position[2];
  const distance=Math.hypot(dx,dz);
  if(distance<=range)nearby.push({kind:other.r.ball?'ball':'actor',position:p.slice(),
   distance,bearing:wrap(Math.atan2(dx,dz)-yaw)/rad})
 }
 nearby.sort((a,b)=>a.distance-b.distance);
 return {position,heading:yaw/rad,direction:[Math.sin(dir),0,Math.cos(dir)],
  obstacle:scan(a,dir,range),nearby,contacts:body.environmentContacts}
}
