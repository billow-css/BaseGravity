"use strict";
// Solve from the displayed frame, without moving the live rig. Every branch
// shares one pelvis and one spine. Coordinates and Jacobians are world-space.
function solveAnchorIK(r,body,iterations=15){
 const P=AnchorPhysics,J=jointCalibration,zero=[0,0,0];
 const goals=body.filter(([,s])=>s?.v[6]>0).sort(([a],[b])=>a.slot-b.slot||a.t-b.t||(a.id||0)-(b.id||0));
 if(!goals.length)return null;
 const {waist,pelvis,upper,lower,chest}=r.trunk,neck=upper[3],top=r.top;
 const hipR=r.trunk.hips(),ribR=r.trunk.torso(),bands=r.limitSettings();
 const scale=clamp(len(sub(neck.r,waist.r))/.38,.5,2);
 const nodes=[],dofs=[],landmarks=new Map(),segments=new Map(),limbs=[],envelopes=[],bounds=[];
 const compose=(A,B)=>B.map(v=>applyR(A,v));
 const local=(R,v)=>R.map(u=>dot(u,v));
 const transported=(n,x)=>add(n.at,applyR(n.R,sub(x,n.p)));
 const bounded=(x,d)=>mul(x,Math.min(1,d/(len(x)||1)));
 function log(A,B){
  const spin=add(cross(A[0],B[0]),add(cross(A[1],B[1]),cross(A[2],B[2])));
  const s=len(spin),c=dot(A[0],B[0])+dot(A[1],B[1])+dot(A[2],B[2])-1;
  if(s>1e-7)return mul(spin,Math.atan2(s,c)/s);
  if(c>0)return zero;
  // At a half turn the skew part vanishes. Pick a reproducible axis.
  const n=unit(A.map((v,i)=>add(v,B[i])).sort((a,b)=>len(b)-len(a))[0]);
  return mul(n,dot(n,spin)<0?-Math.PI:Math.PI)
 }
 function node(parent,p){
  const n={parent,p,vars:[],path:parent?parent.path.slice():[]};nodes.push(n);return n
 }
 function variable(n,axis,limits,penalty,start=0,linear=false){
  // Keep an existing out-of-range posture feasible, but never extend it.
  const d={index:dofs.length,n,axis:unit(axis),linear,start,x:0,penalty,
   lo:Math.min(0,limits[0]-start),hi:Math.max(0,limits[1]-start)};
  n.vars.push(d);n.path.push(d);dofs.push(d);return d
 }
 function joint(n,axis,bounds,range,cost,start=0){
  return variable(n,axis,mul(bounds,range),cost*scale,start)
 }
 function envelope(...vars){
  const ratio=vs=>Math.hypot(...vs.map(d=>{
   const x=d.start+d.x;
   return x/((x>=0?d.hi:d.lo)+d.start||1)
  }));
  const max=Math.max(1,ratio(vars));
  bounds.push({vars,max,ratio});
  envelopes.push(()=>{
   const k=ratio(vars)/max;
   if(k>1)for(const d of vars)d.x=(d.x+d.start)/k-d.start
  })
 }
 function mark(q,n,x=q.p){landmarks.set(q,{q,n,x});return x}
 function bone(spec,n,base=spec.rotation){segments.set(spec,{n,base})}
 const targetGroups=goals.map(([t])=>r.capsules[t.slot].group);
 const moveHip=targetGroups.includes('pelvis'),moveRibs=targetGroups.includes('thorax');
 const root=node(null,pelvis.p);
 for(const [i,v] of axes.entries()){
  const span=(moveHip?(i===1?.64:.58):i===1?.21:.24)*scale;
  variable(root,v,[-span,span],moveHip?.052:.47,0,true)
 }
 for(const [i,v] of hipR.entries()){
  const span=moveHip?1.8:i===1?.56:.33;
  joint(root,v,[-span,span],1,moveHip?.029:.16)
 }
 for(const q of [...lower,waist])mark(q,root);
 const spine=node(root,waist.p),bend=local(hipR,log(hipR,ribR));
 envelope(...[J.spine,J.turn,J.lean].map((b,i)=>joint(spine,hipR[i],b,bands[3],moveRibs?.028:.125,bend[i])));
 mark(chest,spine);mark(neck,spine);
 const head=node(spine,neck.p),look=local(ribR,log(ribR,r.cranium.rotation));
 const neckVars=[J.neck,J.neckYaw,J.neckSide].map((b,i)=>joint(head,ribR[i],b,bands[0],.021,look[i]));
 envelope(neckVars[0],neckVars[2]);
 // Preserve the fitted solver's lengths, including its calibrated foot
 // and palm markers, which can differ slightly from the imported rest rig.
 mark(top,head);
 for(const s of new Set([...r.active,r.cranium])){
  if(s?.a===neck&&s.b===top)bone(s,head);
  if(s?.a===waist&&s.b===neck)bone(s,spine,ribR);
  if(s?.a===waist&&s.b===pelvis)bone(s,root,hipR)
 }
 for(const l of r.limits){
  const {a,b,c,d,tip,isLeg:leg}=l,side=l.part.startsWith('左')?1:-1;
  const range=bands[(side===1?0:9)+(leg?12:6)],endRange=leg?range:bands[side===1?9:18];
  const aimed=goals.some(([t])=>r.capsules[t.slot].b===d);
  const pulled=goals.some(([t])=>[b,c,d].includes(r.capsules[t.slot].b));
  const base=leg?hipR:ribR;
  let collar=leg?root:spine;
  if(!leg){
   collar=node(spine,mid(upper[0].p,upper[1].p));
   joint(collar,mul(base[2],side),J.collar,range,.08);
   joint(collar,mul(base[1],-side),J.protract,range,.076);
   mark(a,collar)
  }
  const u=unit(sub(b.p,a.p)),v=unit(sub(c.p,b.p)),w=unit(sub(d.p,c.p));
  const arm=node(collar,a.p),B=mark(b,arm);
  const bend=Math.acos(clamp(dot(u,v),-1,1)),normal=cross(u,v);
  const expected=cross(u,applyR(l.upper.rotation,l.fold));
  let hinge=bend>.04&&len(normal)>.001?unit(normal):unit(expected);
  if(len(hinge)<.1)hinge=base[0];
  // Two swing axes plus axial roll. The hinge pole is transported by
  // the upper segment, so a bent elbow can swivel without changing length.
  const sideAxis=unit(cross(hinge,u));
  const flex=leg?Math.atan2(dot(u,base[2]),-dot(u,base[1])):0;
  const spread=leg?Math.asin(clamp(side*dot(u,base[0]),-1,1)):0;
  if(leg){
   joint(arm,mul(base[0],-1),J.hip,range,.024,flex);
   joint(arm,mul(base[2],side),J.hipSide,range,.029,spread)
  }else{
   joint(arm,hinge,J.shoulder,range,.022);
   joint(arm,sideAxis,[-J.spread[1],J.spread[1]],range,.022)
  }
  joint(arm,u,leg?J.hipYaw:J.upperRoll,range,.033);
  const fore=node(arm,B),C=mark(c,fore);
  const flexion=joint(fore,hinge,leg?J.knee:J.elbow,range,.016,bend);
  // A fully straight chain has zero first-order reach derivative.
  // Start on its anatomical side when the requested length is shorter.
  const distal=goals.find(([t])=>[c,d].includes(r.capsules[t.slot].b));
  if(bend<.58&&(distal||leg&&moveHip)){
   const pull=distal?sub(distal[1].v.slice(0,3),P.point(r,distal[0])):zero;
   const delta=leg&&moveHip?sub(goals.find(([t])=>r.capsules[t.slot].group==='pelvis')[1].v.slice(0,3),pelvis.p):zero;
   const L=len(sub(b.p,a.p)),M=len(sub(c.p,b.p));
   const reach=len(add(sub(c.p,a.p),sub(pull,delta)));
   const wanted=Math.acos(clamp((reach*reach-L*L-M*M)/(2*L*M),-1,1));
   if(wanted>bend){
    flexion.x=Math.min(.95,flexion.hi,(wanted-bend)*.68);
    const swing=arm.vars[0];
    swing.x=clamp(-dot(hinge,swing.axis)*flexion.x*M/(L+M),swing.lo,swing.hi)
   }
  }
  const end=node(fore,C);
  const reach=tip.end;
  const tipRef=l.parent.rotation,axis=applyR(tipRef,reach.axis);
  const sideV=applyR(tipRef,reach.side),flexV=applyR(tipRef,reach.flex);
  const error=log(tipRef,tip.rotation);
  const roll=leg?null:joint(end,w,tip.rollBones?.some(id=>id>=0)?J.foreRoll:J.plainRoll,
   endRange,.015,dot(error,w));
  const x=unit(cross(axis,flexV)),y=unit(cross(axis,sideV));
  envelope(joint(end,x,leg?J.ankle:J.wrist,endRange,.013,dot(error,x)),
   joint(end,y,leg?J.ankleSide:J.wristSide,endRange,.016,dot(error,y)));
  mark(d,end);
  bone(l.upper,arm);bone(l.parent,fore);bone(tip,end);
  limbs.push({l,arm,fore,end,roll,aimed,pulled})
 }
 function forward(){
  for(const n of nodes){
   const parent=n.parent;
   n.at=parent?transported(parent,n.p):n.p;
   let R=parent?parent.R:axes;
   for(const d of n.vars){
    d.dir=d.linear?d.axis:applyR(R,d.axis);
    if(!d.x)continue;
    if(d.linear)n.at=add(n.at,mul(d.dir,d.x));
    else R=R.map(v=>r.pose.rotate(v,d.dir,d.x))
   }
   n.R=R
  }
  for(const m of landmarks.values())m.pos=transported(m.n,m.x)
 }
 // A capsule's attachment, including its off-axis offset, is the positional
 // target. Rotation steers that same segment and never moves the handle.
 const effectors=goals.map(([t,s])=>{
  const c=r.capsules[t.slot],a=landmarks.get(c.a),b=landmarks.get(c.b);
  const n=c.group==='head'?head:c.group==='thorax'?spine:c.group==='pelvis'?root:b.n;
  const start=P.basis(r,c),turn=s.turn?P.rotationFrame(s.turn):axes;
  const base=s.base||(t.space?P.palmAt(r,t,s):s.c?.basis||s.a?.basis||start);
  const orient=!s.pin&&(s.turn||P.isPose(t))?compose(turn,base):null;
  // An explicitly posed torso carries dependent targets in the same
  // iteration. World keys and bound points never inherit this displacement.
  const space=s.space||s.a?.space||t.space;
  const parent=s.endpoint?null:space==='chest'&&(moveRibs||moveHip)?spine:
   space==='root'&&moveHip?root:null;
  const ref=parent===n?null:parent;
  const target=s.v.slice(0,3);
  const limb=limbs.find(({l})=>[l.b,l.c,l.d].includes(c.b))?.l;
  let desired=target;
  if(limb){
   // Keep the intent intact. Far outside reach, leave the excess to
   // physical traction instead of folding the torso onto the leading leg.
   const {a,b,c:wrist,d}=limb;
   const radius=len(sub(b.p,a.p))+(c.b===b?0:len(sub(wrist.p,b.p)))+
    (c.b===d?len(sub(d.p,wrist.p)):0)+len(t.offset)+.155*scale;
   desired=add(a.p,bounded(sub(target,a.p),radius))
  }
  const turning=!!s.turn;
  const weight=Math.sqrt(s.v[6]);
  const shiftWeight=weight*(s.pin?8:turning&&n===head?.42:1);
  const angular=turning?(n===head?.28:n===root||n===spine?.2:.135)
   :n===root?.16:limb?.isLeg?.038:.012;
  const turnWeight=weight*scale*angular;
  return {t,s,a,b,n,start,orient,ref,target,desired,shiftWeight,turnWeight}
 });
 const guides=[];
 for(const [t,s] of goals){
  const guide=P.guideAt(s),l=guide&&P.armFor(r,t);
  if(!l)continue;
  const arm=[l.a,l.b,l.c,l.d];
  for(let i=0;i<3;i++){
   const a=landmarks.get(arm[i]),b=landmarks.get(arm[i+1]);
   const v=mul(applyR(ribR,guide[i]),len(sub(a.x,b.x)));
   guides.push({a,b,v,w:(i===0?.42:.28)*Math.sqrt(s.v[6])})
  }
 }
 const pins=[];
 // With a pure rotation, prefer leaving some angular error over pulling
 // the entire body away from the shot. Fade this bias during translation.
 if(!moveHip&&!moveRibs){
  let steady=0;
  for(const e of effectors)if(e.s.turn&&e.n!==head){
   const delta=len(sub(e.target,P.point(r,e.t)));
   steady=Math.max(steady,1/(1+(delta/(.085*scale))**2))
  }
  if(steady)for(const q of [chest,neck,...upper.slice(0,2)])
   pins.push([landmarks.get(q),q.p,.58*steady])
 }
 for(const [q,m] of landmarks){
  const p=r.pose.fixed.get(q);
  if(p)pins.push([m,p,15])
 }
 for(const {l,aimed,pulled} of limbs){
  if(!l.isLeg||aimed)continue;
  const atFloor=q=>q.p[1]<=q.floor+.028*scale;
  if(atFloor(l.c)||atFloor(l.d)){
   for(const q of [l.c,l.d])pins.push([landmarks.get(q),q.p,pulled?.6:4])
  }
 }
 const N=dofs.length,H=new Float64Array(N*N),rhs=new Float64Array(N);
 const cols=new Float64Array(3*N),step=new Float64Array(N),factor=new Float64Array(N*N);
 function addPath(n,x,k=1,angular=false){
  for(const d of n.path){
   if(angular&&d.linear)continue;
   const v=d.linear||angular?d.dir:cross(d.dir,sub(x,d.n.at)),i=3*d.index;
   cols[i]+=v[0]*k;cols[i+1]+=v[1]*k;cols[i+2]+=v[2]*k
  }
 }
 function task(diff,w,vertical=false){
  const weight=w*w;
  for(let i=0;i<N;i++){
   const x=vertical?0:cols[i*3],y=cols[i*3+1],z=vertical?0:cols[i*3+2];
   if(!x&&!y&&!z)continue;
   rhs[i]+=weight*(x*diff[0]+y*diff[1]+z*diff[2]);
   for(let j=0;j<=i;j++)H[i*N+j]+=weight*(x*cols[3*j]+y*cols[3*j+1]+z*cols[3*j+2])
  }
  cols.fill(0)
 }
 function evaluate(e,build){
  const {a,b,n,t,s,start,ref,orient}=e;
  const target=build?e.desired:e.target;
  const R=compose(n.R,start),offset=applyR(R,t.offset);
  const point=add(mix(a.pos,b.pos,t.t),offset);
  const wanted=ref?transported(ref,target):target;
  const delta=sub(wanted,point),frame=orient&&(ref?compose(ref.R,orient):orient);
  const spin=frame?log(R,frame):zero;
  if(!build)return {t,point,target:wanted,gap:len(delta),angle:s.turn?len(spin):0,frame:s.turn?frame:R,relative:ref?.R};
  if(build==='cost')return dot(delta,delta)*e.shiftWeight**2+dot(spin,spin)*e.turnWeight**2;
  addPath(a.n,a.pos,1-t.t);addPath(b.n,b.pos,t.t);
  if(len(offset)>1e-8){addPath(n,point);addPath(n,sub(point,offset),-1)}
  if(ref)addPath(ref,wanted,-1);
  task(bounded(delta,.36*scale),e.shiftWeight);
  if(frame){
   addPath(n,zero,1,true);
   if(ref)addPath(ref,zero,-1,true);
   task(bounded(spin,.85),e.turnWeight)
  }
 }
 function guideLoss(build){
  let cost=0;
  for(const {a,b,v,w} of guides){
   const wanted=applyR(spine.R,v),diff=sub(wanted,sub(b.pos,a.pos));
   if(build){
    addPath(b.n,b.pos);addPath(a.n,a.pos,-1);
    addPath(spine,add(spine.at,wanted),-1);addPath(spine,spine.at);
    task(diff,w)
   }
   cost+=dot(diff,diff)*w*w
  }
  return cost
 }
 // Damped least squares with a small active set. A saturated wrist or
 // hinge loses its blocked column so the remaining joints take the load.
 function loss(){
  let value=guideLoss(false);
  for(const e of effectors)value+=evaluate(e,'cost');
  for(const [m,target,w] of pins){
   const delta=sub(target,m.pos);
   value+=dot(delta,delta)*w*w
  }
  for(const {q,pos} of landmarks.values()){
   const gap=Math.min(0,pos[1]-Math.min(q.floor??q.radius,q.p[1]));
   value+=36*gap*gap
  }
  for(const d of dofs)value+=(d.x*d.penalty)**2;
  return value
 }
 function adjust(){
  let blocked=false;
  for(let pass=0;pass<4;pass++){
   blocked=false;
   for(let i=0;i<N;i++){
    const row=i*N,d=dofs[i];
    if(d.blocked){step[i]=0;continue}
    let b=rhs[i];
    for(let j=0;j<=i;j++){
     if(dofs[j].blocked)continue;
     let v=H[row+j];
     for(let k=0;k<j;k++)if(!dofs[k].blocked)v-=factor[row+k]*factor[j*N+k];
     if(i===j)factor[row+i]=Math.sqrt(Math.max(v,1e-9));
     else{factor[row+j]=v/factor[j*N+j];b-=factor[row+j]*step[j]}
    }
    step[i]=b/factor[row+i]
   }
   for(let i=N-1;i>=0;i--){
    const d=dofs[i];
    if(d.blocked)continue;
    let v=step[i];
    for(let j=i+1;j<N;j++)v-=factor[j*N+i]*step[j];
    step[i]=v/factor[i*N+i]
   }
   for(const d of dofs){
    const dx=step[d.index];
    if((dx>0&&d.x>=d.hi-1e-7)||(dx<0&&d.x<=d.lo+1e-7)){
     d.blocked=true;blocked=true;step[d.index]=0
    }
   }
   // A coupled, elliptical stop needs a tangent plane. Clipping just
   // the wrist after solving would displace the hand and jerk the shoulder.
   if(!pass)for(const {vars,max,ratio} of bounds){
    if(ratio(vars)<max*.98)continue;
    const row=vars.map(d=>{
     const x=d.start+d.x,limit=d.start+(x>0?d.hi:d.lo);
     return x/(limit*limit||1)
    });
    if(vars.reduce((s,d,i)=>s+row[i]*step[d.index],0)<=0)continue;
    for(const [i,d] of vars.entries())for(let j=0;j<=i;j++){
     H[d.index*N+vars[j].index]+=row[i]*row[j]*2
    }
    blocked=true
   }
   if(!blocked)break
  }
  // Scale the complete update together. Per-joint clipping breaks
  // cancellation between the root and a planted foot.
  let fraction=.86;
  for(const d of dofs){
   const cap=d.linear?.065*scale:.39;
   fraction=Math.min(fraction,cap/(Math.abs(step[d.index])||1e-8))
  }
  const prev=iterations>3?loss():Infinity;
  for(const d of dofs){d.before=d.x;d.blocked=false}
  for(let attempt=0;attempt<5;attempt++){
   let amount=0;
   for(const d of dofs){
    d.x=clamp(d.before+step[d.index]*fraction,d.lo,d.hi);
    amount=Math.max(amount,Math.abs(d.x-d.before))
   }
   for(const limit of envelopes)limit();
   forward();
   if(prev===Infinity||loss()<=prev+1e-10)return amount;
   fraction*=.5
  }
  for(const d of dofs)d.x=d.before;
  forward();return 0
 }
 forward();
 for(let it=0;it<iterations;it++){
  H.fill(0);rhs.fill(0);
  for(const d of dofs){
   const k=d.penalty*d.penalty;
   H[d.index*(N+1)]=k+(.024*scale)**2;rhs[d.index]=-k*d.x
  }
  for(const e of effectors)evaluate(e,true);
  guideLoss(true);
  for(const [m,target,w] of pins){
   addPath(m.n,m.pos);task(sub(target,m.pos),w)
  }
  for(const {q,n,pos} of landmarks.values()){
   const min=Math.min(q.floor??q.radius,q.p[1]);
   if(pos[1]>=min)continue;
   addPath(n,pos);task([0,min-pos[1],0],6,true)
  }
  const change=adjust();
  if(change<1e-5)break
 }
 const points=new Map(),frames=new Map(),rolls=new Map();
 for(const [q,m] of landmarks)points.set(q,m.pos);
 for(const [s,{n,base}] of segments)frames.set(s,compose(n.R,base));
 for(const {l,roll} of limbs)if(roll)rolls.set(l.tip,(l.tip.twist||0)+roll.x);
 if(iterations>3){
  // While paused, transport the existing deformation with its host.
  // Do not run a second accessory simulation or accumulate velocities.
  for(const chain of r.chains){
   const n=segments.get(chain.base)?.n;
   if(!n)continue;
   for(const q of chain.nodes)points.set(q,transported(n,q.p));
   for(const s of chain.bones)frames.set(s,compose(n.R,s.rotation))
  }
 }
 const sourceAxis=waist.chestAxis||unit(sub(upper[0].p,upper[1].p));
 // Referenced targets inherit the intentional pose of a parent, never
 // a compensating motion caused by solving the child itself.
 const viewFrames={
  root:moveHip?{p:root.at,R:compose(root.R,hipR)}:{p:pelvis.p,R:hipR,unchanged:true},
  chest:moveHip||moveRibs?{p:transported(spine,chest.p),R:compose(spine.R,ribR)}:{p:chest.p,R:ribR,unchanged:true}
 };
 return {points,frames,rolls,viewFrames,chestAxis:applyR(spine.R,sourceAxis),
  errors:effectors.map(e=>evaluate(e,false))}
}
