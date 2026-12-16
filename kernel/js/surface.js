"use strict";
// A contact stores triangle coordinates. Both the renderer and probe see
// the same displacement, applied after the PMX skin transform.
function hybridSurface(model,rig,images=[],alphaMasks=null){
 const {nv,data,faces,mats}=model;
 const base=new Float32Array(3*nv),out=new Float32Array(4*nv);
 const material=new Int32Array(nv).fill(-1),fabric=new Uint8Array(nv);
 const mask=alphaMasks||images.map(img=>{
  if(!img||typeof document==='undefined')return null;
  const c=document.createElement('canvas');c.width=c.height=512;
  const g=c.getContext('2d');g.drawImage(img,0,0,512,512);
  return g.getImageData(0,0,512,512).data
 });
 const links=new Int32Array(faces.length*2),to=new Uint32Array(links.length),heads=new Int32Array(nv).fill(-1);
 let edge=0;
 function join(a,b){links[edge]=heads[a];to[edge]=b;heads[a]=edge++}
 // Material names are hints. Untagged meshes can still form a contact
 // when two disconnected, similarly oriented surfaces are close together.
 const layers=mats.map(m=>{
  if(rig.ball||m.color[3]<.12||m.expressionLayer)return 0;
  const name=(m.label+' '+(m.english||'')).normalize('NFKC');
  if(/inner|underwear|undershirt|衬衫|襯衫|内衣|下着|インナー/i.test(name))return 2;
  if(/jacket|pant|hood|vest|topzip|scarf|cloth|dress|skirt|coat|shorts|trouser|sleeve|sweater|uniform|outfit|blouse|sock|stocking|tights|garment|衣|服|袖|裙|裤|褲|袜|襪|布料|スカート|マフラー|ズボン|タイツ|ジャケット|コート|セーター|ソックス|上着/i.test(name))return 3;
  if(/shirt|シャツ/i.test(name))return 2;
  if(/skin|body|肌|素体|素體|身体|身體|皮肤|皮膚|ボディ/i.test(name))return 1;
  if(/hair|face|eye|lip|mouth|tooth|teeth|tongue|lash|brow|horn|wing|tail|paw|claw|shoe|boot|glove|glass|mask|emo[-_]|emotion|髪|髮|头发|顔|脸|眼|瞳|睫|眉|口|歯|舌|肉球|肉垫|肉墊|掌垫|足裏|手套|手袋|鞋|靴|尻尾|尾巴/i.test(name))return 0;
  return -1
 });
 const fabrics=new Set(mats.filter((m,i)=>layers[i]>=2));
 const isCloth=m=>fabrics.has(m);
 mats.forEach((m,mi)=>{
  if(m.color[3]<.12)return;
  const cloth=isCloth(m);
  for(let j=m.start;j<m.start+m.size;j+=3){
   for(let k=0;k<3;k++){
    const a=faces[j+k],b=faces[j+(k+1)%3];
    join(a,b);join(b,a);material[a]=mi;if(cloth)fabric[a]=1
   }
  }
 });
 function skin(m){
  if(kernel)return kernel.skin(m,base);
  for(let i=0,j=0,l=0;i<nv;i++,j+=16,l+=3){
   const x=data[j],y=data[j+1],z=data[j+2];let X=0,Y=0,Z=0;
   for(let k=0;k<4;k++){
    const w=data[j+12+k],b=data[j+8+k]*16;if(!w||b>=m.length)continue;
    X+=w*(x*m[b]+y*m[b+4]+z*m[b+8]+m[b+12]);
    Y+=w*(x*m[b+1]+y*m[b+5]+z*m[b+9]+m[b+13]);
    Z+=w*(x*m[b+2]+y*m[b+6]+z*m[b+10]+m[b+14])
   }
   base[l]=X;base[l+1]=Y;base[l+2]=Z
  }
 }
 function pt(i){return [base[i*3]+out[i*4],base[i*3+1]+out[i*4+1],base[i*3+2]+out[i*4+2]]}
 function rest(i){return [data[i*16],data[i*16+1],data[i*16+2]]}
 const pick=meshPicker(model,base,out,mask);
 function blend(h,read){return h.ids.reduce((p,i,k)=>add(p,mul(read(i),h.w[k])),[0,0,0])}
 // PMX often splits the lips, lining, teeth and tongue into disconnected
 // meshes. Find layers by their shared head segment, including child bones.
 // Independently simulated strands and garments keep their own contacts.
 const headMask=new Uint8Array(nv),headIds=[];
 if(!rig.ball)for(let i=0;i<nv;i++){
  if(material[i]<0||fabric[i])continue;
  let weight=0;
  for(let k=0;k<4;k++){
   const j=i*16+k;
   if(rig.active[data[j+8]]?.b===rig.top)weight+=data[j+12]
  }
  if(weight>=.5){headMask[i]=1;headIds.push(i)}
 }
 function onHead(h){return h.ids.reduce((sum,i,k)=>sum+h.w[k]*headMask[i],0)>=.5}
 // The face deformation mask also covers the neck. A pat requires
 // actual skull weights, even if a hand or collar is in front of it.
 function petTarget(h){
  if(!rig.cranium||!onHead(h))return false;
  let weight=0;
  for(let k=0;k<3;k++){
   const j=h.ids[k]*16;
   for(let i=j+8;i<j+12;i++)if(rig.active[data[i]]===rig.cranium)weight+=h.w[k]*data[i+4]
  }
  return weight>=.5
 }
 // A continuous rest-space displacement preserves narrow gaps and UV seams.
 // Bound the gradient by limiting compression and shear relative to radius.
 function volumePatch(center,sigma,ids,core=0){
  const result=[],inv=1/(sigma*sigma),cut=Math.exp(-8),extent2=(4*sigma+core)**2;
  for(const id of ids){
   const l=id*16;
   const r2=(center[0]-data[l])**2+(center[1]-data[l+1])**2+(center[2]-data[l+2])**2;
   if(r2>=extent2)continue;
   // At pad seams, differently tessellated glove and skin triangles
   // must translate together under the central contact area.
   const d2=(core?Math.max(0,Math.sqrt(r2)-core)**2:r2)*inv;
   result.push([id,(Math.exp(-.5*d2)-cut)/(1-cut)])
  }
  return result
 }
 const headLimit=radius=>Math.min(.012,radius*.30);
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
 // Layered materials share a field in the reference pose. Other probes
 // follow mesh edges so they cannot jump across disconnected components.
 const stamp=new Uint32Array(nv),queue=new Uint32Array(nv);let visit=0;
 function patch(hit,sigma){
  const center=blend(hit,rest),result=[];let n=0;visit++;
  if(onHead(hit))return volumePatch(center,sigma,headIds);
  if(layerMaterials.has(hit.m))return volumePatch(center,sigma,layerIds,padMaterials.has(hit.m) ? .018 : 0);
  for(const id of hit.ids){stamp[id]=visit;queue[n++]=id}
  for(let j=0;j<n;j++){
   const id=queue[j],l=id*16;
   const d2=(center[0]-data[l])**2+(center[1]-data[l+1])**2+(center[2]-data[l+2])**2;
   if(d2>9*sigma*sigma&&j>=3)continue;
   result.push([id,Math.exp(-.5*d2/(sigma*sigma))]);
   for(let e=heads[id];e>=0;e=links[e]){
    const next=to[e];if(stamp[next]===visit)continue;
    stamp[next]=visit;queue[n++]=next
   }
  }
  return result
 }
 // Attach a sample to either a physical segment or the shared support at
 // a hinge. The virtual support adds no mass and no second contact impulse.
 const virtual=rig.limits.map(t=>({a:t.b,b:t.b,r:t.b.radius,joint:t}));
 function support(h){
  const center=blend(h,rest);
  if(rig.ball)return {weights:[[rig.top,1]],limit:.115,label:'球体',joint:false};
  if(onHead(h))return {weights:[[rig.top,1]],limit:headLimit(settings.radius),label:rig.top.label,head:true,joint:false};
  let best=Infinity,selected,t,dist;
  for(const c of [...rig.capsules,...virtual]){
   const u=sub(c.b.r,c.a.r),v=sub(center,c.a.r),f=clamp(dot(u,v)/(dot(u,u)||1),0,1);
   const d=len(sub(v,mul(u,f))),cost=d-c.r*(c.joint?1.22:1);
   if(cost<best){best=cost;selected=c;t=f;dist=d}
  }
  const {a,b,r,joint}=selected;
  const weights=joint?[[joint.a,.16],[joint.b,.68],[joint.c,.16]]:a===b?[[a,1]]:[[a,1-t],[b,t]];
  const flexible=rig.chains.flatMap(c=>c.nodes.slice(1)).find(p=>len(sub(p.r,center))<p.radius+.026);
  if(flexible&&best>-.015)return {weights:[[flexible,1]],limit:.018,label:flexible.label,joint:false};
  const limit=clamp(dist-r*(joint ? .84 : .62),.006,joint ? .024 : .065);
  return {weights,limit,label:joint?a.label+' · 关节支撑':a.label,joint:!!joint}
 }
 // Distribute the contact force once. An equal/opposite pair transfers
 // the off-axis moment to the nearest non-collinear support particles.
 // Tangential travel first takes up the soft patch's compliance. Only
 // excess displacement reaches the skeleton, never a stationary press.
 function stroke(hit,previous,delta,strength=1){
  const n=hit.normal;
  const d=add(previous,delta);
  const shear=sub(d,mul(n,dot(n,d))),distance=len(shear);
  const slack=clamp(settings.radius*.55,.036,.065);
  const stored=mul(shear,Math.min(1,slack/(distance||1)));
  const excess=Math.min(.065,Math.max(0,distance-slack));
  if(excess>.00001){
   const patch=support(hit);
   if(!patch.weights.every(([q])=>rig.pose.fixed.has(q))){
    drive(patch,hit.p,mul(shear,excess*1920*strength/distance),1/120,true);
    return {stored,pushed:true}
   }
  }
  return {stored,pushed:false}
 }
 function nudge(hit,dir,strength=1){
  const patch=support(hit);
  // A tap presses the surface briefly even if down and up straddle no
  // physics frame. Keep it independent of the current left-hand grab.
  if(!hook){
   const pulse=start(hit);
   pulse.stroke=true;pulse.pressureScale=1.18*strength;pulse.remaining=.084*Math.sqrt(strength);
   pulse.x=Math.min(.001,pulse.s.limit);
   pulse.palm=null;
   retire(pulse);hook=null
  }
  if(patch.weights.every(([q])=>rig.pose.fixed.has(q)))return false;
  drive(patch,hit.p,mul(dir,(rig.ball?90:195)*strength),1/120,true);
  return true
 }
 function drive(s,p,f,dt,rolling=false){
  if(rig.ball){rig.press(p,f,dt);return}
  // A force couple rotates the segment without also translating it.
  const linear=rolling?mul(f,.52):f;
  let center=[0,0,0];
  function apply(q,force){
   if(q.w)q.old=sub(q.old,mul(force,dt*dt*q.w))
  }
  for(const [q,w] of s.weights){center=add(center,mul(q.p,w));apply(q,mul(linear,w))}
  const pivot=s.weights[0][0];
  if(pivot.soft)return;
  let torque=cross(sub(p,center),f);
  if(rolling)torque=mul(torque,Math.min(1.6,(s.head?13:39)/(len(torque)||1)));
  if(s.head)torque=rig.turnHead(torque,dt);
  for(const q of rig.body){
   const arm=sub(q.p,pivot.p),d=dot(arm,arm);
   if(d<.016||d>.24)continue;
   const couple=mul(cross(torque,arm),1/d);
   apply(q,couple);apply(pivot,mul(couple,-1));torque=sub(torque,cross(arm,couple));
   if(len(torque)<.0001)break
  }
 }
 // A coarse cloth graph follows the PMX skin. Each sample has a local
 // displacement, a compliant attachment, gravity and neighbour stretch.
 const nodes=[],cells=new Map(),owner=new Int32Array(nv).fill(-1),clothIds=[];
 for(let id=0;id<nv;id++)if(fabric[id]){
  const p=rest(id),key=material[id]+' '+p.map(x=>Math.floor(x/.054)).join(',');
  if(!cells.has(key)){
   cells.set(key,nodes.length);
   nodes.push({i:id,adj:new Set(),w:clamp((1.4-p[1])*1.35,.2,1),p:null,v:[0,0,0],d:[0,0,0],target:[0,0,0]})
  }
  owner[id]=cells.get(key);clothIds.push(id)
 }
 for(const id of clothIds){
  const a=owner[id];
  for(let e=heads[id];e>=0;e=links[e]){
   const b=owner[to[e]];if(b>=0&&a!==b)nodes[a].adj.add(b)
  }
 }
 const edges=[];
 for(let i=0;i<nodes.length;i++)for(const j of nodes[i].adj)if(i<j)edges.push([nodes[i],nodes[j]]);
 const smooth=clothIds.map(id=>{
  const a=owner[id],p=rest(id);
  const group=[a,...nodes[a].adj].map(j=>{
   const d=sub(rest(nodes[j].i),p);return [j,1/(.0005+dot(d,d))]
  }).sort((x,y)=>y[1]-x[1]).slice(0,4);
  const sum=group.reduce((n,v)=>n+v[1],0);
  return group.map(([j,w])=>[j,w/sum])
 });
 function clothStep(dt,live){
  if(kernel)return kernel.advance(dt,live,settings,pose,base);
  const loose=settings.cloth;
  if(!loose){
   for(const n of nodes){n.p=null;n.v.fill(0);n.d.fill(0);n.target.fill(0)}
   return
  }
  for(const n of nodes){
   const j=n.i*3;
   const prev=n.p;n.p??=[0,0,0];
   const k=loose*n.w;
   // Loose cloth hangs under gravity. Dampen only motion relative to
   // the attached surface, including the return after a tug.
   const spring=180+1050*(1-k),drag=2*Math.sqrt(spring);
   const h=dt*dt,follow=1/(1+dt*drag+h*spring);
   for(let i=0;i<3;i++){
    const shift=prev?prev[i]-base[j+i]:0;
    n.p[i]=base[j+i];
    const inertial=live?clamp(shift,-.06,.06)*k*.36:0;
    const old=n.d[i];
    n.d[i]=old+inertial+(n.v[i]*dt+h*(n.target[i]*800*k-spring*(old+inertial)-(live&&i===1?settings.g*k:0)))*follow;
    n.v[i]=(n.d[i]-old-inertial)/dt;
    n.target[i]=0
   }
  }
  for(let iter=0;iter<2;iter++)for(const [a,b] of edges){
   let x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const rest=Math.sqrt(x*x+y*y+z*z);
   x+=b.d[0]-a.d[0];y+=b.d[1]-a.d[1];z+=b.d[2]-a.d[2];
   const l=Math.sqrt(x*x+y*y+z*z);
   const q=.29*(1-rest/Math.max(.00001,l));
   for(let i=0;i<3;i++){
    const t=q*(i===0?x:i===1?y:z)+.038*(b.d[i]-a.d[i]);
    a.d[i]+=t;b.d[i]-=t
   }
  }
  for(const n of nodes){
   const j=n.i*16,size=len(n.d);
   if(size>.04*loose){n.d=mul(n.d,.04*loose/size);n.v=mul(n.v,.65)}
   // Keep cloth from slipping far into its attached body surface.
   const x=data[j+3],y=data[j+4],z=data[j+5],b=data[j+8]*16,M=pose;
   const nx=M[b]*x+M[b+4]*y+M[b+8]*z;
   const ny=M[b+1]*x+M[b+5]*y+M[b+9]*z;
   const nz=M[b+2]*x+M[b+6]*y+M[b+10]*z;
   const depth=-(nx*n.d[0]+ny*n.d[1]+nz*n.d[2])-.006;
   if(depth>0){n.d[0]+=nx*depth;n.d[1]+=ny*depth;n.d[2]+=nz*depth}
   if(live)n.d[1]=Math.max(n.d[1],Math.min(.032,.002-n.p[1]))
  }
 }
 function clothDraw(){
  if(!settings.cloth)return;
  if(kernel)return kernel.scatter(out);
  for(let i=0;i<clothIds.length;i++){
   const j=4*clothIds[i];
   for(const [index,w] of smooth[i]){
    const d=nodes[index].d;
    out[j]+=w*d[0];out[j+1]+=w*d[1];out[j+2]+=w*d[2]
   }
  }
 }
 // Sample from both sides: a fine garment can dent through the middle
 // of a coarse skin triangle without covering any of its vertices.
 const inferred=new Set();
 function bindLayers(){
  if(!layers.some(Boolean))return [];
  const hash=new Map(),cell=.018,reach=.055;
  const code=(x,y,z)=>(x*2048+y)*2048+z;
  const bin=v=>Math.floor(v/cell);
  // Keep UV seams, lining and loose panels distinct even if an exporter
  // assigned a single material to the body and its clothing.
  const group=new Int32Array(nv).fill(-1);
  for(let i=0;i<nv;i++)if(group[i]<0&&layers[material[i]]){
   let n=1;queue[0]=i;group[i]=i;
   for(let j=0;j<n;j++)for(let e=heads[queue[j]];e>=0;e=links[e]){
    const b=to[e];
    if(group[b]<0&&material[b]===material[i]){queue[n++]=b;group[b]=i}
   }
  }
  if(typeof createSurfaceKernel==='function'&&createSurfaceKernel.bindLayers){
   const packed=createSurfaceKernel.bindLayers(model,material,layers,headMask,group,mask);
   if(packed){
    for(const {id,mi} of packed){
     if(layers[material[id]]<0)inferred.add(mats[material[id]]);
     if(layers[mi]<0)inferred.add(mats[mi])
    }
    return packed
   }
  }
  for(const [mi,m] of mats.entries()){
   if(!layers[mi])continue;
   for(let j=m.start;j<m.start+m.size;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(headMask[a]||headMask[b]||headMask[c])continue;
    const p=rest(a),q=rest(b),r=rest(c);
    const lo=p.map((v,k)=>bin(Math.min(v,q[k],r[k]))),hi=p.map((v,k)=>bin(Math.max(v,q[k],r[k])));
    if(hi.some((v,k)=>!Number.isSafeInteger(v)||!Number.isSafeInteger(lo[k])||v-lo[k]>32))continue;
    const tri={a,b,c,p,u:sub(q,p),v:sub(r,p),mi,last:-1};
    for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
     const key=code(x,y,z);
     if(!hash.has(key))hash.set(key,[]);
     hash.get(key).push(tri)
    }
   }
  }
  const pairs=[];
  // Traverse only the cells the ray actually enters. This avoids
  // scanning the whole enclosing box on high-density outfits.
  const bins=new Int32Array(3),step=new Int32Array(3),next=new Float64Array(3),stride=new Float64Array(3);
  for(let id=0;id<nv;id++){
   const mi=material[id],layer=layers[mi];
   if(!layer||headMask[id])continue;
   const j=id*16,p=rest(id),nx=data[j+3],ny=data[j+4],nz=data[j+5];
   const norm=nx*nx+ny*ny+nz*nz;
   if(!(norm>.5&&norm<=1.1))continue;
   const tex=mask[mats[mi].tex];
   if(tex&&tex[4*((Math.floor(data[j+6]*512)&511)+512*(Math.floor(data[j+7]*512)&511))+3]<128)continue;
   let below=null,above=null;
   for(let i=0;i<3;i++){
    const v=data[j+3+i];
    bins[i]=bin(p[i]-reach*v);step[i]=v<0?-1:1;
    stride[i]=v?cell/Math.abs(v):Infinity;
    next[i]=v?((bins[i]+(v>0?1:0))*cell-p[i])/v:Infinity
   }
   for(let steps=0;steps<32;steps++){
    const bucket=hash.get(code(bins[0],bins[1],bins[2]));
    const k=next[0]<next[1]?(next[0]<next[2]?0:2):(next[1]<next[2]?1:2);
    if(bucket)for(const t of bucket){
     if(t.last===id)continue;t.last=id;
     const other=layers[t.mi],{a,b,c,u,v}=t;
     if(mi===t.mi&&group[id]===group[a])continue;
     if(layer===1&&other===1&&mi!==t.mi)continue;
     const px=ny*v[2]-nz*v[1],py=nz*v[0]-nx*v[2],pz=nx*v[1]-ny*v[0];
     const det=u[0]*px+u[1]*py+u[2]*pz;if(Math.abs(det)<1e-10)continue;
     const dx=p[0]-t.p[0],dy=p[1]-t.p[1],dz=p[2]-t.p[2];
     const B=(dx*px+dy*py+dz*pz)/det;if(B< -1e-5||B>1.00001)continue;
     const qx=dy*u[2]-dz*u[1],qy=dz*u[0]-dx*u[2],qz=dx*u[1]-dy*u[0];
     const C=(nx*qx+ny*qy+nz*qz)/det,A=1-B-C;if(C< -1e-5||A< -1e-5)continue;
     const d=(v[0]*qx+v[1]*qy+v[2]*qz)/det,dist=Math.abs(d);
     const known=layer>0&&other>0&&layer!==other;
     const sign=known?Math.sign(other-layer):Math.sign(d);
     if(known?d*sign<-.012||dist>reach:dist<.00015||dist>.024)continue;
     if(dist>=((sign>0?above:below)?.dist??Infinity))continue;
     const read=k=>A*data[a*16+k]+B*data[b*16+k]+C*data[c*16+k];
     if(read(3)*nx+read(4)*ny+read(5)*nz<(known ? .35 : .72))continue;
     const alpha=mask[mats[t.mi].tex];
     if(alpha&&alpha[4*((Math.floor(read(6)*512)&511)+512*(Math.floor(read(7)*512)&511))+3]<128)continue;
     const inner=sign>0?layer:other;
     const margin=known?(inner===1 ? .008 : .003):Math.min(.003,dist*.8);
     const pair={id,a,b,c,A,B,C,sign,dist,margin,mi:t.mi,inv:1/(A*A+B*B+C*C),nx:0,ny:0,nz:0};
     if(sign>0)above=pair;else below=pair
    }
    if(next[k]>reach)break;
    bins[k]+=step[k];next[k]+=stride[k]
   }
   for(const pair of [below,above])if(pair){
    pairs.push(pair);
    if(layer<0)inferred.add(mats[mi]);
    if(layers[pair.mi]<0)inferred.add(mats[pair.mi])
   }
  }
  return pairs
 }
 const covered=bindLayers();
 const layerCount=covered.length;
 // Pads are separate PMX meshes on top of skin. Give both sides of the
 // interface the same deformation, without binding the pad as clothing.
 const padMaterials=new Set(mats.filter(m=>/paws?|肉球|肉垫|肉墊|足裏|掌垫/i.test(m.label)));
 const layerMaterials=new Set(mats.filter((m,i)=>layers[i]>0||inferred.has(m)||padMaterials.has(m)||/claw|glove|shoe|boot|手套|靴|鞋|手袋/i.test(m.label)));
 const layerMask=new Uint8Array(nv);
 const layerIds=[];
 for(let i=0;i<nv;i++)if(!headMask[i]&&layerMaterials.has(mats[material[i]])){
  layerMask[i]=1;layerIds.push(i)
 }

 let normalVersion=-1;
 function separateLayers(){
  if(!layerCount)return;
  if(kernel){
   kernel.layers(pose,base,out,normalVersion!==poseVersion);
   normalVersion=poseVersion;return
  }
  // Transport the contact normal with the same weights as the vertex.
  // Cache it across projections. Changing a pose cannot relink a sleeve
  // to a nearby leg or a different character.
  if(normalVersion!==poseVersion)for(const t of covered){
   const j=t.id*16;
   const x=data[j+3],y=data[j+4],z=data[j+5];
   let nx=0,ny=0,nz=0;
   for(let l=0;l<4;l++){
    const w=data[j+12+l],b=data[j+8+l]*16;if(!w||b>=pose.length)continue;
    nx+=w*(x*pose[b]+y*pose[b+4]+z*pose[b+8]);
    ny+=w*(x*pose[b+1]+y*pose[b+5]+z*pose[b+9]);
    nz+=w*(x*pose[b+2]+y*pose[b+6]+z*pose[b+10])
   }
   const mag=Math.sqrt(nx*nx+ny*ny+nz*nz);
   const scale=mag<.1?0:t.sign/mag;
   t.nx=nx*scale;t.ny=ny*scale;t.nz=nz*scale
  }
  normalVersion=poseVersion;
  // Unilateral constraints transmit compression through several sheets.
  // Use barycentric weights on the triangle side, with more give on the
  // inside. Never pull two separating surfaces together.
  for(let pass=0;pass<3;pass++){
   let changed=false;
   for(let n=0;n<covered.length;n++){
    const t=covered[pass===1?covered.length-1-n:n];
    const {id,a,b,c,A,B,C,nx,ny,nz}=t;
    if(mats[t.mi].hidden||mats[material[id]].hidden)continue;
    const k=id*4;
    const dx=A*(base[a*3]+out[a*4])+B*(base[b*3]+out[b*4])+C*(base[c*3]+out[c*4])-base[id*3]-out[k];
    const dy=A*(base[a*3+1]+out[a*4+1])+B*(base[b*3+1]+out[b*4+1])+C*(base[c*3+1]+out[c*4+1])-base[id*3+1]-out[k+1];
    const dz=A*(base[a*3+2]+out[a*4+2])+B*(base[b*3+2]+out[b*4+2])+C*(base[c*3+2]+out[c*4+2])-base[id*3+2]-out[k+2];
    const gap=dx*nx+dy*ny+dz*nz;
    if(gap>=t.margin-.00001)continue;
    const slip2=Math.max(0,dx*dx+dy*dy+dz*dz-gap*gap);
    if(slip2>.0064||gap<-.085)continue;
    const push=Math.min(.02,t.margin-gap);
    const share=t.sign>0 ? .9 : .1;
    const own=push*share,face=push*(1-share)*t.inv;
    const u=A*face,v=B*face,w=C*face;
    out[k]-=nx*own;out[k+1]-=ny*own;out[k+2]-=nz*own;
    out[4*a]+=nx*u;out[4*a+1]+=ny*u;out[4*a+2]+=nz*u;
    out[4*b]+=nx*v;out[4*b+1]+=ny*v;out[4*b+2]+=nz*v;
    out[4*c]+=nx*w;out[4*c+1]+=ny*w;out[4*c+2]+=nz*w;
    changed=true
   }
   if(!changed)break
  }
 }
 // A broad tail can brush a limb even when its centreline is clear.
 // Compress the fur on the side facing the capsule. Keep the seam at
 // the pelvis attached and share the displacement with hit testing.
 const fur=[],tailMask=new Uint8Array(nv);
 if(!rig.ball&&rig.tails.length){
  for(let i=0;i<nv;i++){
   const j=i*16;
   let best=0,spec;
   for(let k=0;k<4;k++){
    const bone=rig.active[data[j+8+k]],w=data[j+12+k];
    if(w>best&&bone?.soft&&bone.b.label==='尾巴'){best=w;spec=bone}
   }
   // A seam may be weighted mostly to the pelvis. Its tail motion
   // must never change the floor height under the chest or hips.
   if(spec||/tail|尾巴|尻尾/i.test(mats[material[i]]?.label||''))tailMask[i]=1;
   if(!spec||best<=.24)continue;
   const {a,b}=spec;
   const t=clamp(dot(sub(rest(i),a.r),b.delta)/(b.l*b.l),0,1);
   fur.push({i,a,b,t,blend:a.w?1:t})
  }
 }
 const kernel=typeof createSurfaceKernel==='function'
  ?createSurfaceKernel(model,covered,material,rig.skin().length,
    {heads,links,to,headMask,layerMask,nodes,edges,smooth,clothIds,fur,points:rig.P||[],capsules:rig.capsules}):null;
 if(kernel){covered.length=0;smooth.length=0}
 function compressFur(){
  if(kernel)return kernel.compress(base,out);
  for(const {i,a,b,t,blend} of fur){
   const j=3*i,k=4*i;
   let x=base[j]+out[k],y=base[j+1]+out[k+1],z=base[j+2]+out[k+2];
   const cx=a.p[0]*(1-t)+b.p[0]*t,cy=a.p[1]*(1-t)+b.p[1]*t,cz=a.p[2]*(1-t)+b.p[2]*t;
   for(const c of rig.capsules){
    const p=c.a.p,q=c.b.p;
    const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2];
    const u=clamp(((x-p[0])*dx+(y-p[1])*dy+(z-p[2])*dz)/(dx*dx+dy*dy+dz*dz||1),0,1);
    const X=p[0]+u*dx,Y=p[1]+u*dy,Z=p[2]+u*dz;
    const d2=(x-X)**2+(y-Y)**2+(z-Z)**2;
    const radius=c.r+.008;
    if(d2>=radius*radius)continue;
    const nx=cx-X,ny=cy-Y,nz=cz-Z;
    const d=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(d<.001)continue;
    const gain=blend*(radius-Math.sqrt(d2))/d;
    x+=nx*gain;y+=ny*gain;z+=nz*gain
   }
   const dx=x-base[j]-out[k],dy=y-base[j+1]-out[k+1],dz=z-base[j+2]-out[k+2];
   const scale=Math.min(1,.075/(Math.sqrt(dx*dx+dy*dy+dz*dz)||1));
   out[k]+=dx*scale;out[k+1]+=dy*scale;out[k+2]+=dz*scale
  }
 }
 // One floor contact envelope per body point. The outer samples can
 // increase the clearance of an internal support, never add a second push.
 const floorGroups=new Map();
 if(!rig.ball){
  for(const a of rig.body)floorGroups.set(a,[]);
  const seen=new Set();
  for(let i=0;i<nv;i++){
   if(material[i]<0||tailMask[i])continue;
   const j=i*16,tex=mask[mats[material[i]].tex];
   if(tex&&tex[4*((Math.floor(data[j+6]*512)&511)+512*(Math.floor(data[j+7]*512)&511))+3]<31)continue;
   let k=0;
   for(let l=1;l<4;l++)if(data[j+12+l]>data[j+12+k])k=l;
   const binding=rig.active[data[j+8+k]];
   if(binding?.soft)continue;
   const p=rest(i);
   const key=p.map(v=>Math.round(v/.028)).join(',');
   if(seen.has(key))continue;
   seen.add(key);
   let best=Infinity,which;
   for(const q of binding?[binding.a,binding.b]:rig.body){
    const d=len(sub(q.r,p))-q.radius;
    if(d<best){best=d;which=q}
   }
   if(which&&best<.16)floorGroups.get(which).push(i)
  }
 }
 function floorContacts(dt){
  if(rig.ball)return;
  for(const [q,ids] of floorGroups){
   let h=q.radius;
   if(q.p[1]<q.radius+.20){
    for(const i of ids){
     const y=base[i*3+1]+(owner[i]>=0?nodes[owner[i]].d[1]:0);
     const compression=(fabric[i]?.031:.019)*clamp(480/settings.stiffness,.5,1.32);
     h=Math.max(h,q.p[1]-y-compression)
    }
   }
   const old=q.floor??q.radius;
   const target=clamp(h,q.radius,q.radius+.082);
   q.floor=old+clamp(target-old,-dt*1.8,dt*1.2);
   // Avoid launching a body at rest when its garment thickens.
   if(q.floor>old&&q.p[1]<q.floor&&q.old[1]<=q.p[1])q.old[1]+=q.floor-q.p[1]
  }
 }
 const settings={radius:.085,pressure:.68,stiffness:480,viscosity:10,friction:.5,cloth:.72,g:9.8,heat:false};
 let pose,hook=null,second=null,trail=[],tick=0,residual=0;
 // Keep the local indentation and shear tied to the picked triangle
 // even when its normal turns away from the original camera ray.
 function contactFrame(hit){
  const [a,b,c]=hit.ids.map(i=>base.subarray(3*i,3*i+3));
  const u=sub(b,a),v=sub(c,a);
  return len(cross(u,v))>1e-10?frame(u,v):null
 }
 function transport(c){
  if(!c.frame)return;
  const next=contactFrame(c.hit);
  if(!next)return;
  const move=v=>applyR(next,c.frame.map(axis=>dot(axis,v)));
  c.n=unit(move(c.n));c.tangent=move(c.tangent);
  if(c.grip)c.grip.shear=move(c.grip.shear);
  c.frame=next
 }
 let poseVersion=0;
 function sync(){
  poseVersion++;
  pose=rig.skin();skin(pose);
  if(hook?.frame)transport(hook);
  if(second?.frame)transport(second);
  for(const c of trail)if(c.frame)transport(c)
 }
 function start(h){
  const s=support(h);
  if(!s.head&&layerMaterials.has(h.m)){
   s.layer=true;s.pad=padMaterials.has(h.m);
   s.max=s.pad?Math.min(.015,s.limit):s.limit;
   s.limit=Math.min(s.max,settings.radius*.42,.035)
  }
  hook={hit:h,s,palm:rig.hands?.press(h,blend(h,rest)),patch:patch(h,settings.radius),x:0,v:0,tangent:[0,0,0],n:h.normal,
   force:0,creep:0,sigma:settings.radius,anchor:h.p};
  return hook
 }
 function bindGrab(drag,c,previous){
  // Keep the last actual surface sample. A fast pull may have skipped
  // short-slide samples or left the silhouette before reaching threshold.
  if(!hook){
   trail=trail.filter(t=>t!==c);
   hook=c
  }
  c.frame=contactFrame(c.hit);
  c.grip={drag,last:previous,shear:c.tangent.slice()};
  c.force=0
 }
 function bindSecond(drag,hit){
  const primary=hook;
  second=start(hit);
  bindGrab(drag,second,drag.target);
  hook=primary
 }
 function retire(c){
  if(!c)return;
  c.grip=null;
  if(c.x>1e-5)trail.push(c);
  if(trail.length>8)trail.shift()
 }
 function dropOne(primary){
  retire(primary?hook:second);
  if(primary)hook=second;
  second=null
 }
 function end(){
  retire(hook);retire(second);
  hook=second=null
 }
 function slide(h){
  if(!hook||!h)return;
  const prev=hook,move=sub(h.p,prev.anchor);
  const along=sub(move,mul(h.normal,dot(move,h.normal)));
  const tangent=add(prev.tangent,mul(along,settings.friction));
  const crossedPad=!!prev.s.pad!==padMaterials.has(h.m);
  if(crossedPad||len(sub(blend(prev.hit,rest),blend(h,rest)))>settings.radius*.28){
   end();start(h);hook.x=Math.min(hook.s.limit,prev.x*.85)
  }
  if(hook===prev)hook.palm=rig.hands?.press(h,blend(h,rest));
  hook.anchor=h.p;
  hook.tangent=mul(tangent,Math.min(1,.045/(len(tangent)||1)))
 }
 function solveContact(c,pressed,dt,live){
  const {s,hit}=c;
  if(pressed&&settings.radius!==c.sigma){
   c.patch=patch(hit,settings.radius);c.sigma=settings.radius;
   if(s.head)s.limit=headLimit(c.sigma);
   if(s.layer)s.limit=Math.min(s.max,c.sigma*.42,.035)
  }
  if(!c.frame){
   const [a,b,d]=hit.ids.map(pt);
   let normal=unit(cross(sub(b,a),sub(d,a)));
   if(dot(normal,hit.dir)>0)normal=mul(normal,-1);
   if(len(normal)>.9)c.n=unit(mix(c.n,normal,.12))
  }
  // Compression is measured from the animated reference, never in world Y.
  const k=settings.stiffness*(s.joint?1.85:1)*(isCloth(hit.m) ? .78 : 1);
  const load=settings.pressure*36*(c.pressureScale??1);
  if(!pressed){
   // Parallel fast and slow relaxation. A short tap leaves little slow
   // deformation. Neither branch can reverse or drive the skeleton.
   const cloth=isCloth(hit.m);
   const fast=cloth ? .055 : .036, slow=cloth ? .18 : .125;
   const quick=(c.x-c.creep)*Math.exp(-dt/fast);
   c.creep*=Math.exp(-dt/slow);
   c.x=quick+c.creep;c.force=0;c.v=0;
   c.tangent=mul(c.tangent,Math.exp(-dt*(cloth?12:18)));
   return
  }
  const mass=.18,drag=Math.max(settings.viscosity,2*Math.sqrt(mass*k));
  const vel=(mass*c.v+dt*(load-k*c.x))/(mass+dt*drag+dt*dt*k);
  const x=clamp(c.x+vel*dt,0,s.limit);
  c.v=x===s.limit||x===0?0:vel;c.x=x;
  c.creep=Math.min(x,c.creep+(x*(isCloth(hit.m) ? .32 : .24)-c.creep)*(1-Math.exp(-dt*9)));
  c.force=Math.max(0,k*x+drag*c.v,x>=s.limit?load:0);
  if(c.palm){
   const depth=clamp(x/Math.min(.022,s.limit),0,1);
   c.palm.amount=depth*Math.min(1,settings.pressure*1.25)
  }
  if(c.grip){
   const g=c.grip,delta=sub(g.drag.target,g.last);
   g.last=g.drag.target;
   // Keep static shear while held. Further travel can reverse it, but
   // cannot stretch the patch indefinitely or slide to another limb.
   const along=sub(delta,mul(c.n,dot(delta,c.n)));
   const demand=add(g.shear,mul(along,settings.friction));
   const limit=Math.min(.045,c.sigma*.55);
   g.shear=mul(demand,Math.min(1,limit/(len(demand)||1)));
   c.tangent=mix(c.tangent,g.shear,1-Math.exp(-dt*42))
  }else c.tangent=mul(c.tangent,Math.exp(-dt*6));
  // During a grab the skeletal solver already applies the traction.
  // Petting uses the compression and shear fields only. Repeated
  // strokes must not accumulate torque on the neck or drive a grab.
  if(live&&!c.stroke&&!c.grip&&!c.faceControl&&!c.pet){
   const p=blend(hit,pt);
   const tangentF=mul(c.tangent,Math.min(470,c.force*settings.friction/(len(c.tangent)||1)));
   drive(s,p,add(mul(c.n,-c.force),tangentF),dt)
  }
  if(isCloth(hit.m)){
   // All vertices of a cell use the same shear vector. Only the
   // strongest weight can win, even across multiple simultaneous grabs.
   if(c.cellPatch!==c.patch){
    const weights=new Map();
    for(const [id,w] of c.patch){
     const cell=owner[id];
     if(cell>=0&&w>(weights.get(cell)||0))weights.set(cell,w)
    }
    c.cells=[];weights.forEach((w,id)=>c.cells.push([id,w]));c.cellPatch=c.patch
   }
   const speed=len(c.tangent);
   if(speed>0)for(const [cell,w] of c.cells){
    const n=nodes[cell];
    if(len(n.target)<speed*w){
     if(kernel)n.target.set(mul(c.tangent,w));else n.target=mul(c.tangent,w)
    }
   }
  }
 }
 function paint(c,total){
  if(c.s.head||c.s.layer){
   // Blend whole fields, including decaying slide contacts. Choosing a
   // different winning normal per vertex can split two coincident layers.
   if(!c.x)return;
   const slide=mul(c.tangent,Math.min(c.stroke ? .52 : .28,c.x*(c.s.head ? (c.stroke ? .65 : .35) : 1)/(len(c.tangent)||1)));
   const delta=add(mul(c.n,-c.x),slide),share=c.x/total;
   if(kernel)return kernel.paint(c.patch,out,delta,c.x,share);
   for(const [id,w] of c.patch){
    const j=id*4;
    for(let k=0;k<3;k++)out[j+k]+=delta[k]*w*share;
    out[j+3]+=c.x*w*share
   }
   return
  }
  for(const [id,w] of c.patch){
   if(headMask[id])continue;
   const q=c.x*w,j=id*4;
   // Overlapping old and new footprints must not add duplicate compression.
   if(out[j+3]>=q)continue;
   for(let k=0;k<3;k++)out[j+k]+=-c.n[k]*(q-out[j+3])+c.tangent[k]*w*(c.stroke ? .52 : .28);
   out[j+3]=q
  }
 }
 function advance(dt,live){
  for(const shape of morphs)shape.step(dt);
  if(hook)solveContact(hook,true,dt,live);
  if(second)solveContact(second,true,dt,live);
  for(const c of trail){
   const pressing=c.remaining>0;
   if(pressing)c.remaining-=dt;
   solveContact(c,pressing,dt,false)
  }
  trail=trail.filter(c=>c.x>.00002||len(c.tangent)>.0002);
  clothStep(dt,live);tick++
 }
 let outputVersion=0,lastCloth,lastStiffness,lastLive;
 function needsDisplay(live){
  return lastCloth!==settings.cloth||lastStiffness!==settings.stiffness||lastLive!==live
 }
 function display(live){
  outputVersion++;lastCloth=settings.cloth;lastStiffness=settings.stiffness;lastLive=live;
  out.fill(0);clothDraw();
  let headTotal=hook?.s.head?hook.x:0,layerTotal=hook?.s.layer?hook.x:0;
  if(second?.s.head)headTotal+=second.x;
  if(second?.s.layer)layerTotal+=second.x;
  for(const c of trail)if(c.s.head)headTotal+=c.x;
  for(const c of trail)if(c.s.layer)layerTotal+=c.x;
  for(const c of trail)paint(c,c.s.layer?layerTotal:headTotal);
  if(hook)paint(hook,hook.s.layer?layerTotal:headTotal);
  if(second)paint(second,second.s.layer?layerTotal:headTotal);
  for(const shape of morphs)shape.draw();
  if(live&&rig.drive?.enabled&&rig.drive.phase==='stand'&&!preset&&!hook&&
     !expressions.some(m=>m.x>.001||m.target)){
   const phase=(rig.drive.idle||0)%4.35;
   if(phase>3.65&&phase<3.88)for(const eye of idleEyes){
    eye.x=Math.sin((phase-3.65)*Math.PI/.23)**2;eye.draw()
   }
  }
  if(live&&fur.length)compressFur();
  preset?.draw();
  separateLayers();
  residual=0;
  if(live&&kernel){residual=kernel.floor(base,out,rig.ball?.115:.042);return}
  if(live)for(let i=0;i<nv;i++){
   const j=i*4,y=base[i*3+1]+out[j+1];
   // Avoid flattening overlapping layers into exactly the same plane.
   const margin=.012;
   const depth=(headMask[i]||layerMask[i])&&y<margin?margin*margin/(2*margin-y)-y:-y;
   if(depth>0){
    // The cover compresses first. Enforce the hard plane for any
    // residual contact left by coarse sampling, also in the picking mesh.
    const cover=rig.ball?.115:.042;
    residual=Math.max(residual,depth-cover);
    out[j+1]+=depth;
    out[j+3]=Math.max(out[j+3],Math.min(depth,cover))
   }
  }
 }
 // Average the local change of orientation, not the normals themselves.
 // This preserves authored normals across UV splits and intentional creases.
 function contactBends(dst){
  if(kernel)return kernel.bends(base,out,dst);
  let first=nv,last=-1;
  for(let i=0;i<nv;i++){
   const j=i*4;
   if(out[j+3]<=.00001)continue;
   first=Math.min(first,i);last=i;
   let x=0,y=0,z=0,X=0,Y=0,Z=0;
   for(let e=heads[i];e>=0;e=links[e]){
    // Each triangle contributes three forward/reverse edge pairs.
    if(e&1)continue;
    const b=to[e],c=to[e%6===4?e-4:e+2];
    let u=base[b*3]-base[i*3],v=base[b*3+1]-base[i*3+1],w=base[b*3+2]-base[i*3+2];
    let a=base[c*3]-base[i*3],d=base[c*3+1]-base[i*3+1],h=base[c*3+2]-base[i*3+2];
    x+=v*h-w*d;y+=w*a-u*h;z+=u*d-v*a;
    u+=out[b*4]-out[j];v+=out[b*4+1]-out[j+1];w+=out[b*4+2]-out[j+2];
    a+=out[c*4]-out[j];d+=out[c*4+1]-out[j+1];h+=out[c*4+2]-out[j+2];
    X+=v*h-w*d;Y+=w*a-u*h;Z+=u*d-v*a
   }
   const k=127/Math.max(1e-18,Math.sqrt((x*x+y*y+z*z)*(X*X+Y*Y+Z*Z)));
   dst[j]=Math.round((y*Z-z*Y)*k);dst[j+1]=Math.round((z*X-x*Z)*k);dst[j+2]=Math.round((x*Y-y*X)*k);
   dst[j+3]=Math.round((x*X+y*Y+z*Z)*k)
  }
  return last<0?null:[4*first,4*(last-first+1)]
 }
 function reset(){
  for(const shape of morphs)shape.target=shape.v=shape.x=0;
  if(kernel){
   kernel.cloth.fill(0);kernel.targets.fill(0);
   for(let i=0;i<nodes.length;i++)kernel.cloth[9*i]=NaN
  }else for(const n of nodes){n.p=null;n.v=[0,0,0];n.d=[0,0,0];n.target=[0,0,0]}
  hook=second=null;trail=[];sync();display(false)
 }
 reset();
 // Only released contacts can migrate. Their patches retain material indices,
 // never references to a live finger, grip or solver node.
 function captureDynamics(){
  const cloth=kernel?kernel.cloth.slice():new Float64Array(nodes.length*9);
  if(!kernel)nodes.forEach((n,i)=>{
   const j=i*9;
   if(n.p)cloth.set(n.p,j);else cloth[j]=NaN;
   cloth.set(n.v,j+3);cloth.set(n.d,j+6)
  });
  return {cloth,tick,shapes:morphs.map(m=>[m.x,m.v,m.target]),
   trail:trail.map(({hit,s,x,v,n,tangent,patch,creep,frame})=>({
    hit:{ids:hit.ids,dir:hit.dir,m:mats.indexOf(hit.m)},s:{layer:s.layer,head:s.head,joint:s.joint},
    x,v,n,tangent,patch,creep,frame
   }))}
 }
 function applyDynamics(state){
  const {cloth,shapes}=state;
  tick=state.tick;
  if(kernel)kernel.cloth.set(cloth);else nodes.forEach((n,i)=>{
   const j=i*9;
   if(Number.isNaN(cloth[j]))n.p=null;
   else n.p??=[0,0,0];
   for(let k=0;k<3;k++){
    if(n.p)n.p[k]=cloth[j+k];
    n.v[k]=cloth[j+3+k];n.d[k]=cloth[j+6+k]
   }
  });
  shapes.forEach((v,i)=>{const m=morphs[i];[m.x,m.v,m.target]=v});
  trail=state.trail.map(c=>({...c,hit:{...c.hit,m:mats[c.hit.m]}}))
 }
 function acceptFrame(result){
  applyDynamics(result.dynamics);
  pose=rig.skin();poseVersion++;outputVersion++;
  base.set(result.base);out.set(result.out);residual=result.residual;
  lastLive=true;lastCloth=settings.cloth;lastStiffness=settings.stiffness
 }
 return {backend:kernel?"wasm":"portable",captureDynamics,applyDynamics,acceptFrame,alphaMasks:mask,contactBends,setPreset,get presetName(){return presetName},needsDisplay,get outputVersion(){return outputVersion},get matrices(){return pose},get poseVersion(){return poseVersion},settings,out,base,jaw,corners,upper,handles,onHead,petTarget,get posing(){return morphs.some(shape=>shape.moving)},floorContacts,pick,pt,patch,support,nudge,stroke,start,slide,bindGrab,bindSecond,dropOne,end,advance,sync,display,reset,
  get residual(){return residual},get compression(){return hook?.x||Math.max(0,...trail.map(c=>c.x))},get hook(){return hook},get active(){return !!hook||trail.length>0},get clothCount(){return nodes.length},get tick(){return tick}}
}

function meshPicker({nv,mats,faces,data},base,out,mask){
 const sides=new Uint8Array(nv);
 function pick(eye,dir){
  // Two planes through the ray reject triangles wholly on one side.
  const major=Math.abs(dir[0])>Math.abs(dir[1])?0:1;
  const k=Math.abs(dir[major])>Math.abs(dir[2])?major:2,u=(k+1)%3,v=(k+2)%3;
  for(let i=0;i<nv;i++){
   const j=3*i,h=4*i,z=base[j+k]+out[h+k]-eye[k];
   const x=(base[j+u]+out[h+u]-eye[u])*dir[k]-z*dir[u];
   const y=(base[j+v]+out[h+v]-eye[v])*dir[k]-z*dir[v];
   sides[i]=(x>1e-7?1:x< -1e-7?2:0)|(y>1e-7?4:y< -1e-7?8:0)
  }
  let best=Infinity,hit=null;
  for(const m of mats){
   if(m.hidden||m.color[3]<.12)continue;
   for(let j=m.start;j<m.start+m.size;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(sides[a]&sides[b]&sides[c])continue;
    const x=base[a*3]+out[a*4],y=base[a*3+1]+out[a*4+1],z=base[a*3+2]+out[a*4+2];
    const ux=base[b*3]+out[b*4]-x,uy=base[b*3+1]+out[b*4+1]-y,uz=base[b*3+2]+out[b*4+2]-z;
    const vx=base[c*3]+out[c*4]-x,vy=base[c*3+1]+out[c*4+1]-y,vz=base[c*3+2]+out[c*4+2]-z;
    const px=dir[1]*vz-dir[2]*vy,py=dir[2]*vx-dir[0]*vz,pz=dir[0]*vy-dir[1]*vx;
    const det=ux*px+uy*py+uz*pz;if(Math.abs(det)<1e-10)continue;
    const dx=eye[0]-x,dy=eye[1]-y,dz=eye[2]-z;
    const u=(dx*px+dy*py+dz*pz)/det;if(u<0||u>1)continue;
    const qx=dy*uz-dz*uy,qy=dz*ux-dx*uz,qz=dx*uy-dy*ux;
    const v=(dir[0]*qx+dir[1]*qy+dir[2]*qz)/det;
    if(v<0||v+u>1)continue;
    const d=(vx*qx+vy*qy+vz*qz)/det;
    if(d<.025||d>=best)continue;
    if(mask[m.tex]){
     const uv=k=>Math.floor(512*((1-u-v)*data[a*16+k]+u*data[b*16+k]+v*data[c*16+k]))&511;
     if(mask[m.tex][4*(uv(6)+512*uv(7))+3]*m.color[3]<31)continue
    }
    best=d;
    const n=unit(cross([ux,uy,uz],[vx,vy,vz]));
    hit={ids:[a,b,c],w:[1-u-v,u,v],p:add(eye,mul(dir,d)),normal:dot(n,dir)>0?mul(n,-1):n,dir,m,d}
   }
  }
  return hit
 }
 return pick
}
