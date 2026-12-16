// Desktop HUD. Inputs hold settings; optional buttons invoke application actions.
(()=>{
 if(!sim||!gpu)return;
 const $id=id=>document.getElementById(id), find=q=>document.querySelector(q);
 const sidebar=find('aside'),bar=find('.actions'),header=find('header'),tools=find('.tools');
 const icons={
  library:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
  scene:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  joint:'M7 14 14 7M10 17l7-7M14 7a3 3 0 1 1 5-3 3 3 0 1 1-2 6M10 17a3 3 0 1 1-5 3 3 3 0 1 1 2-6',
  surface:'M2 6q5-4 10 0t10 0v12q-5 4-10 0T2 18zM2 12q5-4 10 0t10 0M8 5v12M16 8v11',
  motion:'M4 12 11 5l7 7-7 7zM16 5l6 7-6 7',
  actor:'M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M4 9l8 2 8-2M12 11v4M8 22l4-7 4 7',
  prop:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  grid:'M6 5h12l4 14H2zM4 12h16M10 5 8 19M14 5l2 14',
  skeleton:'M10 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0M12 6v8M3 13l4-5 5 1 5-1 4 5M6 22l2-6 4-2 4 2 2 6',
  colliders:'M3 4h11v11H3zM8 15a7 7 0 1 0 14 0 7 7 0 0 0-14 0',
  flight:'M3 11 21 3l-8 18-2-8zM11 13 21 3',
  pov:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 12h8M12 8v8',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  info:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M9 9a3 3 0 1 1 5 2.25Q12 12.5 12 14M12 17v.1',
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
 document.title='BaseGravity';
 stage.setAttribute('aria-label','场景，V 切换飞行和 POV，Q 打开资产库，Z 撤销添加，E 或中键旋转，右键或 F 锁定抓取部位，R 全部解锁，Home 视角复位');
 find('.brand').innerHTML='<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#aac6ff" d="M6 1h4v1h2v1h2v1h1v8h-2v1h-2v1H9v1H7v-1H5v-1H3v-1H1V4h1V3h2V2h2Z"/><path fill="#6b93dc" d="M1 5h2v1h2v1h2v1h1v7H7v-1H5v-1H3v-1H1Z"/><path fill="#425f9c" d="M15 5h-2v1h-2v1H9v1H8v7h1v-1h2v-1h2v-1h2Z"/><path fill="white" d="M4 4h2v1H4zm2-1h2v1H6Z"/></svg><div>BaseGravity</div>';
 const name=document.createElement('span');name.id='who';$id('readout').prepend(name);
 header.insertBefore($id('readout'),tools);
 const picker=button('roster','people','资产库 · Q',()=>open('cast'));
 const settings=button('prefs','gear','设置',()=>open('prefs'),true);
 const help=button('guide','help','快捷键',()=>open('guide'),true);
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
   link.download='BaseGravity-'+stamp+'.png';
   link.href=world.toDataURL('image/png');
   if(!link.href.startsWith('data:image/png'))throw Error('PNG');
   document.body.append(link);link.click();link.remove();
   msg('截图已生成 · '+world.width+' × '+world.height,1400)
  }catch{msg('截图失败，请检查浏览器下载权限和贴图来源',3000)}
  finally{dirty=true}
 }
 const photo=button('capture','camera','截图 · F8',capture,true);
 const hide=button('hideUI','eye','隐藏界面 · Tab',toggleHUD,true);
 const quick=$id('ball')?button('quick','ball','返回空场景',()=>{runAppAction('ball');close()}):null;
 const resetView=$id('home');
 if(resetView){resetView.innerHTML=svg('home');resetView.title='视角复位 · Home';resetView.setAttribute('aria-label','视角复位')};
 const panelTitle=document.createElement('h2'),cap=document.createElement('div');
 cap.className='panelTop';cap.append(panelTitle,button('dismiss','close','关闭',close,true));
 const appearance=document.createElement('section');
 appearance.innerHTML='<label class="row">主题<select id="studioTheme"><option value="dark">深色</option><option value="light">浅色</option><option value="system">跟随系统</option></select></label>';
 sidebar.querySelector('section').after(appearance);
 const theme=appearance.querySelector('select'),themeKey='pmx-studio-theme';
 const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
 try{
  const saved=localStorage.getItem(themeKey);
  if(['dark','light','system'].includes(saved))theme.value=saved
 }catch{}
 function applyTheme(){
  const dark=theme.value==='system'?systemTheme.matches:theme.value==='dark';
  document.body.dataset.theme=dark?'dark':'light';
  dirty=true
 }
 theme.onchange=()=>{
  applyTheme();
  try{localStorage.setItem(themeKey,theme.value)}catch{}
 };
 systemTheme.addEventListener('change',()=>{if(theme.value==='system')applyTheme()});
 applyTheme();
 const sections=[...sidebar.querySelectorAll('section')],cast=sections[0],guide=sections.at(-1);
 sidebar.prepend(cap);
 const imports=document.createElement('div');imports.id='imports';
 for(const [id,label,icon] of [['folder','导入文件夹','folder'],['single','选择文件','file']]){
  const b=$id(id);if(!b)continue;b.innerHTML=svg(icon)+label;imports.append(b)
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
  title.insertAdjacentHTML('afterbegin',svg('prop'));
  const edit=document.createElement('button'),del=document.createElement('button');
  edit.textContent=editingProp===prop?'收起':'编辑';
  edit.setAttribute('aria-expanded',editingProp===prop);
  edit.onclick=()=>{editingProp=editingProp===prop?null:prop;refreshProps()};
  del.className='deleteProp';del.textContent='删除';del.title='从场景中移除，保留资产库副本';
  del.onclick=()=>scene.removeProp(prop);
  lvTool(edit,editingProp===prop?'check':'edit',edit.textContent);lvTool(del,'trash',del.title);row.append(title,edit,del);box.append(row);
  if(editingProp===prop)box.append(propEditor(prop));
  return box
 }
 function refreshProps(){
  if(!scene.props.includes(editingProp))editingProp=null;
  scenery.hidden=!scene.props.length;
  const title=document.createElement('h3');title.textContent='场景物件 · '+scene.props.length;
  scenery.replaceChildren(title,...scene.props.map(propControls))
 }
 const back=$id('ball');if(back){cast.append(back);back.addEventListener('click',close)}
 tools.replaceChildren(...[quick,help,settings,photo,hide,full,resetView].filter(Boolean));
 const scene=window.castScene;
 if(scene){
  const options=document.createElement('div');options.id='sceneTools';
  options.innerHTML='<label class="row">保留已有角色<input type="checkbox" id="appendActor"></label><div id="actorList"></div><div class="sceneActions"><button id="platform">放置平台</button><button id="removeActor">移除选中</button></div>';
  cast.insertBefore(options,imports);
  $id('platform').onclick=()=>scene.toggle();
  $id('removeActor').onclick=()=>scene.remove();lvTool($id('removeActor'),'trash','从场景中移除选中角色','移除');
  window.refreshCast=()=>{
   queueMicrotask(updateInspector);
   window.actorMenu?.close();
   refreshProps();
   options.hidden=!scene.actors.length;
   if(options.hidden)$id('appendActor').checked=true;
   lvTool($id('platform'),'mesh',scene.platform?'移除平台':'放置平台',scene.platform?'移除平台':'放置平台');
   $id('removeActor').disabled=!scene.actors.length;
   $id('actorList').replaceChildren(...scene.actors.map((a,i)=>{
    const b=document.createElement('button');
    b.textContent=(i+1)+'　'+(a.model.name||'PMX');
    b.insertAdjacentHTML('afterbegin',svg('actor'));
    b.setAttribute('aria-pressed',a.r===sim);
    b.onclick=()=>{if(!flightEye)beginFlight();scene.activate(a);close()};
    return b
   }))
  };
  window.refreshCast();
  window.modelLibrary=mountLibrary(cast,imports);window.closeLibrary=close;
  options.after(scenery)
 }
 const actionButton=(id,ico,label)=>!$id(id)?null:button('do-'+id,ico,label,()=>{runAppAction(id);stage.focus({preventScroll:true})});
 const start=actionButton('play','play','播放'),pushBtn=actionButton('push','push','施加推力');
 const resetBtn=actionButton('reset','reset','重置模拟');
 const activeRag=actionButton('activeRag','pulse','主动驱动');
 $id('activeRag').hidden=true;
 bar.append(...[picker,start,activeRag,pushBtn,resetBtn].filter(Boolean));
 driveUI();
 const modes=document.createElement('div');modes.id='viewModes';
 modes.setAttribute('role','group');modes.setAttribute('aria-label','视角 · V');
 function setView(pov){
  close();
  if(pov!==player)runAppAction('playerToggle');
  else if(pov)window.povMouse.enter();
  stage.focus({preventScroll:true})
 }
 const flight=button('flightMode','', '飞行',()=>setView(false));
 const pov=button('do-playerToggle','', 'POV',()=>setView(true));
 flight.innerHTML=svg('flight')+'飞行';pov.innerHTML=svg('pov')+'POV';
 modes.append(pov,flight);tools.prepend(modes);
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
  if(compact.matches)showInspector(false);
  if(key===panel){close();return}
  if(key==='cast')window.modelLibrary?.refresh();
  window.povMouse.leave();close();closeHolds();panel=key;
  const [title,trigger]={cast:['资产库',picker],prefs:['设置',settings],guide:['快捷键',help]}[key];
  trigger.setAttribute('aria-expanded','true');panelTitle.replaceChildren(lvIcon({cast:'part',prefs:'sliders',guide:'info'}[key]),title);
  for(const el of sections)if(sidebar.contains(el))el.classList.toggle('omit',key==='cast'?el!==cast:key==='guide'?el!==guide:el===cast||el===guide);
  sidebar.dataset.page=key;sidebar.hidden=false;sidebar.scrollTop=0;document.body.classList.add('drawer')
 }
 function toggleHUD(){
  close();document.body.classList.toggle('clean');dirty=true;stage.focus({preventScroll:true})
 }
 function sync(){
  updateInspector();
  const ball=sim.ball;
  name.textContent=ball?'空场景':$id('name').textContent;
  if(quick){
   quick.hidden=!loading;quick.innerHTML=svg(loading?'close':'ball');
   quick.title=loading?'取消加载':'返回空场景';quick.setAttribute('aria-label',quick.title)
  }
  back?.classList.toggle('omit',true);
  if(start){start.innerHTML=svg(running?'pause':'play');start.title=(running?'暂停':now?'继续':'播放')+' · K'}
  if(pushBtn){
   pushBtn.hidden=ball||player&&!experimentsOn();
   pushBtn.innerHTML=svg(player&&!ball?'motion':'push');
   pushBtn.title=($id('push')?.textContent||'施加推力').replace(/^↗　/,'').replace(/ H$/,' · H')
  }
  for(const b of [start,pushBtn].filter(Boolean))b.setAttribute('aria-label',b.title)
  flight.setAttribute('aria-pressed',!player);pov.setAttribute('aria-pressed',player);
  window.povMouse.sync();
  const tips=drag?.arms?'滚轮调整双手间距   ·   松开 G 解除连接':drag?'滚轮调距离   ·   按住 E 或中键旋转   ·   右键或 F 锁定   ·   R 解锁':carry?.lying?'A / D 侧身   ·   空白处右键转头   ·   H 起身':player&&!ball?'WASD 移动   ·   按住 G 并选择手部'+(experimentsOn()?'   ·   H 角色托举':''):'左键拖拽   ·   滚轮缩放   ·   K 播放或暂停';
  const guideText=seeking?tips:player&&!carry&&!drag&&$id('holdMenu').hidden
   ?(window.povMouse.active?'鼠标转头   ·   左键抓取   ·   右键施力 / 长按滑动   ·   Alt 释放鼠标'+(experimentsOn()?'   ·   H 角色托举':''):'点击场景控制视角   ·   V 切换飞行'):tips;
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
  if(document.getElementById("liverWindow")?.open)return;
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
 for(const id of ['name','state','play','ball','holdMenu','push']){
  const source=$id(id);if(source)observe.observe(source,{childList:true,attributes:true,attributeFilter:['hidden']})
 }
 document.addEventListener('pointerdown',e=>{if(panel&&!sidebar.contains(e.target)&&!e.target.closest('button'))close();if(compact.matches&&!dock.hidden&&stage.contains(e.target))showInspector(false)},true);
 window.addEventListener('keydown',keydown,true);
 $id('heat').checked=false;$id('heat').onchange?.();dirty=true;
 const wheelRow=document.createElement('label');wheelRow.className='row';
 wheelRow.innerHTML='反转抓取缩放方向<input type="checkbox" id="invertGrabWheel" checked>';
 wheelRow.title='仅影响飞行和 POV 中抓住物体后的拉近、推远';
 const invert=wheelRow.lastChild;
 try{invert.checked=localStorage.getItem('pmx-studio-invert-grab')!=='0'}catch{}
 invert.onchange=()=>{try{localStorage.setItem('pmx-studio-invert-grab',invert.checked?'1':'0')}catch{}};
 appearance.append(wheelRow);
 const detail=document.createElement('label');detail.className='row';detail.innerHTML='显示接触数据<input type="checkbox">';
 detail.lastChild.onchange=e=>{document.body.classList.toggle('details',e.target.checked);dirty=true};
 $id('probePanel').append(detail);
 $id('probePanel').insertAdjacentHTML('afterbegin','<h2>接触参数</h2>');
 guide.replaceChildren();
 for(const [title,rows] of [
  ['工作区',[['Q','资产库'],['P','设置'],['K','播放 / 暂停'],['Z','撤销添加'],['F8','截图'],['Tab','隐藏 / 显示界面']]],
  ['视角',[['V','POV / 飞行'],['WASD','移动'],['空格 / Shift','跳跃或上升 / 潜行或下降'],['中键拖动','平移视角'],['Home','复位视角'],['Alt / Option','释放鼠标']]],
  ['角色互动',[['左键拖动','抓取'],['滚轮','调整抓取距离'],['E / 中键','旋转抓取部位'],['右键 / F','锁定抓取部位'],['R','全部解锁'],['按住 G + 左键','连接手部，松开 G 解除'],['H','角色托举（需在设置中启用）'],['右键','短按施力，长按滑动'],['Alt + 右键','对象菜单']]],
  ['Liver',[['F','聚焦选区'],['Home','全身取景'],['空格','模拟 / 暂停'],['Shift + 点击','多选'],['⌘ / Ctrl + Z','撤销']]]
 ]){
  const h=document.createElement('h2');h.textContent=title;guide.append(h);
  for(const [key,desc] of rows){const row=document.createElement('div'),kbd=document.createElement('kbd');row.className='shortcutRow';kbd.textContent=key;row.append(desc,kbd);guide.append(row)}
 }
 appearance.insertAdjacentHTML('afterbegin','<h2>外观与输入</h2>');
 $id('experimentalPlay').closest('section').insertAdjacentHTML('afterbegin','<h2>实验功能</h2>');
 // Reparent the live controls, preserving their original event handlers.
 const dock=document.createElement('aside');
 dock.id='inspector';dock.setAttribute('aria-label','场景与属性');
 dock.innerHTML='<div class="treeTitle">场景<span id="objectCount"></span><button type="button" title="打开资产库 · Q">＋ 导入</button></div><div class="sceneTree"><div id="previewBall">测试球</div></div><div class="subject"></div><nav aria-label="属性分类"></nav><div class="propBody"></div>';
 document.body.append(dock);
 const tree=dock.querySelector('.sceneTree'),pages=dock.querySelector('.propBody'),nav=dock.querySelector('nav');
 dock.querySelector('.treeTitle').insertAdjacentHTML('afterbegin',svg('scene'));
 $id('previewBall').insertAdjacentHTML('afterbegin',svg('ball'));
 dock.querySelector('.treeTitle button').onclick=()=>open('cast');
 const options=$id('sceneTools');
 if(options){
  cast.prepend(imports,$id('appendActor').closest('label'));
  const meta=document.createElement('details');meta.className='assetMeta';meta.innerHTML='<summary>当前模型信息</summary>';
  meta.append($id('name').closest('.row'),$id('stats'),$id('privacy'));cast.append(meta);
  tree.append(options,scenery)
 }
 const subject=dock.querySelector('.subject');
 const sectionOf=id=>$id(id).closest('section');
 const region=(icon,title,...blocks)=>{
  const page=document.createElement('div'),tab=document.createElement('button');
  tab.innerHTML=svg(icon)+'<span>'+title+'</span>';tab.type='button';nav.append(tab);pages.append(page);
  for(const block of blocks){
   block.classList.remove('omit');page.append(block)
  }
  tab.onclick=()=>{
   for(const t of nav.children)t.setAttribute('aria-pressed',String(t===tab));
   for(const el of pages.children)el.hidden=el!==page;
   pages.scrollTop=0
  };
  return tab
 };
 const globalTab=region('scene','场景',sectionOf('grav'),sectionOf('grid'));
 const rigTab=region('joint','关节',$id('joints'));
 rigTab.hidden=true;rigTab.style.display='none';
 for(const id of ['spring','dragF','cloth']){
  $id(id).hidden=true;document.querySelector('label[for="'+id+'"]').style.display='none'
 }
 sectionOf('softness').style.display='none';
 region('surface','表面',$id('probePanel'),sectionOf('softness'));
 const motionTab=region('motion','动作',$id('motionPanel'));
 globalTab.click();
 const compact=matchMedia('(max-width: 850px)');
 const inspectorButton=button('inspectorSwitch','gear','属性面板',()=>showInspector(dock.hidden),true);
 inspectorButton.innerHTML='<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1"/><path d="M14 4v16"/></svg>';
 function showInspector(show){
  if(show&&compact.matches)close();
  dock.hidden=!show;
  document.body.classList.toggle('inspecting',show);
  inspectorButton.setAttribute('aria-pressed',String(show));
  dirty=true
 }
 compact.addEventListener('change',()=>showInspector(!compact.matches));
 function updateInspector(){
  const ball=!!sim.ball;
  $id('previewBall').hidden=true;
  $id('objectCount').textContent=String((scene?.actors.length||0)+(scene?.props.length||0));
  const label=ball?'空场景':$id('name').textContent;
  dock.classList.toggle('sceneEmpty',!scene?.actors.length&&!scene?.props.length);
  if(subject.textContent!==label){subject.textContent=label;subject.title=label}
  editCurrent.hidden=ball||!scene?.actors.some(a=>a.r===sim);rigTab.disabled=ball;motionTab.disabled=!sim.action;
  if(nav.querySelector('button:disabled[aria-pressed=true]'))globalTab.click()
 }
 const viewbar=document.createElement('div');
 viewbar.id='viewbar';viewbar.setAttribute('role','toolbar');viewbar.setAttribute('aria-label','视口工具');
 viewbar.append(...[modes,resetView].filter(Boolean));
 for(const id of ['grid','skeleton','colliders']){
  const source=$id(id);
  const toggle=button('view-'+id,id,({grid:'网格',skeleton:'骨架',colliders:'碰撞体'})[id],()=>source.click(),true);
  const reflect=()=>toggle.setAttribute('aria-pressed',String(source.checked));
  source.addEventListener('change',reflect);reflect();viewbar.append(toggle)
 }
 viewbar.append(photo,full);
 document.body.append(viewbar);
 const menu=document.createElement('nav');menu.id='workspaceMenu';
 for(const [b,label,key] of [[picker,'资产库','Q'],[settings,'设置','P'],[help,'帮助','/']]){
  b.innerHTML=svg(b===picker?'library':b===settings?'settings':'info')+'<span>'+label+'</span><kbd>'+key+'</kbd>';menu.append(b)
 }
 header.insertBefore(menu,$id('readout'));
 tools.append(inspectorButton,hide);
 sidebar.id='utility';
 const clock=$id('time');clock.setAttribute('aria-label','模拟时间');
 if(resetBtn)lvTool(resetBtn,'reset','重置模拟');
 const timer=document.createElement('div');timer.className='simClock';timer.append(lvIcon('clock'),clock);
 bar.append(...[resetBtn,start,timer,activeRag,pushBtn].filter(Boolean));document.body.append(bar);
 const empty=button('addFirstActor','folder','导入角色',()=>open('cast'));tree.append(empty);
 lvTool(dock.querySelector('.treeTitle button'),'plus','打开资产库 · Q');
 if($id('closeHold'))lvTool($id('closeHold'),'close','关闭姿态选择');
 const editCurrent=button('editCurrent','joint','在 Liver 编辑',()=>{const current=scene?.actors.find(a=>a.r===sim);if(current){close();window.studio.edit(current)}},true);
 const subjectBar=document.createElement('div');subjectBar.className='subjectBar';subject.before(subjectBar);subjectBar.append(subject,editCurrent);
 bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','模拟控制');
 bar.append(hint);
 const syncRange=input=>{
  const min=Number(input.min||0),max=Number(input.max||100);
  input.style.setProperty('--progress',100*(input.valueAsNumber-min)/(max-min||1)+'%')
 };
 for(const input of dock.querySelectorAll('input[type=range]'))syncRange(input);
 dock.addEventListener('input',e=>{if(e.target.type==='range')syncRange(e.target)});
 showInspector(!compact.matches);

 close();sync();document.body.classList.add('park');stage.focus({preventScroll:true})
})();
