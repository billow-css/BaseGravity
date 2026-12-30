 function advance(dt,live){
  for(const shape of morphs)shape.step(dt);
  if(hook)solveContact(hook,true,dt,live);
  if(second)solveContact(second,true,dt,live);
  for(const c of trail){
   const pressing=c.remaining>0;
   if(pressing)c.remaining-=dt;
   solveContact(c,pressing,dt,false)
  }
  trail=trail.filter(c=>c.x>.00002||len(c.tangent)>.0002);
  clothStep(dt,live);tick++
 }
 let projectedTick=0,outputVersion=0,lastCloth,lastStiffness,lastLive;
 function needsDisplay(live){
  return lastCloth!==settings.cloth||lastStiffness!==settings.stiffness||lastLive!==live||
   contactLayers.some((layer,i)=>activeLayers[i]!== (mats[i].hidden?0:layer))
 }
 function display(live){
  outputVersion++;lastCloth=settings.cloth;lastStiffness=settings.stiffness;lastLive=live;
  out.fill(0);clothDraw();
  let headTotal=hook?.s.head?hook.x:0,layerTotal=hook?.s.layer?hook.x:0;
  if(second?.s.head)headTotal+=second.x;
  if(second?.s.layer)layerTotal+=second.x;
  for(const c of trail)if(c.s.head)headTotal+=c.x;
  for(const c of trail)if(c.s.layer)layerTotal+=c.x;
  for(const c of trail)paint(c,c.s.layer?layerTotal:headTotal);
  if(hook)paint(hook,hook.s.layer?layerTotal:headTotal);
  if(second)paint(second,second.s.layer?layerTotal:headTotal);
  for(const shape of morphs)shape.draw();
  if(live&&rig.drive?.enabled&&rig.extensions?.sideFace)drawSideFace(rig.extensions.sideFace);
  else if(live&&rig.extensions?.nerveFace?.active&&!preset&&!hook&&!second&&
   !trail.some(c=>c.s.head)&&!morphs.some(m=>m.x||m.target))rig.extensions.nerveFace.draw();
  else if(live&&rig.drive?.enabled&&rig.drive.phase==='stand'&&!preset&&!hook&&
     !expressions.some(m=>m.x>.001||m.target)){
   const phase=(rig.drive.idle||0)%4.35;
   if(phase>3.65&&phase<3.88)for(const eye of idleEyes){
    eye.x=Math.sin((phase-3.65)*Math.PI/.23)**2;eye.draw()
   }
  }
  if(live&&fur.length)compressFur();
  preset?.draw();
  const retain=settings.cloth&&projectedTick!==tick;
  projectedTick=tick;
  if(retain&&kernel?.captureCloth)kernel.captureCloth(out);
  else if(retain)for(const id of clothIds){const i=4*id,j=3*id;layerDelta[j]=out[i];layerDelta[j+1]=out[i+1];layerDelta[j+2]=out[i+2]}
  separateLayers();
  if(live&&settings.cloth&&looseIds.length){
   const moved=guardGarments();
   if(guardPanels()||moved)separateLayers(true)
  }
  if(retain)retainClothProjection();
  residual=0;
  if(live&&kernel){residual=kernel.floor(base,out,rig.ball?.115:.042);return}
  if(live)for(let i=0;i<nv;i++){
   const j=i*4,y=base[i*3+1]+out[j+1];
   // Avoid flattening overlapping layers into exactly the same plane.
   const margin=.012;
   const depth=(headMask[i]||layerMask[i])&&y<margin?margin*margin/(2*margin-y)-y:-y;
   if(depth>0){
    // The cover compresses first. Enforce the hard plane for any
    // residual contact left by coarse sampling, also in the picking mesh.
    const cover=rig.ball?.115:.042;
    residual=Math.max(residual,depth-cover);
    out[j+1]+=depth;
    out[j+3]=Math.max(out[j+3],Math.min(depth,cover))
   }
  }
 }
 // Average the local change of orientation, not the normals themselves.
 // This preserves authored normals across UV splits and intentional creases.
 function contactBends(dst){
  if(kernel)return kernel.bends(base,out,dst);
  let first=nv,last=-1;
  for(let i=0;i<nv;i++){
   const j=i*4;
   if(out[j+3]<=.00001)continue;
   first=Math.min(first,i);last=i;
   let x=0,y=0,z=0,X=0,Y=0,Z=0;
   for(let e=heads[i];e>=0;e=links[e]){
    // Each triangle contributes three forward/reverse edge pairs.
    if(e&1)continue;
    const b=to[e],c=to[e%6===4?e-4:e+2];
    let u=base[b*3]-base[i*3],v=base[b*3+1]-base[i*3+1],w=base[b*3+2]-base[i*3+2];
    let a=base[c*3]-base[i*3],d=base[c*3+1]-base[i*3+1],h=base[c*3+2]-base[i*3+2];
    x+=v*h-w*d;y+=w*a-u*h;z+=u*d-v*a;
    u+=out[b*4]-out[j];v+=out[b*4+1]-out[j+1];w+=out[b*4+2]-out[j+2];
    a+=out[c*4]-out[j];d+=out[c*4+1]-out[j+1];h+=out[c*4+2]-out[j+2];
    X+=v*h-w*d;Y+=w*a-u*h;Z+=u*d-v*a
   }
   const k=127/Math.max(1e-18,Math.sqrt((x*x+y*y+z*z)*(X*X+Y*Y+Z*Z)));
   dst[j]=Math.round((y*Z-z*Y)*k);dst[j+1]=Math.round((z*X-x*Z)*k);dst[j+2]=Math.round((x*Y-y*X)*k);
   dst[j+3]=Math.round((x*X+y*Y+z*Z)*k)
  }
  return last<0?null:[4*first,4*(last-first+1)]
 }
 function reset(){
  for(const channel of localChannels)channel.requests.clear();
  for(const channel of lipChannels)channel.requests.clear();
  for(const shape of morphs)shape.target=shape.v=shape.x=0;
  if(kernel){
   kernel.cloth.fill(0);kernel.targets.fill(0);
   for(let i=0;i<nodes.length;i++)kernel.cloth[9*i]=NaN
  }else for(const n of nodes){n.p=null;n.v=[0,0,0];n.d=[0,0,0];n.target=[0,0,0]}
  projectedTick=tick;hook=second=null;trail=[];sync();display(false)
 }
 reset();
 // Only released contacts can migrate. Their patches retain material indices,
 // never references to a live finger, grip or solver node.
 function captureDynamics(){
  const cloth=kernel?kernel.cloth.slice():new Float64Array(nodes.length*9);
  if(!kernel)nodes.forEach((n,i)=>{
   const j=i*9;
   if(n.p)cloth.set(n.p,j);else cloth[j]=NaN;
   cloth.set(n.v,j+3);cloth.set(n.d,j+6)
  });
  return {cloth,tick,shapes:morphs.map(m=>[m.x,m.v,m.target]),
   trail:trail.map(({hit,s,x,v,n,tangent,patch,creep,frame,sigma})=>({
    hit:{ids:hit.ids,w:hit.w,dir:hit.dir,m:mats.indexOf(hit.m)},sigma,s:{layer:s.layer,head:s.head,joint:s.joint},
    x,v,n,tangent,patch,creep,frame
   }))}
 }
 function applyDynamics(state){
  const {cloth,shapes}=state;
  projectedTick=tick=state.tick;
  if(kernel)kernel.cloth.set(cloth);else nodes.forEach((n,i)=>{
   const j=i*9;
   if(Number.isNaN(cloth[j]))n.p=null;
   else n.p??=[0,0,0];
   for(let k=0;k<3;k++){
    if(n.p)n.p[k]=cloth[j+k];
    n.v[k]=cloth[j+3+k];n.d[k]=cloth[j+6+k]
   }
  });
  shapes.forEach((v,i)=>{const m=morphs[i];[m.x,m.v,m.target]=v});
  trail=state.trail.map(c=>({...c,hit:{...c.hit,m:mats[c.hit.m]}}))
 }
 function acceptFrame(result){
  applyDynamics(result.dynamics);
  pose=rig.skin();poseVersion++;outputVersion++;
  base.set(result.base);out.set(result.out);residual=result.residual;
  lastLive=true;lastCloth=settings.cloth;lastStiffness=settings.stiffness
 }
