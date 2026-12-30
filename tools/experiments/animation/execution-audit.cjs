'use strict';
// Same order as MotionTrace::Kind. Keep physical impulses separate from
// changes to the requested pose and from saturation estimates.
const kinds=['自碰撞','地面支撑','硬限位','弹性限位','力矩上限','力矩变化率受限','目标裁剪','参考限速','落脚制动','功率预算受限'];
const parts=['头','躯干','左上臂','左前臂','左掌','右上臂','右前臂','右掌',
 '左大腿','左小腿','左脚','右大腿','右小腿','右脚','左髋','右髋'];
const joints=['左髋侧摆','左髋屈伸','左膝','左踝屈伸','左踝侧摆','左肩','左肘',
 '右髋侧摆','右髋屈伸','右膝','右踝屈伸','右踝侧摆','右肩','右肘',
 '腰屈伸','腰侧倾','腰旋转','左肩外展','右肩外展','颈屈伸','颈侧倾','颈旋转',
 '左锁骨抬升','左锁骨前伸','左臂轴转','左腕屈伸','左腕侧摆',
 '右锁骨抬升','右锁骨前伸','右臂轴转','右腕屈伸','右腕侧摆','左髋轴转','右髋轴转'];
const {groups,limits}=require('../../../engine/animation/motion/live-strip.cjs');
const slots=[[0,1,2,3],[4,5,8,9],[6,7]];
const names=['头','左肩','左肘','左腕','左掌','左膝','左踝','左脚尖','右肩','右肘','右腕','右掌','右膝','右踝','右脚尖','腰','颈根'];
const traceSize=names.length*3*(1+kinds.length)+4;
function probeIds({top,meta,neck}){
 return [top,...meta.limbs.flatMap(({ids,isLeg})=>isLeg?ids.slice(1):ids),meta.waist,neck]
}
function allocate(count,n){
 return {errors:new Float32Array(count*n),changes:new Float32Array(count*n),
  target:new Float32Array(count*n),actual:new Float32Array(count*n),
  root:new Float32Array(count),selected:new Uint8Array(count),
  // Up to one impulse, one drive and one target observation per marker.
  causes:new Uint16Array(count*n*3),values:new Float32Array(count*n*3)}
}
function measure(D,i,trace){
 for(let p=0;p<D.ids.length;p++){
  const j=i*D.ids.length+p;
  for(const [slot,set] of slots.entries()){
   let best=slot===2?.0005:.01;
   for(const kind of set){
    const k=3*names.length+3*(p*kinds.length+kind);
    if(trace[k]<=best)continue;
    best=trace[k];
    D.causes[3*j+slot]=256*(kind+1)+trace[k+1];
    D.values[3*j+slot]=trace[k+2]
   }
  }
 }
}
function decode(code,value,p){
 const k=(code>>8)-1,id=code&255;
 const location=k===0?parts[id>>4]+' / '+parts[id&15]:k===1?parts[id]:joints[id-6];
 const unit=['N·s','N·s','广义冲量','rad/s','N·m','N·m','°','°','rad/s','N·m'][k];
 const amount=k===6||k===7?value*180/Math.PI:value;
 const limb=groups[p];
 const group=tag=>[5,4,0,0,0,2,2,2,1,1,1,3,3,3,1,3][tag];
 const joint=id=>id<20?(id<13?0:2)+Number((id-6)%7<5):id<23?4:id<25?2*(id-23):
  id<28?5:id<38?2*Number(id>=33):id===38?1:3;
 const indirect=k===0?group(id>>4)!==limb&&group(id&15)!==limb:
  k===1?group(id)!==limb:joint(id)!==limb;
 return {kind:kinds[k],location,indirect,amount:+amount.toPrecision(3),unit}
}
function read(D,i,p=D.selected[i]){
 const j=i*D.ids.length+p,weight=D.weights[i*6+groups[p]],evidence=[];
 if(i)for(let k=3*j;k<3*j+3;k++){
  if(D.causes[k])evidence.push(decode(D.causes[k],D.values[k],p))
 }
 const gap=D.errors[j],change=D.changes[j],mode=D.modes[i];
 const state=!i?'初始站姿':!mode?'动作未接管':!weight?'该部位无驱动':weight+.001<D.follow?'驱动渐入':'';
 return {index:i,time:i*D.dt,node:names[p],probe:p,weight:+weight.toFixed(3),state,
  targetChangeMM:+D.target[j].toFixed(2),actualChangeMM:+D.actual[j].toFixed(2),
  errorMM:+gap.toFixed(2),changeMM:+change.toFixed(2),rootMM:+D.root[i].toFixed(2),evidence}
}
function severity(D,i,p){
 const j=i*D.ids.length+p;
 return Math.max(D.errors[j]/limits.distanceMM,Math.min(D.actual[j],D.changes[j])/limits.changeMM)
}
function finish(D,layout,path){
 const {ids,count,stride,points,dt}=D,[a,b]=layout.lower;
 const second=(buffer,j)=>buffer[j-stride]-2*buffer[j]+buffer[j+stride];
 function change(buffer,j,axis){
  const off=j%stride;
  const base=j-off+axis;
  return second(buffer,j)-.5*(second(buffer,base+3*a)+second(buffer,base+3*b))
 }
 let measured=0,peak=0,sum=0;
 for(let i=0;i<count;i++){
  const start=i*stride;
  const gap=(id,k)=>points[start+3*id+k]-path.points[start+3*id+k]-layout.anchor[k];
  const hip=[0,1,2].map(k=>(gap(a,k)+gap(b,k))*.5);
  D.root[i]=1000*Math.hypot(...hip);
  for(const [p,id] of ids.entries()){
   const j=i*ids.length+p;
   let d=0,s=0,c=0,v=0;
   for(let k=0;k<3;k++){
    d+=(gap(id,k)-hip[k])**2;
    if(i>0&&i+1<count){
     const pos=start+3*id+k;
     const ref=change(path.points,pos,k),measured=change(points,pos,k);
     s+=(measured-ref)**2;c+=ref*ref;v+=measured*measured
    }
   }
   D.errors[j]=1000*Math.sqrt(d);
   D.changes[j]=1000*Math.sqrt(s);
   D.target[j]=1000*Math.sqrt(c);D.actual[j]=1000*Math.sqrt(v)
  }
 }
 for(let i=1;i<count;i++){
  let high=-1,best=0;
  for(let p=0;p<ids.length;p++){
   // Do not flag passive limbs of an arm-only clip. They remain inspectable.
   if(!D.weights[6*i+groups[p]])continue;
   const score=severity(D,i,p);
   if(score>high){high=score;best=p}
   const distance=D.errors[i*ids.length+p];
   sum+=distance;measured++;peak=Math.max(peak,distance)
  }
  D.selected[i]=best;
 }
 const events=peaks(D);
 D.summary={dt,count,limits,holds:D.holds,meanMM:measured?sum/measured:null,peakMM:measured?peak:null,
  events:events.map(i=>read(D,i))}
}
function flagged(D,i,selected=-1){
 if(!i)return false;
 if(selected>=0)return severity(D,i,selected)>=1;
 const p=D.selected[i];
 return !D.modes[i]||D.weights[6*i+groups[p]]>0&&severity(D,i,p)>=1
}
// Navigation uses distinct peaks, never recolours the samples between them.
function peaks(D,selected=-1){
 const indices=[],score=i=>!D.modes[i]?Infinity:severity(D,i,selected<0?D.selected[i]:selected);
 for(let i=1;i<D.count;i++)if(flagged(D,i,selected))indices.push(i);
 indices.sort((a,b)=>score(b)-score(a));
 const blocked=new Uint8Array(D.count),result=[],radius=Math.round(.22/D.dt);
 for(const i of indices)if(!blocked[i]){
  result.push(i);
  blocked.fill(1,Math.max(1,i-radius),i+radius+1)
 }
 for(const h of D.holds)if(!result.includes(h.index))result.push(h.index);
 return result.sort((a,b)=>a-b)
}
module.exports={measure,finish,allocate,read,probeIds,severity,names,kinds,limits,peaks,flagged,traceSize};
