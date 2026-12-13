"use strict";
// Each realm compiles once. Static topology stays in the instance between frames.
function physicsInstance(pages,phase=()=>{}){
  const module=physicsInstance.module??=new WebAssembly.Module(Uint8Array.from(atob(physicsBytes),c=>c.charCodeAt(0)));
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages});
  const {exports:api}=new WebAssembly.Instance(module,{env:{phase,atan2:Math.atan2,hypot:Math.hypot,cos:Math.cos,sin:Math.sin,__linear_memory:memory,
   __indirect_function_table:new WebAssembly.Table({element:'anyfunc',initial:1})}});
  return {memory,api}
}
function createSurfaceKernel(model,pairs,material,size){
 if(typeof WebAssembly==='undefined'||typeof physicsBytes==='undefined'||!size)return null;
 const {nv,data,mats}=model,count=pairs.length;
 const pairStart=64,vertices=pairStart+count*96,matrices=vertices+data.byteLength;
 const positions=matrices+size*4,offsets=positions+nv*12,flags=offsets+nv*16;
 const pages=Math.ceil((flags+mats.length)/65536);
 if(pages>2048)return null;
 try{
  const {memory,api}=physicsInstance(pages);
  const mem=memory.buffer,ints=new Int32Array(mem),doubles=new Float64Array(mem);
  const pose=new Float32Array(mem,matrices,size),base=new Float32Array(mem,positions,nv*3);
  const out=new Float32Array(mem,offsets,nv*4),hidden=new Uint8Array(mem,flags,mats.length);
  new Float32Array(mem,vertices,data.length).set(data);
  pairs.forEach((t,i)=>{
   const p=pairStart+96*i;
   ints.set([t.id,t.a,t.b,t.c,material[t.id],t.mi],p/4);
   doubles.set([t.A,t.B,t.C,t.inv,t.margin,t.sign],p/8+3)
  });
  return {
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
  console.warn('WASM 初始化失败，使用 JS 表面求解',error);return null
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
  const pages=Math.ceil((positions+xyz.byteLength)/65536);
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
   fit(){vertices.set(xyz);api.refit(boxes,count,indices,positions)},
   query(p,r){
    return api.nearest(boxes,count,indices,positions,p[0],p[1],p[2],r*r,8)?Array.from(answer):null
   }
  }
 }catch(e){console.warn('BVH 使用 JS 回退',e);return null}
}

function createRigKernel(body,springs,stops,links,contacts,limits,handPoints,neck,head,trunk){
 if(typeof WebAssembly==='undefined')return null;
 try{
  const index=q=>{const i=body.indexOf(q);if(i<0)throw Error('unknown rig point');return i};
  const start=8,spring=start+body.length*9,stop=spring+springs.length*5;
  const bone=stop+stops.length*5,pair=bone+links.length*5,limb=pair+contacts.length*5;
  let callback;
  const {memory,api}=physicsInstance(Math.ceil((limb+limits.length*44)/8192),(j,k)=>callback(j,k));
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
    ...axis,...side,...flex,length,bend,lateral],limb+44*i)
  });
  function write(i){
   const q=body[i],j=start+9*i;
   for(let k=0;k<3;k++){buf[j+k]=q.p[k];buf[j+k+3]=q.old[k]}
  }
  function read(i){
   const q=body[i],j=start+9*i;
   for(let k=0;k<3;k++){q.p[k]=buf[j+k];q.old[k]=buf[j+3+k]}
  }
  return function project(dt,range,friction,hooks,handler){
   for(let i=0;i<body.length;i++){
    write(i);
    const q=body[i],j=start+9*i;
    buf[j+6]=q.inv;buf[j+7]=q.floor??q.radius;buf[j+8]=hands[i]?friction:.82
   }
   for(let i=0;i<springs.length;i++)buf[spring+5*i+3]=springs[i].k;
   for(let i=0;i<stops.length;i++)buf[stop+5*i+2]=stops[i].l;
   for(let i=0;i<links.length;i++)buf[bone+5*i+3]=links[i].k;
   for(let i=0;i<limits.length;i++){
    const t=limits[i],j=limb+44*i+28;
    for(let k=0;k<3;k++)buf.set(t.upper.rotation[k],j+3*k);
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
 }catch(e){console.warn('骨架约束使用 JS 回退',e);return null}
}
