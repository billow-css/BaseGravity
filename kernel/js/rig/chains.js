 // Build secondary motion from actual weighted PMX chains, never from
 // control bones. Anchor each first particle in the parent bone's frame.
 const kinds=[
  ['尾巴',/^(tail([_. ]?0*1|_0_1)?|尻尾[０１01]?)$/i,.04],
  ['耳朵',/^(?:(?:j|sec|bone|bip)[_. -]+)*(?:(?:左|右|left|right|[lr])[_. -]*)?(?:ears?|耳朵?|獣耳|猫耳|犬耳|うさ耳)(?:[_. -]*(?:left|right|[lr左右]|0*1|0+|１|０|root|base))*$/i,.026],
  ['翅膀',/^(左|右|[lr][_. -]?)?(wings?|翼)[_. -]?[01１０]?$/i,.058],
  ['衣带',/^(?:(左|右)?(jacketlace|band)[_. -]?[01]?|beltstrap1|[lr]_band2_1)$/i,.009],
  ['围巾',/^(scarf|マフラー)[_. -]?[01１０]?$/i,.023],
  ['兜帽',/^(hood|フード)$/i,.022]
 ];
 const used=new Set();
 // One conserved mass budget per strand, lumped onto its dynamic samples.
 // The kinematic root is massless; its share of the first segment is moved
 // to the first free sample so the attachment does not discard mass.
 function assignMass(chain){
  const mass=chain.nodes.map(()=>0),density=150;
  for(let i=1;i<chain.nodes.length;i++){
   const a=chain.nodes[i-1],b=chain.nodes[i],radius=(a.radius+b.radius)*.5;
   const segment=density*Math.PI*radius*radius*b.l;
   mass[i-1]+=segment*.5;mass[i]+=segment*.5
  }
  if(mass.length>1){mass[1]+=mass[0];mass[0]=0}
  chain.nodes.forEach((node,i)=>{node.mass=mass[i];node.inv=i===0||mass[i]<=0?0:1/mass[i]})
 }
 // Explicit auxiliary bindings take priority over automatic name matching.
 for(const entry of model.manualParts||[]){
  const {ids,kind,anchor}=entry;
  let base=anchor==='头部'?cranium:anchor==='骨盆'?lowerBind:anchor==='胸部'?upperBind:null;
  if(!base){
   let parent=bones[ids[0]].parent;
   for(let k=0;k<64&&bones[parent];k++){
    if(bindings.has(parent)&&!bindings.get(parent).soft){base=bindings.get(parent);break}
    parent=bones[parent].parent
   }
  }
  if(!base)base=upperBind;
  for(const id of ids){
   if(!bones[id]||bindings.has(id)||used.has(id))throw Error('已有关节绑定，无法覆盖该骨骼');
   used.add(id)
  }
  if(kind==='刚性跟随'){
   for(const id of ids)bindings.set(id,base);
   continue
  }
  if(chains.length>=24)throw Error('物理链数量超过上限');
  const chain={kind,ids,base,nodes:[],bones:[]};
  const radius=kind==='软体'?.026:.014;
  chain.nodes.push(point(pos(ids[0]),radius,0,kind+'根'));
  for(let j=0;j<ids.length;j++){
   const id=ids[j],start=pos(id);
   let delta;
   if(j+1<ids.length)delta=sub(pos(ids[j+1]),start);
   else{
    const parent=bones[id].parent;
    const dir=bones[parent]?sub(start,pos(parent)):[0,.06,0];
    delta=len(dir)>.001?mul(unit(dir),clamp(len(dir)*.6,.025,.1)):[0,.06,0]
   }
   const length=len(delta);
   if(length<.001||length>.5)throw Error('相邻骨骼间距不适合模拟，请拆分选择');
   const a=chain.nodes.at(-1),b=point(add(start,delta),radius,1,kind);
   a.soft=b.soft=true;b.l=length;b.delta=delta;
   chain.nodes.push(b);visible.push([a,b]);bind(id,a,b);
   const spec=bindings.get(id);spec.soft=true;chain.bones.push(spec)
  }
  assignMass(chain);chains.push(chain)
 }
 for(const [kind,re,radius] of kinds)for(let i=0;i<bones.length;i++){
  if(used.has(i)||(!re.test(bones[i].label)&&!re.test(bones[i].english||""))||bindings.has(i)||chains.length>=24)continue;
  const chain={kind,ids:[],base:kind==='耳朵'?bindings.get(head):kind==='尾巴'?lowerBind:upperBind,nodes:[],bones:[]};
  if(kind==='衣带')chain.base=bindings.get(bones[i].parent)||(pos(i)[1]<waist.r[1]?lowerBind:upperBind);
  let idx=i;
  while(idx>=0&&chain.nodes.length<32&&!used.has(idx)&&!bindings.has(idx)){
   const j=bones.findIndex(b=>b.parent===idx);
   if(j<0||used.has(j)||bindings.has(j))break;
   const delta=sub(pos(j),pos(idx)),l=len(delta);
   if(l<.001||l>.5)break;
   if(!chain.nodes.length)chain.nodes.push(point(pos(idx),radius,0,kind+'根'));
   const a=chain.nodes.at(-1),b=point(pos(j),radius,1,kind);
   if(kind==='耳朵')b.radius=chain.nodes.length===1?.064:.038;
   a.soft=b.soft=true;b.l=l;b.delta=delta;
   if(kind==='尾巴'&&chain.nodes.length>1)b.chord=len(sub(b.r,chain.nodes.at(-2).r));
   chain.nodes.push(b);visible.push([a,b]);bind(idx,a,b);
   const spec=bindings.get(idx);spec.soft=true;chain.bones.push(spec);
   chain.ids.push(idx);used.add(idx);idx=j
  }
  if(chain.bones.length){chain.ids.push(idx);assignMass(chain);chains.push(chain)}
 }
 tails.push(...(chains.find(c=>c.kind==='尾巴')?.nodes||[]));
 // The wide base of an ear is part of the head silhouette. Bound its
 // motion about the authored axis, with more freedom toward the tip.
 function limitDirection(rest,dir,angle){
  const cos=clamp(dot(rest,dir),-1,1);
  if(cos>=Math.cos(angle))return dir;
  let tangent=sub(dir,mul(rest,cos));
  if(len(tangent)<1e-7)tangent=cross(rest,Math.abs(rest[0])<.8?axes[0]:axes[2]);
  tangent=unit(tangent);
  return add(mul(rest,Math.cos(angle)),mul(tangent,Math.sin(angle)))
 }
 function aboveFloor(dir,low){
  if(dir[1]>=low)return dir;
  const lateral=unit([dir[0],0,dir[2]]);
  return add([0,low,0],mul(len(lateral)>.5?lateral:axes[0],Math.sqrt(1-low*low)))
 }
 // Estimate the compressible fur envelope from the vertices carried by
 // each segment. Some PMX chains only weight every other bone.
 function sizeTail({nodes,bones:specs}){
  const bins=new Map(specs.map(s=>[s,[]]));
  const {data}=model;
  for(let i=0;i<data.length;i+=16)for(let k=i+8;k<i+12;k++){
   if(data[k+4]<.35)continue;
   const spec=active[data[k]],bin=bins.get(spec);
   if(!bin)continue;
   const v=sub([data[i],data[i+1],data[i+2]],spec.a.r);
   bin.push(len(cross(v,spec.b.delta))/spec.b.l)
  }
  const widths=specs.map(s=>{
   const a=bins.get(s).sort((x,y)=>x-y);
   return a[Math.floor(a.length*.65)]
  });
  for(let i=1;i<nodes.length;i++){
   const sizes=widths.slice(Math.max(0,i-2),i+1).filter(Number.isFinite);
   const radius=sizes.length?sizes.reduce((x,y)=>x+y,0)/sizes.length:.06;
   nodes[i].radius=clamp(radius*.84,.022,.145)
  }
 }
 function tailContact(b,i,floorContact=true){
  const p=b.p;
  if(project)return project.tail(p,floorContact?Math.min(b.radius*i*.35,b.floor):b.radius*i*.35);
  for(const c of tailBody){
   const a=c.a.p,end=c.b.p;
   const x=end[0]-a[0],y=end[1]-a[1],z=end[2]-a[2];
   const t=clamp(((p[0]-a[0])*x+(p[1]-a[1])*y+(p[2]-a[2])*z)/(x*x+y*y+z*z||1),0,1);
   const dx=p[0]-a[0]-t*x,dy=p[1]-a[1]-t*y,dz=p[2]-a[2]-t*z;
   const d2=dx*dx+dy*dy+dz*dz;
   // The base blends into the pelvis in the authored mesh.
   const rad=c.r+(floorContact?Math.min(b.radius*i*.35,b.floor):b.radius*i*.35);
   if(d2>=rad*rad||d2<1e-12)continue;
   const d=Math.sqrt(d2),k=Math.min(.022,(rad-d)*.74)/d;
   p[0]+=dx*k;p[1]+=dy*k;p[2]+=dz*k
  }
 }
 // Hold one contact plane per node through the position solve. A wrist
 // and palm overlapping at the seam must not push in opposite directions.
 function brushTail(b,i,floorContact){
  const radius=floorContact?Math.min(b.radius*i*.35,b.floor):b.radius*i*.35;
  let depth=-.028,normal=null,plane=0;
  for(const c of tailHands){
   const axis=sub(c.b.p,c.a.p),delta=sub(b.old,c.a.p);
   const t=clamp(dot(delta,axis)/(dot(axis,axis)||1),0,1);
   const gap=sub(delta,mul(axis,t)),d=len(gap);
   const overlap=c.r+radius-d;
   if(overlap<=depth)continue;
   const prior=sub(b.old,mix(c.a.old,c.b.old,t));
   // Use the incident side when a moving hand crosses the centreline.
   let dir=dot(prior,gap)<0||d<.001?prior:gap;
   if(floorContact&&dir[1]<0){
    dir=dir.slice();
    dir[1]*=clamp((b.old[1]-b.floor)/.035,0,1)
   }
   if(len(dir)<.001)continue;
   normal=unit(dir);depth=overlap;
   plane=dot(normal,mix(c.a.p,c.b.p,t))+c.r+radius*.92
  }
  return normal?{normal,plane}:null
 }
 function stepTail(nodes,specs,R,dt,g,drag,soft,damping,floorContact=true){
  const root=nodes[0],step=sub(root.p,root.old);
  root.old=root.p.slice();
  // Pick one escape side before contact. Switching sides while pinned
  // drives the chain back through the pelvis.
  const exit=unit(applyR(R,nodes[1].delta));
  const trapped=clamp((.22-root.p[1])/.18,0,1)*clamp((.18-exit[1])/.65,0,1);
  if(!root.slide||!trapped)root.slide=dot(R[0],sub(nodes.at(-1).p,root.p))<0?-1:1;
  const outward=mul(R[0],root.slide);
  // Recover the authored curve in pelvis space. Local bend springs alone
  // do not distinguish a sideways arc from the intended resting shape.
  const held=nodes.some(q=>q===drag?.a||q===drag?.pair?.a||pose.fixed.has(q));
  const strength=(held ? .18:1)*(1-trapped*.95)*(1-soft*.34);
  for(let i=1;i<nodes.length;i++){
   const a=nodes[i-1],b=nodes[i];
   const v=sub(sub(b.p,b.old),step);
   b.old=b.p.slice();
   b.p=add(add(b.p,step),mul(v,Math.min(Math.exp(-dt*30*damping),dt*4/(len(v)||1))));
   b.p[1]-=g*dt*dt;
   const u=(i-1)/Math.max(1,nodes.length-2);
   const home=add(root.p,applyR(R,sub(b.r,root.r)));
   if(floorContact)home[1]=Math.max(home[1],b.floor);
   const error=sub(home,b.p);
   const pull=Math.min(dt*dt*(980-640*u)*strength,dt*2.8/(len(error)||1));
   if(b.inv)b.p=add(b.p,mul(error,pull));
   const k=(.36-.24*u)*(1-.46*soft);
   const target=mix(applyR(R,b.delta),mul(outward,b.l),trapped);
   const ia=a.inv,ib=b.inv,total=ia+ib;
   if(total){
    const delta=mul(sub(target,sub(b.p,a.p)),k);
    b.p=add(b.p,mul(delta,ib/total));
    if(ia)a.p=sub(a.p,mul(delta,ia/total))
   }
   if(trapped){
    const offset=dot(outward,sub(b.p,root.p));
    const reach=Math.min(.40,(a.reach||0)+b.l);
    b.reach=reach;
    if(offset<reach)b.p=add(b.p,mul(outward,(reach-offset)*trapped*.18))
   }
   // If the pelvis rolls onto the attachment, allow local compression.
   b.floor=Math.min(b.radius*(1-trapped*clamp((6-i)/4,0,1)*.75),Math.max(.004,.52*b.l+(i===1?a.p[1]:a.floor)))
  }
  const patches=nodes.map((b,i)=>i?brushTail(b,i,floorContact):null);
  const contact=patches.some(p=>p);
  for(let pass=0;pass<14;pass++){
   for(let j=1;j<nodes.length;j++){
    const i=pass%2?nodes.length-j:j,a=nodes[i-1],b=nodes[i];
    if(drag?.a===b||drag?.pair?.a===b){
     if(drag.a===b&&drag.rotation)pose.steer(drag);
     const delta=sub(drag.a===b?grip.p:grip.pair.p,b.p);
     b.p=add(b.p,mul(delta,Math.min(.08,.004/(len(delta)||1))))
    }
    if(i>=2)solve({a:nodes[i-2],b,l:b.chord*(.994-.012*soft),k:.84},true);
    solve({a,b,l:b.l,k:1});
    tailContact(b,i,floorContact);
    const patch=patches[i];
    if(patch){
     const gap=patch.plane-dot(b.p,patch.normal);
     if(gap>0)b.p=add(b.p,mul(patch.normal,Math.min(.016,gap*.50)))
    }
    if(floorContact)ground(b);
    if(trapped&&i<=5){
     const gap=b.reach-dot(outward,sub(b.p,root.p));
     if(gap>0)b.p=add(b.p,mul(outward,Math.min(.024,trapped*gap*.6)))
    }
   }
  }
  // Read the original solved directions before replacing endpoints.
  // Feeding each length correction into the next direction amplifies
  // a tiny root displacement into a persistent whip at the tip.
  const cushion=contact&&!held;
  let parent=R,previous=root.p;
  for(const [index,spec] of specs.entries()){
   const {a,b}=spec;
   const prior=unit(applyR(spec.rotation,b.delta));
   const ref=unit(applyR(parent,b.delta));
   let dir=unit(sub(b.p,previous));previous=b.p;
   if(len(dir)<.5)dir=prior;
   if(index)dir=limitDirection(ref,dir,.52+.22*index/specs.length+.12*trapped);
   if(dot(prior,dir)>-.999)dir=unit(mix(prior,dir,cushion?.155:.5));
   dir=limitDirection(prior,dir,dt*(cushion?4:18));
   if(floorContact)dir=aboveFloor(dir,clamp((b.floor-a.p[1])/b.l,-1,1));
   b.p=add(a.p,mul(dir,b.l));
   if(cushion){
    const relative=sub(sub(b.p,b.old),step);
    b.old=sub(sub(b.p,step),mul(relative,Math.min(Math.exp(-dt*48),dt*.95/(len(relative)||1))))
   }
   // Transport the local frame along the curve instead of twisting every
   // segment independently from the pelvis through a half turn.
   spec.rotation=parent=swing(parent,b.delta,dir)
  }
 }
 // The world reactor already advances the primary tail with the pelvis.
 // Keep that chain out of both initialization and integration here.
 const accessoryChains=chains.filter(chain=>chain.nodes[0]!==tails[0]);
 function stepChains(dt,drag){
  if(!accessoryChains.length)return;
  lowerBind.rotation=hips();upperBind.rotation=torso();
  if(!dt){
   grip=null;
   for(const {base,nodes,bones:specs} of accessoryChains){
    for(const node of nodes){
     node.p=add(base.a.p,applyR(base.rotation,sub(node.r,base.a.r)));
     node.old=node.p.slice();node.floor=node.radius
    }
    nodes[0].slide=0;
    for(const spec of specs)spec.rotation=base.rotation
   }
   return
  }
  motion.softness+=clamp((goal.softness-motion.softness)*(1-Math.exp(-dt*10)),-dt*1.65,dt*1.65);
  if(drag){
   if(grip?.a!==drag.a)grip={a:drag.a,p:drag.a.p.slice(),v:[0,0,0]};
   followGrip(grip,drag.target,dt,4.1)
  }else grip=null;
  secondary(dt,0,upperBind.rotation,drag,accessoryChains)
 }
 function secondary(dt,g,rot,drag,group=chains){
  if(project&&group.length)project.prepare(tailBody);
  for(const chain of group){
   const {kind,base,nodes,bones:specs}=chain;
   const soft=chain.softness??motion.softness,damping=chain.damping??1;
   const R=base?base.rotation:rot,root=nodes[0];
   if(root===tails[0]&&extensions.tail&&extensions.tail(dt,drag,chain,soft,damping))continue;
   root.p=base?add(base.a.p,applyR(R,sub(root.r,base.a.r))):local(rot,root.r);
   const ear=kind==='耳朵'||kind==='软体',tail=kind==='尾巴',wing=kind==='翅膀';
   if(tail){stepTail(nodes,specs,R,dt,g,drag,soft,damping,chain.floorContact!==false);continue}
   const stretch=wing ? .095 : .00028;
   // Dissipate bending motion relative to the moving root. Damping the
   // world velocity alone makes the chain trail a freely falling body.
   const rootStep=sub(root.p,root.old);
   root.old=root.p.slice();
   const rate=(wing?12:ear?22:15)*damping;
   const loss=1-Math.exp(-dt*rate);
   for(let i=1;i<nodes.length;i++){
    const a=nodes[i],v=mix(sub(a.p,a.old),rootStep,loss);
    a.old=a.p.slice();
    a.p=add(a.p,mul(v,Math.min(1,dt*9/(len(v)||1))));
    a.p[1]-=g*dt*dt;
    if(ear){
     // Anchor to the head frame, not a series of freely drooping links.
     const tip=(i-1)/Math.max(1,nodes.length-2);
     const k=(.09-.074*tip)*(1-.88*soft**9)+.08*(1-soft)**2;
     a.p=mix(a.p,add(root.p,applyR(R,sub(a.r,root.r))),k)
    }else{
     const k=(stretch+.025*(1-soft)**2)*(i===1?1.6:1);
     a.p=mix(a.p,add(nodes[i-1].p,applyR(R,a.delta)),k)
    }
   }
   for(let iter=0;iter<8;iter++){
    for(let j=1;j<nodes.length;j++){
     const i=iter%2?nodes.length-j:j;
     const a=nodes[i-1],b=nodes[i];
     if(drag?.a===b||drag?.pair?.a===b){
      if(drag.a===b&&drag.rotation)pose.steer(drag);
      b.p=mix(b.p,drag.a===b?grip.p:grip.pair.p,.16)
     }
     if(i>=2){
      const prev=nodes[i-2];
      const min=(a.l+b.l)*(wing ? .93 : ear ? .92 : .73);
      solve({a:prev,b,l:min,k:.6},true)
     }
     solve({a,b,l:b.l,k:1});
     if(!ear&&!wing){
      // Keep garment strands on the exterior side of their attachment.
      const normal=mul(R[2],kind==='兜帽'?-1:1);
      const penetration=dot(sub(root.p,b.p),normal)-.009;
      if(penetration>0)b.p=add(b.p,mul(normal,penetration))
     }
     if(iter%2===1&&project)project.avoid(b.p,b.radius,(ear||wing)?.94:.84,ear);
     else if(iter%2===1)for(const q of body){
      // The authored ear root overlaps the skull by design.
      if(ear&&(q===n||q===top))continue;
      const delta=sub(b.p,q.p),d=len(delta);
      const min=(q.radius+b.radius)*((ear||wing) ? .94 : .84);
      if(d<min&&d>1e-6)b.p=add(b.p,mul(delta,Math.min(.012,(min-d)*.72)/d))
     }
     ground(b)
    }
   }
   // Project along the chain once, preserving bone lengths even when pulled.
   for(const [index,spec] of specs.entries()){
    const {a,b}=spec;
    let dir=unit(sub(b.p,a.p));
    if(len(dir)<.5)dir=unit(applyR(R,b.delta));
    if(ear){
     const tip=index/Math.max(1,specs.length-1);
     const angle=(.045+.095*soft)+tip*(.06+.4*soft+.23*soft**9);
     dir=limitDirection(unit(applyR(R,b.delta)),dir,angle)
    }
    const low=clamp((b.radius-a.p[1])/b.l,-1,1);
    dir=aboveFloor(dir,low);
    if(ear){
     // When the head rolls through vertical, the projected horizontal
     // direction can reverse in a frame. Slide along the floor instead.
     const prior=unit(applyR(spec.rotation,b.delta));
     dir=aboveFloor(limitDirection(prior,dir,dt*12),low)
    }
    b.p=add(a.p,mul(dir,b.l));
    spec.rotation=swing(R,b.delta,dir)
   }
  }
 }
