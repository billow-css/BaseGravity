"use strict";
(()=>{
 if(!window.pad?.refresh)return;
 // Classify a gesture once using the two original hits. Captured fingers
 // stay attached even after moving beyond the current silhouette.
 const touches=new Map();
 let gesture=null,blocked=false,dual=null;
 const consume=e=>{e.preventDefault();e.stopImmediatePropagation()};
 function pair(){
  const [{p:[x,y]},{p:[u,v]}]=touches.values();
  return {x:(x+u)*.5,y:(y+v)*.5,d:Math.max(8,Math.hypot(x-u,y-v))}
 }

 let pushId=null;
 function contact(id,p){
  const nearest=cam&&!loading&&$("holdMenu").hidden&&
    (carry?{hit:sim.surface.pick(cam.eye,ray(...p))}:window.castScene.trace(cam.eye,ray(...p)));
  return {id,p,origin:p,hit:nearest?.hit,model:nearest?.owner?.r||sim,owner:nearest?.owner,prop:nearest?.prop}
 }
 function makeHandle(t){
  const [x,y]=t.p,s=sim.surface.support(t.hit),a=targetPart(x,y,t.hit,s);
  if(sim.pose.fixed.has(a))sim.pose.thaw(a);
  return {a,x,y,px:x,py:y,z:cam.project(a.p)[2],start:a.p.slice(),cam,offset:[0,0,0]}
 }

 function clearContacts(){
  rightTouch.stop();pushId=null;touches.clear();blocked=false;gesture=null;dual=null
 }
 function grabFaces(one,two){
  if(drag||!one.hit||!two.hit||one.model!==sim||two.model!==sim)return false;
  const first=jawDrag?.corner||pointer?.corner;
  if(!first)return false;
  const second=mouthTarget(...two.p,two.hit,true,first)?.corner;
  if(!second||first===second)return false;
  const a=jawDrag||faceHandle(first,...one.origin,pointer.cam);
  const b=faceHandle(second,...two.p,cam);
  jawDrag=null;releaseTouch();
  one.face=a;two.face=b;
  jawDrag=a;jawDrag.second=b;
  stage.style.cursor='move';dirty=true;return true
 }
 // Preserve both cursor targets for independent release. Only the two
 // simultaneous physical handles share the excess beyond skeletal reach.
 function spanLimit(a,b){
  const distances=new Map([[a,0]]);
  const queue=[a];
  for(let i=0;i<queue.length;i++){
   const q=queue[i];
   for(const link of sim.links){
    if(link.k!==1||link.tensionOnly)continue;
    const other=link.a===q?link.b:link.b===q?link.a:null;
    if(!other)continue;
    const d=distances.get(q)+link.l;
    if(d<(distances.get(other)??Infinity)){
     distances.set(other,d);queue.push(other)
    }
   }
  }
  return distances.get(b)??Infinity
 }
 function touchGrip(d){
  if(!d?.pair||d.arms||d.a===d.pair.a||!dual||d!==dual.root)return d;
  const delta=sub(d.pair.target,d.target),distance=len(delta);
  if(distance<=dual.reach)return d;
  const excess=mul(delta,(distance-dual.reach)*.5/distance);
  return {...d,target:add(d.target,excess),pair:{...d.pair,target:sub(d.pair.target,excess)}}
 }
 function grabBoth(one,two){
  if(sim.ball||sim.statue||!one.hit||!two.hit||one.model!==sim||two.model!==sim)return false;
  delete one.face;
  if(seeking||drag?.arms)release();
  if(!drag){
   const a=pointer?.a,patch=pointer?.contact;
   if(patch&&sim.surface.hook===patch)pointer=null;
   releaseTouch();
   const first=makeHandle(one);
   if(a)first.a=a;
   first.start=first.a.p.slice();first.z=cam.project(first.a.p)[2];
   startGrab(first,...one.p);
   sim.surface.bindGrab(first,sim.surface.hook||sim.surface.start(one.hit),first.target)
  }else if(!sim.surface.hook){
   sim.surface.bindGrab(drag,sim.surface.start(one.hit),drag.target)
  }
  drag.pair=makeHandle(two);
  updateGrip();
  sim.surface.bindSecond(drag.pair,two.hit);
  dual={first:one.id,second:two.id,root:drag,reach:spanLimit(drag.a,drag.pair.a)};
  dirty=true;updateState();return true
 }
 function liftFinger(id){
  if(drag===dual.root){
   const first=id===dual.first;
   sim.surface.dropOne(first);
   if(first)drag=drag.pair;else drag.pair=null;
   dirty=true;updateState()
  }
  dual=null
 }

 function touch(e){
  if(e.pointerType==="mouse"||e.target.closest("button,input,select"))return;
  const id=e.pointerId;
  if(e.type==="pointerleave"){e.stopImmediatePropagation();return}
  if(id===pushId){
   consume(e);
   if(e.type==="pointermove")rightTouch.move(...xy(e));
   else{
    pushId=null;
    if(e.type==="pointerup")rightTouch.finish({button:2});else rightTouch.stop()
   }
   return
  }
  if(e.type==="pointerdown"){
   if(pushId!==null||touches.size>=2||blocked){consume(e);return}
   const p=xy(e);
   if(pad.tool==="push"&&!touches.size&&rightTouch.start({button:2,target:stage,preventDefault(){}},...p)){
    consume(e);pushId=id;stage.setPointerCapture(id);return
   }
   const entry=contact(id,p);
   if((pad.tool==="lock"||pad.tool==="menu")&&!touches.size){
    consume(e);
    if(pad.tool==="menu"&&(entry.owner||entry.prop)){
     const menu=window.actorMenu;
     if(entry.prop)menu.openProp(entry.prop,e.clientX,e.clientY);
     else{window.castScene.activate(entry.owner);menu.open(entry.owner,e.clientX,e.clientY)}
    }else if(pad.tool==="lock"&&entry.hit&&!entry.model.ball){
     window.castScene.activate(entry.owner);
     lockParts(targetPart(...p,entry.hit,sim.surface.support(entry.hit)))
    }else{msg("请点选对应部位，或再次点工具取消",1400);return}
    pad.cancelTool();pad.refresh();return
   }
   touches.set(id,entry);stage.setPointerCapture(id);
   if(touches.size===2){
    consume(e);
    const [one,two]=touches.values();
    if(one.hit&&two.hit&&!seeking){
     if(one.model!==two.model||sim.statue){
      touches.delete(id);msg("双指拖动时请选同一个可动角色",1200);return
     }
     if(grabFaces(one,two)||grabBoth(one,two))return
    }
    for(const c of touches.values())delete c.face;
    gesture=pair();blocked=true;
    if(!drag?.arms&&!(player&&drag))release();else releaseTouch()
   }else if(seeking&&!drag){
    consume(e);cursor=p;nearHands();dirty=true
   }
   return
  }
  const t=touches.get(id);
  if(!t){e.stopImmediatePropagation();return}
  if(e.type==='pointermove'){
   t.p=xy(e);
   if(t.face){
    consume(e);
    if(t.model!==sim||!jawDrag)return;
    moveFace(t.face,...t.p);
    return
   }
   if(dual){
    if(drag!==dual.root){consume(e);return}
    if(id===dual.first)return;
    consume(e);
    const d=drag.pair;
    [d.px,d.py]=t.p;
    d.offset=d.cam.move(d.px-d.x,d.py-d.y,d.z);
    updateTouchTarget(d);dirty=true;return
   }
   if(!blocked)return;
   consume(e);
   if(touches.size!==2||!gesture)return;
   const b=pair(),ratio=b.d/gesture.d;
   if(!seeking&&!drag?.arms){
    stage.dispatchEvent(new WheelEvent('wheel',{deltaY:-Math.log(ratio)*1000,cancelable:true}));
    if(!drag&&!carry&&cam){
     const delta=cam.move(b.x-gesture.x,b.y-gesture.y,cam.dist);
     if(flightEye)translateEye(mul(delta,-1));else pan=add(pan,delta)
    }
   }
   dirty=true;gesture=b
  }else{
   touches.delete(id);
   if(t.face){
    consume(e);
    if(t.model!==sim||!jawDrag)return;
    t.face.corner.set(0,0);
    const other=touches.values().next().value;
    jawDrag=other?.face||null;
    if(jawDrag)delete jawDrag.second;
    else{sim.surface.jaw?.release?.();stage.style.cursor='grab'}
    dirty=true;return
   }
   if(dual){consume(e);liftFinger(id);return}
   if(blocked){
    consume(e);gesture=null;
    if(!touches.size){
     blocked=false;
     if(e.type==='pointerup')stage.onpointerup();else stage.onpointercancel()
    }
   }
  }
 }
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','pointerleave','lostpointercapture'])
  stage.addEventListener(type,touch,true);
 for(const type of ['gesturestart','gesturechange','gestureend'])stage.addEventListener(type,consume,{capture:true,passive:false});

 Object.assign(pad,{touchGrip,clearContacts});
 // Liver has an independent camera. Stop the first orbit/drag when pinch starts.
 const fingers=new Map();
 let pinching=false,distance=0;
 function liver(e){
  if(e.pointerType==="mouse"||e.target.id!=="lvOverlay")return;
  const id=e.pointerId,el=e.target;
  if(e.type==="pointerdown"){
   if(fingers.size>=2){consume(e);return}
   fingers.set(id,[e.clientX,e.clientY]);el.setPointerCapture(id);
   if(fingers.size===2){pinching=true;el.onpointercancel?.()}
  }else if(e.type==="pointermove"){
   if(!fingers.has(id))return;
   fingers.set(id,[e.clientX,e.clientY])
  }else fingers.delete(id);
  if(!pinching)return;
  consume(e);
  if(fingers.size===2){
   const [[x,y],[u,v]]=fingers.values();
   const d=Math.max(10,Math.hypot(x-u,y-v));
   if(distance)el.dispatchEvent(new WheelEvent("wheel",{deltaY:1000*Math.log(distance/d),cancelable:true}));
   distance=d
  }else{
   distance=0;if(!fingers.size)pinching=false
  }
 }
 for(const type of ["pointerdown","pointermove","pointerup","pointercancel","lostpointercapture"])
  document.addEventListener(type,liver,true);
})();
