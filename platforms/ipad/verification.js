"use strict";
(async()=>{
 if(!window.verifyPad)return;
 const result={errors:window.padErrors,checks:{},size:[innerWidth,innerHeight]};
 const wait=n=>new Promise(r=>setTimeout(r,n));
 const check=(k,v)=>{result.checks[k]=!!v};
 const until=async test=>{
  for(let n=0;n<30&&!test();n++)await wait(60)
 };
 function gestures(){
  draw();
  const rect=stage.getBoundingClientRect(),capture=stage.setPointerCapture;
  function send(type,id,[x,y]){
   stage.dispatchEvent(new PointerEvent("pointer"+type,{pointerId:id,pointerType:"touch",button:0,bubbles:true,
    clientX:rect.left+x*rect.width/cam.w,clientY:rect.top+y*rect.height/cam.h,cancelable:true}));
  }
  const arm=sim.limits.filter(l=>!l.isLeg);
  const [a,b]=arm.map(l=>cam.project(l.c.p));
  const one=[a[0]-13,a[1]+9],two=[b[0]+17,b[1]-10];
  // Synthetic events have no platform pointer IDs. Only bypass native capture in this isolated run.
  stage.setPointerCapture=()=>{};
  try{
   send("down",1,a);send("down",2,b);send("move",1,one);send("move",2,two);
   check("dual",drag?.pair&&drag.a!==drag.pair.a&&pad.touchGrip(drag).pair.target.every(Number.isFinite));
   const part=drag?.pair?.a;
   send("up",1,one);send("move",2,b);
   check("independentRelease",!!part&&drag?.a===part&&!drag.pair);
   send("up",2,b);
   check("released",!pointer&&!drag&&!orbit);
   send("down",3,a);send("move",3,[a[0]+22,a[1]+12]);
   stage.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyE",bubbles:true}));
   check("rotate",drag?.turning);
   stage.dispatchEvent(new KeyboardEvent("keyup",{code:"KeyE",bubbles:true}));
   $("lockPad").click();send("up",3,a);
   check("locked",sim.pose.locks.size>0&&!drag);
   $("thawPad").click();check("thawed",!sim.pose.locks.size);
   $("pushPad").click();send("down",4,a);check("push",rightTouch.held);
   send("move",4,one);send("up",4,one);$("pushPad").click();
   $("menuPad").click();send("down",5,b);send("up",5,b);
   check("menu",!$("actorMenu").hidden);window.actorMenu.close();
   const [u,v,,s]=cam.project(sim.top.p);
   const points=[];
   for(const sign of [-1,1]){
    outer:for(const dy of [0,.03,-.03,.06,-.06,.09,-.09,.12]){
     for(const dx of [.045,.07,.02,.095]){
      const p=[u+sign*s*dx,v+s*dy],hit=sim.surface.pick(cam.eye,ray(...p));
      if(mouthTarget(...p,hit,true,points[0]?.c)){
       points.push({p,c:mouthTarget(...p,hit,true,points[0]?.c).corner});break outer
      }
     }
    }
   }
   if(points.length===2){
    const [l,r]=points.map(t=>t.p);
    send("down",6,l);send("down",7,r);send("move",6,[l[0]-6,l[1]]);send("move",7,[r[0]+6,r[1]]);
    check("dualFace",jawDrag?.second?.corner&&jawDrag.corner);
    send("up",7,r);send("up",6,l);check("faceRelease",!jawDrag&&!drag)
   }
  }finally{stage.setPointerCapture=capture;pad.interrupt();mode(false)}
 }
 const test=async()=>{
  await wait(550);
  check("webgl",cam&&gpu&&world.width>0);
  check("touch",pad.touchGrip&&pad.interrupt&&!!$("padUI"));
  check("bridge",window.padFiles);
  check("assets",window.modelLibrary&&await libraryStorage().list());
  check("work",!player&&$("clipTransport").clientHeight>0);
  $("prefs").click();await wait(100);
  if(window.padSnapshot)await window.padSnapshot("prefs");
  check("rightSettings",$("padScale").clientHeight&&$("utility").getBoundingClientRect().left>stage.getBoundingClientRect().left);
  $("prefs").click();
  $("roster").click();await wait(100);
  check("library",!$("utility").hidden&&$("imports").clientWidth);
  if(window.padSnapshot)await window.padSnapshot("cast");
  $("roster").click();
  $("do-playerToggle").click();await until(()=>$("lookPad").clientWidth);
  result.explore=[player,$("clipTransport").clientHeight,$("lookPad").clientWidth];
  if(window.padSnapshot)await window.padSnapshot("explore");
  check("explore",player&&$("clipTransport").clientHeight===0&&$("lookPad").clientWidth);
  $("flightMode").click();await until(()=>!$("lookPad").clientWidth);
  check("reset",!player&&$("clipTransport").clientWidth);
  for(let i=0;i<pad.presets.length;i++){
   await pad.loadPreset(i,false);
   mode(false);
   await wait(200);
   check("actor"+i,!sim.ball&&sim.drive&&window.castScene.actors.length===1&&!window.studio.editing);
   if(!result.checks["actor"+i])throw Error("无法放入角色 "+i+" "+$("msg").textContent);
   await until(()=>!$("drivePad").disabled);
   if(window.padSnapshot&&!i)await window.padSnapshot("work");
   if(i===0)gestures();
   $("drivePad").click();await until(()=>window.worldKernel?.using(sim));
   check("active"+i,sim.drive.enabled&&window.worldKernel?.using(sim));
   $("drivePad").click();mode(false);
   check("passive"+i,!sim.drive.enabled);
  }
 };
 try{await Promise.race([test(),wait(55000).then(()=>{throw Error("timeout")})])}
 catch(e){result.failure=String(e)+" "+String(e.stack||"").slice(0,420)}
 result.ok=!result.failure&&!result.errors.length&&Object.values(result.checks).every(Boolean);
 window.webkit.messageHandlers.padHost.postMessage({op:"verification",result:JSON.stringify(result)});
})();
