"use strict";
// Each realm compiles once. Static topology stays in the instance between frames.
function physicsInstance(pages,phase=()=>{}){
  const module=physicsInstance.module??=new WebAssembly.Module(Uint8Array.from(atob(physicsBytes),c=>c.charCodeAt(0)));
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages});
  const {exports:api}=new WebAssembly.Instance(module,{env:{phase,atan2:Math.atan2,hypot:Math.hypot,cos:Math.cos,sin:Math.sin,__linear_memory:memory,
   __indirect_function_table:new WebAssembly.Table({element:'anyfunc',initial:1})}});
  return {memory,api}
}
function createSurfaceKernel(model,pairs,material,size,layout){
 const {heads,links,to,headMask,layerMask,nodes,edges,smooth,clothIds,looseIds,sewn,owner,guards,garmentKind,fur,points,capsules}=layout;
 if(typeof WebAssembly==='undefined'||typeof physicsBytes==='undefined'||!size)return null;
 const {nv,data,mats}=model,capacity=pairs.length;
 const pairStart=64,vertices=pairStart+capacity*96,matrices=vertices+data.byteLength;
 const positions=matrices+size*4,offsets=positions+nv*12,flags=offsets+nv*16;
 const mask=flags+mats.length,head=Math.ceil((mask+nv)/8)*8,link=head+4*nv;
 const dest=link+links.byteLength,bend=dest+to.byteLength,state=Math.ceil((bend+4*nv)/8)*8;
 const target=state+72*nodes.length,info=target+24*nodes.length,edge=info+24*nodes.length;
 const patches=edge+8*edges.length,tail=patches+64*clothIds.length;
 const pts=tail+32*fur.length,caps=pts+24*points.length;
 const rows=caps+56*capsules.length,batch=4096;
 const anchors=rows+32*batch,anchorCount=nodes.reduce((sum,n)=>sum+n.anchors.length,0);
 const history=anchors+16*anchorCount;
  const projection=history+24*points.length,projectionAccum=Math.ceil((projection+12*nv)/8)*8;
  const projectionWeight=projectionAccum+24*nodes.length;
  const limbs=projectionWeight+8*nodes.length,garmentIds=limbs+160*guards.length;
  const seams=garmentIds+16*looseIds.length;
  const pins=seams+16*sewn.length;
  const pages=Math.ceil((pins+(looseIds.length?nv:0))/65536);
 if(pages>2048)return null;
 try{
  const {memory,api}=physicsInstance(pages);
  const mem=memory.buffer,ints=new Int32Array(mem),doubles=new Float64Array(mem);
  const pose=new Float32Array(mem,matrices,size),base=new Float32Array(mem,positions,nv*3);
  const out=new Float32Array(mem,offsets,nv*4),hidden=new Uint8Array(mem,flags,mats.length);
  new Float32Array(mem,vertices,data.length).set(data);
  ints.set(heads,head/4);ints.set(links,link/4);ints.set(to,dest/4);
  const soft=new Uint8Array(mem,mask,nv);
  for(let i=0;i<nv;i++)soft[i]=headMask[i]|layerMask[i];
  const cloth=new Float64Array(mem,state,nodes.length*9);
  const targets=new Float64Array(mem,target,nodes.length*3);
  const projectionData=new Float32Array(mem,projection,nv*3);
  const nodeIndex=new Map(nodes.map((node,i)=>[node,i]));
  nodes.forEach((node,i)=>{
   ints[info/4+6*i]=node.i;ints[info/4+6*i+1]=node.loose?1:0;
   doubles[info/8+3*i+1]=node.w;doubles[info/8+3*i+2]=node.mass;
   node.p=cloth.subarray(i*9,i*9+3);node.v=cloth.subarray(i*9+3,i*9+6);
   node.d=cloth.subarray(i*9+6,i*9+9);node.target=targets.subarray(i*3,i*3+3)
  });
  edges.forEach(([a,b],i)=>{ints[edge/4+2*i]=nodeIndex.get(a);ints[edge/4+2*i+1]=nodeIndex.get(b)});
  let patchCount=0;
  smooth.forEach((rows,i)=>{
   for(const [index,w] of rows){
    const ptr=patches+16*patchCount++;
    ints[ptr/4]=clothIds[i];ints[ptr/4+1]=index;doubles[ptr/8+1]=w
   }
  });
  sewn.forEach((pair,i)=>ints.set(pair,seams/4+4*i));
  looseIds.forEach((id,i)=>ints.set([id,layout.guardCode[id],material[id],owner[id]],garmentIds/4+4*i));
  const pointIndex=new Map(points.map((point,i)=>[point,i]));
  const bodies=new Map();
  let cursor=anchors;
  nodes.forEach((node,i)=>{
   for(const {point,scale} of node.anchors){
    if(!bodies.has(point))bodies.set(point,bodies.size);
    ints[cursor/4]=i;ints[cursor/4+1]=bodies.get(point);
    doubles[cursor/8+1]=scale;cursor+=16
   }
  });
  const attached=[...bodies.keys()],start=history/8;
  function feedback(dt,loose,fixed){
   for(let i=0;i<attached.length;i++)doubles.set(attached[i].old,start+i*3);
   api.feedback(state,info,anchors,anchorCount,history,dt,loose);
   for(let i=0;i<attached.length;i++){
    const point=attached[i],j=start+i*3;
    if(fixed?.has(point))continue;
    point.old[0]=doubles[j];point.old[1]=doubles[j+1];point.old[2]=doubles[j+2]
   }
  }
  fur.forEach(({i,a,b,t,blend},j)=>{
   const ptr=tail+32*j;
   ints.set([i,pointIndex.get(a),pointIndex.get(b)],ptr/4);
   doubles.set([t,blend],ptr/8+2)
  });
  let count=0;
  function replaceLayers(contacts){
   if(contacts.length>capacity)return false;
   count=contacts.length;
   contacts.forEach((t,i)=>{
    const p=pairStart+96*i;
    ints.set([t.id,t.a,t.b,t.c,material[t.id],t.mi],p/4);
    doubles.set([t.A,t.B,t.C,t.inv,t.margin,t.sign],p/8+3)
   });
   return true
  }
  replaceLayers(pairs);
  const cached=new WeakMap();
  function batches(list,width,apply){
   let a=cached.get(list);
   if(!a){
    a=new Float64Array(list.length*width);
    for(let i=0;i<list.length;i++)a.set(list[i],i*width);
    cached.set(list,a)
   }
   for(let i=0;i<a.length;i+=batch*width){
    const part=a.subarray(i,i+batch*width);
    doubles.set(part,rows/8);apply(part.length/width)
   }
  }
  return {
   cloth,targets,replaceLayers,
   morph(list,m,dst,scale,x){
    pose.set(m);out.set(dst);
    batches(list,4,count=>api.morph(rows,count,vertices,matrices,size,offsets,nv,scale,x));
    dst.set(out)
   },
   paint(list,dst,delta,x,share){
    out.set(dst);
    batches(list,2,count=>api.paint(rows,count,offsets,nv,...delta,x,share));
    dst.set(out)
   },
   advance(dt,live,settings,m,src,fixed){
    if(!nodes.length)return;
    pose.set(m);base.set(src);
    api.fabric(state,nodes.length,info,target,edge,edges.length,vertices,matrices,size,positions,dt,settings.cloth,settings.g,+live);
    if(anchorCount&&settings.cloth)feedback(dt,settings.cloth,fixed)
   },
   scatter(dst){
    if(!patchCount)return;
    out.set(dst);api.scatter(state,patches,patchCount,offsets);dst.set(out)
   },
   // Stage interleaved offsets directly in the existing WASM projection
   // buffer. Avoid a host call per component from the generic solver.
   captureCloth(dst){
    for(let p=0;p<clothIds.length;p++){
     const i=clothIds[p],j=i*3,k=i*4;
     for(let n=0;n<3;n++)projectionData[j+n]=dst[k+n]
    }
   },
   retainCloth(dst,dt){
    let changed=false;
    for(let p=0;p<clothIds.length;p++){
     const i=clothIds[p],j=i*3,k=i*4;
     const x=dst[k]-projectionData[j],y=dst[k+1]-projectionData[j+1],z=dst[k+2]-projectionData[j+2];
     projectionData[j]=x;projectionData[j+1]=y;projectionData[j+2]=z;
     if(x*x+y*y+z*z>1e-14)changed=true
    }
    if(changed)api.projectCloth(state,patches,patchCount,projection,nodes.length,projectionAccum,projectionWeight,dt)
   },
   projectCloth(delta,dt){
    if(!patchCount)return;
    projectionData.set(delta);
    api.projectCloth(state,patches,patchCount,projection,nodes.length,projectionAccum,projectionWeight,dt)
   },
   garments(m,src,dst){
    guards.forEach(({a,b,r,group},i)=>{
     const j=limbs/8+i*20;
     doubles.set(a.p,j);doubles.set(b.p,j+3);doubles.set(a.old,j+6);doubles.set(b.old,j+9);
     doubles.set(a.r,j+12);doubles.set(b.r,j+15);doubles[j+18]=r;doubles[j+19]=/腿$/.test(group)?1:2
    });
    for(let i=0;i<mats.length;i++)hidden[i]=+!!mats[i].hidden;
    pose.set(m);base.set(src);out.set(dst);
    const changed=api.garments(garmentIds,looseIds.length,limbs,guards.length,vertices,matrices,size,positions,offsets,flags,state,info,seams,sewn.length,head,link,dest,pins);
    dst.set(out);return changed
   },
   compress(src,dst){
    points.forEach(({p},i)=>doubles.set(p,pts/8+i*3));
    capsules.forEach(({a,b,r},i)=>{
     const ptr=caps/8+i*7;
     doubles.set(a.p,ptr);doubles.set(b.p,ptr+3);doubles[ptr+6]=r
    });
    base.set(src);out.set(dst);api.compress(tail,fur.length,pts,caps,capsules.length,positions,offsets);dst.set(out)
   },
   floor(src,dst,cover){
    base.set(src);out.set(dst);
    const result=api.floorCover(positions,offsets,mask,nv,cover);
    dst.set(out);return result
   },
   bends(src,dst,result){
    base.set(src);out.set(dst);
    api.bends(positions,offsets,head,dest,link,bend,8,nv);
    if(ints[3]<0)return null;
    const start=4*ints[2],length=4*(ints[3]-ints[2]+1);
    result.set(new Int8Array(mem,bend+start,length),start);
    return [start,length]
   },
   skin(m,dst){
    pose.set(m);api.skin(vertices,nv,matrices,size,positions);dst.set(base)
   },
   layers(m,src,dst,refresh,outward){
    for(let i=0;i<mats.length;i++){
     const kind=layout.contactLayers[i];
     hidden[i]=mats[i].hidden||outward&&layout.layers[i]<2?1:kind!==layout.layers[i]?2:0
    }
    if(refresh){pose.set(m);base.set(src)}
    out.set(dst);
    api.layers(pairStart,count,vertices,matrices,size,positions,offsets,flags,+refresh,+outward);
    dst.set(out)
   }
  }
 }catch(error){
  console.warn('WASM 初始化失败，使用通用 WASM 表面求解',error);return null
 }
}
function createBVHKernel(root,ids,faces,xyz){
 if(typeof WebAssembly==='undefined'||!ids.length)return null;
 try{
  const nodes=[];
  function flatten(t){
   const index=nodes.length;
   const node={t,right:0};nodes.push(node);
   if(t.a){flatten(t.a);node.right=flatten(t.b)}
   node.skip=nodes.length;
   return index
  }
  flatten(root);
  const boxes=64,indices=boxes+40*nodes.length,positions=indices+ids.length*12;
  const delta=positions+xyz.byteLength,pages=Math.ceil((delta+xyz.length/3*16)/65536);
  if(pages>2048)return null;
  const {memory,api}=physicsInstance(pages);
  const ints=new Uint32Array(memory.buffer),vertices=new Float32Array(memory.buffer,positions,xyz.length);
  const answer=new Float64Array(memory.buffer,8,3);
  nodes.forEach(({t,skip,right},i)=>ints.set([3*t.lo,3*t.hi,skip,right],boxes/4+10*i+6));
  for(let i=0;i<ids.length;i++)for(let k=0;k<3;k++){
   const v=faces[ids[i]+k];
   if(!(v<xyz.length/3))return null;
   ints[indices/4+i*3+k]=v
  }
  const count=nodes.length;
  return {
   fit(src,out){
    vertices.set(src);new Float32Array(memory.buffer,delta,out.length).set(out);
    api.combine(positions,delta,xyz.length/3);api.refit(boxes,count,indices,positions)
   },
   query(p,r){
    return api.nearest(boxes,count,indices,positions,p[0],p[1],p[2],r*r,8)?Array.from(answer):null
   }
  }
 }catch(e){console.warn('BVH 使用通用 WASM 路径',e);return null}
}

function createRigKernel(body,springs,stops,links,contacts,limits,handPoints,neck,head,trunk){
 if(typeof WebAssembly==='undefined')return null;
 try{
  const index=q=>{const i=body.indexOf(q);if(i<0)throw Error('unknown rig point');return i};
  const start=8,spring=start+body.length*9,stop=spring+springs.length*5;
  const bone=stop+stops.length*5,pair=bone+links.length*5,limb=pair+contacts.length*5;
  let callback;
  const base=limb+limits.length*46,spheres=base+3,caps=spheres+7*body.length;
  const depths=caps+7*body.length*4;
  const {memory,api}=physicsInstance(Math.ceil((depths+body.length)/8192),(j,k)=>callback(j,k));
  const buf=new Float64Array(memory.buffer),neckIds=[index(neck),index(head)];
  const trunkIds=[...trunk.map(index),index(head)];
  const hands=body.map(q=>handPoints.includes(q));
  function setup(list,offset){
   list.forEach(({a,b,l,k,tensionOnly},i)=>buf.set([index(a),index(b),l,k,+!!tensionOnly],offset+i*5))
  }
  setup(springs,spring);setup(stops,stop);setup(links,bone);
  contacts.forEach(([a,b],i)=>buf.set([index(a.a),index(a.b),index(b.a),index(b.b),a.r+b.r],pair+i*5));
  limits.forEach((t,i)=>{
   const {a,b,c,d,u,fold,l1,l2,isLeg,tip}=t;
   const {axis,side,flex,length,bend,lateral}=tip.end;
   buf.set([index(a),index(b),index(c),index(d),l1,l2,+isLeg,...u,...fold,...sub(c.r,b.r),
    ...axis,...side,...flex,length,bend,lateral],limb+46*i)
  });
  function write(i){
   const q=body[i],j=start+9*i;
   for(let k=0;k<3;k++){buf[j+k]=q.p[k];buf[j+k+3]=q.old[k]}
  }
  function read(i){
   const q=body[i],j=start+9*i;
   for(let k=0;k<3;k++){q.p[k]=buf[j+k];q.old[k]=buf[j+3+k]}
  }
  let count=0;
  project.refreshPairs=()=>{
   for(let i=0;i<contacts.length;i++){const [a,b,margin]=contacts[i];buf[pair+5*i+4]=a.r+b.r-(margin||0)}
  };
  project.prepare=list=>{
   count=list.length;
   list.forEach(({a,b,r},i)=>{
    buf.set(a.p,caps+i*7);buf.set(b.p,caps+i*7+3);buf[caps+i*7+6]=r
   });
   body.forEach(({p,radius},i)=>{buf.set(p,spheres+i*7);buf[spheres+i*7+6]=radius})
  };
  function readPoint(p){for(let i=0;i<3;i++)p[i]=buf[base+i]}
  project.tail=(p,radius)=>{
   buf.set(p,base);api.tailContact(base*8,caps*8,count,radius);readPoint(p)
  };
  project.avoid=(p,radius,scale,ear)=>{
   buf.set(p,base);api.avoid(base*8,spheres*8,body.length,radius,scale,ear?neckIds[0]:-1,ear?neckIds[1]:-1);readPoint(p)
  };
  return project;
  function project(dt,range,friction,hooks,handler,track=false){
   if(track)buf.fill(0,depths,depths+body.length);
   for(let i=0;i<body.length;i++){
    write(i);
    const q=body[i],j=start+9*i;
    buf[j+6]=q.inv;buf[j+7]=q.floor??q.radius;buf[j+8]=hands[i]?friction:(q.traction??.82)
   }
   for(let i=0;i<springs.length;i++)buf[spring+5*i+3]=springs[i].k;
   for(let i=0;i<stops.length;i++)buf[stop+5*i+2]=stops[i].l;
   for(let i=0;i<links.length;i++)buf[bone+5*i+3]=links[i].k;
   for(let i=0;i<limits.length;i++){
    const t=limits[i],j=limb+46*i+28;
    for(let k=0;k<3;k++)buf.set(t.upper.rotation[k],j+3*k);
    buf[j+16]=t.range??range;buf[j+17]=t.tipRange??range;
    const {toEye,palm}=t.tip;
    buf[j+9]=+(!!toEye&&!!palm);
    if(toEye&&palm){buf.set(toEye,j+10);buf.set(palm,j+13)}
   }
   callback=(j,stage)=>{
    if(stage===1){
     const ids=j%3===2?trunkIds:neckIds;
     for(const i of ids)read(i);
     handler(j,stage);
     for(const i of ids)write(i);
     return
    }
    for(let i=0;i<body.length;i++)read(i);
    handler(j,stage);
    if(stage!==-1)for(let i=0;i<body.length;i++)write(i)
   };
   try{
    api.project(start*8,body.length,spring*8,springs.length,stop*8,stops.length,bone*8,links.length,
     pair*8,contacts.length,limb*8,limits.length,range,dt,hooks,track?depths*8:0)
   }finally{callback=null}
   for(let i=0;i<body.length;i++){read(i);if(track&&body[i].traction!=null)body[i].depthSum=buf[depths+i]}
  }
 }catch(e){console.warn('骨架约束使用通用 WASM 路径',e);return null}
}

// Rebuild the bind-pose index only on import or layer visibility changes.
// Discard it as soon as the binary returns the sparse layer contacts.
createSurfaceKernel.bindLayers=function(model,material,layers,head,group,mask){
 const {faces,nv,data,mats}=model;
 if(faces.length%3||data.length!==nv*16||nv>300000)return null;
 const textures=[...new Set(mats.map(m=>mask[m.tex]).filter(Boolean))];
 const start=64,idx=start+data.byteLength,mat=idx+4*faces.length;
 const layer=mat+4*nv,tex=layer+4*mats.length,alpha=tex+4*mats.length;
 const headPtr=alpha+textures.length*262144,groups=Math.ceil((headPtr+nv)/8)*8;
 const bins=groups+4*nv,last=bins+4*262144,pairs=Math.ceil((last+4*faces.length/3)/8)*8;
 const cells=pairs+144*nv,capacity=Math.max(16384,faces.length*3);
 const pages=Math.ceil((cells+20*capacity)/65536);
 if(pages>2048)return null;
 try{
  const {memory,api}=physicsInstance(pages),mem=memory.buffer;
  const u8=new Uint8Array(mem),ints=new Int32Array(mem),floats=new Float64Array(mem);
  new Float32Array(mem,start,data.length).set(data);
  ints.set(faces,idx/4);ints.set(material,mat/4);ints.set(layers,layer/4);
  ints.set(mats.map(m=>textures.indexOf(mask[m.tex])),tex/4);
  textures.forEach((t,k)=>{for(let i=0;i<262144;i++)u8[alpha+k*262144+i]=t[i*4+3]});
  u8.set(head,headPtr);ints.set(group,groups/4);
  const count=api.bindLayers(start,nv,idx,faces.length,mat,layer,tex,alpha,headPtr,groups,bins,cells,capacity,last,pairs);
  if(count<0)return null;
  const result=[];
  for(let i=0;i<count;i++){
   const p=pairs+72*i,k=p/4,j=p/8;
   const id=ints[k],a=ints[k+1],b=ints[k+2],c=ints[k+3];
   result.push({id,a,b,c,mi:material[a],A:floats[j+2],B:floats[j+3],C:floats[j+4],
    sign:floats[j+5],margin:floats[j+6],inv:floats[j+7],dist:floats[j+8],nx:0,ny:0,nz:0})
  }
  return result
 }catch(e){console.warn('层间配对使用通用 WASM 路径',e);return null}
};
