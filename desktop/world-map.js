'use strict';
// Shared by the native lab and the offline WebAssembly host. Use the
// skeleton's original offsets for fitting, including after a scene move.
function worldMapping({sub,add,len,mul,check,axes,applyR,neckLimits,swing}){
 const dist=(a,b)=>len(sub(a,b));
const mean=(limbs,f)=>limbs.reduce((v,l)=>v+f(l),0)/2;
function fit(r,{arms,legs}){
 const hip=mean(legs,l=>l.a.r[1]);
 const height=q=>q.r[1]-hip;
 const length=(group,a,b)=>mean(group,l=>dist(l[a].r,l[b].r));
 const shape={
  width:dist(legs[0].a.r,legs[1].a.r)/2,shoulder:dist(arms[0].a.r,arms[1].a.r)/2,
  back:mean(arms,l=>height(l.a)),neck:height(r.trunk.upper[3]),head:height(r.top),
  upper:length(arms,'a','b'),lower:length(arms,'b','d'),
  thigh:length(legs,'a','b'),shin:length(legs,'b','c'),
  ankle:mean(legs,l=>l.c.radius),toe:mean(legs,l=>Math.abs(l.c.r[2]-l.d.r[2])),
  wrist:length(arms,'b','c'),palm:mean(arms,l=>.85*l.d.radius),waist:height(r.trunk.waist)
 };
 check(Object.values(shape).every(x=>Number.isFinite(x)&&x>.02)&&shape.waist<shape.back&&
  shape.width>.09&&shape.shoulder>.15&&shape.lower>shape.wrist&&shape.ankle>.034,
  'Unsupported support rig: '+JSON.stringify(shape));
 return shape;
}
function chainInput(r,g){
 if(!r.tails.length)return [];
 const chains=r.chains.filter(c=>r.tails.includes(c.nodes[0]));
 check(chains.length===1&&chains[0].nodes.length===r.tails.length&&
  chains[0].nodes.every((q,i)=>q===r.tails[i]),'expected one ordered tail');
 const hip=mul(add(g.legs[0].a.r,g.legs[1].a.r),.5);
 const masses=r.tails.map(q=>Math.max(.08,q.mass));
 const scale=Math.min(1,1.2/masses.slice(1).reduce((a,b)=>a+b,0));
 return r.tails.map((q,i)=>[...sub(q.r,hip),Math.min(q.radius,.045*Math.max(1,i)),masses[i]*scale]);
}
// Direct mapping of the fitted, symmetric joint centres. Only auxiliary
// trunk markers and tail offsets use the local segment basis.
function frame(r,g,p,tails=r.tails,chestAxis){
 const {waist,chest,pelvis,upper}=r.trunk;
 const map=new Map([[waist,p[20]],[upper[3],p[2]],[r.top,p[3]]]);
 const hip=mul(add(g.legs[0].a.r,g.legs[1].a.r),.5);
 function marker(q,origin,rest,x,y){
  x=mul(x,1/len(x));y=mul(y,1/len(y));
  const z=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]];
  const d=sub(q.r,rest);
  map.set(q,add(origin,add(mul(x,d[0]),add(mul(y,d[1]),mul(z,d[2])))));
 }
 for(const q of [pelvis,...tails])marker(q,p[0],hip,sub(p[4],p[12]),sub(p[20],p[0]));
 marker(chest,p[20],waist.r,chestAxis||sub(p[8],p[16]),sub(p[1],p[20]));
 for(let i=0;i<2;i++){
  const k=4+i*8;
  for(const [j,key] of ['a','b','c','d'].entries()){
   map.set(g.legs[i][key],p[k+j]);
   map.set(g.arms[i][key],p[[k+4,k+5,21+i,k+6][j]]);
  }
 }
 return g.nodes.map(q=>map.get(q));
}
// Optional create-packet suffix. The 1.x particles store their previous
// 120 Hz sample in old. Encode velocities in metres per second.
function handoff(r,g,chestHeight,dt){
 const out=[],{waist,upper}=r.trunk;
 function mark(q){out.push(...q.p,...mul(sub(q.p,q.old),1/dt))}
 function chest(k){
  const up=sub(upper[3][k],waist[k]);
  return add(waist[k],mul(up,chestHeight/Math.max(1e-8,len(up))))
 }
 mark(waist);mark({p:chest('p'),old:chest('old')});mark(r.top);
 for(const i of [0,1])for(const limb of [g.legs[i],g.arms[i]])
  for(const k of ['a','b','c','d'])mark(limb[k]);
 out.push(...r.limitSettings().slice(0,24));
 for(const q of r.tails)mark(q);
 return out
}
function rotations(r,g,basis){
 const [chest,head,up,...arms]=basis,rot=new Map();
 const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
 const unit=v=>mul(v,1/Math.max(1e-9,len(v)));
 function frame(x,y){
  const z=unit(cross(x,y));
  return [x,cross(z,x),z];
 }
 const {waist,upper}=r.trunk,neck=upper[3];
 if(!waist.chestAxis)rot.set(waist,frame(chest,sub(neck.p,waist.p)));
 rot.set(neck,frame(head,up));
 for(const [i,{a,b,c,d}] of g.arms.entries()){
  const shoulder=frame(arms[i],sub(a.p,b.p));
  const upper=swing(axes,sub(b.r,a.r),[0,-1,0]).map(v=>applyR(shoulder,v));
  const fore=swing(upper,sub(c.r,b.r),sub(c.p,b.p));
  rot.set(a,upper);rot.set(b,fore);
  const angle=g.arms[i].tip.motionRoll;
  const axis=unit(sub(c.p,b.p)),co=Math.cos(angle),si=Math.sin(angle);
  const rolled=angle?fore.map(v=>add(add(mul(v,co),mul(cross(axis,v),si)),
   mul(axis,(1-co)*v.reduce((x,a,j)=>x+a*axis[j],0)))):fore;
  rot.set(c,swing(rolled,sub(d.r,c.r),sub(d.p,c.p)));
 }
 // Transport the lower limb frame through a turn. Rebuilding each bone
 // from world axes loses twist and flips the foot at a half turn.
 if(basis.length===9)for(const [i,{a,b,c,d}] of g.legs.entries()){
  const hip=frame(basis[5+2*i],sub(a.p,b.p));
  const thigh=swing(axes,sub(b.r,a.r),[0,-1,0]).map(v=>applyR(hip,v));
  const shin=swing(thigh,sub(c.r,b.r),sub(c.p,b.p));
  const sole=frame(basis[6+2*i],sub(d.p,c.p));
  const rest=frame(axes[0],sub(d.r,c.r));
  const foot=axes.map((_,k)=>applyR(sole,rest.map(axis=>axis[k])));
  rot.set(a,thigh);rot.set(b,shin);rot.set(c,foot);
 }
 return rot;
}
function packet(shape,tail,patch){
 return [...Object.values(shape),+!!tail.length,+!!patch,...(tail.length?[tail.length,...tail.flat()]:[]),
  ...(patch?[patch.sign,patch.nodes.length,patch.triangles.length,patch.surface.length,
   ...patch.nodes.flatMap(v=>[...v.p,+v.edge]),...patch.triangles.flat(),...patch.surface.flat(2)]:[])];
}
function rigLimits(r,g){
 const limits=['forward','back','side','turn'].map(k=>neckLimits[k]*Math.PI/180);
 for(const i of [0,1]){
  const leg=g.legs[i],foot=leg.tip.end,hand=g.arms[i].tip.end;
  limits.push(hand.bend,hand.lateral,foot.bend,foot.lateral);
  for(const [a,b] of [[leg.a,leg.b],[leg.b,leg.c],[leg.c,leg.d]]){
   const cap=r.capsules.find(c=>c.a===a&&c.b===b);
   check(cap?.r>0,'Missing leg capsule');
   limits.push(cap.r);
  }
 }
 return limits;
}
function material(m,re){
 return m.mats.filter(a=>!a.hidden&&re.test(a.label+' '+a.english));
}
function extract(m,r){
 const clothes=material(m,/jacket|shirt|vest|coat|上衣|シャツ|上着|外套|セーター/i)
  .filter(a=>!/metal|leather|transparent|tranparent|金属/i.test(a.label));
 const body=material(m,/bodyskin|^body\b|身体|肌|素体|胴体/i);
 if(!clothes.length||!body.length)return null;
 const origin=r.trunk.chest.r;
 const pos=i=>sub(Array.from(m.data.subarray(i*16,i*16+3)),origin);
 function faces(mats){
  const list=[];
  for(const mat of mats)for(let j=mat.start;j<mat.start+mat.size;j+=3){
   const ids=Array.from(m.faces.slice(j,j+3));
   if(ids.some(i=>Math.abs(m.data[i*16]-origin[0])<.21&&Math.abs(m.data[i*16+1]-origin[1])<.19))
    list.push(ids);
  }
  return list;
 }
 const tris=faces(body).map(f=>f.map(pos));
 // Cast toward the torso in the rest frame; keep the outermost hit.
 function height(x,y,sign){
  let z=-Infinity;
  for(const [a,b,c] of tris){
   const ax=x-a[0],ay=y-a[1],ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-a[0],vy=c[1]-a[1];
   const det=ux*vy-vx*uy;
   if(Math.abs(det)<1e-10)continue;
   const u=(ax*vy-ay*vx)/det,v=(ux*ay-uy*ax)/det;
   if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001)
    z=Math.max(z,sign*(a[2]+u*(b[2]-a[2])+v*(c[2]-a[2])));
  }
  return z;
 }
 let best=null;
 for(const mat of clothes){
  const weld=new Map(),source=new Map();
  const all=faces([mat]).map(f=>f.map(id=>{
   const key=pos(id).join(',');
   if(!weld.has(key))weld.set(key,id);
   const i=weld.get(key);
   if(!source.has(i))source.set(i,new Set());
   source.get(i).add(id);return i;
  }));
  const adj=new Map(),index=new Map();
  for(const f of all)for(const i of f){
   if(!adj.has(i)){adj.set(i,new Set());index.set(i,[])}
   for(const j of f)if(j!==i)adj.get(i).add(j);
   index.get(i).push(f);
  }
  for(const sign of [1,-1]){
   const valid=new Map();
   for(const i of adj.keys()){
    const [x,y,z]=pos(i);
    if(Math.abs(x)>.14||Math.abs(y)>.13||sign*z<.025)continue;
    const gap=sign*z-height(x,y,sign);
    if(gap>.0006&&gap<.04)valid.set(i,gap);
   }
   for(const [seed,d] of valid){
    const p=pos(seed);
    if(Math.abs(p[0])>.085||Math.abs(p[1])>.065||d<.002||d>.025)continue;
    const ids=new Set([seed]);
    for(const i of ids)for(const j of adj.get(i))
     if(valid.has(j)&&len(sub(pos(j),p))<.085)ids.add(j);
    if(ids.size<12||ids.size>180)continue;
    const local=new Map([...ids].map((i,k)=>[i,k]));
    const triangles=[...new Set([...ids].flatMap(i=>index.get(i)))].filter(f=>f.every(i=>ids.has(i)))
     .map(f=>f.map(i=>local.get(i))).filter(f=>new Set(f).size===3);
    const nodes=[...ids].map(i=>({ids:[...source.get(i)],p:pos(i),gap:valid.get(i),edge:[...adj.get(i)].some(j=>!ids.has(j))}));
    const used=new Set(triangles.flat());
    if(used.size!==ids.size||nodes[0].edge||nodes.filter(a=>!a.edge).length<5)continue;
    if(nodes.some((a,i)=>!a.edge&&i&&len(sub(a.p,p))<.001))continue;
    const margin=Math.min(...nodes.filter(a=>a.edge).map(a=>len(sub(a.p,p))));
    if(!(margin>.03&&margin<.1))continue;
    const surface=tris.filter(t=>[0,1].every(k=>Math.min(...t.map(q=>q[k]))<p[k]+.115&&
     Math.max(...t.map(q=>q[k]))>p[k]-.115)&&t.every(q=>sign*q[2]>0));
    const score=margin*1000-Math.abs(d-.007)*800-Math.abs(p[0])*70-Math.abs(p[1])*50-
     Math.abs(ids.size-42)*.14+(/jacket|vest/i.test(mat.label)?10:0);
    if(!best||best.score<score)best={nodes,triangles,sign,surface,score,material:m.mats.indexOf(mat)};
   }
  }
 }
 return best;
}

 const setup=(...args)=>packet(...args).join(' ');
 const fingerMotion={range:1,freeRange:.94,compliance:.6,stiffness:.32,friction:.32};
 function stepHands(s,dt,fingers,drag,active,digits){
  const {r,info,parts}=s;
  if(!r.hands.digits.length)return;
  for(const [i,f] of r.hands.digits.entries()){
   const ref=active&&digits&&info.motion?digits[i]:null;
   f.bend=ref?.bend||0;f.splay=ref?.fan||0;f.track=ref?.turns?ref:null
  }
  const resting=active&&['stand','seat','kneel','step','follow'].includes(r.drive.phase);
  const amount=resting?clamp(r.drive.strength,0,1):0;
  s.fingerTime+=dt;
  const relax=-Math.expm1(-dt/.22);
  for(const [i,key] of ['左手指','右手指'].entries()){
   const hand=s.g.arms[i].d,part=parts[key];
   const speed=clamp(len(sub(hand.p,hand.old))/dt,0,2.5);
   part.speed+=(speed-part.speed)*(-Math.expm1(-dt/.13));
   const load=active?clamp(info.palms[i]/34,0,1):0;
   part.support+=(load-part.support)*(-Math.expm1(-dt/(load>part.support?.042:.18)));
   for(const f of r.hands.digits)if(f.hand===hand){
    const wave=.018*Math.sin(2.15*s.fingerTime+f.index*.6+i*1.8);
    const natural=[.045,.062,.094,.125,.155][f.index]+wave+.022*part.speed;
    const previous=f.idle||0;
    f.idle=previous+(amount*natural-previous)*relax;
   }
  }
  r.hands.step(dt,0,fingerMotion,fingers,true,active?drag?.arms:null,parts)
 }
 function handState(){
  const part=()=>({...fingerMotion,speed:0,support:0});
  return {parts:{左手指:part(),右手指:part()},fingerTime:0}
 }
 function handLimits(s,next){
  for(const [i,key] of ['左手指','右手指'].entries()){
   const [range,freeRange,compliance]=next.slice(24+3*i,27+3*i);
   Object.assign(s.parts[key],{range,freeRange,compliance})
  }
 }
// Shared by the main scene, Liver and the background classic worker.
// Only the body integrates here. The native chain reads its solved markers.
function installParts(r,reactor,input,config){
 const arms=r.limits.filter(l=>!l.isLeg),legs=r.limits.filter(l=>l.isLeg);
 const g={arms,legs};
 if(r.hands.digits.length){
  const hands={r,g,...handState()};
  r.extensions.hands=(dt,fingers,drag)=>{
   const next=r.limitSettings();
   if(next!==hands.bands){handLimits(hands,next);hands.bands=next}
   stepHands(hands,dt,fingers,drag,false,null)
  }
 }
 const nodes=r.tails;
 if(!nodes.length)return;
 const body=[r.trunk.waist,r.trunk.chest,r.top];
 for(const i of [0,1]){
  const a=arms[i],l=legs[i];
  body.push(l.a,l.a,l.b,l.b,l.c,a.a,a.b,a.c,a.d)
 }
 let api=null,failed=false;
 function start(){
  const shape=chainInput(r,g);
  check(nodes.length>=2&&nodes.length<=128&&nodes.slice(1).every(q=>q.l>.001),'尾链尺寸');
  api=reactor();
  const data=[mean(legs,l=>l.l1+l.l2),r.top.radius,arms[0].d.radius,arms[1].d.radius,
   nodes.length,...shape.flat()];
  check(api.tailSetup(input(api,data))===nodes.length,'尾链初始化')
 }
 r.extensions.tail=(dt,drag,chain,soft,damping)=>{
  const held=[drag,drag?.pair].find(d=>d&&nodes.includes(d.a));
  const id=held?nodes.indexOf(held.a):0;
  if(failed||Math.abs(dt-1/120)>1e-8||held?.rotation||held?.turning||
     r.pose.fixed.size&&nodes.some(q=>r.pose.fixed.has(q))){
   r.extensions.tailNative=false;return false
  }
  try{
   if(!api)start();
   const rotation=r.trunk.hips();
   const data=[id,config.gain,...(held?.target||[0,0,0]),+(chain.floorContact!==false),
    soft,damping,...rotation[0],...rotation[1],...rotation[2]];
   for(const q of body)data.push(...q.p,...q.old);
   for(const q of nodes)data.push(...q.p,...q.old);
   const n=api.tailStep(input(api,data));
   check(n===6*nodes.length+3,'尾链输出');
   const values=new Float64Array(api.memory.buffer,api.result(),n);
   check(values.every(Number.isFinite),'尾链数值');
   for(const [i,q] of nodes.entries()){
    const j=i*6,p=[values[j],values[j+1],values[j+2]];
    q.old=i?p.map((x,k)=>x-dt*values[j+3+k]):q.p;
    q.p=p
   }
   let parent=rotation;
   for(const bone of chain.bones){
    const {a,b}=bone;
    bone.rotation=parent=swing(parent,b.delta,sub(b.p,a.p))
   }
   // A taut strand already has a classic reach constraint. For a free
   // grab, pass the bounded native socket impulse to the next body step.
   if(id&&!held.pull){
    const impulse=[values[n-3],values[n-2],values[n-1]];
    for(const {a} of legs)if(a.inv)a.old=sub(a.old,mul(impulse,.5*dt*a.inv))
   }
   r.extensions.tailNative=true;
   return true
  }catch(error){
   failed=true;r.extensions.tailNative=false;
   console.warn('尾链沿用兼容求解',error);
   return false
  }
 }
}
// Use distinct landmarks for the wrist, palm, ankle and toe. A drag
// handle alone cannot describe both ends of a frozen segment.
function controls(s,drag,dt){
 const {r,g}=s,turn=drag?.rotation,first=s.turn!==turn;
 s.turn=turn;
 if(!turn&&!r.pose.fixed.size)return null;
 const {waist,upper,chest,pelvis}=r.trunk;
 if(!s.markers){
  const nodes=[pelvis,chest,upper[3],r.top];
  for(const i of [0,1]){
   const l=g.legs[i],a=g.arms[i];
   nodes.push(l.a,l.b,l.c,l.d,a.a,a.b,a.d,null)
  }
  nodes.push(waist,g.arms[0].c,g.arms[1].c);
  s.markers=new Map(nodes.map((q,i)=>[q,i]))
 }
 // Mute only the authored channel owned by each lock. Shared endpoints
 // such as elbow and wrist do not claim another independent chain.
 let frozen=0;
 for(const q of r.pose.locks.keys()){
  const id=s.ids.get(q);
  if(id<2||q===upper[3])frozen|=2;
  else if(id===2)frozen|=1;
  else frozen|=((id-3)%6<3?12:16)<<(id>=9?3:0)
 }
 const packet=[r.pose.fixed.size,+!!turn,frozen];
 function mark(q,p){
  const id=s.markers.get(q);
  check(Number.isInteger(id),'当前部件没有 2.0 锚点');
  packet.push(id,...p);
  if(id===0)packet.push(...sub(q.r,mul(add(g.legs[0].a.r,g.legs[1].a.r),.5)));
  if(id===1)packet.push(...sub(q.r,waist.r))
 }
 for(const [q,p] of r.pose.fixed)mark(q,p);
 if(turn){
  r.pose.prepare(drag,dt);
  mark(drag.a,drag.target);
  packet.push(+first,...turn.frame[0],...turn.frame[1])
 }
 return packet
}
function blocked(r,drag,support,palms){
 if(r.statue)return '雕像';
 for(const q of r.pose.fixed.keys())if(!r.body.includes(q))return '附属链冻结';
 if(support||palms?.size||drag?.pair)return '多点约束';
 if((drag?.rotation||drag?.turning)&&!r.body.includes(drag.a))return '附属链旋转';
 return ''
}
 return {fit,chainInput,frame,handoff,rotations,packet,setup,rigLimits,extract,controls,blocked,handState,stepHands,handLimits,installParts};
}
if(typeof module!=='undefined'&&module.exports)module.exports=worldMapping;
