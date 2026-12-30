 // Keep the local indentation and shear tied to the picked triangle
 // even when its normal turns away from the original camera ray.
 function contactFrame(hit){
  const [a,b,c]=hit.ids.map(i=>base.subarray(3*i,3*i+3));
  const u=sub(b,a),v=sub(c,a);
  return len(cross(u,v))>1e-10?frame(u,v):null
 }
 function transport(c){
  if(!c.frame)return;
  const next=contactFrame(c.hit);
  if(!next)return;
  const move=v=>applyR(next,c.frame.map(axis=>dot(axis,v)));
  c.n=unit(move(c.n));c.tangent=move(c.tangent);
  if(c.grip)c.grip.shear=move(c.grip.shear);
  c.frame=next
 }
 let poseVersion=0;
 function sync(){
  poseVersion++;
  pose=rig.skin();skin(pose);
  if(hook?.frame)transport(hook);
  if(second?.frame)transport(second);
  for(const c of trail)if(c.frame)transport(c)
 }
 function start(h){
  const s=support(h);
  if(!s.head&&layerMaterials.has(h.m)){
   s.layer=true;s.pad=padMaterials.has(h.m);
   s.max=s.pad?Math.min(.015,s.limit):s.limit;
   s.limit=Math.min(s.max,settings.radius*.42,.035)
  }
  hook={hit:h,s,palm:rig.hands?.press(h,blend(h,rest)),patch:patch(h,settings.radius),x:0,v:0,tangent:[0,0,0],n:h.normal,
   force:0,creep:0,sigma:settings.radius,anchor:h.p};
  return hook
 }
 function bindGrab(drag,c,previous){
  // Keep the last actual surface sample. A fast pull may have skipped
  // short-slide samples or left the silhouette before reaching threshold.
  if(!hook){
   trail=trail.filter(t=>t!==c);
   hook=c
  }
  c.frame=contactFrame(c.hit);
  c.grip={drag,last:previous,shear:c.tangent.slice()};
  c.force=0
 }
 function bindSecond(drag,hit){
  const primary=hook;
  second=start(hit);
  bindGrab(drag,second,drag.target);
  hook=primary
 }
 function retire(c){
  if(!c)return;
  c.grip=null;
  if(c.x>1e-5)trail.push(c);
  if(trail.length>8)trail.shift()
 }
 function dropOne(primary){
  retire(primary?hook:second);
  if(primary)hook=second;
  second=null
 }
 function end(){
  retire(hook);retire(second);
  hook=second=null
 }
 function slide(h){
  if(!hook||!h)return;
  const prev=hook,move=sub(h.p,prev.anchor);
  const along=sub(move,mul(h.normal,dot(move,h.normal)));
  const tangent=add(prev.tangent,mul(along,settings.friction));
  const crossedPad=!!prev.s.pad!==padMaterials.has(h.m);
  if(crossedPad||len(sub(blend(prev.hit,contactRest),blend(h,contactRest)))>settings.radius*.28){
   end();start(h);hook.x=Math.min(hook.s.limit,prev.x*.85)
  }
  if(hook===prev)hook.palm=rig.hands?.press(h,blend(h,rest));
  hook.anchor=h.p;
  hook.tangent=mul(tangent,Math.min(1,.045/(len(tangent)||1)))
 }
 function solveContact(c,pressed,dt,live){
  const {s,hit}=c;
  if(pressed&&settings.radius!==c.sigma){
   c.patch=patch(hit,settings.radius);c.sigma=settings.radius;
   if(s.head)s.limit=headLimit(c.sigma);
   if(s.layer)s.limit=Math.min(s.max,c.sigma*.42,.035)
  }
  if(!c.frame){
   const [a,b,d]=hit.ids.map(pt);
   let normal=unit(cross(sub(b,a),sub(d,a)));
   if(dot(normal,hit.dir)>0)normal=mul(normal,-1);
   if(len(normal)>.9)c.n=unit(mix(c.n,normal,.12))
  }
  // Compression is measured from the animated reference, never in world Y.
  const k=settings.stiffness*(s.joint?1.85:1)*(isCloth(hit.m) ? .78 : 1);
  const load=settings.pressure*36*(c.pressureScale??1);
  if(!pressed){
   // Parallel fast and slow relaxation. A short tap leaves little slow
   // deformation. Neither branch can reverse or drive the skeleton.
   const cloth=isCloth(hit.m);
   const fast=cloth ? .055 : .036, slow=cloth ? .18 : .125;
   const quick=(c.x-c.creep)*Math.exp(-dt/fast);
   c.creep*=Math.exp(-dt/slow);
   c.x=quick+c.creep;c.force=0;c.v=0;
   c.tangent=mul(c.tangent,Math.exp(-dt*(cloth?12:18)));
   return
  }
  const mass=.18,drag=Math.max(settings.viscosity,2*Math.sqrt(mass*k));
  const vel=(mass*c.v+dt*(load-k*c.x))/(mass+dt*drag+dt*dt*k);
  const x=clamp(c.x+vel*dt,0,s.limit);
  c.v=x===s.limit||x===0?0:vel;c.x=x;
  c.creep=Math.min(x,c.creep+(x*(isCloth(hit.m) ? .32 : .24)-c.creep)*(1-Math.exp(-dt*9)));
  c.force=Math.max(0,k*x+drag*c.v,x>=s.limit?load:0);
  if(c.palm){
   const depth=clamp(x/Math.min(.022,s.limit),0,1);
   c.palm.amount=depth*Math.min(1,settings.pressure*1.25)
  }
  if(c.grip){
   const g=c.grip,delta=sub(g.drag.target,g.last);
   g.last=g.drag.target;
   // Keep static shear while held. Further travel can reverse it, but
   // cannot stretch the patch indefinitely or slide to another limb.
   const along=sub(delta,mul(c.n,dot(delta,c.n)));
   const demand=add(g.shear,mul(along,settings.friction));
   const limit=Math.min(.045,c.sigma*.55);
   g.shear=mul(demand,Math.min(1,limit/(len(demand)||1)));
   c.tangent=mix(c.tangent,g.shear,1-Math.exp(-dt*42))
  }else c.tangent=mul(c.tangent,Math.exp(-dt*6));
  // During a grab the skeletal solver already applies the traction.
  // Petting uses the compression and shear fields only. Repeated
  // strokes must not accumulate torque on the neck or drive a grab.
  if(live&&!c.stroke&&!c.grip&&!c.faceControl&&!c.pet){
   const p=blend(hit,pt);
   const tangentF=mul(c.tangent,Math.min(470,c.force*settings.friction/(len(c.tangent)||1)));
   drive(s,p,add(mul(c.n,-c.force),tangentF),dt)
  }
  if(isCloth(hit.m)){
   // All vertices of a cell use the same shear vector. Only the
   // strongest weight can win, even across multiple simultaneous grabs.
   if(c.cellPatch!==c.patch){
    const weights=new Map();
    for(const [id,w] of c.patch){
     const cell=owner[id];
     if(cell>=0&&w>(weights.get(cell)||0))weights.set(cell,w)
    }
    c.cells=[];weights.forEach((w,id)=>c.cells.push([id,w]));c.cellPatch=c.patch
   }
   const speed=len(c.tangent);
   if(speed>0)for(const [cell,w] of c.cells){
    const n=nodes[cell];
    if(len(n.target)<speed*w){
     if(kernel)n.target.set(mul(c.tangent,w));else n.target=mul(c.tangent,w)
    }
   }
  }
 }
 function paint(c,total){
  if(c.s.head||c.s.layer){
   // Blend whole fields, including decaying slide contacts. Choosing a
   // different winning normal per vertex can split two coincident layers.
   if(!c.x)return;
   const slide=mul(c.tangent,Math.min(c.stroke ? .52 : .28,c.x*(c.s.head ? (c.stroke ? .65 : .35) : 1)/(len(c.tangent)||1)));
   const delta=add(mul(c.n,-c.x),slide),share=c.x/total;
   if(kernel)return kernel.paint(c.patch,out,delta,c.x,share);
   for(const [id,w] of c.patch){
    const j=id*4;
    for(let k=0;k<3;k++)out[j+k]+=delta[k]*w*share;
    out[j+3]+=c.x*w*share
   }
   return
  }
  for(const [id,w] of c.patch){
   if(headMask[id])continue;
   const q=c.x*w,j=id*4;
   // Overlapping old and new footprints must not add duplicate compression.
   if(out[j+3]>=q)continue;
   for(let k=0;k<3;k++)out[j+k]+=-c.n[k]*(q-out[j+3])+c.tangent[k]*w*(c.stroke ? .52 : .28);
   out[j+3]=q
  }
 }
