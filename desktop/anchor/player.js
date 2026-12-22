"use strict";
function createAnchorPlayer(scene,kernel,report){
 const S=AnchorSheet,P=AnchorPhysics,actors=scene.actors.slice(),dt=1/120;
 const cast=actors.map(({r,model})=>({
  vertices:model.nv,bones:model.bones.length,caps:r.capsules.length,
  digits:r.hands.digits.map(f=>f.label),faces:[...model.presets?.keys()||[]]
 }));
 const states=actors.map(a=>{
  const r=a.r,s=r.surface;
  return {origin:P.setOrigin(r),viewer:r.action?.viewer?.slice(),initial:structuredClone(r.snapshot()),dynamics:s.captureDynamics(),gravity:s.settings.g,
   base:[+r.drive.enabled,1,1,1],strength:r.drive.strength,shapes:a.shapes?.slice()||[],
   digits:r.hands.digits.map(f=>[f.curl,f.spread]),faces:new Map(),cache:null}
 });
 const stops=new Map(),blocked=new Map();
 const api={cast,actors,states,stops,sheet:S.fresh(cast),frame:0,world:false,playing:false,
  reset,dispose,seek,tick,point,sample,values,changes,actorValues,previewPose};
 let debt=0,canonical=true,recording=false;
 scene.pool?.clear();
 actors.forEach(a=>P.handoff(a,kernel,a.r.drive.enabled));
 function point(t){return P.point(actors[t.actor].r,t)}
 function sample(t,f=api.frame){
  const seg=S.sample(t,f,t.space?k=>P.worldKey(actors[t.actor].r,t,k):null);
  if(!seg)return null;
  if(t.kind==='body'&&seg.endpoint){
   const end=api.sheet.ends.find(e=>e.id===seg.endpoint);
   if(end)seg.v.splice(0,3,...point(end))
  }
  return seg
 }
 function actorValues(i){
  const t=api.sheet.tracks.find(t=>t.actor===i&&t.kind==='actor');
  return t&&sample(t)?.v||states[i].base.slice()
 }
 function values(t){
  const v=sample(t)?.v;
  if(v)return v;
  const at=S.pinAt(t,api.frame,true)?.[0]||t.keys.find(k=>k.f===api.frame);
  if(at&&t.kind==='body')return P.worldKey(actors[t.actor].r,t,at).v;
  if(t.kind==='actor')return states[t.actor].base.slice();
  if(t.kind==='digit'){
   const [bend,spread]=states[t.actor].digits[t.slot];return [clamp(bend,-.2,1),clamp(spread/.22,-1,1)]
  }
  if(t.kind==='face')return [Number(states[t.actor].shapes.includes(t.slot))];
  return [...point(t),0,0,0,1]
 }
 function changes(){stops.clear();blocked.clear()}
 function seek(f){
  api.endDrag();
  canonical=false;recording=false;api.cache.cancel();api.playing=false;api.frame=clamp(Math.round(f),0,api.sheet.end);
  changes();debt=0
 }
 function setFace(a,state,values,restore=false){
  const {r,model}=a,s=r.surface,m=model.presets;
  const weights=new Map(state.shapes.map(k=>[k,1]));
  for(const [k,w] of values)weights.set(k,w);
  const list=[...weights].filter(([,w])=>w>.0001);
  const signature=JSON.stringify(list);
  if(signature===state.cache&&!restore)return;
  state.cache=signature;
  const keys=list.map(([k])=>k);
  if(!keys.length){if(s.presetName)s.setPreset('');return}
  if(keys.length===1){s.setPreset(keys[0],list[0][1]);return}
  // setPreset caches the current key. Alternate names even for successive blends.
  const key=restore?'BG:'+JSON.stringify(keys):'BG:Anchor:'+(state.toggle=!state.toggle);
  const previous=m.get(key);
  const rows=list.flatMap(([name,w])=>m.get(name).map(([i,x,y,z])=>[i,x*w,y*w,z*w]));
  m.set(key,rows);
  try{
   if(!s.setPreset(key,1,keys)){
    s.setPreset('');report('组合表情超出当前模型的变形范围')
   }
  }finally{if(previous)m.set(key,previous);else m.delete(key)}
 }
 function restore(exit){
  scene.pool?.clear();
  actors.forEach((a,i)=>{
   const {r}=a,s=r.surface,state=states[i];
   r.restore(structuredClone(state.initial));
   r.drive.strength=state.strength;
   s.settings.g=state.gravity;
   P.handoff(a,kernel,!!state.base[0]);
   state.turns=null;state.faces.clear();s.applyDynamics(state.dynamics);s.sync();
   setFace(a,state,[],true);s.display(true)
  });
  changes();debt=0;recording=false;
  api.world=api.playing=false;api.frame=0;
  if(exit)scene.prepare()
 }
 function reset(){api.cache.cancel();restore(false);canonical=true}
 function dispose(){api.cache.clear();restore(true)}
 function blockedByField(t,seg){
  const id=t.id,cut=stops.get(id);
  if(cut?.c===seg.c.f)return true;
  if(cut)stops.delete(id);
  const x=point(t),target=seg.v.slice(0,3),gap=len(sub(target,x));
  const p=gap>.065&&api.sheet.planes.find(p=>{
   if(!p.depth)return P.crosses(p,x,target)&&Math.abs(P.distance(p,x))<.22;
   return p.force>=20&&P.inside(p,x)&&P.distance(p,x)<0&&P.distance(p,x)>-p.depth&&P.distance(p,target)<P.distance(p,x)
  });
  const prev=blocked.get(id);
  if(!p){blocked.delete(id);return false}
  const time=prev?.c===seg.c.f&&prev.gap-gap<dt*.045?prev.time+dt:0;
  blocked.set(id,{time,gap,c:seg.c.f});
  if(time<.32)return false;
  const msg=t.name+' · '+p.name+' 持续阻挡，已在 '+Math.floor(api.frame)+' 帧中断';
  if(api.cache.busy||canonical)api.cache.interruptions.add(Math.floor(api.frame));
  stops.set(id,{c:seg.c.f,msg});report(msg);return true
 }
 // A drag owns the display rig until release. Never advance the sheet
 // cursor or bake its wall-clock duration into the recorded motion.
 api.beginDrag=(t,space=t.space)=>{
  const snap=api.cache.capture(api.frame,false);
  api.drag={t,snap,f:api.frame,space,reference:P.reference(actors[t.actor].r,{space})};
  if(api.world)actors.forEach(a=>P.handoff(a,kernel,a.r.drive.enabled));
  changes();debt=0
 };
 api.endDrag=()=>{
  if(!api.drag)return;
  const {snap,f}=api.drag;api.drag=null;debt=0;
  api.cache.load(f,snap)
 };
 function step(gravity){
  const inputs=states.map((st,i)=>({props:actorValues(i),body:[],digits:new Map()}));
  for(const st of states)st.faces.clear();
  // Resolve all endpoints against the same pre-step pose, including mutual bindings.
  const edit=api.drag;
  const tracks=edit&&!edit.t.id?[...api.sheet.tracks,edit.t]:api.sheet.tracks;
  for(const t of tracks){
   if(t.kind==='actor')continue;
   let seg=sample(t);
   if(edit&&t.kind==='body'){
    const k=t.keys.find(k=>k.f===api.frame);
    if(edit.t===t){
     const aim=P.trial(actors[t.actor].r,edit);
     const pin=S.pinAt(t,api.frame,true);
     seg=pin?{v:aim.v,pin:true,space:'world',c:pin[0]}:
      {v:seg?.endpoint?seg.v:aim.v,endpoint:seg?.endpoint,turn:aim.turn,base:aim.base,space:aim.space,c:seg?.c||{f:api.frame}}
    }else if(!seg&&k)seg={...P.worldKey(actors[t.actor].r,t,k),c:k,a:k}
   }
   if(!seg){blocked.delete(t.id);continue}
   const x=inputs[t.actor];
   if(t.kind==='body'){
    if(seg.pin||seg.v[6]>0&&!blockedByField(t,seg))x.body.push([t,seg])
   }else if(t.kind==='digit')x.digits.set(t.slot,seg.v);
   else states[t.actor].faces.set(t.slot,seg.v[0])
  }
  actors.forEach((a,i)=>{
   const {r}=a,[enabled,power]=inputs[i].props;
   if(!!enabled!==!!r.drive.enabled)P.handoff(a,kernel,!!enabled);
   r.drive.strength=states[i].strength*power
  });
  scene.prepare();
  if(api.cache.busy||canonical)actors.forEach(({r},i)=>{if(r.action)r.action.viewer=states[i].viewer});
  actors.forEach((a,i)=>{
   const {r}=a,s=r.surface,state=states[i],{body,digits,props}=inputs[i];
   const g=r.noGravity?0:gravity;
   s.settings.g=kernel?.using(r)?0:g;
   s.advance(dt,true);
   const adjust=P.losses(r,dt,props[2],props[3]);
   const pinned=body.filter(([,s])=>s.pin);
   const moving=pinned.length?body.filter(([,s])=>!s.pin):body;
   const motor=moving.length&&g>0&&r.drive.enabled&&kernel?.using(r)?P.armMotion(r,moving):null;
   const commands=motor?moving.filter(([t])=>!motor.driven.has(t)):moving;
   const poses=commands.filter(([t])=>P.isPose(t)).sort(([a],[b])=>a.slot-b.slot);
   if(poses.length)P.driveBody(r,commands,dt);
   let grip=null;
   const turns=commands.some(([,seg])=>seg.turn)?new Map():null;
   for(const [t,seg] of commands){
    if(P.isPose(t))continue;
    const next=P.load(r,t,seg.v,dt,!grip,seg,state,turns);
    grip??=next
   }
   // A twist about a limb's long axis cannot be expressed by moving
   // its endpoints. Let the native turn channel carry the primary twist.
   if(!grip&&turns){
    const twist=poses.find(([,s])=>s.turn);
    if(twist){
     const [t,s]=twist;
     grip=P.load(r,t,s.v,dt,true,s,state,turns)
    }
   }
   state.turns=turns;
   const env=P.environment(a,api.sheet.planes,dt);
   const release=pinned.length?P.pinPoints(r,pinned):null;
   if(motor)r.extensions.anchorMotion=motor;
   try{r.step(dt,g,grip,null,null,null,null,env)}
   finally{release?.();if(motor)delete r.extensions.anchorMotion}
   adjust?.();
   r.hands.digits.forEach((f,j)=>anchorDigitPose(r,f,digits.get(j),state.initial.fingers[j]))
  })
 }
 // Explicit, paused edits preview channels without advancing either clock.
 function previewPose(i,solo=null){
  if(api.playing||api.world&&!api.transport?.held||api.cache.busy)return;
  const a=actors[i],r=a.r,state=states[i],channels=new Map();
  state.faces.clear();
  for(const t of api.sheet.tracks){
   if(t.actor!==i||!['digit','face'].includes(t.kind))continue;
   const v=t.keys.find(k=>k.f===api.frame)?.v||sample(t)?.v;
   if(t.kind==='face'){
    if(solo!==null)state.faces.set(t.slot,t.slot===solo?(v?.[0]??1):0);
    else if(v)state.faces.set(t.slot,v[0])
   }else if(v)channels.set(t.slot,v)
  }
  if(solo!==null){
   for(const k of state.shapes)if(k!==solo)state.faces.set(k,0);
   if(!state.faces.has(solo))state.faces.set(solo,1)
  }
  r.hands.digits.forEach((f,j)=>anchorDigitPose(r,f,channels.get(j),state.initial.fingers[j]));
  r.surface.sync();
  const idle=r.drive.idle;r.drive.idle=0;
  try{setFace(a,state,state.faces);r.surface.display(true)}finally{r.drive.idle=idle}
 }
 function finish(elapsed){
  actors.forEach((a,i)=>{
   const {r}=a,s=r.surface,state=states[i];
   s.sync();if(elapsed)s.floorContacts(elapsed);
   // Freeze independent transient expression states without rolling back cloth.
   if(state.dynamics.shapes.length){
    const dyn=s.captureDynamics();dyn.shapes=state.dynamics.shapes;s.applyDynamics(dyn)
   }
   const idle=r.drive.idle;r.drive.idle=0;
   try{setFace(a,state,state.faces);s.display(true)}finally{r.drive.idle=idle}
  })
 }
 function tick(elapsed,g=9.81){
  const together=api.world&&api.playing;
  if(together&&!recording){
   api.cache.update(g);
   if(api.frame===0)api.cache.automatic(g,canonical)
  }
  recording=together;
  if(!api.world&&!api.playing){debt=0;return}
  if(!together)canonical=false;
  debt=Math.min(debt+elapsed,.1);
  let count=0;
  while(debt+1e-10>=dt){
   debt-=dt;
   if(api.world){step(g);count++}
   if(api.playing){
    const steps=120/api.sheet.fps;
    api.frame=Math.min(api.sheet.end,(Math.round(api.frame*steps)+1)/steps);
    if(api.world&&Number.isInteger(api.frame)){
     finish(count*dt);count=0;api.cache.automatic(g,canonical)
    }
    if(api.frame>=api.sheet.end-1e-7){api.frame=api.sheet.end;api.playing=false}
   }
  }
  if(count)finish(count*dt)
 }
 api.cache=createAnchorCache(api,kernel,blocked,restore,step,finish,report);
 return api
}
