 // Per-step PBD contact corrections, not calibrated force-plate measurements.
 function beginFooting(g,carry){
  const on=drive.predictSteps&&drive.enabled&&!carry&&!pose.fixed.size&&!action.clip&&g>0;
  if(!on&&!drive.footing)return;
  if(!!drive.footing!==!!on&&drive.plan?.landing){drive.plan=null;drive.time=0}
  for(const q of soles){
   q.traction=on?clamp(drive.floorGrip??.82,0,2):null;
   q.depthSum=0
  }
  if(!on){drive.footing=null;return}
  if(!drive.footing)drive.footing={loads:[0,0,0,0],velocity:[0,0,0],ready:false};
 }
 function readFooting(dt){
  const state=drive.footing;
  state.loads=soles.map(q=>q.inv&&q.p[1]<=q.floor+.002?q.depthSum/(dt*dt*q.inv):0);
  state.slip=soles.map((q,i)=>state.loads[i]>0?Math.hypot(q.p[0]-q.old[0],q.p[2]-q.old[2])/dt:0);
  state.left=state.loads[0]+state.loads[2];state.right=state.loads[1]+state.loads[3];
  if(!state.left&&!state.right){state.capture=null;state.outside=false;state.count=0;state.gap=[0,0,0]}
  state.ready=true
 }
 // Nearest point on the convex hull of up to four loaded ankle/toe nodes.
 // A point inside a nondegenerate triangle needs no correction.
 function supportGap(points,x,z){
  let gap=[x-points[0][0],0,z-points[0][2]];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
   const a=points[i],b=points[j],dx=b[0]-a[0],dz=b[2]-a[2],px=x-a[0],pz=z-a[2];
   const t=clamp((dx*px+dz*pz)/(dx*dx+dz*dz||1),0,1);
   const v=[px-t*dx,0,pz-t*dz];
   if(dot(v,v)<dot(gap,gap))gap=v;
   for(let k=j+1;k<points.length;k++){
    const ex=points[k][0]-a[0],ez=points[k][2]-a[2],det=dx*ez-dz*ex;
    if(Math.abs(det)<1e-9)continue;
    const u=(px*ez-pz*ex)/det,w=(dx*pz-dz*px)/det;
    if(u>=0&&w>=0&&u+w<=1)return [0,0,0]
   }
  }
  return gap
 }
 function predictFooting(dt,g,h){
  const state=drive.footing;
  let total=0,p=[0,0,0],v=[0,0,0];
  for(const q of body)if(q.inv){
   const m=1/q.inv;total+=m;
   for(let i=0;i<3;i++){p[i]+=q.p[i]*m;v[i]+=(q.p[i]-q.old[i])*m}
  }
  p=mul(p,1/total);
  state.velocity=mix(state.velocity,mul(v,1/(total*dt)),1-Math.exp(-dt*22));
  const points=[];
  let groundY=0,load=0;
  for(let i=0;i<4;i++){
   const q=soles[i],weight=state.loads[i];
   if(weight<=0||q.p[1]>q.floor+.003)continue;
   points.push(q.p);groundY+=(q.floor-q.radius)*weight;load+=weight
  }
  state.count=points.length;state.center=p;
  if(!load){state.strain=0;state.capture=null;state.outside=false;state.gap=[0,0,0];return}
  const y=groundY/load,tau=Math.sqrt(clamp(p[1]-y,.25*h,1.6*h)/g);
  const cp=add(p,mul(state.velocity,tau));cp[1]=y;
  state.capture=cp;
  // Extrapolate the previous measured hand force for at most 210 ms.
  const f=drive.armSample?.force;
  const forecast=f?add(cp,mul(f,tau*.21/total)):cp;
  const gap=supportGap(points,forecast[0],forecast[2]),distance=len(gap);
  const pad=.065*h;
  state.gap=mul(gap,Math.max(0,1-pad/(distance||1e-9)));
  // A loaded stance can suppress drift without relieving sustained wrist load.
  // Ease the entry threshold only for a persistent horizontal pull.
  const demand=drive.legTrial&&f?clamp((Math.hypot(f[0],f[2])-60)/25,0,1):0;
  state.strain=clamp((state.strain||0)+dt*(demand>.5?1:-2),0,.25);
  const entry=.085-.022*demand*state.strain/.25;
  state.outside=distance>pad+(state.outside?.035:entry)*h;
  state.traction=clamp(soles[0].traction/.82,0,1)
 }
 function limitLanding(plan,h){
  const foot=plan.left?L:R;
  const span=limits.find(l=>l.isLeg&&l.c===foot.f);
  const fast=plan.fast||0;
  const reach=Math.min((.58+.22*fast)*h,(.65+.22*fast)*(span.l1+span.l2));
  plan.delta=mul(plan.delta,Math.min(1,reach/(len(plan.delta)||1)));
  plan.landing=add(foot.f.p,plan.delta);
  drive.footing.target=plan.landing.slice()
 }
