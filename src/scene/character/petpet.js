"use strict";
// The right hand owns a surface contact, never a skeletal drag. Screen
// coordinates are CSS pixels for both pointer lock and the free carry cursor.
function makePetHand(){
 // Keep file:// images off the renderer and picking canvases.
 const sprite=document.createElement('div');
 sprite.id='petSprite';sprite.hidden=true;sprite.setAttribute('aria-hidden','true');
 stage.append(sprite);
 const frames=Array.from({length:10},(_,i)=>{
  const image=new Image();image.hidden=true;image.alt='';image.draggable=false;
  image.src='src/assets/interaction/pet'+i+'.gif';sprite.append(image);return image
 });
 const sounds=Array.from({length:3},(_,i)=>{
  const audio=new Audio('src/assets/interaction/tap'+i+'.ogg');audio.preload='auto';return audio
 });
 let gesture=null,lastSound=-Infinity,next=0;
 const volume=document.createElement('input');
 volume.type='range';volume.min=0;volume.max=100;volume.value=60;volume.id='petVolume';
 const label=document.createElement('label');label.className='row';label.htmlFor=volume.id;
 const amount=document.createElement('output');
 label.append('轻拍音量',amount);$('probePanel').append(label,volume);
 try{volume.value=localStorage.getItem('pmx-pet-volume')??60}catch{}
 const update=()=>amount.textContent=volume.value+'%';
 volume.oninput=()=>{update();try{localStorage.setItem('pmx-pet-volume',volume.value)}catch{}};
 update();
 function tap(now,soft){
  if(!+volume.value||now-lastSound<(soft?170:60))return;
  lastSound=now;
  const sound=sounds[next++%sounds.length];
  sound.volume=+volume.value*(soft?.003:.008);
  sound.playbackRate=(soft?.91:1)+.035*(next%3);
  sound.currentTime=0;
  sound.play().catch(()=>{})
 }
 function stop(){
  if(!gesture)return;
  const {surface}=gesture;
  if(surface.hook?.pet){surface.end();settling=.85}
  gesture=null;sprite.hidden=true;stage.classList.remove('petting');dirty=true
 }
 function touch(surface,hit,pressure){
  if(surface.hook)surface.slide(hit);else surface.start(hit);
  surface.hook.pet=true;
  surface.hook.pressureScale=pressure;
  surface.hook.palm=null
 }
 function start(x,y,relative){
  if(!player||!cam||sim.ball||drag||pointer||jawDrag||fingerDrag||seeking||orbit||
    !$('holdMenu').hidden||carry&&(!carry.attached||carry.lowering))return false;
  stop();
  cam=camera();
  const scene=window.castScene;
  const {hit,owner}=scene.trace(cam.eye,ray(x,y));
  if(!hit||!owner||carry&&owner.r!==sim||!owner.r.surface.petTarget(hit))return false;
  if(!carry)scene.activate(owner);
  const surface=sim.surface,now=performance.now();
  handAt=null;mouthHover=null;
  gesture={surface,relative,carry,x,y,depth:hit.d,start:now,sample:now,up:null,
   distance:0,moved:0,lastMove:now,frame:0,visible:true};
  touch(surface,hit,.24);tap(now,false);
  stage.classList.add('petting');dirty=true;return true
 }
 function move(x,y){
  const p=gesture;
  if(!p||p.up!==null)return false;
  const dx=x-p.x,dy=y-p.y,d=Math.hypot(dx,dy);
  if(d>0){
   p.moved+=d;p.lastMove=performance.now();p.x=x;p.y=y;dirty=true
  }
  return true
 }
 function lift(){
  if(!gesture||gesture.up!==null)return;
  gesture.up=Math.max(gesture.start+115,performance.now());
  dirty=true
 }
 function tick(t){
  const p=gesture;
  if(!p)return;
  if(!player||p.surface!==sim.surface||carry!==p.carry||drag||pointer||jawDrag||fingerDrag||
     p.relative&&!window.povMouse?.active||!$('holdMenu').hidden)return stop();
  const age=Math.max(0,t-p.start),s=p.surface;
  if(p.up!==null&&t>=p.up){
   if(s.hook?.pet){s.end();settling=.85}
   if(t-p.up>=112)return stop();
   p.frame=Math.min(9,6+Math.floor((t-p.up)/28))
  }else{
   // Resample only once per tick. A missed ray lifts the hand; never
   // continue to rub an occluded part or switch to the actor behind it.
   if(p.moved>0||running&&age>110&&t-p.sample>=42){
    cam=camera();p.sample=t;
    const {hit,owner}=window.castScene.trace(cam.eye,ray(p.x,p.y));
    p.visible=!!hit&&owner?.r===sim&&s.petTarget(hit);
    stage.classList.toggle('petting',p.visible);
    if(p.visible){
     if(s.hook&&Math.abs(hit.d-p.depth)>.18)s.end();
     p.depth=hit.d;touch(s,hit,.095);
     p.distance+=p.moved;
     if(p.distance>=38&&t-lastSound>=170){tap(t,true);p.distance=0}
    }else{
     if(s.hook?.pet)s.end();
     p.distance=0
    }
    p.moved=0
   }
   if(s.hook?.pet)s.hook.pressureScale=age<100?.24:t-p.lastMove<100?.105:.035;
   p.frame=age<120?Math.floor(age/21):t-p.lastMove<110?4+Math.floor((age-120)/50)%4:5
  }
  dirty=true
 }
 function draw(){
  const p=gesture;if(!p)return;
  // Pin the contact frame to the head silhouette, independently of
  // the cursor sampling the soft surface. Projection uses CSS pixels.
  const [x,y,z,f]=cam.project(sim.top.p);
  sprite.hidden=!p.visible||z<.025;
  if(sprite.hidden)return;
  for(let i=0;i<frames.length;i++)frames[i].hidden=i!==p.frame;
  const radius=sim.top.radius*f;
  const size=clamp(radius*4.2,180,Math.min(460,stage.clientWidth*.64,stage.clientHeight*.74));
  const crown=y-radius*.94;
  sprite.style.width=size+'px';
  sprite.style.opacity=p.up===null?1:clamp((p.up+112-performance.now())/65,0,1);
  sprite.style.transform='translate('+(x-size*.72)+'px,'+(crown-size*.41)+'px)'
 }
 return {start,move,lift,stop,tick,draw,get active(){return !!gesture},
  get held(){return !!gesture&&gesture.up===null}}
}
