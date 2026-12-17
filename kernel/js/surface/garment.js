 // A skirt can be too far from the thigh in bind pose for triangle pairing.
 // Only test relevant limbs. Never classify unknown materials as loose panels.
 const lowerWear=/pants?|trousers?|shorts?|trunks|裤|褲|ズボン|パンツ|短パン/i;
 const hasPants=mats.some((m,i)=>layers[i]===3&&lowerWear.test(m.label+' '+(m.english||'')));
 const garmentKind=mats.map((m,i)=>{
  if(layers[i]!==3)return 0;
  const name=(m.label+' '+(m.english||'')).normalize('NFKC');
  if(/tight|legging|stocking|sock|skin.?suit|紧身|連褲襪|タイツ/i.test(name))return 0;
  // Bit 4 marks close-fitting outerwear. Keep the short travel limit.
  if(lowerWear.test(name)||hasPants&&/pocket|口袋|ポケット/i.test(name))return 5;
  if(/sleeve|袖/i.test(name))return 2;
  if(/coat|jacket|コート|ジャケット|外套|大衣/i.test(name))return 3;
  return /skirt|dress|裙|スカート|ワンピース/i.test(name)?1:0
 });
 const guards=garmentKind.some(Boolean)?rig.capsules.filter(c=>/[腿臂]$/.test(c.group||'')):[];
 const looseIds=[],sewn=[];
 if(guards.length){
  for(const id of clothIds)if(garmentKind[material[id]])looseIds.push(id);
  for(const n of nodes){
   const kind=garmentKind[material[n.i]];
   n.loose=kind>0&&kind<4
  }
  if(hasPants)bindTrim()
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
 function guardGarments(){
  if(!looseIds.length)return;
  if(kernel){kernel.garments(pose,base,out);return}
  for(const id of looseIds){
   const mi=material[id],kind=garmentKind[mi];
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
    if(!(kind&(/腿$/.test(group)?1:2)))continue;
    const t=axisFraction(p,a.p,b.p),d=sub(p,mix(a.p,b.p,t));
    if(dot(d,d)>(r+.055)**2)continue;
    const bind=sub(origin,mix(a.r,b.r,axisFraction(origin,a.r,b.r)));
    const radius=Math.min(r+.005,len(bind)),distance=len(d);
    if(distance>.0001&&radius-distance>deepest){
     deepest=radius-distance;radial=mul(d,deepest/distance)
    }
    if(dot(bind,normal)<.012)continue;
    const gap=dot(d,N),side2=Math.max(0,dot(d,d)-gap*gap);
    if(gap<-.55*r||side2>=radius*radius)continue;
    const travel=sub(mix(a.p,b.p,t),mix(a.old,b.old,t));
    const lead=clamp(dot(sub(travel,motion),N),0,.008);
    push=Math.max(push,Math.sqrt(radius*radius-side2)-gap+lead)
   }
   const correction=push>0?mul(N,Math.min(push,.16)):radial;
   if(correction)for(let l=0;l<3;l++)out[4*id+l]+=correction[l]
  }
  if(!hasPants)return;
  for(let pass=0;pass<5;pass++){
   for(const [id,anchor,mi,mj] of sewn){
    if(mats[mi].hidden||mats[mj].hidden)continue;
    for(let k=0;k<3;k++){
     const gap=out[4*anchor+k]-out[4*id+k];
     out[4*id+k]+=.62*gap;out[4*anchor+k]-=.18*gap
    }
   }
   for(let i=0;i<looseIds.length;i++){
    const a=looseIds[pass%2?looseIds.length-1-i:i],mi=material[a];
    if(garmentKind[mi]!==5||mats[mi].hidden)continue;
    for(let e=heads[a];e>=0;e=links[e]){
     const b=to[e];if(b<=a)continue;
     const x=out[4*b]-out[4*a],y=out[4*b+1]-out[4*a+1],z=out[4*b+2]-out[4*a+2];
     const mag=Math.sqrt(x*x+y*y+z*z);
     if(mag<=.002)continue;
     const limit=.002+.20*len(sub(rest(b),rest(a)));
     if(mag<=limit)continue;
     const scale=.48*(1-limit/mag);
     for(let k=0;k<3;k++){
      const shift=(out[4*b+k]-out[4*a+k])*scale;
      out[4*a+k]+=shift;out[4*b+k]-=shift
     }
    }
   }
  }
 }
