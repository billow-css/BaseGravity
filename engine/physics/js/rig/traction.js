 // Resolve the load separately from the local shape/chain constraint.
 // The visible grab stays on the original point throughout the gesture.
 function attachment(d,classicTail=false){
  if(!d||statue||d.turning||d.rotation||d.pull||d.pair||pose.fixed.has(d.a))return null;
  if(d.faceLocal&&d.a===top){
   const lever=applyR(cranium.rotation,d.faceLocal);
   const travel=d.span*(2.8-1.1*clamp(d.pressure,0,1));
   const gap=sub(d.target,add(top.p,lever));
   const planar=sub(gap,mul(d.normal,dot(gap,d.normal)));
   return {a:top,target:add(top.p,planar),lever,travel,strength:clamp(d.pressure/.68,0,1.5)}
  }
  if(!d.a.soft||(!classicTail&&tails.includes(d.a)))return null;
  const chain=chains.find(c=>c.nodes.includes(d.a));
  if(!chain||!chain.base)return null;
  const {base,nodes}=chain;
  const index=nodes.indexOf(d.a);
  if(index<1||nodes.some(q=>pose.fixed.has(q)))return null;
  const a=base.b===top?top:base===upperBind?chest:base===lowerBind?waist:
   len(sub(nodes[0].r,base.a.r))<len(sub(nodes[0].r,base.b.r))?base.a:base.b;
  if(a.soft||pose.fixed.has(a))return null;
  let reach=0;
  for(let i=1;i<=index;i++)reach+=nodes[i].l;
  const soft=chain.softness??motion.softness;
  const travel=clamp(.028+reach*(.26+.38*soft),.038,.38);
  // A bent strand absorbs some travel. Once taut the remaining gap
  // acts at the root. Never infer a pull from passive swinging alone.
  const lever=sub(nodes[0].p,a.p);
  let gap=sub(d.target,d.a.p);
  if(chain.kind==='耳朵'||chain.kind==='软体'){
   // A restoring strand can bend toward the cursor while its root is
   // already loaded. Count only bending along the remaining pull, never
   // amplify it past twice the actual tracking error.
   const home=add(nodes[0].p,applyR(base.rotation,sub(d.a.r,nodes[0].r)));
   const bend=dot(sub(d.a.p,home),gap)/Math.max(1e-8,dot(gap,gap));
   gap=mul(gap,1+clamp(.30*bend,0,1))
  }
  return {a,target:add(a.p,gap),lever,travel,strength:1}
 }
 function transmit(load,dt){
  const {a,target,lever,travel,strength}=load;
  const delta=sub(target,a.p),distance=len(delta);
  if(distance<1e-7)return;
  const ratio=distance*distance/(distance*distance+travel*travel);
  const k=(.012+.988*ratio*ratio)*strength;
  const speed=dot(sub(a.p,a.old),delta)/(dt*distance);
  const f=clamp((685*distance-29*speed)*k,0,45*Math.sqrt(strength));
  const force=mul(delta,f/distance);
  a.old=sub(a.old,mul(force,dt*dt*a.w));
  if(a===top)pullFace(add(a.p,lever),force,dt)
  return Math.hypot(force[0],force[2])>5
 }
