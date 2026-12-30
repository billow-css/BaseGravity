 // Sample from both sides: a fine garment can dent through the middle
 // of a coarse skin triangle without covering any of its vertices.
 const inferred=new Set();
 function bindLayers(visibleLayers=contactLayers){
  if(!visibleLayers.some(Boolean))return [];
  const hash=new Map(),cell=.018,reach=.055;
  const code=(x,y,z)=>(x*2048+y)*2048+z;
  const bin=v=>Math.floor(v/cell);
  // Keep UV seams, lining and loose panels distinct even if an exporter
  // assigned a single material to the body and its clothing.
  const group=new Int32Array(nv).fill(-1);
  for(let i=0;i<nv;i++)if(group[i]<0&&visibleLayers[material[i]]){
   let n=1;queue[0]=i;group[i]=i;
   for(let j=0;j<n;j++)for(let e=heads[queue[j]];e>=0;e=links[e]){
    const b=to[e];
    if(group[b]<0&&material[b]===material[i]){queue[n++]=b;group[b]=i}
   }
  }
  if(typeof createSurfaceKernel==='function'&&createSurfaceKernel.bindLayers){
   const packed=createSurfaceKernel.bindLayers(model,material,visibleLayers,contactMask,group,mask);
   if(packed){
    for(const {id,mi} of packed){
     if(visibleLayers[material[id]]<0)inferred.add(mats[material[id]]);
     if(visibleLayers[mi]<0)inferred.add(mats[mi])
    }
    return packed
   }
  }
  for(const [mi,m] of mats.entries()){
   if(!visibleLayers[mi])continue;
   for(let j=m.start;j<m.start+m.size;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(contactMask[a]||contactMask[b]||contactMask[c])continue;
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
   const mi=material[id],layer=visibleLayers[mi];
   if(!layer||contactMask[id])continue;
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
     const other=visibleLayers[t.mi],{a,b,c,u,v}=t;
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
    if(visibleLayers[pair.mi]<0)inferred.add(mats[pair.mi])
   }
  }
  return pairs
 }
 // A long glove is a support for its sleeve, never a contact target for
 // the fingers. Keep authored gaps and the original openings at rest.
 function bindVisible(visible){
  const pairs=bindLayers(visible);
  if(contactMask===headMask)return pairs;
  return pairs.filter(t=>{
   const source=material[t.id],target=t.mi;
   const inner=t.sign>0?source:target,outer=t.sign>0?target:source;
   if(contactLayers[outer]!==layers[outer])return false;
   if(contactLayers[inner]===layers[inner])return true;
   if(!(garmentKind[outer]&2))return false;
   const first=guardCode[t.id]>>3,second=guardCode[t.a]>>3;
   if(!first||!second||guards[first-1].group!==guards[second-1].group)return false;
   const p=rest(t.id),a=rest(t.a),b=rest(t.b),c=rest(t.c),j=t.id*16;
   const q=add(mul(a,t.A),add(mul(b,t.B),mul(c,t.C)));
   const gap=t.sign*dot(sub(q,p),[data[j+3],data[j+4],data[j+5]]);
   t.margin=Math.min(.003,gap*.75);
   return gap>.0001
  })
 }
 // Bind all layers first for material inference and native buffer sizing.
 const activeLayers=contactLayers.slice();
 let covered=bindVisible(activeLayers),layerCount=covered.length;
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
 // A hidden neighbour must not block the next visible hit on the same ray.
 function refreshLayerContacts(){
  let changed=false;
  for(let i=0;i<mats.length;i++){
   const layer=mats[i].hidden?0:contactLayers[i];
   if(activeLayers[i]!==layer){activeLayers[i]=layer;changed=true}
  }
  if(!changed)return;
  covered=bindVisible(activeLayers);
  layerCount=covered.length;
  if(kernel&&kernel.replaceLayers(covered))covered.length=0;
  normalVersion=-1
 }
 function separateLayers(outward=false){
  refreshLayerContacts();
  if(!layerCount)return;
  if(kernel&&!covered.length){
   kernel.layers(pose,base,out,normalVersion!==poseVersion,outward);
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
    if(outward&&(layers[t.mi]<2||layers[material[id]]<2))continue;
    const k=id*4;
    const dx=A*(base[a*3]+out[a*4])+B*(base[b*3]+out[b*4])+C*(base[c*3]+out[c*4])-base[id*3]-out[k];
    const dy=A*(base[a*3+1]+out[a*4+1])+B*(base[b*3+1]+out[b*4+1])+C*(base[c*3+1]+out[c*4+1])-base[id*3+1]-out[k+1];
    const dz=A*(base[a*3+2]+out[a*4+2])+B*(base[b*3+2]+out[b*4+2])+C*(base[c*3+2]+out[c*4+2])-base[id*3+2]-out[k+2];
    const gap=dx*nx+dy*ny+dz*nz;
    if(gap>=t.margin-.00001)continue;
    const slip2=Math.max(0,dx*dx+dy*dy+dz*dz-gap*gap);
    if(slip2>.0064||gap<-.085)continue;
    const push=Math.min(.02,t.margin-gap);
    // A limb has already displaced the inner panel. Only move the outer
    // panel in this pass so that it cannot press the lining into the limb.
    const support=contactLayers[t.mi]!==layers[t.mi]||contactLayers[material[id]]!==layers[material[id]];
    const share=outward||support?(t.sign>0?0:1):(t.sign>0?.9:.1);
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
