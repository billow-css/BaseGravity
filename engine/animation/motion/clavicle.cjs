'use strict';
const {add,sub,mul,norm,dot,cross,unit}=require('./geometry.cjs');
const {solveWindow}=require('./window.cjs');
const {scan}=require('./sweep.cjs');

// Only the generated control model gets calibration bones. A PMX must
// supply a real rotating parent, with a nonzero rest lever on this side.
function fixtureCollars(m){
 for(const [side,sign] of [['左',1],['右',-1]]){
  const arm=m.bones.find(b=>b.label===side+'腕');
  arm.flags|=2;
  arm.parent=m.bones.push({label:side+'肩',english:'',flags:2,inherit:-1,
   parent:arm.parent,pos:[sign*.08,arm.pos[1]+.025,arm.pos[2]]})-1
 }
}
function basis(points,[left,right,neck]){
 const x=sub(points[left],points[right]);
 const centre=mul(add(points[left],points[right]),.5);
 const z=cross(x,sub(points[neck],centre));
 if(norm(x)<1e-6||norm(z)<1e-6)return null;
 return [unit(x),unit(cross(z,x)),unit(z)]
}
function binding(r,m,arm){
 const arms=r.limits.filter(l=>!l.isLeg),l=arms[arm];
 const index=m.bones.findIndex((b,i)=>r.active[i]===l.upper&&norm(sub(b.pos,l.a.r))<1e-6);
 if(index<0||!(m.bones[index].flags&2)||(m.bones[index].flags&1024))return null;
 const side=arm?'右':'左',sign=arm?-1:1;
 const names=arm?/^(right(shoulder|clavicle|collar)|r(shoulder|clavicle)|(shoulder|clavicle)r)$/:
  /^(left(shoulder|clavicle|collar)|l(shoulder|clavicle)|(shoulder|clavicle)l)$/;
 const ids=[arms[0].a,arms[1].a,r.trunk.upper[3]].map(q=>r.body.indexOf(q));
 const axes=basis(r.body.map(q=>q.r),ids);
 if(!axes)return null;
 const seen=new Set([index]);
 let id=m.bones[index].parent;
 for(let i=0;i<6&&m.bones[id]&&!seen.has(id);i++){
  seen.add(id);
  const b=m.bones[id],keys=[b.label,b.english].map(s=>(s||'').normalize('NFKC')
   .toLowerCase().split(/[:|]/).pop().replace(/[ _.-]/g,'').replace(/^jbip/,''));
  if(keys.some(k=>[side+'肩',side+'鎖骨',side+'锁骨'].includes(k)||names.test(k))){
   if(!(b.flags&2)||(b.flags&1024)||b.parent===id||seen.has(b.parent))return null;
   const lever=sub(l.a.r,b.pos),span=norm(sub(arms[0].a.r,arms[1].a.r));
   if(!(norm(lever)>.04*span&&norm(lever)<.65*span&&sign*dot(lever,axes[0])>.4*norm(lever)))return null;
   return {id,ids,sign,lever:axes.map(axis=>dot(lever,axis))}
  }
  id=b.parent
 }
 return null
}
const limits=Object.freeze({lift:Object.freeze([-.18,.30]),reach:Object.freeze([-.24,.30])});
function joint(points,socket,bind){
 const basisNow=basis(points,bind.ids);
 if(!basisNow)return null;
 const lever=basisNow.reduce((v,axis,i)=>add(v,mul(axis,bind.lever[i])),[0,0,0]);
 return {origin:sub(points[socket],lever),lever,
  lift:mul(basisNow[2],bind.sign),reach:mul(basisNow[1],-bind.sign)}
}
function extend(frame,bind){
 const {points,chain,dofs}=frame,[socket]=chain;
 const ref=joint(points,socket,bind);
 if(!ref)return null;
 const pivot=points.length,origin=ref.origin;
 const moves=[socket,...dofs[0].moves];
 const collar=(name,axis,lo,hi)=>({name,pivot,axis,socket,moves,lo,hi,scale:.12});
 // Correction budgets, inside the V2 limits. Both axes are expressed
 // in the moving chest frame. Rotation order is lift then protraction.
 return {...frame,points:[...points,origin],chain:[pivot,...chain],dofs:[
  collar('clavicleLift',ref.lift,...limits.lift),
  collar('clavicleReach',ref.reach,...limits.reach),...dofs]}
}

// Recheck every additional enabled pair touching displaced points,
// including the shoulder span, upper arm, hand and opposite limbs.
function audit(frames,meta,points,opt){
 const {pairs,chain,dofs}=frames[0],primary=new Set(pairs.map(p=>p.id));
 const moved=new Set(dofs[0].moves);
 const extra=meta.pairs.flatMap(([a,b],id)=>{
  const A=meta.capsules[a],B=meta.capsules[b];
  if(primary.has(id)||![A.a,A.b,B.a,B.b].some(k=>moved.has(k)))return [];
  return [{id,A,B}]
 });
 const tip=dofs[0].moves.at(-1);
 const r=scan([{chain:chain.at(-1)===tip?chain:[...chain,tip],pairs:extra}],points,opt);
 return {checked:extra.length,peak:r.peak,unknown:r.unknown.length,
  ids:[...new Set(r.hits.map(h=>h.id))],first:r.hits[0]??null}
}
function coordinate(frames,locked,meta,bind,opt){
 if(!bind)return {reason:'no-clavicle'};
 if(locked.status!=='unresolved')return {reason:locked.status==='unknown'?'uncertain':'not-needed'};
 const expanded=frames.map(f=>extend(f,bind));
 if(expanded.some(f=>!f))return {reason:'invalid-basis'};
 const warmStart=locked.q.map(row=>[0,0,...row]);
 const candidate=solveWindow(expanded,{...opt,warmStart});
 const socket=frames[0].chain[0];
 const displacement=Math.max(...candidate.points.map((p,i)=>norm(sub(p[socket],frames[i].points[socket]))));
 const before=audit(expanded,meta,locked.points.map((p,i)=>[...p,expanded[i].points.at(-1)]),opt);
 const after=audit(expanded,meta,candidate.points,opt);
 const introduced=after.ids.filter(id=>!before.ids.includes(id));
 const chest=frames[0].pairs.findIndex(p=>p.id===frames[0].pair);
 const failed=(r,k)=>r.knots.filter(g=>(k===undefined?Math.min(...g):g[k])< -opt.tolerance).length;
 const regression=[undefined,chest].some(k=>failed(candidate.report,k)>failed(locked.report,k));
 const reason=candidate.report.unknown.length||before.unknown||after.unknown?'uncertain':
  introduced.length?'new-conflict':
  regression||candidate.report.peak>locked.report.peak||after.peak>before.peak?'regression':
  displacement<1e-8?'no-improvement':'coordinated';
 return {reason,expanded,candidate,displacement,before,after,introduced}
}
module.exports={basis,fixtureCollars,binding,joint,limits,extend,coordinate};
