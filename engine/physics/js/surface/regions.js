 // Index authored motion in the normalized rest mesh, before the first
 // frame. Retain signed displacement, not just a binary "lip" mask.
 const lipIndex=new Map(),regionIndex=new Map(),customIndex=new Map();
 const lipChannels=[],lipSeam=new Map();
 const lipCell=(x,y,z)=>((x+2048)*4096+y+2048)*4096+z+2048;
 let remainingRows=320000;
 function indexLip(slot,shape,rows){
  if(!shape||!rows?.length||rows.length>remainingRows)return;
  remainingRows-=rows.length;
  const channel={slot,shape,rows,requests:new Map()};
  lipChannels.push(channel);
  const peak=shape.peak*rig.scale;
  for(const row of rows){
   const [i,x,y,z]=row;
   if(!headMask[i])continue;
   const magnitude=Math.hypot(x,y,z)*rig.scale;
   if(magnitude<.0002)continue;
   let list=lipIndex.get(i);
   if(!list){list=[];lipIndex.set(i,list)}
   list.push({channel,row,strength:magnitude/peak});
   // A closed upper and lower lip can have disconnected topology.
   // Keep a local sample of the actual opening motion on the lower lip.
   if(shape===jaw&&-y*rig.scale>Math.max(.002,peak*.42)){
    const p=rest(i),key=lipCell(Math.floor(p[0]/.014),Math.floor(p[1]/.014),Math.floor(p[2]/.014));
    const old=lipSeam.get(key);
    if(!old||old.row[2]>y)lipSeam.set(key,{p,row,channel})
   }
  }
 }
 function indexRegion(map,h,shape){
  if(!shape)return;
  for(const [i,x,y,z] of shape.rows){
   if(!headMask[i])continue;
   const sign=data[i*16]-rig.top.r[0];
   if(h.shapes.cheekpuff===shape&&sign*(data[h.anchor*16]-rig.top.r[0])<0)continue;
   // Blinks also lift the cheeks. Use the eyelid patch for the strongest
   // selection signal, and keep remote blink displacement secondary.
   const localLid=(h.kind==='lid'||h.kind==='rim')&&h.shapes.out!==shape&&h.shapes.inward!==shape;
   const score=Math.hypot(x,y,z)/shape.peak*(localLid?.38:1);
   if(score<.09)continue;
   const prev=map.get(i);
   if(!prev||score>prev.score)map.set(i,{h,score})
  }
 }
 function compileRegions(){
  indexLip('jawopen',jaw,model.jaw);
  for(const side of ['left','right']){
   const handle=corners.find(h=>h.label===(side==='left'?'左嘴角':'右嘴角'));
   for(const stem of ['smile','frown','stretch']){
    const slot='mouth'+stem+side;
    indexLip(slot,handle?.shapes[stem],cornerFields[slot])
   }
  }
  for(const [slot,rows] of faceSlots){
   if(rows===model.jaw||rows.length>remainingRows)continue;
   if(!/^(mouth|jaw|vowel)/.test(slot)||/^mouth(smile|frown|stretch)/.test(slot))continue;
   // mouthClose is a correction driven together with jawOpen in many
   // exports. By itself it can invert the lips on a neutral face.
   if((slot==='mouthclose'&&jaw)||(slot==='vowela'&&faceSlots.has('jawopen')))continue;
   const channel=faceChannel(slot);
   if(channel)indexLip(slot,channel.shape,rows)
  }
  for(const h of handles){
   if(!h.kind)continue;
   if(h.kind==='patch'){
    for(const [slot,shape] of Object.entries(h.shapes)){
     if(slot.startsWith('nose')||slot.startsWith('cheek'))indexRegion(regionIndex,h,shape)
    }
   }else for(const shape of Object.values(h.shapes))indexRegion(regionIndex,h,shape)
  }
 }
 function localRegion(hit,map,exclude){
  const scores=new Map();
  let best=null,score=0;
  for(let k=0;k<hit.ids.length;k++){
   const item=map.get(hit.ids[k]);
   if(!item||item.h===exclude?.source)continue;
   const v=(scores.get(item.h)||0)+item.score*hit.w[k];
   scores.set(item.h,v);
   if(v>score){score=v;best=item.h}
  }
  return score>=.18?{h:best,score}:null
 }
 function lipSeamMotion(hit){
  if(!lipSeam.size)return null;
  const p=blend(hit,rest),ix=Math.floor(p[0]/.014),iy=Math.floor(p[1]/.014),iz=Math.floor(p[2]/.014);
  let nearest=null,best=.014;
  for(let x=ix-1;x<=ix+1;x++)for(let y=iy-1;y<=iy+1;y++)for(let z=iz-1;z<=iz+1;z++){
   const entry=lipSeam.get(lipCell(x,y,z));
   if(!entry||p[1]<entry.p[1]-.002)continue;
   const d=len(sub(p,entry.p));
   if(d<best){best=d;nearest=entry}
  }
  return nearest
 }
 function faceRegion(hit,exclude=null){
  if(!hit||!onHead(hit))return null;
  // A mask may also carry authored smile and cheek keys. A direct
  // grab of the cover should still load the head, not pull those keys.
  if(maskIds.size&&hit.ids.reduce((w,i,k)=>w+(maskIds.has(i)?hit.w[k]:0),0)>=.5)return null;
  const point=()=>blend(hit,pt);
  const custom=localRegion(hit,customIndex,exclude);
  if(custom)return {...custom.h,source:custom.h,point};
  const other=localRegion(hit,regionIndex,exclude);
  const samples=new Map();
  let strength=0,cornerStrength=0,opening=0;
  for(let k=0;k<hit.ids.length;k++){
   const items=lipIndex.get(hit.ids[k]);
   if(!items)continue;
   const weight=hit.w[k];
   for(const {channel,row,strength:q} of items){
    if(manualRows.has(channel.rows))continue;
    let s=samples.get(channel);
    if(!s){s={channel,delta:[0,0,0],score:0,w:0};samples.set(channel,s)}
    for(let j=0;j<3;j++)s.delta[j]+=row[j+1]*rig.scale*weight;
    s.score+=weight*q;strength=Math.max(strength,s.score);
    if(channel.shape===jaw)opening=s.score;
    if(channel.slot.startsWith('mouthsmile')||channel.slot.startsWith('mouthfrown'))
     cornerStrength=Math.max(cornerStrength,s.score)
   }
  }
  // At a mouth corner, strong smile/frown motion outranks cheek inflation.
  if(other&&other.score>strength&&cornerStrength<.65&&opening<.4)return {...other.h,source:other.h,point};
  const near=cornerStrength<.4&&jaw&&!manualRows.has(model.jaw)?lipSeamMotion(hit):null;
  if(strength<.14&&!near)return null;
  if(near&&!manualRows.has(near.channel.rows)){
   const old=samples.get(near.channel);
   if(!old||old.score<.25){
    const [,x,y,z]=near.row;
    samples.set(near.channel,{channel:near.channel,delta:mul([x,y,z],rig.scale),score:.5,w:0})
   }
  }
  const active=[],shapes={};
  for(const s of samples.values())if(s.score>=.08&&len(s.delta)>.00045){
   active.push(s);shapes[s.channel.slot]=s.channel.shape
  }
  if(!active.length)return null;
  return lipControl(active,shapes,point)
 }
 function lipControl(active,shapes,point){
  const handle={kind:'lip',label:'嘴部',point,shapes,
   axes:()=>[rig.cranium.rotation[0],rig.cranium.rotation[1]]};
  function send(s,w){
   const {requests,shape}=s.channel;
   s.w=w;
   if(w)requests.set(handle,w);else requests.delete(handle);
   shape.target=0;
   for(const v of requests.values())shape.target=Math.max(shape.target,v)
  }
  handle.set=(x,y)=>{if(!x&&!y)for(const s of active)send(s,0)};
  // The admissible displacement is the convex hull of zero and the
  // authored offsets at this exact barycentric contact. Frank-Wolfe
  // keeps every iterate feasible, including unreachable pointer goals.
  handle.dragMeters=(dx,dy,right,up)=>{
   if(Math.hypot(dx,dy)<1e-7){handle.set(0,0);return}
   let px=0,py=0;
   for(const s of active){
    const d=applyR(rig.cranium.rotation,s.delta);
    s.x=dot(right,d);s.y=dot(up,d);
    s.penalty=.000004/Math.max(.12,s.score);
    s.next=s.w;px+=s.x*s.w;py+=s.y*s.w
   }
   for(let pass=0;pass<12;pass++){
    let best=null,min=0;
    for(const s of active){
     const g=(px-dx)*s.x+(py-dy)*s.y+s.penalty*(s.next-.35*s.w);
     if(g<min){min=g;best=s}
    }
    const vx=(best?best.x:0)-px,vy=(best?best.y:0)-py;
    let numerator=(dx-px)*vx+(dy-py)*vy,denominator=vx*vx+vy*vy;
    for(const s of active){
     const dw=(s===best?1:0)-s.next;
     numerator-=s.penalty*(s.next-.35*s.w)*dw;
     denominator+=s.penalty*dw*dw
    }
    const t=clamp(numerator/Math.max(denominator,1e-14),0,1);
    if(t<.00001)break;
    px+=t*vx;py+=t*vy;
    for(const s of active)s.next+=t*((s===best?1:0)-s.next)
   }
   for(const s of active)send(s,s.next)
  };
  return handle
 }
 compileRegions();
