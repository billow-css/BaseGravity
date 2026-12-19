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
    const name=bones[id].label.normalize('NFKC').trim();
    const code=hand.s+names[index][0];
    const key=name.length===code.length+1&&name.startsWith(code)&&'0123'.includes(name.slice(-1))?name:null;
    parts.push({id,key,a,delta,axis,size,p:a,q:end,rot:axes})
   }
   if(!parts.length)continue;
   const J=jointCalibration;
   const fan=[J.thumbFan,J.indexFan,J.middleFan,J.ringFan,J.littleFan][index][1];
   const arcs=index===0?[J.thumbBase,J.thumbMiddle,J.thumbTip]:[J.fingerBase,J.fingerMiddle,J.fingerTip];
   const easy=index===0?[.39,.64,.72]:parts.length===2?[.96,1.22]:[.8,.99,.59];
   for(const [i,j] of parts.entries()){
    j.flex=arcs[i]?.[1]||.2;j.easy=easy[i]||.2;
    j.extend=-arcs[Math.min(i,2)][0]
   }
   const digit={index,fan,channel:hand.s+names[index][0],label:hand.s+labels[index],parts,wrist:bindings.get(hand.wrist),hand:hand.palm,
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
   // Keep the normalized drag/snapshot units. Full travel is different
   // by digit, and an open hand extends mainly at the base knuckle.
   const play=f.play,w=play?.weight||0;
   if(!i)R=rotate(R,applyR(R,f.palm),(1-w)*f.spread*f.fan/.22);
   const u=clamp((f.curl-.16)/.64,0,1);
   const bend=f.curl<0?j.extend/.2:j.easy+(j.flex-j.easy)*u*u*(3-2*u);
   if(w){
    const v=mix(mul(j.axis,f.curl*bend),play.angles[i],w);
    const a=len(v);
    if(a>1e-8)R=rotate(R,applyR(R,mul(v,1/a)),a)
   }else R=rotate(R,applyR(R,j.axis),f.curl*bend);
   j.rot=R;
   j.q=add(j.p,applyR(R,j.delta));
   origin=j.p;pivot=j.a
  }
 }
 // The two scalar channels are also the starting point for a grab.
 // Keep a separate local rotation for every driven phalanx. Unweighted
 // end helpers must not add their rotations to the preceding joint.
 function reference(f,keys,strength){
  const off={bend:0,fan:0};
  if(!keys||!strength)return off;
  const first=f.thumb&&keys[f.channel+'0']?0:1;
  let arc=0,span=0,side=0,found=false;
  const turns=[];
  for(const [i,p] of f.parts.entries()){
   const key=keys[p.key||f.channel+(i+first)];
   let v=[0,0,0];
   if(key){
    found=true;
    const q=key.q,n=len(q);
    if(n>1e-8){
     const sign=(q[3]||q[0]||q[1]||q[2])<0?-1:1;
     const k=sign*2*Math.atan2(n,Math.abs(q[3]))/n;
     v=[q[0]*k,q[1]*k,q[2]*k]
    }
   }
   const fan=i===0?dot(v,f.palm):0;
   side+=fan;
   const flex=sub(v,mul(f.palm,fan)),angle=len(flex);
   const curl=dot(flex,p.axis)<-.5*angle?-angle:angle;
   arc+=curl;span+=p.flex;
   // On aliases (e.g. GLB), the VMD axes need not be the binding axes.
   turns.push(p.key?v:add(mul(p.axis,curl),mul(f.palm,fan)))
  }
  if(!found)return off;
  return {bend:clamp(arc/span,-.2,1)*strength,fan:clamp(side/f.fan,-1,1)*.22*strength,
   turns,strength}
 }
 // PMX local axes may be oblique to the mesh-derived hinge, notably on
 // the thumb. Keep the authored axis, bound its angle by the direction
 // of movement, and yield to real contact in the current wrist frame.
 function bound(f,p,i,v,range){
  const angle=len(v);
  if(angle<1e-8)return 0;
  const projection=dot(v,p.axis)/angle;
  const hinge=projection<0?p.extend:p.flex;
  if(f.thumb){
   // Opposition and flexion can coexist at the thumb base. Limit
   // these components independently instead of clipping the total arc.
   const across=Math.sqrt(Math.max(0,1-projection*projection));
   const fan=i===0?f.fan:i===1?f.fan*.75:f.fan*.25;
   return range*Math.min(hinge/Math.max(1e-6,Math.abs(projection)),fan/Math.max(1e-6,across))
  }
  const fan=i===0?f.fan:.09;
  const fraction=clamp((Math.abs(projection)-.25)/.55,0,1);
  return range*(fan+(hinge-fan)*fraction)
 }
 function follow(f,ref,dt,motion,support){
  if(!ref&&!f.play)return;
  const play=f.play||{weight:0,angles:f.parts.map(()=>[0,0,0])};
  const strength=ref?.strength||0;
  // Tracking strength controls response. Do not attenuate both the
  // authored angle and its drive, especially during fast open gestures.
  const target=strength*(2-strength)*(1-support);
  const rate=!ref?36:f.relax?18:52;
  play.weight+=(target-play.weight)*(-Math.expm1(-rate*dt));
  if(!ref&&play.weight<.001){f.play=null;return}
  f.play=play;
  const gain=-Math.expm1(-(48+84*strength)*dt);
  for(const [i,p] of f.parts.entries()){
   let v=play.angles[i];
   if(ref){
    const goal=ref.turns[i],d=sub(goal,v);
    v=add(v,mul(d,Math.min(gain,24*dt/(len(d)||1))))
   }
   const limit=bound(f,p,i,v,motion.range),a=len(v);
   const stop=Math.min(a,limit);
   play.angles[i]=a>0?mul(v,(stop-bandReturn(stop,limit,motion,dt))/a):v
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
   const idle=live&&!touched&&!close&&!f.relax?f.idle||0:0;
   // Support is an optional measured input from the world solver.
   // Direct manipulation and palm presses retain full range.
   const support=live&&!touched&&!close?motion.support||0:0;
   const fan=support*(f.label[0]==='左'?1:-1)*[.16,.085,.021,-.035,-.105][f.index];
   const natural=passive<0?passive*range:rest+(range-rest)*Math.max(passive,response,idle);
   const target=clamp(held?drag.curl:natural*(1-support),-.2*range,range);
   const played=live&&!touched&&!close?(f.splay||0)*range*(1-support):0;
   const spread=clamp(held?drag.spread:(f.paused?.spread??(fan+played)),-.22*range,.22*range);
   // Keep direct manipulation responsive, but let the hand slowly
   // uncurl after a pinch, fingertip drag or palm press.
   if(touched)f.relax=1.15;
   else f.relax=Math.max(0,(f.relax||0)-dt);
   const k=held?860:weight?390+200*weight:f.relax?39+27*motion.stiffness:115+160*motion.stiffness;
   const damping=((touched?1.43:1.65)+motion.friction)*Math.sqrt(k);
   const denom=1+dt*damping+dt*dt*k;
   f.v=(f.v+dt*k*(target-f.curl))/denom;
   f.lateral=(f.lateral+dt*k*(spread-f.spread))/denom;
   if(dt){
    f.v-=Math.sign(f.curl)*bandReturn(Math.abs(f.curl),f.curl<0 ? .2*range : range,motion,dt)/dt;
    f.lateral-=Math.sign(f.spread)*bandReturn(Math.abs(f.spread),.22*range,motion,dt)/dt
   }
   f.curl=clamp(f.curl+dt*f.v,-.2*range,range);
   f.spread=clamp(f.spread+dt*f.lateral,-.22*range,.22*range);
   if(!touched&&!live&&Math.abs(f.curl-target)+Math.abs(f.spread-spread)+Math.abs(f.v)+Math.abs(f.lateral)<.003){
    f.curl=target;f.spread=spread;f.v=f.lateral=0;f.paused=null
   }
   follow(f,live&&!touched&&!close?f.track:null,dt,motion,support);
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
     if(f.play)for(const [i,p] of f.parts.entries()){
      const v=add(f.play.angles[i],mul(p.axis,change*p.flex));
      const cap=bound(f,p,i,v,range);
      f.play.angles[i]=mul(v,Math.min(1,cap/(len(v)||1)))
     }
     if(f.v*change<0)f.v=0;
     pose(f)
    }
   }
  }
 }
 // Finger motion reads the wrist; it never applies a force to the arm.
 function idle(dt,drive,clip){
  const active=drive.adaptive&&drive.footing&&!clip&&!drive.rise&&
   ['stand','seat','step','follow'].includes(drive.phase);
  const time=active?(drive.fingerTime||0)+dt:0;
  drive.fingerTime=time;
  for(const f of digits){
   const speed=len(sub(f.hand.p,f.hand.old))/dt;
   f.idle=active?clamp(time/.4,0,1)*clamp(drive.strength,0,1)*(
    [.04,.055,.08,.105,.135][f.index]+.024*Math.sin(time*2.1+f.index*.63)+.095*clamp(speed*.24,0,1)):0
  }
 }
 function reset(){
  for(const f of digits){f.splay=f.bend=f.relax=f.curl=f.spread=f.v=f.lateral=0;f.track=f.play=f.paused=null;pose(f)}
 }
 return {digits,visible,reference,pick,press,tap,step,reset,pose,idle}
}
