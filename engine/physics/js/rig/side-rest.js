 // A settled side roll frees the upper arm. Keep each gesture local to
 // this carry session, and let direct manipulation take priority.
 function sideRest(dt,g,carry,busy){
  if(!carry?.lying)return;
  const v=carry.view;
  if(!drive.enabled||!drive.strength||pose.fixed.size||carry.lowering||!carry.tilt||
     !v||v.turn*carry.tilt<1.36||Math.abs(v.rollSpeed)>.16){
   carry.sideCue=null;carry.lastHug=null;carry.restMotion=null;carry.idlePose=null;carry.heldFace=null;return
  }
  if(busy){
   if(carry.allowWrap&&action.response&&busy.sideTilt===carry.tilt){
    const held=carry.heldFace??={touch:0};
    held.touch+=dt;
    sideExpression(held,false,0,0,dt)
   }else carry.heldFace=null;
   carry.restMotion=null;carry.idlePose=null;return
  }
  // Independent, non-periodic shifts. The supports follow the movement
  // instead of fighting a new pose with forces on top of the old one.
  if(!carry.idlePose||carry.idlePose.tilt!==carry.tilt){
   carry.idlePose={tilt:carry.tilt,head:{t:-.45},body:{t:-1.65},leg:{t:-2.65}}
  }
  const idle=carry.idlePose;
  if(carry.heldFace){
   idle.face=carry.heldFace.face;carry.heldFace=null
  }
  function drift(track,duration,pause){
   track.t+=dt;
   if(track.t<0)return 0;
   if(!track.span){
    track.span=duration*(.8+Math.random()*.55);
    track.amount=(Math.random()<.5?-1:1)*(.56+.44*Math.random())
   }
   if(track.t>=track.span){
    track.span=0;track.t=-pause*(.45+Math.random());return 0
   }
   const wave=Math.sin(Math.PI*track.t/track.span);
   return track.amount*wave*wave
  }
  const head=drift(idle.head,2.4,2.2);
  idle.nod=action.attention>0||action.bow?0:head;
  idle.shift=drift(idle.body,3.6,3.1);
  const curl=drift(idle.leg,3.2,3.6);
  idle.curl=Math.abs(curl);
  if(!idle.legIndexSet||!curl){
   idle.upper=L.h.p[1]>R.h.p[1]?0:1;idle.legIndexSet=true
  }
  idle.both=curl<0;
  if(idle.nod){
   action.headKey+=idle.nod*.43;
   top.old=add(top.old,mul(v.forward,dt*dt*idle.nod*4))
  }
  if(idle.curl){
   const leg=sides[idle.upper];
   leg.k.old=add(leg.k.old,mul(v.forward,dt*dt*idle.curl*6));
   leg.f.old=sub(leg.f.old,mul(v.up,dt*dt*idle.curl*4))
  }
  const active=carry.allowWrap===true;
  const pending=carry.sideCue;
  carry.sideCue=null;
  const cue=active&&action.response&&pending?.tilt===carry.tilt&&carry.age-pending.time<=.75?pending:null;
  if(cue?.kind==='leg')idle.legCue=true;
  const m=sideMotion(carry,idle,active,cue,dt,g);
  if(!active)return;
  const hug=m.wrap&&m.time>1.5;
  if(hug)carry.lastHug=m;
  if(hug)m.lastHeld=carry.age;
  // Breathing and contact responses move the existing pads, not the camera.
  idle.shift+=.095*Math.sin(carry.age*1.5);
  if(cue)idle.touch=0;
  idle.touch=(idle.touch??4)+dt;
  if(cue?.kind==='head')idle.nuzzle=0;
  idle.nuzzle=(idle.nuzzle??3)+dt;
  const nuzzle=idle.nuzzle<2?Math.sin(Math.PI*idle.nuzzle/2)**2:0;
  idle.nod+=.6*nuzzle;
  action.headKey+=.16*nuzzle*carry.tilt;
  const squeeze=hug?m.squeeze:0;
  idle.shift+=.58*squeeze+.28*nuzzle;
  sideExpression(idle,hug,m.squeeze||0,nuzzle,dt);
  if(!m.duration)return;
  const arm=sides[m.arm];
  if(m.kind!=='grasp')sideReach(dt,g,carry,m,arm);
  return m
 }

 function sideExpression(idle,hug,squeeze,nuzzle,dt){
  const f=idle.face??={blink:0,smile:0,next:1.8+Math.random()*2};
  f.next-=dt;
  if(f.next<-.23)f.next=2.7+Math.random()*3.2;
  const blink=f.next<0?Math.sin(Math.PI*f.next/.23)**2:0;
  const touch=1-carryBlend(.35,2.1,idle.touch);
  const rest=hug?carryBlend(.15,.8,squeeze):0;
  const closed=Math.max(nuzzle*.88,rest*.94,touch*.23);
  f.blink+=(closed-f.blink)*(1-Math.exp(-dt*6));
  f.smile+=(.045+.23*touch+.2*squeeze+.12*nuzzle-f.smile)*(1-Math.exp(-dt*5));
  extensions.sideFace={blink:Math.max(blink,f.blink),smile:f.smile}
 }

 // Direct input owns the hand until release. A brief tap while hugging
 // can answer with a squeeze without taking the arm around a second time.
 function sideMotion(carry,idle,active,cue,dt,g){
  const upper=L.a.p[1]>R.a.p[1]?0:1;
  let m=carry.restMotion;
  const hand=cue&&cue.kind!=='leg'&&cue.kind!=='head';
  if(!m||m.tilt!==carry.tilt||(!active&&m.kind&&m.kind!=='rest')){
   m=carry.restMotion={tilt:carry.tilt,time:-(active?.7:1.1)-Math.random()*1.6,duration:0}
  }
  if(hand)m=carry.restMotion={tilt:carry.tilt,time:0,duration:0};
  m.time+=dt;
  if(m.time<0)return m;
  if(!m.duration){
   m.arm=hand&&(cue.arm===0||cue.arm===1)?cue.arm:upper;
   const arm=sides[m.arm],v=carry.view,r=Math.random();
   const last=carry.lastHug;
   const again=last?.tilt===carry.tilt&&last.arm===m.arm&&carry.age-last.lastHeld<.65;
   let kind='rest';
   if(active){
    if(!hand){
     kind=r<.42?'hug':r<.72?'offer':r<.9?'caress':'pull';
     if(idle.last===kind)kind=kind==='hug'?'offer':'hug'
    }else if(m.arm!==upper||cue.kind==='finger')kind='grasp';
    else if(again||cue.kind==='place'||cue.kind==='shoulder')kind='hug';
    else if(cue.held)kind='pull';
    else if(cue.repeat)kind='caress';
    else kind=r<.2?'grasp':r<.42?'pull':r<.65?'caress':r<.84?'offer':'hug'
   }
   m.upper=len(sub(arm.a.r,arm.e.r));
   m.wrist=m.upper+len(sub(arm.e.r,arm.w.r));
   m.length=m.wrist+len(sub(arm.w.r,arm.palm.r));
   if((kind==='hug'||kind==='caress')&&dot(sub(arm.a.p,v.eye),v.forward)>m.length*1.04)kind='offer';
   m.kind=kind;idle.last=kind;m.wrap=kind==='hug';
   m.reply=!!hand;
   m.continueHug=m.wrap&&hand&&(again||cue.kind==='place');
   m.duration=kind==='rest'?2.2:kind==='grasp'?1.45:m.wrap?8+Math.random()*7:5.1+Math.random()*1.3;
   m.offset=(Math.random()-.5)*.055;
   if(kind==='rest')m.start=[arm.e.p.slice(),arm.w.p.slice(),arm.palm.p.slice()]
  }
  if(m.time>=m.duration){
   return carry.restMotion={tilt:carry.tilt,time:-.7-Math.random()*1.6,duration:0}
  }
  const t=m.time;
  m.gain=carryBlend(0,m.continueHug?.35:.97,t)*carryBlend(0,1.05,m.duration-t)*clamp(drive.strength,0,1);
  const hold=m.continueHug?.35:2.8;
  m.squeeze=carryBlend(hold,hold+.65,t)*(.62+.38*Math.cos((t-hold-.65)*1.96))*m.gain;
  if(!active)sideDrift(m,sides[m.arm],carry.view,dt,g);
  return m
 }

 function sideDrift(m,arm,v,dt,g){
  const k=m.gain;
  for(const [i,q] of [arm.e,arm.w,arm.palm].entries()){
   const target=add(m.start[i],add(mul(v.up,m.offset),mul(axes[1],.035+.018*i)));
   assist(q,target,dt,118*k,23*k,32*k,g*k)
  }
 }

 // The reclined support frame stays fixed when the player looks around.
 // Sweep the upper arm clear of the floor before crossing the rib cage.
 function sideReach(dt,g,carry,m,arm){
  const v=carry.view,shoulder=arm.a.p,L=m.length;
  const high=v.right[1]>0?v.right:mul(v.right,-1);
  const t=m.time,k=m.gain;
  const arc=m.continueHug?1:carry.prone?carryBlend(1.1,2.75,t):carryBlend(.8,2.34,t);
  const hug=m.wrap,cheek=m.kind==='caress',tight=hug?m.squeeze:0;
  const slide=cheek?.055*Math.sin((t-2.3)*3)*arc:0;
  const along=(hug?(carry.prone?-.28:-.39):cheek?-.14:-.27)+m.offset+slide;
  const center=add(v.eye,mul(v.up,along));
  const pull=(m.kind==='pull'?.135:.045)*m.squeeze;
  const depth=dot(sub(shoulder,v.eye),v.forward);
  const forward=hug?-.065+.035*tight:cheek?.135:Math.max(.19,depth-.68*L)+pull;
  const height=hug?.17-.045*tight:cheek?.245:.115;
  const palm=add(center,add(mul(v.forward,forward),mul(high,height)));
  for(const [i,q] of [arm.e,arm.w,arm.palm].entries()){
   const sweep=carry.prone?(i?-.64:-.37):0;
   const lift=carry.prone?(i?.45:.14):(i?.61:.33);
   const above=add(shoulder,add(mul(v.up,L*sweep),mul(high,L*lift)));
   let goal=palm;
   if(!i){
    goal=add(mix(shoulder,palm,.45),mul(v.up,hug?-.075:-.155));
    goal=add(goal,mul(high,hug?.06:.085))
   }else if(i===1)goal=add(palm,add(mul(v.forward,.075),mul(v.up,hug?-.02:-.055)));
   const d=sub(mix(above,goal,arc),shoulder);
   const limit=i===2?L*.97:i===1?m.wrist:m.upper;
   const aim=add(shoulder,mul(d,Math.min(1,limit/(len(d)||1))));
   assist(q,outsideEye(q,aim,v.eye),dt,230*k,32*k,27*k,g*k)
  }
  m.face=hug?center:v.eye
 }

 // Pinky first, thumb last. Use the normal finger springs and joint limits.
 function sideCurl(m,f){
  const lag=f.thumb?.115:(4-f.index)*.022,t=m.time-lag;
  const tap=m.reply?carryBlend(0,.095,t)*(1-carryBlend(.19,.47,t)):0;
  const close=m.kind==='pull'?.52:m.wrap?.34:m.kind==='offer'?.21:.09;
  const grasp=m.kind==='grasp'?carryBlend(.4,.67,t)*(1-carryBlend(.85,1.3,t))*.34:0;
  const target=grasp+.46*tap+.09*m.gain+close*m.squeeze;
  return clamp(target*(f.thumb?.62:1),0,.8)
 }
