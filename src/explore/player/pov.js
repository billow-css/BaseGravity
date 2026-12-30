"use strict";
function installPovMouse(reticle,clearPanel,refresh){
 if(window.pad?.direct)return {active:false,enter(){},leave(){},sync(){},resize(){}};
 let active=false,pending=false,free=false,press=false,x=0,y=0;
 let serial=0,nativeSession=0,webPromise=false;
 const desktop=!!window.BGBundle?.platform;
 const tether=document.createElement('span');
 tether.className='faceTether';tether.hidden=true;reticle.append(tether);
 const editingDetail=()=>jawDrag||fingerDrag||pointer?.digit||pointer?.contact?.faceControl;
 function showDetailCursor(){
  const dx=x-stage.clientWidth/2,dy=y-stage.clientHeight/2;
  const distance=Math.hypot(dx,dy);
  tether.hidden=distance<3;
  tether.style.width=distance+'px';
  tether.style.transform='rotate('+Math.atan2(dy,dx)+'rad)'
 }
 const webLocked=()=>document.pointerLockElement===stage;
 const locked=()=>webLocked()||!!nativeSession&&active;
 const ready=()=>player&&!carry&&$('holdMenu').hidden&&clearPanel();
 function centre(){
  x=stage.clientWidth/2;y=stage.clientHeight/2;cursor=[x,y];
  tether.hidden=true;reticle.style.left=reticle.style.top='50%'
 }
 function leave(){
  window.explore?.leave();
  if(nativeSession){
   const session=nativeSession;nativeSession=0;
   window.BGDesktop.captureMouse(session,null).catch(()=>{})
  }
  if(active||pending){
   active=pending=free=press=webPromise=false;
   held.clear();release();cursor=null
  }
  if(webLocked())document.exitPointerLock();
  tether.hidden=true;reticle.hidden=true;stage.classList.remove('aiming')
 }
 function sync(){
  if(!ready()||desktop&&active&&!locked()){if(active||pending||locked())leave();return}
  if(!editingDetail())tether.hidden=true;
  reticle.hidden=!active;
  stage.classList.toggle('aiming',active)
 }
 function fallback(){
  if(!pending||nativeSession||!ready())return;
  // A toolbar or native menu click need not count as WebView user activation.
  // Keep the cursor visible until a real click can acquire pointer lock.
  if(desktop){leave();refresh();return}
  pending=false;active=free=true;centre();refresh()
 }
 async function enterNative(session){
  const rect=stage.getBoundingClientRect();
  const point={x:(rect.left+rect.width/2)/innerWidth,y:(rect.top+rect.height/2)/innerHeight};
  let captured=false;
  try{captured=await window.BGDesktop.captureMouse(session,point)}catch{}
  // A panel, blur or a later session may have superseded the request.
  if(nativeSession!==session)return;
  if(!captured||!ready())leave();
  else{pending=false;active=true;centre()}
  refresh()
 }
 function nativeLost(session){
  if(!nativeSession||session!==nativeSession)return;
  nativeSession=0;leave();refresh()
 }
 function nativeMotion(session,movementX,movementY){
  if(!nativeSession||session!==nativeSession)return false;
  if(active)motion({movementX,movementY});
  return true
 }
 function enter(){
  if(!ready()||pending||active)return;
  pending=true;centre();
  if(window.BGDesktop?.captureMouse){
   nativeSession=++serial;enterNative(nativeSession);return
  }
  if(!stage.requestPointerLock){fallback();return}
  const request=++serial;
  try{
   const result=stage.requestPointerLock();
   webPromise=!!result?.catch;
   result?.catch(()=>{if(request===serial)fallback()})
  }catch{fallback()}
 }
 document.addEventListener('pointerlockerror',()=>{if(!webPromise)fallback()});
 document.addEventListener('pointerlockchange',()=>{
  if(nativeSession){if(webLocked())document.exitPointerLock();return}
  if(webLocked()){
   if(!ready()||(!pending&&!active)){document.exitPointerLock();return}
   pending=free=webPromise=false;active=true;centre()
  }else if(active&&!free)leave();
  refresh()
 });
 // Wait for a lone Alt release so recording and screenshots keep the grip.
 let alt=null;
 const releaseAlt=()=>{alt=null;if(active||pending){leave();refresh()}};
 window.addEventListener('blur',releaseAlt);
 window.addEventListener('pagehide',releaseAlt);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseAlt()});
 window.addEventListener('keydown',e=>{
  if(e.code==='AltLeft'||e.code==='AltRight'){
   if(active||pending){e.preventDefault();if(!e.repeat)alt=e.code}
  }else if(e.altKey)alt=null
 },true);
 window.addEventListener('keyup',e=>{if(e.code===alt)releaseAlt()},true);
 document.addEventListener('pointerdown',e=>{if(e.altKey&&e.button===2)releaseAlt()},true);
 const down=stage.onpointerdown,move=stage.onpointermove,up=stage.onpointerup;
 const event=()=>{
  const box=stage.getBoundingClientRect();
  return {clientX:box.left+x*box.width/stage.clientWidth,clientY:box.top+y*box.height/stage.clientHeight,
   button:0,target:stage,pointerType:'mouse'}
 };
 function grab(){
  rightTouch.stop();
  if(press)return;
  centre();cam=camera();down(event());
  press=!!(pointer||fingerDrag||jawDrag||(drag&&!drag.arms));
  if(orbit)orbit=null
 }
 function motion(e){
  if(!ready()||!active)return;
  let dx=e.movementX||0,dy=e.movementY||0;
  if(window.explore?.move(dx,dy))return;
  if(press&&!drag&&!pointer&&!jawDrag&&!fingerDrag)press=false;
  if(press&&!drag?.crosshair){
   x=clamp(x+dx,0,stage.clientWidth);y=clamp(y+dy,0,stage.clientHeight);
   move(event());
   if(!drag?.crosshair){
    if(editingDetail()){
     reticle.style.left=reticle.style.top='50%';showDetailCursor()
    }else{
     tether.hidden=true;reticle.style.left=x+'px';reticle.style.top=y+'px'
    }
    return
   }
   dx=x-stage.clientWidth/2;dy=y-stage.clientHeight/2
  }
  centre();
  if(drag?.crosshair&&drag.turning){
   drag.px+=dx;drag.py+=dy;
   drag.rotation.yaw=(drag.px-drag.turnX)*Math.PI/240;
   drag.rotation.pitch=(drag.py-drag.turnY)*Math.PI/240;
   dirty=true;return
  }
  yaw-=dx*.0025;pitch=clamp(pitch+dy*.0025,-1.55,1.55);
  dirty=true;cam=camera();
  if(rightTouch.relative)rightTouch.move(x,y);
  if(drag?.crosshair)updateGrip()
 }
 function drop(){
  if(press){press=false;up();centre()}
 }
 window.addEventListener('pointercancel',()=>{if(press){press=false;centre()}});
 // Native lock guarantees mouse events. Ignore duplicate pointer events.
 stage.onpointerdown=e=>{
  if(e.button===4&&player){
   if(!locked())e.preventDefault();
   if(!locked()&&active&&ready()&&!e.altKey)nudgeAtReticle();
   return
  }
  if(!ready()||e.target.closest('button'))return down(e);
  if(!active&&e.button!==0)return;
  if(!active){stage.focus({preventScroll:true});enter();return}
  if(free&&e.button===2&&!press){centre();rightTouch.start(e,x,y,centre);return}
  if(free&&e.button===0){stage.setPointerCapture(e.pointerId);grab()}
 };
 stage.onpointermove=e=>{
  if(!ready())return move(e);
  if(free)motion(e)
 };
 stage.onpointerup=e=>{
  if(e.button===4&&player)return;
  if(!ready())return up(e);
  if(free)drop()
 };
 document.addEventListener('mousedown',e=>{
  if(!locked()||!active)return;
  if(e.button===4){e.preventDefault();if(ready()&&!e.altKey)nudgeAtReticle();return}
  if(e.button===2&&ready()&&!press){centre();rightTouch.start(e,x,y,centre);return}
  if(e.button===0)grab()
 });
 document.addEventListener('mousemove',e=>{if(webLocked()&&!nativeSession)motion(e)});
 document.addEventListener('mouseup',e=>{if(locked()&&e.button===0)drop()});
 for(const type of ['mouseup','auxclick'])document.addEventListener(type,e=>{
  if(e.button===4&&active&&player)e.preventDefault()
 },true);
 return {enter,leave,sync,nativeLost,nativeMotion,resize(){if(active&&!press)centre()},get active(){return active}}
}
