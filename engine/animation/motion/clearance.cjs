'use strict';
// A local distance gradient cannot choose a side after the palm has
// crossed the centre of a sphere. Search a whole path of shoulder
// rotations, then refine its contacts without filtering the source keys.
const {add,sub,dot,mul,cross,unit,norm,rotate,separation}=require('./geometry.cjs');
const {clamp}=require('./relations.cjs');
const {smoother}=require('./window.cjs');
const {probe}=require('./hand-shell.cjs');

const deep=.030,soft=.012,shoulder=.050;
// A proximal capsule overlaps its own shoulder socket during a reach.
// Permit local compression, bounded by the arm and trunk radii, without
// extending that allowance to the face, forearm, palm or finger shell.
function depthLimit(A,B,arms){
 if(A.group==='thorax')[A,B]=[B,A];
 if(B.group!=='thorax'||!arms.some(([s,e])=>A.a===s&&A.b===e))return deep;
 return Math.max(deep,Math.min(shoulder,.75*A.r,.55*B.r))
}
const zeros=()=>[0,0,0,0,0];
function cap(q){
 const a=Math.hypot(q[0],q[1],q[2]);
 if(a>1.16)for(let j=0;j<3;j++)q[j]*=1.16/a;
 q[3]=clamp(q[3],0,.68);
 q[4]=clamp(q[4],0,.42);
 return q
}
function hinge(a,b){
 const n=cross(b,a),r=norm(n);
 return r>1e-8?{axis:mul(n,1/r),angle:Math.atan2(r,dot(a,b))}:null
}
function prepare(p,ids){
 const [s,e,w,h]=ids,o=p[s],u=sub(p[e],o),v=sub(p[w],p[e]),z=sub(p[h],p[w]);
 const elbow=hinge(u,v),wrist=hinge(v,z);
 const points=p.slice();
 function pose(q){
  const angle=Math.hypot(q[0],q[1],q[2]);
  const axis=angle>1e-9?[q[0]/angle,q[1]/angle,q[2]/angle]:null;
  const swing=v=>axis?rotate(v,axis,angle):v;
  const extend=(joint,t,x)=>joint&&t>0?rotate(x,joint.axis,Math.min(joint.angle*.82,t)):x;
  const fold=v=>extend(elbow,q[3],v);
  points[e]=add(o,swing(u));
  points[w]=add(points[e],swing(fold(v)));
  points[h]=add(points[w],swing(fold(extend(wrist,q[4],z))));
  return points
 }
 return {ids,pose}
}
function obstacles(top,ids){
 const moves=ids.slice(1);
 const own=c=>moves.includes(c.a)||moves.includes(c.b);
 return top.pairs.flatMap(({A,B,id})=>{
  if(!own(A)&&!own(B))return [];
  if(!own(A)||(own(B)&&B.a===ids[2]))[A,B]=[B,A];
  const head=B.group==='head',self=own(B);
  const limit=depthLimit(A,B,[ids]);
  return [{A,B,id,head,self,limit,margin:head ? .012 : -soft,weight:head ? 2 : self ? .6 : 1}]
 })
}
function contact(p,pair){
 if(pair.probe)return pair.probe(p,pair.B);
 return near(p,pair)?separation(p,pair.A,pair.B):null
}
function near(p,{A,B,margin}){
 const a=p[A.a],b=p[A.b],c=p[B.a],d=p[B.b],r=A.r+B.r+margin;
 for(let j=0;j<3;j++)if(Math.max(a[j],b[j])+r<Math.min(c[j],d[j])||
  Math.max(c[j],d[j])+r<Math.min(a[j],b[j]))return false;
 return true
}
function cost(p,pairs){
 let sum=0,peak=0;
 for(const pair of pairs){
  const hit=contact(p,pair);
  if(!hit)continue;
  const gap=hit.gap;
  const err=Math.max(0,pair.margin-gap);
  sum+=pair.weight*err*err;peak=Math.max(peak,err)
 }
 return sum+peak*peak
}
function lattice(){
 const q=[zeros(),[0,0,0,.42,.2]];
 for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
  if(!x&&!y&&!z)continue;
  const dir=unit([x,y,z]);
  for(const a of [.32,.66,1.04])q.push([...mul(dir,a),0,0]);
  q.push([...mul(dir,.53),.49,.19])
 }
 return q
}
const samples=lattice();
function distance(a,b){
 let d=0;
 for(let j=0;j<5;j++)d+=(a[j]-b[j])**2;
 return d
}
const transitions=samples.map(a=>samples.map(b=>distance(a,b)));
// Dynamic programming chooses one route across a whole contact span.
// Penalize large changes superlinearly: otherwise two cheap endpoints
// on opposite sides of the head may interpolate through the face.
function seed(nodes,dt){
 const last=nodes.length-1,step=Math.max(1,Math.round(.033/dt)),path=[];
 let prev;
 for(let i=0;;i=Math.min(last,i+step)){
  const node=nodes[i],n=node.lock?1:samples.length;
  const score=new Float64Array(n),parent=new Uint8Array(n);
  const weight=prev?(.15/(dt*(i-prev.i)))**2:0;
  for(let j=0;j<n;j++){
   const q=samples[j];
   let best=0;
   if(prev){
    best=Infinity;
    const row=transitions[j];
    for(let k=0;k<prev.score.length;k++){
     const c=prev.score[k]+weight*row[k]+1200*Math.max(0,row[k]-.21)**2;
     if(c<best){best=c;parent[j]=k}
    }
   }
   score[j]=best+transitions[0][j]+1050*cost(node.pose(q),node.pairs)
  }
  path.push(prev={i,score,parent});
  if(i===last)break
 }
 const q=nodes.map(zeros);
 let j=prev.score.indexOf(Math.min(...prev.score));
 for(let k=path.length-1;k>=0;k--){
  const {i,parent}=path[k],l=path[k-1]?.i??0;
  const a=samples[parent[j]],b=samples[j];
  for(let h=i;h>=l;h--){
   const t=i===l?1:(h-l)/(i-l);
   q[h]=a.map((v,d)=>v+(b[d]-v)*t)
  }
  j=parent[j]
 }
 return q
}
// Linearize the closest points under a rigid shoulder swing and two
// one-sided extensions. Their parent joints carry the entire distal chain.
function improve(node,q,pairs){
 const p=node.pose(q),[s,e,w,h]=node.ids;
 const u=sub(p[e],p[s]),v=sub(p[w],p[e]),z=sub(p[h],p[w]);
 const elbow=hinge(u,v),wrist=hinge(v,z);
 const d=zeros();
 for(const pair of pairs){
  const {A}=pair,hit=contact(p,pair);
  if(!hit||hit.gap>=pair.margin||!hit.normal)continue;
  const n=hit.normal,r=pair.self?[0,0,0]:cross(sub(hit.x,p[s]),n);
  const a=elbow&&A.a!==s?dot(elbow.axis,cross(sub(hit.x,p[e]),n)):0;
  const b=wrist&&A.a===w?dot(wrist.axis,cross(sub(hit.x,p[w]),n)):0;
  const J=[...r,a,b];
  let delta=pair.margin-hit.gap;
  for(let j=0;j<5;j++)delta-=J[j]*d[j];
  if(delta<=0)continue;
  for(let j=3;j<5;j++)if(q[j]+d[j]<=0&&J[j]<0)J[j]=0;
  const size=Math.min(2,delta/(dot(J,J)+.002));
  for(let j=0;j<5;j++)d[j]+=size*J[j]
 }
 return q.map((x,j)=>x*.985+clamp(d[j],-.14,.14))
}
function refine(nodes,dt){
 let smooth=smoother(nodes.length,dt);
 const filter=q=>{
  for(let j=0;j<5;j++){
   const col=smooth(q.map(v=>v[j]));
   for(let i=0;i<nodes.length;i++)q[i][j]=nodes[i].lock?0:col[i]
  }
  return q.map(cap)
 };
 let q=filter(seed(nodes,dt));
 for(let pass=0;pass<20;pass++){
  // Gradually narrow the time support to repair short residual hits.
  if(pass===16)smooth=smoother(nodes.length,dt*4);
  if(pass===10)smooth=smoother(nodes.length,dt*2.4);
  const next=nodes.map((node,k)=>node.lock?zeros():improve(node,q[k],node.pairs));
  q=filter(next)
 }
 return q
}
function route(body,rows,top,dt,frames=[],protectedKnots=[],progress=()=>{}){
 const result=rows.map(p=>p.slice());
 for(const [side,ids] of body.arms.entries()){
  const base=obstacles(top,ids);
  const pairs=frames.map(frame=>{
   const shell=probe(frame,side,ids);
   if(!shell)return base;
   return base.concat([body.chest,body.head].map(B=>({
    A:body.palms[side],B,probe:shell,margin:B===body.head ? .001 : -.016,weight:B===body.head?1.6:.45
   })))
  });
  const spans=[],pad=Math.ceil(.25/dt),last=rows.length-1;
  for(let i=0;i<=last;i++){
   if(protectedKnots[i]||frames[i]?.busy?.[side])continue;
   // Keep a steady neighbourhood for an actual detour. Compression alone
   // may connect adjacent samples, but never starts an arm correction.
   let compressed=false,required=false;
   for(const pair of pairs[i]||base){
    const hit=contact(result[i],pair);
    if(!hit||hit.gap>=-deep)continue;
    compressed=true;
    if(hit.gap< -(pair.limit??deep)){required=true;break}
   }
   if(!compressed)continue;
   const lo=Math.max(0,i-pad),hi=Math.min(last,i+pad),prev=spans.at(-1);
   if(prev&&prev.hi>=lo){prev.hi=hi;prev.required||=required}
   else spans.push({lo,hi,required})
  }
  for(const {lo,hi,required} of spans){
   if(!required)continue;
   const nodes=result.slice(lo,hi+1).map((p,k)=>({
    ...prepare(p,ids),pairs:pairs[lo+k]||base,
    lock:protectedKnots[k+lo]||frames[k+lo]?.busy?.[side]||(!k&&lo>0)||(k+lo===hi&&hi<last)
   }));
   const q=refine(nodes,dt);
   for(const [i,node] of nodes.entries()){
    if(node.lock||!q[i].some(x=>Math.abs(x)>1e-7))continue;
    const p=node.pose(q[i]);
    for(const k of ids.slice(1))result[lo+i][k]=p[k]
   }
   progress((side+(hi+1)/rows.length)/2)
  }
 }
 return result
}
module.exports={route,deep,soft,shoulder,depthLimit};
