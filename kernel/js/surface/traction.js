 // A marked triangle keeps its own interaction even at a skin/garment seam.
 function clothRole(hit){
  const cfg=regions[mats.indexOf(hit.m)];
  if(hit.m.expressionLayer)return 'auto';
  if(!cfg){
   if(!isCloth(hit.m)||!settings.cloth)return 'auto';
   const center=blend(hit,rest);
   return rig.limits.some(l=>!l.isLeg&&len(sub(center,l.c.r))<.145)?'grab':'auto'
  }
  const votes=[0,0,0,0,0,0];
  for(let k=0;k<3;k++)votes[clothMark(cfg,hit.ids[k])]+=hit.w[k];
  return roles[votes.indexOf(Math.max(...votes))]
 }
 function clothGrip(hit){
  const role=clothRole(hit);
  if(role==='auto')return null;
  if(role==='free')return panelGrip(hit);
  if(role!=='grab')return {blocked:true};
  const mi=mats.indexOf(hit.m),cfg=regions[mi]||{},center=blend(hit,rest);
  const weights=new Map();
  // Traverse only connected fabric. The pressure patch spans underlying
  // layers too, which would pull the skin along before the cuff is taut.
  let count=0;visit++;
  for(const id of hit.ids){stamp[id]=visit;queue[count++]=id}
  for(let j=0;j<count;j++){
   const id=queue[j],cell=owner[id];
   if(material[id]!==mi||cell<0||marks[id]===1)continue;
   const d=len(sub(rest(id),center));
   if(j>=3&&d>.16)continue;
   const w=j<3?1:Math.exp(-(Math.max(0,d-.022)**2)/.0064);
   if(w>(weights.get(cell)||0))weights.set(cell,w);
   for(let e=heads[id];e>=0;e=links[e]){
    const i=to[e];if(stamp[i]===visit)continue;
    stamp[i]=visit;queue[count++]=i
   }
  }
  if(!weights.size)return {blocked:true};
  // Use the rest pose so crossed hands cannot swap a sleeve's support.
  const s=support(hit);
  let a=s.weights.reduce((best,p)=>p[1]>best[1]?p:best)[0],nearest=.145;
  for(const arm of rig.limits)if(!arm.isLeg){
   const d=len(sub(center,arm.c.r));
   if(d<nearest){nearest=d;a=arm.c}
  }
  const slack=Number.isFinite(cfg.slack)?clamp(cfg.slack,8,80):52;
  const cloth={hit,cells:[...weights].map(([id,w])=>[id,w,nodes[id].d.slice()]),slack:slack*.001,extension:0,taut:false,load:0,lead:{a}};
  return {a,cloth,start:a.p.slice(),target:a.p.slice(),hitDepth:hit.d}
 }
 function pullCloth(drag,dt,live){
  const {a,cloth:c}=drag;
  const delta=sub(drag.target,a.p),distance=len(delta),axis=mul(delta,1/(distance||1));
  const slack=Math.min(c.slack,.10*settings.cloth);
  const stretch=Math.min(slack,distance);
  c.extension=stretch;
  // A local positional grip survives neighbour relaxation. Retain the
  // original drape so pressing without moving cannot lift a hanging cuff.
  const response=1-Math.exp(-dt*94);
  if(settings.cloth)for(const [id,w,initial] of c.cells){
   const n=nodes[id],d=n.d;
   const weight=w*response;
   for(let k=0;k<3;k++){
    d[k]+=(initial[k]+axis[k]*stretch*w-d[k])*weight;
    n.v[k]*=1-weight
   }
   confineCloth(n,Math.max(.04*settings.cloth,slack+.012),live)
  }
  // Take up slack before engaging the wrist. Hysteresis keeps a stationary
  // grip near the threshold from restarting the gait filter each step.
  const excess=distance-slack;
  if(excess>.0005)c.load=Math.min(1,c.load+dt*16);
  else if(excess<-.002||distance<.0005)c.load=0;
  c.taut=c.load>=1;
  if(!c.taut)return;
  const travel=Math.max(0,excess);
  const gain=travel/(travel+.012);
  c.lead.target=add(a.p,mul(axis,travel*gain))
 }
