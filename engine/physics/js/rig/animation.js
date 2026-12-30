 // The authored clip is read-only. Forecast contacts on a separate skeleton.
 // Cache capsule ownership and exclude the same adjacent pairs as the solver.
 let paths=null,previewClip=null;
 // Opt-in diagnostics. No callbacks, extra clip samples or references to
 // live node arrays. A trace is only valid for the most recent step.
 let tracing=false,motionFrame=null,leaders=null;
 function traceMotion(enable){
  tracing=!!enable;motionFrame=null;leaders=null;
  if(!tracing)return null;
  return contacts.map(([a,b])=>[capsules.indexOf(a),capsules.indexOf(b)])
 }
 function copyTargets(plans){
  return plans.map(p=>p?{joint:p.joint.slice(),end:p.end.slice(),tip:p.tip.slice(),
   gain:p.gain,relief:p.relief,ik:p.ik}:null)
 }
 function stopPreview(){
  if(!action.compat)return;
  action.compat=null;previewClip=null;leaders=null;
  for(const pair of contacts)pair[2]=0;
  if(project?.refreshPairs)project.refreshPairs()
 }
 function adjustMotion(dt,clip,plans,forecast,gain){
  if(!paths){
   const owners=new Map();
   for(let i=0;i<limits.length;i++){
    const l=limits[i];owners.set(l.b,i);owners.set(l.c,i);owners.set(l.d,i)
   }
   paths=[];
   for(const pair of contacts){
    const i=owners.get(pair[0].b),j=owners.get(pair[1].b);
    if(i!==undefined||j!==undefined)paths.push({pair,i,j})
   }
  }
  let state=action.compat;
  if(!state||previewClip!==clip||Math.abs(state.time-clip.time)>.12){
   stopPreview();previewClip=clip;
   state=action.compat={time:clip.time,wait:0,peak:0,chains:limits.map(()=>({shift:[0,0,0],goal:[0,0,0],bend:0}))}
  }
  state.time=clip.time;state.wait-=dt;
  const mask=plans.map(p=>p&&p.gain>0?'1':'0').join('');
  if(state.wait<=0||state.mask!==mask){
   state.wait=1/30;state.mask=mask;state.peak=0;
   for(const c of state.chains){c.goal=[0,0,0];c.bend=0;c.score=0}
   for(const path of paths)path.next=0;
   if(tracing)leaders=limits.map(()=>null);
   function inspect(frame,weight,lead){
    const points=new Map();
    for(let i=0;i<limits.length;i++){
     const p=frame[i],l=limits[i];
     if(!p||!p.gain)continue;
     points.set(l.b,p.joint);points.set(l.c,p.end);points.set(l.d,p.tip)
    }
    for(const path of paths){
     const {pair,i,j}=path,A=pair[0],B=pair[1];
     const left=plans[i]?.gain||0,right=plans[j]?.gain||0;
     if(!left&&!right)continue;
     const hit=closest(A,B,false,points);
     if(!hit)continue;
     const socket=A.group==='thorax'?B:B.group==='thorax'?A:null;
     const upper=socket&&sides.some(t=>socket.a===t.a&&socket.b===t.e);
     const tolerance=upper?Math.min(.05,.75*socket.r,.55*(socket===A?B:A).r):Math.min(.012,(A.r+B.r)*.068);
     path.next=Math.max(path.next,Math.min(hit.depth,tolerance)*gain*weight*Math.max(left,right)*.4);
     const excess=hit.depth-tolerance;
     if(excess<=0)continue;
     // Retain the entry side on a deep crossing, even past the centre line.
     const live=sub(mix(A.a.p,A.b.p,hit.u),mix(B.a.p,B.b.p,hit.v));
     const normal=unit(mix(hit.delta,live,clamp(excess/(A.r+B.r)*1.65,.08,.92)));
     const depth=Math.min(.155,excess)*weight*(left&&right ? .5:1);
     function share(index,sign,cap){
      const c=state.chains[index],l=limits[index];
      if(depth<=c.score)return;
      if(tracing)leaders[index]={pair:[capsules.indexOf(A),capsules.indexOf(B)],
       gap:-hit.depth,tolerance,score:depth,normal:mul(normal,sign),lead,at:clip.time};
      // Preserve foot support. The arm can yield more than a loaded leg.
      c.score=depth;c.goal=mul(normal,depth*sign*(l.isLeg ? 0.3:0.70));
      c.bend=cap.a===l.a?1:cap.a===l.b ? .68:.46;
      state.peak=Math.max(state.peak,depth)
     }
     if(left)share(i,1,A);
     if(right)share(j,-1,B)
    }
   }
   inspect(plans,1,0);
   if(clip.playing&&clip.time<clip.duration){
    inspect(forecast(.055),.82,Math.min(.055,clip.duration-clip.time));inspect(forecast(.115),.52,Math.min(.115,clip.duration-clip.time))
   }
  }
  // Ramp only the affected self-contact margins. Never touch world contacts.
  let changed=false;
  for(const path of paths){
   const pair=path.pair,old=pair[2]||0;
   if(!old&&!path.next)continue;
   const next=old+clamp(path.next-old,-dt*.19,dt*.25);
   if(next!==old){pair[2]=next;changed=true}
  }
  if(changed){if(project?.refreshPairs)project.refreshPairs()}
  for(let i=0;i<limits.length;i++){
   const c=state.chains[i],p=plans[i],l=limits[i];
   if(!p||!p.gain){c.shift=[0,0,0];continue}
   const factor=1-Math.exp(-dt*(len(c.goal)>len(c.shift)?19:8));
   const step=sub(c.goal,c.shift);
   c.shift=add(c.shift,mul(step,Math.min(factor,1.25*dt/(len(step)||1))));
   c.share=(c.share||0)+((c.bend||c.share||0)-(c.share||0))*factor;
   const distance=len(c.shift);
   if(distance<.0001)continue;
   // Shift proximal and distal targets together and bound their reach.
   const bias=mul(c.shift,c.share);
   const delta=sub(add(p.joint,bias),l.a.p);
   const joint=add(l.a.p,mul(delta,Math.min(1,l.l1/(len(delta)||1))));
   const fore=sub(add(p.end,c.shift),joint);
   const end=add(joint,mul(fore,Math.min(1,l.l2/(len(fore)||1))));
   const alpha=clamp(distance/.028,0,1);
   p.joint=mix(p.joint,joint,alpha);
   p.tip=add(p.tip,mul(sub(end,p.end),alpha));
   p.end=mix(p.end,end,alpha);
   p.relief=1-Math.min(.57,distance*4.5);
   if(!l.isLeg&&l.a.inv)l.a.old=sub(l.a.old,mul(bias,dt*dt*gain*p.gain*42))
  }
 }
 // A full-body clip owns support targets during authored crouches,
 // spins and jumps. Partial tracks keep the normal stance controller.
 function motionSupport(g,carry){
  const clip=action.clip,layer=clip?.layer;
  if(!clip?.fullBody||!(layer?.path||layer?.reference)||!drive.enabled||!g||carry||drive.rise||clip.weight<.01)return false;
  if(!layer.enabled&&!layer.blend)return false;
  if(['fallen','brace','seat'].includes(drive.phase))return false;
  drive.phase='motion';drive.arms=0;drive.plan=null;drive.heading=null;
  drive.legs=null;drive.walk=null;drive.lead=null;drive.clock=0;
  return true
 }
 function animation(dt,g,grab,carry,palms){
  const a=action,clip=a.clip,layer=clip?.layer;
  a.headKey=0;a.reach=null;
  // A pinned segment is a local override. Other chains can still follow
  // the clip clock even though the ordinary stance controller is suspended.
  const posing=layer?.enabled&&pose.fixed.size&&drive.phase==='free';
  if(clip&&(carry||drive.rise||drive.phase==='fallen'||drive.phase==='seat'))clip.rebase=true;
  if(!clip||!drive.enabled||carry||drive.rise||(!posing&&!['stand','step','follow','recover','air','motion'].includes(drive.phase))){
   a.fade=0;stopPreview();return
  }
  if(clip.playing&&clip.duration>0){
   clip.time+=dt;
   if(clip.time>=clip.duration){
    if(clip.loop){
     clip.time%=clip.duration;
     if(layer?.enabled&&layer.path&&!layer.path.compatible){
      a.fade=0;clip.rebase=true;stopPreview()
     }
    }
    else{clip.time=clip.duration;clip.playing=false}
   }
  }
  // Keep the clock alive during short gaps in foot contact, but do not
  // steer an unsupported body toward a world-space root or planted IK foot.
  if(drive.phase==='air'){
   a.fade=Math.max(0,a.fade-dt*5);
   if(!a.fade)stopPreview();
   return
  }
  a.fade=Math.min(1,a.fade+dt*2.6);
  const w=clip.weight*a.fade;
  if(w<.001){stopPreview();return}
  const keys=clip.sample(clip.time);a.fingers=keys;
  let blend=0,route=0,fitted=null,pivot=null;
  if(layer?.path||layer?.reference){
   const step=dt/.22;
   layer.blend=clamp(layer.blend+(layer.enabled?step:-step),0,1);
   layer.route=clamp(layer.route+(layer.enabled&&layer.path?step:-step),0,1);
   blend=layer.blend*layer.blend*(3-2*layer.blend);
   route=layer.route*layer.route*(3-2*layer.route);
   if(blend){
    fitted=layer.sample(clip.time);
    pivot=mid(fitted[body.indexOf(L.h)],fitted[body.indexOf(R.h)]);
    a.reach=[]
   }
  }
  const whole=fitted&&drive.phase==='motion';
  const at=q=>fitted[body.indexOf(q)];
  // Use the lowest authored support to compensate for the fitted character's
  // foot radius. Preserve positive clearance for jumps.
  if(whole){
   let lift=0;
   for(const q of [L.k,R.k,...soles])lift=Math.max(lift,q.floor-clip.anchor[1]-at(q)[1]);
   layer.lift=(layer.lift||0)+(lift-(layer.lift||0))*(1-Math.exp(-dt*24))
  }
  const held=l=>hit(l.a)||hit(l.b)||hit(l.c)||hit(l.d)||!l.a.inv||!l.b.inv||!l.c.inv||!l.d.inv||
   !!grab?.arms?.includes(l)||!!palms?.has(l);
  function follow(q,classic,base){
   return fitted?mix(classic,add(base,sub(at(q),pivot)),blend):classic
  }
  function rotate(R,key){
   if(!key)return R;
   const q=key.q;
   return axes.map(v=>{
    const u=cross(q,v);
    return applyR(R,add(v,mul(add(mul(u,q[3]),cross(q,u)),2)))
   })
  }
  const hit=q=>q===grab?.a||q===grab?.pair?.a;
  function motor(q,p,gain){

   if(hit(q)||!q.inv||gain<.001)return;
   const weight=gain*w;
   if(tracing)motionFrame.commands.push({point:body.indexOf(q),target:p.slice(),weight});
   if(!fitted){assist(q,p,dt,295*weight,19*weight,39*weight,g*weight);return}
   // Velocity feed-forward follows the clip, never the jump from a
   // previous playhead or a displaced hand. Clamp the motor, not the pose.
   const velocity=layer.velocity[body.indexOf(q)];
   const k=295+blend*385,d=19+blend*17;
   const target=add(p,mul(velocity,blend*d/k*Math.min(1,4/(len(velocity)||1))));
   assist(q,target,dt,k*weight,d*weight,(39+blend*35)*weight,g*weight)
  }
  function plan(keys,preview){
   const plans=limits.map(()=>null);
   const root=rotate(rotate(axes,keys['全ての親']),keys['センター']);
   const high=rotate(rotate(root,keys['上半身']),keys['上半身2']);
   const low=rotate(root,keys['下半身']);
   const face=rotate(rotate(high,keys['首']),keys['頭']);
   const scaleV=scale>.035&&scale<.22?scale:.09;
   const offset=mul(add(add(keys['全ての親']?.v||[0,0,0],keys['センター']?.v||[0,0,0]),keys['グルーブ']?.v||[0,0,0]),scaleV);
   const originNow=origin();
   const translation=!preview&&fitted?mix(offset,pivot,blend):offset;
   if(clip.rebase){
    const next=sub(originNow,translation);
    if(whole)next[1]=clip.anchor[1];
    clip.anchor=next;clip.rebase=false
   }
   const rootError=sub(add(clip.anchor,translation),originNow);
   if(whole&&!preview){
    rootError[1]+=layer.lift*blend;
    // When a player moves the whole body, let the performance travel
    // with it instead of pulling the hips back across the scene on release.
    if(grab)for(const j of [0,2]){
     const shift=clamp(rootError[j],-.26,.26)-rootError[j];
     clip.anchor[j]+=shift;rootError[j]+=shift
    }
   }
   const center=add(originNow,rootError.map((x,i)=>clamp(x,i===1?-.24:-.23,i===1?.14:.23)));

   const record=tracing&&!preview;
   if(record){
    const raw=add(clip.anchor,offset);
    const ref=body.map(q=>add(raw,applyR(lowerGroup.includes(q)?low:high,sub(q.r,hip))));
    ref[body.indexOf(top)]=add(ref[body.indexOf(n)],applyR(face,sub(top.r,n.r)));
    motionFrame={reference:ref,commands:[],time:clip.time,weight:w,
     before:body.map(q=>q.p.slice()),axes:limits.map(()=>null)}
   }
   if(!preview&&(keys['頭']||keys['首']))a.headKey=w*Math.atan2(dot(face[2],high[0]),dot(face[2],high[2]));
   const spine=keys['上半身']||keys['上半身2']||keys['センター']||keys['全ての親']||keys['グルーブ']||
    (fitted&&(keys['上半身3']||keys['腰']||whole));
   if(!preview&&spine&&!hit(chest)){
    for(const q of [chest,n])motor(q,follow(q,add(center,applyR(high,sub(q.r,hip))),center),.87);
    if(whole)for(const q of [waist,pelvis])motor(q,follow(q,add(center,applyR(low,sub(q.r,hip))),center),.8)
   }
   if(!preview&&(spine||keys['頭']||keys['首'])&&!hit(n)){
    const delta=applyR(face,sub(top.r,n.r));
    motor(top,add(n.p,fitted?mix(delta,sub(at(top),at(n)),blend):delta),.7)
   }
   for(let i=0;i<limits.length;i++){
    const l=limits[i],side=l.a===L.a||l.a===L.h?'左':'右';
    const {a:base,b,c,d,isLeg}=l;
    const upper=keys[side+(isLeg?'足':'腕')],lower=keys[side+(isLeg?'ひざ':'ひじ')];
    const tip=keys[side+(isLeg?'足首':'手首')];
    const ik=isLeg&&keys.ikEnabled?.[side+'足IK']!==false?keys[side+'足IK']:null;
    const shoulder=!isLeg&&(keys[side+'肩']||keys[side+'肩P']);
    const busy=held(l);
    if(!preview)a.weights[i]=busy?0:Math.min(1,a.weights[i]+dt*2.8);
    const gain=a.weights[i];
    if(!gain&&!record)continue;
    if(gain&&!preview&&isLeg&&(spine||keys['下半身']))
     motor(base,follow(base,add(center,applyR(low,sub(base.r,hip))),center),.7*gain);
    const extra=fitted&&isLeg&&(keys[side+'足IK親']||keys[side+'つま先IK']||keys[side+'足D']||keys[side+'ひざD']||keys[side+'足首D']);
    const tracked=upper||lower||tip||ik||shoulder||extra||(isLeg&&spine);
    if(!preview&&!isLeg&&!hit(chest)&&gain&&(spine||fitted&&tracked)){
     const raw=add(center,applyR(high,sub(base.r,hip)));
     motor(base,follow(base,raw,center),.87*gain*(spine?1:blend))
    }
    if(!tracked&&!record)continue;
    const first=rotate(isLeg?low:rotate(rotate(high,keys[side+'肩P']),keys[side+'肩']),upper);
    const foreBase=isLeg?first:rotate(first,keys[side+'腕捩']);
    const second=rotate(foreBase,lower),last=rotate(isLeg?second:rotate(second,keys[side+'手捩']),tip);
    if(record){
     // Reference FK uses the authored root, even when grabbing suppresses
     // the real motor or the live actor has fallen behind that root.
     const ref=motionFrame.reference;
     const b0=ref[body.indexOf(base)];
     const b1=ref[body.indexOf(b)]=add(b0,applyR(first,sub(b.r,base.r)));
     const b2=ref[body.indexOf(c)]=ik?add(add(clip.anchor,sub(c.r,hip)),mul(ik.v,scaleV)):add(b1,applyR(second,sub(c.r,b.r)));
     ref[body.indexOf(d)]=add(b2,applyR(ik?rotate(root,ik):last,sub(d.r,c.r)));
     motionFrame.axes[i]={hinge:applyR(foreBase,cross(l.u,l.fold)),tracked:!!tracked,busy:!!busy}
    }
    if(!gain||!tracked)continue;
    const joint=add(isLeg?add(center,applyR(low,sub(base.r,hip))):base.p,applyR(first,sub(b.r,base.r)));
    const end=ik?add(add(clip.anchor,sub(c.r,hip)),mul(ik.v,scaleV)):add(joint,applyR(second,sub(c.r,b.r)));
    plans[i]={joint,end,tip:add(end,applyR(ik?rotate(root,ik):last,sub(d.r,c.r))),gain,ik:!!ik,relief:1};
    if(whole&&isLeg&&!preview)plans[i].socket=add(center,sub(at(base),pivot))
   }
   return plans
  }
  const plans=plan(keys,false);
  if(tracing)motionFrame.raw=copyTargets(plans);
  // One set of motor targets. Fade the online forecast out as the
  // audited route takes over. Physical contact constraints remain live.
  if(route<1)adjustMotion(dt,clip,plans,lead=>plan(clip.sample(Math.min(clip.duration,clip.time+lead)),true),w*(1-route));
  else stopPreview();
  if(fitted)for(let i=0;i<plans.length;i++){
   const p=plans[i];if(!p)continue;
   const l=limits[i],{a:base,b,c,d}=l;
   // Track each segment from its real socket. The world anchor affects
   // the trunk, never pulls the hand back to a pre-grab world position.
   const target=q=>add(p.socket||base.p,sub(at(q),at(base)));
   const amount=l.isLeg?blend:route;
   p.joint=mix(p.joint,target(b),amount);
   p.end=mix(p.end,target(c),amount);
   p.tip=mix(p.tip,target(d),amount);
   p.relief+=(1-p.relief)*amount;
   if(!l.isLeg&&route)a.reach[i]={x:sub(at(b),at(base)),y:sub(at(c),at(b)),gain:p.gain*route*w}
  }
  if(tracing){
   motionFrame.blend=route;motionFrame.adjusted=copyTargets(plans);
   motionFrame.dominant=leaders?.map(c=>c?{...c,pair:c.pair.slice(),normal:c.normal.slice()}:null)
  }
  for(let i=0;i<plans.length;i++){
   const p=plans[i];if(!p)continue;
   const {b,c,d}=limits[i],gain=p.gain*p.relief;
   motor(b,p.joint,gain*(p.ik ? .48+.52*blend:1));motor(c,p.end,gain);motor(d,p.tip,gain*.86)
  }
 }
