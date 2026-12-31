"use strict";
window.studio=(()=>{
 const scene=window.castScene,lib=window.modelLibrary;
 const panel=document.createElement('section');
 panel.id='liver';panel.hidden=true;document.body.append(panel);
 panel.innerHTML='<label>名称<input id="assetTitle" maxlength="80"></label><label><input type="checkbox" id="autoDrive">主动驱动</label><details><summary>骨骼分类</summary><div id="boneRoles"></div></details><div class="lvSave"><button id="cancelEdit">取消</button><button id="saveEdit">保存到资产库</button></div>';
 const win=document.createElement('dialog');
 win.id='liverWindow';win.setAttribute('aria-label','Liver 角色编辑器');
 win.innerHTML='<div class="lvTitle"><strong>Liver</strong><span>角色编辑器</span><div class="lvTools"></div><button title="取消并关闭" aria-label="关闭">×</button></div><div class="lvBody"></div>';
 document.body.append(win);
 const title=win.firstElementChild,tools=title.querySelector('.lvTools');
 win.lastElementChild.append(panel);
 const preview=liverPreview(win,panel);
 title.lastElementChild.onclick=()=>$('cancelEdit').click();
 win.oncancel=e=>{e.preventDefault();$('cancelEdit').click()};
 const modes=viewportStyles;
 function icon(label,path,fn){
  const b=document.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);
  b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="1.6"><path d="'+path+'"/></svg>';
  b.onclick=fn;tools.append(b);return b
 }
 function shade(i){
  preview.canvas.liverMode=i;preview.refresh();
  buttons.forEach((b,k)=>b.setAttribute('aria-pressed',k===i));dirty=true
 }
 const buttons=modes.map(([label,path],i)=>icon(label,path,()=>shade(i)));
 const overlays=['skeleton','colliders'];
 const toggles=overlays.map((id,i)=>{
  const b=icon(i?'碰撞体':'骨骼','',()=>{
   preview.flags[i]=!preview.flags[i];b.setAttribute('aria-pressed',preview.flags[i]);preview.refresh()
  });
  b.replaceChildren($('view-'+id).querySelector('svg').cloneNode(true));return b
 });
 const expand=document.createElement('button');
 title.lastElementChild.before(expand);
 function sizeLabel(){
  const full=win.classList.contains('lvMax');
  lvTool(expand,full?'restore':'maximize',full?'还原窗口':'最大化')
 }
 sizeLabel();
 title.querySelector('strong').prepend(lvIcon('logo'));
 lvTool(title.lastElementChild,'close','关闭 · Esc');
 const save=panel.querySelector('.lvSave');expand.before(save);
 const sides=document.createElement('div');sides.className='lvSides';save.before(sides);
 for(const [key,cls,label] of [['left','lvNoTree','对象列表'],['right','lvNoPanel','属性检查器']]){
  const b=lvTool(document.createElement('button'),key,label);sides.append(b);
  b.setAttribute('aria-pressed','true');
  b.onclick=()=>b.setAttribute('aria-pressed',!win.classList.toggle(cls))
 }
 // Give the preview canvas its own measured area, clear of both tool rows.
 const viewport=win.querySelector('.lvViewport'),bar=viewport.querySelector('.lvViewportBar');
 const centerPane=document.createElement('div');centerPane.className='lvCenter';
 viewport.before(centerPane);bar.prepend(tools);
 centerPane.append(bar,viewport,viewport.querySelector('.lvTransport'));
 bar.setAttribute('role','group');bar.setAttribute('aria-label','预览视图');
 win.querySelector('.lvTree').append(win.querySelector('.lvCreate'));
 expand.onclick=()=>{
  if(!win.classList.toggle('lvMax'))move(parseFloat(win.style.left),parseFloat(win.style.top));
  sizeLabel()
 };
 title.ondblclick=e=>{if(!win.classList.contains('lvWorkspace')&&!e.target.closest('button,select'))expand.click()};
 function move(x,y){
  if(win.matches('.lvMax,.lvWorkspace'))return;
  win.style.left=Math.max(0,Math.min(innerWidth-win.offsetWidth,x))+'px';
  win.style.top=Math.max(0,Math.min(innerHeight-win.offsetHeight,y))+'px'
 }
 title.onpointerdown=e=>{
  if(win.matches('.lvMax,.lvWorkspace')||e.button||e.target.closest('button,select'))return;
  const x=e.clientX-win.offsetLeft,y=e.clientY-win.offsetTop;
  title.setPointerCapture(e.pointerId);title.onpointermove=p=>move(p.clientX-x,p.clientY-y)
 };
 title.onlostpointercapture=()=>title.onpointermove=null;
 window.addEventListener('resize',()=>{if(win.open)move(win.offsetLeft,win.offsetTop)});
 function showWindow(a){
  preview.flags[0]=true;preview.flags[1]=false;toggles.forEach((b,i)=>b.setAttribute('aria-pressed',preview.flags[i]));
  shade(win.classList.contains('lvWorkspace')?2:1);win.showModal();
  if(!win.style.left)move((innerWidth-win.offsetWidth)/2,(innerHeight-win.offsetHeight)/2);
  else move(win.offsetLeft,win.offsetTop);
  editing.preview=preview.open(a,a.model.bones.map((b,i)=>a.profile.roles?.[i]||role(b)),a.profile.parts||partsFor(a));
 }
 function hideWindow(){preview.close();win.close();dirty=true}
 function tune(a){tuneActor(a.r,liverSettings(a.profile));applyChainSettings(a.r,a.profile.chainConfig)}
 const actions=document.createElement('div');
 actions.className='sceneActions';
 actions.innerHTML='<button id="writeScene">保存场景</button><button id="readScene">打开场景</button><input id="sceneFile" type="file" accept=".json,.bgscene" hidden>';
 actions.classList.add('sceneFiles');
 actions.querySelector('#writeScene').prepend(lvIcon('save'));actions.querySelector('#readScene').prepend(lvIcon('folder'));
 $('modelLibrary').after(actions);
 const report=e=>msg(e.message||String(e),5000);
 let editing,busy=false;
 const partsFor=a=>Object.fromEntries(a.model.mats.flatMap((m,i)=>m.size&&!m.defaultHidden&&!m.expressionLayer&&/帽|镜|眼鏡|飾|饰|围巾|手套|リボン|アクセ|メガネ|髪留|マフラー|goggles|glasses|scarf|ribbon|bracelet|necklace|earring|hairpin|accessor|backpack|belt|glove|pendant|ヘッドホン|headphone|choker|hat/i.test(m.label+' '+m.english)?[[i,m.label]]:[]));
 function expressions(a,keys){
  const map=a.model.presets,s=a.r.surface;
  if(!Array.isArray(keys))return false;
  keys=expressionSelection(a.model,keys);
  const name=keys.length>1?'BG:'+JSON.stringify(keys):keys[0]||'';
  if(keys.length>1)map.set(name,keys.flatMap(k=>map.get(k)));
  const ok=s.setPreset(name,1,keys);
  if(keys.length>1)map.delete(name);
  if(ok){a.shapes=keys;scene.pool?.invalidate(a.r)}
  return ok
 }
 function apply(a,profile){
  a.profile=profile;tune(a);a.r.surface.configureFields(profile.faceBindings);
  a.r.noGravity=!!profile.noGravity;
  applyMeshVisibility(a.model.mats,profile);
  expressions(a,profile.shapes||[]);a.query=null;dirty=true
 }
 function describeAsset(a){
  return {...a.profile,noGravity:!!a.r.noGravity,...meshVisibility(a.model.mats),shapes:a.shapes||[]}
 }
 function place(r,card,opt,pov){
  const a=scene.actors.find(x=>x.r===r);
  a.draft=!!card.draft;a.title=card.title;apply(a,card.profile||{});
  r.drive.enabled=!opt.passive&&!!card.profile?.active;
  if(opt.restore)return;
  window.closeLibrary();
  if(card.draft||opt.edit){edit(a);return}
  if(opt.point){
   const delta=sub(opt.point,r.origin());delta[1]=0;
   for(const q of r.P){q.p=add(q.p,delta);q.old=add(q.old,delta)}
   r.surface.sync();r.surface.display(false)
  }
  if(opt.view)restoreView(opt.view);
  mode(true);driveUI()
 }
 function role(b){
  const n=b.label+' '+b.english;
  return /指|finger|thumb/i.test(n)?'手指':/頭|首|head|neck/i.test(n)?'头颈':/腕|ひじ|肘|手|arm|hand|wrist/i.test(n)?'上肢':/足|脚|膝|ひざ|leg|knee|foot/i.test(n)?'下肢':/体|腰|hips|spine|chest/i.test(n)?'躯干':/耳|髪|尾|hair|ear|tail/i.test(n)?'软体':'其他'
 }
 function edit(a,copy=false){
  if(editing||busy)return;
  // A pending step temporarily sets running. Cancel before saving the resume state.
  window.workbench?.mcp?.stepRequest?.cancel();
  window.workbench?.stop("打开 Liver");window.closeLibrary();window.povMouse.leave();held.clear();
  if(a.detached)applyMeshVisibility(a.model.mats,a.profile);
  editing={a,copy,running};mode(false);panel.hidden=false;
  $('assetTitle').value=a.title+(copy?' 副本':'');
  $('autoDrive').checked=copy?a.r.drive.enabled:!!a.profile.active;
  lvTool($('saveEdit'),'save',copy?'另存为副本':'保存到资产库',copy?'另存':win.classList.contains('lvWorkspace')?'保存资产':'保存');
  win.classList.remove('lvNoTree','lvNoPanel');sides.lastElementChild.setAttribute('aria-pressed',true);sides.firstElementChild.setAttribute('aria-pressed',true);
  try{showWindow(a);msg()}catch(e){finish();report(e);console.error(e)}
 }
 function finish(){
  const resume=editing.running;
  hideWindow();panel.hidden=true;editing=null;mode(resume);driveUI()
 }
 $('cancelEdit').onclick=()=>{
  if(preview.modified()&&!window.confirm('有未保存的修改。放弃修改并关闭 Liver？'))return;
  const {a}=editing;
  if(a.draft){lib.discard(a.r.assetId);if(!a.detached)scene.remove(a)}
  finish()
 };
 function replaceBinding(a,next){
  const old=a.r,{r,model}=next,images=a.args[2];
  const clip=!a.detached&&old.action.clip,layer=clip?.layer,bytes=layer?.motion;
  if(!a.detached){
   const previous=old.snapshot(),state=r.snapshot();
   for(let i=0;i<old.body.length;i++)state.points[i]=previous.points[i];
   const offset=sub(old.origin(),r.origin());
   for(let i=old.body.length;i<state.points.length;i++){
    const p=add(r.P[i].p,offset);state.points[i].splice(0,6,...p,...p)
   }
   r.restore({...state,turn:previous.turn,fingers:previous.fingers});
   r.active.forEach((spec,i)=>{
    const prior=old.active[i];
    if(spec&&prior&&!spec.soft&&!prior.soft)spec.rotation=prior.rotation
   });
   r.surface.sync();r.surface.display(false);
   scene.pool?.clear();
   if(sim===old){release();palmPins.clear();carry=null;sim=r}
   for(const sample of a.samples){
    sample.a=r.P[old.P.indexOf(sample.a)];sample.b=r.P[old.P.indexOf(sample.b)]
   }
   if(clip){window.motionCompatibility?.dispose(old);r.action.clip=clip}
   window.worldKernel?.dispose(old);
   gpu.remove(old);gpu.upload(model,r,images,true);a.query=null;
  }
  a.model=a.args[0]=model;a.r=a.args[1]=r;window.worldKernel?.bind(a);dirty=true;
  // Start only after the scene owns the replacement and apply() has
  // installed its saved material visibility and joint limits.
  if(bytes)return ()=>window.motionCompatibility?.attach(r,clip,bytes,layer.enabled,layer.waiting)
 }
 $('saveEdit').onclick=async()=>{
  const {a,copy}=editing;
  if(!a.detached&&!scene.actors.includes(a))return report(Error('角色已移除'));
  if(!preview.finishDraft())return;
  const {parts,accessoryGroups}=accessoryProfile(editing.preview.accessories);
  const {namedParts,roles,values:physics,manualParts,chainConfig,custom:customGroups}=editing.preview;
  const profile={...describeAsset(a),behavior:structuredClone(editing.preview.behavior),favorites:editing.preview.favorites,faceBindings:editing.preview.faceBindings,parts,accessoryGroups,namedParts,roles,physics,manualParts,chainConfig,customGroups,active:$('autoDrive').checked};
  Object.assign(profile,meshVisibility(editing.preview.model.mats));
   $('saveEdit').disabled=$('cancelEdit').disabled=true;
  try{
   const changed=JSON.stringify(manualParts)!==JSON.stringify(a.model.manualParts||[]);
   const replacement=changed&&(!a.detached||a.draft)?rebuildBinding(a.model,a.r,manualParts,a.args[2]):null;
   const portrait=a.draft?preview.portrait():null;
   const card=await lib.saveProfile(a.r.assetId,{...portrait,title:$('assetTitle').value.trim()||a.title,profile},copy);
   liverRules.commit(card.id,profile.behavior,editing.preview.grants,editing.preview.library);
   const first=a.draft;
   const reattach=replacement&&replaceBinding(a,replacement);
   let synced=0;
   if(a.detached&&!first&&!copy){
    // The library edits a separate rig. Keep each placed instance's pose,
    // bindings, appearance and scene-specific controls.
    for(const actor of scene.actors){
     if(actor.r.assetId!==card.id)continue;
     const {driveStage,musclePower,autoRise}=physics;
     const previous=a.model.mats,next=editing.preview.model.mats;
     actor.model.mats.forEach((m,i)=>{
      if(!!previous[i].hidden!==!!next[i].hidden)m.hidden=!!next[i].hidden
     });
     actor.query=null;
     actor.profile={...actor.profile,behavior:profile.behavior,parts,accessoryGroups,active:profile.active,favorites:profile.favorites,faceBindings:profile.faceBindings,
      physics:{...actor.profile?.physics,driveStage,musclePower,autoRise}};
     scene.pool?.invalidate(actor.r);
     actor.r.surface.configureFields(profile.faceBindings);
     tuneDrive(actor.r,physics);liverSyncBands(actor,a.profile,profile);
     actor.r.drive.enabled=profile.active;
     actor.r.action.clip?.layer?.refresh();actor.r.wake();synced++
    }
   }else if(!a.detached){
    a.r.assetId=card.id;a.title=card.title;apply(a,profile);
    if(reattach)reattach();else a.r.action.clip?.layer?.refresh();
    a.r.drive.enabled=profile.active;scene.pool?.invalidate(a.r)
   }
   finish();
   if(first){
    const wasPOV=player;install(...a.args,scene.actors.length>0);storedModel=a.args;
    place(a.r,card,{},wasPOV)
   }
   msg('已保存 · '+card.title+(synced?' · 已同步 '+synced+' 个场景角色':'')+
    (profile.active&&physics.driveStage===5?' · 连续步态已开启':''),2600)
  }catch(e){$('lvSelected').textContent='保存失败 · '+e.message;report(e)}finally{$('saveEdit').disabled=$('cancelEdit').disabled=false}
 };
 function view(){return {player,yaw,pitch,zoom,focus,pan,flightEye,follow:$('follow').checked}}
 function restoreView(v){
  endFlight();({player,yaw,pitch,zoom,focus,pan,flightEye}=v);
  $('follow').checked=v.follow;playerUI();cam=camera();dirty=true
 }
 const fields=['x','y','z','angle','pitch','roll','size'];
 function snapshot(){
  if(loading||busy)throw Error("请等待载入完成");
  const actors=scene.actors.map(a=>{
   const state=a.r.snapshot();
   for(const p of state.points)p.splice(3,3,...p.slice(0,3));
   if(state.drive){state.drive.plan=null;state.drive.rise=null}
   return {id:a.r.assetId,x:a.x,profile:describeAsset(a),state}
  });
  const props=scene.props.map(p=>({id:p.assetId,values:fields.map(k=>p[k])}));
  if([...actors,...props].some(x=>!x.id||x.id.startsWith('session-'))||editing)throw Error('请先完成资产注册');
  const low=scene.platform?.low;
  return {format:'BaseGravity/1',actors,props,platform:low?[low[0]+.68,low[2]+.4]:null,view:view(),selected:scene.actors.findIndex(a=>a.r===sim)}
 }
 async function restore(data){
  if(busy||loading||editing)throw Error('请先完成当前操作');
  if(data.format!=='BaseGravity/1'||!Array.isArray(data.actors)||!Array.isArray(data.props)||!data.view)throw Error('场景格式无效');
  busy=true;
  try{
   const {actors,props,platform,view:v}=data;
   const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
   if(!vector(v.focus)||!vector(v.pan)||v.flightEye&&!vector(v.flightEye)||![v.yaw,v.pitch,v.zoom].every(Number.isFinite)||
      actors.some(a=>!a.state?.points?.every(p=>p.length===8&&p.slice(0,6).every(Number.isFinite)))||
      props.some(p=>p.values?.length!==7||!p.values.every(Number.isFinite)))throw Error('场景数据不完整');
   for(const a of actors){
    const {points,frames,fingers}=a.state;
    if(!Array.isArray(points)||!points.length||!Array.isArray(frames)||!validSceneFingers(fingers)||
       !frames.every(f=>Array.isArray(f)&&f.length===10&&f.every(Number.isFinite))||
       !a.profile||!Number.isFinite(a.x))
     throw Error('角色姿势数据无效')
   }
   for(const id of new Set([...actors,...props].map(x=>x.id))){
    const card=await lib.card(id);
    if(card.draft)throw Error('请先保存角色')
   }
   window.closeLibrary();window.povMouse.leave();mode(false);
   for(const p of [...scene.props])scene.removeProp(p);
   showBall();endFlight();
   for(const entry of [...actors,...props]){
    const r=await loadModel(entry.id,[],{append:true,restore:true,profile:entry.profile});
    if(!r)throw Error('无法载入场景资产');
    if(entry.state){
     const a=scene.actors.at(-1);a.x=entry.x;
     if(r.P.length!==entry.state.points.length||!validSceneFingers(entry.state.fingers,r.hands.digits))
      throw Error('角色骨架版本不兼容');
     r.restore(entry.state);r.surface.sync();apply(a,entry.profile);r.surface.display(false)
    }else{fields.forEach((k,i)=>r[k]=entry.values[i]);r.update()}
   }
   if(platform)scene.toggle(platform);
   scene.activate(scene.actors[data.selected]);restoreView(v);mode(false);driveUI();window.refreshCast();
   msg('场景已打开 · 点击「继续」恢复模拟',3000)
  }finally{busy=false}
 }
 $('writeScene').onclick=()=>{
  try{
   const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot())],{type:'application/json'}));
   const link=document.createElement('a');link.href=url;link.download='BaseGravity-'+Date.now()+'.bgscene';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);msg('场景引用本机资产库，请保留所用资产',4000)
  }catch(e){report(e)}
 };
 $('readScene').onclick=()=>$('sceneFile').click();
 $('sceneFile').onchange=async e=>{
  try{const file=e.target.files[0];if(file)await restore(JSON.parse(await file.text()))}
  catch(err){report(err)}finally{e.target.value=''}
 };
 function drop(e){
  const id=e.dataTransfer.getData('application/x-basegravity');
  if(!id)return false;
  if(loading||editing||busy||!stage.contains(e.target))return true;
  const d=ray(...xy(e));
  const point=add(cam.eye,mul(d,d[1]<-.1?Math.min(12,-cam.eye[1]/d[1]):3));
  loadModel(id,[],{append:true,passive:true,point,view:view()});return true
 }
 return {place,edit,tune,get editing(){return !!editing},get preview(){return editing&&preview.inspection()},
  expressions,drop,snapshot,restore,get busy(){return busy||!!editing}}
})();
