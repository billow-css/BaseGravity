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
   const digit={index,channel:hand.s+names[index][0],label:hand.s+labels[index],parts,wrist:bindings.get(hand.wrist),hand:hand.palm,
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
   const idle=live&&!touched&&!close&&!f.relax?f.idle||0:0;
   const target=clamp(held?drag.curl:rest+(range-rest)*Math.max(passive,response,idle),-.2*range,range);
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
  for(const f of digits){f.relax=f.curl=f.spread=f.v=f.lateral=0;f.paused=null;pose(f)}
 }
 return {digits,visible,pick,press,tap,step,reset,pose,idle}
}
