 // Use the authored PMX shape, so the lower teeth and lip follow the
 // same opening. Only the delta is skinned here (no bone translation).
 function makeMorph(rows,maxTravel=.2){
  if(!rows?.length)return null;
  const peak=rows.reduce((v,[i,x,y,z])=>Math.max(v,Math.hypot(x,y,z)),0);
  if(peak*rig.scale<.001||peak*rig.scale>maxTravel)return null;
  const mobile=new Set();
  let anchor=-1,score=-Infinity;
  for(const [i,x,y,z] of rows){
   const amount=Math.hypot(x,y,z)/peak;
   if(amount<.12)continue;
   mobile.add(i);
   const rank=amount*.06+data[i*16+2]-Math.abs(data[i*16])*.5;
   if(rank>score){anchor=i;score=rank}
  }
  const state={x:0,v:0,target:0,point:()=>pt(anchor),hits:h=>h?.ids.some(i=>mobile.has(i)),
   get moving(){return state.x!==state.target||state.v!==0},
   step(dt){
    const relax=state.target===0,k=relax?115:820;
    if(relax&&state.v>0)state.v=0;
    state.v=(state.v+dt*k*(state.target-state.x))/(1+dt*(relax?21:52)+dt*dt*k);
    state.x=clamp(state.x+dt*state.v,0,1);
    if(Math.abs(state.target-state.x)<.0001&&Math.abs(state.v)<.003){state.x=state.target;state.v=0}
   },
   draw(){
    if(!state.x)return;
    if(kernel)return kernel.morph(rows,pose,out,rig.scale,state.x);
    for(const [i,x,y,z] of rows)for(let k=0;k<4;k++){
     const j=i*16+k,w=data[j+12]*rig.scale*state.x,b=data[j+8]*16;
     if(!w||b>=pose.length)continue;
     for(let axis=0;axis<3;axis++)
      out[i*4+axis]+=w*(x*pose[b+axis]+y*pose[b+4+axis]+z*pose[b+8+axis])
    }
   }
  };
  return state
 }
 let preset=null,presetName='';
 function setPreset(name){
  // Some eye symbols travel from inside the head to the face.
  const shape=name?makeMorph(model.presets?.get(name),.45):null;
  if(name&&!shape)return false;
  preset=shape;presetName=name;
  if(shape)shape.x=1;
  for(const m of mats)if(m.expressionLayer)m.color[3]=shape?1:0;
  display(lastLive);return true
 }
 const jaw=makeMorph(model.jaw);
 // A mouth corner is the patch most strongly shared by a side's three
 // authored motions. Its position follows the actual head pose and skin.
 const corners=[],expressions=[];
 for(const side of ['left','right']){
  const shapes={},scores=new Map();
  for(const kind of ['smile','frown','stretch']){
   const rows=model.corners?.['mouth'+kind+side],shape=makeMorph(rows);
   if(!shape)continue;
   shapes[kind]=shape;expressions.push(shape);
   for(const [id,x,y,z] of rows)if(headMask[id])
    scores.set(id,(scores.get(id)||0)+Math.hypot(x,y,z))
  }
  let anchor=-1,best=0;
  for(const [i,w] of scores)if(w>best){anchor=i;best=w}
  if(anchor<0)continue;
  const sign=rest(anchor)[0]>=rig.top.r[0]?1:-1;
  if(shapes.stretch){
   // Some authored "stretch" shapes retract the corner while barely
   // widening it. Only supply the missing lateral travel and cancel a
   // small downward bias, fading out along the authored lip region.
   const row=model.corners['mouthstretch'+side].find(r=>r[0]===anchor);
   const halfWidth=Math.abs(rest(anchor)[0]-rig.top.r[0]);
   const missing=clamp(.24*halfWidth-sign*(row?.[1]||0)*rig.scale,0,.011);
   const lift=clamp(-(row?.[2]||0)*rig.scale,0,.005);
   const center=rest(anchor),sigma=clamp(.6*halfWidth,.016,.04);
   const weights=[];
   for(const [id,w] of scores){
    const delta=sub(rest(id),center);
    const weight=Math.min(1,3*w/best)*Math.exp(-.5*dot(delta,delta)/(sigma*sigma));
    if(weight>.001)weights.push([id,weight])
   }
   // Compress just the local lip patch. Reversing the full authored
   // stretch morph could also pull teeth and interior geometry forward.
   const travel=Math.min(.21*halfWidth,.009);
   const inward=makeMorph(weights.map(([id,w])=>[id,-sign*travel*w/rig.scale,0,0]));
   if(inward){shapes.inward=inward;expressions.push(inward)}
   const draw=shapes.stretch.draw;
   shapes.stretch.draw=()=>{
    const strength=shapes.stretch.x;if(!strength)return;
    draw();
    const [outward,vertical]=axes();
    const offset=add(mul(outward,missing),mul(vertical,lift));
    for(const [id,w] of weights)for(let k=0;k<3;k++)out[id*4+k]+=strength*w*offset[k]
   }
  }
  const label=side==='left'?'左嘴角':'右嘴角';
  const point=()=>pt(anchor);
  function set(x,y){
   const scale=1/Math.max(1,(shapes.inward?Math.abs(x):Math.max(x,0))+Math.abs(y));
   if(shapes.inward)shapes.inward.target=Math.max(0,-x)*scale;
   if(shapes.smile)shapes.smile.target=Math.max(0,y)*scale;
   if(shapes.frown)shapes.frown.target=Math.max(0,-y)*scale;
   if(shapes.stretch)shapes.stretch.target=Math.max(0,x)*scale
  }
  function axes(){
   const R=rig.active[data[anchor*16+8]]?.rotation;
   return R?[mul(R[0],sign),R[1]]:[[sign,0,0],[0,1,0]]
  }
  corners.push({label,point,axes,shapes,set,anchor})
 }
 // Locate eyelid and brow handles from the authored motion fields.
 // Prefer the front-facing rim to interior eyeball vertices and helpers.
 const upper=[],fields=model.upper||{};
 for(const side of ['left','right']){
  const prefix=side==='left'?'左':'右';
  const blink=fields['eyeblink'+side],wide=fields['eyewide'+side],squint=fields['eyesquint'+side];
  const down=fields['browdown'+side],outer=fields['browouterup'+side];
  if(!blink&&!down&&!outer)continue;
  const pivot=blink||down||outer;
  const strongest=pivot.reduce((a,b)=>Math.abs(a[2])>Math.abs(b[2])?a:b);
  const sign=rest(strongest[0])[0]>=rig.top.r[0]?1:-1;
  const inner=fields.browinnerup?.filter(([i])=>sign*(rest(i)[0]-rig.top.r[0])>.003);
  const local=([i])=>headMask[i]&&sign*(rest(i)[0]-rig.top.r[0])>.01;
  function anchorOf(rows,dir,lateral=0){
   let best=-Infinity,id=-1;
   for(const row of rows||[]){
    if(!local(row)||row[2]*dir<=0)continue;
    const [i,,y]=row,p=rest(i);
    const score=dir*y*rig.scale+.16*(p[2]-rig.top.r[2])+lateral*sign*(p[0]-rig.top.r[0]);
    if(score>best){best=score;id=i}
   }
   return id
  }
  function control(kind,label,id,positive,negative,secondary){
   if(id<0)return;
   const center=rest(id),shapes={};
   const brow=kind==='brow',radius=brow?.027:.023;
   // Smooth, bounded horizontal pull shared by overlapping skin, lashes
   // and trim. The PMX vertical shapes still control closure and widening.
   const horizontal=volumePatch(center,radius,headIds).map(([i,w])=>[i,w*sign*(brow?.011:.009)/rig.scale,0,0]);
   // Some wide-eye shapes only move the upper lid. Complete the small
   // missing pull locally, keeping both surfaces of the rim together.
   function vertical(rows,dir){
    const height=(rows?.find(r=>r[0]===id)?.[2]||0)*rig.scale*dir;
    const extra=clamp(.006-height,0,.012);
    if(extra<.0005)return rows;
    return [...(rows||[]),...horizontal.map(([i,x])=>[i,0,x*dir*sign*extra/(brow?.011:.009),0])]
   }
   const motions={raise:vertical(positive,1),lower:vertical(negative,-1),outerUp:secondary,out:horizontal,
    inward:horizontal.map(([i,x])=>[i,-x,0,0])};
   for(const [key,rows] of Object.entries(motions)){
    const m=makeMorph(rows);if(!m)continue;
    shapes[key]=m;expressions.push(m)
   }
   const point=()=>pt(id);
   function axes(){
    const R=rig.active[data[id*16+8]]?.rotation;
    return R?[mul(R[0],sign),R[1]]:[[sign,0,0],[0,1,0]]
   }
   function set(x,y){
    x=clamp(x,-1,1);y=clamp(y,-1,1);
    const lift=secondary?clamp(.36+.4*x,0,.8):0;
    const weights={raise:Math.max(y,0)*(1-lift),outerUp:Math.max(y,0)*lift,
     lower:Math.max(-y,0),out:Math.max(x,0),inward:Math.max(-x,0)};
    for(const [k,m] of Object.entries(shapes))m.target=weights[k]
   }
   upper.push({kind,label:prefix+label,point,axes,shapes,set,anchor:id})
  }
  if(blink){
   control('lid','上眼睑',anchorOf(blink,-1),wide,blink);
   control('rim','下眼睑',anchorOf(blink,1,.46),squint||blink,wide)
  }
  if(outer||down){
   let anchor=anchorOf(inner,1);
   if(anchor<0)anchor=anchorOf(outer,1);
   if(anchor<0)anchor=anchorOf(down,-1);
   control('brow','眉毛',anchor,inner||outer,down,inner&&outer)
  }
 }
 const handles=[...corners,...upper];
 const idleEyes=[makeMorph(fields.eyeblinkleft),makeMorph(fields.eyeblinkright)].filter(Boolean);
 if(!idleEyes.length){
  const both=makeMorph(model.presets?.get('闭眼'));
  if(both)idleEyes.push(both)
 }
 const morphs=jaw?[jaw,...expressions]:expressions;
