'use strict';
const {clamp}=require('./relations.cjs');
const {sub}=require('./geometry.cjs');
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};

// The world path has one marker sample per 120 Hz tick. A quick horizontal
// transfer needs more preparation than lifting a foot in place. Measure in
// leg lengths so the threshold follows the rig, not the scene's scale.
const before=21,after=4,radius=7;
function swing(path,from,order,ankle,length){
 const {points,count,stride}=path;
 const at=j=>clamp(j,0,count-1)*stride;
 const foot=3*ankle,left=3*order[7],right=3*order[15];
 const relative=(k,d)=>points[k+foot+d]-.5*(points[k+left+d]+points[k+right+d]);
 // Keep only wide swings with clearance. During a fast stage translation
 // the ankle can move a long way without changing sides under the hip.
 const events=new Float64Array(before+after+2*radius+1);
 for(let k=0;k<events.length;k++){
  const j=from+k-radius-after;
  const clearance=1+points[at(j)+foot+1]/length;
  if(clearance<=.05)continue;
  const a=at(j-9)+foot,b=at(j+9)+foot;
  const travel=Math.hypot(points[a]-points[b],points[a+2]-points[b+2])/length;
  if(travel<=.26)continue;
  const c=at(j-18),d=at(j+18);
  const span=Math.hypot(relative(c,0)-relative(d,0),relative(c,2)-relative(d,2))/length;
  // An IK discontinuity can sweep the target through the floor. Do
  // not advance that downward excursion into a real support contact.
  const ahead=1+points[at(j+12)+foot+1]/length;
  events[k]=smooth((span-.92)/.14)*smooth((clearance-.05)/.12)*
   smooth((travel-.26)/.26)*smooth((ahead+.12)/.06)
 }
 // Dilate the flight interval toward take-off, then fade both edges. A
 // finite window gives identical results after a seek or a cache hit.
 let total=0;
 for(let k=0;k<=2*radius;k++){
  let peak=0;
  for(let j=k;j<=k+before+after;j++)peak=Math.max(peak,events[j]);
  total+=peak
 }
 return total/(2*radius+1)
}

// Sample the same triangular filter as the ordinary VMD target. Only the
// relative directions cross into the reactor. Never extrapolate the root.
function forecast(path,order,frame){
 const {points,stride,count}=path;
 const start=Math.floor(frame),t=frame-start;
 function marker(i){
  const v=[0,0,0],a=i*3;
  for(let j=0;j<9;j++){
   const p=Math.min(count-1,start+j)*stride+a,q=Math.min(count-1,start+j+1)*stride+a;
   const weight=(5-Math.abs(j-4))/25;
   for(let d=0;d<3;d++)v[d]+=weight*(points[p+d]*(1-t)+points[q+d]*t)
  }
  return v
 }
 const l=marker(order[7]),r=marker(order[15]);
 const mid=l.map((x,i)=>(x+r[i])*.5);
 return {marker,l,r,mid}
}
function landing(packet,path,order,legs,from,blend){
 if(!(packet[0]&64)||!blend||Math.abs(path.dt-1/120)>1e-8)return;
 for(const [i,leg] of legs.entries()){
  if(!(packet[0]&(2<<(2*i))))continue;
  const j=7+8*i,length=leg.l1+leg.l2;
  if(!(length>0))continue;
  const w=blend*swing(path,from,order,order[j+2],length);
  if(!(w>1e-4))continue;
  // Lead hip transport more than knee extension. Moving both by the
  // same time straightens the knee too soon on the return step.
  const hip=forecast(path,order,from+10*w),knee=forecast(path,order,from+5*w);
  const limb=f=>{
   const a=i?f.r:f.l,b=f.marker(order[j+1]),c=f.marker(order[j+2]);
   return [...sub(b,a),...sub(c,b)]
  };
  packet[0]|=1024<<i;
  packet.push(smooth(4*w),...sub(hip.l,hip.r),...sub(hip.marker(order[0]),hip.mid),
   ...limb(hip),...limb(knee))
 }
}
module.exports={swing,landing};
