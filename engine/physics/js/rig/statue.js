 // The entire posed skeleton shares one transform. Only explicit pose locks
 // anchor it to the world. Contact planes translate the whole body together.
 let statue=false;
 function setStatue(on){
  drive.plan=null;drive.gain=0;drive.arms=0;drive.rise=null;drive.clock=0;
  statue=!!on;wake();
  for(const q of P)q.old=q.p.slice();
  for(const f of hands.digits)f.paused=null
 }
 function rigidStep(dt,g,drag,eye,environment){
  if(pose.fixed.size){for(const q of P)q.old=q.p.slice();return}
  let velocity=[0,0,0];
  for(const q of body)velocity=add(velocity,sub(q.p,q.old));
  velocity=mul(velocity,.999/body.length);velocity[1]-=g*dt*dt;
  for(const q of P)q.old=q.p.slice();
  if(drag?.rotation){
   const prev=drag.rotation.frame;
   pose.prepare(drag,dt);
   const rotate=v=>applyR(drag.rotation.frame,prev.map(axis=>dot(axis,v)));
   const pivot=drag.a.p,turn=p=>add(pivot,rotate(sub(p,pivot)));
   for(const q of P)q.p=turn(q.p);
   for(const spec of segments)spec.rotation=spec.rotation.map(rotate);
   for(const part of hands.visible){
    part.p=turn(part.p);part.q=turn(part.q);part.rot=part.rot.map(rotate)
   }
  }
  if(drag){
   const delta=sub(drag.target,drag.a.p);
   velocity=mul(delta,Math.min(.24,dt*6/(len(delta)||1)))
  }
  const shift=[...velocity],contacts=environment?.(true);
  for(let pass=0;pass<3;pass++){
   if(contacts)for(const {a,b,t,n,target} of contacts){
    const gap=target-dot(add(mix(a.p,b.p,t),shift),n);
    if(gap>0)for(let j=0;j<3;j++)shift[j]+=gap*n[j]
   }
   if(eye)for(const q of contactsAtEye){
    const next=add(q.p,shift),d=sub(outsideEye(q,next,eye),next);
    for(let j=0;j<3;j++)shift[j]+=d[j]
   }
   for(const q of P)shift[1]=Math.max(shift[1],(q.soft?q.radius:q.floor??q.radius)-q.p[1])
  }
  const grounded=shift[1]>velocity[1]+1e-8;
  for(let j=0;j<3;j++){
   if((shift[j]-velocity[j])*velocity[j]<0)velocity[j]=0;
   if(grounded&&j!==1&&!drag)velocity[j]*=.86
  }
  for(const q of P){
   q.p=add(q.p,shift);q.old=sub(q.p,velocity)
  }
  for(const part of hands.visible){part.p=add(part.p,shift);part.q=add(part.q,shift)}
 }
