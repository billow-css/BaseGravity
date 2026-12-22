"use strict";
// The secondary camera reuses the same WebGL context and buffers. Its image is
// copied before the main pass; neither view owns a second actor or physics clock.
function anchorDetail(a,root){
 const container=document.createElement('div');
 container.id='anDetailPanel';
 container.innerHTML='<div class="anRow"><strong>局部</strong><select aria-label="手部侧别"><option value="左">左手</option><option value="右">右手</option></select>'+
  '<i></i><button title="恢复局部视角">复位</button><button title="移至独立窗口">↗</button><button title="关闭局部视口">×</button></div>'+
  '<canvas tabindex="0" aria-label="局部编辑视口"></canvas>';
 root.append(container);
 const canvas=container.querySelector('canvas'),painter=canvas.getContext('2d');
 const [reset,pop,hide]=container.querySelectorAll('button'),hands=container.querySelector('select');
 const title=container.querySelector('strong'),toggle=$('anDetail'),body=document.body;
 const modes=new Map(),vars=body.style;
 let side='左',last='',wide,height,rail,window2,c,zoom=1,pan=[0,0],turns=[0,0],pinch=1;
 const detached=()=>window2&&!window2.closed;
 function splitter(name,onmove){
  const h=document.createElement('div');h.id='anSplit'+name;h.className='anSplit';
  h.title='拖动调整大小 · 双击恢复';root.append(h);
  h.onpointerdown=e=>{h.setPointerCapture(e.pointerId);e.preventDefault()};
  h.onpointermove=e=>{if(h.hasPointerCapture(e.pointerId))onmove(e)};
  h.ondblclick=()=>{wide=height=rail=undefined;layout();a.timeline.draw()};
  return h
 }
 splitter('Side',e=>{wide=innerWidth-e.clientX;layout();a.timeline.draw()});
 splitter('Sheet',e=>{height=innerHeight-e.clientY-26;layout();a.timeline.draw()});
 const divide=splitter('Detail',e=>{rail=e.clientY-48;layout()});
 function resetView(){
  zoom=1;pan=[0,0];turns=[0,0];c=null;a.invalidate()
 }
 reset.onclick=resetView;
 function layout(){
  const mode=a.tool,shown=modes.get(mode)??(mode!=='body');
  if(a.item?.kind==='digit')side=a.p.cast[a.actor].digits[a.item.slot].slice(0,1);
  hands.hidden=mode!=='digit';hands.value=side;
  const id=mode+'-'+a.actor+(mode==='digit'?side:'');
  if(last!==id){last=id;resetView()}
  title.textContent={body:'作用点',digit:'手部',face:'表情',end:'终点',plane:'场力 · 侧视'}[mode];
  const ext=detached(),inside=shown&&!ext;
  const w=clamp(wide??innerWidth*(inside?.276:.215),Math.min(250,innerWidth*.32),Math.min(innerWidth*.55,Math.max(280,innerWidth-340)));
  const h=clamp(height??innerHeight*.255,134,Math.max(134,innerHeight-360));
  const rest=innerHeight-h-74;
  const cut=inside?clamp(rail??Math.min(w*.84,rest*.48),130,Math.max(130,rest-140)):0;
  vars.setProperty('--ar',Math.round(w)+'px');vars.setProperty('--ab',Math.round(h)+'px');
  vars.setProperty('--ad',Math.round(cut)+'px');
  container.hidden=!shown&&!ext;divide.hidden=!inside;toggle.setAttribute('aria-pressed',shown||!!ext);
  pop.textContent=ext?'↙':'↗';pop.title=ext?'停靠回主窗口':'移至独立窗口';
  a.invalidate()
 }
 function dock(){
  const panel=window2;window2=null;
  root.append(container);if(panel&&!panel.closed)panel.close();
  if(a.active){layout();a.timeline.draw()}
 }
 function change(next){
  modes.set(a.tool,next);
  if(!next&&detached())dock();
  layout();a.timeline.draw()
 }
 toggle.onclick=()=>change(container.hidden);
 hide.onclick=()=>change(false);
 hands.onchange=()=>{side=hands.value;a.select(null)};
 pop.onclick=()=>{
  if(detached()){dock();return}
  const w=window.open('','_blank','popup,width=540,height=540');
  if(!w)return a.note('浏览器未允许弹窗，局部视口已保留在右侧');
  window2=w;
  const doc=w.document;
  doc.title='BaseGravity · Anchor';
  const css=doc.createElement('style');
  css.textContent='body{margin:0;background:#222630;color:white;font:13px system-ui;overflow:hidden}#anDetailPanel{display:grid;grid-template-rows:38px 1fr;height:100dvh}.anRow{display:flex;align-items:center;gap:6px;padding:0 10px}i{flex:1}button,select{background:#363d49;color:white;border:0;border-radius:5px;padding:5px 10px;cursor:pointer}canvas{outline:none;width:100%;height:100%;min-height:0;touch-action:none}';
  doc.head.append(css);doc.body.append(container);
  w.addEventListener('resize',a.invalidate);
  w.addEventListener('pagehide',()=>{if(w===window2){window2=null;root.append(container);layout()}},{once:true});
  for(const type of ['keydown','keyup'])w.addEventListener(type,e=>{
   if(e.key==='Escape'){dock();return}
   if(!e.metaKey&&!e.ctrlKey||['KeyI','KeyZ','KeyS'].includes(e.code))a.event(e)
  });
  w.addEventListener('blur',()=>a.blur());
  layout()
 };
 const events=['pointerdown','pointermove','pointerup','pointerleave','pointercancel','wheel','gesturestart','gesturechange','gestureend'];
 for(const type of events)canvas.addEventListener(type,e=>{
  if(!c)return;
  try{a.view.pointer(e,canvas,c,true);a.invalidate()}catch(err){a.note(err.message);a.view.cancel();console.error(err)}
 },{passive:false});
 canvas.oncontextmenu=e=>e.preventDefault();
 function turn(dx,dy,slide=false){
  if(slide){pan[0]+=dx;pan[1]+=dy}
  else{turns[0]-=dx*.005;turns[1]=clamp(turns[1]+dy*.005,-1.45,1.45)}
  a.invalidate()
 }
 function wheel(e){
  if(e.type==='wheel'){
   if(a.nav.isPad()&&!e.ctrlKey&&!e.metaKey)return turn(e.deltaX,e.deltaY,e.shiftKey);
   zoom*=Math.exp(clamp(e.deltaY*(e.ctrlKey?.011:.0018),-.5,.5))
  }else{
   if(e.type==='gesturechange'&&e.scale>0)zoom*=pinch/e.scale;
   pinch=e.scale||1
  }
  zoom=clamp(zoom,.18,6);a.invalidate()
 }
 function projection(w,h){
  const r=a.p.actors[a.actor].r,t=a.item;
  let target=r.origin(),up=axes[1],out=mul(cam.forwardV,-1),size=.56,hand;
  if(a.tool==='digit'){
   const list=r.hands.digits,first=list.find(f=>f.label.startsWith(side))||list[0];
   if(first){
    hand=first.hand;
    const fingers=list.filter(f=>f.hand===hand);
    out=unit(applyR(first.wrist.rotation,first.palm));
    const ends=fingers.map(f=>f.parts.at(-1).q);
    const wrist=first.wrist.a.p,tip=mul(ends.reduce(add,[0,0,0]),1/ends.length);
    up=unit(sub(hand.p,wrist));target=mix(wrist,tip,.65);
    size=clamp(1.75*Math.max(...ends.map(e=>len(sub(e,wrist)))),.27,.85)
   }
  }else if(a.tool==='face'){
   const m=r.cranium.rotation;
   out=unit(applyR(m,axes[2]));up=unit(applyR(m,axes[1]));
   target=add(r.top.p,mul(up,-.018));size=clamp(r.top.radius*2.8,.34,1.2)
  }else if(t?.p){
   const [u,v,n]=AnchorPhysics.planeBasis(t);
   target=sub(t.p,mul(n,t.depth/2));out=unit(add(u,mul(n,.22)));up=v;
   size=1.4*Math.max(t.width*.45,t.height,t.depth+.2)
  }else if(t&&(t.kind==='body'||!t.kind)){
   target=a.p.point(t);
   if(t.kind==='body'&&a.draft){
    const end=a.p.sample(t)?.endpoint?a.p.sample(t).v:a.draft;
    const goal=end.slice(0,3);size=Math.max(size,1.5*len(sub(goal,target)));target=mid(target,goal)
   }
  }else size=r.height*1.2;
  if(len(cross(out,up))<.08)up=Math.abs(out[2])<.8?axes[2]:axes[0];
  const base=unit(cross(up,out));
  out=r.pose.rotate(r.pose.rotate(out,base,-turns[1]),up,turns[0]);
  const span=zoom*size/Math.min(1,w/h);
  const distance=a.tool==='digit'?size*.83:Math.max(.5,size*1.25);
  const camera=anchorOrtho(add(target,mul(out,distance)),mul(out,-1),up,w,h,span);
  camera.eye.splice(0,3,...sub(camera.eye,camera.move(...pan)));camera.hand=hand;
  return camera
 }
 function render(){
  if(container.hidden)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(w<2||h<2)return;
  c=projection(w,h);
  const scale=Math.min(2,devicePixelRatio||1,world.width/w,world.height/h);
  const dx=Math.max(1,Math.floor(w*scale)),dy=Math.max(1,Math.floor(h*scale));
  if(canvas.width!==dx)canvas.width=dx;
  if(canvas.height!==dy)canvas.height=dy;
  gpu.draw(c,false,true,dx,dy,a.p.actors[a.actor].r);
  painter.setTransform(dx/w,0,0,dy/h,0,0);
  painter.drawImage(world,0,world.height-dy,dx,dy,0,0,w,h);
  a.view.draw(c,painter,true)
 }
 return {render,layout,turn,wheel,zoom(dy){zoom=clamp(zoom*Math.exp(dy),.18,6);a.invalidate()},get camera(){return c},close(){
  if(window2)dock();
  for(const k of ['--ar','--ab','--ad'])vars.removeProperty(k)
 }}
}
