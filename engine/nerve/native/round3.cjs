'use strict';
// Only the R3 actor opts into these paths. R2 and standalone Soma
// keep the original full-rate output and original WASM.
function engine(w,change){
 const {joints}=require('../../animation/motion/calibration.cjs');
 // Preserve moving peer semantics. Friction is relative to a static
 // environment only; a peer has an independent nonzero velocity.
 w=change(w,'for(const {a,b,t,n,target} of env(true)', 'for(const {a,b,t,n,target,rigid} of env(true)');
 w=change(w,'data.push(first,second,t,...n,gap);','data.push(first,second,rigid&&s.api.r3Read?-1-t:t,...n,gap);');
 w=change(w,'const s=fit(a),r=a.r,api=reactor();',`const s=fit(a),r=a.r,lab=r.extensions.lab;
  const api=lab?instantiate(lab.module):reactor();`);
 w=change(w,'  const count=s.size=api.create(input(api,s.data),...s.origin);',`  if(lab?.raised&&!fitPose)s.origin[0]=3;
  if(lab?.seated&&!fitPose)s.origin[0]=4;
  const count=s.size=api.create(input(api,s.data),...s.origin);`);
 w=change(w,'  s.api=api;',`  s.api=api;
  if(lab)lab.bind(api);`);
 w=change(w,'  const count=api.advance(...cmd,contact?input(api,contact):0);',`  if(api.r3Bar&&(drag||control||a?.clip)){
   api.r3Bar(0,0,0,0,0,0,0,0,0);api.r3Bar(1,0,0,0,0,0,0,0,0);
  }
  const count=api.advance(...cmd,contact?input(api,contact):0);`);
 w=change(w,'  const rotations=map.rotations(r,g,basis);',`  const rotations=map.rotations(r,g,basis);
  // Markers 11/19 are sole centres. The toe markers have a different
  // height from the model's authored toe, so they cannot define shoe pitch.
  if(s.api.r3Read){
   const lab=r.extensions.lab,gait=lab?.program.gait;
   const target=gait&&!gait.result?gait.runMix:0;
   s.soleMix=(s.soleMix||0)+clamp(target-(s.soleMix||0),-5*dt,5*dt);
   if(lab)lab.soles=s.soleMix?g.legs.map((l,i)=>{
    const k=4+i*8,up=sub(points[k+2],points[k+7]);
    return {leg:l,axes:frame(basis[6+2*i],up),depth:len(up),mix:s.soleMix}
   }):null;
  }`);
 // Pronation affects the hand and forearm roll bones only. The arm
 // endpoints, support forces and step phase remain the solver's output.
 w=change(w,'  if(dt)r.orientPalms(dt,true);',`  if(dt&&s.api.r3Read){
   const program=active&&r.extensions.lab?.program;
   const running=program?.gait?.keyWeight||0;
   const rolls=s.strideRoll??=[0,0];
   for(const [i,{tip,c,d}] of g.arms.entries()){
    const open=program?.clip?.open?.[i]||0;
    const held=program?.handLink?.palmWeight(program,i)||0;
    if(!tip.palm||(!running&&!open&&!held&&!rolls[i]))continue;
    const axis=unit(sub(d.p,c.p)),normal=applyR(tip.rotation,tip.palm);
    const target=open?[0,-1,0]:held?mul(program.handLink.line,i?-1:1):mul(basis[0],i?1:-1);
    const across=sub(target,mul(axis,dot(target,axis)));
    let angle=Math.atan2(dot(axis,cross(normal,across)),dot(normal,across));
    const prev=rolls[i];
    if(Math.abs(angle-prev)>Math.PI)angle-=Math.sign(angle)*2*Math.PI;
    const bound=held?(tip.rollBones.some(id=>id>=0)?${joints.foreRoll[1]}:${joints.plainRoll[1]}):1.42;
    const limit=held&&i?Math.min(bound,1.51):bound;
    const goal=(open||held||running)*clamp(angle,-limit,limit);
    const soft=i&&program?.api.hand?.role==='follow'&&!running&&!open;
    const rate=soft?4.5:12;
    const roll=rolls[i]=prev+clamp((goal-prev)*(soft?.16:1),-rate*dt,rate*dt);
    tip.motionRoll=(tip.motionRoll||0)+roll;
    tip.rotation=tip.rotation.map(v=>r.pose.rotate(v,axis,roll))
   }
  }
  if(dt)r.orientPalms(dt,true);`);
 // Project desk contacts after the normal finger servo and before skinning.
 w=change(w,'  s.old=r.body.map(q=>q.old);',`  if(dt&&active&&frameData===r.extensions.anchorMotion)
   r.extensions.lab?.program?.recital?.resolveDigits();
  s.old=r.body.map(q=>q.old);`);
 return w
}
function host(s,change){
 // Reuse the BG surface morph kernel. Authored presets and manual face input win.
 s=change(s,'const model=structuredClone(asset);\n  return this.#add(model,rig(model),options)',`const model=structuredClone(asset);
  const r=rig(model,!!asset.nerveScale);
  if(asset.nerveScale)r.scale=asset.nerveScale;
  return this.#add(model,r,options);`);
 s=change(s,'return {extensions,configureParts','return {segments,extensions,configureParts');
 s=change(s,'  for(const shape of morphs)shape.draw();',`  for(const shape of morphs)shape.draw();
  const face=rig.extensions?.lab?.program?.face;
  if(live&&face?.active&&!preset&&!hook&&!second&&!trail.some(c=>c.s.head)&&
    !morphs.some(m=>m.x||m.target))face.draw();`);
 // Match the skinned shoe to the native pad plane. Retarget only the
 // skin matrices, including the shin endpoint so there is no ankle seam.
 s=change(s,'  active.forEach((v,i)=>matrices.set(v?v.mat:base,i*16));',`  if(extensions.lab?.soles&&extensions.lab.live)for(const foot of extensions.lab.soles){
   const {leg:{b,c,parent,tip},axes:R,depth,mix:t}=foot;
   // Leave 4 mm for the normal floor compression pass. Reject large
   // offsets on partial meshes and rigs with props below the shoes.
   const offset=clamp(c.r[1]-y0-depth-.004,-.02,.05);
   const ankle=add(c.p,mul(R[1],offset));
   const bind=sub(c.r,b.r);
   const residual=sub(sub(ankle,b.p),applyR(parent.rotation,bind));
   const shin=parent.rotation.map((v,k)=>add(v,mul(residual,bind[k]/dot(bind,bind))));
   for(const [spec,m] of [[parent,row(shin,b.r,b.p)],[tip,row(R,c.r,ankle)]]){
    for(let j=0;j<16;j++)spec.mat[j]+=t*(m[j]-spec.mat[j])
   }
  }
  active.forEach((v,i)=>matrices.set(v?v.mat:base,i*16));`);
 // The private surface instance has fixed-size memory. Give the mesh
 // reader and picker the same typed arrays used by the WASM kernels.
 s=change(s,' const base=new Float32Array(3*nv),out=new Float32Array(4*nv);',
  ' let base=new Float32Array(3*nv),out=new Float32Array(4*nv);');
 s=change(s,' const pick=meshPicker(model,base,out,mask);','');
 s=change(s,'   cloth,targets,replaceLayers,','   base,out,cloth,targets,replaceLayers,');
 s=change(s,' if(kernel){covered.length=0;smooth.length=0}',` if(kernel){covered.length=0;smooth.length=0;base=kernel.base;out=kernel.out}
 const pick=meshPicker(model,base,out,mask);`);
 const start=s.indexOf('function createSurfaceKernel('),end=s.indexOf('function createBVHKernel(');
 if(start<0||end<start)throw Error('Surface boundary');
 const code=s.slice(start,end).replace(/(base|out|dst)\.set\((src|dst|out|base)\)/g,
  (_,to,from)=>'('+to+'==='+from+'||'+to+'.set('+from+'))');
 s=s.slice(0,start)+code+s.slice(end);
 // Compact the immutable garment adjacency once. The native strain
 // passes never visit lower vertex ids or non-sleeve neighbours of a
 // sleeve. Keep duplicate edges and order for Gauss-Seidel equivalence.
 s=change(s,'  const pages=Math.ceil((pins+(looseIds.length?nv:0))/65536);',`  const graph=Math.ceil((pins+(looseIds.length?nv:0))/4)*4;
  const adj=[],first=new Int32Array(looseIds.length?nv:0).fill(-1);
  for(const id of looseIds){
   const code=layout.guardCode[id];
   if(code!==5&&code<8)continue;
   const begin=adj.length;
   for(let e=heads[id];e>=0;e=links[e]){
    const other=to[e];
    if(other>id&&(code===5||layout.guardCode[other]>=8))adj.push(other)
   }
   if(adj.length>begin)first[id]=begin
  }
  const following=graph+first.byteLength,indices=following+adj.length*4;
  const pages=Math.ceil((indices+adj.length*4)/65536);`);
 s=change(s,'  ints.set(heads,head/4);',`  ints.set(first,graph/4);ints.set(adj,indices/4);
  for(let i=0;i<adj.length;i++)ints[following/4+i]=i+1;
  let end=adj.length;
  for(let i=looseIds.length-1;i>=0;i--){
   const from=first[looseIds[i]];
   if(from>=0){ints[following/4+end-1]=-1;end=from}
  }
  ints.set(heads,head/4);`);
 s=change(s,'sewn.length,head,link,dest,pins);','sewn.length,graph,following,indices,pins);');
 // Keep each body's solver, fabric integration, skin and floor projection at
 // 120 Hz. Reuse pre-floor offsets for one tick only in a separated pair or
 // explicit capsule pair. Never reuse them while applying mesh contacts.
 s=change(s,' function display(live){',` let previousOffsets;
 function display(live,stagger=0){
  if(stagger===2&&previousOffsets&&!needsDisplay(live)&&kernel){
   outputVersion++;out.set(previousOffsets);
   residual=kernel.floor(base,out,.042);return
  }
  if(!stagger)previousOffsets=null;`);
 s=change(s,'  if(retain)retainClothProjection();',`  if(retain)retainClothProjection();
  if(stagger){previousOffsets??=new Float32Array(out.length);previousOffsets.set(out)}`);
 s=change(s,'   for(const {r} of actors){\n    const s=r.surface;s.sync();s.floorContacts(fixedDelta);s.display(true)',`   const pair=actors.length===2&&actors.every(a=>a.r.extensions?.lab?.stagger&&
    a.native?.using(a.r)&&!a.drag&&!a.r.pose.fixed.size&&a.r.surface.settings.cloth&&
    (!a.peers.length||a.partner===a.peers[0]));
   for(const a of actors){
    const r=a.r,s=r.surface;s.sync();s.floorContacts(fixedDelta);
    s.display(true,pair?1+((this.#ticks+(a===actors[0]?0:1))%2):0)`);
 // Each face's material classification and bind-space guard are immutable.
 s=change(s,' const panelTravel=panelFaces.length?',` const panelKind=guards.map(c=>/腿$/.test(c.group)?1:2);
 const panelTravel=panelFaces.length?`);
 s=change(s,'   for(const {a,b,r,group} of guards){\n    if(arm&&a!==guards[arm-1].a)continue;\n    if(!(kind&(/腿$/.test(group)?1:2)))continue;\n    const p=a.p,q=b.p;',`   for(let gi=0;gi<guards.length;gi++){
    if(!(kind&panelKind[gi]))continue;
    const {a,b,r}=guards[gi];
    if(arm&&a!==guards[arm-1].a)continue;
    const p=a.p,q=b.p;`);
 return s
}
module.exports={engine,host};
