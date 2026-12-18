 // Coarse cloth samples are area-lumped proxy masses attached to PMX skin.
 const nodes=[],cells=new Map(),owner=new Int32Array(nv).fill(-1),clothIds=[];
 const layerDelta=new Float32Array(3*nv);let layerAccum;
 const parent=new Int32Array(nv);for(let i=0;i<nv;i++)parent[i]=i;
 function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
 function connect(a,b){a=root(a);b=root(b);if(a!==b)parent[b]=a}
 // Render meshes often duplicate vertices at UV/material seams. Weld exact
 // same-material positions for simulation connectivity, while keeping nearby
 // front/back sheets separate.
 const seam=new Map();
 for(let id=0;id<nv;id++)if(fabric[id]){
  const mi=material[id],p=rest(id),key=mi+':'+p.join(',');
  if(seam.has(key))connect(id,seam.get(key));else seam.set(key,id);
  for(let e=heads[id];e>=0;e=links[e]){
   const next=to[e];if(fabric[next]&&material[next]===mi)connect(id,next)
  }
 }
 const component=new Int32Array(nv).fill(-1),componentIds=new Map();let componentCount=0;
 for(let id=0;id<nv;id++)if(fabric[id]){
  const r=root(id);if(!componentIds.has(r))componentIds.set(r,componentCount++);
  component[id]=componentIds.get(r)
 }
 for(let id=0;id<nv;id++)if(fabric[id]){
  const p=rest(id),key=material[id]+' '+component[id]+' '+p.map(x=>Math.floor(x/.054)).join(',');
  if(!cells.has(key)){
   cells.set(key,nodes.length);
   nodes.push({i:id,group:component[id],adj:new Set(),area:0,mass:0,w:clamp((1.4-p[1])*1.35,.2,1),p:null,v:[0,0,0],d:[0,0,0],target:[0,0,0]})
  }
  owner[id]=cells.get(key);clothIds.push(id)
 }
 layerAccum=new Float64Array(4*nodes.length);
  // Mass belongs to simulated area, not to render vertices.
 const density=.25;
 for(const m of mats)if(isCloth(m))for(let f=m.start;f<m.start+m.size;f+=3){
  const a=faces[f],b=faces[f+1],c=faces[f+2];
  const area=.5*len(cross(sub(rest(b),rest(a)),sub(rest(c),rest(a))));
  for(const id of [a,b,c])if(owner[id]>=0)nodes[owner[id]].area+=area/3
 }
 for(const node of nodes)node.mass=Math.max(node.area*density,1e-10);
 for(const node of nodes){
  const at=node.i*16,restPoint=rest(node.i),merged=new Map();
  for(let i=0;i<4;i++){
   const weight=data[at+12+i],spec=rig.active[data[at+8+i]];
   if(!weight||!spec)continue;
   const {a,b}=spec,axis=sub(b.r,a.r),t=clamp(dot(sub(restPoint,a.r),axis)/(dot(axis,axis)||1),0,1);
   const first=a===b?weight:weight*(1-t),second=a===b?0:weight*t;
   if(first)merged.set(a,(merged.get(a)||0)+first);
   if(second)merged.set(b,(merged.get(b)||0)+second)
  }
  node.anchors=[...merged].map(([point,weight])=>({point,scale:point.w*weight}))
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
 function clothRate(loose){return 180+1050*(1-loose)}
 let projectionDt=1/120;
 function retainClothProjection(){
  if(kernel?.retainCloth){kernel.retainCloth(out,projectionDt);return}
  let changed=false;
  for(const id of clothIds){
   const j=3*id,k=4*id,dx=out[k]-layerDelta[j],dy=out[k+1]-layerDelta[j+1],dz=out[k+2]-layerDelta[j+2];
   layerDelta[j]=dx;layerDelta[j+1]=dy;layerDelta[j+2]=dz;
   if(dx*dx+dy*dy+dz*dz>1e-14)changed=true
  }
  if(!changed)return;
  if(kernel){kernel.projectCloth(layerDelta,projectionDt);return}
  layerAccum.fill(0);
  for(let i=0;i<clothIds.length;i++){
   const id=clothIds[i],j=3*id,dx=layerDelta[j],dy=layerDelta[j+1],dz=layerDelta[j+2];
   for(const [node,w] of smooth[i]){
    const k=4*node;layerAccum[k]+=w*dx;layerAccum[k+1]+=w*dy;layerAccum[k+2]+=w*dz;layerAccum[k+3]+=w
   }
  }
  for(let i=0;i<nodes.length;i++){
   const j=4*i,w=layerAccum[j+3];if(w<1e-12)continue;
   const inv=1/w;
   let x=layerAccum[j]*inv,y=layerAccum[j+1]*inv,z=layerAccum[j+2]*inv;
   const mag=Math.sqrt(x*x+y*y+z*z);if(mag>.02){const k=.02/mag;x*=k;y*=k;z*=k}
   const n=nodes[i];n.d[0]+=x;n.d[1]+=y;n.d[2]+=z;
   const rate=1/Math.max(projectionDt,1e-6);x*=rate;y*=rate;z*=rate;
   const speed=Math.sqrt(x*x+y*y+z*z),scale=speed>1?1/speed:1;
   n.v[0]+=x*scale;n.v[1]+=y*scale;n.v[2]+=z*scale
  }
 }
 function clothFeedback(dt){
  const loose=settings.cloth;
  if(!loose)return;
  const h=dt*dt;
  for(const node of nodes){
   const rate=clothRate(loose),spring=node.mass*rate,drag=2*node.mass*Math.sqrt(rate);
   const fx=node.d[0]*spring+node.v[0]*drag,fy=node.d[1]*spring+node.v[1]*drag,fz=node.d[2]*spring+node.v[2]*drag;
   if(fx*fx+fy*fy+fz*fz<1e-14)continue;
   for(const {point,scale} of node.anchors)if(scale&&!rig.pose.fixed.has(point)){
    const impulse=h*scale;
    point.old[0]-=fx*impulse;point.old[1]-=fy*impulse;point.old[2]-=fz*impulse
   }
  }
 }
 function clothStep(dt,live){
  projectionDt=dt||projectionDt;
  if(kernel){kernel.advance(dt,live,settings,pose,base,rig.pose?.fixed);return}
  const loose=settings.cloth;
  if(!loose){
   for(const n of nodes){n.p=null;n.v.fill(0);n.d.fill(0);n.target.fill(0)}
   return
  }
  for(const n of nodes){
   const j=n.i*3,prev=n.p;n.p??=[0,0,0];
   const k=loose*n.w,rate=clothRate(k),spring=n.mass*rate,drag=2*n.mass*Math.sqrt(rate),h=dt*dt;
   const denom=n.mass+dt*drag+h*spring;
   for(let i=0;i<3;i++){
    const shift=prev?prev[i]-base[j+i]:0;
    n.p[i]=base[j+i];
    const inertial=live?clamp(shift,-.06,.06)*loose*(n.loose?.36+.48*n.w:.36):0,old=n.d[i];
    const force=n.mass*(n.target[i]*800*k-(live&&i===1?settings.g:0))-spring*(old+inertial);
    n.d[i]=old+inertial+(n.mass*n.v[i]*dt+h*force)/denom;
    n.v[i]=(n.d[i]-old-inertial)/dt;n.target[i]=0
   }
  }
  for(let iter=0;iter<2;iter++)for(const [a,b] of edges){
   let x=b.p[0]-a.p[0],y=b.p[1]-a.p[1],z=b.p[2]-a.p[2];
   const restLength=Math.sqrt(x*x+y*y+z*z);
   x+=b.d[0]-a.d[0];y+=b.d[1]-a.d[1];z+=b.d[2]-a.d[2];
   const length=Math.sqrt(x*x+y*y+z*z),q=.29*(1-restLength/Math.max(.00001,length));
   const correction=[q*x+.038*(b.d[0]-a.d[0]),q*y+.038*(b.d[1]-a.d[1]),q*z+.038*(b.d[2]-a.d[2])];
   const ia=1/a.mass,ib=1/b.mass,total=ia+ib;
   for(let i=0;i<3;i++){
    const t=2*correction[i];a.d[i]+=t*ia/total;b.d[i]-=t*ib/total
   }
  }
  for(const n of nodes){
   const j=n.i*16,size=len(n.d);
   const maxDrift=n.loose?.16:.04;
   if(size>maxDrift){n.d=mul(n.d,maxDrift/size);n.v=mul(n.v,.65)}
   const x=data[j+3],y=data[j+4],z=data[j+5],b=data[j+8]*16,M=pose;
   const nx=M[b]*x+M[b+4]*y+M[b+8]*z;
   const ny=M[b+1]*x+M[b+5]*y+M[b+9]*z;
   const nz=M[b+2]*x+M[b+6]*y+M[b+10]*z;
   const depth=-(nx*n.d[0]+ny*n.d[1]+nz*n.d[2])-.006;
   if(depth>0){n.d[0]+=nx*depth;n.d[1]+=ny*depth;n.d[2]+=nz*depth}
   if(live)n.d[1]=Math.max(n.d[1],Math.min(.032,.002-n.p[1]))
  }
  clothFeedback(dt)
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
