'use strict';
// Predict directions, never a world-space head position. Averages in the
// same time window cancel stage translation and retain both socket axes.
function upperFrame(packet,path,order,from,weight){
 if((packet[0]&112)!==112||!weight||path.dt!==1/120)return;
 const {points,stride,count}=path;
 function window(start,end){
  const mean=j=>{
   const out=[0,0,0],base=3*order[j];
   for(let i=start;i<=end;i++){
    const k=base+Math.min(count-1,from+i)*stride;
    for(let d=0;d<3;d++)out[d]+=points[k+d]
   }
   return out.map(x=>x/(end-start+1))
  };
  const waist=mean(0),neck=mean(1),head=mean(2),l=mean(7),r=mean(15);
  const shoulder=mean(3),other=mean(11);
  return [l.map((x,i)=>x-r[i]),waist.map((x,i)=>x-(l[i]+r[i])*.5),
   shoulder.map((x,i)=>x-other[i]),neck.map((x,i)=>x-waist[i]),head.map((x,i)=>x-neck[i])]
 }
 // Around 83 ms for ordinary upper body lag, 217 ms to see a reversal
 // before a heavy head reaches the end of its pitch range.
 const near=window(0,20),far=window(24,28);
 for(const group of [near,far])for(const v of group)if(!(Math.hypot(...v)>.001))return;
 packet[0]|=4096;
 packet.push(weight,...near.flat(),...far.flat())
}
module.exports={upperFrame};
