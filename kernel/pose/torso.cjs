'use strict';
const {joints}=require('./calibration.cjs');
const {basis}=require('./clavicle.cjs');
const {unit,add,sub,mul,dot,cross,norm,evaluate,separation}=require('./geometry.cjs');
const {solveWindow,motion}=require('./window.cjs');
const {scan}=require('./sweep.cjs');

// Only generated fixtures get a test spine. Imported PMX rigs must have
// an independent rotating upper-body ancestor outside both leg branches.
function fixtureSpine(m){
 const parent=m.bones.push({label:'上半身',english:'',flags:2,parent:-1,inherit:-1,pos:[0,1.13,0]})-1;
 for(const b of m.bones)if(['頭','左肩','右肩'].includes(b.label))b.parent=parent
}
function spineBinding(r,m){
 const id=q=>r.body.indexOf(q);
 const {upper,lower,waist}=r.trunk;
 const high=[id(upper[0]),id(upper[1]),id(upper[3])],low=[id(lower[0]),id(lower[1]),id(waist)];
 const rest=r.body.map(q=>q.r);
 const chest=basis(rest,high),hips=basis(rest,low);
 if(!chest||!hips)return null;
 function parents(point){
  const seen=new Set();
  let i=m.bones.findIndex((b,k)=>r.active[k]?.a===point&&norm(sub(b.pos,point.r))<1e-6);
  while(m.bones[i]){
   if(seen.has(i))return null;
   seen.add(i);i=m.bones[i].parent
  }
  return seen.size?seen:null
 }
 const [left,right,legA,legB]=[upper[0],upper[1],lower[0],lower[1]].map(parents);
 if(!left||!right||!legA||!legB)return null;
 for(const i of left){
  const b=m.bones[i];
  if(!right.has(i)||legA.has(i)||legB.has(i)||!(b.flags&2)||(b.flags&1024))continue;
  if([b.label,b.english].some(s=>/^(上半身|胸|脊椎|脊柱|upperbody|upperchest|chest|spine)\d*$/.test(
   (s||'').normalize('NFKC').toLowerCase().split(/[:|]/).pop().replace(/[ _.-]/g,'').replace(/^jbip/,''))))
   return {id:i,high,low,chest,hips}
 }
 return null
}
// Remove the rig's rest-frame tilt before extracting intrinsic X-Z-Y
// spine coordinates. The stored upper pose is the original reference,
// not the asymmetric shoulder line after clavicle motion.
function torsoAxes(reference,bind){
 function axis(ids,rest,k){
  const current=basis(reference,ids);
  return current&&current.reduce((p,v,i)=>add(p,mul(v,rest[i][k])),[0,0,0])
 }
 const x=axis(bind.low,bind.hips,0),up=axis(bind.high,bind.chest,1);
 if(!x||!up)return null;
 const z=cross(x,up);
 if(norm(z)<1e-6)return null;
 const lean=Math.asin(Math.max(-1,Math.min(1,-dot(x,up))));
 const twist=Math.atan2(dot(x,axis(bind.high,bind.chest,2)),dot(x,axis(bind.high,bind.chest,0)));
 const side=joints.lean[1]*(bind.cap??1),yaw=joints.turn[1]*(bind.cap??1);
 if(Math.hypot(lean/side,twist/yaw)>1)return null;
 const available=(a,r,s)=>r*Math.sqrt(Math.max(0,1-(a/s)**2));
 return [{name:'thoraxLean',axis:unit(z),angle:lean,limit:available(twist,side,yaw),budget:.14,scale:.075},
         {name:'waistTwist',axis:up,angle:twist,limit:available(lean,yaw,side),budget:.20,scale:.10}]
}
function torsoFrame(f,points,meta,bind,pairs){
 const axes=torsoAxes(f.points,bind);
 if(!axes)return null;
 const moves=meta.upper.slice();
 // The additional point is the anchored end of the calibrated clavicle.
 if(f.dofs[0].socket!==undefined)moves.push(f.dofs[0].pivot);
 const dofs=axes.map(({name,axis,angle,limit,budget,scale})=>({
  name,axis,angle,scale,pivot:meta.waist,moves,
  lo:Math.max(-budget,-limit-angle),hi:Math.min(budget,limit-angle)
 }));
 const palm=f.dofs.at(-1).moves[0];
 return {...f,spin:true,points,dofs,pairs,chain:[...f.chain,palm]}
}
function classify(meta,frame){
 const upper=new Set(meta.upper),primary=new Set(frame.pairs.map(p=>p.id));
 const [s,e,w]=frame.chain.slice(-3),hand=frame.dofs.at(-1).moves[0];
 const local=new Set([s,e,w,hand]);
 const opposite=new Set(meta.limbs.find(l=>!l.isLeg&&l.ids[0]!==s).ids);
 const all=[],relative=[];
 meta.pairs.forEach(([a,b],id)=>{
  const A=meta.capsules[a],B=meta.capsules[b],ids=[A.a,A.b,B.a,B.b];
  const mobile=ids.some(k=>upper.has(k))&&ids.some(k=>k!==meta.waist&&!upper.has(k));
  const main=primary.has(id),other=ids.some(k=>opposite.has(k));
  if(!mobile&&!main&&!ids.some(k=>local.has(k)))return;
  const pair={id,A,B,main,mobile,other,local:ids.some(k=>local.has(k))};
  all.push(pair);
  if(mobile)relative.push(pair)
 });
 return {all,relative}
}
function metrics(r,pairs,select,tol){
 const cols=pairs.flatMap((p,j)=>select(p)?[j]:[]);
 const active=new Set(cols.map(j=>pairs[j].id));
 const hits=r.hits.filter(h=>active.has(h.id));
 return {checked:cols.length,failedKnots:r.knots.filter(row=>cols.some(j=>row[j]< -tol)).length,
  peak:hits.reduce((m,h)=>Math.max(m,h.loss),0),interior:hits.filter(h=>h.t>0).length,
  ids:[...new Set(hits.map(h=>h.id))]}
}
function audit(frames,points,q,opt){
 const pairs=frames[0].pairs,r=scan(frames,points,opt,q);
 const group=fn=>metrics(r,pairs,fn,opt.tolerance);
 return {r,summary:{primary:group(p=>p.main),lower:group(p=>p.main&&p.mobile),
  relative:group(p=>p.mobile),opposite:group(p=>p.mobile&&p.other),
  extra:group(p=>!p.main),unknown:r.unknown.length}}
}
function reject(before,after){
 if(after.unknown)return 'uncertain';
 for(const key of ['opposite','primary','lower','relative','extra']){
  const a=before[key],b=after[key];
  if(b.ids.some(id=>!a.ids.includes(id)))return 'new-'+key;
  if(b.peak>a.peak+1e-9||b.failedKnots>a.failedKnots||b.interior>a.interior)return 'worse-'+key
 }
 return null
}
// Build a gradual notch around any sample where the proposed motion
// creates a new contact or worsens a peak. Applying one global multiplier
// alone can suppress useful lead-in motion on both sides of a tight pass.
function schedule(frames,angles,baseline,opt){
 const n=frames.length,dt=opt.dt;
 const smooth=angles.map((row,i)=>row.map((_,j)=>{
  let sum=0,w=0;
  const radius=Math.ceil(.10/dt);
  for(let k=Math.max(0,i-radius);k<=Math.min(n-1,i+radius);k++){
   const weight=Math.exp(-.5*((k-i)*dt/.038)**2);
   sum+=weight*angles[k][j];w+=weight
  }
  const d=frames[i].dofs[j];
  return Math.max(d.lo,Math.min(d.hi,sum/w))
 }));
 const scales=frames.map(()=>1);
 const {pairs}=frames[0];
 const limit=pairs.map(p=>{
  const a=baseline.summary;
  return Math.min(p.main?a.primary.peak:a.extra.peak,a.relative.peak,
   p.main?a.lower.peak:Infinity,p.other?a.opposite.peak:Infinity)
 });
 const active=new Set(baseline.summary.relative.ids);
 const riskSteps=baseline.r.hits.filter(h=>active.has(h.id)).map(h=>h.i+h.t);
 for(let i=0;i<n;i++){
  const f=frames[i];
  if(!riskSteps.some(k=>Math.abs(k-i)*dt<=(opt.padding??.30))){scales[i]=0;continue}
  for(const ratio of [1,.75,.5,.25,0]){
   if(!ratio){scales[i]=0;break}
   const p=evaluate(f,mul(smooth[i],ratio)).points;
   const unsafe=pairs.some((pair,j)=>{
    if(!pair.mobile)return false;
    const gap=separation(p,pair.A,pair.B).gap;
    const maxLoss=active.has(pair.id)?limit[j]:0;
    return gap< -opt.tolerance-maxLoss-1e-10
   });
   if(!unsafe){scales[i]=ratio;break}
  }
 }
 return smooth.map((row,i)=>{
  let gain=1;
  for(let k=0;k<n;k++)if(scales[k]<1){
   const t=Math.min(1,Math.abs(k-i)*dt/.085);
   gain=Math.min(gain,scales[k]+(1-scales[k])*t*t*(3-2*t))
  }
  return mul(row,gain)
 })
}
function solveTorso(frames,prior,meta,bind,opt){
 if(!bind)return {reason:'no-spine'};
 if(prior.report.unknown.length)return {reason:'uncertain'};
 if(prior.status==='unchanged'||(prior.status==='verified'&&!frames[0].dofs.some(d=>d.socket!==undefined)))
  return {reason:'not-needed'};
 const {all,relative}=classify(meta,frames[0]);
 const full=frames.map((f,i)=>torsoFrame(f,prior.points[i],meta,bind,all));
 if(full.some(f=>!f))return {reason:'invalid-reference'};
 const zero=frames.map(()=>[0,0]);
 const baseline=audit(full,prior.points,zero,opt),before=baseline.summary;
 if(before.unknown)return {reason:'uncertain',before};
 // The opposite arm is audited, but must not start a new torso gesture
 // or pull a safe selected arm away from the authored movement.
 const pairs=relative.filter(p=>p.local&&before.relative.ids.includes(p.id));
 if(!pairs.length)return {reason:'not-needed',before};
 const working=full.map(f=>({...f,pairs,A:pairs[0].A,B:pairs[0].B}));
 const solution=solveWindow(working,opt);
 const trials=[],path=schedule(full,solution.q,baseline,opt);
 const target=new Set(pairs.map(p=>p.id));
 const risk=report=>report.hits.reduce((s,h)=>s+(target.has(h.id)?h.loss**2:0),0);
 const dynamics=motion(path,opt.dt);
 const cap=Math.min(1,2.4/Math.max(1e-9,dynamics.speed),65/Math.max(1e-9,dynamics.acceleration));
 for(const factor of [1,.75,.5,.25,.125]){
  const ratio=cap*factor,q=path.map(row=>mul(row,ratio));
  const points=full.map((f,i)=>evaluate(f,q[i]).points);
  const {r,summary:after}=audit(full,points,q,opt);
  const reason=reject(before,after)||(risk(r)>=risk(baseline.r)-1e-12?'no-improvement':null);
  trials.push({ratio,reason,lower:after.lower,relative:after.relative});
  if(reason==='no-improvement'&&solution.status==='unchanged')break;
  if(reason)continue;
  return {reason:'coordinated',before,after,trials,q,points,branch:solution.branch,
   axes:full[0].dofs.map(d=>d.name),motion:motion(q,opt.dt),report:r,pairs:all.map(p=>p.id)}
 }
 return {reason:trials.at(-1).reason,before,trials}
}
module.exports={fixtureSpine,spineBinding,torsoAxes,torsoFrame,classify,solveTorso,reject};
