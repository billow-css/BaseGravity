'use strict';
// Rigid transforms in the normalized PMX bind frame. Keep local rotations
// available after IK: a deform (D) chain inherits these, not the world pose.
const {add,sub,mul,cross,dot,norm,unit}=require('./geometry.cjs');
const {clamp}=require('./relations.cjs');
const X=[1,0,0],Y=[0,1,0],Z=[0,0,1],down=[0,-1,0],zero=[0,0,0],I=[0,0,0,1];
const inverse=([x,y,z,w])=>[-x,-y,-z,w];
const product=([x,y,z,w],[a,b,c,d])=>[
 w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c];
function turn(q,v){
 const t=mul(cross(q,v),2);
 return add(v,add(mul(t,q[3]),cross(q,t)))
}
const axes=q=>[turn(q,X),turn(q,Y),turn(q,Z)];
const axisAngle=(axis,a)=>[...mul(axis,Math.sin(a/2)),Math.cos(a/2)];
function fraction(q,w){
 if(w===1)return q;
 if(w===-1)return inverse(q);
 const v=q.slice(0,3),n=norm(v);
 return n<1e-10?I:axisAngle(mul(v,1/n),2*w*Math.atan2(n,q[3])-(q[3]<0?2*w*Math.PI:0))
}
function align(a,b){
 const u=unit(a),v=unit(b),xyz=cross(u,v),w=1+clamp(dot(u,v),-1,1);
 if(w<1e-10)return [...unit(cross(u,Math.abs(u[0])<.8?X:Y)),0];
 const n=Math.hypot(...xyz,w);
 return [...mul(xyz,1/n),w/n]
}
const name=s=>s.normalize('NFKC').trim().replace('捻','捩').replace('膝','ひざ').replace('肘','ひじ').replace(/ik(?=親?$)/i,'IK');
const keyQ=(keys,k)=>keys[k]?.q??I;
const point=(b,m,x)=>add(m.p,turn(m.q,sub(x,b.pos)));
function binding(bones,layout,vertices){
 const id=new Map(bones.map((b,i)=>[name(b.label),i]));
 const at=k=>id.get(k);
 const low=at('下半身'),high=at('上半身3')??at('上半身2')??at('上半身'),head=at('頭');
 if([low,high,head].some(i=>i===undefined))return null;
 const used=new Uint8Array(bones.length);
 for(let j=8;j<vertices.length;j+=16)for(let h=j;h<j+4;h++)if(vertices[h+4]>0)used[vertices[h]]=1;
 const limbs=layout.meta.limbs.map(({isLeg},i)=>{
  const side=i<2?'左':'右',find=k=>at(side+k);
  const joints=(isLeg?['足','ひざ','足首']:['腕','ひじ','手首']).map(find);
  const D=['足D','ひざD','足首D'].map(find);
  const deform=isLeg&&D.every((j,k)=>j!=null&&bones[j].inherit===joints[k])&&D.some(j=>used[j]);
  return {side,joints,proxy:deform?D:joints,twist:find('腕捩'),ik:find('足IK'),toe:find('つま先IK')}
 });
 if(limbs.some(l=>l.joints.some(j=>j==null)))return null;
 return {low,high,head,neck:at('首'),root:at('センター')??at('全ての親'),limbs}
}
// Transport the authored thigh frame onto the hip-to-ankle line. Using
// the projected knee point as the pole flips at a straight leg. The two
// segment frames below share the same hinge even for a deep bend.
function solveLeg(A,B,C,hip,q,target,limit=Math.PI,basis=null){
 const u=sub(B,A),v=sub(C,B),a=norm(u),b=norm(v);
 const reach=sub(target,hip),span=a+b;
 const start=basis?mul(basis[1],-1):turn(q,down);
 // Shorter rigs can receive an ankle target through or above the hip.
 // Project the inner cone smoothly in thigh space. Keep full forward
 // kicks and avoid a discontinuous change to the opposite knee branch.
 const forward=dot(reach,basis?.[2]??turn(q,Z)),side=dot(reach,basis?.[0]??turn(q,X));
 const bound=.22*span-.54*Math.max(0,forward)-.23*Math.abs(side);
 const err=bound-dot(reach,start),width=.085*span;
 const bias=Math.abs(err)<width?(err+width)**2/(4*width):Math.max(0,err);
 const projected=add(reach,mul(start,bias)),dir=unit(projected);
 const floor=Math.sqrt(Math.max(0,a*a+b*b+2*a*b*Math.cos(Math.min(limit,2.69))));
 const distance=clamp(norm(projected),floor,span);
 let frame=product(align(start,dir),q);
 if(basis){
  const aim=align(down,start),roll=turn(aim,Z);
  frame=product(frame,product(align(roll,basis[2]),aim))
 }
 const t=clamp((a*a+distance*distance-b*b)/(2*a*distance),-1,1);
 const bend=Math.acos(t),back=Math.acos(clamp((b*b+distance*distance-a*a)/(2*b*distance),-1,1));
 const thigh=product(product(frame,axisAngle(X,-bend)),align(u,down));
 const shin=product(product(frame,axisAngle(X,back)),align(v,down));
 return {thigh,shin,knee:add(hip,turn(thigh,u)),ankle:add(hip,mul(dir,distance))}
}
function motion(layout,bones){
 const bind=layout.pmx;if(!bind)return null;
 const {meta,rest,anchor,hip,scale,neck,top}=layout;
 const origin=sub(anchor,hip),names=bones.map(b=>name(b.label));
 const fixed=bones.map(b=>b.fixedAxis&&norm(b.fixedAxis)>1e-8?unit(b.fixedAxis):null);
 const base={q:I,p:origin,local:I,shift:zero};
 function evaluate(keys,full=false,clusters=null){
  const world=new Array(bones.length),visiting=new Set();
  function get(i){
   if(i==null||!bones[i])return base;
   if(world[i])return world[i];
   if(visiting.has(i)||visiting.size>=256)throw Error('PMX 骨骼父级或附加变换存在循环或层级过深');
   visiting.add(i);
   const b=bones[i],parent=get(b.parent),key=keys[names[i]];
   let local=key?.q??I,shift=key?.v?mul(key.v,scale):zero;
   const grant=b.inheritWeight;
   if(grant&&Number.isFinite(grant)&&b.inherit>=0){
    const source=get(b.inherit);
    if(b.flags&256)local=product(local,fraction(source.local,grant));
    if(b.flags&512)shift=add(shift,mul(source.shift,grant))
   }
   if(fixed[i]&&local!==I){
    const n=dot(fixed[i],local),r=Math.hypot(n,local[3]);
    local=r<1e-9?I:[...mul(fixed[i],n/r),local[3]/r]
   }
   const d=sub(b.pos,bones[b.parent]?.pos??zero);
   visiting.delete(i);
   return world[i]={q:product(parent.q,local),p:add(parent.p,turn(parent.q,add(d,shift))),local,shift}
  }
  function set(i,p,q){
   world[i]={p,q,local:product(inverse(get(bones[i].parent).q),q),shift:zero}
  }
  for(const {side,joints:[a,b,c],ik,toe} of bind.limbs){
   const key=side+'足IK',tip=side+'つま先IK';
   if(ik==null||bones[ik].ikTarget!==c||keys.ikEnabled?.[key]===false)continue;
   if(!keys[key]&&!keys[key+'親']&&!keys.ikEnabled?.[key])continue;
   const target=get(ik),start=get(a),constraint=bones[ik].kneeLimit;
   const angle=constraint?.link===b?Math.max(Math.abs(constraint.min),Math.abs(constraint.max)):Math.PI;
   const leg=solveLeg(bones[a].pos,bones[b].pos,bones[c].pos,start.p,start.q,target.p,angle||Math.PI);
   set(a,start.p,leg.thigh);set(b,leg.knee,leg.shin);
   let foot=product(target.q,keyQ(keys,side+'足首'));
   if(keys.ikEnabled?.[tip]===false)foot=product(leg.shin,keyQ(keys,side+'足首'));
   else if(toe!=null&&keys[tip]){
    const toeTarget=get(toe),axis=turn(target.q,sub(bones[toe].pos,bones[ik].pos)),goal=sub(toeTarget.p,target.p);
    if(norm(axis)>1e-7&&norm(goal)>1e-7)foot=product(align(axis,goal),foot)
   }
   set(c,leg.ankle,foot)
  }
  const move=(i,v)=>point(bones[i],get(i),v);
  const points=rest.map((v,i)=>move(layout.lower.includes(i)?bind.low:bind.high,v));
  points[top]=move(bind.head,rest[top]);
  if(bind.neck!=null)points[neck]=get(bind.neck).p;
  const limbs=bind.limbs.map(({proxy:[a,b,c],twist},i)=>{
   const {ids,isLeg}=meta.limbs[i],j=get(a),k=get(b),w=get(c);
   points[ids[0]]=j.p;
   for(const [h,d] of [[1,sub(k.p,j.p)],[2,sub(w.p,k.p)]]){
    const len=norm(sub(rest[ids[h]],rest[ids[h-1]]));
    points[ids[h]]=add(points[ids[h-1]],mul(unit(d),len))
   }
   points[ids[3]]=add(points[ids[2]],turn(w.q,sub(rest[ids[3]],rest[ids[2]])));
   return [axes(j.q),axes(k.q),axes(w.q),axes(!isLeg&&twist!=null?get(twist).q:j.q)]
  });
  if(full)for(let i=0;i<bones.length;i++)get(i);
  else if(clusters)for(const row of clusters)for(const b of row)get(b.i);
  return {points,limbs,world,root:axes(get(bind.root).q)}
 }
 return evaluate
}
module.exports={binding,motion,solveLeg,axes,turn,product,inverse,align};
