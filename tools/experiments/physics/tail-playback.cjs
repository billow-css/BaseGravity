'use strict';
const {add,sub,mul,len,check}=require('./assets.cjs');
const mix=(a,b,t)=>add(a,mul(sub(b,a),t));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function project(p,a,b,r){
 const d=sub(b,a),x=sub(p,a);
 const t=Math.max(0,Math.min(1,dot(d,x)/Math.max(1e-10,dot(d,d))));
 const dx=sub(x,mul(d,t)),l=len(dx);
 return l<r?add(p,l>1e-9?mul(dx,r/l):[r,0,0]):p;
}
// One-way follower. Only the base is parented; never overwrite body poses.
function drape(r,g,frames,track){
 const chains=r.chains.filter(c=>r.tails.includes(c.nodes[0])&&c.nodes.length>1);
 if(!chains.length)return;
 const h=1/120;
 let stretch=0,tipHeight=0,tipTravel=0;
 for(const {nodes} of chains){
  const ids=nodes.map(q=>g.nodes.indexOf(q));
  check(ids.every(i=>i>=0),'unbound tail node');
  const rest=nodes.map((q,i)=>i?len(sub(q.r,nodes[i-1].r)):0);
  const p=ids.map(i=>frames[0][i]),v=p.map(()=>[0,0,0]);
  const radius=nodes.map((q,i)=>Math.min(q.radius,.05*i));
  const w=nodes.map((q,i)=>i?1/Math.max(.12,q.mass):0);
  const chord=nodes.map((q,i)=>i>1?len(sub(q.r,nodes[i-2].r)):0);
  let prior=p.slice(),oldBody=track[0].p;
  for(const [f,frame] of frames.entries()){
   const reference=ids.map(i=>frame[i]),body=track[f].p;
   for(let substep=1;substep<=4;substep++){
    const t=substep/4,prev=p.slice();
    const b=body.map((x,i)=>mix(oldBody[i],x,t));
    p[0]=mix(prior[0],reference[0],t);
    for(let i=1;i<p.length;i++){
     // Dampen relative to the moving rest curve, without extra weight.
     const omega=4.6,drag=2*omega;
     const rate=mul(sub(reference[i],prior[i]),1/(4*h));
     const delta=sub(mix(prior[i],reference[i],t),p[i]);
     v[i]=mul(add(v[i],add(mul(rate,h*drag),mul(delta,h*omega*omega))),
      1/(1+h*drag+h*h*omega*omega));
     p[i]=add(p[i],mul(v[i],h));
    }
    // Match authored chord lengths, including curled tips.
    for(let k=0;k<16;k++){
     for(let i=1;i<p.length;i++){
      if(i>1){
       const d=sub(p[i],p[i-2]),l=len(d);
       const bend=mul(d,(chord[i]-l)*.06/Math.max(l,1e-8));
       p[i]=add(p[i],bend);
       if(i>2)p[i-2]=sub(p[i-2],bend);
      }
      if(i>1&&k%3===0){
       for(const [a,c,rad] of [[0,20,.098],[20,1,.125],[4,5,.08],[12,13,.08],[5,6,.055],[13,14,.055]])
        p[i]=project(p[i],b[a],b[c],rad+radius[i]*Math.min(1,(i-1)*.55));
      }
     }
     for(let n=1;n<p.length;n++){
      const i=k%2?n:p.length-n;
      const d=sub(p[i],p[i-1]),l=len(d);
      const delta=mul(d,(l-rest[i])/Math.max(1e-9,l)/(w[i]+w[i-1]));
      p[i]=sub(p[i],mul(delta,w[i]));
      if(i>1)p[i-1]=add(p[i-1],mul(delta,w[i-1]));
     }
     for(let i=1;i<p.length;i++)if(p[i][1]<radius[i])p[i]=[p[i][0],radius[i],p[i][2]];
    }
    for(let i=1;i<p.length;i++){
     v[i]=mul(sub(p[i],prev[i]),1/h);
     if(p[i][1]<=radius[i]+.0002)v[i]=mul(v[i],.65);
    }
   }
   tipTravel=Math.max(tipTravel,len(sub(p.at(-1),frame[ids.at(-1)])));
   tipHeight=Math.max(tipHeight,f===frames.length-1?p.at(-1)[1]:0);
   for(let i=1;i<p.length;i++){
    stretch=Math.max(stretch,Math.abs(len(sub(p[i],p[i-1]))-rest[i]));
    frame[ids[i]]=p[i];
   }
   prior=reference;oldBody=body;
  }
 }
 check([stretch,tipHeight,tipTravel].every(Number.isFinite),'invalid tail motion');
 return {stretch,tipHeight,tipTravel};
}
module.exports={drape};
