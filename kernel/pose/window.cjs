'use strict';
const {evaluate,boundedStep,separation}=require('./geometry.cjs');
const {arc,spinArc,scan}=require('./sweep.cjs');
const {armProblem}=require('./trace.cjs');

function armFrame(meta,frame,arm=0){
 const problem=armProblem(meta,frame,{arm});
 if(!problem)return null;
 const {A,dofs}=problem;
 const a=meta.capsules.indexOf(A);
 const pairs=meta.pairs.flatMap(([u,v],id)=>{
  if(u!==a&&v!==a)return [];
  const B=meta.capsules[u===a?v:u];
  return B.group==='thorax'||B.group==='pelvis'?[{id,A,B}]:[]
 });
 return {...problem,chain:[dofs[0].pivot,A.a,A.b],pairs}
}
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
function validate(frames,dt,tolerance,depth,iterations,padding){
 if(!frames.length||frames.length>360||!(dt>0)||!Number.isFinite(dt)||!Number.isFinite(tolerance)||
    tolerance<0||!Number.isInteger(depth)||depth<0||depth>14||!Number.isInteger(iterations)||
    iterations<1||iterations>60||!(padding>0)||!Number.isFinite(padding))throw Error('Invalid window or budget');
 const {pairs,chain,dofs,points}=frames[0];
 if(!pairs.length||!dofs.length||new Set(pairs.map(p=>p.id)).size!==pairs.length||
    !chain.length||new Set(chain).size!==chain.length||chain.some(i=>!points[i]))throw Error('Invalid topology');
 for(const {A,B} of pairs)for(const c of [A,B]){
  if(!points[c.a]||!points[c.b]||!Number.isFinite(c.r)||c.r<0)throw Error('Invalid capsule')
 }
 const topology=f=>JSON.stringify([f.chain,f.pairs,f.dofs.map(j=>[j.name,j.pivot,j.moves,j.socket])]);
 const key=topology(frames[0]);
 for(const f of frames){
  if(topology(f)!==key||f.points.length!==points.length||
     !f.points.every(p=>p.length===3&&p.every(Number.isFinite)))throw Error('Inconsistent window');
  for(const j of f.dofs)if(j.socket!==undefined&&
    (!points[j.socket]||!j.moves.includes(j.socket)||j.moves.includes(j.pivot)))throw Error('Invalid socket');
  boundedStep(dofs.map(()=>0),0,f.dofs)
 }
}

// Factor I + v D1' D1 + a D2' D2 once. Solve in linear time per axis.
// Only corrections enter the filter, never authored positions or velocities.
function smoother(n,dt){
 const d=Array(n).fill(1),b=Array(n).fill(0),c=Array(n).fill(0);
 const v=(.023/dt)**2,a=(.021/dt)**4;
 for(let i=1;i<n;i++){d[i]+=v;d[i-1]+=v;b[i]-=v}
 for(let i=2;i<n;i++){
  d[i]+=a;d[i-1]+=4*a;d[i-2]+=a;
  b[i]-=2*a;b[i-1]-=2*a;c[i]+=a
 }
 for(let i=0;i<n;i++){
  if(i>=2)c[i]/=d[i-2];
  if(i)b[i]=(b[i]-c[i]*b[i-1])/d[i-1];
  d[i]=Math.sqrt(d[i]-b[i]**2-c[i]**2)
 }
 return x=>{
  for(let i=0;i<n;i++)x[i]=(x[i]-b[i]*(x[i-1]??0)-c[i]*(x[i-2]??0))/d[i];
  for(let i=n-1;i>=0;i--)x[i]=(x[i]-(b[i+1]??0)*(x[i+1]??0)-(c[i+2]??0)*(x[i+2]??0))/d[i];
  return x
 }
}
function motion(q,dt){
 let cost=0,speed=0,acceleration=0,jerk=0;
 for(let i=0;i<q.length;i++)for(let j=0;j<q[i].length;j++){
  const x=q[i][j],v=i?(x-q[i-1][j])/dt:0;
  const a=i>1?(x-2*q[i-1][j]+q[i-2][j])/(dt*dt):0;
  const k=i>2?(x-3*q[i-1][j]+3*q[i-2][j]-q[i-3][j])/dt**3:0;
  cost+=x*x+(.023*v)**2+(.021**2*a)**2;
  speed=Math.max(speed,Math.abs(v));acceleration=Math.max(acceleration,Math.abs(a));jerk=Math.max(jerk,Math.abs(k))
 }
 return {cost,speed,acceleration,jerk}
}
function inspect(frames,q,opt){
 const points=q.map((x,i)=>evaluate(frames[i],x).points);
 const report=scan(frames,points,opt,q);
 return {q,points,report,motion:motion(q,opt.dt)}
}
// At an interior witness, differentiate the actual interpolated distance
// with respect to both knots. No fictitious midpoint joint is inserted.
function constraint(frames,state,hit,pair){
 const {i,t}=hit,{points,q}=state;
 if(!t)return evaluate({...frames[i],...pair},q[i]).J;
 const row=[];
 for(const k of [i,i+1])for(let j=0;j<q[k].length;j++){
  function value(h){
   const angles=q[k].slice();angles[j]+=h;
   const p=evaluate(frames[k],angles).points;
   const curve=frames[i].spin?spinArc(frames[i],frames[i+1],k===i?angles:q[i],k===i?q[i+1]:angles):
    arc(k===i?p:points[i],k===i?points[i+1]:p,frames[i].chain);
   return curve?separation(curve.at(t),pair.A,pair.B).gap:null
  }
  const plus=value(1e-6),minus=value(-1e-6);
  if(plus===null||minus===null)return null;
  row.push((plus-minus)/2e-6)
 }
 return row
}
function improve(frames,state,map,smooth,mask,trust){
 const {q,report}=state;
 const direction=q.map(row=>row.map(()=>0)),counts=q.map(()=>0);
 for(const hit of report.hits){
  const J=constraint(frames,state,hit,map.get(hit.id));
  if(!J)continue;
  const ids=hit.t?[hit.i,hit.i+1]:[hit.i];
  const bounds=ids.flatMap(i=>frames[i].dofs.map((d,j)=>({...d,
   lo:Math.max(-trust,d.lo-q[i][j]),hi:Math.min(trust,d.hi-q[i][j])})));
  const step=boundedStep(J,hit.loss+.0015,bounds);
  if(!step.delta.some(v=>Math.abs(v)>1e-12))continue;
  ids.forEach((i,k)=>{
   counts[i]++;
   for(let j=0;j<q[i].length;j++)direction[i][j]+=step.delta[k*q[i].length+j]
  })
 }
 const result=q.map(row=>row.slice());
 for(let j=0;j<q[0].length;j++){
  const delta=smooth(direction.map((d,i)=>d[j]/(counts[i]||1)));
  const regular=smooth(q.map(row=>row[j]));
  for(let i=0;i<q.length;i++){
   const {lo,hi}=frames[i].dofs[j];
   const step=delta[i]+.018*(regular[i]-q[i][j]);
   if(mask[i])result[i][j]=clamp(q[i][j]+clamp(step,-trust,trust),lo,hi)
  }
 }
 return result
}
function better(a,b){
 const x=a.report,y=b.report;
 const rank=r=>r.unknown.length?2:r.hits.length?1:0;
 if(rank(x)!==rank(y))return rank(x)<rank(y);
 if(x.unknown.length!==y.unknown.length)return x.unknown.length<y.unknown.length;
 const diff=(x.cost+2*x.peak**2)-(y.cost+2*y.peak**2);
 return Math.abs(diff)>1e-14?diff<0:a.motion.cost<b.motion.cost-1e-12
}
function solveWindow(frames,{dt=1/120,tolerance=.004,depth=9,iterations=14,padding=.30,warmStart=null,explore=true}={}){
 validate(frames,dt,tolerance,depth,iterations,padding);
 const opt={dt,tolerance,depth},n=frames.length,{pairs,dofs}=frames[0];
 const map=new Map(pairs.map(p=>[p.id,p]));
 const zero=frames.map(()=>dofs.map(()=>0)),base=inspect(frames,zero,opt);
 let chosen='reference',best=base,kept={};
 const trials=[];
 const smooth=smoother(n,dt);
 const mask=zero.map(()=>false);
 for(const h of base.report.hits){
  const span=Math.ceil(padding/dt);
  mask.fill(true,Math.max(0,h.i-span),Math.min(n,h.i+span+1+(h.t?1:0)))
 }
 function attempt(branch,initial,side={}){
  let state=initial,trust=.08,steps=0;
  while(steps<iterations&&trust>=.002&&state.report.hits.length){
   const proposal=improve(frames,state,map,smooth,mask,trust);
   for(const row of proposal)for(const j of Object.keys(side))if(side[j]*row[j]<0)row[j]=0;
   // Clipping can leave a kink at a bound even after the banded solve.
   // Average feasible neighbours and project again before testing the step.
   const filtered=proposal.map((row,i)=>row.map((x,j)=>{
    if(!mask[i]||!i||i===n-1)return x;
    const {lo,hi}=frames[i].dofs[j],prev=state.q[i][j];
    return clamp(.5*x+.25*(proposal[i-1][j]+proposal[i+1][j]),
     Math.max(lo,prev-trust),Math.min(hi,prev+trust))
   }));
   const next=inspect(frames,filtered,opt);steps++;
   if(better(next,state))state=next;
   else trust*=.5
  }
  trials.push({branch,steps,peak:state.report.peak,cost:state.report.cost,unknown:state.report.unknown.length});
  if(better(state,best)){chosen=branch;best=state;kept=side}
 }
 if(base.report.hits.length){
  if(warmStart){
   if(warmStart.length!==n||warmStart.some((row,i)=>row.length!==dofs.length||row.some((x,j)=>
    !Number.isFinite(x)||x<frames[i].dofs[j].lo||x>frames[i].dofs[j].hi||(!mask[i]&&x!==0))))
    throw Error('Invalid warm start');
   const warm=inspect(frames,warmStart,opt);
   if(better(warm,best)){best=warm;chosen='fixed-arm'}
   attempt('coordinated',warm)
  }else attempt('normal',base);
  // A single seed covers the window. Choose the entire path,
  // never the locally deepest contact or an independent side per knot.
  if(explore&&best.report.hits.length){
   const seed=zero.map((_,i)=>base.report.knots[i].some(g=>g< -tolerance)?1:0);
   for(const h of base.report.hits)if(h.t)seed[h.i]=seed[h.i+1]=1;
   // Use both sides of each active axis and coupled angular extremes
   // as initial guesses. Only the two lowest-risk alternatives are refined.
   const envelope=seed.map((_,i)=>{
    let distance=Infinity;
    for(let k=0;k<n;k++)if(seed[k])distance=Math.min(distance,Math.abs(i-k));
    const u=clamp(1-distance*dt/padding,0,1);
    return u*u*u*(10-15*u+6*u*u)
   });
   const active=dofs.flatMap((d,j)=>d.moves.some(k=>pairs.some(({A,B})=>
    [A.a,A.b,B.a,B.b].includes(k)))?[j]:[]);
   const seeds=[];
   function candidate(axes,amplitude){
    const q=zero.map((row,i)=>row.map((_,j)=>{
     const d=frames[i].dofs[j],sign=axes[j]??0;
     return mask[i]?clamp(sign*amplitude*envelope[i],d.lo,d.hi):0
    }));
    if(!q.some(x=>x.some(v=>Math.abs(v)>1e-9)))return;
    const label=active.filter(j=>axes[j]).map(j=>dofs[j].name+(axes[j]>0?'+':'-')).join('/');
    const state=inspect(frames,q,opt);
    seeds.push({label,state,axes})
   }
   const sockets=active.filter(j=>dofs[j].socket!==undefined);
   if(warmStart&&sockets.length===2){
    for(const a of [-1,0,1])for(const b of [-1,0,1]){
     if(!a&&!b)continue;
     const axes={[sockets[0]]:a,[sockets[1]]:b};
     const q=warmStart.map((row,i)=>row.map((x,j)=>{
      if(!axes[j]||!mask[i])return x;
      const d=frames[i].dofs[j];
      return (axes[j]>0?d.hi:d.lo)*envelope[i]
     }));
     seeds.push({label:'girdle('+a+','+b+')',state:inspect(frames,q,opt),axes})
    }
   }else for(const j of active)for(const sign of [-1,1])candidate({[j]:sign},.08);
   const coupled=active.slice(0,4);
   if(coupled.length>1)for(let k=0;k<2**coupled.length;k++){
    candidate(Object.fromEntries(coupled.map((j,i)=>[j,k&(1<<i)?1:-1])),.20)
   }
   seeds.sort((a,b)=>better(a.state,b.state)?-1:better(b.state,a.state)?1:0);
   for(const {label,state,axes} of seeds.slice(0,2))attempt(label,state,axes)
  }
 }
 // Safe solutions may never gain a violation. For rejected diagnostic
 // paths, smooth only within a sub-millimetre peak budget, with no new
 // failed knots. The path remains rejected until it clears every check.
 if(chosen!=='reference'&&!best.report.unknown.length){
  const before=best.report;
  for(let k=0;k<5;k++){
   const columns=dofs.map((_,j)=>smooth(best.q.map(x=>x[j])));
   const q=best.q.map((row,i)=>row.map((x,j)=>{
    const d=frames[i].dofs[j];
    const y=clamp(.5*(x+columns[j][i]),d.lo,d.hi);
    return mask[i]&&!(kept[j]*y<0)?y:0
   }));
   const trial=inspect(frames,q,opt);
   const r=trial.report;
   if(r.unknown.length||trial.motion.cost>=best.motion.cost||
      (!before.hits.length&&r.hits.length)||r.peak>before.peak+.00025||
      r.cost>before.cost*1.01||r.hits.length>before.hits.length||
      r.hits.some(h=>!before.hits.some(b=>b.id===h.id&&b.i===h.i&&!!b.t===!!h.t)))break;
   best=trial
  }
 }
 const {report}=best;
 const status=report.unknown.length?'unknown':report.hits.length?'unresolved':chosen==='reference'?'unchanged':'verified';
 const failure=report.hits[0];
 let diagnostic=null;
 if(failure){
  const J=constraint(frames,best,failure,map.get(failure.id));
  const angles=failure.t?best.q[failure.i].concat(best.q[failure.i+1]):best.q[failure.i];
  diagnostic={...failure,J,contributions:J?.map((v,j)=>v*angles[j])??null}
 }
 return {...best,status,branch:chosen,trials,initial:base.report,diagnostic}
}
module.exports={armFrame,solveWindow,motion,inspect,smoother};
