"use strict";
// The invisible arm pads share a triangulated height field. The middle
// is flat. The raised edges turn part of the contact impulse inward.
function supportMesh(width,rise){
 const n=8,stride=n+1,cell=2*width/n,vertices=[],triangles=[];
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
  const x=(i-n/2)*cell,z=(j-n/2)*cell;
  const u=Math.max(0,(Math.hypot(x,z)/width-.34)/.66);
  vertices.push([x,rise*u*u,z])
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=j*stride+i;
  for(const ids of [[k,k+stride,k+1],[k+stride+1,k+1,k+stride]]){
   const [a,b,c]=ids.map(k=>vertices[k]);
   triangles.push({a,normal:unit(cross(sub(b,a),sub(c,a)))})
  }
 }
 function sample(x,z){
  const u=clamp((x+width)/cell,0,n),v=clamp((z+width)/cell,0,n);
  const i=Math.min(n-1,Math.floor(u)),j=Math.min(n-1,Math.floor(v));
  return triangles[2*(j*n+i)+Number(u-i+v-j>1)]
 }
 return {width,sample}
}
function armContact(pad){
 const {point,mesh,center,previous,grounded=0}=pad;
 const p=point.p,x=p[0]-center[0],z=p[2]-center[2],y=p[1]-point.radius-center[1];
 const d=Math.hypot(x,z),scale=Math.min(1,mesh.width/(d||1));
 const {a,normal:n}=mesh.sample(x*scale,z*scale);
 const depth=(a[0]-x*scale)*n[0]+(a[1]-y)*n[1]+(a[2]-z*scale)*n[2];
 // Only compressive contact can carry weight. Friction follows the
 // moving surface and vanishes completely as soon as contact breaks.
 if(depth>0&&grounded<1){
  const push=Math.min(.009,.42*depth)*(1-grounded);
  const dx=p[0]-point.old[0]-(center[0]-previous[0]);
  const dz=p[2]-point.old[2]-(center[2]-previous[2]);
  const friction=Math.min(.36,.86*push/(Math.hypot(dx,dz)||1));
  p[0]+=n[0]*push-dx*friction;p[1]+=n[1]*push;p[2]+=n[2]*push-dz*friction
 }
 // A loose rim catches lateral slip. Leave vertical clearance for the
 // character to bounce or lean before the upper boundary engages.
 const excess=d-mesh.width*.72;
 if(excess>0){
  const k=Math.min(.007,.28*excess*clamp(excess/.04,0,1))/d;
  p[0]-=x*k;p[2]-=z*k
 }
 if(y>.115)p[1]-=(1-grounded)*Math.min(.006,.18*(y-.115))
}
function carryBlend(a,b,t){
 const f=clamp((t-a)/(b-a),0,1);
 return f*f*(3-2*f)
}
function carryArc(a,b,t){
 const cosine=clamp(dot(a,b),-1,1);
 if(cosine>.99999)return unit(mix(a,b,t));
 let across=sub(b,mul(a,cosine));
 if(len(across)<1e-6)across=cross(a,Math.abs(a[0])<.8?axes[0]:axes[1]);
 const angle=Math.acos(cosine)*t;
 return add(mul(a,Math.cos(angle)),mul(unit(across),Math.sin(angle)))
}
function makeCarry(sim,style){
 const prone=style==='prone',lying=prone||style==='lying',upright=lying||style==='upright',up=axes[1];
 const legs=sim.limits.filter(t=>t.isLeg),arms=sim.limits.filter(t=>!t.isLeg);
 const hip=mid(...legs.map(t=>t.a.r));
 const standing=hip[1]-Math.min(...legs.map(l=>l.c.r[1]-l.c.radius));
 const back=supportMesh(.115,.042),seat=supportMesh(.105,.038),crook=supportMesh(.155,.045);
 const pads=[];
 function pad(point,mesh){
  const center=sub(point.p,mul(up,point.radius));
  const support={point,mesh,center,previous:center,delta:sub(point.r,hip)};
  pads.push(support);
  return support
 }
 const spans=legs.map((leg,i)=>({
  ankle:prone?pad(leg.c,crook):null,shin:leg.l2,hip:pad(leg.a,seat),shoulder:pad(arms[i].a,back),knee:pad(leg.b,crook),length:leg.l1
 }));
 const chest=pad(sim.body.find(a=>a.label==='胸口'),back);
 // Keep the face clear of the player's eyes when gravity takes over.
 const pillow=lying?pad(sim.top,back):null;
 let origin,initial,heading,elapsed=0,recline=0,bank=0,bankSpeed=0;
 const state={style,lying,prone,view:null,tilt:0,get age(){return elapsed},lower:0,lowering:false,reach:upright?.77:.87,attach,step,solve};
 function attach(){
  origin=sim.origin();
  const shoulders=mid(...arms.map(a=>a.a.p));
  initial=frame(sub(legs[0].a.p,legs[1].a.p),sub(shoulders,origin));
  for(const p of pads){
   p.previous=p.center=sub(p.point.p,mul(up,p.point.radius));
   p.start=p.center
  }
  for(const {hip:h,knee} of spans)knee.axis=unit(sub(knee.point.p,h.point.p));
  state.attached=true
 }
 // Recline around the player's hips, then roll around their spine.
 // Camera and supports share this orthonormal basis, including at 90°.
 function reclinedFrame(dt,eye,right,forward){
  if(state.lowering)recline=Math.max(0,recline-dt/1.75);
  else recline=clamp((elapsed-1.38)/1.85,0,1);
  const q=carryBlend(0,1,recline),angle=q*Math.PI/2;
  const c=Math.cos(angle),s=Math.sin(angle)*(prone?-1:1);
  const goal=(state.lowering?0:state.tilt)*1.49*carryBlend(.72,1,recline);
  bankSpeed=clamp((bankSpeed+dt*55*(goal-bank))/(1+dt*15+dt*dt*55),-2.35,2.35);
  bank+=dt*bankSpeed;
  const turn=bank*q,co=Math.cos(turn),si=Math.sin(turn);
  const vertical=sub(mul(up,c),mul(forward,s));
  const face=add(mul(forward,c),mul(up,s));
  const eyeAt=sub(eye,mul(forward,.86*s));
  // In the face-down view the character stays on the floor. Move the
  // eye through the roll arc above the shoulders, including the side view.
  const restHeight=prone?.204+(.51+.63*(state.reach-.77))*co:.205;
  eyeAt[1]=restHeight+(eye[1]-restHeight)*c;
  return {eye:eyeAt,up:vertical,forward:add(mul(face,co),mul(right,si)),
   right:sub(mul(right,co),mul(face,si)),q,turn,rollSpeed:bankSpeed*q}
 }
 function step(dt,eye,right,aspect){
  elapsed+=dt;
  // Rotate as a single arm span on sudden camera turns. Moving each
  // side directly across the chord can squeeze a torso on a half-turn.
  const target=Math.atan2(-right[2],right[0]);
  heading??=target;
  const change=Math.atan2(Math.sin(target-heading),Math.cos(target-heading));
  heading+=clamp(change*(1-Math.exp(-dt*15)),-dt*2.8,dt*2.8);
  right=[Math.cos(heading),0,-Math.sin(heading)];
  const forward=cross(up,right);
  // Dissipate the pendulum motion of free limbs relative to the shoulder
  // or hip. Uniform movement of the whole character is unaffected.
  const loss=1-Math.exp(-dt*1.8);
  for(const {a,b,c,d} of sim.limits){
   const travel=sub(a.p,a.old);
   for(const q of [b,c,d]){
    const v=sub(sub(q.p,q.old),travel);
    q.old=add(q.old,mul(v,loss))
   }
  }
  if(lying)state.view=reclinedFrame(dt,eye,right,forward);
  if(state.lowering&&recline===0)state.lower=Math.min(1,state.lower+dt/(upright?1.4:1.16));
  const t=carryBlend(0,1,state.lower);
  const lift=carryBlend(.04,.95,elapsed),roll=carryBlend(.14,1.13,elapsed);
  const gather=carryBlend(.46,1.36,elapsed);
  const reach=state.reach*Math.max(1,(upright?.8:1.16)/aspect);
  const finish=add(add(eye,mul(forward,reach+.26*t)),mul(right,upright?0:.1));
  const height=upright?Math.max(standing+.15,eye[1]-.52):Math.max(.41,eye[1]-.62);
  const center=mix(origin,finish,gather);
  center[1]=origin[1]+(height-origin[1])*lift+.08*Math.sin(Math.PI*lift);
  center[1]+=((upright?.245:.185)-center[1])*t;
  const tilt=upright?Math.PI/2:.60-.45*t;
  const lean=(upright?.18:.24)*(1-t)-(upright?.38*t:0);
  let spine=unit(sub(add(mul(right,-Math.cos(tilt)),mul(up,Math.sin(tilt))),mul(forward,lean)));
  let facing=upright?mul(forward,-1):sub(up,mul(forward,.98));
  const q=state.view?.q||0;
  // Transfer the full vertical load to the existing garment-aware floor
  // when lying on a side. Keep the lateral cradle to stay face to face.
  const sideLoad=lying?carryBlend(.5,1.42,Math.abs(state.view.turn)):0;
  const ground=prone?carryBlend(.86,1,q):sideLoad;
  if(lying)for(const pad of pads)pad.grounded=ground;
  if(q>0){
   const view=state.view;
   const near=prone?.51+.63*(state.reach-.77):.245+.17*ground+.55*(state.reach-.77);
   const gap=reach+(near-reach)*q;
   const offset=eye[1]-height;
   const back=prone?.56:.89;
   const waist=sub(add(view.eye,mul(view.forward,gap)),mul(view.up,offset+(back-offset)*q));
   for(let j=0;j<3;j++)center[j]=waist[j];
   const heightAboveFloor=legs[0].a.radius+Math.abs(legs[0].a.r[0]-hip[0]);
   if(prone){
    const floor=legs[0].a.radius+(heightAboveFloor-legs[0].a.radius)*sideLoad;
    center[1]=height+(floor-height)*carryBlend(0,.98,q)
   }else center[1]+=(heightAboveFloor-center[1])*ground;
   spine=unit(add(view.up,mul(view.forward,(-.18+.39*q)*(1-ground))));
   facing=mul(view.forward,-1)
  }
  const side=unit(cross(spine,facing)),normal=cross(side,spine);
  const thigh=unit(sub(mul(normal,.72-.5*t),mul(spine,.72+.25*t)));
  // Swing and twist the supports together so a prone body can roll into
  // the arms without crossing the two shoulder pads through one another.
  let basis=[side,spine,normal];
  if(roll<1){
   const dest=swing(initial,axes[1],spine)[0];
   const angle=Math.atan2(dot(spine,cross(dest,side)),dot(dest,side))*roll;
   const dir=carryArc(initial[1],spine,roll);
   const ref=swing(initial,axes[1],dir)[0];
   const x=add(mul(ref,Math.cos(angle)),mul(cross(dir,ref),Math.sin(angle)));
   basis=[x,dir,cross(x,dir)]
  }
  function move(p,at){
   const next=mix(p.start,sub(at,mul(up,p.point.radius)),carryBlend(0,.17,elapsed));
   const delta=sub(next,p.center);
   p.previous=p.center;
   // Bound pad travel even after a large mouse movement or a slow frame.
   p.center=add(p.center,mul(delta,Math.min(1,dt*3.3/(len(delta)||1))))
  }
  const at=p=>add(center,applyR(basis,p.delta));
  const idle=state.idlePose;
  const shifted=(p,k)=>idle?add(at(p),mul(state.view.forward,-idle.shift*k)):at(p);
  move(chest,shifted(chest,.044));
  if(q>0){
   const extra=carryBlend(0,.38,q);
   let head=shifted(pillow,.036);
   if(idle)head=add(head,mul(state.view.forward,-.035*idle.nod));
   move(pillow,mix(pillow.point.p,head,extra))
  }else if(pillow)pillow.previous=pillow.center=sub(sim.top.p,mul(up,sim.top.radius))
  for(const {hip:h,knee,shoulder,length,ankle,shin} of spans){
   if(ankle&&!q)ankle.center=sub(ankle.point.p,mul(up,ankle.point.radius));
   const waist=shifted(h,.015);
   move(h,waist);move(shoulder,shifted(shoulder,.05));
   if(!upright){
    const bend=carryBlend(.06,.88,elapsed);
    move(knee,add(waist,mul(carryArc(knee.axis,thigh,bend),length)))
   }else if(q>0){
    // Guide the thighs toward the feet as the two bodies settle. The
    // remaining leg joints are free to flex against the ground.
    const axis=unit(sub(mul(state.view.up,-1),mul(up,.32)));
    const bend=idle?idle.curl*(h===spans[idle.upper].hip ? .46:idle.both ? .21:0):0;
    const thighAxis=bend?unit(sub(axis,mul(state.view.forward,bend))):axis;
    const goal=add(waist,mul(thighAxis,length));
    goal[1]=Math.max(goal[1],knee.point.radius+.015);
    move(knee,mix(knee.point.p,goal,carryBlend(0,.38,q)));
    // Guide the heels away from the hips during the forward lean,
    // before floor friction can trap the feet underneath the pelvis.
    if(ankle){
     const heel=add(goal,mul(bend?unit(add(axis,mul(state.view.forward,bend*.86))):axis,shin));
     heel[1]=Math.max(heel[1],ankle.point.floor);
     move(ankle,mix(ankle.point.p,heel,carryBlend(0,.38,q)))
    }
   }else if(t>0){
    const bend=t*1.7;
    const down=sub(mul(forward,-Math.sin(bend)),mul(up,Math.cos(bend)));
    move(knee,add(waist,mul(down,length)))
   }else knee.center=sub(knee.point.p,mul(up,knee.point.radius))
  }
 }
 function solve(){
  if(prone&&recline>0){
   // A compliant guide turns the shoulder and hip pairs together;
   // cap corrections and leave the final contact to the floor.
   for(const pad of pads){
    const {point,center}=pad;
    const at=add(center,mul(up,point.radius));
    at[1]=Math.max(at[1],point.floor);
    const gap=sub(at,point.p),d=len(gap);
    const slack=pad===pillow?.082:.028;
    if(d>slack)point.p=add(point.p,mul(gap,Math.min(.004,.12*(d-slack))/d))
   }
  }
  armContact(chest);
  if(recline>0)armContact(pillow);
  for(const {hip,knee,shoulder,ankle} of spans){
   if(ankle&&recline>0)armContact(ankle);
   armContact(hip);armContact(shoulder);
   if(!upright||state.lowering||recline>0)armContact(knee)
  }
 }
 return state
}
