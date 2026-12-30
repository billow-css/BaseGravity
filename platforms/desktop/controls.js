'use strict';
window.mountDesktop=({base,launch,save,call,native})=>{
 const {installed,cache}=launch;
 const id=name=>document.getElementById(name);
 const actions={work:'flightMode',explore:'do-playerToggle',assets:'roster',guide:'guide',settings:'prefs',
  inspector:'inspectorSwitch',home:'home',grid:'view-grid',bones:'view-skeleton',colliders:'view-colliders',
  wire:'shade0',solid:'shade1',render:'shade2',capture:'capture',record:'recordView',clean:'hideUI',
  cancel:'quick',files:'files',dir:'dir',sceneFile:'sceneFile'};
 const button=document.createElement('button');
 button.id='desktopUpdate';button.title='版本与更新';button.setAttribute('aria-label',button.title);
 button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 9a8.5 8.5 0 1 0 0 6M20 4v6h-6M12 8v8m-3-3 3 3 3-3"/></svg>';
 document.querySelector('header .tools').append(button);
 const box=document.createElement('dialog');box.id='updateSheet';
 box.innerHTML=`<div class="bgTitle"><strong>版本与更新</strong><button id="bgClose" aria-label="关闭">×</button></div>
 <div class="bgVersion"><b>BaseGravity</b><span id="bgShell"></span></div>
 <div id="bgInstalled"></div>
 <div class="bgOptions"><label>更新通道 <select id="bgChannel"><option value="stable">稳定版</option><option value="preview">含预览版</option></select></label>
 <label><input type="checkbox" id="bgAuto"> 启动时检查</label></div>
 <strong role="status" id="bgStatus"></strong><div id="bgNotes"></div>
 <div class="bgActions"><button id="bgReleases">发布页 ↗</button><button id="bgUndo">回退</button>
 <button id="bgCheck">检查更新</button><button id="bgInstall">下载更新</button></div>`;
 document.body.append(box);
 const check=id('bgCheck'),install=id('bgInstall'),undo=id('bgUndo'),select=id('bgChannel');
 const status=id('bgStatus'),notes=id('bgNotes'),auto=id('bgAuto');
 const options='basegravity.desktop.';
 let candidate,busy=false,notice=false,last='',mounted=false;
 try{
  select.value=localStorage.getItem(options+'channel')==='preview'?'preview':'stable';
  auto.checked=localStorage.getItem(options+'auto')!=='off'
 }catch{auto.checked=true}
 id('bgShell').textContent='桌面版 '+base.desktop;
 const workspace=installed.workspace?'工作台 '+installed.workspace+'  ·  ':'';
 id('bgInstalled').textContent=workspace+'构建 '+installed.build+'  ·  内核 '+installed.kernel;
 status.textContent=launch.offline?'更新缓存不可用，已使用内置版本':'当前工作台';
 notes.textContent=installed.changes||'';
 const pressed=name=>id(actions[name])?.getAttribute('aria-pressed')==='true';
 function sync(){
  if(!native)return;
  const lamp=id('worldStatus'),movie=id('recordView');
  const state={pov:pressed('explore'),grid:pressed('grid'),bones:pressed('bones'),colliders:pressed('colliders'),
   inspector:id('inspectorSwitch').getAttribute('aria-expanded')==='true'||pressed('inspector'),
   shade:pressed('wire')?0:pressed('solid')?1:2,phase:lamp.dataset.state||'empty',hint:lamp.title,
   video:movie.dataset.state,canRecord:!movie.disabled,load:!id('quick').hidden,notice,
   dark:document.body.dataset.theme==='dark',locked:!!id('liverWindow')?.open||!!document.querySelector('.bgMCP[open]')||box.open,clean:document.body.classList.contains('clean')};
  const token=JSON.stringify(state);
  if(token===last)return;
  last=token;
  native.postMessage({op:'state',state}).then(()=>{
   if(!mounted){mounted=true;document.body.classList.add('nativeBar');window.dispatchEvent(new Event('resize'))}
  }).catch(()=>{document.body.classList.remove('nativeBar');mounted=false})
 }
 function reflect(){
  const pending=cache.pending!==undefined;
  check.disabled=busy||pending;select.disabled=busy||pending;
  install.hidden=!candidate||pending;install.disabled=busy;
  undo.hidden=!pending&&cache.previous===undefined&&!cache.current;
  undo.disabled=busy;
  undo.textContent=pending?'取消切换':'回退到上一版';
  if(pending)status.textContent='已准备好，下次启动时切换版本';
  notice=!!candidate||pending;
  button.dataset.notice=String(notice);sync()
 }
 async function refresh(){
  if(busy||cache.pending!==undefined)return;
  busy=true;candidate=null;status.textContent='正在检查 GitHub Releases…';notes.textContent='';reflect();
  try{
   let releases,feed=false;
   try{releases=JSON.parse(await call('release_data'))}
   catch{releases=BGUpdates.fromFeed(await call('release_data','feed'));feed=true}
   candidate=BGUpdates.find(releases,installed,select.value);
   status.textContent=candidate?(candidate.desktop?'桌面版 '+candidate.desktop+' 可用':'工作台构建 '+candidate.build+' 可用'):feed?'近期发布中没有可用更新 · 订阅源':'已是当前通道最新版本';
   if(candidate){
    notes.textContent=candidate.title+'\n\n'+candidate.notes;
    install.textContent=candidate.desktop?'前往下载':candidate.size?'下载更新 · '+(candidate.size/1048576).toFixed(1)+' MB':'下载更新'
   }else notes.textContent=installed.changes||'';
  }catch{status.textContent='暂时无法检查更新，可继续离线使用'}
  finally{busy=false;reflect()}
 }
 const releases=()=>call('open_releases').catch(()=>{status.textContent='请访问 github.com/billow-css/BaseGravity/releases'});
 id('bgReleases').onclick=releases;
 check.onclick=refresh;
 select.onchange=()=>{try{localStorage.setItem(options+'channel',select.value)}catch{}refresh()};
 auto.onchange=()=>{try{localStorage.setItem(options+'auto',auto.checked?'on':'off')}catch{}};
 install.onclick=async()=>{
  if(!candidate||busy)return;
  if(candidate.desktop)return releases();
  busy=true;reflect();status.textContent='正在下载并验证签名…';
  try{
   const pkg=await call('release_data',candidate.path);
   const next=await BGUpdates.verify(pkg,base,candidate);
   if(next.build<=installed.build)throw Error('当前已安装此更新');
   await save({...cache,pending:pkg});cache.pending=pkg;
   notes.textContent=next.changes;candidate=null
  }catch(e){status.textContent=e?.message||'下载失败，已保留当前版本'}
  finally{busy=false;reflect()}
 };
 undo.onclick=async()=>{
  if(busy)return;
  busy=true;reflect();
  try{
   if(cache.pending!==undefined){
    const state={...cache};delete state.pending;await save(state);delete cache.pending;
    status.textContent='已取消切换';notes.textContent=installed.changes||''
   }else{
    const pending=cache.previous??null;
    await save({...cache,pending});cache.pending=pending;notes.textContent='下次启动时恢复上一版工作台，资产库保持不变。'
   }
   candidate=null
  }catch{status.textContent='无法保存版本设置'}
  finally{busy=false;reflect()}
 };
 id('bgClose').onclick=()=>box.close();
 box.addEventListener('close',()=>{id('stage').focus();sync()});
 function open(){
  if(box.open||id('liverWindow')?.open)return;
  window.povMouse?.leave();box.showModal();sync();
  if(!candidate&&!launch.offline)refresh()
 }
 button.onclick=open;
 function action(key){
  if(key==='updates'){open();return}
  if(box.open||id('liverWindow')?.open||!Object.hasOwn(actions,key))return;
  id(actions[key])?.click();sync()
 }
 function ready(){
  try{sessionStorage.removeItem('bg.recovery')}catch{}
  const observe=new MutationObserver(sync);
  if(native){
   for(const el of [document.querySelector('header'),id('liverWindow')])
    observe.observe(el,{attributes:true,subtree:el.tagName==='HEADER',attributeFilter:['aria-pressed','aria-expanded','title','data-state','disabled','hidden','open']});
   observe.observe(document.body,{attributes:true,attributeFilter:['class','data-theme']})
  }
  reflect();if(auto.checked&&!launch.offline&&!window.bgSmoke)refresh()
 }
 // Only the Mac host can guarantee relative input without a WebKit user gesture.
 const captureMouse=native?(session,point)=>native.postMessage({op:'mouse',session,point}):null;
 return {action,ready,captureMouse,version:installed.build}
};
