 // The authored clip is read-only. Forecast contacts on a separate skeleton.
 // Cache capsule ownership and exclude the same adjacent pairs as the solver.
 let paths=null,previewClip=null;
 function stopPreview(){
  if(!action.compat)return;
  action.compat=null;previewClip=null;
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
   function inspect(frame,weight){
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
     const tolerance=Math.min(.012,(A.r+B.r)*.068);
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
      // Preserve foot support. The arm can yield more than a loaded leg.
      c.score=depth;c.goal=mul(normal,depth*sign*(l.isLeg ? 0.3:0.70));
      c.bend=cap.a===l.a?1:cap.a===l.b ? .68:.46;
      state.peak=Math.max(state.peak,depth)
     }
     if(left)share(i,1,A);
     if(right)share(j,-1,B)
    }
   }
   inspect(plans,1);
   if(clip.playing&&clip.time<clip.duration){
    inspect(forecast(.055),.82);inspect(forecast(.115),.52)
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
 function animation(dt,g,grab,carry){
  const a=action,clip=a.clip;
  a.headKey=0;
  if(clip&&(carry||drive.rise||drive.phase==='fallen'||drive.phase==='seat'))clip.rebase=true;
  if(!clip||!drive.enabled||carry||drive.rise||!['stand','step','follow','recover','air'].includes(drive.phase)){
   a.fade=0;stopPreview();return
  }
  if(clip.playing&&clip.duration>0){
   clip.time+=dt;
   if(clip.time>=clip.duration){
    if(clip.loop)clip.time%=clip.duration;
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
   assist(q,p,dt,295*weight,19*weight,39*weight,g*weight)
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
   if(clip.rebase){clip.anchor=sub(originNow,offset);clip.rebase=false}
   const rootError=sub(add(clip.anchor,offset),originNow);
   const center=add(originNow,rootError.map((x,i)=>clamp(x,i===1?-.24:-.23,i===1?.14:.23)));

   if(!preview&&(keys['頭']||keys['首']))a.headKey=w*Math.atan2(dot(face[2],high[0]),dot(face[2],high[2]));
   const spine=keys['上半身']||keys['上半身2']||keys['センター']||keys['全ての親']||keys['グルーブ'];
   if(!preview&&spine&&!hit(chest)){
    for(const q of [L.a,R.a,chest,n])motor(q,add(center,applyR(high,sub(q.r,hip))),.87)
   }
   if(!preview&&(spine||keys['頭']||keys['首'])&&!hit(n))motor(top,add(n.p,applyR(face,sub(top.r,n.r))),.7);
   for(let i=0;i<limits.length;i++){
    const l=limits[i],side=l.a===L.a||l.a===L.h?'左':'右';
    const {a:base,b,c,d,isLeg}=l;
    const upper=keys[side+(isLeg?'足':'腕')],lower=keys[side+(isLeg?'ひざ':'ひじ')];
    const tip=keys[side+(isLeg?'足首':'手首')],ik=isLeg?keys[side+'足IK']:null;
    const shoulder=!isLeg&&(keys[side+'肩']||keys[side+'肩P']);
    const busy=hit(base)||hit(b)||hit(c)||hit(d)||!base.inv||!b.inv||!c.inv||!d.inv;
    if(!preview)a.weights[i]=busy?0:Math.min(1,a.weights[i]+dt*2.8);
    const gain=a.weights[i];
    if(!gain)continue;
    if(!preview&&isLeg&&(spine||keys['下半身']))motor(base,add(center,applyR(low,sub(base.r,hip))),.7);
    if(!upper&&!lower&&!tip&&!ik&&!shoulder&&!(isLeg&&spine))continue;
    const first=rotate(isLeg?low:rotate(rotate(high,keys[side+'肩P']),keys[side+'肩']),upper);
    const second=rotate(isLeg?first:rotate(first,keys[side+'腕捩']),lower),last=rotate(isLeg?second:rotate(second,keys[side+'手捩']),tip);
    const joint=add(isLeg?add(center,applyR(low,sub(base.r,hip))):base.p,applyR(first,sub(b.r,base.r)));
    const end=ik?add(add(clip.anchor,sub(c.r,hip)),mul(ik.v,scaleV)):add(joint,applyR(second,sub(c.r,b.r)));
    plans[i]={joint,end,tip:add(end,applyR(ik?rotate(root,ik):last,sub(d.r,c.r))),gain,ik:!!ik,relief:1}
   }
   return plans
  }
  const plans=plan(keys,false);
  adjustMotion(dt,clip,plans,lead=>plan(clip.sample(Math.min(clip.duration,clip.time+lead)),true),w);
  for(let i=0;i<plans.length;i++){
   const p=plans[i];if(!p)continue;
   const {b,c,d}=limits[i],gain=p.gain*p.relief;
   motor(b,p.joint,gain*(p.ik ? .48:1));motor(c,p.end,gain);motor(d,p.tip,gain*.86)
  }
 }
