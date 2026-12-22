"use strict";
// Spatial attachments use capsule coordinates, never a world-space bone override.
function createAnchorPhysics(){
 function basis(r,c){
  if(c.group==='head')return r.cranium.rotation;
  if(c.group==='thorax')return r.trunk.torso();
  if(c.group==='pelvis')return r.trunk.hips();
  const l=r.limits.find(l=>[l.a,l.b,l.c].includes(c.a)&&[l.b,l.c,l.d].includes(c.b));
  const spec=l&&(c.a===l.c?l.tip:c.a===l.a?l.upper:l.parent);
  return spec?.rotation||r.active.find(s=>s?.a===c.a&&s.b===c.b)?.rotation||axes
 }
 function point(r,t){
  const c=r.capsules[t.slot];
  return add(mix(c.a.p,c.b.p,t.t),applyR(basis(r,c),t.offset))
 }
 function attach(r,p){
  let best=Infinity,pick;
  r.capsules.forEach((c,slot)=>{
   const line=sub(c.b.p,c.a.p),t=clamp(dot(sub(p,c.a.p),line)/(dot(line,line)||1),0,1);
   const delta=sub(p,mix(c.a.p,c.b.p,t)),distance=len(delta)-c.r;
   if(distance>=best)return;
   best=distance;
   const part={head:'头部',thorax:'胸廓',pelvis:'骨盆'}[c.group]||c.group;
   pick={slot,t,offset:basis(r,c).map(v=>dot(v,delta)),name:part}
  });
  return pick
 }
 // Pelvis targets use the actor's entry frame. Following the very pelvis
 // being translated would make the destination run away on every step.
 const roots=new WeakMap();
 function setOrigin(r,ref){
  const basis=ref||{p:r.trunk.pelvis.p.slice(),R:r.trunk.hips().map(v=>v.slice())};
  roots.set(r,basis);return basis
 }
 function source(r,t){
  if(t.space==='origin')return roots.get(r)||setOrigin(r);
  const chest=t.space==='chest';
  return {p:(chest?r.trunk.chest:r.trunk.pelvis).p,R:chest?r.trunk.torso():r.trunk.hips()}
 }
 function reference(r,t){
  if(!t.space||t.space==='world')return null;
  const {R,p}=source(r,t);
  return {p:p.slice(),R:R.map(x=>x.slice())}
 }
 function space(r,t,v,inverse=false,vector=false,frame=null){
  if(!t.space||t.space==='world')return v.slice();
  const {R,p}=frame||source(r,t);
  const origin=vector?[0,0,0]:p;
  const x=v.slice(0,3);
  const y=inverse?R.map(d=>dot(d,sub(x,origin))):add(origin,applyR(R,x));
  if(!vector&&v.length===7)return [...y,...space(r,t,v.slice(3,6),inverse,true,frame),v[6]];
  return [...y,...v.slice(3)]
 }
 // A trial retains the input in the frozen editing frame. Reproject it
 // into the actor's current frame each substep without accumulating drift.
 function trial(r,edit){
  if(!edit.reference)return edit;
  const move=(v,dir)=>space(r,edit,space(r,edit,v,true,dir,edit.reference),false,dir);
  return {...edit,v:move(edit.v,false),turn:edit.turn&&move(edit.turn,true),
   base:edit.base?.map(d=>move(d,true))}
 }
 function worldKey(r,t,k,frames){
  const ref=k.space?k:t,frame=frames?.[ref.space];
  const o={...k,v:space(r,ref,k.v,false,false,frame)};
  if(k.localTurn&&k.turn)o.turn=space(r,ref,k.turn,false,true,frame);
  for(const d of ['in','out'])if(k[d])o[d]=space(r,ref,k[d],false,true,frame);
  return o
 }
 function palmBasis(r,t,k){
  const ref=k?.palm?k:t;
  return ref.palm.map(v=>space(r,ref,v,false,true))
 }
 function palmAt(r,t,seg){
  const x=palmBasis(r,t,seg?.a);
  if(!seg?.b||!seg.progress)return x;
  const y=palmBasis(r,t,seg.b);
  const R=axes.map(v=>applyR(y,x.map(w=>dot(v,w))));
  const skew=[R[1][2]-R[2][1],R[2][0]-R[0][2],R[0][1]-R[1][0]];
  const cos=clamp((R[0][0]+R[1][1]+R[2][2]-1)/2,-1,1);
  if(cos>.9999999)return x;
  const axis=len(skew)>1e-6?unit(skew):unit(R.map((v,i)=>add(v,axes[i])).sort((a,b)=>len(b)-len(a))[0]);
  return x.map(v=>r.pose.rotate(v,axis,Math.acos(cos)*seg.progress))
 }
 const isPose=t=>!!t.space&&!t.contact;
 function modelTrack(r,part,actor,contact=true){
  const c=r.capsules[part.slot],ref=c.group==='pelvis'?'origin':'root';
  const t={...part,kind:'body',actor,keys:[],space:ref};
  if(contact)t.contact=true;
  t.palm=basis(r,c).map(v=>space(r,t,v,true,true));
  return t
 }
 function hand(r,t){
  const c=r.capsules[t.slot];
  return r.limits.find(l=>!l.isLeg&&l.c===c.a&&l.d===c.b)
 }
 function control(r,c){
  if(c.group==='head')return '头部';
  if(c.a===r.trunk.pelvis&&c.b===r.trunk.waist)return '骨盆';
  const l=r.limits.find(l=>l.c===c.a&&l.d===c.b);
  if(l)return l.part[0]+(l.isLeg?'脚':'手')
 }
 // Send finite velocity corrections to the existing LTS solvers. Never
 // overwrite a simulated joint with the geometric preview.
 function driveBody(r,body,dt){
  const plan=solveAnchorIK(r,body,3);
  if(!plan)return;
  const weights=new Map();
  const addWeight=(q,w)=>weights.set(q,Math.max(w,weights.get(q)||0));
  for(const {t} of plan.errors){
   if(!isPose(t))continue;
   const w=body.find(([track])=>t===track)[1].v[6],c=r.capsules[t.slot];
   const limb=r.limits.find(l=>l.d===c.b);
   if(limb){
    for(const q of [limb.b,limb.c,limb.d])addWeight(q,w);
    addWeight(limb.a,w*.38)
   }else if(c.group==='head'){
    addWeight(r.top,w);addWeight(r.trunk.upper[3],w*.4)
   }else for(const q of [...r.trunk.lower,r.trunk.waist])addWeight(q,w);
   for(const q of [...r.trunk.upper,...r.trunk.lower,r.trunk.waist])addWeight(q,.12*w)
  }
  for(const [q,w] of weights){
   if(r.pose.fixed.has(q))continue;
   const error=sub(plan.points.get(q),q.p),v=sub(q.p,q.old);
   const dv=sub(mul(error,510*w*dt*dt),mul(v,32*Math.min(w,Math.sqrt(w))*dt));
   impulse(q,cap(dv,dt*dt*70*w))
  }
 }
 function armFor(r,t){
  const c=r.capsules[t.slot];
  return r.limits.find(l=>!l.isLeg&&[l.b,l.c,l.d].includes(c.b))
 }
 // A palm position does not determine an elbow plane. Retain the animator's
 // bend and wrist directions in the posed chest frame, never world positions.
 function armGuide(r,l,plan){
  const {waist,upper}=r.trunk;
  const ribs=r.active.find(s=>s?.a===waist&&s.b===upper[3]);
  const R=plan.frames.get(ribs)||r.trunk.torso();
  const point=q=>plan.points.get(q);
  const direction=(a,b)=>unit(sub(point(b),point(a)));
  return [direction(l.a,l.b),direction(l.b,l.c),direction(l.c,l.d)].map(u=>R.map(v=>dot(v,u)))
 }
 function guideAt(s){
  if(s.pin||s.endpoint||!s.a?.arm||!s.b?.arm)return null;
  const u=s.progress||0;
  return s.a.arm.map((v,i)=>{
   const next=s.b.arm[i],x=mix(v,next,u);
   return len(x)<1e-5?v:unit(x)
  })
 }
 // Reachable local arms use the articulated joint motors. A world grip
 // would ask the balance controller to absorb a pull on the whole body.
 function armMotion(r,body){
  const arms=r.limits.filter(l=>!l.isLeg),driven=new Set();
  let mask=0,power=0;
  for(const [t,s] of body){
   const i=arms.findIndex(l=>[l.b,l.c,l.d].includes(r.capsules[t.slot].b));
   if(i<0||s.pin||s.endpoint||!s.v[6]||!['root','chest'].includes(s.space||s.a?.space||t.space))continue;
   mask|=1<<(i*2);driven.add(t);power=Math.max(power,s.v[6])
  }
  if(!mask)return;
  const plan=solveAnchorIK(r,body,7);
  const point=q=>plan.points.get(q)||q.p;
  const {waist,upper}=r.trunk,legs=r.limits.filter(l=>l.isLeg);
  const hip=mid(point(legs[0].a),point(legs[1].a));
  const packet=[mask|512,Math.min(1,power),0,0,0,0];
  for(const q of [waist,upper[3],r.top,...r.limits.flatMap(l=>[l.a,l.b,l.c,l.d])])
   packet.push(...sub(point(q),hip));
  for(const l of arms){
   const frame=s=>plan.frames.get(s)||s.rotation;
   packet.push(...unit(applyR(frame(l.upper),l.fold)),...unit(applyR(frame(l.tip),l.tip.end.side)),0,0,0,0)
  }
  return {packet,driven}
 }
 // Constrain just the nearest particle. Recompute the lever offset
 // before each substep so an off-centre surface pick can still pivot.
 function pinPoints(r,pairs){
  const {fixed,locks}=r.pose,installed=[];
  for(const [t,seg] of pairs){
   const c=r.capsules[t.slot],q=t.t>.5?c.b:c.a;
   if(fixed.has(q)||locks.has(q))continue;
   const p=add(q.p,sub(seg.v.slice(0,3),point(r,t)));
   fixed.set(q,p);locks.set(q,[{point:q,p}]);installed.push(q)
  }
  return ()=>{for(const q of installed){fixed.delete(q);locks.delete(q)}}
 }
 function planeBasis(p){
  const n=unit(p.n),t=p.u&&sub(p.u,mul(n,dot(n,p.u)));
  const x=t&&len(t)>1e-6?unit(t):unit(cross(Math.abs(n[1])>.95?axes[2]:axes[1],n));
  return [x,cross(n,x),n]
 }
 function distance(p,x){return dot(sub(x,p.p),unit(p.n))}
 function inside(p,x){
  const [u,v]=planeBasis(p),d=sub(x,p.p);
  return Math.abs(dot(u,d))<=p.width/2&&Math.abs(dot(v,d))<=p.height/2
 }
 function crosses(p,a,b){
  const x=distance(p,a),y=distance(p,b);
  return x*y<=0&&x!==y&&inside(p,mix(a,b,x/(x-y)))
 }
 // Return both LTS environment protocols. The passive solver requests a projection
 // callback, the active solver consumes a list of contact half spaces.
 function environment(actor,planes,dt){
  const base=actor.r.environment;
  if(!planes.length)return base;
  const hits=[],drag=new Map();
  const samples=actor.samples||actor.r.capsules?.map(c=>({...c,t:.5,radius:c.r}))||[];
  for(const p of planes){
   const n=unit(p.n);
   for(const {a,b,t,radius} of samples){
    const x=mix(a.p,b.p,t),old=mix(a.old,b.old,t);
    const d=distance(p,x),last=distance(p,old);
    if(p.depth){
     if(d>0||last< -p.depth||last<=d)continue;
     const entry=mix(old,x,clamp(last/(last-d),0,1));
     if(!inside(p,entry)&&!inside(p,x))continue;
     const depth=clamp(-d/p.depth,0,1);
     const loss=1-Math.exp(-dt*p.force*depth**2);
     for(const q of [a,b])if(q.w)drag.set(q,Math.max(loss,drag.get(q)||0));
     continue
    }
    const sign=last<0||(!last&&d<0)?-1:1;
    if(sign*d>radius+.15||(!inside(p,x)&&!crosses(p,x,old)))continue;
    const normal=mul(n,sign);
    hits.push({a,b,t,n:normal,target:dot(p.p,normal)+radius})
   }
  }
  for(const [q,w] of drag)q.old=mix(q.old,q.p,w);
  const contact=raw=>{
   const other=base?.(raw);
   if(raw)return hits.concat(other||[]);
   return ()=>{
    other?.();
    for(const {a,b,t,n,target} of hits){
     const gap=target-dot(mix(a.p,b.p,t),n);
     if(gap<=0)continue;
     const x=(1-t)*(a.inv??a.w),y=t*(b.inv??b.w),den=x*(1-t)+y*t;
     if(!den)continue;
     if(a===b)a.p=add(a.p,mul(n,gap));
     else{
      a.p=add(a.p,mul(n,gap*x/den));b.p=add(b.p,mul(n,gap*y/den))
     }
    }
   }
  };
  contact.probe=base?.probe;return contact
 }
 // Damping scales with speed. Dry friction removes a bounded amount of tangential
 // velocity. Neither acts on the centre of mass or on the normal component.
 function losses(r,dt,damping,friction){
  if(damping===1&&friction===1)return;
  const edges=[];
  function relative(a,b){
   const axis=unit(sub(b.p,a.p)),v=sub(sub(b.p,b.old),sub(a.p,a.old));
   return sub(v,mul(axis,dot(v,axis)))
  }
  for(const l of r.limits)for(const [a,b] of [[l.a,l.b],[l.b,l.c],[l.c,l.d]]){
   if(a.w+b.w>0)edges.push([a,b,relative(a,b)])
  }
  return ()=>{
   for(const [a,b,before] of edges){
    const tangent=relative(a,b),speed=len(tangent);
    if(speed<1e-8)continue;
    // Below baseline, refund at most the measured loss in this direction.
    // Constant velocity and stationary joints must never gain energy.
    const lost=clamp(dot(before,tangent)/(speed*speed)-1,0,.6);
    const decay=1-Math.exp(-dt*9*(damping-1));
    const limit=2*(friction-1)*dt*dt/speed;
    const diff=mul(tangent,clamp(decay+limit,-Math.min(lost,dt*3),1)/(a.w+b.w));
    if(a.w)a.old=sub(a.old,mul(diff,a.w));
    if(b.w)b.old=add(b.old,mul(diff,b.w))
   }
  }
 }
 function cap(v,d){const l=len(v);return l>d?mul(v,d/l):v}
 function impulse(q,v){if(q.w)q.old=sub(q.old,v)}
 function rotationFrame(q){
  const u=q.slice(0,3);
  return axes.map(v=>add(v,mul(cross(u,add(cross(u,v),mul(v,q[3]))),2)))
 }
 // A translation may use the nearer endpoint. A rotation must address the
 // selected segment, not its child (e.g. the wrist on a forearm capsule).
 function pivot(r,c){
  if(c.group==='thorax')return r.trunk.chest;
  if(c.group==='pelvis')return r.trunk.pelvis;
  if(c.group==='head')return r.top;
  return c.a
 }
 function beginTurn(r,a){
  const d={a};
  r.pose.begin(d,{upV:axes[1],rightV:axes[0]});
  return d.rotation
 }
 function turnGrip(r,grip,t,seg,dt,primary,state,next){
  const a=grip.a,from=seg.c.f,active=!!r.drive.enabled;
  let drive=state.turns?.get(t.id);
  if(!drive||drive.from!==from||drive.active!==active||drive.primary!==primary||drive.a!==a){
   drive={from,active,primary,a,rotation:beginTurn(r,a)}
  }
  next.set(t.id,drive);
  // Preserve one reference through H keys. The frame is a world-space
  // delta, not a fresh increment to be added again on every substep.
  const strength=seg.v[6],rot=drive.rotation;
  drive.q=AnchorSheet.blend(drive.q,seg.turn,1,8*dt*strength);
  rot.frame=rotationFrame(drive.q);
  if(primary){
   grip.rotation=rot;grip.turning=true;return
  }
  // The LTS input accepts one native rotation. Secondary anchors steer
  // with bounded equal and opposite impulses around their own contact.
  for(const {q,v} of rot.offsets){
   const gap=sub(applyR(rot.frame,v),sub(q.p,a.p));
   const dv=cap(mul(gap,dt*dt*460*strength),dt*dt*42*strength);
   impulse(q,dv);impulse(a,mul(dv,-1))
  }
 }
 function saveTurns(r,state){
  return Array.from(state.turns||[],([id,d])=>({
   id,from:d.from,primary:d.primary,q:d.q.slice(),i:r.P.indexOf(d.a),
   offsets:d.rotation.offsets.map(o=>[r.P.indexOf(o.q),o.v.slice()])
  }))
 }
 function restoreTurns(r,state,session,entries){
  session.turn=null;state.turns=new Map();
  for(const {id,from,primary,q,i,offsets} of entries||[]){
   const a=r.P[i],rotation=beginTurn(r,a);
   rotation.offsets=offsets.map(([j,v])=>({q:r.P[j],v}));
   state.turns.set(id,{from,primary,active:true,a,rotation,q});
   // The captured reactor already owns the initial local basis.
   if(primary)session.turn=rotation
  }
 }
 function load(r,t,v,dt,primary,seg,state,next){
  const c=r.capsules[t.slot],a=seg?.turn?pivot(r,c):t.t>.5?c.b:c.a;
  const strength=v[6],delta=sub(v.slice(0,3),point(r,t));
  // 100% retains the original response. Higher settings still increase
  // the positional gain at short range without overshooting the target.
  const drive=cap(mul(delta,1-.23**strength),.36*strength);
  const grip={a,start:t.offset,target:add(a.p,drive)};
  if(!strength)return grip;
  if(!primary){
   const speed=sub(a.p,a.old);
   impulse(a,cap(sub(mul(drive,240*dt*dt),mul(speed,12*dt*strength)),dt*dt*40*strength))
  }
  const dir=v.slice(3,6);
  if(seg?.turn)turnGrip(r,grip,t,seg,dt,primary,state,next);
  else if(len(dir)>.01){
   const start=c.a===c.b?r.trunk.upper[3]:c.a,end=c.b;
   const arm=sub(end.p,start.p);
   const steer=cap(sub(mul(unit(dir),len(arm)),arm),.17);
   const dv=mul(steer,140*dt*dt*strength);
   impulse(end,dv);impulse(start,mul(dv,-1))
  }
  return grip
 }
 function handoff(a,kernel,enabled){
  const r=a.r;
  r.drive.enabled=enabled;
  if(!kernel)return;
  const points=r.P.map(q=>[q.p.slice(),q.old.slice(),q.floor,q.slide]);
  const frames=[...new Set([...r.active,r.cranium])].filter(Boolean).map(s=>[s,s.rotation,s.twist]);
  const fingers=r.hands.digits.map(f=>[f,f.curl,f.spread,f.v,f.lateral,f.play]);
  const session=kernel.retry(a);
  r.P.forEach((q,i)=>{[q.p,q.old,q.floor,q.slide]=points[i]});
  for(const [s,rotation,twist] of frames)Object.assign(s,{rotation,twist});
  for(const [f,curl,spread,v,lateral,play] of fingers){
   Object.assign(f,{curl,spread,v,lateral,play});r.hands.pose(f)
  }
  if(session)session.old=r.body.map(q=>q.old);
  r.surface.sync()
 }
 return {point,attach,basis,control,modelTrack,isPose,setOrigin,reference,trial,space,worldKey,palmAt,hand,solveIK:solveAnchorIK,armFor,armGuide,guideAt,armMotion,driveBody,pinPoints,rotationFrame,saveTurns,restoreTurns,planeBasis,inside,crosses,distance,environment,losses,load,handoff}
}
const AnchorPhysics=createAnchorPhysics();
