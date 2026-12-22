"use strict";
// Finger entries retain the original two channels. Optional per-joint offsets
// are local to a phalanx, and are interpolated alongside bend and spread.
function anchorDigitPose(r,f,v,baseline){
 f.curl=v?v[0]:baseline[0];f.spread=v?v[1]*.22:baseline[1];
 f.play=v?null:baseline[5];f.v=f.lateral=f.idle=0;
 if(v?.length>2){
  const angles=f.parts.map((j,i)=>{
   const value=clamp(v[0]+(v[2+i]||0),-.2,1),u=clamp((value-.16)/.64,0,1);
   const bend=value<0?j.extend/.2:j.easy+(j.flex-j.easy)*u*u*(3-2*u);
   const flex=mul(j.axis,value*bend);
   return i?flex:add(flex,mul(f.palm,v[1]*f.fan))
  });
  f.play={weight:1,angles}
 }
 r.hands.pose(f)
}
function anchorHandles(a){
 const p=a.p,groups=new Map();
 let selected=new Set(),owner=-1,joint=-1;
 function fingers(){
  if(owner!==a.actor||a.tool!=='digit')return new Set();
  return selected
 }
 function choose(t,part=-1,more=false){
  if(t?.kind!=='digit'){
   selected.clear();joint=-1;return
  }
  if(t.actor!==owner){owner=t.actor;selected.clear()}
  if(!more&&!selected.has(t.slot))selected.clear();
  if(more&&selected.has(t.slot)&&selected.size>1){
   selected.delete(t.slot);
   t=a.channel('digit',owner,[...selected].at(-1))
  }else selected.add(t.slot);
  joint=part;return t
 }
 function groupValues(){
  const entries=[];
  for(const index of fingers()){
   const t=index===a.item?.slot?a.item:a.channel('digit',owner,index);
   const v=t===a.item?a.draft.slice():(t.keys.find(k=>k.f===Math.round(p.frame))?.v.slice()||p.values(t));
   entries.push({t,v})
  }
  return entries
 }
 function bend(entries,value,spread,part=-1,relative=true){
  for(const {t,v} of entries){
   const count=p.actors[t.actor].r.hands.digits[t.slot].parts.length;
   const next=v.slice();
   if(part>=0){
    const index=2+Math.min(part,count-1);
    while(next.length<2+count)next.push(0);
    next[index]=clamp((relative?v[0]+next[index]:0)+value,-.2,1)-v[0]
   }else{
    next[0]=clamp((relative?v[0]:0)+value,-.2,1);
    if(spread!=null)next[1]=clamp(v[1]+spread,-1,1)
   }
   a.write(t,next,true)
  }
  p.previewPose(a.actor)
 }
 function digitAt(c,x,y,detail){
  let best=detail?18:14,hit;
  for(const [actor,b] of p.actors.entries()){
   if(detail&&actor!==a.actor)continue;
   b.r.hands.digits.forEach((f,slot)=>{
    if(detail&&f.hand!==c.hand)return;
    f.parts.forEach((part,j)=>{
     const u=c.project(part.p),v=c.project(part.q);
     if(u[2]<=0||v[2]<=0)return;
     const dx=v[0]-u[0],dy=v[1]-u[1];
     const t=clamp(((x-u[0])*dx+(y-u[1])*dy)/(dx*dx+dy*dy||1),0,1);
     const end=j===f.parts.length-1&&t>.52;
     const score=Math.hypot(x-u[0]-t*dx,y-u[1]-t*dy)+(end?0:.45);
     if(score<best){
      best=score;
      hit={actor,slot,part:end?-1:j,pt:mix(part.p,part.q,t)}
     }
    })
   })
  }
  return hit
 }
 function digitOverlay(c,ctx,detail,hover){
  for(const [actor,b] of p.actors.entries()){
   if(detail&&actor!==a.actor)continue;
   b.r.hands.digits.forEach((f,slot)=>{
    if(detail&&c.hand!==f.hand)return;
    const hot=hover?.slot===slot&&hover?.actor===actor;
    const picked=actor===owner&&selected.has(slot);
    const color=hot?'#e8faff':picked?'#66d6ff':'#459dff';
    ctx.lineCap='round';
    for(const [i,j] of f.parts.entries()){
     const from=c.project(j.p),to=c.project(j.q);
     if(from[2]<0||to[2]<0)continue;
     ctx.beginPath();ctx.moveTo(...from.slice(0,2));ctx.lineTo(...to.slice(0,2));
     ctx.strokeStyle='#0b183eaa';ctx.lineWidth=detail?6:4;ctx.stroke();
     ctx.strokeStyle=color;ctx.lineWidth=detail?3.8:1.9;
     if((picked&&joint===i)||(hot&&hover.part===i))ctx.strokeStyle='#fff';
     ctx.stroke();
     for(const at of [from,to]){
      const tip=at===to&&i===f.parts.length-1;
      ctx.beginPath();ctx.arc(at[0],at[1],(tip?5.6:3.8)*(detail?1:.7),0,2*Math.PI);
      ctx.strokeStyle='#162740';ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle=tip?'#e6f6ff':color;ctx.fill()
     }
    }
   })
  }
 }
 // A single morph can affect both eyes. Index displacements near the visible
 // triangle rather than reducing each expression to its strongest vertex.
 function catalog(actor){
  if(groups.has(actor))return groups.get(actor);
  const {model,r}=p.actors[actor],byVertex=new Map(),samples=[];
  for(const key of p.cast[actor].faces){
   const f=a.field(actor,key);if(!f)continue;
   const rows=model.presets.get(key)||[],vertices=[];
   let peak=0;
   for(const [,x,y,z] of rows)peak=Math.max(peak,Math.hypot(x,y,z));
   for(const [i,x,y,z] of rows){
    if(Math.hypot(x,y,z)<peak*.16)continue;
    const entries=byVertex.get(i)||[];
    entries.push({key,f,delta:[x,y,z]});byVertex.set(i,entries);vertices.push(i)
   }
   const stride=Math.max(1,Math.floor(vertices.length/44));
   for(let i=0;i<vertices.length;i+=stride)samples.push({key,f,i:vertices[i]});
   samples.push({key,f,i:f.anchor})
  }
  const data={r,byVertex,samples};groups.set(actor,data);return data
 }
 function faceAt(c,x,y,detail,hitInfo){
  let best,dist=detail?34:19;
  const options=new Map();
  for(const [actor,b] of p.actors.entries()){
   if(detail&&actor!==a.actor)continue;
   const z=c.project(b.r.top.p);
   if(z[2]<=0||Math.hypot(z[0]-x,z[1]-y)>z[3]*Math.max(b.r.top.radius*2.6,.43)+dist)continue;
   const {r,byVertex,samples}=catalog(actor);
   for(const sample of samples){
    const pos=r.surface.pt(sample.i),q=c.project(pos);
    if(q[2]<.01)continue;
    const screen=Math.hypot(q[0]-x,q[1]-y);
    if(screen<dist){dist=screen;best={actor,pos}}
   }
   if(hitInfo?.owner===b&&hitInfo.hit.ids.some(id=>byVertex.has(id))){
    best={actor,pos:hitInfo.hit.p,direct:hitInfo.hit};break
   }
  }
  if(!best)return;
  const {r,byVertex,samples}=catalog(best.actor);
  function addOption(key,f,delta,d){
   if(d>Math.max(.085,r.top.radius*.43)||options.get(key)?.d<=d)return;
   options.set(key,{key,f,d,dir:unit(applyR(r.cranium.rotation,delta))})
  }
  for(const id of best.direct?.ids||[])for(const m of byVertex.get(id)||[])addOption(m.key,m.f,m.delta,0);
  for(const {key,i,f} of samples){
   const d=len(sub(best.pos,r.surface.pt(i)));addOption(key,f,f.delta,d+.002)
  }
  best.options=[...options.values()].sort((l,r)=>l.d-r.d);
  return best.options.length?best:null
 }
 function highlight(c,ctx,hover){
  if(!hover)return;
  const {r,samples}=catalog(hover.actor);
  const at=c.project(hover.pos);
  const size=clamp(at[3]*.021,5,26);
  const path=new Path2D();
  for(const {i} of samples){
   const pt=r.surface.pt(i);if(len(sub(pt,hover.pos))>.055)continue;
   const [x,y]=c.project(pt);path.moveTo(x+size,y);path.arc(x,y,size,0,Math.PI*2)
  }
  ctx.fillStyle='#59f7ba43';ctx.fill(path);
  const name=hover.options[0].f.label||hover.options[0].key;
  ctx.font='12px system-ui';
  const w=ctx.measureText(name).width+16,left=clamp(at[0]+12,2,c.w-w-2),top=clamp(at[1]-36,2,c.h-24);
  ctx.fillStyle='#103a33ee';ctx.beginPath();ctx.roundRect(left,top,w,23,5);ctx.fill();
  ctx.fillStyle='#91ffcc';ctx.fillText(name,left+8,top+16)
 }
 return {choose,fingers,groupValues,bend,digitAt,digitOverlay,faceAt,highlight,get joint(){return joint}}
}
