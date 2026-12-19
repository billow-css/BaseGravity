'use strict';
const {sub,add,norm,dot,rotate,unit,separation}=require('./geometry.cjs');
const {rules,evidence,assess,mix}=require('./relations.cjs');
const {angle,plane,perpendicular}=require('./routes.cjs');
const {scan,arc}=require('./sweep.cjs');
const {detour}=require('./clearance-audit.cjs');
const {cycle,knot,pack,blend,up}=require('./path.cjs');

function intervals(flags,dt){
 const runs=[];
 for(let i=0;i<flags.length;i++){
  if(!flags[i])continue;
  const first=i;
  let mask=flags[i];
  while(flags[i+1])mask|=flags[++i];
  runs.push({start:first*dt,end:Math.min(i+1,flags.length-1)*dt,mask})
 }
 return runs
}
const {names,measured,arms,wristUsage,bodyUsage}=require('./joint-review.cjs');
const {joints:stops}=require('./calibration.cjs');
// Bound elbow excursions and subdivide close wrist intervals in the
// transported, anisotropic rest frame, including changes in axial roll.
function certify(body,f,left,right,curve,next){
 for(const [i,ids] of body.arms.entries())for(let j=0;j<2;j++){
  const [a,b,c]=ids.slice(j);
  const u=p=>sub(p[b],p[a]),v=p=>sub(p[c],p[b]);
  let L=angle(u(left),u(right))+angle(v(left),v(right));
  const ref=f.wrists?.[i],other=next?.wrists?.[i];
  if(j&&ref&&other)L+=angle(ref.side,other.side)+angle(ref.axis,other.axis);
  const margin=(p,t)=>j?(1-wristUsage(f,i,u(p),v(p),next,t))*f.wrist[i]*stops.wristSide[1]/stops.wrist[1]+1e-6:
   stops.elbow[1]*f.ranges[i]+1e-6-angle(u(p),v(p));
  function check(lo,hi,x,y,depth){
   if(Math.min(x,y)<0)return false;
   if(x+y>=L*(hi-lo))return true;
   if(!depth)return false;
   const k=(lo+hi)/2,z=margin(curve.at(k),k);
   return check(lo,k,x,z,depth-1)&&check(k,hi,z,y,depth-1)
  }
  if(!check(0,1,margin(left,0),margin(right,1),9))return false
 }
 return true
}
// Re-open the exact packed buffers. Window summaries are never proof of
// a composed, resampled curve. Keep diagnostics bounded on long clips.
function inspect(asset,frames,rows,top,dt,progress){
 const {body}=asset,n=rows.length;
 const risk=new Float64Array(n),angles=new Float64Array(n),flags=new Uint8Array(n);
 const hard=new Uint32Array(n),elastic=new Uint32Array(n),fit=new Uint32Array(n);
 function check(k,id,region,usage){
  if(!Number.isFinite(usage))throw Error('无效的关节参考系');
  if(usage>1+1e-6){
   if(!((1<<id)&measured)){fit[k]|=1<<id;return}
   hard[k]|=1<<id;flags[k]|=4;angles[k]=Math.max(angles[k],usage-1)
  }else if(usage>(frames[k].bands?.[3*region+1]??1))elastic[k]|=1<<id
 }
 const contacts=new Map(),witnesses=new Map(),worst=new Int32Array(n).fill(-1);
 function record(i,id,loss){
  flags[i]|=1;
  if(loss>risk[i]){risk[i]=loss;worst[i]=id}
  const key=i*body.meta.pairs.length+id;
  contacts.set(key,Math.max(loss,contacts.get(key)??0))
 }
 for(let lo=0;lo<n-1;lo+=90){
  const chunk=rows.slice(lo,lo+91);
  const r=scan([top],chunk,{tolerance:rules.compression,depth:12});
  for(const h of r.hits){
   record(lo+h.i,h.id,h.loss);
   if(!witnesses.has(lo+h.i)){
    const pair=asset.body.meta.pairs[h.id],nodes=pair.map(j=>{
     const c=body.meta.capsules[j];
     return [body.meta.nodes[c.a],body.meta.nodes[c.b]]
    });
    witnesses.set(lo+h.i,{time:(lo+h.i+h.t)*dt,id:h.id,nodes,normal:h.normal,gap:h.gap})
   }
   if(h.t)record(lo+h.i+1,h.id,h.loss)
  }
  for(const h of r.unknown){flags[lo+h.i]|=2;flags[lo+h.i+1]|=2}
  progress((lo+chunk.length)/n)
 }
 let drift=0;
 for(let k=0;k<n;k++){
  const p=rows[k],f=frames[k];
  if(!p.every(v=>v.every(Number.isFinite)))throw Error('轨迹含无效坐标');
  for(const path of top.chain)for(let j=1;j<path.length;j++){
   const a=path[j-1],b=path[j],rest=asset.layout.rest;
   const length=a<rest.length?norm(sub(rest[a],rest[b])):norm(top.pivots[a-rest.length].bind.lever);
   const err=Math.abs(norm(sub(p[a],p[b]))-length);
   drift=Math.max(drift,err);
   if(err>1e-6)flags[k]|=8
  }
  const record=(id,region,usage)=>check(k,id,region,usage);
  bodyUsage(asset,f,p,record);
  arms(body,f,p,record)
 }
 for(let k=0;k+1<n;k++){
  const curve=arc(rows[k],rows[k+1],top.chain),mid=curve?.at(.5);
  if(!mid)continue;
  arms(body,frames[k],mid,(id,region,usage)=>{
   check(k,id,region,usage);check(k+1,id,region,usage)
  },frames[k+1],.5);
  if(!((hard[k]|hard[k+1])&15)&&!certify(body,frames[k],rows[k],rows[k+1],curve,frames[k+1])){
   flags[k]|=2;flags[k+1]|=2
  }
 }
 return {flags,angles,hard,elastic,fit,risk,drift,contacts,witnesses,worst}
}
function stats(r,dt){
 return {clearance:r.clearance,peak:Math.max(...r.risk),over:r.risk.filter(v=>v>0).length,drift:r.drift,
  elastic:r.elastic.filter((mask,i)=>mask&&!r.hard[i]).length,
  fitting:r.fit.filter(Boolean).length,
  parts:Object.fromEntries(names.map((name,j)=>[name,((1<<j)&measured?r.hard:r.fit).filter(m=>m&(1<<j)).length])),
  joint:r.angles.filter(v=>v>1e-6).length,unknown:r.flags.filter(v=>v&2).length,
  failed:r.flags.filter(Boolean).length,runs:intervals(r.flags,dt).map(run=>{
   for(let i=Math.round(run.start/dt);i<=Math.round(run.end/dt);i++)
    if(r.witnesses.has(i))return {...run,first:r.witnesses.get(i)};
   return run
  })}
}
function regressions(before,after,A,C,body,dt){
 const bad=new Set(),count=body.meta.pairs.length;
 for(const [key,d] of after.contacts)if(d>(before.contacts.get(key)??0)+1e-7)bad.add(Math.floor(key/count));
 for(let k=0;k<A.length;k++){
  if(((after.flags[k]&10)&&C[k].some((v,j)=>norm(sub(v,A[k][j]))>1e-8))||after.angles[k]>before.angles[k]+1e-6)bad.add(k);
  for(const [a,b,c,d] of body.arms){
   const axis=p=>plane(sub(p[b],p[a]),sub(p[c],p[b]));
   const x=axis(A[k]),y=axis(C[k]);
   if(x&&y&&dot(x,y)<0&&angle(sub(A[k][b],A[k][a]),sub(A[k][c],A[k][b]))>.16)bad.add(k);
   if(k)for(const j of [a,b,c,d]){
    const delta=i=>sub(C[i][j],A[i][j]);
    if(norm(sub(delta(k),delta(k-1)))>dt*3.5){bad.add(k);bad.add(k-1)}
   }
  }
 }
 return bad
}
function seam(track,layout,frames,top,C){
 const r=cycle(layout,frames,C,track.dt);
 r.compatible&&=track.loop.compatible;
 if(r.compatible){
  const first=C[0].map(v=>add(rotate(v,up,r.yaw),r.translation));
  const test=scan([top],[C.at(-1),first],{tolerance:rules.compression,depth:12});
  r.contacts=top.pairs.every(({A,B})=>
   (separation(first,A,B).gap<=rules.contact)===(separation(C.at(-1),A,B).gap<=rules.contact));
  const curve=arc(C.at(-1),first,top.chain);
  const arms=layout.meta.limbs.filter(l=>!l.isLeg).map(l=>l.ids);
  r.compatible=r.contacts&&!!curve&&!test.hits.length&&!test.unknown.length&&
   certify({arms},frames.at(-1),C.at(-1),first,curve,frames[0])
 }
 return r
}
function finalize(asset,frames,{track,top,override},progress=()=>{}){
 const {dt,count,size}=track,{body}=asset;
 const unpack=data=>frames.map((_,i)=>knot(data,i,size));
 const A=unpack(track.A);
 let C=unpack(track.C);
 const before=inspect(asset,frames,A,top,dt,p=>progress(.14*p));
 const initial=C,weights=frames.map(()=>1);
 let after,bad;
 for(let pass=0;pass<3;pass++){
  after=inspect(asset,frames,C,top,dt,p=>progress(.14+.14*(pass+p)));
  bad=regressions(before,after,A,C,body,dt);
  if(!bad.size||pass===2)break;
  // Preserve original motion around a new contact, including neighbours
  // of a failing interval. Fade the correction, never smooth the source.
  for(const i of bad)for(let j=Math.max(0,i-10);j<=Math.min(count-1,i+10);j++){
   const t=Math.max(0,(Math.abs(j-i)-2)/8);
   weights[j]=Math.min(weights[j],t*t*(3-2*t))
  }
  track.C=pack(initial.map((p,i)=>blend(A[i],p,weights[i],top.chain)));
  C=unpack(track.C)
 }
 // If a local fade still introduced a conflict, discard that connected
 // run of edits. Cut only on identical knots, then recheck the packed path.
 if(bad.size){
  const changed=C.map((p,k)=>p.some((v,j)=>norm(sub(v,A[k][j]))>1e-8));
  for(const k of bad){
   for(let i=k+1;i<count&&changed[i];i++)changed[i]=false;
   for(let i=k;i>=0&&(i===k||changed[i]);i--)changed[i]=false
  }
  for(let i=0;i<count;i++)if(!changed[i]){C[i]=A[i];weights[i]=0}
  track.C=pack(C);C=unpack(track.C);
  after=inspect(asset,frames,C,top,dt,()=>{});
  bad=regressions(before,after,A,C,body,dt);
  if(bad.size){
   C=A;track.C=track.A.slice();weights.fill(0);after={...before,flags:before.flags.slice()};bad.clear()
  }
 }
 const routed=detour(asset,frames,track,top,A,C,before,after,inspect,p=>progress(.56+.43*p));
 C=routed.rows;after=routed.check;
 let corrected=0,maxChange=0;
 const normals=new Float64Array(count*6);
 const evidenceRows=frames.map((f,i)=>{
  const p=C[i],edit=override.get(i)?.frame;
  const change=Math.max(...body.meta.upper.map(j=>norm(sub(p[j],A[i][j]))));
  if(change>1e-6)corrected++;
  maxChange=Math.max(maxChange,change);
  const palms=body.arms.map(([, ,w,h],j)=>{
   const original=f.normals[j],v=original&&edit?.normals[j]?
    mix(original,edit.normals[j],weights[i]*override.get(i).fade):original;
   if(!v)return null;
   const n=perpendicular(v,unit(sub(p[h],p[w])));
   if(n&&edit&&weights[i]>0)normals.set(n,6*i+3*j);
   return n
  });
  return evidence(body,{points:p,normals:palms,chestRef:f.points})
 });
 const intent=assess(evidenceRows,track.tasks,dt);
 for(const e of intent.events)if(e.status!=='kept'){
  for(let i=Math.round(e.start/dt);i<=Math.round(e.end/dt);i++)after.flags[i]|=32
 }
 for(const time of intent.extras)after.flags[Math.round(time/dt)]|=32;
 track.normals=normals;track.loop=seam(track,asset.layout,frames,top,C);
 track.jointFit=after.fit;track.jointHard=after.hard;track.jointElastic=after.elastic;
 track.rawFlags=before.flags;track.flags=after.flags;track.risk=after.risk;
 track.pairA=before.worst;track.pairC=after.worst;
 track.audit={A:stats(before,dt),C:stats(after,dt),clearance:routed.audit,corrected,maxChange,intent,regressions:bad.size};
 track.audit.checks={geometry:after.flags.some(m=>m&91)?'review':'verified',
  intent:track.tasks.length?(intent.kept?'kept':'review'):'unconfirmed',
  dynamics:null,execution:null};
 track.status=track.audit.C.failed?'diagnostic':'verified';
 progress(1);
 return track
}
module.exports={finalize,inspect,intervals};
