// Desktop HUD. Keep the original inputs and click handlers as the source of truth.
(()=>{
 if(!sim||!gpu)return;
 const $id=id=>document.getElementById(id), find=q=>document.querySelector(q);
 const sidebar=find('aside'),bar=find('.actions'),header=find('header'),tools=find('.tools');
 const icons={
  camera:'M2 7h5l2-3h6l2 3h5v13H2ZM8 13a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  people:'M9 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10M1 21c0-9 16-9 16 0M17 4a4 4 0 0 1 0 8m1 3q5 1 5 6',
  help:'M8 8a4 4 0 1 1 6 3.5q-2 1-2 3M12 19v.2',
  gear:'M3 6h5m5 0h8M3 18h10m5 0h3M3 12h11m5 0h2M8 4v4h5V4ZM14 10v4h5v-4ZM13 16v4h5v-4Z',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  exit:'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
  close:'M5 5l14 14M19 5 5 19',
  push:'M13 2 4 14h7l-1 8 10-13h-8Z',
  play:'M6 3v18l15-9Z',pause:'M8 4v16M16 4v16',
  eye:'M1 12Q12 -4 23 12Q12 28 1 12ZM9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
  reset:'M4 4v6h6M4 10a8.3 8.3 0 1 1 1 7',
  home:'M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0',
  pulse:'M2 12h5l3-8 4 16 3-8h5',
  heart:'M12 21 3 12C-2 4 8 0 12 7 16 0 26 4 21 12Z',
  folder:'M2 6V4h7l3 3h10v13H2V6Zm0 5h20',
  file:'M5 2h9l5 5v15H5ZM12 10v8m-4-4h8',
  ball:'M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20'
 };
 const svg=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[k]+'"/></svg>';
 function button(id,icon,label,action,compact=false){
  const b=document.createElement('button');b.id=id;b.type='button';b.title=label;b.setAttribute('aria-label',label);
  b.innerHTML=(icon?svg(icon):'')+(compact?'':'<span>'+label+'</span>');b.onclick=action;return b
 }
 document.title='PMX Studio · 自由模式';
 stage.setAttribute('aria-label','场景，V 切换飞行和 POV，Q 打开角色列表，Z 撤销放入，E 或中键旋转，右键或 F 冻结抓取部位，R 全部解冻，Home 视角复位');
 find('.brand').innerHTML='<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#6485ff" d="M6 1h4v1h2v1h2v1h1v8h-2v1h-2v1H9v1H7v-1H5v-1H3v-1H1V4h1V3h2V2h2Z"/><path fill="#365bdc" d="M1 5h2v1h2v1h2v1h1v7H7v-1H5v-1H3v-1H1Z"/><path fill="#183892" d="M15 5h-2v1h-2v1H9v1H8v7h1v-1h2v-1h2v-1h2Z"/><path fill="white" d="M4 4h2v1H4zm2-1h2v1H6Z"/></svg><div>PMX <b>Studio</b></div>';
 const name=document.createElement('span');name.id='who';$id('readout').prepend(name);
 const picker=button('roster','people','角色',()=>open('cast'));
 const settings=button('prefs','gear','游戏设置',()=>open('prefs'),true);
 const help=button('guide','help','玩法与按键',()=>open('guide'),true);
 const full=button('full','full','切换全屏',async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{msg('当前浏览器不支持全屏',1500)}
 },true);
 full.hidden=!document.fullscreenEnabled;
 document.addEventListener('fullscreenchange',()=>full.innerHTML=svg(document.fullscreenElement?'exit':'full'));
 function capture(){
  if(!cam||!world.width||!world.height)return;
  try{
   // Read in the same task as drawing. No persistent WebGL buffer or HUD layer.
   gpu.draw(cam,$id('grid').checked,true);
   const link=document.createElement('a'),date=new Date();
   const stamp=[date.getFullYear(),date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes(),date.getSeconds(),date.getMilliseconds()]
    .map((v,i)=>String(v).padStart(i===6?3:2,'0')).join('-');
   link.download='PMX-Studio-'+stamp+'.png';
   link.href=world.toDataURL('image/png');
   if(!link.href.startsWith('data:image/png'))throw Error('PNG');
   document.body.append(link);link.click();link.remove();
   msg('截图已生成 · '+world.width+' × '+world.height,1400)
  }catch{msg('截图失败，请检查浏览器下载权限和贴图来源',3000)}
  finally{dirty=true}
 }
 const photo=button('capture','camera','截图 · F8',capture,true);
 const hide=button('hideUI','eye','隐藏界面 · Tab',toggleHUD,true);
 const quick=button('quick','ball','切回球体',()=>{$id('ball').click();close()});
 const resetView=$id('home');resetView.innerHTML=svg('home');resetView.title='视角复位 · Home';resetView.setAttribute('aria-label','视角复位');
 const panelTitle=document.createElement('h2'),cap=document.createElement('div');
 cap.className='panelTop';cap.append(panelTitle,button('dismiss','close','关闭',close,true));
 const sections=[...sidebar.querySelectorAll('section')],cast=sections[0],guide=sections.at(-1);
 sidebar.prepend(cap);
 const imports=document.createElement('div');imports.id='imports';
 for(const [id,label,icon] of [['folder','导入文件夹','folder'],['single','选择文件','file']]){
  const b=$id(id);b.innerHTML=svg(icon)+label;imports.append(b)
 }
 $id('files').accept='.pmx,.vrm,.glb,.fbx,image/*';
 const formats=document.createElement('small');formats.textContent='PMX · VRM · GLB 人形　/　GLB · FBX 物件';
 imports.append(formats);cast.append(imports);
 const scenery=document.createElement('div');scenery.id='scenery';cast.append(scenery);
 let editingProp=null;
 function propControls(prop,i){
  const box=document.createElement('div'),row=document.createElement('div'),title=document.createElement('strong');
  row.className='propRow';box.className='propBox';
  title.textContent=(i+1)+'　'+prop.model.name;title.title=prop.model.name;
  const edit=document.createElement('button'),del=document.createElement('button');
  edit.textContent=editingProp===prop?'收起':'编辑';
  edit.setAttribute('aria-expanded',editingProp===prop);
  edit.onclick=()=>{editingProp=editingProp===prop?null:prop;refreshProps()};
  del.className='deleteProp';del.textContent='删除';del.title='从场景中删除，保留模型库副本';
  del.onclick=()=>scene.removeProp(prop);
  row.append(title,edit,del);box.append(row);
  if(editingProp===prop)box.append(propEditor(prop));
  return box
 }
 function refreshProps(){
  if(!scene.props.includes(editingProp))editingProp=null;
  scenery.hidden=!scene.props.length;
  const title=document.createElement('h3');title.textContent='场景物件 · '+scene.props.length;
  scenery.replaceChildren(title,...scene.props.map(propControls))
 }
 const back=$id('ball');cast.append(back);back.addEventListener('click',close);
 tools.replaceChildren(quick,help,settings,photo,hide,full,resetView);
 const scene=window.castScene;
 if(scene){
  const options=document.createElement('div');options.id='sceneTools';
  options.innerHTML='<label class="row">追加角色<input type="checkbox" id="appendActor"></label><div id="actorList"></div><div class="sceneActions"><button id="platform">放置平台</button><button id="removeActor">移除选中</button></div>';
  cast.insertBefore(options,imports);
  $id('platform').onclick=()=>scene.toggle();
  $id('removeActor').onclick=()=>scene.remove();
  window.refreshCast=()=>{
   window.actorMenu?.close();
   refreshProps();
   options.hidden=!scene.actors.length;
   if(options.hidden)$id('appendActor').checked=false;
   $id('platform').textContent=scene.platform?'撤掉平台':'放置平台';
   $id('removeActor').disabled=!scene.multi;
   $id('actorList').replaceChildren(...scene.actors.map((a,i)=>{
    const b=document.createElement('button');
    b.textContent=(i+1)+'　'+(a.model.name||'PMX');
    b.setAttribute('aria-pressed',a.r===sim);
    b.onclick=()=>{endFlight();scene.activate(a);close()};
    return b
   }))
  };
  window.refreshCast();
  window.modelLibrary=mountLibrary(cast,imports);
  options.after(scenery)
 }
 const proxy=(id,ico,label)=>button('do-'+id,ico,label,()=>{$id(id).click();stage.focus({preventScroll:true})});
 const start=proxy('play','play','Alive'),pushBtn=proxy('push','push','推一下');
 const resetBtn=proxy('reset','reset','重来');
 const activeRag=proxy('activeRag','pulse','主动布娃娃');
 $id('activeRag').hidden=true;
 bar.append(picker,start,activeRag,pushBtn,resetBtn);
 driveUI();
 const modes=document.createElement('div');modes.id='viewModes';
 modes.setAttribute('role','group');modes.setAttribute('aria-label','视角 · V');
 function setView(pov){
  close();
  if(pov!==player)$id('playerToggle').click();
  else if(pov)window.povMouse.enter();
  stage.focus({preventScroll:true})
 }
 const flight=button('flightMode','', '飞行',()=>setView(false));
 const pov=button('do-playerToggle','', 'POV',()=>setView(true));
 flight.textContent='飞行';pov.textContent='POV';
 modes.append(flight,pov);tools.prepend(modes);
 const reticle=document.createElement('div');reticle.id='reticle';reticle.hidden=true;
 reticle.setAttribute('aria-hidden','true');stage.append(reticle);
 let previousGuide='',guideTimer;
 const hint=document.createElement('div');hint.id='tips';stage.append(hint);
 const restore=button('restore','eye','显示界面 · Tab',toggleHUD,true);document.body.append(restore);
 let panel=null;
 function close(){
  window.modelLibrary?.finishEditing();
  sidebar.hidden=true;panel=null;document.body.classList.remove('drawer');
  for(const b of [picker,help,settings])b.setAttribute('aria-expanded','false')
 }
 function open(key){
  rightTouch.stop();
  document.body.classList.remove('clean');
  if(key===panel){close();return}
  if(key==='cast')window.modelLibrary?.refresh();
  window.povMouse.leave();close();closeHolds();panel=key;
  const [title,trigger]={cast:['角色与场景',picker],prefs:['游戏设置',settings],guide:['玩法与按键',help]}[key];
  trigger.setAttribute('aria-expanded','true');panelTitle.textContent=title;
  for(const el of sections)el.classList.toggle('omit',key==='cast'?el!==cast:key==='guide'?el!==guide:el===cast||el===guide);
  sidebar.hidden=false;sidebar.scrollTop=0;document.body.classList.add('drawer')
 }
 function toggleHUD(){
  close();document.body.classList.toggle('clean');stage.focus({preventScroll:true})
 }
 function sync(){
  const ball=sim.ball;
  name.textContent=ball?'测试球':$id('name').textContent;
  quick.hidden=ball&&!loading;quick.lastChild.textContent=loading?'取消加载':'切回球体';
  back.classList.toggle('omit',!!(ball&&!storedModel&&!loading));
  start.innerHTML=svg(running?'pause':'play')+'<span>'+(running?'暂停':now?'继续':'Alive')+'</span>';
  pushBtn.hidden=player&&!ball&&!experimentsOn();
  pushBtn.innerHTML=svg(player&&!ball?'pulse':'push')+'<span>'+$id('push').textContent.replace(/^↗　| H$/g,'')+'</span>';
  for(const b of [start,pushBtn]){b.title=b.lastChild.textContent;b.setAttribute('aria-label',b.title)}
  flight.setAttribute('aria-pressed',!player);pov.setAttribute('aria-pressed',player);
  window.povMouse.sync();
  const tips=drag?.arms?'滚轮调手间距   ·   松开 G 放手':drag?'滚轮调距离   ·   按住 E 或中键旋转   ·   右键或 F 冻结   ·   R 解冻':carry?.lying?'A / D 侧身   ·   空白处右键转头   ·   H 起身':player&&!ball?'WASD 移动   ·   长按 G 后左键点手'+(experimentsOn()?'   ·   H 实验性玩法':''):'左键拖拽   ·   滚轮缩放   ·   K Alive 或暂停';
  const guideText=seeking?tips:player&&!carry&&!drag&&$id('holdMenu').hidden
   ?(window.povMouse.active?'鼠标转头   ·   左键抓取   ·   右键短推 / 长按抚摸   ·   Alt 释放鼠标'+(experimentsOn()?'   ·   H 实验性玩法':''):'点击场景控制视角   ·   V 切换飞行'):tips;
  if(previousGuide!==guideText){
   previousGuide=guideText;
   hint.innerHTML=guideText.replace(/Alt|长按 G|按住 E|中键|右键|左键|滚轮|空格|WASD|A \/ D|[FHRK]/g,key=>'<kbd>'+key+'</kbd>');
   hint.classList.add('showGuide');
   clearTimeout(guideTimer);
   guideTimer=setTimeout(()=>hint.classList.remove('showGuide'),3200)
  }
  if(!$id('holdMenu').hidden){close();document.body.classList.remove('clean')}
 }
 function keydown(e){
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.code==='F8'){e.preventDefault();if(!e.repeat)capture();return}
  if(e.code==='Escape'){close();closeHolds();document.body.classList.remove('clean');return}
  if(e.target.matches?.('input:not([type=range]):not([type=checkbox]),select,textarea'))return;
  if(e.code==='Tab'&&!e.repeat&&!e.shiftKey&&e.target===stage){e.preventDefault();toggleHUD()}
  if(e.code==='KeyQ'&&!e.repeat){open('cast');sync()}
  if(e.code==='KeyZ'&&!e.repeat)scene?.undo();
  if(e.code==='KeyP'&&!e.repeat)open('prefs');
  if(e.code==='Slash'&&!e.repeat)open('guide')
 }
 window.povMouse=installPovMouse(reticle,()=>!panel,sync);
 if(scene)window.actorMenu=installActorMenu(scene,close);
 const observe=new MutationObserver(sync);
 for(const id of ['name','state','play','ball','holdMenu','push'])observe.observe($id(id),{childList:true,attributes:true,attributeFilter:['hidden']});
 document.addEventListener('pointerdown',e=>{if(panel&&!sidebar.contains(e.target)&&!e.target.closest('button'))close()},true);
 window.addEventListener('keydown',keydown,true);
 $id('heat').checked=false;$id('heat').onchange?.();dirty=true;
 const wheelRow=document.createElement('label');wheelRow.className='row';
 wheelRow.innerHTML='反转抓取滚轮<input type="checkbox" id="invertGrabWheel" checked>';
 wheelRow.title='仅影响飞行和 POV 中抓住物体后的拉近、推远';
 const invert=wheelRow.lastChild;
 try{invert.checked=localStorage.getItem('pmx-studio-invert-grab')!=='0'}catch{}
 invert.onchange=()=>{try{localStorage.setItem('pmx-studio-invert-grab',invert.checked?'1':'0')}catch{}};
 $id('probePanel').prepend(wheelRow);
 const detail=document.createElement('label');detail.className='row';detail.innerHTML='显示接触数据<input type="checkbox">';
 detail.lastChild.onchange=e=>{document.body.classList.toggle('details',e.target.checked);dirty=true};
 $id('probePanel').append(detail);
 $id('probePanel').insertAdjacentHTML('afterbegin','<h2>触感与衣物</h2>');
 for(const p of guide.querySelectorAll('p')){
  if(p.textContent.includes('Q 下降')||p.textContent.includes('Shift 加左键')||p.textContent.includes('按住 Z'))p.remove()
 }
 guide.insertAdjacentHTML('afterbegin','<h2>快捷操作</h2><p>Q 角色与导入　Z 撤销放入<br>P 设置　K 播放或暂停　F8 截图<br>Home 视角复位　空手中键拖动平移<br>飞行和 POV 抓住后滚轮拉近或推远。POV 转头时抓取目标跟随准星。按住 E 或中键旋转，右键或 F 冻结当前部位，R 全部解冻。<br>飞行时空格上升，Shift 下降。POV 时空格跳跃，Shift 潜行。<br>V 切换飞行与 POV。POV 下移动鼠标转头，长按 G 后左键点手牵起，松开 G 放手。左键按准星抓取，鼠标上侧键（前进键）轻推准星处。Alt（Option）释放鼠标，右键角色可删除、雕像化、切换配件或表情。右键物件可编辑、复位或删除。点击场景恢复。<br>对准角色右键短按推一下，长按并移动抚摸，大幅划动带动身体。空白处右键转头。左键抓住部位后，右键冻结。<br>载入角色后，按 Q 勾选「追加角色」可放入多只。点击身体即可选中。<br>点击场景后按 Tab 隐藏或显示界面。按 Esc 切回球体。若浏览器先解除了鼠标锁定，再按一次。</p>');
 close();sync();document.body.classList.add('park');stage.focus({preventScroll:true})
})();

// While locked, browsers report relative mouse movement and frozen client
// coordinates. Face and finger edits use a virtual cursor. A whole-body
// grip stays on the view ray and leaves free look active, except during E.
function installPovMouse(reticle,clearPanel,refresh){
 let active=false,pending=false,free=false,press=false,x=0,y=0;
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
 const locked=()=>document.pointerLockElement===stage;
 const ready=()=>player&&!carry&&$('holdMenu').hidden&&clearPanel();
 function centre(){
  x=stage.clientWidth/2;y=stage.clientHeight/2;cursor=[x,y];
  tether.hidden=true;reticle.style.left=reticle.style.top='50%'
 }
 function leave(){
  if(active||pending){
   active=pending=free=press=false;
   held.clear();release();cursor=null
  }
  if(locked())document.exitPointerLock();
  tether.hidden=true;reticle.hidden=true;stage.classList.remove('aiming')
 }
 function sync(){
  if(!ready()){if(active||pending||locked())leave();return}
  if(!editingDetail())tether.hidden=true;
  reticle.hidden=!active;
  stage.classList.toggle('aiming',active)
 }
 function fallback(){
  if(!pending||!ready())return;
  pending=false;active=free=true;centre();refresh()
 }
 function enter(){
  if(!ready()||pending||active)return;
  pending=true;centre();
  if(!stage.requestPointerLock){fallback();return}
  try{stage.requestPointerLock()?.catch(fallback)}catch{fallback()}
 }
 document.addEventListener('pointerlockerror',fallback);
 document.addEventListener('pointerlockchange',()=>{
  if(locked()){
   if(!ready()||(!pending&&!active)){document.exitPointerLock();return}
   pending=free=false;active=true;centre()
  }else if(active&&!free)leave();
  refresh()
 });
 window.addEventListener('blur',()=>{if(active||pending){leave();refresh()}});
 window.addEventListener('keydown',e=>{
  if((e.code==='AltLeft'||e.code==='AltRight')&&(active||pending)){
   e.preventDefault();leave();refresh()
  }
 },true);
 const down=stage.onpointerdown,move=stage.onpointermove,up=stage.onpointerup;
 const event=()=>{
  const box=stage.getBoundingClientRect();
  return {clientX:box.left+x,clientY:box.top+y,button:0,target:stage,pointerType:'mouse'}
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
 document.addEventListener('mousemove',e=>{if(locked())motion(e)});
 document.addEventListener('mouseup',e=>{if(locked()&&e.button===0)drop()});
 for(const type of ['mouseup','auxclick'])document.addEventListener(type,e=>{
  if(e.button===4&&active&&player)e.preventDefault()
 },true);
 return {enter,leave,sync,get active(){return active}}
}

// Shared inspector for the object list and the in-scene context menu.
function propEditor(prop){
 const box=document.createElement('div'),sliders=[];
 box.className='propEditor';
 for(const [key,caption,min,max,step] of [['x','左右',-8,8,.01],['y','高度',-3,8,.01],['z','前后',-8,8,.01],['angle','转向',-180,180,1],['pitch','俯仰',-180,180,1],['roll','侧倾',-180,180,1],['size','大小',.05,8,.01]]){
  const row=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
  Object.assign(slider,{type:'range',min,max,step,name:key});
  const show=()=>{
   slider.value=prop[key];
   value.textContent=prop[key]+(key==='size'?'×':step===1?'°':' m')
  };
  slider.oninput=()=>{prop[key]=+slider.value;prop.update();show()};
  sliders.push(show);show();row.append(caption,slider,value);box.append(row)
 }
 const reset=document.createElement('button');reset.textContent='恢复初始位置和大小';
 reset.onclick=()=>{prop.reset();sliders.forEach(show=>show())};
 box.append(reset);return box
}

function installActorMenu(scene,closePanel){
 const menu=document.createElement('div');
 menu.id='actorMenu';menu.hidden=true;menu.setAttribute('role','dialog');
 menu.setAttribute('aria-label','角色操作');document.body.append(menu);
 let option=false;
 function close(){menu.hidden=true;menu.replaceChildren()}
 function label(tag,text){
  const el=document.createElement(tag);el.textContent=text;return el
 }
 function action(text,fn){
  const b=label('button',text);b.type='button';b.onclick=fn;return b
 }
 const names={goggles:'护目镜',glasses:'眼镜',scarfa:'围巾',mask:'面罩',horns:'角',wings:'翅膀',
  glove:'手套',shoes:'鞋子','pants-metal':'裤装金属件','pants-leather':'裤装皮饰',
  'vest-metal':'背心金属件','vest-leather':'背心皮饰','topzip-metal':'拉链'};
 const accessory=/帽|眼鏡|眼镜|飾|饰|围巾|手套|护目|面具|リボン|アクセ|メガネ|髪留|帽子|マフラー|goggles|glasses|scarf|ribbon|bracelet|necklace|earring|hairpin|accessor|backpack|belt|glove|pendant|ヘッドホン|headphone|choker|\bhat\b/i;
 function openProp(prop,x,y){
  closePanel();close();
  menu.setAttribute('aria-label','编辑静态网格');
  const top=label('div',''),exit=action('×',close);top.className='contextHead';
  exit.setAttribute('aria-label','关闭');
  top.append(label('strong',prop.model.name),exit);
  const del=action('从场景删除',()=>{close();scene.removeProp(prop)});
  del.className='deleteProp';
  menu.append(top,propEditor(prop),del);place(x,y,exit)
 }
 function open(a,x,y){
  closePanel();close();
  menu.setAttribute('aria-label','角色操作');
  const {r,model}=a;
  const title=label('strong',(scene.actors.indexOf(a)+1)+'　'+(model.name||'PMX'));
  const top=document.createElement('div');top.className='contextHead';
  const exit=action('×',close);exit.setAttribute('aria-label','关闭');
  top.append(title,exit);menu.append(top);
  const tools=document.createElement('div');tools.className='contextGrid';
  const statue=action(r.statue?'解除雕像':'雕像化',()=>{
   if(r===sim){release();palmPins.clear()}
   if(!r.statue)r.pose.thaw();
   r.setStatue(!r.statue);updateState();dirty=true;close();
   msg(r.statue?'姿势已固定 · 拖动整只角色，按住 E 或中键旋转':'已恢复关节活动',1600)
  });statue.id='makeStatue';statue.setAttribute('aria-pressed',r.statue);
  const remove=action('删除角色',()=>{close();scene.remove(a)});remove.id='deleteActor';
  tools.append(statue,remove);menu.append(tools);
  const items=model.mats.filter(m=>m.size&&m.color[3]>=.12&&!m.expressionLayer&&
   (Object.hasOwn(names,m.label.toLowerCase())||accessory.test(m.label)||accessory.test(m.english||'')));
  const keys=[...(model.presets?.keys()||[])];
  const extras=['OO 眼','>< 眼','一字眼','星星眼','爱心眼','缩瞳','哭泣','脸红','生气','吐舌','鼓腮','眯眼笑'];
  const titles={eyesnone:'隐藏眼睛',mouthdepress:'撇嘴',mouthFunnel:'拢嘴',mouthPucker:'噘嘴',mouthLeft:'向左偏',mouthRight:'向右偏',
   mouthRollUpper:'抿上唇',mouthRollLower:'抿下唇',mouthShrugUpper:'抬上唇',mouthShrugLower:'抬下唇',mouthClose:'合嘴',
   L_eyesmile:'左眼笑',R_eyesmile:'右眼笑',eyeSmile_L:'左眼笑',eyeSmile_R:'右眼笑',eyeBlinkLeft_bu:'左闭眼',eyeBlinkRight_bu:'右闭眼',
   'ウィンク2':'左眨眼 2','ウィンク2右':'右眨眼 2','い':'口型 I','う':'口型 U','え':'口型 E','お':'口型 O'};
  for(const [side,prefix] of [['Left','左'],['Right','右']])
   for(const [key,name] of Object.entries({Dimple:'酒窝',UpperUp:'提上唇',LowerDown:'降下唇',Press:'压唇'}))
    titles['mouth'+key+side]=prefix+name;
  const caption=k=>Object.hasOwn(titles,k.normalize('NFKC'))?titles[k.normalize('NFKC')]:k;
  const tabs=label('div',''),pages=label('div',''),current=label('span','');
  tabs.className='contextTabs';pages.className='contextPages';
  const buttons=[];
  function highlight(){
   const key=r.surface.presetName;
   current.textContent=key?caption(key):'默认表情';current.title=key;
   for(const el of buttons)el.setAttribute('aria-pressed',el.dataset.shape===key)
  }
  function preset(key){
   const b=action(key?caption(key):'还原',()=>{
    if(!r.surface.setPreset(r.surface.presetName===key?'':key)){msg('此表情的顶点位移超出范围',1800);return}
    highlight();dirty=true
   });
   b.dataset.shape=key;b.title=key;buttons.push(b);return b
  }
  function page(title,kind,entries){
   if(!entries.length)return;
   const grid=label('div','');grid.className='contextGrid '+kind;grid.append(...entries);
   const tab=action(title,()=>{
    for(const el of tabs.children)el.setAttribute('aria-pressed',el===tab);
    for(const el of pages.children)el.hidden=el!==grid;
    pages.scrollTop=0
   });
   tabs.append(tab);pages.append(grid)
  }
  if(keys.length){
   const state=label('div','');state.className='contextState';
   state.append(current,preset(''));menu.append(state);
   page('彩蛋','expressions special',extras.filter(k=>keys.includes(k)).map(preset));
   page('表情','expressions',keys.filter(k=>!extras.includes(k)).map(preset));
   highlight()
  }
  page('配件','accessories',items.map(m=>{
   const key=m.label.toLowerCase();
   const b=action(Object.hasOwn(names,key)?names[key]:m.label,()=>{
    m.hidden=!m.hidden;b.setAttribute('aria-pressed',!m.hidden);
    a.query=null;dirty=true
   });
   b.title=m.label;b.setAttribute('aria-pressed',!m.hidden);return b
  }));
  if(tabs.children.length){
   menu.append(tabs,pages);tabs.firstChild.click()
  }
  place(x,y,exit)
 }
 function place(x,y,exit){
  menu.hidden=false;menu.scrollTop=0;
  function position(at,size,limit){
   return clamp(at+size+14<=limit?at+6:at-size-6,8,Math.max(8,limit-size-8))+'px'
  }
  menu.style.left=position(x,menu.offsetWidth,innerWidth);
  menu.style.top=position(y,menu.offsetHeight,innerHeight);
  exit.focus({preventScroll:true})
 }
 window.addEventListener('keydown',e=>{
  if(e.code==='AltLeft'||e.code==='AltRight'){
   option=true;return
  }
  if(menu.hidden)return;
  if(e.code==='Escape'){
   e.stopImmediatePropagation();e.preventDefault();close();return
  }
  if(menu.contains(e.target)&&e.target.type==='range'&&/^(Arrow|Home|End|Page)/.test(e.code)){
   e.stopImmediatePropagation();return
  }
  if(!['Tab','Space','Enter'].includes(e.code))close();
  else e.stopImmediatePropagation()
 },true);
 document.addEventListener('pointerdown',e=>{
  if(menu.contains(e.target))return;
  close();
  const available=option||e.altKey;
  if(e.button!==2){option=false;return}
  if(!available||!stage.contains(e.target)||drag||pointer||carry||!cam||(!scene.actors.length&&!scene.props.length))return;
  e.preventDefault();e.stopImmediatePropagation();
  const [x,y]=xy(e),{owner,prop}=scene.trace(cam.eye,ray(x,y));
  if(prop)openProp(prop,e.clientX,e.clientY);
  else if(owner)open(owner,e.clientX,e.clientY)
 },true);
 window.addEventListener('keyup',e=>{if(e.code==='AltLeft'||e.code==='AltRight')option=false},true);
 menu.oncontextmenu=e=>e.preventDefault();
 window.addEventListener('resize',close);
 window.addEventListener('blur',()=>{option=false;close()});
 return {close}
}
