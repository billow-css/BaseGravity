"use strict";
function deskMenu(anchor,content){
 const panel=deskElement('div','deskMenu');panel.hidden=true;
 const close=()=>{panel.hidden=true;anchor.setAttribute('aria-expanded','false')};
 panel.dismiss=close;
 anchor.after(panel);anchor.setAttribute('aria-expanded','false');
 panel.append(...content);
 anchor.onclick=()=>{
  if(!panel.hidden)return close();
  panel.hidden=false;anchor.setAttribute('aria-expanded','true');
  const rect=anchor.getBoundingClientRect();
  panel.style.left=clamp(rect.left,6,innerWidth-panel.offsetWidth-6)+'px';
  panel.style.top=Math.min(rect.bottom+6,innerHeight-panel.offsetHeight-7)+'px'
 };
 panel.addEventListener('click',e=>{if(e.target.closest('button'))close()});
 document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!panel.contains(e.target)&&!anchor.contains(e.target))close()},true);
 window.addEventListener('keydown',e=>{
  if(!panel.hidden&&e.key==='Escape'){close();e.preventDefault();e.stopImmediatePropagation();anchor.focus()}
 },true);
 window.addEventListener('resize',close);
 return panel
}

// The same camera basis projects the rig, the axes and the tool labels.
function deskAxes(ctx,c,w){
 const x=w-57,y=60;
 ctx.save();ctx.translate(x,y);ctx.lineWidth=1.7;ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
 for(const i of [0,1,2].sort((i,j)=>c.forwardV[j]-c.forwardV[i])){
  const dx=c.rightV[i]*32,dy=-c.upV[i]*32;
  ctx.strokeStyle=ctx.fillStyle=['#ef6472','#28b37e','#5085ff'][i];
  ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(dx,dy);ctx.stroke();
  ctx.beginPath();ctx.arc(dx,dy,9,0,7);ctx.fill();
  ctx.fillStyle='white';ctx.fillText('XYZ'[i],dx,dy+.6)
 }
 ctx.beginPath();ctx.arc(0,0,3.5,0,7);ctx.fillStyle='#566785';ctx.fill();ctx.restore()
}
function deskMarker(ctx,c,p,label,w,h,left=false,icon='character'){
 const [x,y,z]=c.project(p);
 if(z<=0||x<0||y<0||x>w||y>h)return;
 ctx.save();ctx.font='600 12px system-ui';
 const size=Math.min(146,Math.max(84,ctx.measureText(label).width+36));
 const side=left&&x>size+85||x+size+100>w?-1:1;
 const hand=icon==='palm';
 const xx=x+side*(hand&&w>640?137:64),yy=clamp(y-(hand?28:42),26,h-24),edge=xx-(side<0?size:0);
 if(edge<3||edge+size>w-3){ctx.restore();return}
 ctx.strokeStyle='#5182f5';ctx.lineWidth=1.4;
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx-(hand&&w>640?78:18)*side,yy);ctx.lineTo(xx,yy);ctx.stroke();
 ctx.fillStyle=hand?'#ffffffed':'#386ee4';ctx.beginPath();ctx.roundRect(edge,yy-14,size,28,5);ctx.fill();
 if(hand)ctx.stroke();
 ctx.fillStyle=hand?'#254576':'white';ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(label,edge+size/2+9,yy,size-34);
 ctx.save();ctx.strokeStyle=hand?'#487cf5':'white';ctx.lineWidth=2;ctx.translate(edge+10,yy-8);ctx.scale(.67,.67);
 ctx.stroke(new Path2D(liverIcons[icon]));ctx.restore();
 ctx.strokeStyle='#fff';ctx.fillStyle='#487cf5';ctx.beginPath();ctx.arc(x,y,5,0,7);ctx.fill();ctx.stroke();
 ctx.restore()
}
function workFormat(a){
 const ext=a?.r.assetId?.split(':')[0]?.toUpperCase();
 return ['GLB','VRM','PMX'].includes(ext)?ext:(a?.model?.vrm?'VRM':'PMX')
}

function installWorkView({main,tools,workspace,scene,live,actorName,open,collapse,download}){
 const el=deskElement,btn=deskButton,body=document.body;
 const layer=el('div','wkStageUI'),axes=el('canvas'),stack=el('div','wkTransform wkGlass'),corner=el('div','wkGlass wkDisplay');
 const shield=el('div','wkDragView'),view=btn('cube','透视');
 view.className='wkGlass wkCamera';view.append(lvIcon('down'));
 layer.append(axes,shield,view,stack,corner);
 main.append(layer);shield.hidden=true;
 const prior=[],future=[];
 const save=()=>({preset:view.childNodes[1].nodeValue,yaw,pitch,pan:pan.slice(),focus:focus.slice(),zoom,eye:flightEye?.slice(),follow:$('follow').checked});
 const back=btn('undo','撤销视角变换',()=>seek(prior,future),true),forward=btn('redo','重做视角变换',()=>seek(future,prior),true);
 function changed(){
  back.disabled=!prior.length;forward.disabled=!future.length;
  dirty=true;stage.focus({preventScroll:true})
 }
 function remember(){prior.push(save());if(prior.length>50)prior.shift();future.length=0}
 function seek(from,to){
  if(!from.length)return;
  to.push(save());const v=from.pop();
  yaw=v.yaw;pitch=v.pitch;pan=v.pan;focus=v.focus;zoom=v.zoom;flightEye=v.eye||null;
  view.childNodes[1].nodeValue=v.preset;$('follow').checked=v.follow;changed()
 }
 function fit(preset){
  remember();endFlight();$('follow').checked=false;
  if(preset==='全景'||!live())scene.frame();
  else{
   const r=sim;
   focus=(preset==='特写'?r.top.p:r.trunk.chest.p).slice();
   if(preset!=='特写')focus[1]=r.height*.53;
   pan=[0,0,0];zoom=preset==='特写'?.46:Math.max(.38,r.height*.46/Math.max(1,r.height/2))
  }
  if(preset==='正面'){yaw=0;pitch=0}
  if(preset==='侧面'){yaw=Math.PI/2;pitch=0}
  if(preset==='俯视'){yaw=0;pitch=1.5}
  if(preset==='透视'){yaw=.22;pitch=.11}
  view.childNodes[1].nodeValue=preset;changed()
 }
 const display=$('viewportTools'),header=tools.parentElement;
 const views=['透视','正面','侧面','俯视','特写','全景'].map(t=>btn('cube',t,()=>fit(t)));
 const menu=deskMenu(view,views);
 const moved=['view-grid','view-skeleton','view-colliders','capture','recordView','full'].map(id=>{
  const b=$(id),mark=document.createComment(id);b.before(mark);return {b,mark}
 });
 let tool=0;
 function choose(i){
  if(i===4){fit('聚焦');i=0}
  tool=i;shield.hidden=!i;
  shield.style.cursor=['','move','grab','zoom-in'][i];
  [...stack.children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
 }
 for(const [i,[key,label]] of [['mouse','选择与抓取'],['cross','平移视角'],['rotate','旋转视角'],['scale','缩放视角'],['focus','聚焦角色']].entries())
  stack.append(btn(key,label,()=>choose(i),true));
 choose(0);
 shield.onpointerdown=e=>{
  if(e.button||!cam)return;
  remember();view.childNodes[1].nodeValue='透视';const start=save(),c=cam;
  const center=flightEye?add(c.eye,mul(c.forwardV,c.dist)):add(focus,pan);
  endFlight();$('follow').checked=false;focus=center;pan=[0,0,0];
  shield.setPointerCapture(e.pointerId);
  shield.onpointermove=move=>{
   const x=move.clientX-e.clientX,y=move.clientY-e.clientY;
   if(tool===1)pan=c.move(-x,-y,c.dist);
   if(tool===2){yaw=start.yaw-x*.008;pitch=clamp(start.pitch+y*.008,-1.5,1.5)}
   if(tool===3)zoom=clamp(start.zoom*Math.exp(y*.008),.38,3.6);
   dirty=true
  };changed()
 };
 shield.onlostpointercapture=()=>{shield.onpointermove=null};
 const title=btn('folder','当前场景'),bottom=btn('bottom','切换时间轴',()=>collapse.click(),true);
 const caption=el('span');
 title.className='wkSceneTitle';title.lastChild.replaceWith(caption);title.append(lvIcon('down'));
 $('viewModes').after(title);
 const sceneMenu=deskMenu(title,[
  btn('folder','打开场景',()=>$('readScene').click()),btn('save','保存场景',()=>$('writeScene').click()),
  btn('logo','场景树',()=>workspace.open('scene')),btn('part','资产库',()=>workspace.open('cast')),
  btn('sliders','设置',()=>workspace.open('prefs')),btn('info','快捷键',()=>workspace.open('guide'))
 ]);
 for(const b of [...sceneMenu.children].slice(0,3))b.classList.add('wkOnly');
 $('flightMode').prepend(lvIcon('cube'));$('do-playerToggle').prepend(lvIcon('compass'));
 const saveScene=$('wkExport'),side=$('wkScene');
 tools.append(back,forward,side,bottom,$('inspectorSwitch'),saveScene);
 for(const b of [back,forward,bottom])b.className='wkOnly';
 lvTool(saveScene,'export','导出','导出');saveScene.append(lvIcon('down'));
 const exports=deskMenu(saveScene,[btn('save','导出场景',()=>$('writeScene').click()),btn('camera','截图',()=>$('capture').click()),
  btn('film','录像',()=>$('recordView').click()),btn('code','导出脚本',download)]);
 exports.classList.add('wkOnly');
 const footer=el('div','wkFooter'),drive=el('span'),js=el('span'),locks=el('span');
 drive.append(lvIcon('physics'),'Soma',el('small','','120 Hz'));
 footer.append(drive,js,locks,btn('terminal','控制台',()=>open('events')),btn(null,'Tab　切换至 Explore',()=>$('do-playerToggle').click()));
 body.append(footer);
 const compact=matchMedia('(max-width:1100px)');
 function placeTools(){
  if(!player){menu.append(display);return}
  if(compact.matches)sceneMenu.append(display);
  else tools.before(display)
 }
 compact.addEventListener('change',placeTools);
 function sceneTitle(){
  const n=scene.actors.length,txt=n===0?'空场景':n===1?actorName(scene.actors[0]):n+' 人场景';
  if(caption.textContent!==txt){
   caption.textContent=txt;title.title='当前场景 · '+txt;title.setAttribute('aria-label',title.title)
  }
 }
 function viewMode(){
  choose(0);
  for(const panel of [menu,sceneMenu,exports])panel.dismiss();
  title.firstChild.replaceWith(lvIcon(player?'pin':'folder'));sceneTitle();
  if(player)for(const {mark,b} of moved)mark.after(b);
  else for(const {b} of moved)corner.append(b);
  placeTools()
 }
 const ctx=axes.getContext('2d');
 function paint(c){
  if(player||!c||body.classList.contains('clean'))return;
  const w=c.w,h=c.h,dpr=Math.min(2,devicePixelRatio);
  if(axes.width!==Math.round(w*dpr)||axes.height!==Math.round(h*dpr)){
   axes.width=Math.round(w*dpr);axes.height=Math.round(h*dpr)
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  if(w<390||h<230)return;
  deskAxes(ctx,c,w);
  const a=live();
  if(!a||a.r.extensions.workHidden)return;
  if(body.classList.contains('wkSplit')){
   const cue=window.workbench?.cue;
   if(cue&&['wave','reach'].includes(cue.kind)){
    const right=cue.arm===nerveArms.arms(a.r)[1];
    deskMarker(ctx,c,cue.arm.d.p,right?'右手':'左手',w,h,right,'palm')
   }
   return
  }
  const top=a.r.top;
  deskMarker(ctx,c,add(top.p,mul(c.rightV,top.radius*.8)),actorName(a),w,h)
 }
 function tick(ready){
  sceneTitle();if(player)return;
  const count=scene.actors.reduce((n,a)=>n+a.r.pose.locks.size,0);
  const name='Nerve JS　'+(ready?'运行中':'未运行');
  if(js.textContent!==name){js.textContent=name;js.dataset.ready=ready}
  const frozen=count+' 个冻结约束';locks.hidden=!count;
  if(locks.textContent!==frozen)locks.replaceChildren(lvIcon('chain'),frozen);
  bottom.setAttribute('aria-pressed',!body.classList.contains('wkFold'));
  side.setAttribute('aria-pressed',!$('utility').hidden)
 }
 back.disabled=forward.disabled=true;viewMode();
 return {viewMode,paint,tick,fit,reset(){prior.length=future.length=0;back.disabled=forward.disabled=true}}
}
