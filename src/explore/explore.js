'use strict';
// Explore shares the existing world clock, grip and pointer capture. No
// independent animation loop and no copy of the player's physics state.
function installExplore(scene,reticle,workspace){
 const hud=exploreHUD(reticle),hands=exploreHands(),names=['wave','nod','reach','hug'];
 let actor=null,cue=null,wheel=null,grip=null,nearest=null;
 let config=null,script=null,wasNear=false,veto=false,rule=null,passive=false;
 const fallback=liverRules.normalize();
 const selected=()=>scene.actors.find(a=>a.r===sim);
 function reading(){
  const delta=sub(cam.eye,sim.trunk.chest.p),toward=unit(delta);
  const facing=dot(toward,sim.trunk.torso()[2])>=.24,near=inRange(sim,inviteRange);
  let visible=false;
  if(near){
   const {owner,prop}=scene.trace(cam.eye,mul(toward,-1));
   visible=!prop&&(!owner||owner.r===sim)
  }
  return {...nerveMotion.state(sim,cue,drag,now),distance:len(delta),near,visible,facing,seeking,wheel:!!wheel}
 }
 function stopScript(){
  script?.stop();script=rule=null;passive=false
 }
 function available(){
  return running&&!manual()&&+$('grav').value>0&&!sim.noGravity&&
   (passive||script?.native||sim.drive.enabled&&window.worldKernel?.using(sim))&&sim.action?.response!==false
 }
 function program(){
  if(veto||!available()||!ready()||config?.enabled===false)return null;
  if(script)return script;
  const a=selected(),profile=config||fallback;
  const host=script=nerveScriptHost((type,text)=>{if(type==='错误')console.warn('Explore',text)},(op,args)=>{
   if(host!==script||a.r!==sim||!ready()||!available()||grip!==drag)return;
   if(op==='interrupt')return clearCue();
   if(op==='gesture')return start(args,rule?.event==='linked',rule||{});
   nerveControl(op,args,{a,grip,cue,host,reading,interrupt:clearCue,
    install(move){cue=move;sim.extensions.exploreMotion=move.sample},
    drive(on){passive=!on;driveUI()}
   })
  },on=>{if(!on&&host===script)clearCue()});
  const {src,options}=nervePrograms.program(profile,s=>liverRules.allowed(actor.assetId,s),
   reading(),i=>{rule=profile.rules[i]});
  options.channels=nerveMotion.available(a);
  options.binding={a,scene,...liverRules.resources(actor.assetId),renderer:window.gpu||((typeof gpu!=='undefined')?gpu:null)};
  host.run(src,null,options);return host
 }
 function input(kind){program()?.send(kind,'input',reading())}
 let inviteRange=0;
 let seen=0,scanAt=0,playerMotion=null;
 const ready=()=>!!(player&&sim&&!sim.ball&&!sim.statue&&window.povMouse.active&&!carry&&!loading&&!workspace.povPanel&&
  !window.studio?.editing&&$('holdMenu').hidden&&$('actorMenu').hidden);
 const manual=()=>!!(pointer||fingerDrag||jawDrag||orbit||rightTouch.held||window.petHand?.held||
  palmPins.size||drag&&!drag.arms);
 const capable=()=>running&&window.worldKernel?.using(sim)&&exploreCanAnswer(sim,drag)&&
  !manual()&&+$('grav').value>0&&!sim.noGravity;
 const nameOf=r=>scene.actors.find(a=>a.r===r)?.model.name||'角色';
 function cancel(){
  if(!wheel)return false;
  wheel=null;hud.wheel(null);return true
 }
 function clearCue(){
  if(cue&&actor?.extensions.exploreMotion===cue.sample)delete actor.extensions.exploreMotion;
  cue?.clear?.();cue=null
 }
 function reset(){
  cancel();clearCue();stopScript();config=null;wasNear=false;actor=grip=nearest=playerMotion=null;
  veto=false;scanAt=0;hud.clear();hands.hide()
 }
 function leave(){if(actor||wheel){reset();dirty=true}}
 function start(kind,fromNPC=false,rule){
  clearCue();
  if(!capable())return false;
  const move=exploreGesture(sim,kind,drag,cam.eye,rule);
  if(!move)return false;
  move.initiated=fromNPC;
  cue=move;
  sim.extensions.exploreMotion=move.sample;
  return true
 }
 // Explicit button presses only. Scene scripts can own the reply by
 // cancelling the event; never silently switch a passive actor to active.
 function send(kind,receiver){
  if(!ready()||manual()||!receiver||receiver!==sim||!names.includes(kind))return;
  const heldArm=drag?.arms?.[0],wave=!!(cue&&!cue.answered&&
   (cue.kind==='wave'&&cue.initiated||rule?.event==='linked'&&rule.action==='wave'));
  if(!running){hud.note('已暂停');return}
  if(drag?.pair||heldArm&&(kind==='hug'||kind==='reach')){
   hud.note('需松开 G');return
  }
  const side=heldArm?-drag.sign:1;
  playerMotion={kind,start:now,side};
  const request=new CustomEvent('basegravity:gesture',{cancelable:true,detail:{
   actor:scene.actors.find(a=>a.r===receiver),gesture:kind,grip:!!heldArm,responding:wave
  }});
  const useDefault=window.dispatchEvent(request);
  if(sim!==receiver||!ready())return;
  if(!useDefault){stopScript();clearCue();veto=true;return}
  if(wave&&kind==='wave')cue.answered=true;
  veto=false;input(kind)
 }
 // Resolve a distinct character only on a deliberate key press. Idle
 // approach is limited to the active actor, and never changes selection.
 function target(){
  if(drag?.arms)return sim;
  const {owner,prop}=scene.trace(cam.eye,cam.forwardV);
  if(prop)return null;
  const r=owner?.r||sim;
  return r&&!r.ball&&!r.statue&&inRange(r)?r:null
 }
 function inRange(r,limit=0){
  const rules=r===actor?config:liverRules.read(scene.actors.find(a=>a.r===r)?.profile?.behavior);
  if(rules?.enabled)for(const rule of rules.rules){
   if(rule.enabled&&names.includes(rule.event))limit=Math.max(limit,rule.range)
  }
  const v=sub(r.trunk.chest.p,cam.eye),d=len(v);
  return d<Math.max(2.65,r.height*1.65,limit)&&dot(v,cam.forwardV)>.62*d
 }
 function open(){
  if(!wheel||wheel.open)return;
  wheel.open=true;
  hud.wheel(wheel,nameOf(wheel.actor),drag?.arms?.length||0)
 }
 function move(dx,dy){
  if(!wheel)return false;
  if(!wheel.open&&performance.now()-wheel.start>=220)open();
  const m=wheel;
  m.x+=dx;m.y+=dy;
  const d=Math.hypot(m.x,m.y);
  if(d>100){m.x*=100/d;m.y*=100/d}
  const choice=d<13?-1:Math.abs(m.x)>Math.abs(m.y)?m.x>0?1:3:m.y>0?2:0;
  if(choice!==m.choice){
   m.choice=choice;
   if(m.open)hud.wheel(m,nameOf(m.actor),drag?.arms?.length||0)
  }
  return true
 }
 function onKey(e){
  if(e.code!=='KeyE'||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||e.target!==stage||
    !ready()||manual()||held.has(turnCode)||document.body.classList.contains('clean'))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.repeat||wheel)return;
  syncActor();
  const r=target();
  if(!r){hud.note('无目标');return}
  wheel={actor:r,origin:sim,grip:drag,start:performance.now(),choice:-1,x:0,y:0,open:false}
 }
 window.addEventListener('keydown',onKey,true);
 window.addEventListener('keyup',e=>{
  if(e.code!=='KeyE'||!wheel)return;
  const m=wheel;
  cancel();
  if(m.origin!==sim||m.grip!==drag||!ready()||manual()||e.target!==stage||
     (!drag&&!inRange(m.actor)))return;
  const kind=m.open?names[m.choice]:performance.now()-m.start<220?'wave':null;
  if(!kind)return;
  if(m.actor!==sim){
   const next=scene.actors.find(a=>a.r===m.actor);
   if(!next)return;
   scene.activate(next);syncActor()
  }
  send(kind,m.actor)
 },true);
 // A click while the wheel is open must not start a grip or freeze a joint.
 for(const type of ['pointerdown','mousedown','wheel'])window.addEventListener(type,e=>{
  if(!wheel?.open||!stage.contains(e.target))return;
  e.preventDefault();e.stopImmediatePropagation()
 },{capture:true,passive:false});
 stage.addEventListener('blur',cancel);
 function syncActor(){
  const profile=liverRules.read(scene.actors.find(a=>a.r===sim)?.profile?.behavior);
  if(sim!==actor||now<seen||profile!==config){
   reset();actor=sim;config=profile;
   inviteRange=Math.max(0,...(profile||fallback).rules.filter(r=>r.enabled&&r.event==='near').map(r=>r.range))
  }
  seen=now
 }
 function tick(t){
  if(!ready()||!cam){leave();return}
  syncActor();
  const next=drag?.arms?drag:null;
  const changed=grip!==next;
  if(changed){
   cancel();if(script?.native)stopScript();clearCue();playerMotion=null;veto=false;grip=next
  }
  const near=inRange(sim,inviteRange);
  if(wheel&&(wheel.grip!==drag||manual()||!grip&&!inRange(wheel.actor)))cancel();
  if(wheel&&t-wheel.start>=220)open();
  if(cue&&(cue.age>=cue.duration||cue.grip!==drag||!capable()))clearCue();
  if(!available())stopScript();
  else{
   if(changed)input(grip?'linked':'release');
   else if(near&&!wasNear&&!grip)input('near');
   if(!near&&!grip&&wasNear){veto=false;input('leave')}
   program()?.tick(now,reading)
  }
  wasNear=near;
  if(playerMotion&&now-playerMotion.start>1.55)playerMotion=null;
  if(t>=scanAt){
   scanAt=t+66;
   nearest=(!manual()&&!grip&&canLead())?aimedHand(cam,cam.w/2,cam.h/2):null
  }
  hud.update(!!grip,!!nearest&&!grip&&!manual()&&!wheel?.open,seeking)
 }
 function pose(view){
  if(player&&actor===sim&&!carry&&window.povMouse.active)
   hands.update(view,drag?.arms?drag:null,playerMotion);
  else hands.hide()
 }
 return {tick,move,cancel,leave,pose}
}
