"use strict";
// The viewport is an actual grid cell. Only menus and temporary cues overlay it.
function installWorkspace({button,svg,header,tools,sidebar,dock,sections,cast,guide,tree,picker,settings,help,
 panelTitle,viewButtons,scene,focusStage,capture,pushBtn}){
 const body=document.body,main=stage.parentElement;
 const element=(tag,id,label)=>{
  const el=document.createElement(tag);el.id=id;
  if(label)el.setAttribute('aria-label',label);
  return el
 };
 const rail=element('nav','workspaceRail','工作区'),modes=element('div','viewModes','工作区 · Tab');
 const compact=matchMedia('(max-width: 940px)');
 let autoInspect=true;
 let panel=null,povPanel=null,inspecting=false,latest='left',lastPlayer=player;
 const leftPages={
  scene:[button('sceneSwitch','scene','场景树',()=>open('scene'),true),'场景树',tree],
  cast:[picker,'资产库',cast],prefs:[settings,'设置'],guide:[help,'快捷键',guide]
 };
 picker.innerHTML=svg('library');help.innerHTML=svg('info');settings.innerHTML=svg('settings');
 for(const [trigger] of Object.values(leftPages)){
  trigger.setAttribute('aria-controls',sidebar.id);
  trigger.setAttribute('aria-expanded','false');rail.append(trigger)
 }
 const properties=button('inspectorSwitch','','属性面板',()=>{
  if(!player&&body.classList.contains('wkSplit')){window.workbench?.open('timeline');inspect(true)}
  else inspect(!inspecting)
 },true);
 properties.append(lvIcon('right'));properties.setAttribute('aria-controls',dock.id);tools.append(properties);
 dock.querySelector('.subjectBar').append(button('closeInspector','close','收起属性',()=>inspect(false),true));
 const flight=button('flightMode','','Work',()=>setView(false));
 const pov=button('do-playerToggle','','Explore',()=>setView(true));
 modes.setAttribute('role','group');modes.append(flight,pov);
 flight.title='Work · 自由飞行与编辑 · Tab';pov.title='Explore · 第一人称互动 · Tab';
 const controls=element('div','worldControls','世界模拟');
 controls.setAttribute('role','group');
 header.querySelector('.brand').after(modes);
 main.prepend(rail);main.append(dock);
 const simInfo=element('div','simInfo');
 simInfo.append('世界',$('time'));
 const playWorld=button('do-play','play','开始模拟',()=>{runAppAction('play');focusStage()},true);
 const reset=button('do-reset','reset','重置模拟…',()=>{
  if(confirm('重置模拟会还原角色姿态、清除抓取并把模拟计时归零。继续吗？'))runAppAction('reset');
  focusStage()
 },true);
 controls.append(simInfo,playWorld,reset);
 const hide=button('hideUI','eye','隐藏界面 · Esc 恢复',toggleHUD,true);
 const restore=button('restore','eye','显示界面',toggleHUD,true);body.append(restore);
 const display=element('div','viewportTools','视口显示'),shading=element('div','shadingModes','显示模式');
 const shades=viewportStyles.map(([name,path],i)=>{
  const b=button('shade'+i,'',name,()=>{
   world.liverMode=i;dirty=true;focusStage();
   shades.forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)))
  },true);
  b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
  b.setAttribute('aria-pressed',String(i===2));return b
 });
 shading.setAttribute('role','group');display.setAttribute('role','group');
 shading.append(...shades);display.append(shading,...viewButtons,hide);tools.before(display);
 const shelf=element('div','transportShelf','世界与动作');
 const foot=element('div','exploreKeys','操作提示');
 main.append(shelf);shelf.append(controls,foot);
 const primary=element('span','mouseHint');foot.append(primary);
 for(const [key,label,action] of [['WASD','移动'],['G','牵手'],['Q','资产库','cast'],['P','设置','prefs'],['Tab','Work','work']]){
  const item=element(action?'button':'span','key'+key);
  item.innerHTML='<kbd>'+key+'</kbd>'+label;
  if(action)item.onclick=()=>action==='work'?setView(!player):open(action);
  foot.append(item)
 }
 function hints(tips){
  const text=!player?'左键抓取 · 右键转向 · 中键平移':povPanel?'Esc 收起面板':tips|| (carry?'左键抓取 · 右键推压':window.povMouse.active?
   '左键抓取 · 右键推压 · Alt 释放鼠标':'点击场景控制视角');
  if(primary.textContent!==text)primary.textContent=text
 }
 const empty=element('div','emptyScene');
 const load=button('openAssets','folder','打开资产库',()=>open('cast'));
 load.insertAdjacentHTML('beforeend','<kbd>Q</kbd>');
 empty.append(load);empty.insertAdjacentHTML('beforeend','<small>或将模型拖入场景</small>');main.append(empty);
 const add=button('addFirstActor','library','从资产库放入',()=>open('cast'));
 const undoLast=()=>{scene.undo();focusStage()};
 const undo=button('undoPlacement','reset','撤销放入 · Z',undoLast);
 const thawScene=()=>{
  for(const a of scene.actors)a.r.pose.thaw();
  updateState();dirty=true;focusStage();refreshScene()
 };
 const thaw=button('thawAll','joint','全部解冻 · R',thawScene);
 undo.setAttribute('aria-keyshortcuts','Z');thaw.setAttribute('aria-keyshortcuts','R');
 tree.append(add,undo,thaw);
 function refreshScene(){
  const actors=scene.actors,last=actors.at(-1);
  const work=body.classList.contains('workDesk'),occupied=!!(last||scene.props.length||scene.platform);
  if(work&&autoInspect)inspecting=occupied&&!compact.matches&&!window.pad?.direct;
  rightGrip.hidden=dock.hidden=player||!inspecting;
  properties.setAttribute('aria-expanded',String(inspecting));
  const covered=work&&!compact.matches?panel&&panel!=='scene':panel||inspecting;
  empty.hidden=!!(occupied||loading||covered);
  undo.hidden=!last;undo.disabled=loading;
  if(last){
   const text='撤销放入 · '+(last.model.name||'PMX');
   undo.querySelector('span').textContent=text;undo.title=text+' · Z';undo.setAttribute('aria-label',text)
  }
  const n=actors.reduce((sum,a)=>sum+a.r.pose.locks.size,0);
  thaw.hidden=!n;
  if(n)thaw.querySelector('span').textContent='全部解冻（'+n+'）';
  pushBtn.disabled=sim.ball;
  reset.disabled=playWorld.disabled=sim.ball
 }
 // Keep the live VMD elements and their seek/step handlers.
 const transport=element('div','clipTransport','动作播放');
 const clipMeta=element('div','clipMeta'),actor=element('span','clipActor');
 clipMeta.append(actor,$('vmdTitle'));
 const row=$('vmdPlay').parentElement;
 transport.append(clipMeta,$('vmdPlay'),$('vmdTime'),$('vmdClock'),$('vmdClear'));
 row.remove();document.querySelector('label[for="vmdTime"]').remove();
 shelf.append(transport);
 transport.refreshClip=installMotionRail(transport,$('vmdTime'),element);
 function sync(){
  const name=sim.ball?'未选择角色':$('name').textContent;
  if(actor.textContent!==name)actor.textContent=name;
  const text=running?'暂停模拟':now?'继续模拟':'开始模拟';
  if(playWorld.title!==text){
   playWorld.innerHTML=svg(running?'pause':'play');
   playWorld.title=text;playWorld.setAttribute('aria-label',text)
  }
  flight.setAttribute('aria-pressed',!player);pov.setAttribute('aria-pressed',player);
  body.classList.toggle('povMode',player);
  const tabName=player?'Work':'Explore';
  if($('keyTab').lastChild.nodeValue!==tabName)$('keyTab').lastChild.nodeValue=tabName;
  if(player!==lastPlayer){
   lastPlayer=player;povPanel=null;window.workbench?.view();layout()
  }
 }
 function setView(next){
  body.classList.remove('clean');focusStage();
  if(player!==next){
   // Save the eye before changing the viewport's aspect ratio.
   beginFlight();
   body.classList.toggle('povMode',next);
   runAppAction('playerToggle');
   sync();resizeCamera()
  }else if(next)window.povMouse.enter()
 }
 function toggleHUD(){
  body.classList.toggle('clean');focusStage();resizeCamera()
 }
 function resizeCamera(){
  if(!drag&&!pointer)cursor=null;
  dirty=true
 }
 function splitter(side,pane,property){
  const left=side==='Left',direction=left?1:-1;
  const handle=element('div','resize'+side,left?'调整左侧宽度':'调整属性宽度');
  handle.className='resizeGrip';handle.tabIndex=0;
  handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
  handle.setAttribute('aria-controls',pane.id);handle.title='拖动调整宽度 · 双击还原';
  const set=width=>{body.style.setProperty(property,clamp(width,270,480)+'px')};
  handle.onpointerdown=e=>{
   if(e.button)return;
   const x=e.clientX,w=pane.getBoundingClientRect().width;
   handle.setPointerCapture(e.pointerId);
   handle.onpointermove=move=>set(w+direction*(move.clientX-x))
  };
  handle.onlostpointercapture=()=>{handle.onpointermove=null;focusStage()};
  handle.ondblclick=()=>body.style.removeProperty(property);
  handle.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
   e.preventDefault();set(pane.clientWidth+direction*(e.key==='ArrowRight'?12:-12))
  };
  main.append(handle);return handle
 }
 const leftGrip=splitter('Left',sidebar,'--side'),rightGrip=splitter('Right',dock,'--rail');
 // Remember each side independently, including while hidden in POV.
 function layout(){
  const key=player?povPanel:panel;
  leftGrip.hidden=sidebar.hidden=!key;
  for(const [page,[b]] of Object.entries(leftPages))b.setAttribute('aria-expanded',String(page===key));
  if(key&&sidebar.dataset.page!==key){
   const [trigger,title,page]=leftPages[key];
   panelTitle.innerHTML=trigger.querySelector('svg').outerHTML+title;
   for(const el of sections)if(sidebar.contains(el))
    el.classList.toggle('omit',page?el!==page:[cast,guide,tree].includes(el));
   sidebar.dataset.page=key;sidebar.setAttribute('aria-label',title);
   sidebar.scrollTop=0
  }
  if(key==='cast')window.modelLibrary?.refresh();
  refreshScene();resizeCamera()
 }
 function close(reenter=false){
  if((player?povPanel:panel)==='cast')window.modelLibrary?.finishEditing();
  if(player)povPanel=null;else panel=null;
  layout();focusStage();
  if(player&&reenter)window.povMouse.enter();hints('')
 }
 function closeLibrary(){
  if(player||window.pad?.direct){close();return}
  if(panel!=='cast')return;
  if(compact.matches)close();else open('scene')
 }
 function open(key){
  if(!player&&body.classList.contains('wkSplit'))window.workbench?.open('timeline');
  const prior=player?povPanel:panel;
  if(prior===key){close(true);return}
  rightTouch.stop();body.classList.remove('clean');
  if(prior==='cast')window.modelLibrary?.finishEditing();
  if(player){
   if(carry||!$('holdMenu').hidden)return;
   povPanel=key;window.povMouse.leave();held.clear();release();updateState()
  }else{
   if(compact.matches||window.pad?.direct)inspecting=false;
   latest='left';panel=key
  }
  layout();focusStage();hints('')
 }
 function inspect(on){
  if(on&&(compact.matches||window.pad?.direct))close();
  autoInspect=false;inspecting=on;latest='right';layout();focusStage()
 }
 compact.addEventListener('change',()=>{
  if(compact.matches&&inspecting&&panel){
   if(latest==='right')panel=null;else inspecting=false;
  }
  layout()
 });
 function escape(){
  if(window.explore?.cancel())return;
  if(body.classList.contains('clean'))toggleHUD();
  else if(!$('holdMenu').hidden){closeHolds();focusStage()}
  else if(drag||pointer||orbit||fingerDrag||jawDrag||rightTouch.held||seeking){release();updateState()}
  else if(povPanel)close(true);
  else if(player){window.povMouse.leave();focusStage();hints('')}
  else if(inspecting&&(!panel||latest==='right'))inspect(false);
  else if(panel)close();
  else focusStage()
 }
 window.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.isComposing||$('liverWindow')?.open||!$('actorMenu').hidden)return;
  if(e.target.closest?.('.bgMCP'))return;
  if(e.altKey){
   if(e.shiftKey||e.target.isContentEditable||e.target.matches?.('textarea,select,input:not([type=range]):not([type=checkbox])'))return;
   if(e.code!=='KeyR'&&e.code!=='KeyS')return;
   e.preventDefault();e.stopImmediatePropagation();
   if(!e.repeat)e.code==='KeyR'?window.viewVideo.toggle():capture();
   return
  }
  if(e.code==='Escape'){
   if(e.target.matches('input[type=search]')&&e.target.value)return;
   e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)escape();return
  }
  const local=povPanel&&sidebar.contains(e.target)&&!e.target.matches('input[type=search],input[type=text],textarea,select')&&!e.target.isContentEditable;
  if(e.target!==stage&&!local)return;
  const action=e.code==='Tab'&&!e.shiftKey&&!local?()=>setView(!player):
   e.code==='KeyQ'?()=>open('cast'):e.code==='KeyP'&&player?()=>open('prefs'):
   !local&&!povPanel&&!e.shiftKey&&e.code==='KeyR'?thawScene:
   !local&&!povPanel&&!e.shiftKey&&e.code==='KeyZ'?undoLast:null;
  if(action){e.stopImmediatePropagation();e.preventDefault();if(!e.repeat)action()}
  else if(povPanel&&e.target===stage)e.stopImmediatePropagation()
 },true);
 document.addEventListener('pointerdown',e=>{
  if(dock.contains(e.target))latest='right';
  if(!player&&sidebar.contains(e.target))latest='left';
  if(stage.contains(e.target)&&!e.target.closest('button')){
   if(povPanel){e.stopImmediatePropagation();e.preventDefault();close(true)}
   else focusStage()
  }
 },true);
 document.addEventListener('focusin',e=>{
  if(e.target!==stage)held.clear();
 });
 layout();return {sync,hints,open,close,closeLibrary,inspect,refreshScene,get povPanel(){return povPanel}}
}
