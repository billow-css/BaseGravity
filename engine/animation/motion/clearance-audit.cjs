'use strict';
const {route,deep,soft,shoulder,depthLimit}=require('./clearance.cjs');
const {probe}=require('./hand-shell.cjs');
const {sub,dot,norm}=require('./geometry.cjs');
const {rules}=require('./relations.cjs');
const {angle,plane}=require('./routes.cjs');
const {pack}=require('./path.cjs');

// The old 4 mm diagnostic stays visible. Count severe arm contacts in
// metres of actual proxy overlap, not excess over that diagnostic limit.
function assessClearance(body,frames,points,check){
 const n=points.length,{meta}=body,count=meta.pairs.length;
 const depths=new Float64Array(n),heads=new Float64Array(n);
 const arm=new Set(body.arms.flatMap(ids=>ids.slice(1)));
 const tags=meta.pairs.map(pair=>{
  const items=pair.map(i=>meta.capsules[i]);
  return items.some(c=>arm.has(c.a)||arm.has(c.b))?items.includes(body.head)?2:1:0
 });
 const thresholds=meta.pairs.map(([a,b])=>depthLimit(meta.capsules[a],meta.capsules[b],body.arms));
 const worst=new Map(),severe=new Float64Array(n),penalty=new Float64Array(n);
 function record(i,key,d,head,limit=deep){
  if(d<=0)return;
  depths[i]=Math.max(depths[i],d);
  if(head)heads[i]=Math.max(heads[i],d);
  penalty[i]=Math.max(penalty[i],d-(limit>deep?limit:soft));
  if(d>limit){severe[i]=Math.max(severe[i],d);worst.set(key,d)}
 }
 for(const [key,excess] of check.contacts){
  const tag=tags[key%count];
  if(tag)record(Math.floor(key/count),key,excess+rules.compression,tag===2,thresholds[key%count])
 }
 const digits=new Float64Array(n);
 for(let i=0;i<n;i++)for(const [side,ids] of body.arms.entries()){
  const shell=probe(frames[i],side,ids);
  if(!shell)continue;
  for(const [j,cap] of [body.head,body.chest].entries()){
   const hit=shell(points[i],cap);
   if(!hit||hit.gap>=0)continue;
   digits[i]=Math.max(digits[i],-hit.gap);
   record(i,-1-4*i-2*side-j,-hit.gap,j===0)
  }
 }
 const spans=[];
 for(let i=0;i<n;i++){
  if(!severe[i])continue;
  const start=i;
  let peak=i;
  while(severe[i+1]){i++;if(severe[i]>severe[peak])peak=i}
  spans.push({start,end:i,peak,depth:severe[peak]})
 }
 const summary={deep:severe.filter(Boolean).length,compressed:depths.filter((d,i)=>d>deep&&!severe[i]).length,head:heads.filter(d=>d>deep).length,spans,
  armPeak:Math.max(...depths),headPeak:Math.max(...heads),fingerPeak:Math.max(...digits)};
 const loss=penalty.reduce((s,d)=>s+d*d,0);
 return {worst,depths,digits,severe,summary,loss}
}
function mark(check,score){
 check.clearance=score.summary;
 for(let i=0;i<score.depths.length;i++){
  if(score.digits[i]>soft)check.flags[i]|=16;
  if(score.severe[i])check.flags[i]|=64
 }
}
function failures(body,A,q,before,trial,base,score,dt){
 const bad=new Set(),count=body.meta.pairs.length;
 for(const [key,value] of score.worst){
  if(value>(base.worst.get(key)??0)+1e-6)bad.add(Math.floor(key<0?(-1-key)/4:key/count))
 }
 for(let i=0;i<q.length;i++){
  if((trial.flags[i]&8)||trial.angles[i]>before.angles[i]+.005)bad.add(i);
  for(const ids of body.arms){
   const [s,e,w]=ids;
   const axis=row=>plane(sub(row[e],row[s]),sub(row[w],row[e]));
   const a=axis(A[i]),b=axis(q[i]);
   if(a&&b&&dot(a,b)<0&&angle(sub(A[i][e],A[i][s]),sub(A[i][w],A[i][e]))>.16)bad.add(i);
   if(!i)continue;
   // A fast authored swing also rotates a steady shoulder correction.
   // Limit additional travel relative to the speed of that source arm.
   const travel=(rows,j)=>sub(rows[i][j],rows[i-1][j]);
   const speed=Math.max(...ids.map(j=>norm(travel(A,j))));
   if(ids.some(j=>norm(sub(travel(q,j),travel(A,j)))>speed+3.5*dt)){
    bad.add(i-1);bad.add(i)
   }
  }
 }
 return bad
}
// Run after ordinary conservative arbitration. A failed reroute reverts
// to the already audited C, never to an unchecked candidate or raw A.
function detour(asset,frames,track,top,A,C,before,after,inspect,progress){
 const {body}=asset,{dt}=track;
 const initial=assessClearance(body,frames,A,before),base=assessClearance(body,frames,C,after);
 const {spans,...baseline}=base.summary;
 const audit={soft,deep,shoulder,status:'unchanged',baseline,discarded:0};
 mark(before,initial);
 function finish(rows,check,score){
  mark(check,score);
  return {rows,check,audit}
 }
 if(!spans.length)return finish(C,after,base);
 const locked=new Uint8Array(C.length);
 for(const event of track.events)locked.fill(1,event.lo,event.hi+1);
 if(track.loop.compatible)locked[0]=locked[C.length-1]=1;
 const trial=route(body,C,top,dt,frames,locked,x=>progress(.7*x));
 const changed=trial.map((p,i)=>p.some((v,k)=>v!==C[i][k]));
 if(!changed.some(Boolean))return finish(C,after,base);
 for(let pass=0;pass<2;pass++){
  const check=inspect(asset,frames,trial,top,dt,x=>progress(.7+.15*(pass+x)));
  const score=assessClearance(body,frames,trial,check);
  const bad=failures(body,A,trial,before,check,base,score,dt);
  if(!bad.size&&score.loss<base.loss&&score.summary.deep<=base.summary.deep&&
     score.summary.head<=base.summary.head&&score.summary.armPeak<=base.summary.armPeak+1e-6){
   audit.status='applied';track.C=pack(trial);
   return finish(trial,check,score)
  }
  if(!bad.size||pass)break;
  for(const k of bad){
   let lo=k,hi=k;
   while(lo>0&&changed[lo-1])lo--;
   while(hi+1<changed.length&&changed[hi+1])hi++;
   for(let j=lo;j<=hi;j++)if(changed[j]){
    changed[j]=false;trial[j]=C[j];audit.discarded++
   }
  }
 }
 audit.status='reverted';
 return finish(C,after,base)
}
module.exports={detour,assessClearance};
