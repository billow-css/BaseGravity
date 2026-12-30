 get kind(){return state(this).r.ball?'ball':'humanoid'}
 get solver(){return state(this).r.ball?'ball':'classic'}
 get backend(){return state(this).r.backend??'ball'}
 get position(){return state(this).r.origin().slice()}
 get joints(){
  const {r}=state(this);
  return r.body.map((q,index)=>({
   index,label:q.label||'',position:q.p.slice(),velocity:mul(sub(q.p,q.old),1/fixedDelta),
   inverseMass:q.w,fixed:r.pose.fixed.has(q),radius:q.radius,
   groundDepth:q.depthSum||0,groundLoad:q.w?(q.depthSum||0)/(fixedDelta**2*q.w):0
  }))
 }
 get hinges(){
  const {r}=state(this);
  return r.limits.map(t=>{
   const {a,b,c}=t;
   return {index:r.body.indexOf(b),label:b.label,parent:r.body.indexOf(a),child:r.body.indexOf(c),
    ...hingeFrame(t)}
  })
 }
 get torqueJoints(){
  const {r,segments}=human(this);
  return Array.from(segments,([q,j])=>({index:r.body.indexOf(q),label:q.label,hinge:!!j.hinge,
   segments:[j.parent,j.from,j.pivot,j.child].map(p=>r.body.indexOf(p))}))
 }
 get environmentContacts(){return state(this).contacts}
 writeState(target=new Float64Array(state(this).r.body.length*6)){
  const nodes=state(this).r.body;
  if(!(target instanceof Float64Array)||target.length<nodes.length*6)throw new RangeError('Expected Float64Array(6 * jointCount)');
  for(let i=0;i<nodes.length;i++){
   const q=nodes[i];
   for(let k=0;k<3;k++){
    target[6*i+k]=q.p[k];
    target[6*i+3+k]=(q.p[k]-q.old[k])/fixedDelta
   }
  }
  return target
 }
 applyForce(index,force,at){queueLoad(this,index,force,at,1)}
 applyImpulse(index,impulse,at){queueLoad(this,index,impulse,at,1/fixedDelta)}
 applyTorque(index,torque){
  const a=human(this),joint=a.segments.get(point(a,index));
  if(!joint)throw new RangeError('Expected a limb joint or neck');
  if(typeof torque==='number'&&!joint.hinge)throw new TypeError('Expected a world torque vector');
  a.torques.push({joint,torque:typeof torque==='number'?scalar(torque,'torque'):vec(torque)})
 }
 clearLoads(){
  const a=state(this);
  a.loads.length=a.torques.length=0
 }
 tune(values){human(this).r.tune(values)}
 configureParts(parts){human(this).r.configureParts(parts)}
