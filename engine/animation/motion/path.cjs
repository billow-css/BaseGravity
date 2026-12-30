'use strict';
const {add,sub,mul,norm,rotate}=require('./geometry.cjs');
const {arc}=require('./sweep.cjs');
const {joint}=require('./clavicle.cjs');
const {mix,clamp}=require('./relations.cjs');
const up=[0,1,0];
function topology(body){
 const {meta,arms,collars}=body;
 const chain=meta.limbs.map(l=>l.ids.slice()),pivots=[];
 for(const [i,[s]] of arms.entries()){
  if(!collars[i])continue;
  chain.find(c=>c[0]===s).unshift(meta.nodes.length+pivots.length);
  pivots.push({s,bind:collars[i]})
 }
 const upper=new Set(meta.upper);
 const pairs=meta.pairs.flatMap(([a,b],id)=>{
  const A=meta.capsules[a],B=meta.capsules[b];
  return [A.a,A.b,B.a,B.b].some(k=>upper.has(k))?[{id,A,B}]:[]
 });
 return {chain,pivots,pairs,size:meta.nodes.length+pivots.length}
}
function extend(frame,top){
 const p=frame.points,ref=frame.chestRef??p;
 return p.concat(top.pivots.map(({s,bind})=>joint(ref,s,bind).origin))
}
function blend(a,b,t,chain){
 if(t<=0)return a;
 if(t>=1)return b;
 const curve=arc(a,b,chain);
 if(!curve)throw Error('相邻骨段反向，无法确定插值弧');
 return curve.at(t)
}
function pack(rows){
 const stride=rows[0].length*3,data=new Float64Array(stride*rows.length);
 rows.forEach((p,i)=>p.forEach((v,k)=>data.set(v,stride*i+3*k)));
 return data
}
function knot(data,i,size){
 let k=i*size*3;
 return Array.from({length:size},()=>[data[k++],data[k++],data[k++]])
}
function cycle(layout,frames,rows,dt){
 const pair=layout.lower,hip=p=>mix(p[pair[0]],p[pair[1]],.5);
 const first=rows[0],last=rows.at(-1),a=hip(first),b=hip(last);
 const yaw=frames.at(-1).heading-frames[0].heading;
 const translation=sub(b,rotate(a,up,yaw));translation[1]=0;
 const transform=v=>add(rotate(v,up,yaw),translation);
 let gap=0,speed=0;
 for(let j=0;j<first.length;j++){
  gap=Math.max(gap,norm(sub(transform(first[j]),last[j])));
  const v=rotate(sub(rows[1][j],first[j]),up,yaw);
  speed=Math.max(speed,norm(sub(v,sub(last[j],rows.at(-2)[j])))/dt)
 }
 const contact=p=>layout.meta.limbs.filter(l=>l.isLeg).map(l=>
  Math.min(...l.ids.slice(2).map(i=>p[i][1]))<.105).join();
 const feet=contact(first)===contact(last);
 return {yaw,translation,gap,speed,feet,compatible:gap<.005&&speed<.45&&feet}
}
function transform(loop,n){
 let offset=[0,0,0],theta=0,step=loop.translation,angle=loop.yaw;
 for(let i=n;i>0;i=Math.floor(i/2)){
  if(i%2){offset=add(rotate(offset,up,angle),step);theta+=angle}
  step=add(rotate(step,up,angle),step);angle*=2
 }
 return {theta,offset}
}
function poseAt(track,layer,time,cycles=0){
 const {size,chain,dt,count,loop}=track;
 const k=clamp(time/dt,0,count-1),i=Math.floor(k),data=track[layer];
 let p=knot(data,i,size);
 if(k>i)p=blend(p,knot(data,i+1,size),k-i,chain);
 const {theta,offset}=transform(loop,loop.compatible?cycles:0);
 if(theta||cycles&&loop.compatible)p=p.map(v=>add(rotate(v,up,theta),offset));
 return {points:p,theta,offset}
}
function advance(duration,time,cycles,delta,loop){
 const t=time+delta;
 if(t<duration)return {time:t,cycles,playing:true};
 if(!loop)return {time:duration,cycles,playing:false};
 return {time:t%duration,cycles:cycles+Math.floor(t/duration),playing:true}
}
module.exports={topology,extend,blend,pack,knot,cycle,poseAt,advance,up};
