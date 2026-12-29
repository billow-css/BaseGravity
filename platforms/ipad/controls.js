"use strict";
(()=>{
 if(!window.castScene||!$("viewportTools"))return;
 const root=document.body;
 root.classList.add("tablet");
 const ui=document.createElement("div");
 ui.id="padUI";
 const paths={
  rotate:"M19 4v6h-6M19 10a8 8 0 1 0 0 6M9 11l3-3 3 3m-3-2v7",
  lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  thaw:"M4 10h14v11H4zM8 10V7a5 5 0 0 1 10 0M11 14v3",
  push:"M13 6V4a1.5 1.5 0 0 0-3 0v10L6 10a1.7 1.7 0 0 0-2 2l5 8q1 1 3 1h4q5 0 5-6v-4q0-3-3-3l-5-2v6",
  menu:"M3 4h18v13H10l-5 4v-4H3zM7 10h.1M12 10h.1M17 10h.1",
  undo:"M8 5 3 10l5 5M3 10h11q6 0 6 6v3",
  drive:"M12 2a2 2 0 1 0 .1 0M4 8l8 2 8-2m-8 2v4l-5 7m5-7 5 7",
  view:"M2 12Q12-3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  rise:"M5 14l7-7 7 7",sink:"M5 10l7 7 7-7",
  look:"M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M9 12h6M12 9v6",
  hands:"M12 7Q4 0 2 9q-1 5 10 12 11-7 10-12-2-9-10-2Z"
 };
 function btn(id,icon,caption){
  return '<button id="'+id+'Pad" aria-label="'+caption+'" title="'+caption+'">'+
   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[icon]+'"/></svg><span>'+caption+'</span></button>'
 }
 function trackLabel(id,caption,input,out="",value=""){
  return '<label id="'+id+'">'+caption+'<input type="range" id="'+input+'">'+(out?'<output id="'+out+'">'+value+'</output>':'')+'</label>'
 }
 ui.innerHTML='<div id="padActions">'+btn('rotate','rotate','旋转')+btn('lock','lock','固定')+btn('thaw','thaw','解冻')+
   btn('push','push','推压')+btn('menu','menu','对象')+'</div>'+
   '<div id="stick" aria-label="移动摇杆"><i></i></div><div id="padMotion">'+btn('rise','rise','上升')+btn('sink','sink','下降')+'</div>'+
   btn('look','look','视角')+
   '<div id="distanceControls" hidden>'+trackLabel('spacingPad','间距','spacingInput','distancePad','26 cm')+
   trackLabel('depthPad','手距','depthInput','handDistance','33 cm')+trackLabel('approachPad','远近','approachInput')+'</div>'+
   '<div id="padDepth" hidden>'+trackLabel("grabPad","抓取远近","grabInput")+'</div>';
 stage.parentNode.append(ui);
 const head=document.querySelector("header"),tools=head.querySelector(".tools");
 const shortcuts=document.createElement("nav");
 shortcuts.id="padNav";shortcuts.innerHTML=btn("drive","drive","主动")+btn("undo","undo","撤销")+btn("display","view","显示");
 shortcuts.prepend($("sceneSwitch"),$("roster"));
 shortcuts.append($("prefs"));tools.before(shortcuts);
 const fly=document.createElement("div");
 fly.id="displayPanel";fly.hidden=true;root.append(fly);
 fly.append($("viewportTools"),$("guide"));
 $("displayPad").onclick=()=>{fly.hidden=!fly.hidden;press("displayPad",!fly.hidden)};
 document.addEventListener("pointerdown",e=>{
  if(!fly.hidden&&!fly.contains(e.target)&&!$("displayPad").contains(e.target)){
   fly.hidden=true;press("displayPad",false)
  }
 },true);
 fly.addEventListener("click",e=>{if(e.target.closest("#hideUI,#guide"))fly.hidden=true});
 $("emptyScene").querySelector("small").textContent="可从「文件」导入模型或整个文件夹";
 $("exploreKeys").insertAdjacentHTML("beforeend",'<small>轻触互动 · 拖动空白处转向</small>'+
   '<button id="leftPad">左侧</button><button id="rightPad">右侧</button><button id="leadPad">牵手</button><button id="carryPad">互动</button>');
 $("shortcutGuide").insertAdjacentHTML("afterbegin",'<div id="padGuide"><h2>触控</h2><p>一指拖动角色，双指落在同一角色上可分别拉动两个部位，也能捏表情。双指在空白处合拢或张开调整远近，同时移动可平移视角。</p><p>抓住后按住旋转再拖动，或点固定。也可以先点固定再选部位。点对象后再点角色或道具，打开操作菜单。</p><p>推压模式下轻点施力，按住滑动抚触。再次点推压退出。Explore 中点牵手再选手掌。按住视角滑动转头，轻点回正。</p></div>');
 const opts=document.createElement("div");
 opts.id="padSettings";
 opts.innerHTML='<h2>iPad 操作</h2><label class="row">视口清晰度<select id="padScale"><option value="1">流畅</option><option value="1.5">均衡</option><option value="2">精细</option></select></label><label class="row">左右手布局互换<input id="padMirror" type="checkbox"></label><label class="row">显示工具文字<input id="padLabels" type="checkbox"></label>';
 const prefs=$("studioTheme").closest("section");
 prefs.prepend(opts);
 const scale=$("padScale"),mirror=$("padMirror"),labels=$("padLabels");
 scale.value="1.5";labels.checked=true;
 try{
  const data=JSON.parse(localStorage.getItem("bg.tablet")||"{}");
  if([1,1.5,2].includes(data.scale))scale.value=data.scale;
  mirror.checked=!!data.mirror;labels.checked=data.labels!==false
 }catch{}
 function configure(){
  pad.maxDpr=+scale.value;root.classList.toggle("padLeft",mirror.checked);root.classList.toggle("iconsOnly",!labels.checked);
  try{localStorage.setItem("bg.tablet",JSON.stringify({scale:pad.maxDpr,mirror:mirror.checked,labels:labels.checked}))}catch{}
  dirty=true
 }
 opts.onchange=configure;configure();
 function key(code,down=true){stage.dispatchEvent(new KeyboardEvent(down?"keydown":"keyup",{bubbles:true,cancelable:true,code}))}
 function tap(code){key(code);key(code,false)}
 function press(id,on){$(id).setAttribute('aria-pressed',String(!!on))}
 let lockNext=false,spacing=.26,handDepth=.33;
 const sliding=new Map();
 // Give each track its own captured pointer, even with a hand held down.
 function track(id,min,max,value,apply){
  const slider=$(id);
  Object.assign(slider,{min,max,value});
  slider.oninput=()=>apply(clamp(+slider.value,+slider.min,+slider.max));
  slider.onpointermove=e=>{
   if(sliding.get(slider)!==e.pointerId)return;
   const rect=slider.getBoundingClientRect();
   const t=clamp((e.clientX-rect.left-10)/Math.max(1,rect.width-20),0,1);
   slider.value=Math.round(+slider.min+(slider.max-slider.min)*t);
   slider.oninput()
  };
  slider.onpointerdown=e=>{
   e.preventDefault();sliding.set(slider,e.pointerId);slider.setPointerCapture(e.pointerId);slider.onpointermove(e)
  };
  slider.onpointerup=slider.onpointercancel=slider.onlostpointercapture=e=>{
   if(sliding.get(slider)===e.pointerId)sliding.delete(slider)
  };
  return slider
 }
 const slider=track('spacingInput',16,64,26,value=>{
  spacing=value/100;
  $('distancePad').textContent=value+' cm';
  if(drag?.arms)spaceHands(spacing)
 });
 const depthSlider=track('depthInput',27,100,33,value=>{
  handDepth=value/100;
  $('handDistance').textContent=value+' cm';
  if(drag?.arms){drag.depth=handDepth;updateGrip();dirty=true}
 });
 // In free view dolly relative to the last setting. Do not tether the
 // player to the character. While holding, use the existing arm reach.
 let viewOwner,position=0,goal=0;
 const approachSlider=track('approachInput',-135,135,0,value=>{
  if(!player||carry&&(!carry.attached||carry.lowering))return;
  if(carry)carry.reachGoal=value/100;
  else goal=value/100;
  dirty=true
 });
 function distanceUI(){
  const owner=player?(carry||sim):null;
  if(owner!==viewOwner){
   viewOwner=owner;position=goal=0;sliding.delete(approachSlider);
   approachSlider.min=carry?(carry.style==='cradle'?66:70):-135;
   approachSlider.max=135;approachSlider.value=carry?Math.round(carry.reach*100):0
  }
  $('distanceControls').hidden=!player||!$('holdMenu').hidden||!!(carry&&(!carry.attached||carry.lowering));
  $('depthPad').hidden=$('spacingPad').hidden=!player||!seeking
 }
 function dolly(dt){
  if(!player||!flightEye)return;
  if(carry){
   if(carry.reachGoal!=null){
    const step=clamp(carry.reachGoal-carry.reach,-1.75*dt,1.75*dt);
    carry.reach+=step;dirty=true;
    if(Math.abs(carry.reachGoal-carry.reach)<1e-6){carry.reach=carry.reachGoal;carry.reachGoal=null}
   }
   if(carry.reachGoal==null&&!sliding.has(approachSlider)&&+approachSlider.value!==Math.round(carry.reach*100))approachSlider.value=Math.round(carry.reach*100);
   return
  }
  if(viewOwner!==sim||goal===position)return;
  const delta=clamp(goal-position,-1.8*dt,1.8*dt);
  const move=mul(camera().forwardV,-delta);
  const to=add(flightEye,move);
  // Hands held against the lens move with it. Only the head and
  // immovable contacts should stop the camera in a running scene.
  const next=sim.outsideEye?sim.outsideEye(sim.top,to,sim.top.p):to;
  translateEye(sub(next,flightEye));
  position=Math.abs(goal-position)<=Math.abs(delta)?goal:position+delta
 }
 let tool="",token="",depthOwner=null;
 const grabSlider=track("grabInput",-100,100,0,v=>{
  if(!drag||drag.arms)return;
  const factor=Math.exp(v*.014)/(drag.depthScale||1);
  stage.dispatchEvent(new WheelEvent("wheel",{deltaY:Math.log(factor)*($("invertGrabWheel")?.checked?-500:500),cancelable:true}));
  dirty=true
 });
 function refresh(force=true){
  if(!sim)return;
  const actor=!sim.ball&&!!sim.drive,lying=!!carry?.lying;
  const state=[actor,!!sim.drive?.enabled,!!sim.statue,!!player,!!seeking,!!carry,lying,!!carry?.attached,!!carry?.lowering,
   !!drag,!!drag?.arms,!!drag?.pair,!!pointer,experimentsOn(),$("holdMenu").hidden,!!loading,!!window.castScene.props.length,tool,lockNext].join();
  if(!force&&state===token&&viewOwner===(player?(carry||sim):null)&&depthOwner===drag)return;
  token=state;
  if(depthOwner!==drag){depthOwner=drag;grabSlider.value=0}
  $("padDepth").hidden=!drag||!!drag.arms||!!drag.pair||!!seeking;
  $("padActions").hidden=(!actor&&!window.castScene.props.length)||!$("holdMenu").hidden;
  for(const id of ["lockPad","rotatePad","thawPad","pushPad"])$(id).hidden=!actor;
  $("drivePad").disabled=!actor||sim.statue||loading;press("drivePad",sim.drive?.enabled);
  $("undoPad").disabled=!window.castScene.actors.length||loading;
  $("leftPad").hidden=$("rightPad").hidden=!lying;
  $("leadPad").hidden=!actor||!!sim.statue;
  $("carryPad").hidden=!experimentsOn()||!actor;
  $("lookPad").hidden=!player;
  $("stick").hidden=lying;$("padMotion").hidden=!!carry;
  $("risePad").lastElementChild.textContent=player?"跳跃":"上升";$("sinkPad").lastElementChild.textContent=player?"潜行":"下降";
  press("lockPad",lockNext);press("leadPad",seeking);press("carryPad",!!carry);
  press("menuPad",tool==="menu");press("pushPad",tool==="push");
  distanceUI()
 }
 function immediate(id,action){
  const b=$(id);
  b.onpointerdown=e=>{if(e.button===0){e.preventDefault();action();refresh()}};
  b.onclick=e=>{if(!e.detail&&e.pointerType!=="touch"&&e.pointerType!=="pen"){action();refresh()}}
 }
 function cancelTool(){
  tool="";lockNext=false;rightTouch.stop()
 }
 function changeTool(next){
  const same=tool===next||next==="lock"&&lockNext;
  cancelTool();
  if(same)return;
  if(seeking){key("KeyG",false);release()}
  if(next==="lock")lockNext=true;else tool=next;
  msg({lock:"点选要固定的部位",menu:"点选角色或物件",push:"轻点推压 · 按住滑动抚触"}[next],1500)
 }
 immediate("lockPad",()=>{
  const a=drag?.a||pointer?.a||fingerDrag?.digit.hand||(jawDrag&&sim.top);
  if(a){cancelTool();lockParts(a,drag?.pair?.a);pad.clearContacts()}else changeTool("lock")
 });
 immediate("thawPad",()=>{cancelTool();$("thawAll").click()});
 immediate("menuPad",()=>changeTool("menu"));
 immediate("pushPad",()=>changeTool("push"));
 $("undoPad").onclick=()=>{interrupt();$("undoPlacement").click()};
 $("drivePad").onclick=()=>{interrupt();runAppAction("activeRag");refresh()};
 $("leftPad").onclick=()=>tap("KeyA");$("rightPad").onclick=()=>tap("KeyD");
 $("carryPad").onclick=()=>{cancelTool();if(experimentsOn())chooseHold()};
 immediate("leadPad",()=>{
  cancelTool();
  if(seeking||handAt!==null){key("KeyG",false);release();pad.clearContacts()}
  else if(canLead()){leadHands();msg("点选手掌 · 再点牵手松开",1500)}
 });
 function centerLook(){
  if(!player)return;
  if(carry){
   carry.look=0;
   if(!carry.lowering){
    carry.pitch=carry.style==='cradle'?.48:-.035;
    pitch=carry.pitch+(carry.prone?-.08:.24)*(carry.view?.q||0)
   }
  }else{
   const [x,y,z]=sub(flightEye,center());
   yaw=Math.atan2(x,z);pitch=Math.atan2(y,Math.hypot(x,z))
  }
  dirty=true
 }
 const lookPad=$('lookPad');
 let looking=null;
 lookPad.onpointerdown=e=>{
  if(!player||looking)return;
  e.preventDefault();lookPad.setPointerCapture(e.pointerId);
  looking={id:e.pointerId,owner:carry,x:e.clientX,y:e.clientY,look:carry?.look||0,yaw,pitch,moved:false,free:true};
  press('lookPad',true)
 };
 lookPad.onpointermove=e=>{
  if(looking?.id!==e.pointerId||!player||looking.owner!==carry)return;
  if(!looking.moved&&Math.hypot(e.clientX-looking.x,e.clientY-looking.y)<4)return;
  looking.moved=true;lookAround(looking,e.clientX,e.clientY)
 };
 lookPad.onpointerup=lookPad.onpointercancel=lookPad.onlostpointercapture=e=>{
  if(looking?.id!==e.pointerId)return;
  if(e.type==='pointerup'&&!looking.moved&&looking.owner===carry)centerLook();
  looking=null;press('lookPad',false)
 };
 const active=new Map();
 function hold(id,code){
  const button=$(id);
  button.onpointerdown=e=>{
   e.preventDefault();button.setPointerCapture(e.pointerId);
   active.set(e.pointerId,code);key(code);press(id,true)
  };
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{
   if(!active.delete(e.pointerId))return;
   key(code,false);press(id,false)
  }
 }
 hold("rotatePad",turnCode);hold("risePad","Space");hold("sinkPad","ShiftLeft");
 const stick=$('stick'),knob=stick.firstElementChild;
 let stickID=null,stickKeys=new Set();
 function steer(x,y){
  const scale=Math.max(1,Math.hypot(x,y)/30);
  knob.style.transform='translate('+x/scale+'px,'+y/scale+'px)';
  const next=new Set();
  if(y< -9)next.add('KeyW');if(y>9)next.add('KeyS');
  if(!carry?.lying){if(x< -9)next.add('KeyA');if(x>9)next.add('KeyD')}
  for(const k of stickKeys)if(!next.has(k))key(k,false);
  for(const k of next)if(!stickKeys.has(k))key(k);
  stickKeys=next
 }
 stick.onpointermove=e=>{
  if(stickID!==e.pointerId)return;
  const b=stick.getBoundingClientRect();steer(e.clientX-b.left-b.width/2,e.clientY-b.top-b.height/2)
 };
 stick.onpointerdown=e=>{e.preventDefault();stickID=e.pointerId;stick.setPointerCapture(stickID);stick.onpointermove(e)};
 stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=e=>{if(e.pointerId===stickID){stickID=null;steer(0,0)}};
 function interrupt(){
  sliding.clear();goal=position;looking=null;press("lookPad",false);cancelTool();
  pad.clearContacts?.();stickID=null;steer(0,0);
  for(const code of active.values())key(code,false);
  for(const id of ["rotatePad","risePad","sinkPad"])press(id,false);
  active.clear();held.clear();rightTouch.stop();release();refresh()
 }
 addEventListener("blur",interrupt);
 document.addEventListener("visibilitychange",()=>{if(document.hidden)interrupt()});
 for(const id of ["flightMode","do-playerToggle"])$(id).addEventListener("click",interrupt,true);
 addEventListener("resize",()=>{dirty=true});
 Object.defineProperties(pad,{
  spacing:{get:()=>spacing},handDepth:{get:()=>handDepth},tool:{get:()=>lockNext?"lock":tool}
 });
 Object.assign(pad,{interrupt,cancelTool,refresh,dolly(dt){refresh(false);dolly(dt)}});
 refresh()
})();
