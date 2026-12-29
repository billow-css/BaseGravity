"use strict";
// #include "rig/math.js"
// #include "rig/pose.js"
// #include "rig/hands.js"
// #include "rig/bands.js"
function rig(model,normalized=false,geometry=null){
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
 const extensions={};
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
// #include "rig/neck.js"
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
   tip.part=endPart;tip.end={parent,axis,side,flex,length:len(rest),bend:(isLeg?jointCalibration.ankle:jointCalibration.wrist)[1],
            lateral:(isLeg?jointCalibration.ankleSide:jointCalibration.wristSide)[1]};
   const upper=bindings.get(i);
   if(!isLeg){
    // MMD twist chains are deformation helpers, not extra rigid links.
    const chain=name=>[1,2,3,''].map(v=>find(s+name+'捩'+v,s+name+'捻'+v));
    tip.rollBones=chain('手');
    const ids=chain('腕');
    upper.arm={c,d};
    if(ids.some(id=>id>=0))upper.roll={id:i,ids};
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
// #include "rig/chains.js"
// #include "rig/traction.js"
 const origin=()=>mid(L.h.p,R.h.p);
// #include "rig/spine.js"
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
 for(const chain of chains)if(chain.kind==='尾巴'){sizeTail(chain);assignMass(chain)}
 const segments=[...new Set([...bindings.values(),lowerBind,upperBind])];
 const hands=articulateHands(model,sides,bindings,active);
// #include "rig/skin.js"
 const goal={softness:.8},motion={},partGoals={},parts={};
 const regionOrder=['头颈','躯干','左臂','左手掌','左腿','右臂','右手掌','右腿','左手指','右手指'];
 let bands=null;
 // Immutable until a profile edit. Worker frames may still own an older packet.
 function limitSettings(){
  if(!bands){
   bands=[];
   for(const name of regionOrder){
    const p=partGoals[name];
    bands.push(p?.range??goal.range,p?.freeRange??goal.freeRange,p?.compliance??goal.compliance)
   }
  }
  return bands
 }
 function configureParts(values){
  bands=null;
  for(const name of regionOrder){
   const src=values?.[name];
   if(!src){partGoals[name]=null;parts[name]=null;continue}
   const dest={};
   for(const key of ['range','freeRange','compliance','friction','stiffness']){
    if(Number.isFinite(src[key]))dest[key]=clamp(src[key],key==='range'||key==='freeRange'?10:0,100)/100
   }
   partGoals[name]=dest;
   if(!parts[name])parts[name]={...motion}
  }
 }
 function jointProfile(name){return parts[name]??motion}

 function tune(values){
  bands=null;
  for(const id of ['stiffness','friction','range','freeRange','compliance','softness']){
   const val=values[id];
   if(Number.isFinite(val))goal[id]=clamp(val,id==='range'||id==='freeRange'?10:0,100)/100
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
// #include "rig/statue.js"
 let grip=null;
 tune(jointPresets.natural);
 function wake(){grip=null;drive.armSample=null}
// #include "rig/attention.js"
// #include "rig/side-rest.js"
// #include "rig/animation.js"
 const drive={enabled:false,strength:1,phase:'off',gain:0,arms:0,idle:0,plan:null,time:0,cool:0,rise:null,clock:0,autoRise:true};
 const stance=mid(L.f.r,R.f.r),baseAxis=sub(L.f.r,R.f.r);
 const motors=[...lowerGroup,...upper,top,L.k,R.k,L.toe,R.toe];
 const soles=[L.f,R.f,L.toe,R.toe];
// #include "rig/recovery.js"
// #include "rig/support.js"
// #include "rig/leg-drive.js"
// #include "rig/coordination.js"
// #include "rig/pace.js"
// #include "rig/footing.js"
// #include "rig/balance.js"
 function reset(height=0,rootX=hip[0]){
  extensions.sideFace=null;
  motionFrame=null;leaders=null;
  resetRecovery();drive.lead=null;drive.walk=null;
  drive.heading=null;drive.gain=0;drive.arms=0;drive.phase="off";drive.plan=null;drive.cool=0;drive.time=0;drive.triedHelp=false;drive.idle=0;drive.rise=null;drive.clock=0;
  statue=false;drive.legs=null;drive.footing=null;for(const q of soles)q.traction=null;wake();pose.thaw();
  turn=turnSpeed=0;
  Object.assign(motion,goal);
  for(const spec of segments){spec.rotation=axes;spec.twist=0;spec.motionRoll=0;spec.toEye=null}
  // Spawn the whole rig before hands.reset derives finger poses from the wrists.
  const offset=[rootX-hip[0],height-y0+.004,0];
  for(let a of P){a.floor=a.radius;a.p=add(a.r,offset);a.old=a.p.slice()}
  for(const chain of chains)if(chain.kind==='尾巴')chain.nodes[0].slide=0;
  stopPreview();action.petting=false;action.bow=action.petTime=0;
  action.reach=null;action.idleHead=null;action.yaw=action.pitch=action.tilt=action.headKey=action.attention=action.fade=0;
  action.flare=0;action.weights=[0,0,0,0];
  if(action.clip){action.clip.rebase=false;action.clip.time=0;action.clip.anchor=origin().slice()}
  hands.reset()
 }
 reset();
// #include "rig/collision.js"
// #include "rig/joints.js"
// #include "rig/grip.js"
// #include "rig/arm-drive.js"
 const project=typeof createRigKernel==='function'&&
  createRigKernel(body,springs,stops,links,contacts,limits,handPoints,n,top,trunk);
// #include "rig/step.js"
 return {extensions,traceMotion,get motionFrame(){return motionFrame},configureParts,limitSettings,action,drive,cranium,trunk:{waist,pelvis,chest,lower,upper,hips,torso},backend:project?"wasm":"portable",snapshot,restore,P,pose,setStatue,get statue(){return statue},active,links,visible,hands,cameraRadius,outsideEye,blockEye,poseFingers,skin,orientPalms,step,stepChains,tune,reset,push,wake,body,chains,capsules,limits,origin,top,turnHead,pullFace,attachment,scale,height:y1-y0,tails}
}
