"use strict";
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,t)=>a.map(x=>x*t),
 dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>Math.sqrt(dot(a,a)),
 unit=a=>mul(a,1/(len(a)||1)),cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x],
 mix=(a,b,t)=>add(a,mul(sub(b,a),t)),mid=(a,b)=>mix(a,b,.5),clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const axes=[[1,0,0],[0,1,0],[0,0,1]];
function frame(x,y){x=unit(x);let z=unit(cross(x,y));return [x,cross(z,x),z]}
const applyR=(m,v)=>add(add(mul(m[0],v[0]),mul(m[1],v[1])),mul(m[2],v[2]));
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
 loose:{stiffness:8,friction:12,range:100},
 natural:{stiffness:28,friction:32,range:94},
 firm:{stiffness:78,friction:68,range:58}
};
const neckLimits={turn:65,side:36,forward:48,back:40};
// Massless finger joints inherit the animated wrist. Their transforms are
// shared by CPU contact queries, gloves, pads and the rendered mesh.
function articulateHands(model,sides,bindings,active){
 const palms=[];
 const {bones,data,nv}=model,weighted=new Set(),digits=[],owner=new Map(),visible=[];
 for(let i=0;i<nv;i++)for(let k=i*16+8;k<i*16+12;k++)if(data[k+4]>.1)weighted.add(data[k]);
 const names=[['親指','拇指','thumb'],['人指','人差指','食指','index'],['中指','middle'],['薬指','无名指','無名指','ring'],['小指','little','pinky']];
 const labels=['拇指','食指','中指','无名指','小指'];
 const pos=i=>bones[i].pos;
 for(const hand of sides){
  const groups=names.map(()=>[]);
  for(const [id,b] of bones.entries()){
   let parent=b.parent;
   for(let i=0;i<10&&bones[parent]&&parent!==hand.wrist;i++)parent=bones[parent].parent;
   if(parent!==hand.wrist)continue;
   const name=(b.label+' '+b.english).normalize('NFKC').toLowerCase();
   const group=names.findIndex(aliases=>aliases.some(alias=>name.includes(alias)));
   if(group>=0)groups[group].push(id)
  }
  const chains=groups.map(ids=>{
   const chain=[];
   let id=ids.find(i=>!ids.includes(bones[i].parent));
   while(id!==undefined&&chain.length<6){
    chain.push(id);id=ids.find(i=>bones[i].parent===id)
   }
   return chain.some(i=>weighted.has(i))?chain:[]
  });
  const others=chains.slice(1).filter(c=>c.length);
  if(others.length<2)continue;
  const first=pos(others[0][0]),last=pos(others.at(-1)[0]);
  const forward=unit(sub(mid(first,last),hand.w.r));
  const across=unit(sub(first,last));
  const palm=mul(unit(cross(forward,across)),hand.s==='左'?1:-1);
  if(len(palm)<.9)continue;
  const size=len(sub(mid(first,last),hand.w.r)),width=len(sub(first,last));
  const region={wrist:bindings.get(hand.wrist),forward,palm,size,width,digits:[]};
  region.wrist.palm=palm;
  palms.push(region);
  for(const [index,ids] of chains.entries()){
   const parts=[];
   for(let j=0;j<ids.length;j++){
    const id=ids[j];
    if(!weighted.has(id))continue;
    const a=pos(id),end=ids[j+1]!==undefined?pos(ids[j+1]):add(a,mul(forward,.025));
    const delta=sub(end,a),size=len(delta);
    if(size<.001||size>.18)continue;
    const inward=index===0?unit(sub(palm,mul(across,.8))):palm;
    const axis=unit(cross(delta,inward));
    if(len(axis)<.9)continue;
    parts.push({id,a,delta,axis,size,p:a,q:end,rot:axes})
   }
   if(!parts.length)continue;
   const digit={channel:hand.s+names[index][0],label:hand.s+labels[index],parts,wrist:bindings.get(hand.wrist),hand:hand.palm,
    palm,thumb:index===0,curl:0,spread:0,v:0,lateral:0,length:parts.reduce((s,p)=>s+p.size,0)};
   for(const part of parts){owner.set(part.id,digit);visible.push(part)}
   // Some PMX rigs leave tiny weights on the terminal helpers. Inherit
   // the final animated segment instead of stretching back to the wrist.
   parts.at(-1).followers=ids.slice(ids.indexOf(parts.at(-1).id)+1);
   digits.push(digit);region.digits.push(digit)
  }
 }
 function rotate(R,axis,angle){
  if(Math.abs(angle)<1e-8)return R;
  const c=Math.cos(angle),s=Math.sin(angle);
  return R.map(v=>add(add(mul(v,c),mul(cross(axis,v),s)),mul(axis,dot(axis,v)*(1-c))))
 }
 function pose(f){
  let R=f.wrist.rotation,origin=f.wrist.a.p,pivot=f.wrist.a.r;
  for(const [i,j] of f.parts.entries()){
   j.p=add(origin,applyR(R,sub(j.a,pivot)));
   if(!i)R=rotate(R,applyR(R,f.palm),f.spread);
   // Two-link models need a larger arc per joint to close around a palm.
   const bend=f.thumb?[.39,.64,.72]:f.parts.length===2?[.96,1.22]:[.8,.99,.59];
   j.rot=R=rotate(R,applyR(R,j.axis),f.curl*(bend[i]||.2));
   j.q=add(j.p,applyR(R,j.delta));
   origin=j.p;pivot=j.a
  }
 }
 function pick(hit){
  const scores=new Map();
  hit.ids.forEach((id,index)=>{
   for(let k=id*16+8;k<id*16+12;k++){
    const f=owner.get(data[k]);
    if(f)scores.set(f,(scores.get(f)||0)+hit.w[index]*data[k+4])
   }
  });
  let best=.45,selected=null;
  for(const [digit,w] of scores)if(w>best){best=w;selected=digit}
  // Thumb weights can extend up the glove cuff. Keep that region
  // available for wrist grabs, even when viewed through the glove.
  if(selected){
   const base=selected.parts[0];
   const threshold=selected.thumb?base.size*.5:.004;
   if(dot(sub(hit.p,base.p),unit(sub(base.q,base.p)))<threshold)return null
  }
  return selected
 }
 // Use the rest triangle, so the response follows the palm through wrist
 // rotation and is independent of the current finger curl and indentation.
 function press(hit,point){
  for(const {wrist,forward,palm,size,width,digits} of palms){
   const local=sub(point,wrist.a.r),along=dot(local,forward),depth=dot(local,palm);
   if(along<.12*size||along>1.08*size||depth<0||len(local)>2.2*size)continue;
   let weight=0;
   hit.ids.forEach((id,i)=>{
    // Palm pads can inherit the thumb base. Keep the distal thumb and
    // individual fingers independently pickable, even as they curl in.
    for(let j=id*16+8;j<id*16+12;j++){
     const bone=data[j],digit=owner.get(bone);
     if(digit&&(!digit.thumb||digit.parts[0].id!==bone))continue;
     if(active[bone]===wrist)weight+=hit.w[i]*data[j+4]
    }
   });
   if(weight<.42)continue;
   const weights=new Map(),sigma=Math.max(width*.44,size*.38);
   for(const f of digits){
    const d=sub(f.parts[0].a,point),planar=sub(d,mul(palm,dot(d,palm)));
    weights.set(f,.09+.91*Math.exp(-dot(planar,planar)/(2*sigma*sigma)))
   }
   return {weights,amount:0}
  }
  return null
 }
 // A short click may start and end between physics frames. Give that
 // contact a small flexion velocity, leaving sustained curl to pressure.
 function tap(digit,palm,pressure){
  for(const f of digits){
   const weight=digit===f?1:palm?.weights.get(f)||0;
   if(weight){f.relax=1.15;f.v=Math.max(f.v,weight*pressure*7)}
  }
 }
 function step(dt,g,defaults,drag,live,grasp,parts){
  for(const f of digits){
   const motion=parts?.[f.label[0]+'手指']??defaults;
   const held=drag?.digit===f,weight=drag?.palm?.weights.get(f)||0;
   const touched=held||weight>0;
   if(live)f.paused=null;
   else if(touched&&!f.paused)f.paused={curl:f.curl,spread:f.spread};
   else if(!touched&&!f.paused)continue;
   const range=motion.range;
   const normal=applyR(f.wrist.rotation,f.palm);
   const rest=live?clamp(.105-.09*normal[1]*g/9.8,0,.3)*(1-.7*motion.stiffness):f.paused.curl;
   const close=grasp?.some(arm=>arm.d===f.hand);
   const response=weight?weight*drag.palm.amount:close?(f.thumb ? .27 : .45):0;
   const passive=live&&!touched&&!close?(f.bend||0):0;
   const target=clamp(held?drag.curl:rest+(range-rest)*Math.max(passive,response),-.2*range,range);
   const spread=clamp(held?drag.spread:(f.paused?.spread||0),-.22*range,.22*range);
   // Keep direct manipulation responsive, but let the hand slowly
   // uncurl after a pinch, fingertip drag or palm press.
   if(touched)f.relax=1.15;
   else f.relax=Math.max(0,(f.relax||0)-dt);
   const k=held?860:weight?390+200*weight:f.relax?39+27*motion.stiffness:115+160*motion.stiffness;
   const damping=((touched?1.43:1.65)+motion.friction)*Math.sqrt(k);
   const denom=1+dt*damping+dt*dt*k;
   f.v=(f.v+dt*k*(target-f.curl))/denom;
   f.lateral=(f.lateral+dt*k*(spread-f.spread))/denom;
   f.curl=clamp(f.curl+dt*f.v,-.2*range,range);
   f.spread=clamp(f.spread+dt*f.lateral,-.22*range,.22*range);
   if(!touched&&!live&&Math.abs(f.curl-target)+Math.abs(f.spread-spread)+Math.abs(f.v)+Math.abs(f.lateral)<.003){
    f.curl=target;f.spread=spread;f.v=f.lateral=0;f.paused=null
   }
   pose(f);
   if(live){
    // The tip follows its hinge arc. Project floor contact onto that
    // arc and leave the net ground reaction to the palm collision body.
    const tip=f.parts.at(-1),gap=clamp(tip.size*.32,.006,.023)-tip.q[1];
    if(gap>0){
     const bendAxis=applyR(tip.rot,tip.axis);
     const slope=cross(bendAxis,sub(tip.q,f.parts[0].p))[1];
     const change=clamp(gap*slope/(slope*slope+.0005),-.075,.075);
     f.curl=clamp(f.curl+change,-.2*range,range);
     if(f.v*change<0)f.v=0;
     pose(f)
    }
   }
  }
 }
 function reset(){
  for(const f of digits){f.relax=f.curl=f.spread=f.v=f.lateral=0;f.paused=null;pose(f)}
 }
 return {digits,visible,pick,press,tap,step,reset,pose}
}
function rig(model,normalized=false){
 const bones=model.bones,normalize=s=>s.normalize("NFKC").toLowerCase().split(/[:|]/).pop().replace(/[ _.-]/g,"").replace(/^jbip/,"");
 if(!model.nv||!bones.length)throw Error("此 PMX 没有可用的人形网格或骨骼");
 if(bones.some(b=>!b.pos.every(Number.isFinite)))throw Error("骨骼坐标无效");
 function find(...names){for(let name of names){let j=bones.findIndex(b=>[b.label,b.english].some(s=>normalize(s)===normalize(name)));if(j>=0)return j}return -1}
 const need=(...names)=>{let i=find(...names);if(i<0)throw Error("缺少标准人形骨骼 · "+names[0]);return i};
 const head=need("頭","头","head"),neck=find("首","neck","脖子");
 const sides=["左","右"].map((s,i)=>{
  let a=i?'right':'left',b=i?'r':'l';
  return {s,hip:need(s+"足",s+"足D",a+"upperleg",a+"upleg",a+"thigh","upperleg"+b,b+"upperleg","thigh"+b,b+"thigh",a+"leg","leg"+b,s+"大腿",s+"腿"),
   knee:need(s+"ひざ",s+"膝",s+"ひざD",a+"knee",a+"lowerleg",a+"shin","knee"+b,"shin"+b,"lowerleg"+b,b+"lowerleg",b+"calf","calf"+b,s+"膝盖",s+"小腿",a+"leg"),
   foot:need(s+"足首",s+"足首D",a+"ankle",a+"foot","ankle"+b,"foot"+b,b+"foot",s+"脚踝",s+"脚"),
   arm:need(s+"腕",a+"arm","arm"+b,"upperarm"+b,b+"upperarm",a+"upperarm",s+"手臂",s+"上臂"),
   elbow:need(s+"ひじ",s+"肘",a+"elbow",a+"forearm","elbow"+b,"forearm"+b,a+"lowerarm","lowerarm"+b,b+"lowerarm",s+"前臂",s+"小臂"),
   wrist:need(s+"手首",a+"wrist",a+"hand","wrist"+b,"hand"+b,b+"hand",s+"手腕",s+"手")};
 });
 const pos=i=>bones[i].pos;
 for(const t of sides)for(const [a,b] of [[t.hip,t.knee],[t.knee,t.foot],[t.arm,t.elbow],[t.elbow,t.wrist]]){
  if(a===b||len(sub(pos(a),pos(b)))<1e-7)throw Error(t.s+"侧关节重合或缺少独立关节 · "+bones[a].label)
 }
 let scale=normalized?1:1.34/(pos(head)[1]-pos(sides[0].foot)[1]);
 if(!(scale>0&&Number.isFinite(scale)))throw Error('无法确定人体比例');
 let y0=Infinity,y1=-Infinity;
 for(let k=0;k<model.data.length;k+=16){
  for(let j=0;j<3;j++)model.data[k+j]*=scale;
  y0=Math.min(y0,model.data[k+1]);y1=Math.max(y1,model.data[k+1]);
 }
 if(!Number.isFinite(y1-y0))throw Error('无效的顶点坐标');
 for(let b of bones)b.pos=mul(b.pos,scale);
 const P=[],links=[],visible=[],limits=[],tails=[],bindings=new Map();
 function point(r,radius,weight,label){
  let a={r,p:r.slice(),old:r.slice(),radius,w:weight,inv:weight,label};P.push(a);return a
 }
 function link(a,b,k=1,draw=true){
  let l=len(sub(a.r,b.r));links.push({a,b,l,k});if(draw)visible.push([a,b]);return l
 }
 function bind(i,a,b){if(i>=0)bindings.set(i,{a,b})}
 const [L,R]=sides;
 for(let t of sides){
  let {s}=t;
  t.h=point(pos(t.hip),.117,.45,s+'髋');t.a=point(pos(t.arm),.104,.55,s+'肩')
 }
 const hip=mid(L.h.r,R.h.r),shoulder=mid(L.a.r,R.a.r);
 const chest=point(add(mix(hip,shoulder,.67),[0,0,.083]),.163,.43,"胸口");
 const n=point(neck<0?mid(shoulder,pos(head)):pos(neck),.085,.64,"颈部");
 // The two rigid clusters share exactly one pivot. No rigid constraint
 // crosses the waist, so the rib cage can move independently of the hips.
 const span=len(sub(shoulder,hip));
 const waist=point(mix(hip,shoulder,.39),clamp(span*.225,.075,.116),.82,'腰部');
 const pelvis=point(add(mix(hip,shoulder,.105),[0,0,-clamp(span*.13,.032,.068)]),.104,.84,'骨盆');
 const lower=[L.h,R.h,pelvis],upper=[L.a,R.a,chest,n];
 const lowerGroup=[waist,...lower],upperGroup=[waist,...upper];
 for(const group of [lowerGroup,upperGroup]){
  for(let i=1;i<group.length;i++)for(let j=0;j<i;j++)link(group[i],group[j],1,false)
 }
 visible.push([L.h,R.h],[L.h,waist],[R.h,waist],[pelvis,waist],[L.a,R.a],
  [waist,chest],[chest,n],[L.a,n],[R.a,n]);
 const lowerBind={a:waist,b:pelvis},upperBind={a:waist,b:n};
 // PMX, VRM and inferred GLB bones can have different names or extra
 // helpers. Unrecognised descendants still inherit the closest binding.
 for(const [i,bone] of bones.entries()){
  const names=[bone.label,bone.english].filter(Boolean).map(normalize);
  if(names.some(name=>/^(hips?|pelvis|lowerbody|下半身|腰|骨盤|骨盆)$/.test(name)))bindings.set(i,lowerBind);
  else if(names.some(name=>/^(spine|chest|upperchest|upperbody|上半身|胸|脊柱|脊椎|[lr]clavicle|clavicle[lr]|(left|right)shoulder|[左右]肩)\d*$/.test(name)))bindings.set(i,upperBind)
 }
 const top=point(add(pos(head),[0,clamp((y1-pos(head)[1])*.42,.09,.205),0]),clamp((y1-pos(head)[1])*.4,.105,.202),.52,'头部');
 const neckLength=link(n,top),neckAxis=unit(sub(top.r,n.r));
 const neckForward=unit(cross(axes[0],neckAxis)),neckSide=cross(neckAxis,neckForward);
 link(top,L.a,.009,false);link(top,R.a,.009,false);link(top,chest,.006,false);
 bind(head,n,top);bind(neck,n,top);
 const cranium=bindings.get(head),collar=bindings.get(neck);
 let turn=0,turnSpeed=0;
 // Resolve the part of a surface moment around the neck axis separately.
 // A pair of centre particles cannot represent this degree of freedom.
 function turnHead(moment,dt){
  if(statue||pose.fixed.has(top))return [0,0,0];
  const axis=unit(sub(top.p,n.p)),axial=dot(moment,axis);
  turnSpeed+=axial*dt*top.w/(.4*top.radius*top.radius);
  return sub(moment,mul(axis,axial))
 }
 // Excess tension on a face handle is a moment, not a second body grip.
 // Resolve yaw about the neck, then bend via a balanced head/neck couple.
 function pullFace(point,force,dt){
  if(statue||pose.fixed.has(top))return;
  const axis=unit(sub(top.p,n.p)),lever=sub(point,top.p);
  const bend=turnHead(cross(lever,force),dt);
  const impulse=mul(cross(bend,axis),dt*dt/neckLength);
  top.old=sub(top.old,mul(impulse,top.w));
  if(!pose.fixed.has(n))n.old=add(n.old,mul(impulse,n.w))
 }
 function neckAim(rot){
  const axis=unit(sub(top.p,n.p)),neutral=applyR(rot,neckAxis);
  const side=applyR(rot,neckSide),front=applyR(rot,neckForward);
  const x=dot(axis,side),z=dot(axis,front),radius=Math.hypot(x,z);
  if(radius<1e-7)return neutral;
  const pitch=z>0?neckLimits.forward:neckLimits.back;
  const bound=jointProfile('头颈').range*Math.PI/180*radius/Math.hypot(x/neckLimits.side,z/pitch);
  if(dot(axis,neutral)>=Math.cos(bound))return axis;
  return add(mul(neutral,Math.cos(bound)),mul(add(mul(side,x),mul(front,z)),Math.sin(bound)/radius))
 }
 function constrainNeck(rot){
  if(!top.inv&&!n.inv)return;
  const diff=sub(mul(neckAim(rot),neckLength),sub(top.p,n.p));
  const k=Math.min(.78,.012/(len(diff)||1))/(top.inv+n.inv);
  top.p=add(top.p,mul(diff,top.inv*k));n.p=sub(n.p,mul(diff,n.inv*k))
 }
 // Compare neck motion in the moving torso frame. Resist nodding
 // without resisting translation or turning about the neck axis.
 function carriedNeck(carry,drag){
  const bow=drive.enabled?action.bow:0;
  if((!carry&&!bow)||drag?.a===top||drag?.pair?.a===top||pose.fixed.has(top)||pose.fixed.has(n))return null;
  const blend=Math.max(bow,carry?clamp(carry.age/.33,0,1)*(1-carry.lower)*(1-(carry.view?.q||0)):0);
  if(!blend)return null;
  const rot=torso(),axis=unit(sub(top.p,n.p));
  return {blend,bow,front:dot(axis,applyR(rot,neckForward)),side:dot(axis,applyR(rot,neckSide))}
 }
 function steadyNeck(rot,start,dt){
  const axis=unit(sub(top.p,n.p)),front=applyR(rot,neckForward),side=applyR(rot,neckSide);
  function correct(direction,previous,strength,damping,lean){
   const value=dot(axis,direction);
   const neutral=clamp(direction[1]*lean,-.42,.42);
   const rest=(neutral+(direction===front ? .46-neutral : 0)*start.bow)*jointProfile('头颈').range;
   const delta=(rest-value)*strength*dt*dt-(value-previous)*damping*dt;
   return mul(sub(direction,mul(axis,value)),delta)
  }
  const pitch=correct(front,start.front,630,42,.91);
  const tilt=correct(side,start.side,128,12,.46);
  const change=mul(add(pitch,tilt),neckLength*start.blend/(12*(n.w+top.w)));
  top.p=add(top.p,mul(change,top.w));n.p=sub(n.p,mul(change,n.w))
 }
 function orientHead(rot,dt){
  const axis=neckAim(rot),base=swing(rot,neckAxis,axis);
  const max=neckLimits.turn*Math.PI/180*jointProfile('头颈').range;
  const spring=3+58*jointProfile('头颈').stiffness**2,drag=3+12*jointProfile('头颈').friction;
  // Turning about the neck cannot be inferred from its two endpoints.
  const aim=grip?.rotation;
  if(aim?.reference?.head){
   // Remove the swing before measuring twist so that pitching the
   // camera near the pole cannot reverse the projected face direction.
   const aligned=swing(aim.frame,aim.reference.axis,axis);
   const front=applyR(base,neckForward),to=applyR(aligned,aim.reference.head);
   const x=dot(axis,cross(front,to)),z=dot(front,to);
   if(x*x+z*z>.001){
    const measured=Math.atan2(x,z),prior=grip.turnTarget??turn;
    const delta=measured-(grip.lastYaw??prior);
    grip.turnTarget=clamp(prior+Math.atan2(Math.sin(delta),Math.cos(delta)),-max,max);
    grip.lastYaw=measured
   }
  }
  const held=grip?.turnTarget!==undefined;
  const control=held?190:drive.enabled&&(action.headKey||action.yaw)?65:0;
  const target=clamp(held?grip.turnTarget:action.headKey+action.yaw*(action.attention>0?1:1-action.fade*.82),-max,max);
  const k=spring+control;
  turnSpeed=(turnSpeed+dt*(control*target-k*turn))/(1+dt*(drag+(held?19:0))+dt*dt*k);
  turn=clamp(turn+dt*clamp(turnSpeed,-7,7),-max,max);
  if(turn*turnSpeed>0&&Math.abs(turn)>=max)turnSpeed=0;
  function twist(angle){
   const c=Math.cos(angle),s=Math.sin(angle);
   return base.map(v=>add(add(mul(v,c),mul(cross(axis,v),s)),mul(axis,dot(axis,v)*(1-c))))
  }
  cranium.rotation=twist(turn);
  if(collar)collar.rotation=twist(turn*.48)
 }
 for(const t of sides){
  const {s,h,a}=t;
  t.e=point(pos(t.elbow),.072,1.03,s+'肘');
  t.w=point(pos(t.wrist),.068,1.5,s+'腕');
  t.k=point(pos(t.knee),.092,.8,s+'膝');
  t.f=point(pos(t.foot),clamp(pos(t.foot)[1]-y0,.06,.142),1.1,s+'踝');
  let finger=find(s+'中指２',s+'中指１'),toe=find(s+'足先EX',s+'つま先',s+'足首先');
  let hand=finger<0?add(t.w.r,mul(unit(sub(t.w.r,t.e.r)),.1)):pos(finger);
  t.palm=point(hand,clamp(len(sub(hand,t.w.r))*.58,.052,.108),1.55,s+'手');
  let ft=toe<0?add(t.f.r,[0,-.045,.14]):pos(toe);
  // A partial mesh can end above the ankles. Its lower bound must not
  // stretch the foot to the lowest visible garment or face vertex.
  const sole=Math.min(y0,t.f.r[1]-.045);
  t.toe=point([ft[0],Math.max(ft[1],sole+.051),ft[2]],clamp(ft[1]-y0,.05,.09),1.65,s+'脚尖');
  for(const [a,b,c,d,i,j,k,isLeg] of [[t.a,t.e,t.w,t.palm,t.arm,t.elbow,t.wrist,false],[h,t.k,t.f,t.toe,t.hip,t.knee,t.foot,true]]){
   let l1=link(a,b),l2=link(b,c);link(c,d);link(b,d,.002,false);
   const part=s+(isLeg?'腿':'臂'),endPart=isLeg?part:s+'手掌';
   limits.push({a,b,c,d,l1,l2,isLeg,part,endPart});
   bind(i,a,b);bind(j,b,c);bind(k,c,d);
   const tip=bindings.get(k),parent=bindings.get(j);
   const rest=sub(d.r,c.r),axis=unit(rest);
   const sideHint=isLeg?axes[0]:axes[2];
   const side=unit(sub(sideHint,mul(axis,dot(sideHint,axis))));
   const flex=unit(cross(axis,side));
   tip.part=endPart;tip.end={parent,axis,side,flex,length:len(rest),bend:(isLeg?34:57)*Math.PI/180,
            lateral:(isLeg?18:26)*Math.PI/180};
   const upper=bindings.get(i);
   if(!isLeg){
    // MMD hand-twist bones span the forearm. Preserve the anatomical
    // hinge frame for the solver and distribute axial roll only in skin.
    const roll=[1,2,3,''].map(suffix=>find(s+'手捩'+suffix,s+'手捻'+suffix));
    tip.rollBones=roll;
   }
   const u=unit(sub(b.r,a.r)),front=mul(axes[2],isLeg?-1:1);
   const fold=unit(sub(front,mul(u,dot(front,u))));
   Object.assign(limits.at(-1),{tip,upper,parent,u,fold});
   parent.above=upper
  }
  for(const [key,i] of [['足D',t.hip],['ひざD',t.knee],['膝D',t.knee],['足首D',t.foot]]){
   let j=find(s+key);if(j>=0)bindings.set(j,bindings.get(i));
  }
  // Pull a raised elbow back toward the hip, but never push it
  // outward to recover the model's bind pose. Keep damping in both directions.
  link(t.e,t.h,.0013,false);
  links.at(-1).tensionOnly=true;
  link(t.k,t.a,.003,false)
 }
 const body=P.slice(),chains=[];
 // Build secondary motion from actual weighted PMX chains, never from
 // control bones. Anchor each first particle in the parent bone's frame.
 const kinds=[
  ['尾巴',/^(tail([_. ]?0*1|_0_1)?|尻尾[０１01]?)$/i,.04],
  ['耳朵',/^(?:(?:j|sec|bone|bip)[_. -]+)*(?:(?:左|右|left|right|[lr])[_. -]*)?(?:ears?|耳朵?|獣耳|猫耳|犬耳|うさ耳)(?:[_. -]*(?:left|right|[lr左右]|0*1|0+|１|０|root|base))*$/i,.026],
  ['翅膀',/^(左|右|[lr][_. -]?)?(wings?|翼)[_. -]?[01１０]?$/i,.058],
  ['衣带',/^(?:(左|右)?(jacketlace|band)[_. -]?[01]?|beltstrap1|[lr]_band2_1)$/i,.009],
  ['围巾',/^(scarf|マフラー)[_. -]?[01１０]?$/i,.023],
  ['兜帽',/^(hood|フード)$/i,.022]
 ];
 const used=new Set();
 // Explicit auxiliary bindings take priority over automatic name matching.
 for(const entry of model.manualParts||[]){
  const {ids,kind,anchor}=entry;
  let base=anchor==='头部'?cranium:anchor==='骨盆'?lowerBind:anchor==='胸部'?upperBind:null;
  if(!base){
   let parent=bones[ids[0]].parent;
   for(let k=0;k<64&&bones[parent];k++){
    if(bindings.has(parent)&&!bindings.get(parent).soft){base=bindings.get(parent);break}
    parent=bones[parent].parent
   }
  }
  if(!base)base=upperBind;
  for(const id of ids){
   if(!bones[id]||bindings.has(id)||used.has(id))throw Error('已有关节绑定，无法覆盖该骨骼');
   used.add(id)
  }
  if(kind==='刚性跟随'){
   for(const id of ids)bindings.set(id,base);
   continue
  }
  if(chains.length>=24)throw Error('物理链数量超过上限');
  const chain={kind,ids,base,nodes:[],bones:[]};
  const radius=kind==='软体'?.026:.014;
  chain.nodes.push(point(pos(ids[0]),radius,0,kind+'根'));
  for(let j=0;j<ids.length;j++){
   const id=ids[j],start=pos(id);
   let delta;
   if(j+1<ids.length)delta=sub(pos(ids[j+1]),start);
   else{
    const parent=bones[id].parent;
    const dir=bones[parent]?sub(start,pos(parent)):[0,.06,0];
    delta=len(dir)>.001?mul(unit(dir),clamp(len(dir)*.6,.025,.1)):[0,.06,0]
   }
   const length=len(delta);
   if(length<.001||length>.5)throw Error('相邻骨骼间距不适合模拟，请拆分选择');
   const a=chain.nodes.at(-1),b=point(add(start,delta),radius,1,kind);
   a.soft=b.soft=true;b.l=length;b.delta=delta;
   chain.nodes.push(b);visible.push([a,b]);bind(id,a,b);
   const spec=bindings.get(id);spec.soft=true;chain.bones.push(spec)
  }
  chains.push(chain)
 }
 for(const [kind,re,radius] of kinds)for(let i=0;i<bones.length;i++){
  if(used.has(i)||(!re.test(bones[i].label)&&!re.test(bones[i].english||""))||bindings.has(i)||chains.length>=24)continue;
  const chain={kind,ids:[],base:kind==='耳朵'?bindings.get(head):kind==='尾巴'?lowerBind:upperBind,nodes:[],bones:[]};
  if(kind==='衣带')chain.base=bindings.get(bones[i].parent)||(pos(i)[1]<waist.r[1]?lowerBind:upperBind);
  let idx=i;
  while(idx>=0&&chain.nodes.length<32&&!used.has(idx)&&!bindings.has(idx)){
   const j=bones.findIndex(b=>b.parent===idx);
   if(j<0||used.has(j)||bindings.has(j))break;
   const delta=sub(pos(j),pos(idx)),l=len(delta);
   if(l<.001||l>.5)break;
   if(!chain.nodes.length)chain.nodes.push(point(pos(idx),radius,0,kind+'根'));
   const a=chain.nodes.at(-1),b=point(pos(j),radius,1,kind);
   if(kind==='耳朵')b.radius=chain.nodes.length===1?.064:.038;
   a.soft=b.soft=true;b.l=l;b.delta=delta;
   if(kind==='尾巴'&&chain.nodes.length>1)b.chord=len(sub(b.r,chain.nodes.at(-2).r));
   chain.nodes.push(b);visible.push([a,b]);bind(idx,a,b);
   const spec=bindings.get(idx);spec.soft=true;chain.bones.push(spec);
   chain.ids.push(idx);used.add(idx);idx=j
  }
  if(chain.bones.length){chain.ids.push(idx);chains.push(chain)}
 }
 tails.push(...(chains.find(c=>c.kind==='尾巴')?.nodes||[]));
 // The wide base of an ear is part of the head silhouette. Bound its
 // motion about the authored axis, with more freedom toward the tip.
 function limitDirection(rest,dir,angle){
  const cos=clamp(dot(rest,dir),-1,1);
  if(cos>=Math.cos(angle))return dir;
  let tangent=sub(dir,mul(rest,cos));
  if(len(tangent)<1e-7)tangent=cross(rest,Math.abs(rest[0])<.8?axes[0]:axes[2]);
  tangent=unit(tangent);
  return add(mul(rest,Math.cos(angle)),mul(tangent,Math.sin(angle)))
 }
 function aboveFloor(dir,low){
  if(dir[1]>=low)return dir;
  const lateral=unit([dir[0],0,dir[2]]);
  return add([0,low,0],mul(len(lateral)>.5?lateral:axes[0],Math.sqrt(1-low*low)))
 }
 // Estimate the compressible fur envelope from the vertices carried by
 // each segment. Some PMX chains only weight every other bone.
 function sizeTail({nodes,bones:specs}){
  const bins=new Map(specs.map(s=>[s,[]]));
  const {data}=model;
  for(let i=0;i<data.length;i+=16)for(let k=i+8;k<i+12;k++){
   if(data[k+4]<.35)continue;
   const spec=active[data[k]],bin=bins.get(spec);
   if(!bin)continue;
   const v=sub([data[i],data[i+1],data[i+2]],spec.a.r);
   bin.push(len(cross(v,spec.b.delta))/spec.b.l)
  }
  const widths=specs.map(s=>{
   const a=bins.get(s).sort((x,y)=>x-y);
   return a[Math.floor(a.length*.65)]
  });
  for(let i=1;i<nodes.length;i++){
   const sizes=widths.slice(Math.max(0,i-2),i+1).filter(Number.isFinite);
   const radius=sizes.length?sizes.reduce((x,y)=>x+y,0)/sizes.length:.06;
   nodes[i].radius=clamp(radius*.84,.022,.145)
  }
 }
 function tailContact(b,i){
  const p=b.p;
  if(project)return project.tail(p,Math.min(b.radius*i*.35,b.floor));
  for(const c of capsules){
   const a=c.a.p,end=c.b.p;
   const x=end[0]-a[0],y=end[1]-a[1],z=end[2]-a[2];
   const t=clamp(((p[0]-a[0])*x+(p[1]-a[1])*y+(p[2]-a[2])*z)/(x*x+y*y+z*z||1),0,1);
   const dx=p[0]-a[0]-t*x,dy=p[1]-a[1]-t*y,dz=p[2]-a[2]-t*z;
   const d2=dx*dx+dy*dy+dz*dz;
   // The base blends into the pelvis in the authored mesh.
   const rad=c.r+Math.min(b.radius*i*.35,b.floor);
   if(d2>=rad*rad||d2<1e-12)continue;
   const d=Math.sqrt(d2),k=Math.min(.022,(rad-d)*.74)/d;
   p[0]+=dx*k;p[1]+=dy*k;p[2]+=dz*k
  }
 }
 function stepTail(nodes,specs,R,dt,g,drag,soft,damping){
  const root=nodes[0],step=sub(root.p,root.old);
  root.old=root.p.slice();
  // Pick one escape side before contact. Switching sides while pinned
  // drives the chain back through the pelvis.
  const exit=unit(applyR(R,nodes[1].delta));
  const trapped=clamp((.22-root.p[1])/.18,0,1)*clamp((.18-exit[1])/.65,0,1);
  if(!root.slide||!trapped)root.slide=dot(R[0],sub(nodes.at(-1).p,root.p))<0?-1:1;
  const outward=mul(R[0],root.slide);
  // Recover the authored curve in pelvis space. Local bend springs alone
  // do not distinguish a sideways arc from the intended resting shape.
  const held=nodes.some(q=>q===drag?.a||q===drag?.pair?.a||pose.fixed.has(q));
  const strength=(held ? .18:1)*(1-trapped*.95)*(1-soft*.34);
  for(let i=1;i<nodes.length;i++){
   const a=nodes[i-1],b=nodes[i];
   const v=sub(sub(b.p,b.old),step);
   b.old=b.p.slice();
   b.p=add(add(b.p,step),mul(v,Math.min(Math.exp(-dt*30*damping),dt*4/(len(v)||1))));
   b.p[1]-=g*dt*dt;
   const u=(i-1)/Math.max(1,nodes.length-2);
   const home=add(root.p,applyR(R,sub(b.r,root.r)));
   home[1]=Math.max(home[1],b.floor);
   const error=sub(home,b.p);
   const pull=Math.min(dt*dt*(980-640*u)*strength,dt*2.8/(len(error)||1));
   if(b.inv)b.p=add(b.p,mul(error,pull));
   const k=(.36-.24*u)*(1-.46*soft);
   const target=mix(applyR(R,b.delta),mul(outward,b.l),trapped);
   const delta=mul(sub(target,sub(b.p,a.p)),k/(1+a.w));
   b.p=add(b.p,delta);
   if(a.w)a.p=sub(a.p,delta);
   if(trapped){
    const offset=dot(outward,sub(b.p,root.p));
    const reach=Math.min(.40,(a.reach||0)+b.l);
    b.reach=reach;
    if(offset<reach)b.p=add(b.p,mul(outward,(reach-offset)*trapped*.18))
   }
   // If the pelvis rolls onto the attachment, allow local compression.
   b.floor=Math.min(b.radius*(1-trapped*clamp((6-i)/4,0,1)*.75),Math.max(.004,.52*b.l+(i===1?a.p[1]:a.floor)))
  }
  for(let pass=0;pass<14;pass++){
   for(let j=1;j<nodes.length;j++){
    const i=pass%2?nodes.length-j:j,a=nodes[i-1],b=nodes[i];
    if(drag?.a===b||drag?.pair?.a===b){
     if(drag.a===b&&drag.rotation)pose.steer(drag);
     const delta=sub(drag.a===b?grip.p:grip.pair.p,b.p);
     b.p=add(b.p,mul(delta,Math.min(.08,.004/(len(delta)||1))))
    }
    if(i>=2)solve({a:nodes[i-2],b,l:b.chord*(.994-.012*soft),k:.84},true);
    solve({a,b,l:b.l,k:1});
    tailContact(b,i);ground(b);
    if(trapped&&i<=5){
     const gap=b.reach-dot(outward,sub(b.p,root.p));
     if(gap>0)b.p=add(b.p,mul(outward,Math.min(.024,trapped*gap*.6)))
    }
   }
  }
  // Read the original solved directions before replacing endpoints.
  // Feeding each length correction into the next direction amplifies
  // a tiny root displacement into a persistent whip at the tip.
  let parent=R,previous=root.p;
  for(const [index,spec] of specs.entries()){
   const {a,b}=spec;
   const prior=unit(applyR(spec.rotation,b.delta));
   const ref=unit(applyR(parent,b.delta));
   let dir=unit(sub(b.p,previous));previous=b.p;
   if(len(dir)<.5)dir=prior;
   if(index)dir=limitDirection(ref,dir,.52+.22*index/specs.length+.12*trapped);
   if(dot(prior,dir)>-.999)dir=unit(mid(prior,dir));
   dir=limitDirection(prior,dir,dt*18);
   dir=aboveFloor(dir,clamp((b.floor-a.p[1])/b.l,-1,1));
   b.p=add(a.p,mul(dir,b.l));
   // Transport the local frame along the curve instead of twisting every
   // segment independently from the pelvis through a half turn.
   spec.rotation=parent=swing(parent,b.delta,dir)
  }
 }
 function secondary(dt,g,rot,drag){
  if(project&&chains.length)project.prepare(capsules);
  for(const chain of chains){
   const {kind,base,nodes,bones:specs}=chain;
   const soft=chain.softness??motion.softness,damping=chain.damping??1;
   const R=base?base.rotation:rot,root=nodes[0];
   root.p=base?add(base.a.p,applyR(R,sub(root.r,base.a.r))):local(rot,root.r);
   const ear=kind==='耳朵'||kind==='软体',tail=kind==='尾巴',wing=kind==='翅膀';
   if(tail){stepTail(nodes,specs,R,dt,g,drag,soft,damping);continue}
   const stretch=wing ? .095 : .00028;
   // Dissipate bending motion relative to the moving root. Damping the
   // world velocity alone makes the chain trail a freely falling body.
   const rootStep=sub(root.p,root.old);
   root.old=root.p.slice();
   const rate=(wing?12:ear?22:15)*damping;
   const loss=1-Math.exp(-dt*rate);
   for(let i=1;i<nodes.length;i++){
    const a=nodes[i],v=mix(sub(a.p,a.old),rootStep,loss);
    a.old=a.p.slice();
    a.p=add(a.p,mul(v,Math.min(1,dt*9/(len(v)||1))));
    a.p[1]-=g*dt*dt;
    if(ear){
     // Anchor to the head frame, not a series of freely drooping links.
     const tip=(i-1)/Math.max(1,nodes.length-2);
     const k=(.09-.074*tip)*(1-.88*soft**9)+.08*(1-soft)**2;
     a.p=mix(a.p,add(root.p,applyR(R,sub(a.r,root.r))),k)
    }else{
     const k=(stretch+.025*(1-soft)**2)*(i===1?1.6:1);
     a.p=mix(a.p,add(nodes[i-1].p,applyR(R,a.delta)),k)
    }
   }
   for(let iter=0;iter<8;iter++){
    for(let j=1;j<nodes.length;j++){
     const i=iter%2?nodes.length-j:j;
     const a=nodes[i-1],b=nodes[i];
     if(drag?.a===b||drag?.pair?.a===b){
      if(drag.a===b&&drag.rotation)pose.steer(drag);
      b.p=mix(b.p,drag.a===b?grip.p:grip.pair.p,.16)
     }
     if(i>=2){
      const prev=nodes[i-2];
      const min=(a.l+b.l)*(wing ? .93 : ear ? .92 : .73);
      solve({a:prev,b,l:min,k:.6},true)
     }
     solve({a,b,l:b.l,k:1});
     if(!ear&&!wing){
      // Keep garment strands on the exterior side of their attachment.
      const normal=mul(R[2],kind==='兜帽'?-1:1);
      const penetration=dot(sub(root.p,b.p),normal)-.009;
      if(penetration>0)b.p=add(b.p,mul(normal,penetration))
     }
     if(iter%2===1&&project)project.avoid(b.p,b.radius,(ear||wing)?.94:.84,ear);
     else if(iter%2===1)for(const q of body){
      // The authored ear root overlaps the skull by design.
      if(ear&&(q===n||q===top))continue;
      const delta=sub(b.p,q.p),d=len(delta);
      const min=(q.radius+b.radius)*((ear||wing) ? .94 : .84);
      if(d<min&&d>1e-6)b.p=add(b.p,mul(delta,Math.min(.012,(min-d)*.72)/d))
     }
     ground(b)
    }
   }
   // Project along the chain once, preserving bone lengths even when pulled.
   for(const [index,spec] of specs.entries()){
    const {a,b}=spec;
    let dir=unit(sub(b.p,a.p));
    if(len(dir)<.5)dir=unit(applyR(R,b.delta));
    if(ear){
     const tip=index/Math.max(1,specs.length-1);
     const angle=(.045+.095*soft)+tip*(.06+.4*soft+.23*soft**9);
     dir=limitDirection(unit(applyR(R,b.delta)),dir,angle)
    }
    const low=clamp((b.radius-a.p[1])/b.l,-1,1);
    dir=aboveFloor(dir,low);
    if(ear){
     // When the head rolls through vertical, the projected horizontal
     // direction can reverse in a frame. Slide along the floor instead.
     const prior=unit(applyR(spec.rotation,b.delta));
     dir=aboveFloor(limitDirection(prior,dir,dt*12),low)
    }
    b.p=add(a.p,mul(dir,b.l));
    spec.rotation=swing(R,b.delta,dir)
   }
  }
 }
 const origin=()=>mid(L.h.p,R.h.p);
 // Some exports place both hip origins exactly on the centreline. In
 // that case the rear pelvic support supplies the missing lateral axis.
 function halfFrame(left,right,base,up,forward){
  let x=sub(left,right);
  if(len(cross(x,up))<1e-7)x=cross(up,sub(forward,base));
  return frame(x,up)
 }
 const lowerRest=halfFrame(L.h.r,R.h.r,pelvis.r,sub(waist.r,hip),hip);
 const upperRest=halfFrame(L.a.r,R.a.r,waist.r,sub(shoulder,waist.r),chest.r);
 function segmentFrame(rest,f){
  return axes.map(v=>applyR(f,rest.map(w=>dot(v,w))))
 }
 function hips(){
  const center=origin();
  return segmentFrame(lowerRest,halfFrame(L.h.p,R.h.p,pelvis.p,sub(waist.p,center),center))
 }
 function torso(){
  return segmentFrame(upperRest,halfFrame(L.a.p,R.a.p,waist.p,sub(mid(L.a.p,R.a.p),waist.p),chest.p))
 }
 const local=(rot,v)=>add(waist.p,applyR(rot,sub(v,waist.r)));
 // Express the relative rotation as a vector in the lower torso frame.
 // Its three axes have separate flexion, extension, twist and side limits.
 // Distances alone also admit a reflected tetrahedron. Keep each
 // depth marker on its authored side of the hip/shoulder plane.
 const depthStops=[[pelvis,lowerRest],[chest,upperRest]].map(([q,basis])=>
  ({q,normal:basis[2],depth:dot(sub(q.r,waist.r),basis[2])}));
 function keepDepth(lo,hi){
  for(const {q,normal,depth} of depthStops){
   if(!q.inv||Math.abs(depth)<1e-6)continue;
   const axis=applyR(q===pelvis?lo:hi,normal);
   const d=dot(sub(q.p,waist.p),axis);
   if(d/depth<.8)q.p=add(q.p,mul(axis,.8*depth-d))
  }
 }
 function spineStep(final=0){
  const lo=hips(),hi=torso();
  keepDepth(lo,hi);
  const spin=add(add(cross(lo[0],hi[0]),cross(lo[1],hi[1])),cross(lo[2],hi[2]));
  const mag=len(spin),trace=dot(lo[0],hi[0])+dot(lo[1],hi[1])+dot(lo[2],hi[2]);
  if(mag<1e-9&&trace>0)return;
  let axis;
  if(mag>1e-8)axis=mul(spin,1/mag);
  else{
   // At a half turn the skew part vanishes. The longest column of
   // I + R still gives the hinge axis, up to an arbitrary sign.
   axis=unit(lo.map((v,i)=>add(v,hi[i])).reduce((a,b)=>dot(a,a)>dot(b,b)?a:b));
   if(dot(axis,spin)<0)axis=mul(axis,-1)
  }
  const angle=Math.atan2(mag,trace-1);
  const forward=dot(axis,lo[0]),twist=dot(axis,lo[1]),side=dot(axis,lo[2]);
  const limit=jointProfile('躯干').range/Math.hypot(forward/(forward>0?.92:.44),twist/.54,side/.48);
  const spring=.00038+.0055*jointProfile('躯干').stiffness**2;
  const excess=Math.max(0,angle-limit);
  const correction=final?excess:Math.min(.16,angle*spring+excess*.92);
  if(correction<1e-8)return;
  // Use the inverse rotational inertia split. A frozen half takes no
  // jointProfile('躯干'). Compensate the net translation when the joint is free.
  function inertia(group){
   let sum=0;
   for(const q of group){
    if(!q.inv)return Infinity;
    const arm=cross(axis,sub(q.p,waist.p));
    sum+=dot(arm,arm)/q.inv
   }
   return sum||Infinity
  }
  const a=1/inertia(lower),b=1/inertia(upper);
  const free=a&&b&&waist.inv;
  // A locked neck and a locked hip can each pin just one particle.
  // Project the remaining degrees of freedom between distance passes.
  if(!a&&!b){
   if(!excess)return;
   // Project the angular gradient of the two orthonormal frames
   // onto movable points only. This also allows the pivot to move.
   let pivot=[0,0,0];
   const gradients=[];
   function contribute(l,r,sign){
    const x=sub(l.p,r.p),u=mul(sub(mid(l.p,r.p),waist.p),sign);
    const [X,Y,Z]=frame(x,u);
    const height=dot(u,Y),width=len(x);
    if(height<1e-6||width<1e-6)return;
    const tilt=dot(axis,X)/height;
    const du=mul(Z,tilt);
    const dx=mul(sub(mul(Y,dot(axis,Z)),mul(Z,dot(axis,Y)+tilt*dot(u,X))),sign/width);
    gradients.push([l,add(mul(du,.5),dx)],[r,sub(mul(du,.5),dx)]);
    pivot=sub(pivot,du)
   }
   contribute(L.h,R.h,-1);contribute(L.a,R.a,1);
   gradients.push([waist,pivot]);
   let sum=0;
   for(const [p,g] of gradients)sum+=p.inv*dot(g,g);
   if(sum<1e-9)return;
   for(const [p,g] of gradients)if(p.inv)p.p=sub(p.p,mul(g,p.inv*correction/sum));
   if(final>1)spineStep(final-1);
   return
  }
  let mass=free?1/waist.inv:0,offset=[0,0,0];
  function bend(group,angle){
   if(!angle)return;
   const c=Math.cos(angle),s=Math.sin(angle);
   for(const q of group){
    if(!q.inv)continue;
    const arm=sub(q.p,waist.p),v=cross(axis,arm);
    const change=add(mul(v,s),mul(cross(axis,v),1-c));
    q.p=add(q.p,change);
    if(free){offset=add(offset,mul(change,1/q.inv));mass+=1/q.inv}
   }
  }
  bend(lower,correction*a/(a+b));
  bend(upper,-correction*b/(a+b));
  if(free){
   const shift=mul(offset,1/mass);
   for(const q of trunk)q.p=sub(q.p,shift)
  }
 }
 const trunk=[waist,...lower,...upper];
 const active=bones.map((b,i)=>{
  for(let k=0;k<64&&bones[i];k++){
   if(bindings.has(i))return bindings.get(i);
   if(bindings.has(bones[i].inherit))return bindings.get(bones[i].inherit);
   i=bones[i].parent
  }
  return null
 });
 // At the wrist seam, some PMX exports bind the same vertex to
 // the elbow and a finger (often the thumb) without a wrist weight.
 // Pass the forearm contribution through the distal roll bone too.
 for(const {elbow,wrist} of sides){
  const tip=bindings.get(wrist),distal=tip.rollBones[3],data=model.data;
  if(distal<0||active[distal]!==bindings.get(elbow))continue;
  for(let j=0;j<data.length;j+=16){
   let hand=false;
   for(let h=j+8;h<j+12;h++)if(active[data[h]]===tip&&data[h+4]>0)hand=true;
   if(hand)for(let h=j+8;h<j+12;h++)if(data[h]===elbow)data[h]=distal
  }
 }
 for(const chain of chains)if(chain.kind==='尾巴')sizeTail(chain);
 const segments=[...new Set([...bindings.values(),lowerBind,upperBind])];
 const hands=articulateHands(model,sides,bindings,active);
 // Measure tip motion in the current forearm/shin frame. Limit combined
 // flexion and side deviation to an ellipse, with no independent axial roll.
 function limitTip(tip,base){
  const {axis,side,flex,bend,lateral}=tip.end;
  const v=unit(sub(tip.b.p,tip.a.p)),neutral=applyR(base,axis);
  const f=applyR(base,flex),s=applyR(base,side);
  const x=dot(v,f),y=dot(v,s),r=Math.hypot(x,y),angle=Math.atan2(r,dot(v,neutral));
  if(r<1e-8)return neutral;
  const bound=jointProfile(tip.part).range*r/Math.hypot(x/bend,y/lateral);
  if(angle<=bound)return v;
  return add(mul(neutral,Math.cos(bound)),mul(add(mul(f,x),mul(s,y)),Math.sin(bound)/r))
 }
 function solveTip(t){
  const {tip,b,c,d}=t;
  if(!c.inv&&!d.inv)return;
  const ref=swing(swing(t.upper.rotation,t.u,sub(b.p,t.a.p)),sub(c.r,b.r),sub(c.p,b.p));
  if(c.inv&&d.inv&&tip.toEye&&tip.palm){
   // A hand pointing along the sight line hides its palm even at full
   // twist. Apply a small wrist couple before enforcing the usual limits.
   const dir=unit(sub(d.p,c.p)),cos=dot(dir,tip.toEye);
   const goal=dot(tip.end.axis,tip.palm);
   const tangent=sub(tip.toEye,mul(dir,cos));
   const turn=mul(tangent,clamp((cos-goal)*.003,-.0017,.0017));
   c.p=add(c.p,turn);d.p=sub(d.p,turn)
  }
  const target=mul(limitTip(tip,ref),tip.end.length);
  const diff=sub(target,sub(d.p,c.p));
  const k=.89/(c.inv+d.inv);
  d.p=add(d.p,mul(diff,k*d.inv));c.p=sub(c.p,mul(diff,k*c.inv))
 }
 // Parallel transport retains the existing twist through a 180° swing.
 // Recover the rest twist gradually, only when the reference is well defined.
 function orient(rot,dt){
  lowerBind.rotation=hips();upperBind.rotation=rot;
  if(pose.locks.has(top)){
   // The torso may swing beneath a locked head. Keep the local twist
   // current so unlocking does not replay the original torso orientation.
   const axis=unit(sub(top.p,n.p)),front=applyR(swing(rot,neckAxis,axis),neckForward);
   const held=applyR(cranium.rotation,neckForward),limit=jointProfile('头颈').range*neckLimits.turn*Math.PI/180;
   turn=clamp(Math.atan2(dot(axis,cross(front,held)),dot(front,held)),-limit,limit);
   turnSpeed=0
  }else orientHead(rot,dt);
  for(const spec of segments){
   if(spec.soft||spec===cranium||spec===collar||spec===lowerBind||spec===upperBind)continue;
   // A pinned wrist still needs a valid frame relative to a moving
   // elbow. Keep its axial roll while following the forearm's swing.
   const pinned=pose.fixed.has(spec.a)&&pose.fixed.has(spec.b);
   if(pinned&&!spec.rollBones)continue;
   const {a,b}=spec,rest=unit(sub(b.r,a.r)),axis=unit(sub(b.p,a.p));
   if(spec.end){
    const base=spec.end.parent.rotation;
    spec.rotation=swing(base,rest,limitTip(spec,base));
    if(spec.palm&&(spec.toEye||spec.twist)){
     const along=unit(applyR(spec.rotation,rest)),palm=applyR(spec.rotation,spec.palm);
     let desired=pinned?spec.twist:0;
     if(spec.toEye&&!pinned){
      const across=sub(spec.toEye,mul(along,dot(spec.toEye,along)));
      if(len(across)>.08){
       desired=Math.atan2(dot(along,cross(palm,across)),dot(palm,across));
       if(Math.abs(desired-spec.twist)>Math.PI)desired-=Math.sign(desired)*2*Math.PI;
       const maxRoll=spec.rollBones?.[3]>=0?1.97:1.36;
       desired=clamp(desired,-maxRoll,maxRoll)
      }else desired=spec.twist
     }
     spec.twist+=clamp((desired-spec.twist)*(1-Math.exp(-dt*10)),-dt*4.5,dt*4.5);
     if(Math.abs(spec.twist)<1e-5)spec.twist=0;
     spec.rotation=spec.rotation.map(v=>pose.rotate(v,along,spec.twist))
    }
    continue
   }
   if(spec.above){
    spec.rotation=swing(spec.above.rotation,rest,axis);
    continue
   }
   const prior=swing(spec.rotation||rot,rest,axis);
   // If the mouse axis runs along a limb, the endpoints alone cannot
   // describe the twist. Drive the upper frame and keep the hinge intact.
   const aim=grip?.rotation,driven=aim?.reference?.upper===spec;
   const basis=driven?aim.reference.rotation.map(v=>applyR(aim.frame,v)):
    (a===L.h||a===R.h?lowerBind.rotation:rot);
   const facing=dot(applyR(basis,rest),axis);
   const gain=clamp((facing+.96)/.48,0,1);
   if(!gain){spec.rotation=prior;continue}
   const ref=swing(basis,rest,axis);
   const u=unit(cross(rest,Math.abs(rest[0])<.8?axes[0]:axes[1]));
   const before=applyR(prior,u),after=applyR(ref,u);
   const twist=Math.atan2(dot(axis,cross(before,after)),dot(before,after));
   const angle=gain*clamp(twist*(1-Math.exp(-dt*10)),-dt*3.8,dt*3.8);
   const x=add(mul(before,Math.cos(angle)),mul(cross(axis,before),Math.sin(angle)));
   const src=frame(rest,u),dst=frame(axis,x);
   spec.rotation=axes.map(v=>applyR(dst,src.map(w=>dot(v,w))))
  }
 }
 const matrices=new Float32Array(bones.length*16);
 function skin(){
  lowerBind.rotation=hips();upperBind.rotation=torso();
  const row=(r,a,b)=>[...r[0],0,...r[1],0,...r[2],0,...sub(b,applyR(r,a)),1];
  const base=row(lowerBind.rotation,waist.r,waist.p);
  for(let spec of segments){
   let {a,b}=spec;
   spec.mat=row(spec.rotation,a.r,a.p)
  }
  active.forEach((v,i)=>matrices.set(v?v.mat:base,i*16));
  for(const {tip,parent,b,c} of limits){
   if(!tip.rollBones||!tip.twist)continue;
   const axis=unit(sub(c.p,b.p));
   for(const [index,id] of tip.rollBones.entries()){
    if(id<0)continue;
    const roll=tip.twist*.88*(index+1)/4;
    const R=parent.rotation.map(v=>pose.rotate(v,axis,roll));
    matrices.set(row(R,b.r,b.p),id*16)
   }
  }
  for(const part of hands.visible){
   const matrix=row(part.rot,part.a,part.p);
   matrices.set(matrix,part.id*16);
   if(part.followers)for(const id of part.followers)matrices.set(matrix,id*16)
  }
  return matrices
 }
 const goal={softness:.8},motion={},partGoals={},parts={};
 function configureParts(values){
  for(const name of ['头颈','躯干','左臂','右臂','左腿','右腿','左手掌','右手掌','左手指','右手指']){
   const src=values?.[name];
   if(!src){partGoals[name]=null;parts[name]=null;continue}
   const dest={};
   for(const key of ['range','friction','stiffness']){
    if(Number.isFinite(src[key]))dest[key]=clamp(src[key],key==='range'?10:0,100)/100
   }
   partGoals[name]=dest;
   if(!parts[name])parts[name]={...motion}
  }
 }
 function jointProfile(name){return parts[name]??motion}

 function tune(values){
  for(const id of ['stiffness','friction','range','softness']){
   const val=values[id];
   if(Number.isFinite(val))goal[id]=clamp(val,id==='range'?10:0,100)/100
  }

 }
 const pose=poseControls(a=>{
  if(a===top)return [top,n];
  if(a===n||a===chest)return upperGroup;
  if(a===pelvis||a===waist)return lowerGroup;
  for(const t of limits){
   if(a===t.a)return [a,t.b];
   if(a===t.b)return [a,t.c];
   if(a===t.c||a===t.d)return [t.c,t.d]
  }
  for(const {nodes} of chains){
   const i=nodes.indexOf(a);
   if(i>0)return [a,nodes[i+1]||nodes[i-1]].filter(q=>q.w)
  }
  return [a]
 },a=>{
  if(a===top&&!statue)return {head:applyR(cranium.rotation,neckForward),axis:unit(sub(top.p,n.p))};
  const limb=limits.find(t=>a===t.a||a===t.b||a===t.c||a===t.d);
  if(limb)return {upper:limb.upper,rotation:limb.upper.rotation}
 });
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
 let grip=null;
 tune(jointPresets.natural);
 function wake(){grip=null}
 // Ground-supported pose servo. Track the current stance, never a world-space spawn point.
 const action={clip:null,fade:0,gaze:true,response:true,viewer:null,focus:null,attention:0,
  yaw:0,pitch:0,headKey:0,weights:[0,0,0,0],petTime:0,bow:0,petting:false,touch(point,pet=false){
   if(!drive.enabled||!action.response||!point)return;
   if(pet)action.petting=true;
   if(action.attention<.35){
    action.flare=.24;action.touchSide=dot(sub(point,chest.p),torso()[0])>=0?1:-1
   }
   action.focus=point.slice();action.attention=.95
  }};
 function look(dt,grab,carry,eye){
  const a=action;
  if(grab&&!grab.arms)a.touch(grab.a.p);
  a.attention=Math.max(0,a.attention-dt);
  const contact=a.attention>0&&a.response;
  if(a.flare>0){
   a.flare=Math.max(0,a.flare-dt);
   if(contact&&!carry&&!grab&&!pose.fixed.size&&drive.phase==='stand'){
    const shoulder=a.touchSide>0?L.a:R.a;
    const nearHead=len(sub(a.focus,top.p))<top.radius*1.5;
    const amount=Math.sin(Math.PI*a.flare/.24)*dt*dt;
    if(nearHead)top.old[1]+=amount*1.85;
    else if(len(sub(a.focus,shoulder.p))<.43)shoulder.old[1]-=amount*4.8
   }
  }
  // A sustained head contact invites a nod. Consume the contact each tick
  // so releasing, switching actors or taking a grip cannot latch the gesture.
  const free=a.response&&!grab&&!pose.fixed.has(top)&&!pose.fixed.has(n)&&
   (carry?!carry.lowering:drive.phase==='stand'||drive.phase==='recover');
  a.petTime=free&&a.petting?Math.min(.72,a.petTime+dt):0;
  a.petting=false;
  const u=clamp((a.petTime-.14)/.58,0,1);
  a.bow=free?a.bow+(u*u*(3-2*u)-a.bow)*(1-Math.exp(-dt*(u?10:5))):0;
  if(a.bow<.0001&&!u)a.bow=0;
  const viewer=eye||a.viewer;
  const target=a.bow?(a.gaze||a.petTime?viewer:null):contact?a.focus:a.gaze?viewer:null;
  let yaw=0,pitch=0;
  if(target&&drive.enabled&&!pose.fixed.has(top)&&grab?.a!==top){
   const base=torso(),delta=sub(target,top.p);
   const x=dot(delta,base[0]),y=dot(delta,base[1]),z=dot(delta,base[2]);
   const distance=Math.hypot(x,z);
   const weight=contact?clamp(a.attention*4,0,1):1;
   if(distance>.025&&(contact||z>-.25*distance)){
    yaw=clamp(Math.atan2(x,Math.max(.06,z)),-1.08,1.08)*weight;
    pitch=clamp(Math.atan2(y,distance),-.59,.48)*weight
   }
  }
  if(a.bow){
   pitch+=(-.52-pitch)*a.bow;
   if(viewer&&!carry){
    const delta=sub(viewer,chest.p);delta[1]=0;
    const toward=mul(delta,1/Math.max(.45,len(delta)));
    const impulse=mul(toward,dt*dt*a.bow*3.5);
    for(const q of [chest,L.a,R.a])if(q.inv)q.old=sub(q.old,impulse)
   }
  }
  const gain=1-Math.exp(-dt*6);
  a.yaw+=(yaw*.65-a.yaw)*gain;a.pitch+=(pitch*.53-a.pitch)*gain;
  if(drive.enabled&&target&&grab?.a!==top&&!pose.fixed.has(top)&&Math.abs(a.pitch)>.005){
   const forward=torso()[2];
   const v=dot(sub(sub(top.p,top.old),sub(n.p,n.old)),forward)/dt;
   const push=clamp(-a.pitch*neckLength*96-6*v,-5,5)*dt*dt;
   top.old=sub(top.old,mul(forward,push))
  }
 }
 // A settled side roll frees the upper arm. Keep each gesture local to
 // this carry session, and let direct manipulation take priority.
 function sideRest(dt,g,carry,busy){
  if(!carry?.lying)return;
  const v=carry.view;
  if(!drive.enabled||busy||pose.fixed.size||carry.lowering||!carry.tilt||
     !v||v.turn*carry.tilt<1.36||Math.abs(v.rollSpeed)>.16){
   carry.restMotion=null;carry.idlePose=null;return
  }
  // Independent, non-periodic shifts. The supports follow the movement
  // instead of fighting a new pose with forces on top of the old one.
  if(!carry.idlePose||carry.idlePose.tilt!==carry.tilt){
   carry.idlePose={tilt:carry.tilt,head:{t:-.45},body:{t:-1.65},leg:{t:-2.65}}
  }
  const idle=carry.idlePose;
  function drift(track,duration,pause){
   track.t+=dt;
   if(track.t<0)return 0;
   if(!track.span){
    track.span=duration*(.8+Math.random()*.55);
    track.amount=(Math.random()<.5?-1:1)*(.56+.44*Math.random())
   }
   if(track.t>=track.span){
    track.span=0;track.t=-pause*(.45+Math.random());return 0
   }
   const wave=Math.sin(Math.PI*track.t/track.span);
   return track.amount*wave*wave
  }
  const head=drift(idle.head,2.4,2.2);
  idle.nod=action.attention>0||action.bow?0:head;
  idle.shift=drift(idle.body,3.6,3.1);
  const curl=drift(idle.leg,3.2,3.6);
  idle.curl=Math.abs(curl);
  if(!idle.legIndexSet||!curl){
   idle.upper=L.h.p[1]>R.h.p[1]?0:1;idle.legIndexSet=true
  }
  idle.both=curl<0;
  if(idle.nod){
   action.headKey+=idle.nod*.43;
   top.old=add(top.old,mul(v.forward,dt*dt*idle.nod*4))
  }
  if(idle.curl){
   const leg=sides[idle.upper];
   leg.k.old=add(leg.k.old,mul(v.forward,dt*dt*idle.curl*6));
   leg.f.old=sub(leg.f.old,mul(v.up,dt*dt*idle.curl*4))
  }
  let m=carry.restMotion;
  if(!m||m.tilt!==carry.tilt||(m.wrap&&carry.allowWrap!==true)){
   m=carry.restMotion={tilt:carry.tilt,time:-1.1-Math.random()*1.9,duration:0}
  }
  m.time+=dt;
  if(m.time<0)return;
  if(!m.duration){
   m.arm=L.a.p[1]>R.a.p[1]?0:1;
   m.wrap=carry.allowWrap===true&&Math.random()<.45;
   m.duration=(m.wrap?3.5:1.9)+Math.random()*1.4;
   if(!m.wrap&&Math.random()<.3)m.arm=1-m.arm;
   m.offset=(Math.random()-.5)*.24;
   m.slide=(Math.random()-.4)*.14;
   const arm=sides[m.arm];
   m.start=[arm.e.p.slice(),arm.w.p.slice(),arm.palm.p.slice()]
  }
  if(m.time>=m.duration){
   carry.restMotion={tilt:carry.tilt,time:-2.4-Math.random()*4,duration:0};return
  }
  const arm=sides[m.arm],t=m.time/m.duration;
  const u=clamp(Math.min(t/.35,(1-t)/.4),0,1),k=u*u*(3-2*u);
  const along=v.up,near=mul(v.forward,-1);
  const high=v.right[1]>0?v.right:mul(v.right,-1);
  const reach=len(sub(arm.a.r,arm.e.r))+len(sub(arm.e.r,arm.w.r))+len(sub(arm.w.r,arm.palm.r));
  const center=add(v.eye,mul(along,-.36+m.offset));
  const lean=add(mul(near,m.wrap?2.1:.95),mul(along,m.offset*21));
  arm.a.old=sub(arm.a.old,mul(lean,dt*dt*k));
  for(let i=0;i<3;i++){
   const q=i===0?arm.e:i===1?arm.w:arm.palm;
   let aim;
   if(m.wrap){
    // Reach over the shoulder first, then settle the palm behind it.
    const height=(i===0 ? .24:i===1 ? .18:.13)+.06*Math.sin(Math.PI*Math.min(1,t/.45));
    aim=add(add(center,mul(high,height)),mul(near,i===0?-.15:i===1 ? .025:.10));
    if(!i)aim=sub(aim,mul(along,.09));
    // Lift clear of the torso before crossing from the floor.
    const arc=clamp(t/.42,0,1);
    const above=add(arm.a.p,mul(high,reach*(i ? .61:.33)));
    aim=mix(above,aim,arc*arc*(3-2*arc));
    const d=sub(aim,arm.a.p),max=reach*(i===0 ? .44:i===1 ? .79:.91);
    aim=add(arm.a.p,mul(d,Math.min(1,max/(len(d)||1))))
   }else{
    aim=add(m.start[i],add(mul(along,m.offset),add(mul(near,m.slide*(i+1)/3),mul(high,.035+.018*i))))
   }
   assist(q,aim,dt,(m.wrap?205:118)*k,23*k,32*k,g*k)
  }
 }
 // The authored clip is read-only. Forecast contacts on a separate skeleton.
 // Cache capsule ownership and exclude the same adjacent pairs as the solver.
 let paths=null,previewClip=null;
 function stopPreview(){
  if(!action.compat)return;
  action.compat=null;previewClip=null;
  for(const pair of contacts)pair[2]=0;
  if(project?.refreshPairs)project.refreshPairs()
 }
 function adjustMotion(dt,clip,plans,forecast,gain){
  if(!paths){
   const owners=new Map();
   for(let i=0;i<limits.length;i++){
    const l=limits[i];owners.set(l.b,i);owners.set(l.c,i);owners.set(l.d,i)
   }
   paths=[];
   for(const pair of contacts){
    const i=owners.get(pair[0].b),j=owners.get(pair[1].b);
    if(i!==undefined||j!==undefined)paths.push({pair,i,j})
   }
  }
  let state=action.compat;
  if(!state||previewClip!==clip||Math.abs(state.time-clip.time)>.12){
   stopPreview();previewClip=clip;
   state=action.compat={time:clip.time,wait:0,peak:0,chains:limits.map(()=>({shift:[0,0,0],goal:[0,0,0],bend:0}))}
  }
  state.time=clip.time;state.wait-=dt;
  const mask=plans.map(p=>p&&p.gain>0?'1':'0').join('');
  if(state.wait<=0||state.mask!==mask){
   state.wait=1/30;state.mask=mask;state.peak=0;
   for(const c of state.chains){c.goal=[0,0,0];c.bend=0;c.score=0}
   for(const path of paths)path.next=0;
   function inspect(frame,weight){
    const points=new Map();
    for(let i=0;i<limits.length;i++){
     const p=frame[i],l=limits[i];
     if(!p||!p.gain)continue;
     points.set(l.b,p.joint);points.set(l.c,p.end);points.set(l.d,p.tip)
    }
    for(const path of paths){
     const {pair,i,j}=path,A=pair[0],B=pair[1];
     const left=plans[i]?.gain||0,right=plans[j]?.gain||0;
     if(!left&&!right)continue;
     const hit=closest(A,B,false,points);
     if(!hit)continue;
     const tolerance=Math.min(.012,(A.r+B.r)*.068);
     path.next=Math.max(path.next,Math.min(hit.depth,tolerance)*gain*weight*Math.max(left,right)*.4);
     const excess=hit.depth-tolerance;
     if(excess<=0)continue;
     // Retain the entry side on a deep crossing, even past the centre line.
     const live=sub(mix(A.a.p,A.b.p,hit.u),mix(B.a.p,B.b.p,hit.v));
     const normal=unit(mix(hit.delta,live,clamp(excess/(A.r+B.r)*1.65,.08,.92)));
     const depth=Math.min(.155,excess)*weight*(left&&right ? .5:1);
     function share(index,sign,cap){
      const c=state.chains[index],l=limits[index];
      if(depth<=c.score)return;
      // Preserve foot support. The arm can yield more than a loaded leg.
      c.score=depth;c.goal=mul(normal,depth*sign*(l.isLeg ? 0.3:0.70));
      c.bend=cap.a===l.a?1:cap.a===l.b ? .68:.46;
      state.peak=Math.max(state.peak,depth)
     }
     if(left)share(i,1,A);
     if(right)share(j,-1,B)
    }
   }
   inspect(plans,1);
   if(clip.playing&&clip.time<clip.duration){
    inspect(forecast(.055),.82);inspect(forecast(.115),.52)
   }
  }
  // Ramp only the affected self-contact margins. Never touch world contacts.
  let changed=false;
  for(const path of paths){
   const pair=path.pair,old=pair[2]||0;
   if(!old&&!path.next)continue;
   const next=old+clamp(path.next-old,-dt*.19,dt*.25);
   if(next!==old){pair[2]=next;changed=true}
  }
  if(changed){if(project?.refreshPairs)project.refreshPairs()}
  for(let i=0;i<limits.length;i++){
   const c=state.chains[i],p=plans[i],l=limits[i];
   if(!p||!p.gain){c.shift=[0,0,0];continue}
   const factor=1-Math.exp(-dt*(len(c.goal)>len(c.shift)?19:8));
   const step=sub(c.goal,c.shift);
   c.shift=add(c.shift,mul(step,Math.min(factor,1.25*dt/(len(step)||1))));
   c.share=(c.share||0)+((c.bend||c.share||0)-(c.share||0))*factor;
   const distance=len(c.shift);
   if(distance<.0001)continue;
   // Shift proximal and distal targets together and bound their reach.
   const bias=mul(c.shift,c.share);
   const delta=sub(add(p.joint,bias),l.a.p);
   const joint=add(l.a.p,mul(delta,Math.min(1,l.l1/(len(delta)||1))));
   const fore=sub(add(p.end,c.shift),joint);
   const end=add(joint,mul(fore,Math.min(1,l.l2/(len(fore)||1))));
   const alpha=clamp(distance/.028,0,1);
   p.joint=mix(p.joint,joint,alpha);
   p.tip=add(p.tip,mul(sub(end,p.end),alpha));
   p.end=mix(p.end,end,alpha);
   p.relief=1-Math.min(.57,distance*4.5);
   if(!l.isLeg&&l.a.inv)l.a.old=sub(l.a.old,mul(bias,dt*dt*gain*p.gain*42))
  }
 }
 function animation(dt,g,grab,carry){
  const a=action,clip=a.clip;
  a.headKey=0;
  if(clip&&(carry||drive.rise||drive.phase==='fallen'||drive.phase==='seat'))clip.rebase=true;
  if(!clip||!drive.enabled||carry||drive.rise||!['stand','step','follow','recover','air'].includes(drive.phase)){
   a.fade=0;stopPreview();return
  }
  if(clip.playing&&clip.duration>0){
   clip.time+=dt;
   if(clip.time>=clip.duration){
    if(clip.loop)clip.time%=clip.duration;
    else{clip.time=clip.duration;clip.playing=false}
   }
  }
  // Keep the clock alive during short gaps in foot contact, but do not
  // steer an unsupported body toward a world-space root or planted IK foot.
  if(drive.phase==='air'){
   a.fade=Math.max(0,a.fade-dt*5);
   if(!a.fade)stopPreview();
   return
  }
  a.fade=Math.min(1,a.fade+dt*2.6);
  const w=clip.weight*a.fade;
  if(w<.001){stopPreview();return}
  const keys=clip.sample(clip.time);a.fingers=keys;
  function rotate(R,key){
   if(!key)return R;
   const q=key.q;
   return axes.map(v=>{
    const u=cross(q,v);
    return applyR(R,add(v,mul(add(mul(u,q[3]),cross(q,u)),2)))
   })
  }
  const hit=q=>q===grab?.a||q===grab?.pair?.a;
  function motor(q,p,gain){

   if(hit(q)||!q.inv||gain<.001)return;
   const weight=gain*w;
   assist(q,p,dt,295*weight,19*weight,39*weight,g*weight)
  }
  function plan(keys,preview){
   const plans=limits.map(()=>null);
   const root=rotate(rotate(axes,keys['全ての親']),keys['センター']);
   const high=rotate(rotate(root,keys['上半身']),keys['上半身2']);
   const low=rotate(root,keys['下半身']);
   const face=rotate(rotate(high,keys['首']),keys['頭']);
   const scaleV=scale>.035&&scale<.22?scale:.09;
   const offset=mul(add(add(keys['全ての親']?.v||[0,0,0],keys['センター']?.v||[0,0,0]),keys['グルーブ']?.v||[0,0,0]),scaleV);
   const originNow=origin();
   if(clip.rebase){clip.anchor=sub(originNow,offset);clip.rebase=false}
   const rootError=sub(add(clip.anchor,offset),originNow);
   const center=add(originNow,rootError.map((x,i)=>clamp(x,i===1?-.24:-.23,i===1?.14:.23)));

   if(!preview&&(keys['頭']||keys['首']))a.headKey=w*Math.atan2(dot(face[2],high[0]),dot(face[2],high[2]));
   const spine=keys['上半身']||keys['上半身2']||keys['センター']||keys['全ての親']||keys['グルーブ'];
   if(!preview&&spine&&!hit(chest)){
    for(const q of [L.a,R.a,chest,n])motor(q,add(center,applyR(high,sub(q.r,hip))),.87)
   }
   if(!preview&&(spine||keys['頭']||keys['首'])&&!hit(n))motor(top,add(n.p,applyR(face,sub(top.r,n.r))),.7);
   for(let i=0;i<limits.length;i++){
    const l=limits[i],side=l.a===L.a||l.a===L.h?'左':'右';
    const {a:base,b,c,d,isLeg}=l;
    const upper=keys[side+(isLeg?'足':'腕')],lower=keys[side+(isLeg?'ひざ':'ひじ')];
    const tip=keys[side+(isLeg?'足首':'手首')],ik=isLeg?keys[side+'足IK']:null;
    const shoulder=!isLeg&&(keys[side+'肩']||keys[side+'肩P']);
    const busy=hit(base)||hit(b)||hit(c)||hit(d)||!base.inv||!b.inv||!c.inv||!d.inv;
    if(!preview)a.weights[i]=busy?0:Math.min(1,a.weights[i]+dt*2.8);
    const gain=a.weights[i];
    if(!gain)continue;
    if(!preview&&isLeg&&(spine||keys['下半身']))motor(base,add(center,applyR(low,sub(base.r,hip))),.7);
    if(!upper&&!lower&&!tip&&!ik&&!shoulder&&!(isLeg&&spine))continue;
    const first=rotate(isLeg?low:rotate(rotate(high,keys[side+'肩P']),keys[side+'肩']),upper);
    const second=rotate(isLeg?first:rotate(first,keys[side+'腕捩']),lower),last=rotate(isLeg?second:rotate(second,keys[side+'手捩']),tip);
    const joint=add(isLeg?add(center,applyR(low,sub(base.r,hip))):base.p,applyR(first,sub(b.r,base.r)));
    const end=ik?add(add(clip.anchor,sub(c.r,hip)),mul(ik.v,scaleV)):add(joint,applyR(second,sub(c.r,b.r)));
    plans[i]={joint,end,tip:add(end,applyR(ik?rotate(root,ik):last,sub(d.r,c.r))),gain,ik:!!ik,relief:1}
   }
   return plans
  }
  const plans=plan(keys,false);
  adjustMotion(dt,clip,plans,lead=>plan(clip.sample(Math.min(clip.duration,clip.time+lead)),true),w);
  for(let i=0;i<plans.length;i++){
   const p=plans[i];if(!p)continue;
   const {b,c,d}=limits[i],gain=p.gain*p.relief;
   motor(b,p.joint,gain*(p.ik ? .48:1));motor(c,p.end,gain);motor(d,p.tip,gain*.86)
  }
 }
 const drive={enabled:false,strength:1,phase:'off',gain:0,arms:0,idle:0,plan:null,time:0,cool:0,rise:null,clock:0,autoRise:true};
 const stance=mid(L.f.r,R.f.r),baseAxis=sub(L.f.r,R.f.r);
 const motors=[...lowerGroup,...upper,top,L.k,R.k,L.toe,R.toe];
 const soles=[L.f,R.f,L.toe,R.toe];
 // Apply bounded acceleration before Verlet integration. Contacts and joint
 // constraints still own the final pose, including when the reach is blocked.
 function assist(a,target,dt,k,damping,cap,g){
  for(let i=0;i<3;i++){
   const v=(a.p[i]-a.old[i])/dt;
   const force=k*(target[i]-a.p[i])-damping*v+(i===1?g:0);
   a.old[i]-=clamp(force,-cap,cap)*dt*dt
  }
 }
 function protect(dt,g,center){
  const travel=sub(chest.p,center);
  travel[1]=0;
  const dir=unit(travel);
  for(const side of sides){
   const shoulder=side.a.p;
   const reach=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r));
   const palm=add(shoulder,mul(dir,reach*.72));
   palm[1]=side.palm.radius;
   assist(side.palm,palm,dt,540,26,85,g);
   assist(side.w,add(palm,[0,.083,0]),dt,395,22,68,g)
  }
 }
 // In POV, approximate an offered forearm below the player's shoulder.
 // Let one palm take the support while the other remains available to brace.
 function offeredArm(side,eye){
  if(!eye||eye[1]<.6||eye[1]>1.97)return null;
  const delta=sub(side.a.p,eye);delta[1]=0;
  const distance=len(delta);
  if(distance>.98)return null;
  const reach=len(sub(side.e.r,side.a.r))+len(sub(side.w.r,side.e.r))+len(sub(side.palm.r,side.w.r));
  const target=add(eye,mul(delta,Math.min(.37/(distance||1),.75)));
  target[1]=clamp(side.a.p[1]+.10,Math.max(.35,eye[1]-.99),eye[1]-.24);
  if(len(sub(side.a.p,target))>reach*1.08)return null;
  return target
 }
 function trySupport(eye){
  if(!eye||drive.triedHelp)return null;
  drive.triedHelp=true;
  let best=null,cost=Infinity;
  for(let i=0;i<2;i++){
   const side=sides[i],target=offeredArm(side,eye);
   if(!target)continue;
   const distance=len(sub(target,side.palm.p))+len(sub(target,side.a.p));
   if(distance<cost){
    cost=distance;
    best={index:i,target,grasp:false}
   }
  }
  return best&&Math.random()<.5?best:null
 }
 function getUp(dt,g,eye){
  const plan=drive.rise;
  if(!drive.autoRise||!body.some(a=>a.p[1]<=a.floor+.045)){
   drive.rise=null;drive.clock=0;drive.phase='free';return
  }
  // Establish a palm contact before loading the torso. The targets are
  // stored in world space so a planted hand does not chase the shoulder.
  const c=Math.cos(plan.angle),s=Math.sin(plan.angle);
  const palms=[L.palm,R.palm];
  const touching=palms.some(a=>a.p[1]<=a.floor+.012);
  const standing=soles.some(a=>a.p[1]<=a.floor+.025);
  const brace=plan.plants;
  if(!plan.ready){
   drive.phase='plant';
   // A folded arm can be trapped under the shoulder. Transfer weight
   // through a planted elbow until the palm can reach the floor.
   const elbowSupport=!touching&&plan.wait>.32&&sides.some(side=>side.e.p[1]<=side.e.floor+.012);
   const contact=touching||elbowSupport?plan.contact+dt:0;
   const ready=contact>=.09&&plan.wait>=.21;
   const plants=ready?palms.map((a,i)=>a.p[1]<=a.floor+.018?[a.p[0],a.floor-.065,a.p[2]]:brace[i]):brace;
   drive.rise={...plan,plants,contact,ready,wait:plan.wait+dt,help:ready&&touching?trySupport(eye):null};
   for(let j=0;j<2;j++){
    const a=palms[j];
    assist(a,brace[j],dt,510,37,35,g)
   }
   if(plan.wait>1.35){drive.phase='fallen';drive.rise=null;drive.clock=0}
   return
  }
  const t=drive.clock;
  const advance=touching||standing||sides.some(side=>side.e.p[1]<=side.e.floor+.018)||t>1.05;
  drive.clock+=dt*(advance?1:.65);
  const smooth=v=>{const u=clamp(v,0,1);return u*u*(3-2*u)};
  let helper=null,target=null,supportBlend=0;
  if(plan.help){
   const side=sides[plan.help.index],next=offeredArm(side,eye);
   if(next&&t<2.36&&len(sub(next,plan.help.target))<.3){
    helper=side;
    target=mix(plan.help.target,next,1-Math.exp(-dt*14));
    const distance=len(sub(target,side.palm.p));
    const grasp=distance<(plan.help.grasp ? .24 : .14);
    supportBlend=smooth(t/.46)*(1-smooth((t-1.77)/.59));
    if(grasp){
     // Share the upward supportBlend only after the hand reaches the support.
     const axis=unit(sub(target,side.a.p));
     const pull=add(mul(axis,3.8),[0,3.2,0]);
     side.a.old=sub(side.a.old,mul(pull,dt*dt*supportBlend))
    }
    drive.rise={...plan,help:{index:plan.help.index,target,grasp}}
   }else drive.rise={...plan,help:null}
  }
  const seated=plan.seated;
  const tuck=smooth((t-.28)/.92);
  const lift=smooth((t-.89)/1.83);
  const straight=seated?smooth((t-1.40)/1.42):smooth((t-1.26)/1.18);
  const blend=smooth(t/1.25);
  const handsUp=smooth((t-1.03)/1.10);
  const settle=smooth((t-(seated?2.69:2.36))/.49);
  const fold=1-straight;
  // Ground friction may leave the feet ahead of the planned stance.
  // Shift the upper body over the actual feet before straightening.
  const support=mid(L.f.p,R.f.p);
  const transfer=seated?smooth((t-.76)/1.47):0;
  drive.phase=helper&&supportBlend>.08?(drive.rise.help.grasp?'assisted':'reachPlayer'):t<.62?'support':t<1.26?'gather':'rising';
  const power=clamp(drive.strength,.6,1.3)*clamp(t/.38,.05,1);
  const height=hip[1]-stance[1];
  for(let index=0;index<body.length;index++){
   const a=body[index],r=sub(a.r,stance);
   let y=r[1]+plan.floor,z=r[2],x=r[0];
   if(soles.includes(a)){
    y=a.radius-.018;
    if(seated)y+=.13*Math.sin(Math.PI*tuck)
   }else if(a===L.k||a===R.k){
    if(seated){
     y-=height*.08*fold;z+=height*.32*fold
    }else{y-=height*.21*fold;z+=height*.32*Math.sqrt(fold)}
   }else if(a===L.e||a===R.e||a===L.w||a===R.w||a===L.palm||a===R.palm){
    const side=a===L.e||a===L.w||a===L.palm?L:R;
    x=(side.a.r[0]-stance[0])*1.34;
    const elbow=a===side.e;
    y=plan.floor+height*((elbow?.62:.06)*(1-handsUp)+(elbow?1.14:.81)*handsUp);
    z=height*(elbow?.42:.64)*(1-handsUp)+.08
   }else{
    const above=r[1]-height;
    if(seated){
     y-=height*.88*(1-lift)+above*.23*fold;
     z+=above*.59*fold-height*.30*(1-lift)
    }else{
    y-=(height*.55+above*.32)*fold;
    z+=(above*.72-height*.12)*fold}
   }
   const goal=mix(plan.start[index],[plan.x+c*x-s*z,y,plan.z+s*x+c*z],seated&&soles.includes(a)?tuck:blend);
   if(seated){
    goal[0]+=(support[0]-plan.x)*transfer;
    goal[2]+=(support[2]-plan.z)*transfer
   }
   if(palms.includes(a)){
    const anchor=brace[a===L.palm?0:1];
    const normal=mix(anchor,goal,handsUp);
    assist(a,helper?.palm===a?mix(normal,target,supportBlend):normal,dt,820-600*handsUp+360*(helper?.palm===a?supportBlend:0),45-23*handsUp,60*(1-settle),g)
   }else if(a===L.w||a===R.w){
    const hand=a===L.w?L.palm:R.palm;
    if(helper?.w===a){
     const wrist=add(target,mul(unit(sub(helper.a.p,target)),len(sub(helper.palm.r,helper.w.r))));
     assist(a,mix(goal,wrist,supportBlend),dt,320*power,29,42*(1-settle),g*.78);
     continue
    }
    const support=add(brace[a===L.w?0:1],[0,.13,0]);
    const load=clamp((hand.p[1]-hand.floor-.04)*4,0,1)*(1-handsUp);
    assist(a,mix(goal,support,load),dt,(230+310*load)*power,27,38*(1-settle),g*.78)
   }else if(soles.includes(a)){
    const load=power*(seated?.52+.48*smooth((t-.62)/.86):1);
    assist(a,goal,dt,420*load,32*Math.sqrt(load),38*load,0)
   }
   else{
    const gain=power*(motors.includes(a)?1-.22*settle:1-settle);
    assist(a,goal,dt,230*gain,22*Math.sqrt(gain),32*gain,g*.78)
   }
  }
  if(t>(seated?3.18:2.85)){
   drive.rise=null;drive.clock=0;drive.cool=.65;
   drive.phase='recover';drive.gain=.85
  }
 }
 // Swing only free arms. Read predicted drift in the stance frame so
 // front/back counter-swing and lateral reach follow the actor's heading.
 function balanceArms(dt,g,drag,c,s,dx,dz,h){
  const plan=drive.plan;
  const sideLoad=(c*dx+s*dz)/h,frontLoad=(c*dz-s*dx)/h;
  const demand=clamp((Math.hypot(sideLoad,frontLoad)-.062)*5,0,1);
  const effort=Math.max(demand,plan?(plan.follow ? .52:.87):0);
  drive.arms=effort+(drive.arms-effort)*Math.exp(-dt*(effort>drive.arms?14:4));
  if(drive.arms<.025)return;
  const amount=drive.arms*drive.gain;
  const stride=plan?clamp((c*plan.delta[2]-s*plan.delta[0])/.24,-1,1):0;
  const swing=stride*(plan?.left?1:-1)*Math.sin(Math.min(1,drive.time/(plan?.follow ? .36:.73))*Math.PI*(plan?.follow?1:2));
  for(const side of sides){
   const held=q=>q===side.a||q===side.e||q===side.w||q===side.palm;
   if(held(drag?.a)||held(drag?.pair?.a))continue;
   const sign=side===L?1:-1;
   const out=sign*(.22+amount*(.48+clamp(-sign*sideLoad,-.15,.24)));
   const forward=clamp(-frontLoad*2.5-.44*sign*swing,-.72,.72);
   const down=-Math.sqrt(Math.max(.045,1-out*out-forward*forward));
   const axis=unit([c*out-s*forward,down,s*out+c*forward]);
   const upper=len(sub(side.e.r,side.a.r)),fore=len(sub(side.w.r,side.e.r));
   for(const q of [side.e,side.w]){
    const target=add(side.a.p,mul(axis,q===side.e?upper:upper+fore*.92));
    if(q===side.w){target[0]-=.075*s;target[2]+=.075*c}
    const v=sub(sub(q.p,q.old),sub(side.a.p,side.a.old));
    for(let i=0;i<3;i++){
     const accel=amount*clamp((target[i]-q.p[i])*148-15*v[i]/dt+(i===1?g:0),-28,28);
     q.old[i]-=accel*dt*dt;
     side.a.old[i]+=accel*dt*dt*side.a.w/q.w
    }
   }
  }
 }
 // Query only static support surfaces. Contacts with other actors remain
 // ordinary collisions, never anchors for a hand or a seated pose.
 function useSupport(query,dt,g,drag){
  if(!query||!drive.enabled||pose.fixed.size||g<=0||drive.rise)return false;
  const hips=mid(L.h.p,R.h.p);
  const sitHeight=hip[1]-stance[1];
  if(!drag&&hips[1]<sitHeight*.94&&chest.p[1]>hips[1]+.18){
   const seat=query(add(hips,[0,.03,0]),.21);
   if(seat&&seat[1]>.24&&hips[1]-seat[1]>.035&&hips[1]-seat[1]<.17&&
      Math.hypot(hips[0]-seat[0],hips[2]-seat[2])<.04){
    if(drive.phase!=='seat'||!drive.seat)drive.seat=hips.slice();
    const anchor=drive.seat;
    const axis=sub(L.h.p,R.h.p);
    const angle=Math.atan2(axis[2],axis[0])-Math.atan2(baseAxis[2],baseAxis[0]);
    const c=Math.cos(angle),s=Math.sin(angle);
    for(const a of motors){
     if(soles.includes(a))continue;
     const r=sub(a.r,hip);
     const knee=a===L.k||a===R.k;
     const z=knee?sitHeight*.46:r[2]+.045*r[1];
     const y=knee?-.025:r[1];
     assist(a,[anchor[0]+c*r[0]-s*z,seat[1]+.117+y,anchor[2]+s*r[0]+c*z],dt,135,17,18,g*.76)
    }
    drive.gain=0;drive.phase='seat';drive.plan=null;drive.clock=0;drive.arms=0;
    return true
   }
  }
  if(drive.phase==='seat'){drive.phase='free';drive.gain=0}
  return false
 }
 function braceNearby(query,dt,g,drag){
  if(!query||drive.arms<.15||drive.phase==='fallen'||drive.phase==='free')return;
  for(const side of sides){
   const busy=q=>q===side.a||q===side.e||q===side.w||q===side.palm;
   if(busy(drag?.a)||busy(drag?.pair?.a))continue;
   const palm=side.palm;
   const point=query(palm.p,.34);
   if(!point||point[1]<.26)continue;
   const gap=sub(palm.p,point),d=len(gap);
   if(d<.001)continue;
   const target=add(point,mul(gap,palm.radius/d));
   const reach=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r))+len(sub(side.w.r,palm.r));
   if(len(sub(target,side.a.p))>reach*1.05)continue;
   const k=clamp(drive.arms*2,0,1);
   assist(palm,target,dt,410*k,28*k,34*k,g*k);
   if(d<palm.radius+.035)assist(side.a,add(side.a.p,mul(gap,.08/d)),dt,95*k,7*k,12*k,0)
  }
 }
 // Limit only motor work. Measure relative tangential acceleration before
 // gravity, contact and grip projection. Equal and opposite corrections
 // preserve translation, including the momentum of the player's pull.
 const motorNodes=new Map();
 function history(q){
  if(!motorNodes.has(q))motorNodes.set(q,[0,0,0]);
  return motorNodes.get(q)
 }
 const joints=[...limits.flatMap(l=>[[l.a,l.b,l.part,l.isLeg?26:7],[l.b,l.c,l.part,l.isLeg?21:4]]),
  [pelvis,waist,'躯干',16],[waist,chest,'躯干',18],[L.a,R.a,'躯干',25],[L.h,R.h,'躯干',21]]
  .map(([a,b,part,cap])=>({a,b,part,cap,va:history(a),vb:history(b)}));
 function limitMotors(dt){
  for(const {a,b,part,cap,va,vb} of joints){
   const x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const span=Math.hypot(x,y,z),inv=a.inv+b.inv;
   if(span<1e-5||!inv)continue;
   const dx=vb[0]-va[0],dy=vb[1]-va[1],dz=vb[2]-va[2];
   const scale=(x*dx+y*dy+z*dz)/(span*span);
   const sx=x*scale-dx,sy=y*scale-dy,sz=z*scale-dz;
   const speed=Math.hypot(sx,sy,sz)/(dt*span);
   const tx=dx-b.old[0]+a.old[0],ty=dy-b.old[1]+a.old[1],tz=dz-b.old[2]+a.old[2];
   const budget=cap*clamp(drive.strength,.2,1.4)*inv*dt*dt/span;
   if(speed<=6&&tx*tx+ty*ty+tz*tz<=budget*budget)continue;
   const along=(x*tx+y*ty+z*tz)/(span*span);
   const tangent=[tx-x*along,ty-y*along,tz-z*along];
   const drag=clamp(speed-6,0,10)*(1.4+jointProfile(part).friction);
   const request=sub(tangent,mul([sx,sy,sz],1-Math.exp(-dt*drag)));
   const applied=mul(request,Math.min(1,budget/(len(request)||1)));
   const trim=mul(sub(tangent,applied),1/inv);
   a.old=sub(a.old,mul(trim,a.inv));b.old=add(b.old,mul(trim,b.inv))
  }
 }
 function balance(dt,g,drag,carry,eye){
  // Estimate travel from the viewer, independent of pointer jitter, arm
  // length and hand count. The eye can update less often than physics.
  const viewer=drag?.arms&&!drag.turning&&drive.enabled&&!carry&&!pose.fixed.size&&g>0&&!action.clip?.playing&&(eye||drag.eye);
  const last=drive.walk;
  if(viewer){
   const k=1-Math.exp(-dt*14);
   const dx=last?viewer[0]-last.x:0,dz=last?viewer[2]-last.z:0;
   const scale=Math.min(1/dt,16/(Math.hypot(dx,dz)||1e-8));
   drive.walk={x:viewer[0],z:viewer[2],vx:(last?.vx||0)*(1-k)+dx*scale*k,vz:(last?.vz||0)*(1-k)+dz*scale*k}
  }else drive.walk=null;
  if(!drag&&!drive.plan||carry||!drive.enabled||pose.fixed.size||g<=0)drive.heading=null;
  if(!drag||drag.turning||carry||!drive.enabled||pose.fixed.size||g<=0)drive.lead=null;
  if(!drive.enabled||carry||pose.fixed.size||g<=0||drag){
   drive.rise=null;drive.clock=0
  }else if(drive.rise){
   getUp(dt,g,eye||drive.supportEye);return
  }
  if(!drive.enabled||carry||pose.fixed.size||g<=0){
   drive.phase=drive.enabled?'free':'off';drive.gain=0;drive.arms=0;drive.plan=null;return
  }
  const center=mid(L.f.p,R.f.p),axis=sub(L.f.p,R.f.p);
  // Keep a facing direction separate from the ankle axis: during a stride
  // the advancing foot is not a reliable measure of body orientation.
  const across=sub(L.a.p,R.a.p);
  const facing=Math.atan2(across[2],across[0])-Math.atan2(L.a.r[2]-R.a.r[2],L.a.r[0]-R.a.r[0]);
  const hand=drag&&!drag.turning&&sides.some(side=>drag.a===side.w||drag.a===side.palm);
  let angle=drive.plan?.angle??(Math.atan2(axis[2],axis[0])-Math.atan2(baseAxis[2],baseAxis[0]));
  const trunkLead=drag&&!drag.turning&&!drag.pair&&trunk.includes(drag.a)&&!action.clip?.playing;
  if(trunkLead){
   // Keep the support frame while side-stepping. The trailing ankle
   // must not become the next steering reference halfway through a pull.
   drive.heading=drive.heading??facing;drive.lead=null
  }else if(hand&&drag.target&&!action.clip?.playing){
   const at=drag.pair?.target?mid(drag.target,drag.pair.target):drag.target;
   const x=at[0]-center[0],z=at[2]-center[2];
   const reach=Math.hypot(x,z);
   // Only G offers a hand to the viewer. A pointer lead can cross the
   // camera axis, and a short lift inside the arm span is not a turn.
   const guided=viewer&&Math.hypot(viewer[0]-center[0],viewer[2]-center[2])>.2;
   const side=drag.a===L.w||drag.a===L.palm?L:R;
   const span=len(sub(side.a.r,side.e.r))+len(sub(side.e.r,side.w.r))+(drag.a===side.palm?len(sub(side.palm.r,side.w.r)):0);
   const id=side===L?1:-1;
   const prev=drive.lead?.id===id?drive.lead:null;
   const load=guided?1:clamp((reach/span-.66)/.48,0,1);
   const age=clamp((prev?.age||0)+dt*(load>.05?1:-2),0,.16);
   const weight=load*clamp((age-.045)/.09,0,1);
   let rate=prev?.rate||0;
   if(weight>0||Math.abs(rate)>.001){
    const lead=guided?viewer:at;
    const goal=Math.atan2(center[0]-lead[0],lead[2]-center[2]);
    const yaw=drive.heading??facing;
    let diff=Math.atan2(Math.sin(goal-yaw),Math.cos(goal-yaw));
    if(Math.abs(diff)>3.02)diff=Math.abs(diff)*(Math.abs(rate)>.2?Math.sign(rate):-id);
    const desired=weight*clamp(diff*4.8,-2.65,2.65);
    rate+=clamp(desired-rate,-dt*14,dt*14);
    drive.heading=yaw+rate*dt
   }
   drive.lead={id,rate,age}
  }else drive.lead=null;
  if(Number.isFinite(drive.heading)){
   angle=drive.heading;
   if(drive.plan)drive.plan.angle=angle;
   if(!hand&&!trunkLead&&!drive.plan)drive.heading=null
  }
  let c=Math.cos(angle),s=Math.sin(angle);
  const h=waist.r[1]-stance[1],rise=waist.p[1]-center[1];
  const mass=mix(waist.p,chest.p,.42);
  const neutral=sub(mix(waist.r,chest.r,.42),stance);
  const offsetX=mass[0]-center[0]-c*neutral[0]+s*neutral[2];
  const offsetZ=mass[2]-center[2]-s*neutral[0]-c*neutral[2];
  const lean=Math.hypot(offsetX,offsetZ);
  const limit=(drive.plan?.follow||trunkLead ? .44 : .32)*h+.05;
  const down=drive.phase==='fallen'||drive.phase==='brace';
  const supported=soles.some(a=>a.p[1]<=a.floor+.018);
  if(rise<h*(down?.87:.65)||lean>limit*(down?.48:1)||top.p[1]<waist.p[1]+.28){
   drive.gain=0;drive.arms=0;drive.plan=null;drive.heading=null;drive.lead=null;
   const hips=mid(L.h.p,R.h.p);
   if(!drag&&chest.p[1]>.28&&drive.clock<.72){
    drive.phase='brace';protect(dt,g,center)
   }else drive.phase='fallen';
   const near=body.some(a=>a.p[1]<=a.floor+.018);
   if(!drag&&near)drive.clock+=dt;
   if(drive.autoRise&&drive.clock>1.1&&near&&len(sub(chest.p,chest.old))<dt*.85){
    const across=sub(L.a.p,R.a.p);
    const yaw=Math.atan2(across[2],across[0])-Math.atan2(L.a.r[2]-R.a.r[2],L.a.r[0]-R.a.r[0]);
    const seated=dot(sub(center,hips),[-Math.sin(yaw),0,Math.cos(yaw)])>.27;
    const at=mix(hips,center,seated ? .54 : .26);
    const plants=sides.map(side=>{
     const palm=side.palm,shoulder=side.a.p;
     const out=side===L ? .10 : -.10;
     return [shoulder[0]+out*Math.cos(yaw),palm.floor-.055,shoulder[2]+out*Math.sin(yaw)]
    });
    drive.rise={seated,plants,contact:0,wait:0,ready:false,start:body.map(a=>a.p.slice()),x:at[0],z:at[2],angle:yaw,floor:Math.max(L.f.radius,R.f.radius)};
    drive.clock=0
   }
   return
  }
  drive.clock=0;
  if(!supported&&!(drive.walk&&drive.plan?.follow&&soles.some(a=>a.p[1]<a.floor+.055))){
   drive.phase='air';drive.gain=0;drive.arms=0;drive.plan=null;drive.heading=null;drive.lead=null;return
  }
  drive.triedHelp=false;
  drive.phase=lean>limit*.32?'recover':'stand';
  // Predict horizontal drift over the reaction interval. A short impulse
  // chooses a lead foot; the trailing foot then restores the stance width.
  const velocity=mul(sub(chest.p,chest.old),1/dt);
  const dx=offsetX+.14*velocity[0];
  const dz=offsetZ+.14*velocity[2];
  const reach=Math.hypot(dx,dz);
  const planted=(side)=>side.f.p[1]<=side.f.floor+.02||side.toe.p[1]<=side.toe.floor+.02;
  const blocked=drag&&(soles.includes(drag.a)||soles.includes(drag.pair?.a)||drag.a===L.k||drag.a===R.k||drag.pair?.a===L.k||drag.pair?.a===R.k);
  // Only load transmitted through an extended arm should move the stance.
  // A freely swinging wrist, a twist or a vertical lift is not a walking cue.
  let pullX=0,pullZ=0;
  if(drag&&!blocked&&!drag.turning){
   for(const grip of [drag,drag.pair]){
    if(!grip?.target||grip.a.soft)continue;
    const a=grip.a;
    const arm=limits.find(l=>!l.isLeg&&(l.b===a||l.c===a||l.d===a));
    const base=arm?arm.a:a;
    const r=sub(base.r,stance);
    const x=grip.target[0]-center[0]-c*r[0]+s*r[2];
    const z=grip.target[2]-center[2]-s*r[0]-c*r[2];
    const horizontal=Math.hypot(x,z);
    let slack=0;
    if(arm){
     const length=arm.l1+(a===arm.b?0:arm.l2)+(a===arm.d?len(sub(arm.d.r,arm.c.r)):0);
     const drop=grip.target[1]-base.p[1];
     slack=Math.sqrt(Math.max(0,length*length-drop*drop))*.91
    }
    if(horizontal>slack){
     pullX+=x*(1-slack/horizontal);pullZ+=z*(1-slack/horizontal)
    }
   }
  }
  const walk=drive.walk;
  const pace=walk?Math.hypot(walk.vx,walk.vz):0;
  if(walk){
   if(drag.pair){pullX*=.5;pullZ*=.5}
   const ahead=walk.vx*(walk.x-center[0])+walk.vz*(walk.z-center[2]);
   if(pace>.18&&ahead>.58*pace){
    const lead=Math.min(.155,.25/pace);
    pullX+=walk.vx*lead;pullZ+=walk.vz*lead
   }
  }
  const tension=Math.hypot(pullX,pullZ);
  const walking=walk&&pace>.2&&tension>.08*h;
  const follow=tension>(drive.plan?.follow ? .085 : trunkLead?.125:.155)*Math.max(.85,h)&&drag&&!blocked;
  if(blocked)drive.plan=null;
  const impulse=!drag&&reach>.185*Math.max(h,.92)&&reach<.55*h;
  if(!drive.plan&&!blocked&&drive.gain>=.95&&drive.cool<=0&&planted(L)&&planted(R)&&
     (follow||impulse)&&Math.hypot(velocity[0],velocity[2])<3.45){
   const size=follow?clamp(tension*1.7,.35*h,walking?.54*h:.46*h):clamp(reach*.94,.16*h,.32*h);
   const delta=follow?[size*pullX/tension,0,size*pullZ/tension]:[size*dx/reach,0,size*dz/reach];
   const trailing=walking&&Math.abs(pullX*c+pullZ*s)<.58*tension&&Math.abs(dot(axis,delta))>.09*h*size;
   drive.plan={delta,angle,y:center[1],follow:!!follow,left:trailing?dot(axis,delta)<0:dot(axis,delta)>=0,feet:soles.map(a=>a.p.slice())};
   drive.time=0
  }
  if(drive.cool>.36)center[1]=Math.min(center[1],(L.f.floor+R.f.floor)*.5);
  drive.cool=Math.max(0,drive.cool-dt);
  if(drive.plan){
   const plan=drive.plan;
   drive.time+=dt;
   // Advance only the swing foot. Keep the opposite contact in place
   // until weight has transferred, then measure the next step from it.
   const lateral=Math.abs(plan.delta[0]*c+plan.delta[2]*s)>.58*len(plan.delta);
   // Commit to a swing duration at lift-off. Recomputing it as tension
   // drops made a partially completed foot arc run backwards.
   if(!plan.duration)plan.duration=plan.follow?(walking?clamp(.39-.10*pace,.235,.34):lateral ? .245 : clamp(.475-.56*tension,.27,.38)):.73;
   const duration=plan.duration;
   // Stop the leading foot at its current horizontal progress on release
   // or reversal. Finish the landing arc and allow the trailing foot to close.
   if(plan.follow&&!plan.close&&plan.stop===undefined&&(!drag||pullX*plan.delta[0]+pullZ*plan.delta[2]<-.02*h)){
    plan.stop=clamp(drive.time/(duration*.86),.24,1)
   }
   drive.phase=plan.follow?'follow':'step';
   c=Math.cos(plan.angle);s=Math.sin(plan.angle);
   center[1]=plan.y;
   for(let j=0;j<4;j++){
    const a=soles[j],first=(j%2===0)===plan.left;
    const u=plan.follow?(first?clamp(drive.time/(duration*.86),0,1):0)
                       :clamp((drive.time-(first?0:.34))/.27,0,1);
    const progress=Math.min(u,plan.stop??1);
    const target=add(plan.feet[j],mul(plan.delta,progress*progress*(3-2*progress)));
    const arch=Math.sin(Math.PI*u);
    if(plan.follow)target[1]=a.floor+Math.min((walk?.16:.145)*h,.43*len(plan.delta))*arch-(walk?.018:0)*(1-arch);
    else target[1]+=.14*h*arch;
    if(j<2){
     // Flex the swinging knee forward in the pre-step body frame.
     const knee=j===0?L.k:R.k;
     knee.old[0]+=s*arch*dt*dt*32;
     knee.old[2]-=c*arch*dt*dt*32
    }
    const swing=walk&&first&&plan.follow;
    for(let i=0;i<3;i++){
     const v=(a.p[i]-a.old[i])/dt;
     const force=(swing?1850:1050)*(target[i]-a.p[i])-(swing?64:50)*v+(i===1&&u>0&&u<1?g:0);
     const cap=swing?98:50;
     a.old[i]-=clamp(force,-cap,cap)*dt*dt
    }
   }
   const landing=walk&&plan.follow&&!planted(plan.left?L:R)&&drive.time<duration+.075;
   if(drive.time>=duration&&!landing){
    drive.plan=null;drive.cool=plan.follow?.085:.36;
    if(plan.follow&&!plan.close){
     const sign=plan.left?1:-1;
     const offset=[c*baseAxis[0]-s*baseAxis[2],0,s*baseAxis[0]+c*baseAxis[2]];
     const gap=mul(sub(sub(L.f.p,R.f.p),offset),sign);
     const front=plan.left?L.f:R.f;
     const room=walk?((walk.x-front.p[0])*pullX+(walk.z-front.p[2])*pullZ)/Math.max(.001,tension):0;
     const forward=follow&&(!walk||(room>.68&&pace>.28)||room>1.05)&&Math.abs(pullX*c+pullZ*s)<.58*tension&&dot(gap,[pullX,0,pullZ])>0;
     const stride=walking?clamp(.25*pace+.14*(room-.7),.34*h,.54*h):clamp(.95*tension,.32*h,.43*h);
     const next=forward?add(gap,mul([pullX,0,pullZ],stride/tension)):gap;
     const distance=len(next);
     if(distance>Math.max(.095,.12*h)){
      const delta=mul(next,Math.min(1,(walking?.99:.75)*h/distance));
      drive.plan={delta,angle,y:plan.y,follow:true,close:!forward,left:!plan.left,feet:soles.map(a=>a.p.slice())};
      drive.time=0
     }
    }
   }
  }
  drive.gain=Math.min(1,drive.gain+dt*6);
  if(Number.isFinite(drive.heading)&&!drive.plan&&!trunkLead){
   for(const foot of [L.f,R.f]){
    const r=sub(foot.r,stance);
    const at=add(center,[c*r[0]-s*r[2],r[1],s*r[0]+c*r[2]]);
    assist(foot,at,dt,230,19,20,0)
   }
  }
  balanceArms(dt,g,drag,c,s,dx,dz,h);
  const resting=!drag&&drive.phase==='stand'&&drive.arms<.04;
  drive.idle=resting?(drive.idle||0)+dt:0;
  const easeIdle=clamp((drive.idle-.55)*1.5,0,1);
  const shift=.014*easeIdle*Math.sin(1.29*drive.idle);
  const breath=.009*easeIdle*Math.sin(1.71*drive.idle);
  const k=drive.strength*drive.gain,brake=18*Math.sqrt(k);
  const chestAngle=angle+clamp((drive.lead?.rate||0)*.085,-.21,.21);
  const uc=Math.cos(chestAngle),us=Math.sin(chestAngle);
  for(const a of motors){
   if(a===drag?.a||a===drag?.pair?.a)continue;
   if(walk&&drive.plan?.follow&&(a===L.toe||a===R.toe))continue;
   const high=upper.includes(a)||a===top;
   const ca=high?uc:c,sa=high?us:s;
   const r=sub(a.r,stance),goal=add(center,[ca*r[0]-sa*r[2],r[1],sa*r[0]+ca*r[2]]);
   if(easeIdle&&!soles.includes(a)&&a!==L.k&&a!==R.k){
    const depth=a===chest?breath:0;
    goal[0]+=c*shift-s*depth;goal[2]+=s*shift+c*depth;
    if(a===chest||a===n||a===top)goal[1]+=breath*.55
   }
   for(let i=0;i<3;i++){
    const v=(a.p[i]-a.old[i])/dt;
    const accel=clamp(185*k*(goal[i]-a.p[i])-brake*v+(i===1?.86*g*k:0),-32,32);
    a.old[i]-=accel*dt*dt
   }
  }
 }
 function reset(height=0,rootX=hip[0]){
  drive.lead=null;drive.walk=null;
  drive.heading=null;drive.gain=0;drive.arms=0;drive.phase="off";drive.plan=null;drive.cool=0;drive.time=0;drive.triedHelp=false;drive.idle=0;drive.rise=null;drive.clock=0;
  statue=false;wake();pose.thaw();
  turn=turnSpeed=0;
  Object.assign(motion,goal);
  for(const spec of segments){spec.rotation=axes;spec.twist=0;spec.toEye=null}
  // Spawn the whole rig before hands.reset derives finger poses from the wrists.
  const offset=[rootX-hip[0],height-y0+.004,0];
  for(let a of P){a.floor=a.radius;a.p=add(a.r,offset);a.old=a.p.slice()}
  for(const chain of chains)if(chain.kind==='尾巴')chain.nodes[0].slide=0;
  stopPreview();action.petting=false;action.bow=action.petTime=0;
  action.yaw=action.pitch=action.headKey=action.attention=action.fade=0;
  action.flare=0;action.weights=[0,0,0,0];
  if(action.clip){action.clip.rebase=false;action.clip.time=0;action.clip.anchor=origin().slice()}
  hands.reset()
 }
 reset();
 // Per-segment capsule collision. Adjacent segments share an anchor and
 // must be excluded or the solver would pry their joint apart.
 const capsules=[],contacts=[];
 function cap(a,b,r,group){
  capsules.push({a,b,r,group})
 }
 cap(top,top,top.radius,'head');
 cap(L.h,R.h,.112,'pelvis');cap(pelvis,waist,waist.radius,'pelvis');
 cap(L.a,R.a,.091,'thorax');cap(chest,chest,.16,'thorax');
 cap(chest,n,.09,'thorax');cap(waist,n,waist.radius,'thorax');
 cap(waist,chest,waist.radius,'thorax');
 for(const t of sides){
  // Taper the flank toward the neck so a hanging forearm can slide
  // past the ribs without losing contact with the waist and pelvis.
  cap(t.h,waist,.092,'pelvis');cap(waist,t.a,.077,'thorax');
  cap(t.a,t.e,.068,t.s+'臂');cap(t.e,t.w,.066,t.s+'臂');
  cap(t.w,t.palm,.077,t.s+'掌');cap(t.h,t.k,.09,t.s+'腿');
  cap(t.k,t.f,.087,t.s+'腿');cap(t.f,t.toe,.078,t.s+'脚')
 }
 function closest(A,B,rest=false,points=null,margin=0){
  const key=rest?'r':'p',p=points?.get(A.a)||A.a[key],q=points?.get(B.a)||B.a[key],v=points?.get(A.b)||A.b[key],w=points?.get(B.b)||B.b[key];
  const ax=v[0]-p[0],ay=v[1]-p[1],az=v[2]-p[2];
  const bx=w[0]-q[0],by=w[1]-q[1],bz=w[2]-q[2];
  const dx=p[0]-q[0],dy=p[1]-q[1],dz=p[2]-q[2];
  const aa=ax*ax+ay*ay+az*az,bb=bx*bx+by*by+bz*bz,ab=ax*bx+ay*by+az*bz;
  const ad=ax*dx+ay*dy+az*dz,bd=bx*dx+by*dy+bz*dz,den=aa*bb-ab*ab;
  let u=den>1e-10?clamp((ab*bd-bb*ad)/den,0,1):0;
  let v2=bb>1e-10?clamp((ab*u+bd)/bb,0,1):0;
  if(aa>1e-10)u=clamp((ab*v2-ad)/aa,0,1);
  const x=dx+ax*u-bx*v2,y=dy+ay*u-by*v2,z=dz+az*u-bz*v2;
  const d2=x*x+y*y+z*z,rad=A.r+B.r-margin;
  if(points)return d2<rad*rad?{depth:rad-Math.sqrt(d2),delta:[x,y,z],u,v:v2}:null;
  if(rest)return d2>rad*rad*.99;
  if(d2>=rad*rad||d2<1e-14)return;
  const d=Math.sqrt(d2);
  const a=A.a.inv*(1-u),b=A.b.inv*u,c=B.a.inv*(1-v2),e=B.b.inv*v2;
  // Let shallow contacts compress, then stiffen as overlap grows.
  const depth=rad-d;
  const lift=Math.min(.012,depth*(.18+.50*Math.min(1,depth/(rad*.07))));
  const effective=a*(1-u)+b*u+c*(1-v2)+e*v2;
  // A touch very near a fixed endpoint has almost no movable lever arm.
  if(effective<1e-8)return;
  const s=1/Math.max(effective,.12);
  // Friction is based on relative slip of the same material points
  // across a step, so translating the whole body creates no drag.
  function delta(i){
   return (1-u)*(p[i]-A.a.old[i])+u*(v[i]-A.b.old[i])
    -(1-v2)*(q[i]-B.a.old[i])-v2*(w[i]-B.b.old[i])
  }
  const dx0=delta(0),dy0=delta(1),dz0=delta(2);
  const along=(dx0*x+dy0*y+dz0*z)/d2;
  const tx=dx0-along*x,ty=dy0-along*y,tz=dz0-along*z;
  const friction=Math.min(.32,.38*lift/(Math.sqrt(tx*tx+ty*ty+tz*tz)||1));
  const X=x*lift/d-tx*friction,Y=y*lift/d-ty*friction,Z=z*lift/d-tz*friction;
  function shift(p,k){p[0]+=X*k;p[1]+=Y*k;p[2]+=Z*k}
  shift(p,s*a);shift(v,s*b);shift(q,-s*c);shift(w,-s*e)
 }
 for(let i=0;i<capsules.length;i++)for(let j=0;j<i;j++){
  const a=capsules[i],b=capsules[j];
  if(a.group==='thorax'&&b.group==='pelvis'||a.group==='pelvis'&&b.group==='thorax')continue;
  if(a.group===b.group||a.a===b.a||a.b===b.b||a.a===b.b||a.b===b.a)continue;
  if(closest(a,b,true))contacts.push([a,b])
 }
 function collide(){
  for(const pair of contacts)closest(pair[0],pair[1],false,null,pair[2]||0)
 }
 function solve({a,b,l,k,tensionOnly},collision=false){
  let x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2],r=x*x+y*y+z*z;
  if(!(a.inv+b.inv)||r<1e-12||collision&&r>=l*l||tensionOnly&&r<=l*l)return;
  let s=(1-l/Math.sqrt(r))*k/(a.inv+b.inv),u=a.inv*s,v=b.inv*s;
  a.p[0]+=x*u;a.p[1]+=y*u;a.p[2]+=z*u;
  b.p[0]-=x*v;b.p[1]-=y*v;b.p[2]-=z*v
 }

 // A distance across a joint bounds flexion without picking a new
 // bending plane when a limb is parallel to the torso's forward axis.
 const stops=[],springs=[];
 for(const {a,b,c,d,l1,l2,isLeg} of limits){
  stops.push({a,b:c,l:0,k:.72,l1,l2,angle:isLeg?2.36:2.48});
  springs.push({a,b:c,stop:stops.at(-1),l:(l1+l2)*(isLeg?.97:.91),k:isLeg?.002:.001});
  // Keep the tip's orientation weakly coupled to the upper segment.
  springs.push({a,b:d,l:len(sub(a.r,d.r))*.95,k:.0006});
 }
 // These cross-joint spans can change length. Structural bone links,
 // torso rigidity and collision radii remain independent of the sliders.
 const elastic=[...springs,...links.filter(l=>l.k<1&&!tails.includes(l.a)&&!tails.includes(l.b))];
 for(const l of elastic)l.restK=l.k;
 const dampers=[...elastic];
 // Axial velocity damping connects the halves without fixing their distances.
 for(const a of lower)for(const b of [L.a,R.a,chest])dampers.push({a,b});
 for(const t of sides){
  for(const [a,b] of [[t.e,chest],[t.k,chest],[t.w,t.h],[t.f,t.h],[t.palm,t.h],[t.toe,chest]])
   dampers.push({a,b})
 }
 for(const t of limits){
  for(const l of dampers){
   if(l.a===t.d||l.b===t.d)l.part=t.endPart;
   else if(l.a===t.b||l.b===t.b||l.a===t.c||l.b===t.c)l.part=t.part
  }
 }
 for(const l of dampers)if(!l.part)l.part=l.a===top||l.b===top?'头颈':'躯干';
 function updateJoints(dt){
  // Ease live edits, especially tightening an already bent joint.
  const rate=1-Math.exp(-dt*10);
  for(const id in goal)motion[id]+=clamp((goal[id]-motion[id])*rate,-dt*1.65,dt*1.65);
  for(const name in partGoals){
   if(!partGoals[name])continue;
   for(const key of ['range','friction','stiffness']){
    const target=partGoals[name][key]??motion[key];
    parts[name][key]+=clamp((target-parts[name][key])*rate,-dt*1.65,dt*1.65)
   }
  }
  for(const l of elastic){
   const springScale=.012+2.4*jointProfile(l.part).stiffness**2;
   l.k=l.restK*(l.restK>.01?Math.min(1.65,.18+springScale):springScale)
  }
  for(const [i,l] of stops.entries()){
   const {l1,l2,angle}=l,t=limits[i];
   t.range=jointProfile(t.part).range;t.tipRange=jointProfile(t.endPart).range;
   l.l=Math.sqrt(l1*l1+l2*l2+2*l1*l2*Math.cos(angle*t.range))
  }
  // Damp extension speed across the joint. Equal and opposite impulses
  // preserve the centre of mass and don't slow free fall.
  function damping(f){return 1-Math.exp(-dt*(1.2+29*f**2+20*Math.max(0,2*f-1)**2))}
  const globalGain=damping(motion.friction);
  for(const {a,b,stop,part} of dampers){
   const gain=parts[part]?damping(parts[part].friction):globalGain;
   const x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const r=x*x+y*y+z*z;
   if(r<1e-12||!(a.inv+b.inv))continue;
   const extension=r-x*(b.old[0]-a.old[0])-y*(b.old[1]-a.old[1])-z*(b.old[2]-a.old[2]);
   // Cushion only closing motion over the final part of the flexion arc.
   let brake=gain;
   if(stop&&extension<0){
    const proximity=clamp(1-(Math.sqrt(r)-stop.l)/(.1*(stop.l1+stop.l2)),0,1);
    brake+=(1-gain)*.42*proximity*proximity
   }
   const q=brake*extension/(r*(a.inv+b.inv));
   const u=q*a.inv,v=q*b.inv;
   a.old[0]-=u*x;a.old[1]-=u*y;a.old[2]-=u*z;
   b.old[0]+=v*x;b.old[1]+=v*y;b.old[2]+=v*z
  }
 }
 // The upper bone transports its local hinge axis. A knee folds toward
 // the back of the thigh, an elbow toward the front of the upper arm.
 function hinge(t){
  const {a,b,c,l1,l2,isLeg,upper,u,fold}=t;
  if(!a.inv&&!b.inv&&!c.inv)return;
  const x=unit(sub(b.p,a.p)),y=unit(sub(c.p,b.p));
  const f=applyR(swing(upper.rotation,u,x),fold),side=cross(x,f);
  const sin=dot(y,f),cos=clamp(dot(x,y),-1,1);
  const alpha=Math.atan2(sin,cos);
  const bound=(isLeg?2.36:2.48)*t.range;
  // Project lateral and flexion errors on their own angular gradients.
  // The hip/shoulder contribution changes sign when a limb bends past 90°.
  const lateral=dot(side,y),limit=isLeg?.045:.11;
  if(Math.abs(lateral)>limit){
   const ratio=cos*l2/l1;
   const k=.52/Math.max(.05,c.inv+a.inv*ratio*ratio+b.inv*(1+ratio)**2);
   const shift=mul(side,clamp((lateral-clamp(lateral,-limit,limit))*l2*k,-.008,.008));
   a.p=sub(a.p,mul(shift,a.inv*ratio));
   b.p=add(b.p,mul(shift,b.inv*(1+ratio)));
   c.p=sub(c.p,mul(shift,c.inv))
  }
  const excess=alpha-clamp(alpha,-.018,bound);
  if(!excess)return;
  const ga=mul(f,l2/l1),gc=unit(cross(side,y)),sum=add(ga,gc);
  const k=.52/Math.max(.05,a.inv*dot(ga,ga)+b.inv*dot(sum,sum)+c.inv);
  const correction=clamp(excess*l2*k,-.008,.008);
  a.p=sub(a.p,mul(ga,a.inv*correction));
  b.p=add(b.p,mul(sum,b.inv*correction));
  c.p=sub(c.p,mul(gc,c.inv*correction))
 }
 function ground(a,friction=.82){
  const floor=a.floor??a.radius;
  const depth=floor-a.p[1];
  if(depth<=0)return;
  a.p[1]=floor;
  // Only a rising support may lift the previous position. Lowering it
  // on an intermediate contact turns a later constraint into a bounce.
  if(a.old[1]<floor)a.old[1]=floor;
  const dx=a.p[0]-a.old[0],dz=a.p[2]-a.old[2],speed=Math.sqrt(dx*dx+dz*dz);
  const k=Math.min(1,depth*friction/(speed||1));
  a.p[0]-=dx*k;a.p[2]-=dz*k;
 }
 // A frozen ear or tail must support its attachment when the rest of
 // the character falls. Limit the root's distance from the nearest pin.
 function strandPins(pull){
  const pins=[];
  for(const chain of chains){
   let reach=0;
   for(const b of chain.nodes.slice(1)){
    reach+=b.l;
    // A local pull can move the body once the flexible chain is taut.
    if(pull===b){pins.push({chain,reach,p:grip.p,pull:true});break}
    if(pose.fixed.has(b)){pins.push({chain,reach,p:pose.fixed.get(b)});break}
   }
  }
  return pins
 }
 function supportStrand({chain,reach,p},rot){
  const root=chain.nodes[0],base=chain.base;
  const axis=base&&sub(base.b.r,base.a.r);
  const anchor=base?add(base.a.p,applyR(swing(base.rotation,axis,sub(base.b.p,base.a.p)),sub(root.r,base.a.r))):local(rot,root.r);
  const delta=sub(p,anchor),gap=len(delta);
  if(gap<=reach)return;
  const shift=mul(delta,Math.min(.008,.72*(gap-reach))/gap);
  for(const q of base?[base.a,base.b]:[L.h,R.h])if(!pose.fixed.has(q))q.p=add(q.p,shift)
 }
 function alignStrand({chain}){
  const {nodes,bones}=chain;
  for(const b of nodes)if(pose.fixed.has(b))b.p=pose.fixed.get(b).slice();
  // Relax the free spans in both directions while retaining the pins.
  for(let pass=0;pass<20;pass++){
   for(let j=1;j<nodes.length;j++){
    const i=pass%2?nodes.length-j:j,a=nodes[i-1],b=nodes[i];
    const u=pose.fixed.has(a)?0:a.w,v=pose.fixed.has(b)?0:b.w;
    if(!u&&!v)continue;
    const d=sub(b.p,a.p),l=len(d);
    if(l<1e-9)continue;
    const shift=mul(d,(l-b.l)/(l*(u+v)));
    if(u)a.p=add(a.p,mul(shift,u));
    if(v)b.p=sub(b.p,mul(shift,v))
   }
  }
  for(const spec of bones){
   const {a,b}=spec;
   spec.rotation=swing(spec.rotation,b.delta,sub(b.p,a.p));
   if(pose.fixed.has(b))b.old=b.p.slice()
  }
 }
 function followGrip(handle,target,dt,speed){
  const gap=sub(target,handle.p),rate=1-Math.exp(-dt*65);
  const desired=mul(gap,Math.min(30,speed/(len(gap)||1)));
  handle.v=mix(handle.v,desired,rate);
  handle.p=add(handle.p,mul(handle.v,dt));
  handle.pull=[0,0,0]
 }
 // Let each newly captured hand gain speed independently. Small tracking
 // movements still use the full response rate inside the speed limit.
 function followHand(handle,target,dt,eye){
  handle.age=(handle.age||0)+dt;
  const t=Math.min(1,handle.age/.24);
  followGrip(handle,gripGoal(handle.a,target,eye),dt,.48+1.62*t*t*(3-2*t))
 }
 // Limit the total correction per physics step, independently for each hand.
 function constrainGrip(handle,cap,rate){
  const {a,p,pull}=handle;
  if(!a.inv)return;
  const request=mul(add(sub(p,a.p),pull),rate);
  const next=mul(request,Math.min(1,cap/(len(request)||1)));
  a.p=add(a.p,sub(next,pull));handle.pull=next
 }
 // Player head volume. Resolve hands, wrists and face against the
 // same sphere as the grip target, retaining tangential sliding.
 const handPoints=sides.flatMap(t=>[t.w,t.palm]);
 const cameraRadius=.25,contactsAtEye=[top,...handPoints];
 function outsideEye(point,p,eye){
  if(!eye||!contactsAtEye.includes(point))return p;
  const delta=sub(p,eye),d=len(delta),r=cameraRadius+point.radius;
  if(d>=r)return p;
  return add(eye,mul(d>1e-6?mul(delta,1/d):unit(sub(point.old,eye)),r))
 }
 // The spring needs a little preload at the stop to balance gravity
 // and the arm's tension. Only its target can pass inside the sphere.
 function gripGoal(q,p,eye){
  const target=outsideEye(q,p,eye);
  if(!eye||!contactsAtEye.includes(q))return target;
  const delta=sub(target,eye),gap=len(delta)-cameraRadius-q.radius;
  const inward=(q===top?.015:.026)*clamp(1-gap/.03,0,1);
  return sub(target,mul(unit(delta),inward))
 }
 function blockEye(next,paused){
  for(const q of contactsAtEye)if(paused||pose.fixed.has(q)){
   const delta=sub(next,q.p),r=cameraRadius+q.radius;
   if(dot(delta,delta)<r*r)next=add(q.p,mul(unit(delta),r))
  }
  return next
 }
 function eyeContact(eye){
  for(const q of contactsAtEye){
   if(pose.fixed.has(q))continue;
   const next=outsideEye(q,q.p,eye);
   if(next===q.p)continue;
   const step=sub(next,q.p),size=len(step);
   q.p=add(q.p,mul(step,Math.min(1,.009/(size||1))))
  }
 }
 // With only a wrist/ankle as support, gravity can swing the body but
 // cannot drive yaw about the vertical line through the joint. Measure
 // angular momentum before projections and remove only solver-added yaw.
 function yawMomentum(p){
  let L=0;
  for(const q of body)if(q.inv){
   L+=((q.old[2]-p[2])*(q.p[0]-q.old[0])-(q.old[0]-p[0])*(q.p[2]-q.old[2]))/q.inv
  }
  return L
 }
 function correctYaw(p,before,eye){
  if(eye&&contactsAtEye.some(q=>len(sub(q.p,eye))<=cameraRadius+q.radius+.001))return;
  let inertia=0;
  for(const q of body)if(q.inv){
   if(q.p[1]<=q.floor+.0001||q.old[1]<=q.floor+.0001)return;
   inertia+=((q.old[0]-p[0])*(q.p[0]-p[0])+(q.old[2]-p[2])*(q.p[2]-p[2]))/q.inv
  }
  if(inertia<1e-6)return;
  const angle=clamp((before-yawMomentum(p))/inertia,-.025,.025);
  const c=Math.cos(angle),s=Math.sin(angle);
  for(const q of body)if(q.inv){
   const x=q.p[0]-p[0],z=q.p[2]-p[2];
   q.p[0]=p[0]+x*c+z*s;q.p[2]=p[2]+z*c-x*s
  }
 }
 const project=typeof createRigKernel==='function'&&
  createRigKernel(body,springs,stops,links,contacts,limits,handPoints,n,top,trunk);
 function step(dt,g,drag,fingerDrag,carry,eye,palms,environment){
  if(!drive.enabled||statue)stopPreview();
  if(!drive.enabled||statue){action.petting=false;action.bow=action.petTime=0}
  if(statue)return rigidStep(dt,g,drag,eye,environment);
  if(pose.fixed.size)pose.hold();
  // Solver inverse mass is zero for pinned endpoints. Keep the original
  // weight for picking, unlocking and the material properties of the rig.
  for(const q of body)q.inv=pose.fixed.has(q)?0:q.w;
  const probe=drive.enabled&&!carry&&environment?.probe;
  const regulating=drive.enabled&&g>0&&!carry&&!pose.fixed.size&&!action.clip?.playing&&
   (drag&&!drag.turning&&!drag.a.soft||drive.plan||drive.rise);
  if(regulating)for(const [q,v] of motorNodes){
   v[0]=q.old[0];v[1]=q.old[1];v[2]=q.old[2]
  }
  if(!useSupport(probe,dt,g,drag)){
   balance(dt,g,drag,carry,eye);
   braceNearby(probe,dt,g,drag)
  }
  if(regulating&&drive.phase!=='air'&&drive.phase!=='fallen')limitMotors(dt);
  updateJoints(dt);
  if(drive.enabled){
   animation(dt,g,drag,carry);
   look(dt,drag,carry,eye);
  }
  sideRest(dt,g,carry,drag||fingerDrag||palms?.size);
  const support=carriedNeck(carry,drag);
  // A low hand trapped against the floor can prop up the entire pelvis.
  // Let it slide during a side roll and regain traction as the turn ends.
  const rolling=Math.min(1,Math.abs(carry?.view?.rollSpeed||0));
  const handFriction=.82-.70*rolling;
  for(const limb of limits)if(!limb.isLeg){
   const held=drag?.arms?.includes(limb)&&(!carry||carry.lying||len(sub(limb.d.p,drag.eye))<.67);
   const facing=held?drag.eye:palms?.has(limb)?eye:null;
   limb.tip.toEye=facing?unit(sub(facing,mid(limb.c.p,limb.d.p))):null
  }
  if(drag){
   if(drag.rotation)pose.prepare(drag,dt);
   // Interpolate sparse pointer events once per physics step. Limit the
   // drive speed even if the browser delivers a large pointer jump.
   if(grip?.a!==drag.a){
    grip={a:drag.a,p:drag.a.p.slice(),v:[0,0,0]};
    if(drag.a===top&&drag.lever){
     const tangent=cross(unit(sub(top.p,n.p)),drag.lever);
     // A grab close to the neck axis has little leverage. Normalizing
     // a tiny radius made a near-centre drag twist as hard as a cheek.
     grip.radius=Math.max(.65*top.radius,len(tangent));
     grip.tangent=mul(tangent,1/grip.radius);grip.initial=turn
    }
   }
   if(grip.rotation!==drag.rotation)grip.lastYaw=undefined;
   grip.rotation=drag.rotation;
   let target=drag.target;
   if(grip.tangent&&drag.offset){
    // Keep the existing cheek-drag compensation fixed while Z changes
    // the orientation. Recomputing it would translate the head as it turns.
    if(!drag.rotation){
     const travel=dot(drag.offset,grip.tangent);
     const maxTurn=neckLimits.turn*Math.PI/180*jointProfile('头颈').range;
     grip.turnTarget=clamp(grip.initial+travel/grip.radius,-maxTurn,maxTurn);
     grip.turnShift=grip.radius*Math.sin(turn-grip.initial)
    }
    target=sub(target,mul(grip.tangent,grip.turnShift||0))
   }
   // Two hits on one bone share the translational constraint. The
   // two surface patches can still shear independently.
   if(drag.pair&&!drag.arms&&drag.pair.a===drag.a){
    target=mid(target,drag.pair.target);grip.pair=null
   }else if(drag.pair){
    const {a,target}=drag.pair;
    if(grip.pair?.a!==a)grip.pair={a,p:a.p.slice(),v:[0,0,0]};
    if(drag.arms)followHand(grip.pair,target,dt,eye);
    else followGrip(grip.pair,gripGoal(a,target,eye),dt,4.1)
   }else grip.pair=null
   if(drag.arms)followHand(grip,target,dt,eye);
   else followGrip(grip,gripGoal(grip.a,target,eye),dt,4.1)
  }else grip=null;
  // Damping acts on local motion. A resting shoulder never brakes a free ankle.
  // At high damping brake relative motion of the linked endpoints.
  // Apply paired impulses, so uniform translation is unchanged.
  const visc=1-Math.exp(-dt*12*Math.max(0,2*motion.friction-1)**2);
  if(visc>0)for(const {a,b,c,d} of limits){
   for(const [x,y] of [[a,b],[b,c],[c,d]]){
    if(!x.inv&&!y.inv)continue;
    const k=visc/(x.inv+y.inv);
    for(let j=0;j<3;j++){
     const q=(x.p[j]-x.old[j]-y.p[j]+y.old[j])*k;
     x.old[j]+=x.inv*q;y.old[j]-=y.inv*q
    }
   }
  }
  // A held point provides an external reaction for high grip damping.
  // Once released it must not retard the centre of mass.
  const gripBrake=drag&&!drag.a.soft?Math.max(0,2*motion.friction-1)**2:0;
  const damping=drag ? .98*Math.exp(-dt*2*gripBrake) : Math.exp(-.14*dt);
  // Joint dampers see extension but not rotation around a lock. Dissipate
  // only the transverse velocity about the anchored segment; gravity and
  // movement along the radius remain unconstrained.
  let pivot=null;
  if(pose.fixed.size){
   let count=0,sum=[0,0,0];
   for(const [q,p] of pose.fixed)if(!q.soft){sum=add(sum,p);count++}
   if(count)pivot=mul(sum,1/count)
  }
  const suspension=pose.locks.size===1&&!drag&&!carry&&!palms?.size
   ?(pose.locks.has(top)?n.p:limits.find(({c,d})=>pose.fixed.has(c)&&pose.fixed.has(d))?.c.p):null;
  if(suspension)pivot=suspension;
  const swingLoss=pivot?1-Math.exp(-dt*(1.8+1.6*motion.friction)):0;
  for(let a of body){
   if(!a.inv)continue;
   const v=sub(a.p,a.old),speed=len(v);
   a.old=a.p.slice();
   // Dissipate slip locally in the ground contact patch.
   const slip=a.p[1]<(a.floor??a.radius)+.001?Math.min(.28,.0015/(speed||1)):0;
   const velocity=mul(v,Math.min(damping,dt*10/(speed||1)));
   if(pivot){
    const r=sub(a.p,pivot),radial=dot(r,velocity)/Math.max(1e-10,dot(r,r));
    for(let i=0;i<3;i++)velocity[i]-=swingLoss*(velocity[i]-r[i]*radial)
   }
   velocity[0]*=1-slip;velocity[2]*=1-slip;
   a.p=add(a.p,velocity);
   a.p[1]-=g*dt*dt
  }
  const contact=environment?.();
  const yawBefore=suspension&&!contact?yawMomentum(suspension):0;
  let rot=torso();
  const pullPoint=drag?.pull&&drag.a.soft?drag.a:null;
  const pins=pose.fixed.size||pullPoint?strandPins(pullPoint):[];
  function interact(j){
   if(drag&&!drag.a.soft){
    if(drag.arms){
     constrainGrip(grip,.0135,.23);
     if(drag.pair)constrainGrip(grip.pair,.0135,.23)
    }else constrainGrip(grip,drag.rotation?.055:.029,drag.rotation?.76:.32);
    if(drag.rotation)pose.steer(drag)
   }
   if(drag?.pair&&!drag.arms&&grip.pair&&!drag.pair.a.soft)constrainGrip(grip.pair,.029,.32);
   if(palms)for(const pin of palms.values())constrainGrip(pin,.017,.54);
   if(carry&&j%3===1)carry.solve();
  }
  function neckStep(j){
   if(j%3===2){spineStep();rot=torso()}
   if(support)steadyNeck(rot,support,dt);
   constrainNeck(rot);
  }
  function environmentStep(j){
   for(const pin of pins)supportStrand(pin,rot);
   if(contact&&j%3===2)contact();
   if(eye)eyeContact(eye);
  }
  if(project){
   const hooks=(drag||palms||carry?1:0)|(pins.length||contact||eye?2:0)|(pose.fixed.size?4:0);
   project(dt,motion.range,rolling?handFriction:.82,hooks,(j,stage)=>{
    if(stage===-1)rot=torso();
    else if(stage===0)interact(j);
    else if(stage===1)neckStep(j);
    else if(stage===2)environmentStep(j);
    else pose.hold()
   })
  }else for(let j=0;j<12;j++){
   if(j%3===0){
    rot=torso();
    for(const s of springs)solve(s);
   }
   interact(j);
   for(const stop of stops)solve(stop,true);
   if(j%2===0)collide();
   for(const limb of limits)hinge(limb);
   for(let link of links)solve(link);
   neckStep(j);
   for(const limb of limits){
    solveTip(limb);
    // Limit a single step's angular travel under a suddenly displaced grip.
    // Only brake differential motion, never an entire falling segment.
    const {c,d,tip}=limb;
    const diff=sub(sub(d.p,c.p),sub(d.old,c.old)),l=len(diff);
    const max=tip.end.length*dt*27;
    if(l>max&&(c.inv||d.inv)){
     const k=(l-max)/(l*(c.inv+d.inv));
     c.p=add(c.p,mul(diff,c.inv*k));d.p=sub(d.p,mul(diff,d.inv*k))
    }
   }
   environmentStep(j);
   for(const a of body)if(a.inv)ground(a,rolling&&handPoints.includes(a)?handFriction:.82);
   if(pose.fixed.size)pose.hold()
  }
  if(suspension&&!contact)correctYaw(suspension,yawBefore,eye);
  // Neck, environment and floor constraints run after the last joint
  // pass. Remove their residual overtravel before skinning or freezing.
  spineStep(5);
  const rootRotation=torso();
  orient(rootRotation,dt);
  const grasping=drive.rise?.help?.grasp?sides[drive.rise.help.index].palm:null;
  if(grasping||action.clip||action.fingers||hands.digits.some(f=>f.bend)){
   for(const f of hands.digits){
    const rows=drive.enabled&&action.clip&&action.fade?action.fingers:null;
    let amount=0;
    if(rows)for(let j=1;j<=3;j++){
     const key=rows[f.channel+j];
     if(key)amount+=Math.acos(clamp(Math.abs(key.q[3]),0,1))*.62
    }
    f.bend=drive.enabled?Math.max(clamp(amount,0,.93)*action.fade*(action.clip?.weight||0),grasping===f.hand ? .54 : 0):0
   }
   if(!action.clip)action.fingers=null
  }
  hands.step(dt,g,motion,fingerDrag,true,drive.enabled?drag?.arms:null,parts);
  secondary(dt,g,rootRotation,drag);
  for(const pin of pins)if(!pin.pull)alignStrand(pin);
 }
 function push(v){
  wake();
  for(let a of P)if(a.w)a.old=sub(a.old,mul(v,clamp((a.p[1]-origin()[1])+.62,.15,1.3)/120))
 }
 function poseFingers(dt,drag){hands.step(dt,0,goal,drag,false,parts)}
 // Only dynamic values cross the worker boundary. Keep the original point
 // and segment identities used by picking, locks and skinning.
 function snapshot(){
  return {...(drive.enabled?{drive:{...drive},attention:{bow:action.bow,petTime:action.petTime,gaze:action.gaze,response:action.response,viewer:action.viewer,focus:action.focus,attention:action.attention,yaw:action.yaw,pitch:action.pitch,flare:action.flare,touchSide:action.touchSide}}:{}),turn,turnSpeed,goal:{...goal},motion:{...motion},
   partGoals:{...partGoals},parts:{...parts},chainSettings:chains.map(c=>[c.softness,c.damping]),
   points:P.map(q=>[...q.p,...q.old,q.floor,q.slide]),
   frames:segments.map(s=>[...s.rotation.flat(),s.twist]),
   fingers:hands.digits.map(f=>[f.curl,f.spread,f.v,f.lateral,f.relax])}
 }
 function restore(state){
  drive.lead=null;drive.heading=null;drive.walk=null;
  Object.assign(drive,state.drive||{enabled:false,gain:0,phase:"off",arms:0,idle:0,plan:null,time:0,cool:0,rise:null,clock:0,autoRise:true});
  if(state.attention)Object.assign(action,state.attention);
  if(state.parts){Object.assign(parts,state.parts);Object.assign(partGoals,state.partGoals)}
  if(state.chainSettings)chains.forEach((c,i)=>{
   const v=state.chainSettings[i];
   c.softness=Number.isFinite(v?.[0])?clamp(v[0],0,1):null;
   c.damping=Number.isFinite(v?.[1])?clamp(v[1],.2,2):null
  });
  turn=state.turn;turnSpeed=state.turnSpeed;grip=null;
  Object.assign(goal,state.goal);Object.assign(motion,state.motion);
  state.points.forEach((v,i)=>{
   const q=P[i];q.p=v.slice(0,3);q.old=v.slice(3,6);q.floor=v[6];q.slide=v[7];q.inv=q.w
  });
  state.frames.forEach((v,i)=>{
   const s=segments[i];s.rotation=[v.slice(0,3),v.slice(3,6),v.slice(6,9)];s.twist=v[9];s.toEye=null
  });
  state.fingers.forEach((v,i)=>{
   const f=hands.digits[i];[f.curl,f.spread,f.v,f.lateral,f.relax]=v;f.paused=null;hands.pose(f)
  })
 }
 return {configureParts,action,drive,cranium,trunk:{waist,pelvis,chest,lower,upper,hips,torso},backend:project?"wasm":"portable",snapshot,restore,P,pose,setStatue,get statue(){return statue},active,links,visible,hands,cameraRadius,outsideEye,blockEye,poseFingers,skin,step,tune,reset,push,wake,body,chains,capsules,limits,origin,top,turnHead,pullFace,scale,height:y1-y0,tails}
}
