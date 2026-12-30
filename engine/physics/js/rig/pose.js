function swing(base,rest,aim){
 const a=unit(applyR(base,rest)),b=unit(aim),v=cross(a,b),c=dot(a,b);
 if(c<-.99999){let n=unit(cross(a,Math.abs(a[0])<.8?axes[0]:axes[1]));return base.map(x=>sub(mul(n,2*dot(n,x)),x))}
 return base.map(x=>add(add(x,cross(v,x)),mul(cross(v,cross(v,x)),1/(1+c))));
}
// Each pose anchor belongs to a picked segment. Two adjacent segments
// can share an endpoint without losing either lock on release.
function poseControls(group,reference=()=>null){
 const locks=new Map(),fixed=new Map();
 function rebuild(){
  fixed.clear();
  for(const entries of locks.values())for(const {point,p} of entries)fixed.set(point,p)
 }
 function freeze(a){
  locks.set(a,group(a).map(point=>({point,p:point.p.slice()})));
  rebuild();hold()
 }
 function thaw(a){
  for(const [key,entries] of locks){
   if(!a||entries.some(e=>e.point===a)){
    for(const {point} of entries)point.old=point.p.slice();
    locks.delete(key)
   }
  }
  rebuild()
 }
 function hold(){
  for(const [point,p] of fixed){
   for(let i=0;i<3;i++)point.old[i]=point.p[i]=p[i]
  }
 }
 function begin(d,view){
  d.rotation={up:view.upV,right:view.rightV,yaw:0,pitch:0,x:0,y:0,frame:axes,
   reference:reference(d.a),offsets:group(d.a).filter(q=>q!==d.a&&!fixed.has(q))
    .map(q=>({q,v:sub(q.p,d.a.p)}))}
 }
 function rotate(v,axis,angle){
  const c=Math.cos(angle),s=Math.sin(angle);
  return add(add(mul(v,c),mul(cross(axis,v),s)),mul(axis,dot(axis,v)*(1-c)))
 }
 function prepare(d,dt){
  const r=d.rotation;
  // Apply mouse travel about the camera axes, even after the part has
  // already turned. Limit the combined angular speed on diagonal drags.
  // A head cannot turn through its own neck. Discard excess input at
  // the stop so reversing the mouse works without unwinding full turns.
  if(r.reference?.head){
   r.headX=clamp((r.headX||0)+r.yaw-(r.lastX||0),-1.5,1.5);
   r.headY=clamp((r.headY||0)+r.pitch-(r.lastY||0),-1.2,1.2);
   r.lastX=r.yaw;r.lastY=r.pitch
  }
  const dx=(r.headX??r.yaw)-r.x,dy=(r.headY??r.pitch)-r.y,arc=Math.hypot(dx,dy);
  if(arc>1e-9){
   const step=Math.min(arc,dt*8);
   const axis=add(mul(r.up,dx/arc),mul(r.right,dy/arc));
   r.frame=r.frame.map(v=>rotate(v,axis,step));
   r.x+=dx*step/arc;r.y+=dy*step/arc
  }
  for(const o of r.offsets)o.goal=applyR(r.frame,o.v)
 }
 function steer(d){
  const a=d.a;
  for(const {q,goal} of d.rotation.offsets){
   // A torque is a pair of opposing forces. Moving just the distal
   // end would push the entire character away from the grip.
   const gap=sub(goal,sub(q.p,a.p));
   const limit=a.soft?.006:.003;
   const delta=mul(gap,Math.min(a.soft?.42:.25,limit/(len(gap)||1))/(q.w+a.w));
   a.p=sub(a.p,mul(delta,a.w));
   q.p=add(q.p,mul(delta,q.w))
  }
 }
 return {locks,fixed,freeze,thaw,hold,begin,rotate,prepare,steer}
}
const jointPresets={
 loose:{stiffness:8,friction:12,range:100,freeRange:88,compliance:85},
 natural:{stiffness:28,friction:32,range:100,freeRange:94,compliance:60},
 firm:{stiffness:78,friction:68,range:58,freeRange:96,compliance:18}
};
// Massless finger joints inherit the animated wrist. Their transforms are
// shared by CPU contact queries, gloves, pads and the rendered mesh.
