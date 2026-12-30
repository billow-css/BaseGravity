'use strict';
const {solveTorso}=require('../../../engine/animation/motion/torso.cjs');
const {coordinate}=require('../../../engine/animation/motion/clavicle.cjs');
const {armFrame,solveWindow,inspect}=require('../../../engine/animation/motion/window.cjs');

// Hold only the detached input for one experiment. Do not stitch across
// missing samples, user control, a seek or a repeated clip endpoint.
function windowReport(meta,arm,dt,bind,spine){
 const frames=[],single=[];
 let last=null,skip=null,occupied=false;
 function observe(tick,frame,fixed){
  if(skip)return;
  const input=armFrame(meta,frame,arm);
  const limb=meta.limbs.findIndex(l=>l.ids[1]===input?.A.a);
  if(!input||!fixed)skip={tick,reason:'missing-reference'};
  else if(frame.A.axes[limb].busy)skip={tick,reason:'controlled'};
  else if(last!==null&&Math.abs(frame.time-last-dt)>1e-7)skip={tick,reason:'clock-break'};
  else{
   if(spine&&(frame.control.fixed.some(k=>meta.upper.includes(k)||k===meta.waist)||
    frame.A.axes.some((a,i)=>!meta.limbs[i].isLeg&&a.busy)))occupied=true;
   last=frame.time;
   frames.push(input);single.push(fixed.angles)
  }
 }
 function finish(write){
  if(skip||frames.length<2)return {status:'unknown',skip:skip??{reason:'too-short'}};
  const opt={dt,tolerance:.004001};
  const baseline=inspect(frames,single,opt),result=solveWindow(frames,opt);
  const {report,branch,status,q,initial,diagnostic,trials}=result;
  const {pairs,dofs,pair}=frames[0],chest=pairs.findIndex(p=>p.id===pair);
  function statistics(r){
   return {peak:r.peak,failedKnots:r.knots.filter(g=>g.some(x=>x< -opt.tolerance)).length,
    chestFailed:r.knots.filter(g=>g[chest]< -opt.tolerance).length,
    interior:r.hits.filter(h=>h.t>0).length,unknown:r.unknown.length}
  }
  const first=initial.hits[0],start=q.findIndex(row=>row.some(x=>Math.abs(x)>1e-3));
  const summary={status,branch,first:first?first.i+first.t+1:null,start:start<0?null:start+1,
   raw:statistics(initial),single:statistics(baseline.report),window:statistics(report),
   singleMotion:baseline.motion,motion:result.motion,firstUnknown:report.unknown[0]??null};
  if(bind!==undefined){
   const {candidate,expanded,reason,...audit}=coordinate(frames,result,meta,bind,opt);
   const accepted=reason==='coordinated';
   const extra=summary.girdle={reason,selected:accepted?'girdle':'fixed',...audit,
    status:accepted?(audit.after.ids.length?'unresolved':candidate.status):result.status};
   if(candidate){
    const {report:r,q,branch,motion,diagnostic}=candidate;
    Object.assign(extra,{branch,motion,primaryStatus:candidate.status,window:statistics(r),
     lift:Math.max(...q.map(x=>Math.abs(x[0]))),reach:Math.max(...q.map(x=>Math.abs(x[1])))});
    write({type:'girdle',...extra,bind,diagnostic,pairs:pairs.map(p=>p.id),
     axes:expanded[0].dofs.map(d=>d.name),trials:candidate.trials,
     knots:q.map((angles,i)=>({tick:i+1,angles,gaps:r.knots[i]}))})
   }
   if(spine!==undefined){
    const input=accepted?expanded:frames,prior=accepted?candidate:result;
    const {q,points,report:r,pairs:ids,axes,...info}=occupied?{reason:'controlled'}:solveTorso(input,prior,meta,spine,opt);
    summary.torso={...info,selected:q?'torso':extra.selected,base:extra.selected,
     status:r?(r.hits.length?'unresolved':'verified'):
      ['uncertain','invalid-reference','controlled'].includes(info.reason)?'unknown':extra.status};
    if(q){
     summary.torso.lean=Math.max(...q.map(x=>Math.abs(x[0])));
     summary.torso.twist=Math.max(...q.map(x=>Math.abs(x[1])));
     write({type:'torso',...summary.torso,spine,axes,pairs:ids,
      failures:r.hits.map(({i,t,id,loss})=>({tick:i+1+t,id,loss})),
      knots:q.map((angles,i)=>({tick:i+1,angles,gaps:r.knots[i]}))})
    }
   }
  }
  write({type:'window',...summary,dt,tolerance:opt.tolerance,pairs:pairs.map(p=>p.id),
   axes:dofs.map(d=>d.name),trials,diagnostic,unknown:report.unknown,
   failures:report.hits.map(({i,t,id,loss})=>({tick:i+1+t,id,loss})),
   knots:q.map((angles,i)=>({tick:i+1,angles,gaps:report.knots[i]}))});
  return summary
 }
 return {observe,finish}
}
module.exports={windowReport};
