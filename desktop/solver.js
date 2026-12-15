"use strict";
// Host bindings for the compiled solver. Objects stay in the same JS realm
// as the renderer and input handlers. Wasm holds references, not copies.
function instantiateSolver(solverBytes,native){
 const globals={add,sub,mul,dot,len,unit,cross,mix,mid,clamp,applyR,frame,axes,neckLimits,jointPresets,
  Math,Number,Map,Set,Object,Error,Boolean,Infinity,undefined,NaN,
  Float32Array,Int32Array,Float64Array,Uint8Array,Uint32Array,
  document:globalThis.document,meshPicker,carryBlend,...native};
 let values,functions;
 const h={
  getGlobal:k=>globals[k],constant:i=>values[i],missing:()=>undefined,
  bind:(i,env)=>{const fn=functions.get(i);return (...args)=>fn(env,args)},
  clone:a=>a.slice(),env:parent=>[parent],getSlot:(a,i)=>a[i],setSlot:(a,i,v)=>a[i]=v,
  flag:Boolean,truth:a=>+!!a,empty:a=>+(a==null),box:a=>a,number:Number,
  type:a=>typeof a,negate:a=>-a,fail:e=>{throw e},
  add:(a,b)=>a+b,pow:(a,b)=>a**b,mod:(a,b)=>a%b,
  eq:(a,b)=>a===b,ne:(a,b)=>a!==b,lt:(a,b)=>a<b,le:(a,b)=>a<=b,gt:(a,b)=>a>b,ge:(a,b)=>a>=b,
  and:(a,b)=>a&b,or:(a,b)=>a|b,shl:(a,b)=>a<<b,shr:(a,b)=>a>>b,
  get:(a,k)=>a[k],set:(a,k,v)=>a[k]=v,object:()=>({}),array:()=>[],
  regex:s=>{const {pattern,flags}=JSON.parse(s);return new RegExp(pattern,flags)},
  getter:(a,k,get)=>Object.defineProperty(a,k,{get,enumerable:true,configurable:true}),
  keys:Object.keys,iter:a=>a[Symbol.iterator](),next:i=>i.next(),
  append:(a,v)=>{a.push(v);return a},extend:(a,v)=>{a.push(...v);return a},
  copy:Object.assign,rest:(a,i)=>a.slice(i),construct:Reflect.construct,invoke:Reflect.apply,
  call0:(fn,t)=>fn.call(t),call1:(fn,t,a)=>fn.call(t,a),
  call2:(fn,t,a,b)=>fn.call(t,a,b),call3:(fn,t,a,b,c)=>fn.call(t,a,b,c),
  call4:(fn,t,a,b,c,d)=>fn.call(t,a,b,c,d)
 };
 for(let i=5;i<=15;i++)h['call'+i]=(fn,t,...args)=>Reflect.apply(fn,t,args);
 const module=new WebAssembly.Module(Uint8Array.from(atob(solverBytes),c=>c.charCodeAt(0)));
 const api=new WebAssembly.Instance(module,{h}).exports;
 functions=api.functions;
 const data=new Uint8Array(api.values.buffer);
 values=JSON.parse(new TextDecoder().decode(data.subarray(0,data[data.length-1]?data.length:data.indexOf(0))));
 const apiJS=functions.get(0)(null,[]),surface=apiJS.hybridSurface;
 apiJS.hybridSurface=(model,r,...args)=>{
  const s=surface(model,r,...args);
  if(r.chains?.length)attachChainMesh(model,r,s,apiJS.collisionMesh);
  return s
 };
 return apiJS
}

// Fit contact samples to skinned chains. The body BVH excludes the chains' own triangles.
function attachChainMesh(model,r,s,buildMesh){
 const {data,faces,mats}=model,byBone=new Map(),byNode=new Map(),sections=[];
 for(const chain of r.chains){
  if(chain.nodes.length<2)continue;
  let reach=0;
  chain.nodes.forEach((node,i)=>{
   if(i)reach+=node.l;
   const part={node,chain,i,reach,vertices:[],radius:0};
   if(i<chain.ids.length)byBone.set(chain.ids[i],part);
   byNode.set(node,part);sections.push(part)
  })
 }
 const owners=new Map();
 for(let v=0;v<model.nv;v++){
  let owner,weight=0,total=0;
  for(let k=v*16+8;k<v*16+12;k++){
   const part=byBone.get(data[k]);if(!part)continue;
   total+=data[k+4];if(data[k+4]>weight){weight=data[k+4];owner=part}
  }
  if(owner&&total>=.5)owners.set(v,owner)
 }
 if(!owners.size)return;
 const selfFaces=new Uint32Array(faces.length),selfMats=[];
 let countFaces=0;
 for(const m of mats){
  if(m.expressionLayer)continue;
  const start=countFaces,seen=new Set();
  for(let f=m.start;f<m.start+m.size;f+=3){
   let tail=false;
   for(let j=f;j<f+3;j++){
    // A shared boundary vertex can occur on both the garment and the skin.
    // Do not let the chain's own skin feed back into its body contact.
    const v=faces[j],part=owners.get(v);if(!part)continue;
    tail=true;if(seen.has(v))continue;seen.add(v);
    const {node,chain,i}=part,axis=unit(sub((chain.nodes[i+1]||node).r,(chain.nodes[i-1]||node).r));
    const offset=sub([data[v*16],data[v*16+1],data[v*16+2]],node.r);
    const radius=len(sub(offset,mul(axis,dot(axis,offset))));
    if(Number.isFinite(radius))part.vertices.push({m,radius})
   }
   if(!tail)for(let j=f;j<f+3;j++)selfFaces[countFaces++]=faces[j]
  }
  if(countFaces>start)selfMats.push({start,size:countFaces-start,color:m.color,get hidden(){return m.hidden}})
 }
 for(const part of sections)part.vertices.sort((a,b)=>a.radius-b.radius);
 const samples=[];let mask,query=null;
 function refresh(){
  const next=mats.map(m=>m.hidden||m.color[3]<.12?'0':'1').join('');
  if(next===mask)return false;
  mask=next;samples.length=0;query=null;
  for(const part of sections){
   const visible=part.vertices.filter(v=>!v.m.hidden&&v.m.color[3]>=.12);
   part.radius=visible.length?clamp(visible[Math.floor(.9*visible.length)].radius,.006,.22):0;
   if(!part.i)continue;
   const a=part.chain.nodes[part.i-1],b=part.node;
   // Manual chains include a terminal node without a matching bone index.
   if(part.i>=part.chain.ids.length)part.radius=byNode.get(a).radius;
   if(!part.radius)continue;
   const prev=byNode.get(a).radius||part.radius;
   const count=clamp(Math.ceil(b.l/Math.max(.008,.75*Math.min(prev,part.radius))),1,24);
   for(let j=1;j<=count;j++)samples.push({a,b,t:j/count,radius:prev+(part.radius-prev)*j/count})
  }
  return true
 }
 refresh();
 function pick(hit){
  if(!hit)return null;
  const weights=new Map();let best=0,winner,total=0;
  hit.ids.forEach((v,j)=>{
   for(let k=v*16+8;k<v*16+12;k++){
    const part=byBone.get(data[k]);if(!part)continue;
    const w=data[k+4]*hit.w[j];total+=w;
    const sum=(weights.get(part)||0)+w;weights.set(part,sum);
    if(sum>best){best=sum;winner=part}
   }
  });
  return total>=.5&&winner?.radius?winner.node:null
 }
 // Reconstruct the sphere's approach side from the preceding Verlet position.
 // A nearest point at p alone pushes a sample farther inside after it crosses.
 function projectSample({a,b,t,radius}){
  const {chain,i}=byNode.get(b),skip=chain.skipRoot??1;
  // Only filter the body's mesh. External contacts keep the full chain.
  if(i<=skip&&!(chain.nodes.length===2&&t===1))return;
  const wa=a.w&&!r.pose.fixed.has(a)?1-t:0,wb=b.w&&!r.pose.fixed.has(b)?t:0;
  const mass=wa*(1-t)+wb*t;
  if(mass<.15)return; // Leave the fixed attachment free to overlap its support.
  const p=t===1?b.p:mix(a.p,b.p,t),old=t===1?b.old:mix(a.old,b.old,t);
  const velocity=sub(p,old),travel=len(velocity);
  const near=query(p,radius+Math.min(travel,.12));
  if(!near)return;
  const d=sub(p,near),n=len(d);
  let normal=n>1e-7?mul(d,1/n):null,depth=radius-n;
  if(travel>1e-6&&travel<.25&&(!normal||dot(sub(old,near),normal)<0)){
   const prev=query(old,radius+travel);
   if(prev){
    const from=sub(old,prev),l=len(from);
    if(l>1e-7){
     const before=mul(from,1/l),side=dot(sub(p,prev),before);
     // Limit the plane to its local surface so passing an edge is still possible.
     if(side<=0&&len(sub(prev,near))<radius+travel){normal=before;depth=radius-side}
    }
   }
  }
  if(!(depth>0)||!normal)return;
  const push=Math.min(.045,depth),stop=Math.max(0,-dot(velocity,normal));
  function move(node,w){
   if(!w)return;
   const scale=w/mass;
   node.p=add(node.p,mul(normal,push*scale));
   node.old=add(node.old,mul(normal,(push-stop)*scale))
  }
  move(a,wa);move(b,wb)
 }
 const step=r.step;
 r.chainMesh={samples,refresh,pick,nodes:sections.map(part=>part.node)};
 // Preserve the existing preview and pointer entry points.
 r.tailMesh=r.chainMesh;
 r.step=(dt,g,drag,...rest)=>{
  if(!r.statue){
   const grip=byNode.get(drag?.a);
   if(grip?.radius&&drag.target&&!r.pose.fixed.has(grip.node)){
    const delta=sub(drag.target,grip.chain.nodes[0].p),distance=len(delta);
    // The chain takes up slack first. Limit the impulse at the attachment.
    const stretch=distance-grip.reach-.012;
    if(stretch>0)for(const q of new Set([grip.chain.base.a,grip.chain.base.b])){
     if(q.w&&!r.pose.fixed.has(q))q.old=sub(q.old,mul(delta,Math.min(24,stretch*90)*dt*dt/distance))
    }
   }
   if(countFaces&&samples.length)query??=buildMesh({faces:selfFaces.subarray(0,countFaces),mats:selfMats},s);
   for(const {node,i,radius} of sections){
    if(i&&radius&&node.w&&!r.pose.fixed.has(node))node.floor=Math.max(node.floor,radius)
   }
   if(query)for(const sample of samples)projectSample(sample)
  }
  return step(dt,g,drag,...rest)
 };
}

const {rig,makeBall,hybridSurface,makeCarry,collisionMesh,contactPlanes}=instantiateSolver(solverBytes,{createRigKernel,createSurfaceKernel,createBVHKernel});
