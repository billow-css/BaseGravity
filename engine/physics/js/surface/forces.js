 // Layered materials share a field in the reference pose. Other probes
 // follow mesh edges so they cannot jump across disconnected components.
 const stamp=new Uint32Array(nv),queue=new Uint32Array(nv);let visit=0;
 function patch(hit,sigma){
  if(onHead(hit)){
   // Nearby layers under a mask share a small flat contact core.
   const core=maskIds.size?Math.min(.014,sigma*.4):0;
   return volumePatch(blend(hit,contactRest),sigma,headIds,core,headPose.size?headPose:null)
  }
  const center=blend(hit,rest),result=[];let n=0;visit++;
  if(layerMaterials.has(hit.m))return volumePatch(center,sigma,layerIds,padMaterials.has(hit.m) ? .018 : 0);
  for(const id of hit.ids){stamp[id]=visit;queue[n++]=id}
  for(let j=0;j<n;j++){
   const id=queue[j],l=id*16;
   const d2=(center[0]-data[l])**2+(center[1]-data[l+1])**2+(center[2]-data[l+2])**2;
   if(d2>9*sigma*sigma&&j>=3)continue;
   result.push([id,Math.exp(-.5*d2/(sigma*sigma))]);
   for(let e=heads[id];e>=0;e=links[e]){
    const next=to[e];if(stamp[next]===visit)continue;
    stamp[next]=visit;queue[n++]=next
   }
  }
  return result
 }
 // Attach a sample to either a physical segment or the shared support at
 // a hinge. The virtual support adds no mass and no second contact impulse.
 const virtual=rig.limits.map(t=>({a:t.b,b:t.b,r:t.b.radius,joint:t}));
 function support(h){
  const center=blend(h,rest);
  if(rig.ball)return {weights:[[rig.top,1]],limit:.115,label:'球体',joint:false};
  if(onHead(h))return {weights:[[rig.top,1]],limit:headLimit(settings.radius),label:rig.top.label,head:true,joint:false};
  let best=Infinity,selected,t,dist;
  for(const c of [...rig.capsules,...virtual]){
   const u=sub(c.b.r,c.a.r),v=sub(center,c.a.r),f=clamp(dot(u,v)/(dot(u,u)||1),0,1);
   const d=len(sub(v,mul(u,f))),cost=d-c.r*(c.joint?1.22:1);
   if(cost<best){best=cost;selected=c;t=f;dist=d}
  }
  const {a,b,r,joint}=selected;
  const weights=joint?[[joint.a,.16],[joint.b,.68],[joint.c,.16]]:a===b?[[a,1]]:[[a,1-t],[b,t]];
  const flexible=rig.chains.flatMap(c=>c.nodes.slice(1)).find(p=>len(sub(p.r,center))<p.radius+.026);
  if(flexible&&best>-.015)return {weights:[[flexible,1]],limit:.018,label:flexible.label,joint:false};
  const limit=clamp(dist-r*(joint ? .84 : .62),.006,joint ? .024 : .065);
  return {weights,limit,label:joint?a.label+' · 关节支撑':a.label,joint:!!joint}
 }
 // Distribute the contact force once. An equal/opposite pair transfers
 // the off-axis moment to the nearest non-collinear support particles.
 // Tangential travel first takes up the soft patch's compliance. Only
 // excess displacement reaches the skeleton, never a stationary press.
 function stroke(hit,previous,delta,strength=1){
  const n=hit.normal;
  const d=add(previous,delta);
  const shear=sub(d,mul(n,dot(n,d))),distance=len(shear);
  const slack=clamp(settings.radius*.55,.036,.065);
  const stored=mul(shear,Math.min(1,slack/(distance||1)));
  const excess=Math.min(.065,Math.max(0,distance-slack));
  if(excess>.00001){
   const patch=support(hit);
   if(!patch.weights.every(([q])=>rig.pose.fixed.has(q))){
    drive(patch,hit.p,mul(shear,excess*1920*strength/distance),1/120,true);
    return {stored,pushed:true}
   }
  }
  return {stored,pushed:false}
 }
 function nudge(hit,dir,strength=1){
  const patch=support(hit);
  // A tap presses the surface briefly even if down and up straddle no
  // physics frame. Keep it independent of the current left-hand grab.
  if(!hook){
   const pulse=start(hit);
   pulse.stroke=true;pulse.pressureScale=1.18*strength;pulse.remaining=.084*Math.sqrt(strength);
   pulse.x=Math.min(.001,pulse.s.limit);
   pulse.palm=null;
   retire(pulse);hook=null
  }
  if(patch.weights.every(([q])=>rig.pose.fixed.has(q)))return false;
  drive(patch,hit.p,mul(dir,(rig.ball?90:195)*strength),1/120,true);
  return true
 }
 function drive(s,p,f,dt,rolling=false){
  if(rig.ball){rig.press(p,f,dt);return}
  // A force couple rotates the segment without also translating it.
  const linear=rolling?mul(f,.52):f;
  let center=[0,0,0];
  function apply(q,force){
   if(q.w)q.old=sub(q.old,mul(force,dt*dt*q.w))
  }
  for(const [q,w] of s.weights){center=add(center,mul(q.p,w));apply(q,mul(linear,w))}
  const pivot=s.weights[0][0];
  if(pivot.soft)return;
  let torque=cross(sub(p,center),f);
  if(rolling)torque=mul(torque,Math.min(1.6,(s.head?13:39)/(len(torque)||1)));
  if(s.head)torque=rig.turnHead(torque,dt);
  for(const q of rig.body){
   const arm=sub(q.p,pivot.p),d=dot(arm,arm);
   if(d<.016||d>.24)continue;
   const couple=mul(cross(torque,arm),1/d);
   apply(q,couple);apply(pivot,mul(couple,-1));torque=sub(torque,cross(arm,couple));
   if(len(torque)<.0001)break
  }
 }
