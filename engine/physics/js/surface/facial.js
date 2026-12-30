 // Only explicitly local channels enter the inverse solve. A visual
 // symbol can share the same vertices but must never follow a grab.
 const faceSlots=new Map();
 for(const entry of model.expressionCatalog||[])if(entry.primary&&entry.key)
  faceSlots.set(entry.slot,model.presets.get(entry.key));
 const sideRows=(rows,sign)=>rows?.filter(([i])=>headMask[i]&&sign*(data[i*16]-rig.top.r[0])>.003);
 const cornerFields={...model.corners},fields={...model.upper};
 for(const side of ['left','right']){
  const sign=side==='left'?1:-1;
  for(const stem of ['mouthsmile','mouthfrown','mouthstretch'])
   if(!cornerFields[stem+side])cornerFields[stem+side]=sideRows(faceSlots.get(stem),sign);
  for(const [stem,slot] of [['eyeblink','blink'],['browdown','browdown'],['browouterup','browup']]){
   const rows=sideRows(faceSlots.get(slot),sign);
   if(!fields[stem+side]&&rows?.length)fields[stem+side]=rows
  }
 }
 const localChannels=[],channelsBySlot=new Map();
 function faceChannel(slot){
  if(channelsBySlot.has(slot))return channelsBySlot.get(slot);
  const rows=faceSlots.get(slot);
  if(!rows)return null;
  const shape=makeMorph(rows,.095);
  if(!shape)return null;
  const channel={slot,shape,rows,requests:new Map()};
  channelsBySlot.set(slot,channel);localChannels.push(channel);
  expressions.push(shape);return channel
 }
 // Mean authored displacement over a small patch. Disconnected teeth
 // or helpers far behind the surface cannot determine the direction.
 function localMotion(rows,anchor){
  const p=rest(anchor);
  let sx=0,sy=0,sz=0,total=0;
  for(const [i,x,y,z] of rows){
   if(!headMask[i])continue;
   const j=16*i,dist=(data[j]-p[0])**2+(data[j+1]-p[1])**2+(data[j+2]-p[2])**2;
   if(dist>.0016)continue;
   const w=Math.exp(-dist/.00042);
   sx+=x*w;sy+=y*w;sz+=z*w;total+=w
  }
  return mul([sx,sy,sz],rig.scale/Math.max(total,1))
 }
 function bindField(handle,slots){
  const samples=[];
  for(const slot of slots){
   const channel=faceChannel(slot);
   if(!channel)continue;
   const delta=localMotion(channel.rows,handle.anchor);
   if(len(delta)<.00065)continue;
   samples.push({channel,delta,weight:0});
   handle.shapes[slot]=channel.shape
  }
  if(!samples.length)return;
  function send(sample,value){
   const {requests,shape}=sample.channel;
   sample.weight=value;
   if(value)requests.set(handle,value);else requests.delete(handle);
   shape.target=0;
   for(const v of requests.values())shape.target=Math.max(shape.target,v)
  }
  const original=handle.set;
  handle.set=(x,y)=>{
   if(!x&&!y)for(const s of samples)send(s,0);
   original(x,y)
  };
  // Bounded ridge fit to the screen-plane motion. Project through the
  // current head frame, so depth channels work from the side as well.
  handle.fit=(x,y,right,up)=>{
   const R=rig.cranium.rotation;
   const magnitude=Math.hypot(x,y);
   if(!magnitude){for(const s of samples)send(s,0);return}
   const scale=Math.min(1,1/magnitude);
   let rx=x*scale,ry=y*scale;
   for(const s of samples){
    const d=applyR(R,s.delta),size=Math.max(.006,len(d));
    s.x=dot(right,d)/size;s.y=dot(up,d)/size;
    s.w=s.weight;rx-=s.w*s.x;ry-=s.w*s.y
   }
   for(let pass=0;pass<6;pass++)for(const s of samples){
    rx+=s.w*s.x;ry+=s.w*s.y;
    s.w=clamp((rx*s.x+ry*s.y+.07*s.weight)/(.23+s.x*s.x+s.y*s.y),0,1);
    rx-=s.w*s.x;ry-=s.w*s.y
   }
   const sum=samples.reduce((n,s)=>n+s.w,0);
   const gain=handle.kind==='patch'?1:.42;
   for(const s of samples)send(s,gain*s.w/Math.max(1,sum))
  }
 }
 function buildFacePatches(){
  const patches=[];
  for(const side of ['left','right']){
   const suffix=side==='left'?'左':'右';
   const corner=corners.find(h=>h.label===suffix+'嘴角');
   if(corner)bindField(corner,['mouthpucker','mouthfunnel','mouthleft','mouthright',
    'mouthrollupper','mouthrolllower','mouthshrugupper','mouthshruglower','mouthnarrow',
    'mouthdimple'+side,'mouthupperup'+side,'mouthlowerdown'+side,'mouthpress'+side]);
   for(const [stem,title,slots] of [
    ['cheeksquint','脸颊',['cheeksquint'+side,'cheekpuff','mouthdimple'+side]],
    ['nosesneer','鼻翼',['nosesneer'+side,'mouthupperup'+side]]
   ]){
    const rows=faceSlots.get(stem+side)||(stem==='cheeksquint'?sideRows(faceSlots.get('cheekpuff'),side==='left'?1:-1):null);
    if(!rows)continue;
    const rim=stem==='cheeksquint'?upper.find(h=>h.label===suffix+'下眼睑'):null;
    const lid=rim?rest(rim.anchor):null;
    let id=-1,best=0;
    for(const [i,x,y,z] of rows){
     if(!headMask[i]||data[i*16+2]<rig.top.r[2])continue;
     // Keep the cheek reachable even when its strongest vertex is on the lower lid.
     const separation=lid?Math.hypot(data[i*16]-lid[0],data[i*16+1]-lid[1]):.025;
     const score=Math.hypot(x,y,z)*clamp(separation/.025,.15,1);
     if(score>best){id=i;best=score}
    }
    if(id<0)continue;
    const sign=data[id*16]>=rig.top.r[0]?1:-1;
    const h={kind:'patch',label:suffix+title,anchor:id,point:()=>pt(id),shapes:{},set:()=>{},
     axes:()=>[mul(rig.cranium.rotation[0],sign),rig.cranium.rotation[1]]};
    bindField(h,slots);
    if(h.fit)patches.push(h)
   }
  }
  if(jaw){
   const h={anchor:jaw.anchor,shapes:{},set:()=>{}};
   bindField(h,['jawleft','jawright','jawforward','mouthleft','mouthright','mouthpucker','mouthfunnel',
    'mouthlowerdownleft','mouthlowerdownright','mouthclose','mouthrolllower','mouthshruglower']);
   jaw.fit=h.fit;jaw.release=()=>h.set(0,0)
  }
  return patches
 }
 // A custom name gets a handle only on explicit opt-in. Use the peak
 // of the visible motion field, never a hard-coded face coordinate.
 const customFields=new Map();
 function inspectField(key){
  const entry=model.expressionCatalog?.find(m=>m.key===key);
  if(!entry||entry.group==='视线'||entry.group==='特殊'||entry.mode==='special')return null;
  const rows=model.presets.get(key);
  if(!rows?.length||rows.length>32000)return null;
  let peak=0,total=0,local=0,anchor=-1;
  for(const [i,x,y,z] of rows){
   const norm=Math.hypot(x,y,z)*rig.scale;
   if(norm>.065)return null;
   total+=norm;
   if(!headMask[i])continue;
   local+=norm;
   if(norm>peak){peak=norm;anchor=i}
  }
  if(peak<.001||local<total*.85)return null;
  const delta=localMotion(rows,anchor);
  if(len(delta)<.00065)return null;
  return {anchor,delta,label:entry.label}
 }
 function configureFields(keys){
  for(const h of customFields.values()){
   handles.splice(handles.indexOf(h),1);
   morphs.splice(morphs.indexOf(h.shape),1)
  }
  customFields.clear();customIndex.clear();
  if(!Array.isArray(keys))return;
  for(const key of keys.slice(0,24)){
   if(customFields.has(key))continue;
   const field=inspectField(key);
   if(!field)continue;
   const {anchor,delta,label}=field;
   const shape=makeMorph(model.presets.get(key),.065);
   if(!shape)continue;
   const h={anchor,label,shape,kind:'patch',custom:true,shapes:{custom:shape},
    axes:()=>[rig.cranium.rotation[0],rig.cranium.rotation[1]],point:()=>pt(anchor),
    set:(x,y)=>{if(!x&&!y)shape.target=0},
    fit:(x,y,right,up)=>{
     const d=applyR(rig.cranium.rotation,unit(delta));
     shape.target=clamp(x*dot(right,d)+y*dot(up,d),0,1)
    }};
   indexRegion(customIndex,h,shape);
   handles.unshift(h);morphs.push(shape);customFields.set(key,h)
  }
 }
