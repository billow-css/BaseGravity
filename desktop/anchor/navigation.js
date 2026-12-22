"use strict";
// Projection, inverse picking and the renderer all use the same world span.
function anchorOrtho(eye,forwardV,up,w,h,span){
 const rightV=unit(cross(forwardV,up)),upV=cross(rightV,forwardV),scale=h/span;
 const move=(x,y)=>add(mul(rightV,x/scale),mul(upV,-y/scale));
 function project(p){
  const v=sub(p,eye);
  return [w/2+dot(v,rightV)*scale,h/2-dot(v,upV)*scale,dot(v,forwardV),scale]
 }
 return {eye,forwardV,rightV,upV,scaleV:[2*scale/w,2*scale/h],w,h,ortho:true,move,project}
}
function anchorRay(c,x,y){
 const delta=c.move(x-c.w/2,y-c.h/2,1);
 return c.ortho?[add(c.eye,delta),c.forwardV]:[c.eye,unit(add(c.forwardV,delta))]
}
function anchorNavigation(a){
 const panel=$('anNav');
 let span=0,center,gesture=1,snapped=null,autoOrtho=false;
 const state=document.createElement('div');
 state.id='anCompass';panel.parentNode.append(state);
 const faces=[['右','左'],['顶','底'],['前','后']];
 const buttons=axes.flatMap((axis,i)=>[1,-1].map(sign=>{
  const b=document.createElement('button'),line=document.createElement('i');
  if(sign>0){line.style.background=['#fa7881','#89d991','#7db7ff'][i];state.append(line)}
  b.dataset.axis=(sign<0?'-':'')+'XYZ'[i];
  b.textContent=sign>0?'XYZ'[i]:'';
  b.title=faces[i][+(sign<0)]+'视图 · '+(sign<0?'Ctrl + ':'')+[3,7,1][i];
  b.setAttribute('aria-label',b.title);state.append(b);
  return {i,sign,b,line,v:mul(axis,sign)}
 }));
 const status=document.createElement('span');status.className='anAxisView';state.append(status);
 panel.innerHTML='<select id="anInput" aria-label="导航方式"><option value="mouse">鼠标</option><option value="pad">触控板</option></select>'+
  '<button id="anFocus" title="聚焦当前选择 · 句号键">聚焦</button>'+
  '<button id="anHomeView" title="框选全景 · Home">全景</button><button id="anOrtho" title="切换正交与透视 · 5">正交</button>'+
  '<button id="anDetail" title="开关局部编辑视口">局部</button>';
 const input=$('anInput');
 try{input.value=localStorage.getItem('bg.anchor.input')==='pad'?'pad':'mouse'}catch{}
 function isPad(){return input.value==='pad'}
 function hints(){
  $('anHints').textContent=(isPad()?'双指 环绕　⇧ 双指 平移　捏合 缩放':'中键 环绕　⇧ 中键 平移　滚轮 缩放')+'　 E 旋转　 F 钉固　 H 中间帧　 K 播放';
  $('anOrtho').setAttribute('aria-pressed',span>0);
  a.invalidate()
 }
 input.onchange=()=>{try{localStorage.setItem('bg.anchor.input',input.value)}catch{}hints();input.blur()};
 const point=()=>{
  const t=a.item,r=a.p.actors[a.actor].r;
  if(t?.p)return t.p;
  if(t?.kind==='digit')return r.hands.digits[t.slot].hand.p;
  if(a.tool==='face')return r.top.p;
  if(t&&(!t.kind||t.kind==='body'))return a.p.point(t);
  return r.origin()
 };
 // Start on the current view ray. Entering orbit never recentres the shot.
 function pivot(){
  if(!center)center=add(flightEye,mul(cam.forwardV,Math.max(.2,cam.project(point())[2])));
  return center
 }
 const distance=()=>clamp(len(sub(flightEye,pivot())),.065,100);
 function place(radius){
  const v=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
  flightEye=add(pivot(),mul(v,radius))
 }
 function framePoint(at,height){
  center=at.slice();
  const h=clamp(height/Math.min(1,cam.w/cam.h),.04,60);
  if(span)span=h;
  place(1.33*h);hints()
 }
 function focusPoint(){
  const r=a.p.actors[a.actor].r;
  const size=a.tool==='face'?Math.max(.46,r.top.radius*3.3):a.item?.kind==='digit'?.39:
   a.item?.p?Math.max(a.item.width,a.item.height)*1.35:a.item&&a.item.kind!=='actor'?.85:Math.max(1.5,r.height*1.26);
  framePoint(a.poses.render(()=>point().slice()),size)
 }
 function all(){
  const low=[Infinity,Infinity,Infinity],high=mul(low,-1);
  for(const {r} of a.p.actors)for(const q of r.body)for(let i=0;i<3;i++){
   low[i]=Math.min(low[i],q.p[i]-q.radius);
   high[i]=Math.max(high[i],q.p[i]+q.radius)
  }
  framePoint(mid(low,high),Math.max(.2,len(sub(high,low))*1.12))
 }
 function snap(i,sign=1){
  const d=distance();
  if(!span){span=d/1.33;autoOrtho=true}
  snapped={i,sign};
  yaw=i===0?sign*Math.PI/2:i===2&&sign<0?Math.PI:0;
  pitch=i===1?sign*Math.PI/2:0;
  place(d);hints()
 }
 function projection(){
  if(span){place(1.33*span);span=0}
  else span=distance()/1.33;
  autoOrtho=false;hints()
 }
 let lastDirection;
 function project(c){
  const direction=c.forwardV.join(',')+','+c.rightV.join(',');
  if(direction!==lastDirection)for(const {b,v,line,sign} of buttons){
   const x=dot(v,c.rightV)*29,y=-dot(v,c.upV)*29,z=dot(v,c.forwardV);
   b.style.transform='translate('+x+'px,'+y+'px)';
   b.style.zIndex=String(Math.round(10-z*8));
   if(sign>0){
    line.style.width=Math.hypot(x,y)+'px';
    line.style.transform='rotate('+Math.atan2(y,x)+'rad)'
   }
  }
  lastDirection=direction;
  const label=(snapped?faces[snapped.i][+(snapped.sign<0)]+'视图 · ':'')+(span?'正交':'透视');
  if(status.textContent!==label)status.textContent=label;
  return span?anchorOrtho(c.eye,c.forwardV,c.upV,c.w,c.h,span):c
 }
 function pan(dx,dy){
  const m=cam.move(dx,dy,distance());
  flightEye=sub(flightEye,m);center=sub(center,m);a.invalidate()
 }
 function rotate(dx,dy){
  if(!dx&&!dy)return;
  const d=distance();
  if(autoOrtho){autoOrtho=false;span=0}
  snapped=null;
  yaw-=dx*.005;pitch=clamp(pitch+dy*.005,-Math.PI/2,Math.PI/2);
  place(d);hints()
 }
 function zoom(amount){
  const d=clamp(distance()*Math.exp(clamp(amount,-.6,.6)),.065,75);
  if(span)span=d/1.33;
  place(d);a.invalidate()
 }
 $('anFocus').onclick=focusPoint;
 $('anHomeView').onclick=all;
 $('anOrtho').onclick=projection;
 let drag;
 state.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();state.setPointerCapture(e.pointerId);
  drag={x:e.clientX,y:e.clientY,id:e.pointerId,pick:buttons.find(x=>x.b===e.target)}
 };
 state.onpointermove=e=>{
  if(e.pointerId!==drag?.id)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<3)return;
  drag.moved=true;rotate(dx,dy);drag.x=e.clientX;drag.y=e.clientY
 };
 state.onpointerup=e=>{
  if(e.pointerId!==drag?.id)return;
  if(!drag.moved&&drag.pick){
   const {i,sign}=drag.pick;
   snap(i,snapped?.i===i&&snapped.sign===sign?-sign:sign)
  }
  drag=null
 };
 state.onlostpointercapture=()=>{drag=null};
 for(const {b,i,sign} of buttons)b.onclick=e=>{if(e.detail===0)snap(i,sign)};
 function wheel(e){
  if(e.type==='wheel'){
   const factor=e.deltaMode===1?16:e.deltaMode===2?cam.h:1;
   const x=e.deltaX*factor,y=e.deltaY*factor;
   if(e.ctrlKey||e.metaKey)zoom(clamp(y*.011,-.5,.5));
   else if(isPad()&&e.shiftKey)pan(-x,-y);
   else if(isPad())rotate(x*.7,y*.7);
   else zoom(clamp(y*.0013,-.6,.6))
  }else{
   if(e.type==='gesturechange'&&e.scale>0)zoom(Math.log(gesture/e.scale));
   gesture=e.scale||1
  }
  a.invalidate()
 }
 hints();
 return {project,wheel,rotate,pan,zoom,all,snap,focus:focusPoint,isPad,follow(delta){if(center)center=add(center,delta)}}
}
