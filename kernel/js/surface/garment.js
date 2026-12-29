 // A skirt can be too far from the thigh in bind pose for triangle pairing.
 // Only test relevant limbs. Never classify unknown materials as loose panels.
 const lowerWear=/pants?|trousers?|shorts?|trunks|裤|褲|ズボン|パンツ|短パン/i;
 const hasPants=mats.some((m,i)=>layers[i]===3&&lowerWear.test((m.label+' '+(m.english||'')).normalize('NFKC')));
 const garmentKind=mats.map((m,i)=>{
  if(layers[i]!==3)return 0;
  const name=(m.label+' '+(m.english||'')).normalize('NFKC');
  if(/tight|legging|stocking|sock|skin.?suit|紧身|連褲襪|タイツ/i.test(name))return 0;
  // Bit 4 marks close-fitting outerwear. Keep the short travel limit.
  if(lowerWear.test(name)||hasPants&&/pocket|口袋|ポケット/i.test(name))return 5;
  if(/sleeve|袖|上衣|上着|hoodie|sweater|セーター|blouse|uniform|制服/i.test(name))return 2;
  if(/coat|jacket|コート|ジャケット|外套|大衣/i.test(name))return 3;
  return /skirt|dress|裙|スカート|ワンピース/i.test(name)?1:0
 });
 const guards=garmentKind.some(Boolean)?rig.capsules.filter(c=>/[腿臂]$/.test(c.group||'')):[];
 // A coat can contain the torso, both sleeves and the hem in one material.
 // Identify the weighted arm segment, including twist helpers, at import.
 // Low bits retain garment kind. High bits select one capsule (one-based).
 const guardCode=new Int32Array(guards.length?nv:0);
 const armLinks=guards.map(c=>/臂$/.test(c.group)?c:null);
 const fitArms=!!rig.trunk&&armLinks.some(Boolean)&&garmentKind.some(k=>k&2);
 const garmentPins=hasPants||fitArms?new Uint8Array(nv):null;
 function garmentCode(id,kind){
  if(!(kind&2)||!fitArms)return kind;
  let best=-1,weight=0,torso=0;
  const weights=[];
  for(let j=id*16+8;j<id*16+12;j++){
   const spec=rig.active[data[j]],w=data[j+4];
   if(!spec||!w)continue;
   const index=armLinks.findIndex(c=>c&&c.a===spec.a&&c.b===spec.b);
   if(index<0){
    if(spec.a===rig.trunk.waist)torso+=w;
    continue
   }
   weights[index]=(weights[index]||0)+w;
   if(weights[index]>weight){weight=weights[index];best=index}
  }
  if(weight>=.12)return kind+8*(best+1);
  // The torso already has layer contacts. An arm crossing it must not
  // pull the whole chest panel out. A long coat can still meet the legs.
  return torso>.5?kind&1:kind
 }
 const looseIds=[],sewn=[];
 if(guards.length){
  for(const id of clothIds)if(garmentKind[material[id]]){
   guardCode[id]=garmentCode(id,garmentKind[material[id]]);
   if(guardCode[id])looseIds.push(id)
  }
  for(const n of nodes){
   const kind=garmentKind[material[n.i]];
   n.loose=kind>0&&kind<4
  }
  if(hasPants)bindTrim()
 }
 // Only the forearm of a long glove can be an inner layer. Leave fingers,
 // paw pads and palm controls alone, and never integrate the glove as cloth.
 const contactLayers=layers.slice();
 let contactMask=headMask;
 if(fitArms)for(const [mi,m] of mats.entries()){
  if(layers[mi]!==0||m.expressionLayer||m.color[3]<.12||
     !/glove|手套|手袋/i.test(m.label+' '+(m.english||'')))continue;
  if(contactMask===headMask)contactMask=headMask.slice();
  for(let j=m.start;j<m.start+m.size;j++){
   const id=faces[j];
   if(material[id]!==mi)continue;
   guardCode[id]=garmentCode(id,2);
   if(guardCode[id]>>3)contactLayers[mi]=2;
   else contactMask[id]=1
  }
 }
 // Stitch nearby components in bind space. Share only the simulated offset:
 // keep original tailoring, skin weights and gaps between panel and trim.
 function bindTrim(){
  const bins=new Map(),sizes=new Map(),step=.014;
  const trim=mats.map(m=>/pocket|口袋|裤袋|ポケット|trim|leather|metal|饰边/i.test(m.label+" "+(m.english||"")));
  const parts=looseIds.filter(i=>garmentKind[material[i]]===5);
  for(const id of parts)sizes.set(component[id],(sizes.get(component[id])||0)+1);
  const key=(x,y,z)=>(x*4096+y)*4096+z;
  for(const id of parts){
   const i=id*16,x=Math.floor(data[i]/step),y=Math.floor(data[i+1]/step),z=Math.floor(data[i+2]/step);
   const k=key(x,y,z);
   if(!bins.has(k))bins.set(k,[]);
   bins.get(k).push(id)
  }
  for(const id of parts){
   const i=id*16,x=Math.floor(data[i]/step),y=Math.floor(data[i+1]/step),z=Math.floor(data[i+2]/step);
   let best=step*step,anchor=-1;
   for(let u=x-1;u<=x+1;u++)for(let v=y-1;v<=y+1;v++)for(let w=z-1;w<=z+1;w++){
    const nearby=bins.get(key(u,v,w));if(!nearby)continue;
    for(const other of nearby){
     if(component[id]===component[other])continue;
     const j=other*16;
     if(data[i]*data[j]<0||sizes.get(component[other])<sizes.get(component[id]))continue;
     if(sizes.get(component[other])===sizes.get(component[id])&&other>id)continue;
     const d=(data[i]-data[j])**2+(data[i+1]-data[j+1])**2+(data[i+2]-data[j+2])**2;
     if(d>=best)continue;
     if(d>1e-8&&!trim[material[id]]&&data[i+3]*data[j+3]+data[i+4]*data[j+4]+data[i+5]*data[j+5]<-.2)continue;
     best=d;anchor=other
    }
   }
   if(anchor>=0)sewn.push([id,anchor,material[id],material[anchor]])
  }
 }
 function axisFraction(p,a,b){
  const d=sub(b,a);
  return clamp(dot(sub(p,a),d)/(dot(d,d)||1),0,1)
 }
 // A coarse triangle can cut across a round limb even if all three corners
 // are clear. Keep just one sample for wide panels, shared by both solvers.
 const panelFaces=[];
 if(looseIds.length)for(const [mi,m] of mats.entries()){
  const kind=garmentKind[mi];
  if(!kind||kind===5)continue;
  for(let j=m.start;j<m.start+m.size;j+=3){
   const a=faces[j],b=faces[j+1],c=faces[j+2];
   if(material[a]!==mi||material[b]!==mi||material[c]!==mi)continue;
   const p=rest(a),q=rest(b),r=rest(c);
   if(Math.max(len(sub(p,q)),len(sub(q,r)),len(sub(r,p)))>.04)panelFaces.push(j)
  }
 }
 const panelTravel=panelFaces.length?new Float32Array(nv):null;
 function guardPanels(){
  if(!panelTravel)return false;
  panelTravel.fill(0);
  let moved=false;
  for(const j of panelFaces){
   const i=faces[j],u=faces[j+1],v=faces[j+2],mi=material[i];
   if(mats[mi].hidden)continue;
   const code=guardCode[i],kind=code&7,arm=code>>3;
   if(code!==guardCode[u]||code!==guardCode[v]||!code)continue;
   const x=(base[3*i]+base[3*u]+base[3*v]+out[4*i]+out[4*u]+out[4*v])/3;
   const y=(base[3*i+1]+base[3*u+1]+base[3*v+1]+out[4*i+1]+out[4*u+1]+out[4*v+1])/3;
   const z=(base[3*i+2]+base[3*u+2]+base[3*v+2]+out[4*i+2]+out[4*u+2]+out[4*v+2])/3;
   for(const {a,b,r,group} of guards){
    if(arm&&a!==guards[arm-1].a)continue;
    if(!(kind&(/腿$/.test(group)?1:2)))continue;
    const p=a.p,q=b.p;
    if(x<Math.min(p[0],q[0])-r||x>Math.max(p[0],q[0])+r||
       y<Math.min(p[1],q[1])-r||y>Math.max(p[1],q[1])+r||
       z<Math.min(p[2],q[2])-r||z>Math.max(p[2],q[2])+r)continue;
    const center=[x,y,z],d=sub(center,mix(p,q,axisFraction(center,p,q))),distance=len(d);
    if(distance>=r||distance<.5*r)continue;
    const origin=mul(add(add(rest(i),rest(u)),rest(v)),1/3);
    const bind=sub(origin,mix(a.r,b.r,axisFraction(origin,a.r,b.r)));
    // Preserve fitted linings already inside the coarse capsule at rest.
    if(len(bind)<r+.001)continue;
    const depth=r+.001-distance;
    for(const id of [i,u,v]){
     const step=Math.min(depth,.008-panelTravel[id]);
     if(step<=0)continue;
     for(let k=0;k<3;k++)out[4*id+k]+=d[k]*(step/distance);
     panelTravel[id]+=step;moved=true
    }
    break
   }
  }
  return moved
 }
 function guardGarments(){
  if(!looseIds.length)return;
  if(kernel)return kernel.garments(pose,base,out);
  let changed=false;
  for(const id of looseIds){
   const mi=material[id],kind=guardCode[id]&7,arm=guardCode[id]>>3;
   if(kind===5||arm)garmentPins[id]=arm&&!mats[mi].hidden?2:0;
   if(mats[mi].hidden)continue;
   const j=id*16,p=pt(id),origin=rest(id),normal=[data[j+3],data[j+4],data[j+5]];
   let N=[0,0,0];
   for(let k=0;k<4;k++){
    const b=data[j+8+k]*16,w=data[j+12+k];
    if(!w||b<0||b+15>=pose.length)continue;
    for(let l=0;l<3;l++)N[l]+=w*(normal[0]*pose[b+l]+normal[1]*pose[b+4+l]+normal[2]*pose[b+8+l])
   }
   if(len(N)<.1)continue;
   N=unit(N);
   const node=nodes[owner[id]],k=node.i*3;
   const motion=node.p?sub([base[k],base[k+1],base[k+2]],node.p):[0,0,0];
   let push=0,deepest=0,radial;
   for(const {a,b,r,group} of guards){
    if(arm&&a!==guards[arm-1].a)continue;
    if(!(kind&(/腿$/.test(group)?1:2)))continue;
    const t=axisFraction(p,a.p,b.p),d=sub(p,mix(a.p,b.p,t));
    if(dot(d,d)>(r+.055)**2)continue;
    const bind=sub(origin,mix(a.r,b.r,axisFraction(origin,a.r,b.r)));
    const radius=Math.min(r+.005,len(bind)),distance=len(d);
    if(distance>.0001&&radius-distance>deepest){
     deepest=radius-distance;radial=mul(d,deepest/distance)
    }
    if(arm||dot(bind,normal)<.012)continue;
    const gap=dot(d,N),side2=Math.max(0,dot(d,d)-gap*gap);
    if(gap<-.55*r||side2>=radius*radius)continue;
    const travel=sub(mix(a.p,b.p,t),mix(a.old,b.old,t));
    const lead=clamp(dot(sub(travel,motion),N),0,.008);
    push=Math.max(push,Math.sqrt(radius*radius-side2)-gap+lead)
   }
   let correction=push>0?mul(N,Math.min(push,.16)):radial;
   if(!correction)continue;
   // An oblique normal moves the closest point along the limb. Measure
   // against the finite segment again before accepting the displacement.
   for(const {a,b,r,group} of guards){
    if(arm&&a!==guards[arm-1].a)continue;
    if(!(kind&(/腿$/.test(group)?1:2)))continue;
    const q=add(p,correction),d=sub(q,mix(a.p,b.p,axisFraction(q,a.p,b.p)));
    const distance=len(d);
    if(distance>=r+.005||distance<.0001)continue;
    const bind=sub(origin,mix(a.r,b.r,axisFraction(origin,a.r,b.r)));
    const radius=Math.min(r+.005,len(bind));
    if(distance<radius)correction=add(correction,mul(d,radius/distance-1))
   }
   const scale=Math.min(1,(arm?.018:.16)/(len(correction)||1));
   for(let l=0;l<3;l++)out[4*id+l]+=correction[l]*scale;
   if(kind===5)garmentPins[id]=1;
   changed=true
  }
  if(!hasPants&&!fitArms)return changed;
  for(let pass=0;pass<5;pass++){
   for(const [id,anchor,mi,mj] of sewn){
    if(mats[mi].hidden||mats[mj].hidden)continue;
    for(let k=0;k<3;k++){
     const gap=out[4*anchor+k]-out[4*id+k];
     const share=garmentPins[anchor]?0:.18;
     out[4*id+k]+=(.8-share)*gap;out[4*anchor+k]-=share*gap
    }
   }
   for(let i=0;i<looseIds.length;i++){
    const a=looseIds[pass%2?looseIds.length-1-i:i],mi=material[a];
    const sleeve=guardCode[a]>=8;
    if((sleeve?pass>=3:garmentKind[mi]!==5)||mats[mi].hidden)continue;
    for(let e=heads[a];e>=0;e=links[e]){
     const b=to[e];
     if(b<=a||(sleeve?garmentPins[b]!==2:garmentPins[a]&&garmentPins[b]))continue;
     const x=out[4*b]-out[4*a],y=out[4*b+1]-out[4*a+1],z=out[4*b+2]-out[4*a+2];
     const mag=Math.sqrt(x*x+y*y+z*z);
     if(mag<=.002)continue;
     const limit=.002+.20*len(sub(rest(b),rest(a)));
     if(mag<=limit)continue;
     // A seam can move the free side, but cannot undo limb clearance.
     const share=sleeve?.5:garmentPins[a]?0:garmentPins[b]?1:.5;
     const scale=.96*(1-limit/mag);
     for(let k=0;k<3;k++){
      const shift=(out[4*b+k]-out[4*a+k])*scale;
      out[4*a+k]+=shift*share;out[4*b+k]-=shift*(1-share)
     }
    }
   }
  }
  return changed
 }
