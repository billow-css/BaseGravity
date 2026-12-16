 // A coarse cloth graph follows the PMX skin. Each sample has a local
 // displacement, a compliant attachment, gravity and neighbour stretch.
 const nodes=[],cells=new Map(),owner=new Int32Array(nv).fill(-1),clothIds=[];
 for(let id=0;id<nv;id++)if(fabric[id]&&marks[id]<4){
  const p=rest(id),mark=marks[id],size=mark?.030:.054;
  const key=material[id]+' '+mark+' '+p.map(x=>Math.floor(x/size)).join(',');
  if(!cells.has(key)){
   cells.set(key,nodes.length);
   nodes.push({i:id,adj:new Set(),w:mark===1?-1:mark?.94:clamp((1.4-p[1])*1.35,.2,1),p:null,v:[0,0,0],d:[0,0,0],target:[0,0,0]})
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
  if(marks[id]===1)return [];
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
   if(n.w<0){n.p=[base[j],base[j+1],base[j+2]];n.target.fill(0);continue}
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
    if(a.w>=0)a.d[i]+=t;if(b.w>=0)b.d[i]-=t
   }
  }
  for(const n of nodes){
   if(n.w<0)continue;
   confineCloth(n,.04*loose,live)
  }
 }
 function confineCloth(n,limit,live){
   const j=n.i*16,size=len(n.d);
   if(size>limit){
    // A released cuff can exceed the idle envelope. Ease it back instead
    // of cutting off the held displacement in a single substep.
    const scale=Math.min(.092,limit+.86*(size-limit))/size;
    for(let k=0;k<3;k++)n.d[k]*=scale
   }
   // Keep cloth from slipping far into its attached body surface.
   const x=data[j+3],y=data[j+4],z=data[j+5],b=data[j+8]*16,M=pose;
   if(b>=0&&b+10<M.length){
   const nx=M[b]*x+M[b+4]*y+M[b+8]*z;
   const ny=M[b+1]*x+M[b+5]*y+M[b+9]*z;
   const nz=M[b+2]*x+M[b+6]*y+M[b+10]*z;
   const depth=-(nx*n.d[0]+ny*n.d[1]+nz*n.d[2])-.006;
   if(depth>0){n.d[0]+=nx*depth;n.d[1]+=ny*depth;n.d[2]+=nz*depth}
   }
   if(live)n.d[1]=Math.max(n.d[1],Math.min(.032,.002-base[3*n.i+1]))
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
