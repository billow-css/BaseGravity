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
  if(/jacket|pant|trunks|pocket|口袋|裤袋|ポケット|ショートパンツ|パンツ|短パン|hood|vest|topzip|scarf|cloth|dress|ワンピース|skirt|coat|shorts|trouser|sleeve|sweater|uniform|outfit|blouse|sock|stocking|tights|garment|衣|服|袖|裙|裤|褲|袜|襪|布料|スカート|マフラー|ズボン|タイツ|ジャケット|コート|セーター|ソックス|上着/i.test(name))return 3;
  if(/外套/.test(name))return 3;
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
 function volumePatch(center,sigma,ids,core=0,reference=null){
  const result=[],inv=1/(sigma*sigma),cut=Math.exp(-8),extent2=(4*sigma+core)**2;
  for(const id of ids){
   const l=id*16,p=reference?.get(id);
   const r2=p?(center[0]-p[0])**2+(center[1]-p[1])**2+(center[2]-p[2])**2:
    (center[0]-data[l])**2+(center[1]-data[l+1])**2+(center[2]-data[l+2])**2;
   if(r2>=extent2)continue;
   // At pad seams, differently tessellated glove and skin triangles
   // must translate together under the central contact area.
   const d2=(core?Math.max(0,Math.sqrt(r2)-core)**2:r2)*inv;
   result.push([id,(Math.exp(-.5*d2)-cut)/(1-cut)])
  }
  return result
 }
 const headLimit=radius=>Math.min(.012,radius*.30);
// #include "surface/morphs.js"
// #include "surface/forces.js"
// #include "surface/cloth.js"
// #include "surface/garment.js"
// #include "surface/layers.js"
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
    {heads,links,to,headMask,layerMask,layers,contactLayers,nodes,edges,smooth,clothIds,looseIds,sewn,owner,guards,garmentKind,guardCode,fur,points:rig.P||[],capsules:rig.capsules}):null;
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
// #include "surface/contacts.js"
// #include "surface/display.js"
 return {nerveMorph(rows){
   if(!rows?.length||rows.length>32000||rows.some(([i])=>!headMask[i]))return null;
   return makeMorph(rows,.105)
  },backend:kernel?"wasm":"portable",captureDynamics,applyDynamics,acceptFrame,alphaMasks:mask,renderLayers:layers,contactBends,inspectField,configureFields,get fieldKeys(){return [...customFields.keys()]},setPreset,get presetName(){return presetName},needsDisplay,get outputVersion(){return outputVersion},get matrices(){return pose},get poseVersion(){return poseVersion},settings,out,base,jaw,corners,upper,handles,faceRegion,channelLabel:key=>model.expressionCatalog?.find(m=>m.slot===key)?.label,onHead,petTarget,get posing(){return morphs.some(shape=>shape.moving)},floorContacts,pick,pt,patch,support,nudge,stroke,start,slide,bindGrab,bindSecond,dropOne,end,advance,sync,display,reset,
  get residual(){return residual},get compression(){return hook?.x||Math.max(0,...trail.map(c=>c.x))},get hook(){return hook},get active(){return !!hook||trail.length>0},get clothCount(){return nodes.length},get clothMass(){return nodes.reduce((sum,node)=>sum+node.mass,0)},get tick(){return tick}}
}

// #include "surface/picker.js"
