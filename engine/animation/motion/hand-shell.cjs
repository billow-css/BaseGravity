'use strict';
// Small clusters tied to the authored finger bones. Keep only the bind
// offset and a trimmed radius. No vertex array survives worker transfer.
const {norm,sub,add,mul}=require('./geometry.cjs');
const {turn,align,inverse}=require('./pmx-motion.cjs');
function clusters(model,layout){
 if(!layout.pmx)return null;
 const {bones,data,mats,faces}=model,visible=new Uint8Array(data.length/16);
 for(const m of mats)if(!m.hidden&&m.color[3]>=.12)
  for(let i=m.start;i<m.start+m.size;i++)visible[faces[i]]=1;
 const buckets=bones.map(b=>/^[左右](親指|人指|人差指|中指|薬指|小指)[0-3]$/.test(b.label.normalize('NFKC'))?[]:null);
 for(let j=0;j<data.length;j+=16){
  if(!visible[j/16])continue;
  let best=j+8;
  for(let h=j+9;h<j+12;h++)if(data[h+4]>data[best+4])best=h;
  const id=data[best];
  if(buckets[id])buckets[id].push(sub([data[j],data[j+1],data[j+2]],bones[id].pos))
 }
 return ['左','右'].map(side=>buckets.flatMap((points,i)=>{
  if(!points||points.length<4||!bones[i].label.startsWith(side))return [];
  const offset=mul(points.reduce(add),1/points.length);
  const d=points.map(v=>norm(sub(v,offset))).sort((a,b)=>a-b);
  return [{i,offset,r:Math.min(.09,d[Math.floor(.96*d.length)])}]
 }))
}
function digits(clusters,world){
 return clusters.map(row=>row.map(({i,offset,r})=>{
  const m=world[i];
  return {p:add(m.p,turn(m.q,offset)),r}
 }))
}
// Use the exact wrist swing applied by pmx-skin. A spread thumb can
// project farther toward the face than the entire wrist-palm capsule.
function probe(frame,side,ids){
 const list=frame?.digits?.[side];
 if(!list?.length)return null;
 const [, ,w,h]=ids,start=frame.points[w],dir=sub(frame.points[h],start);
 const offsets=list.map(({p,r})=>({v:sub(p,start),r}));
 const reach=Math.max(...offsets.map(s=>norm(s.v)+s.r));
 return (p,obstacle)=>{
  const center=p[obstacle.a],delta=sub(center,p[w]);
  if(norm(delta)>reach+obstacle.r+.01)return null;
  const q=align(dir,sub(p[h],p[w]));
  // Test the obstacle in wrist space instead of transforming all fingers.
  const target=turn(inverse(q),delta);
  let gap=Infinity,chosen;
  for(const a of offsets){
   const v=a.v,d=Math.sqrt((v[0]-target[0])**2+(v[1]-target[1])**2+(v[2]-target[2])**2)-a.r-obstacle.r;
   if(d<gap){gap=d;chosen=v}
  }
  if(gap>.01)return null;
  const at=add(p[w],turn(q,chosen)),v=sub(at,center),n=norm(v);
  return {gap,x:at,normal:n>1e-8?mul(v,1/n):null}
 }
}
module.exports={clusters,digits,probe};
