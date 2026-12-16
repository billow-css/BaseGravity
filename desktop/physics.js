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
 const {heads,links,to,headMask,layerMask,panel,nodes,edges,smooth,clothIds,fur,points,capsules}=layout;
 if(typeof WebAssembly==='undefined'||typeof physicsBytes==='undefined'||!size)return null;
 const {nv,data,mats}=model,count=pairs.length;
 const pairStart=64,vertices=pairStart+count*96,matrices=vertices+data.byteLength;
 const positions=matrices+size*4,offsets=positions+nv*12,flags=offsets+nv*16;
 const mask=flags+mats.length,head=Math.ceil((mask+nv)/8)*8,link=head+4*nv;
 const dest=link+links.byteLength,bend=dest+to.byteLength,state=Math.ceil((bend+4*nv)/8)*8;
 const target=state+72*nodes.length,info=target+24*nodes.length,edge=info+16*nodes.length;
 const patches=edge+8*edges.length,tail=patches+64*clothIds.length;
 const pts=tail+32*fur.length,caps=pts+24*points.length;
 const pn=panel?.count||0,pc=panel?.edges.length||0;
 const radii=caps+56*capsules.length,ps=radii+8*pn*capsules.length;
 const pi=ps+72*pn,pe=pi+40*pn,hash=pe+40*pc;
 const buckets=pn?2**Math.ceil(Math.log2(Math.max(64,pn*2))):0,next=hash+4*buckets;
 const rows=Math.ceil((next+4*pn)/8)*8,batch=4096;
 const pages=Math.ceil((rows+32*batch)/65536);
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
  function writeCapsules(bind){
   capsules.forEach(({a,b,r},i)=>{
    const j=caps/8+i*7;
    doubles.set(bind&&a.r||a.p,j);doubles.set(bind&&b.r||b.p,j+3);doubles[j+6]=r
   })
  }
  if(panel){
   panel.state=new Float64Array(mem,ps,pn*9);
   doubles.set(panel.info,pi/8);
   panel.edges.forEach((e,i)=>doubles.set(e,pe/8+5*i));
   writeCapsules(true);
   api.panelBind(radii,pi,pn,vertices,caps,capsules.length)
  }
  const nodeIndex=new Map(nodes.map((node,i)=>[node,i]));
  nodes.forEach((node,i)=>{
   ints[info/4+4*i]=node.i;doubles[info/8+2*i+1]=node.w;
   node.v=cloth.subarray(i*9+3,i*9+6);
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
  const pointIndex=new Map(points.map((point,i)=>[point,i]));
  fur.forEach(({i,a,b,t,blend},j)=>{
   const ptr=tail+32*j;
   ints.set([i,pointIndex.get(a),pointIndex.get(b)],ptr/4);
   doubles.set([t,blend],ptr/8+2)
  });
  pairs.forEach((t,i)=>{
   const p=pairStart+96*i;
   ints.set([t.id,t.a,t.b,t.c,material[t.id],t.mi],p/4);
   doubles.set([t.A,t.B,t.C,t.inv,t.margin,t.sign],p/8+3)
  });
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
   cloth,targets,
   stepPanel(dt,g,live,src,grip,goal){
    base.set(src);
    writeCapsules(false);
    api.panelStep(ps,pi,pn,pe,pc,positions,vertices,caps,capsules.length,radii,hash,next,buckets-1,
     dt,g,+live,+panel.ready,grip,...goal)
   },
   drawPanel(src,dst){
    base.set(src);out.set(dst);api.panelDraw(ps,pi,pn,positions,offsets);dst.set(out)
   },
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
   advance(dt,live,settings,m,src){
    if(!nodes.length)return;
    pose.set(m);base.set(src);
    api.fabric(state,nodes.length,info,target,edge,edges.length,vertices,matrices,size,positions,dt,settings.cloth,settings.g,+live)
   },
   scatter(dst){
    if(!patchCount)return;
    out.set(dst);api.scatter(state,patches,patchCount,offsets);dst.set(out)
   },
   compress(src,dst){
    points.forEach(({p},i)=>doubles.set(p,pts/8+i*3));
    writeCapsules(false);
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
   layers(m,src,dst,refresh){
    for(let i=0;i<mats.length;i++)hidden[i]=+!!mats[i].hidden;
    if(refresh){pose.set(m);base.set(src)}
    out.set(dst);
    api.layers(pairStart,count,vertices,matrices,size,positions,offsets,flags,+refresh);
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
  const {memory,api}=physicsInstance(Math.ceil((caps+7*body.length*4)/8192),(j,k)=>callback(j,k));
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
  function project(dt,range,friction,hooks,handler){
   for(let i=0;i<body.length;i++){
    write(i);
    const q=body[i],j=start+9*i;
    buf[j+6]=q.inv;buf[j+7]=q.floor??q.radius;buf[j+8]=hands[i]?friction:.82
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
     pair*8,contacts.length,limb*8,limits.length,range,dt,hooks)
   }finally{callback=null}
   for(let i=0;i<body.length;i++)read(i)
  }
 }catch(e){console.warn('骨架约束使用通用 WASM 路径',e);return null}
}

// Pack the bind pose once. The temporary spatial index is discarded as
// soon as the binary returns the sparse layer contacts.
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
