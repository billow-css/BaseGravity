'use strict';
const {basis,binding}=require('./clavicle.cjs');
const {add,sub,mul,norm,unit,dot,separation}=require('./geometry.cjs');

// Proxy tolerances, metres / seconds. Proximity alone never establishes
// contact on an uncalibrated skeleton.
const rules=Object.freeze({compression:.004001,contact:.010,exit:.024,hold:.10,
 beat:1/30,facing:.72,crown:.62,order:.022,cross:.018,padding:.30});
const sides=['left','right'];
const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x));
const mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
function describe(meta,r,model){
 const arms=meta.limbs.filter(l=>!l.isLeg).map(l=>l.ids);
 const cap=(a,b)=>meta.capsules.find(c=>c.a===a&&c.b===b);
 const head=meta.capsules.find(c=>c.group==='head'&&c.a===c.b);
 if(arms.length!==2||arms.some(a=>a.length!==4)||!head)throw Error('Missing arm or head proxy');
 const palms=arms.map(([, ,w,h])=>cap(w,h)),chest=cap(meta.chest,meta.chest);
 if(!chest||palms.some(p=>!p))throw Error('Missing hand or chest proxy');
 const ids=[arms[0][0],arms[1][0],meta.upper[3]];
 const collars=arms.map((_,i)=>r&&model?binding(r,model,i):null);
 return {arms,palms,chest,head,ids,meta,collars}
}
function space(body,p){
 const [a,b]=body.ids,axes=basis(p,body.ids);
 if(!axes)throw Error('Undefined chest axes');
 const origin=mix(p[a],p[b],.5);
 const local=v=>axes.map(axis=>dot(axis,sub(v,origin)));
 const vector=v=>axes.reduce((d,x,i)=>add(d,mul(x,v[i])),[0,0,0]);
 return {local,axes,origin,vector,world:v=>add(origin,vector(v)),width:norm(sub(p[a],p[b]))}
}
function gap(p,a,b){return separation(p,a,b).gap}
function evidence(body,frame){
 const {points:p,normals}=frame,{palms,head,arms}=body;
 const {local,width}=space(body,frame.chestRef??p),hands=arms.map(a=>p[a[3]]);
 const toward=(i,v)=>normals?.[i]&&norm(v)>1e-8?dot(normals[i],unit(v)):null;
 const crown=hands.map((h,i)=>{
  const d=sub(h,p[head.a]),q=local(h),o=local(p[head.a]);
  return {anchor:norm(d)>1e-8?mul(unit(sub(q,o)),head.r):[0,0,0],gap:gap(p,palms[i],head),height:(q[1]-o[1])/Math.max(1e-9,norm(d)),facing:toward(i,mul(d,-1))}
 });
 const facing=hands.map((h,i)=>toward(i,sub(hands[1-i],h)));
 // Compare depths at the sternum, not just distal hand coordinates.
 const crossing=arms.map(([,e,w,h],i)=>{
  const sign=i?-1:1,x=local(p[e]),y=local(p[w]),z=local(p[h]);
  const amount=-sign*z[0],t=x[0]/(x[0]-y[0]);
  const point=t>=0&&t<=1?mix(x,y,t):null;
  return {amount,front:point?.[2]??null,near:point!==null&&point[2]>0&&
   point[2]<=body.chest.r+width*.86&&Math.abs(point[1])<width*.94}
 });
 const order=crossing.every(c=>c.near&&c.amount>=rules.cross)?crossing[0].front-crossing[1].front:null;
 return {crown,clap:{gap:gap(p,...palms),facing},crossing,order}
}
function validate(tasks,duration,dt){
 if(!Array.isArray(tasks)||tasks.length>64)throw Error('Expected an array of at most 64 actions');
 let end=-1;
 return tasks.map(t=>{
  if(!t||!['head','cross','clap'].includes(t.type))throw Error('Unknown action');
  const clap=t.type==='clap',a=clap?t.at:t.start,b=clap?t.at:t.end;
  if(![a,b].every(Number.isFinite)||a<0||b>duration+1e-7||b<a||(!clap&&b-a<dt-1e-8))
   throw Error('Invalid action interval');
  if(a<=end+1e-8)throw Error('Actions must be ordered and disjoint');
  if(!clap&&!sides.includes(t.type==='head'?t.hand:t.outer))throw Error('Specify left or right');
  end=b;
  return {type:t.type,start:a,end:b,side:clap?null:sides.indexOf(t.type==='head'?t.hand:t.outer),
   confidence:1,source:'manual'}
 })
}
function holds(values,enter,stay,dt,action){
 const out=[];
 let start=-1;
 for(let i=0;i<=values.length;i++){
  if(start<0&&i<values.length&&enter(values[i]))start=i;
  if(start>=0&&(i===values.length||!stay(values[i]))){
   if((i-1-start)*dt+1e-9>=rules.hold)out.push({...action,start:start*dt,end:(i-1)*dt});
   start=-1
  }
 }
 return out
}
function beat(values,i,dt){
 const span=Math.max(1,Math.round(.14/dt)),g=k=>values[k].clap.gap;
 if(i<span||i+span>=values.length)return false;
 // A ripple inside the same closed interval is not a second clap.
 for(const direction of [-1,1])for(let j=1;j<span;j++){
  const d=g(i+j*direction);
  if(d>rules.exit)break;
  if(d<g(i)||(direction===-1&&d===g(i)))return false
 }
 return g(i-span)>rules.exit&&g(i+span)>rules.exit&&g(i)<=rules.contact&&
  g(i)<=g(i+1)&&g(i)<g(i-1)&&g(i-span)-g(i)>.015&&g(i+span)-g(i)>.015
}
function infer(values,dt,source=false){
 const out=[];
 for(let side=0;side<2;side++){
  const head=x=>x.crown[side];
  const sustained=holds(values,x=>head(x).gap<=rules.contact&&head(x).height>=rules.crown,
   x=>head(x).gap<=rules.exit&&head(x).height>=rules.crown-.1,dt,{type:'head',side});
  for(const task of sustained){
   const items=values.slice(Math.round(task.start/dt),1+Math.round(task.end/dt)).map(head);
   // Hysteresis keeps a hold together, but the release tail isn't a contact target.
   while(items.length&&items.at(-1).gap>rules.contact)items.pop();
   if((items.length-1)*dt<rules.hold-1e-8)continue;
   const anchors=items.map(v=>v.anchor);
   const drift=Math.max(...anchors.map(v=>norm(sub(v,anchors[0]))));
   const stable=items.every(v=>v.gap>=-rules.compression&&v.facing>=rules.facing);
   out.push({...task,end:task.start+(items.length-1)*dt,confidence:stable?.88:.43,
    evidence:drift>.022?'crown-slide':'crown-dwell',drift,anchors:drift>.022?anchors:undefined})
  }
  const depth=x=>x.order===null?-Infinity:x.order*(side?-1:1);
  out.push(...holds(values,x=>depth(x)>=rules.order,x=>depth(x)>0,dt,
   {type:'cross',side,confidence:.86,evidence:'crossing-order'}))
 }
 for(let i=1;i<values.length-1;i++)if(beat(values,i,dt)){
  const c=values[i].clap;
  out.push({type:'clap',side:null,start:i*dt,end:i*dt,
   confidence:c.facing.every(x=>x>=rules.facing)&&c.gap>=-rules.compression?.94:.45,evidence:'approach-release'})
 }
 return out.sort((a,b)=>a.start-b.start).map((t,i,all)=>{
  const ambiguous=all.some((u,j)=>i!==j&&u.start<=t.end&&t.start<=u.end);
  return {...t,confidence:Math.min(source&&!ambiguous?1:.49,t.confidence),
   source:source?'source-rig':'target-only',ambiguous}
 })
}
// A peak can be spent once, even with two nearby annotated beats.
function assess(values,tasks,dt){
 const used=new Set();
 const events=tasks.map(task=>{
  const {side,type,start,end}=task;
  const a=Math.round(start/dt),b=Math.round(end/dt);
  let loss=0,missing=false,wrong=0,delay=null,peak=null;
  if(type==='clap'){
   let match=-1;
   for(let i=1;i<values.length-1;i++)if(!used.has(i)&&beat(values,i,dt)&&
    Math.abs(i*dt-start)<=rules.beat+1e-8&&(match<0||Math.abs(i-a)<Math.abs(match-a)))match=i;
   if(match>=0){used.add(match);delay=match*dt-start}
   else{wrong++;loss+=.05}
   const c=values[match<0?a:match].clap;
   peak=c.gap;loss+=Math.abs(c.gap);
   if(c.gap< -rules.compression||c.gap>rules.contact)wrong++;
   for(const f of c.facing){
    if(f===null)missing=true;
    else if(f<rules.facing){wrong++;loss+=.03*(1-f)}
   }
  }else for(let i=a;i<=b;i++){
   const x=values[i];
   if(type==='head'){
    const h=x.crown[side];
    if(h.facing===null)missing=true;
    const offset=task.anchors?sub(task.anchors[i-a],task.anchors[0]):null;
    const delta=sub(h.anchor,values[a].crown[side].anchor);
    const slide=offset?Math.max(0,norm(sub(delta,offset))-.020):0;
    const d=slide+Math.max(0,h.gap-rules.contact,-rules.compression-h.gap)+
     .05*Math.max(0,rules.crown-h.height)+.03*Math.max(0,rules.facing-(h.facing??1));
    peak=Math.max(peak??-Infinity,h.gap);loss+=d;if(d>1e-9)wrong++
   }else{
    const order=x.order===null?-Infinity:x.order*(side?-1:1);
    if(order<rules.order){wrong++;loss+=Number.isFinite(order)?rules.order-order:.08}
   }
  }
  return {type,side,start,end,wrong,delay,peak,missing,loss:loss/(b-a+1),
   status:wrong?'missed':missing?'unknown':'kept'}
 });
 const extras=tasks.some(t=>t.type==='clap')?values.flatMap((x,i)=>!used.has(i)&&beat(values,i,dt)?[i*dt]:[]):[];
 return {events,extras,loss:events.reduce((s,e)=>s+e.loss,0)+extras.length*.05,
  kept:events.every(e=>e.status==='kept')&&!extras.length}
}
module.exports={rules,sides,mix,clamp,describe,space,evidence,infer,validate,assess};
