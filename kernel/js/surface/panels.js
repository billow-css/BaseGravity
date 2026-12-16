// Independent cloth uses mesh connectivity and only explicitly stitched seams.
 const panel=marks.includes(5)||marks.includes(4)?buildPanels():null;
 function buildPanels(){
  const seams=clothSeams(),component=new Uint8Array(nv);
  for(let id=0;id<nv;id++)if(marks[id]>=4&&!component[id]){
   component[id]=1;let count=1;queue[0]=id;
   for(let j=0;j<count;j++){
    const current=queue[j];
    for(let e=heads[current];e>=0;e=links[e]){
     const b=to[e];if(!component[b]&&material[b]===material[current]){component[b]=1;queue[count++]=b}
    }
    for(const b of seams[current]||[])if(!component[b]){component[b]=1;queue[count++]=b}
   }
  }
  const index=new Int32Array(nv).fill(-1),ids=[],adj=[],mode=[],edges=[],opposite=new Map();
  function node(id){
   if(index[id]>=0)return index[id];
   const i=ids.length;ids.push(id);adj.push([]);
   mode.push(marks[id]===1?0:marks[id]===4?.45:1);index[id]=i;return i
  }
  function connect(a,b,c){
   if(a===b)return;
   const key=Math.min(a,b)*nv+Math.max(a,b);
   if(opposite.has(key)){
    const other=opposite.get(key);
    if(other!==c&&(mode[c]||mode[other]))edges.push([c,other,len(sub(rest(ids[c]),rest(ids[other]))),.00042,0]);
    return
   }
   opposite.set(key,c);
   const d=len(sub(rest(ids[a]),rest(ids[b])));
   if(mode[a]||mode[b]){
    edges.push([a,b,d,.00000035,0]);
    adj[a].push([b,d]);adj[b].push([a,d])
   }
  }
  for(let j=0;j<faces.length;j+=3){
   const x=faces[j],y=faces[j+1],z=faces[j+2];
   if(!component[x]&&!component[y]&&!component[z])continue;
   const a=node(x),b=node(y),c=node(z);
   connect(a,b,c);connect(b,c,a);connect(c,a,b)
  }
  for(const [a,b] of seams.pairs)if(component[a]&&component[b]){
   const x=index[a],y=index[b];if(x<0||y<0||x===y)continue;
   const d=len(sub(rest(a),rest(b)));
   edges.push([x,y,d,.00000008,0]);adj[x].push([y,d]);adj[y].push([x,d])
  }
  const count=ids.length,seen=new Uint8Array(count),guided=new Int32Array(count);
  for(let i=0;i<count;i++)if(mode[i]&&!seen[i]){
   const group=[i];seen[i]=1;
   let pinned=false,top=-Infinity,bottom=Infinity;
   for(let j=0;j<group.length;j++){
    const k=group[j],y=data[ids[k]*16+1];top=Math.max(top,y);bottom=Math.min(bottom,y);
    for(const [b] of adj[k]){
     if(!mode[b])pinned=true;
     else if(!seen[b]){seen[b]=1;group.push(b)}
    }
   }
   if(!pinned)for(const k of group){
    // A grip should only loosen its own island, even through a folded layer.
    guided[k]=i+1;
    if(top===bottom?k===i:top-data[ids[k]*16+1]<=.04*(top-bottom))mode[k]=0
   }
  }
  // Multi-source shortest paths estimate how much cloth can unroll before
  // the gesture starts pulling a support. A folded hem stays slack.
  const distance=new Float64Array(count).fill(Infinity),root=new Int32Array(count);
  const pending=new Uint8Array(count),work=[];
  for(let i=0;i<count;i++)if(!mode[i]){
   root[i]=i;distance[i]=0;pending[i]=1;work.push(i)
  }
  for(let j=0;j<work.length;j++){
   const a=work[j];pending[a]=0;
   for(const [b,d] of adj[a])if(distance[b]>distance[a]+d){
    distance[b]=distance[a]+d;root[b]=root[a];
    if(!pending[b]){work.push(b);pending[b]=1}
   }
  }
  const info=new Float64Array(5*count);
  for(let i=0;i<count;i++)info.set([ids[i],mode[i],root[i],distance[i]],4*i);
  info.set(guided,4*count);
  return {index,ids,count,mode,info,edges,seams,ready:false,state:new Float64Array(9*count)}
 }
 function clothSeams(){
  const neighbors=new Array(nv),pairs=[],seen=new Set();
  for(const seam of model.clothMerges||[])for(const [a,b] of seam.pairs||[]){
   if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>=nv||b>=nv||a===b)continue;
   if(!fabric[a]||!fabric[b])continue;
   const key=Math.min(a,b)*nv+Math.max(a,b);if(seen.has(key))continue;seen.add(key);
   (neighbors[a]??=[]).push(b);(neighbors[b]??=[]).push(a);pairs.push([a,b])
  }
  return Object.assign(neighbors,{pairs})
 }
 function panelGrip(hit){
  if(!panel||!settings.cloth)return {blocked:true};
  let i=-1,best=-1;
  for(let k=0;k<3;k++){
   const n=panel.index[hit.ids[k]];
   if(panel.mode[n]===1&&hit.w[k]>best){i=n;best=hit.w[k]}
  }
  if(i<0)return {blocked:true};
  const root=panel.ids[panel.info[4*i+2]],anchor={ids:[root,root,root],w:[1,0,0],m:hit.m};
  const a=support(anchor).weights.reduce((s,t)=>s[1]>t[1]?s:t)[0];
  const start=blend(hit,pt),bias=sub(pt(panel.ids[i]),start);
  const cloth={panel:true,hit,i,root,bias,load:0,extension:0,taut:false,lead:{a}};
  return {a,cloth,start,target:start.slice(),hitDepth:hit.d}
 }
 function advancePanel(dt,live,drag){
  const c=drag?.cloth;
  if(!settings.cloth){
   panel.ready=false;
   if(c){c.taut=false;c.load=0;c.extension=0}
   return
  }
  let target=[0,0,0];
  if(c){
   const j=3*c.root,p=[base[j],base[j+1],base[j+2]];
   target=add(drag.target,c.bias);
   const delta=sub(target,p),d=len(delta),reach=panel.info[4*c.i+3]*1.025+.004;
   const excess=d-reach;
   if(excess>.004)c.load=Math.min(1,c.load+dt*16);
   else if(excess<=0)c.load=0;
   c.taut=c.load>=1;
   if(excess>0){
    const extra=mul(delta,excess/d);
    target=sub(target,extra);
    if(c.taut)c.lead.target=add(drag.a.p,mul(extra,excess/(.025+excess)))
   }
   c.extension=len(sub(sub(target,c.bias),drag.start))
  }
  const grip=c?c.i:-1,g=live?settings.g:0;
  if(kernel)kernel.stepPanel(dt,g,live,base,grip,target);
  else portablePanel(dt,g,live,grip,target);
  for(const [a,b] of panel.seams.pairs){
   const x=panel.index[a],y=panel.index[b];if(x<0||y<0)continue;
   const i=x*9,j=y*9;
   for(let k=0;k<6;k++){
    const avg=(panel.state[i+k]+panel.state[j+k])*.5;
    panel.state[i+k]=panel.state[j+k]=avg
   }
  }
  panel.ready=true
 }
 function drawPanel(){
  if(kernel)return kernel.drawPanel(base,out);
  for(let i=0;i<panel.count;i++)if(panel.mode[i]){
   const id=panel.ids[i],j=4*id;
   for(let k=0;k<3;k++)out[j+k]=panel.state[9*i+k]-base[3*id+k];
   out[j+3]=.00002
  }
 }
// #include "panel-step.js"
