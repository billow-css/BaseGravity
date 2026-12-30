'use strict';
const {armFrame,solveWindow}=require('./window.cjs');
const {coordinate}=require('./clavicle.cjs');
const {solveTorso,torsoAxes}=require('./torso.cjs');
const {rules,infer,evidence,validate,clamp}=require('./relations.cjs');
const {plan}=require('./intent.cjs');
const {topology,extend,blend,pack,cycle,up}=require('./path.cjs');
const {sub,add,rotate}=require('./geometry.cjs');

const dt=1/60;
const ease=t=>t*t*t*(10-15*t+6*t*t);
function sampleAll(asset,clip,progress=()=>{}){
 const count=1+Math.round(clip.duration/dt);
 if(count<2||count>36001)throw Error('需要有时长且不超过 10 分钟的动作');
 return Array.from({length:count},(_,i)=>{
  if(i%120===0)progress(i/count);
  return asset.sample(clip,i*dt)
 })
}
function targets(body,frames,source,annotations){
 const ref=source??{body,frames},duration=(frames.length-1)*dt;
 const inferred=infer(ref.frames.map(f=>evidence(ref.body,f)),dt,!!source);
 const tasks=annotations===undefined?inferred.filter(t=>t.confidence>=.8):validate(annotations,duration,dt);
 return {inferred,tasks}
}
// Stage 3 runs on whole events, independently of the cutting points of
// the general pass. Never truncate a long hold or split a clap in two.
function events(body,frames,tasks,top,A){
 const protectedKnots=new Uint8Array(frames.length),results=[],override=new Map();
 const pad=Math.round(rules.padding/dt);
 for(let j=0;j<tasks.length;j++){
  const t=tasks[j],a=Math.round(t.start/dt),b=Math.round(t.end/dt);
  const left=j?Math.ceil((tasks[j-1].end+t.start)/2/dt):0;
  const right=j+1<tasks.length?Math.floor((tasks[j+1].start+t.end)/2/dt):frames.length-1;
  const lo=Math.max(left,a-pad),hi=Math.min(right,b+pad);
  protectedKnots.fill(1,lo,hi+1);
  if(hi<=lo){
   results.push({lo,hi,status:'reference',reason:'event-window'});continue
  }
  const candidate=[];
  let reason='already-safe',status='unchanged';
  for(let start=lo;start<hi;start+=300){
   const stop=Math.min(start+359,hi),slice=frames.slice(start,stop+1).map((f,i)=>({...f,time:i*dt}));
   const local={...t,start:Math.max(0,t.start-start*dt),end:Math.min(stop*dt,t.end)-start*dt};
   if(t.anchors)local.anchors=t.anchors.slice(Math.max(0,start-a),stop-a+1);
   const x=plan(body,slice,{dt,confirmed:[local]});
   if(x.status!=='unchanged'){status=x.status;reason=x.reason}
   if(!['verified','unchanged'].includes(status))break;
   x.frames.forEach((f,i)=>{
    const k=start+i,old=candidate[k-lo],p=extend(f,top);
    const w=old?ease(i/59):1;
    candidate[k-lo]={frame:w<.5?old.frame:f,points:old?blend(old.points,p,w,top.chain):p}
   });
   if(stop===hi)break
  }
  results.push({lo,hi,status,reason});
  if(status!=='verified')continue;
  candidate.forEach(({frame,points},i)=>{
   const k=lo+i;
   const fade=Math.min(1,lo?i/5:1,hi<frames.length-1?(hi-k)/5:1);
   override.set(k,{frame,points:blend(A[k],points,ease(fade),top.chain),fade})
  })
 }
 return {override,protectedKnots,results}
}
function solveBlock(asset,block,opt){
 const {body,spine}=asset,{meta}=body;
 const points=block.map(f=>f.points.slice()),branches=[];
 let torso=null;
 for(const [i,ids] of body.arms.entries()){
  if(block.every(f=>f.busy[i]))continue;
  const frames=block.map(f=>armFrame(meta,{A:f,control:f.control},i));
  if(frames.some(f=>!f))continue;
  // Include the entire arm, especially palm / head contacts. The
  // legacy short-window lab intentionally measures the forearm alone.
  const moved=ids.slice(1);
  const pairs=opt.top.pairs.filter(({A,B})=>{
   const local=c=>moved.includes(c.a)||moved.includes(c.b);
   const rigid=c=>['head','thorax','pelvis'].includes(c.group);
   return (local(A)&&rigid(B))||(local(B)&&rigid(A))
  });
  for(const f of frames){f.pairs=pairs;f.chain=ids.slice()}
  const locked=solveWindow(frames,opt);
  if(locked.status==='unchanged'||locked.status==='unknown')continue;
  const bind=block.some(f=>f.shoulderTrack[i])?null:body.collars[i];
  const collar=coordinate(frames,locked,meta,bind,opt),use=collar.reason==='coordinated';
  const state=use?collar.candidate:locked,base=use?collar.expanded:frames;
  if(!state.q.some(q=>q.some(Boolean)))continue;
  for(let k=0;k<block.length;k++)for(const id of ids)points[k][id]=state.points[k][id];
  const h=state.diagnostic;
  const branch={arm:i,path:state.branch,collar:use,peakBefore:locked.initial.peak,
   peakAfter:state.report.peak,first:h?{index:h.i+h.t,pair:h.id,normal:h.normal,gap:h.gap,
    axes:base[0].dofs.map(d=>d.name),contributions:h.contributions}:null};
  branches.push(branch);
  // A rigid upper-body correction belongs to both arms. Accept at most
  // one, and verify the final composed curve independently of this trial.
  if(!torso&&spine&&state.status==='unresolved'){
   const trial=solveTorso(base.map(f=>({...f,chain:f.chain.slice(0,-1)})),state,meta,spine,opt);
   if(trial.q){torso={q:trial.q};branch.torso=true}
  }
 }
 return {branches,rows:block.map((f,k)=>{
  const p=extend({points:points[k],chestRef:f.points},opt.top);
  if(torso){
   const pivot=p[meta.waist],axes=torsoAxes(f.points,spine).map(d=>d.axis),q=torso.q[k];
   for(const j of [...meta.upper,...opt.top.pivots.map((_,i)=>meta.nodes.length+i)]){
    const d=rotate(rotate(sub(p[j],pivot),axes[1],q[1]),axes[0],q[0]);
    p[j]=add(pivot,d)
   }
  }
  return p
 })}
}
function windows(asset,frames,A,top,progress){
 const width=121,overlap=36,rows=[],branches=[];
 const opt={dt,tolerance:rules.compression,iterations:6,explore:false,top};
 for(let start=0;start<frames.length;start+=width-overlap){
  const end=Math.min(frames.length,start+width);
  const block=solveBlock(asset,frames.slice(start,end),opt);
  branches.push({start,end:end-1,paths:block.branches});
  for(let k=start;k<end;k++){
   const t=(k-start)/(overlap-1);
   const p=block.branches.length?block.rows[k-start]:A[k];
   rows[k]=rows[k]&&rows[k]!==p?blend(rows[k],p,ease(clamp(t)),top.chain):p
  }
  progress(end/frames.length);
  if(end===frames.length)break
 }
 return {rows,branches}
}
function stitch(rows,A,loop,chain){
 if(!loop.compatible||[0,rows.length-1].every(i=>rows[i].every((v,j)=>v.every((x,k)=>x===A[i][j][k]))))return;
 const n=rows.length-1,span=Math.min(Math.floor(n/2),18);
 // Share the correction, not the absolute wrist position. Should the
 // original clip have a small residual, retain it for the seam audit.
 const map=p=>add(rotate(p,up,loop.yaw),loop.translation);
 const inverse=p=>rotate(sub(p,loop.translation),up,-loop.yaw);
 const target=blend(rows[0],rows[n].map(inverse),.5,chain);
 for(let k=0;k<span;k++){
  const w=ease(1-k/span);
  for(const i of [k,n-k]){
   const end=i!==k,base=end?n:0;
   const goal=target.map((p,j)=>add(end?map(p):p,sub(A[i][j],A[base][j])));
   const tmp=blend(rows[i],goal,w,chain);
   // Interpolating a spatial offset may change bone lengths.
   for(const path of chain)for(let j=1;j<path.length;j++){
    const a=path[j-1],b=path[j],v=sub(tmp[b],tmp[a]);
    const len=Math.hypot(...v);
    if(len>1e-9)tmp[b]=add(tmp[a],v.map(x=>x*Math.hypot(...sub(A[i][b],A[i][a]))/len))
   }
   rows[i]=tmp
  }
 }
}
function generate(asset,frames,{annotations,source,progress=()=>{}}={}){
 const {body,layout}=asset,top=topology(body);
 const {inferred,tasks}=targets(body,frames,source,annotations);
 const A=frames.map(f=>extend(f,top)),base=cycle(layout,frames,A,dt);
 const {override,protectedKnots,results}=events(body,frames,tasks,top,A);
 const {rows,branches}=windows(asset,frames,A,top,progress);
 const gain=Array.from(protectedKnots,n=>1-n);
 for(let i=0;i<gain.length;i++)if(protectedKnots[i]){
  for(let k=Math.max(0,i-10);k<=Math.min(i+10,gain.length-1);k++)gain[k]=Math.min(gain[k],ease(Math.abs(i-k)/10))
 }
 for(let i=0;i<rows.length;i++){
  if(gain[i]<1)rows[i]=override.get(i)?.points??blend(A[i],rows[i],gain[i],top.chain)
 }
 if(!protectedKnots[0]&&!protectedKnots.at(-1))stitch(rows,A,base,top.chain);
 const loop=cycle(layout,frames,rows,dt);
 loop.compatible&&=base.compatible;
 const track={dt,count:A.length,size:top.size,chain:top.chain,duration:(A.length-1)*dt,
  A:pack(A),C:pack(rows),loop,branches,events:results,observations:inferred,tasks};
 return {track,top,override}
}
module.exports={dt,generate,sampleAll,targets};
