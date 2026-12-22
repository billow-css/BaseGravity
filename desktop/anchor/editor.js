"use strict";
(()=>{
 const entry=$('viewModes');
 if(!entry||window.pad)return;
 const open=document.createElement('button'),S=AnchorSheet,cache=new WeakMap();
 open.id='anchorMode';open.textContent='Anchor';open.title='物理动画摄影表';entry.append(open);
 const icons={
  body:'M3 19Q4 6 18 6M3 16v6h6v-6zM16 3v6h6V3zM9 13l6 2',
  end:'M12 21S5 14 5 9a7 7 0 0 1 14 0c0 5-7 12-7 12M9 9a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  digit:'M8 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-12 5l-5-7q-1-3 2-2l3 3',
  face:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M8 9v1m8-1v1M8 14q4 5 8 0',
  plane:'M2 9l10-5 10 5-10 5zM2 14l10 5 10-5M12 14v5'
 };
 function start(){
  const scene=window.castScene;
  if(!scene?.actors.length||sim.ball)return msg('请先从资产库放入角色',3000);
  if(player||window.anchorEditor?.active)return;
  if(scene.actors.some(a=>a.r.action?.clip||a.r.extensions.bake))return msg('请先卸载 VMD，并结束 Baker 录制',3500);
  const prior={running,yaw,pitch,flightEye:flightEye?.slice(),cursor:stage.style.cursor};
  release();mode(false);held.clear();beginFlight();
  const root=document.createElement('div');root.id='anchorDesk';
  root.innerHTML='<div id="anTop" class="anRow">'+
   '<button id="anBack" title="退出并恢复初态 · Esc">‹ Work</button><strong>Anchor</strong><span class="anSub">物理动画</span><i></i>'+
   '<button id="anWorld" title="开启自动物理演算。关闭后仍能回放已缓存的全身动画">世界模拟</button><button id="anPlay" title="播放或暂停全身动画 · K">动画运行</button>'+
   '<i></i><button id="anUndo" title="⌘Z / Ctrl+Z">撤销</button><button id="anRedo">重做</button>'+
   '<button id="anOpen">打开</button><button id="anSave">保存</button><input id="anFile" type="file" hidden accept=".bganchor,.json"></div>'+
   '<div id="anNav" class="anRow"></div><div id="anTools"></div><div id="anProps"></div><div id="anSheet"></div>'+
   '<div class="anRow" id="anFoot"><span id="anNote"></span><i></i><span class="anSub" id="anHints"></span></div>';
  document.body.append(root);document.body.classList.add('anchoring');
  const note=text=>{$('anNote').textContent=text};
  let p;
  try{p=createAnchorPlayer(scene,window.worldKernel,note)}
  catch(e){
   root.remove();document.body.classList.remove('anchoring');
   if(!prior.flightEye)endFlight();
   mode(prior.running);console.error(e);msg('Anchor 无法读取当前姿势，请先结束交互再进入。',4500);return
  }
  let prev=cache.get(sim);
  if(prev&&prev.actors.every((b,i)=>b===p.actors[i])&&prev.actors.length===p.actors.length)p.sheet=prev.sheet;
  const past=[],future=[],fields=new Map();
  let redraw=true,recordAt=null;
  const a={active:true,p,actor:Math.max(0,p.actors.findIndex(b=>b.r===sim)),tool:'body',proxies:false,
   event,tick,select,kind,register,togglePin,stagePose,commitPose,insert,erase,remove,channel,note,render,sync,write,update,orient,remember,field,
   invalidate(){redraw=true},capture(){recordAt=Math.round(p.frame)},
   get preview(){return p.ikPreview},set preview(on){p.ikPreview=on},
   get staged(){return p.editing},set staged(on){p.editing=on},
   get pin(){return S.pinAt(a.item,Math.round(p.frame),true)},
   get key(){return (a.pin||a.item?.keys)?.find(k=>k.f===Math.round(p.frame))}};
  a.poses=anchorPoses(a);a.preview=true;
  const view=anchorViewport(a),timeline=a.timeline=anchorTimeline(a,$('anSheet')),panel=anchorInspector(a,$('anProps'));
  const transport=createAnchorTransport(p,scene,window.worldKernel,note,changed=>{
   if(!a.active)return;
   if(changed){
    if(!a.staged)readDraft();
    sync()
   }else timeline.sync()
  });
  a.handles=anchorHandles(a);a.nav=anchorNavigation(a);a.view=view;
  a.detail=anchorDetail(a,root);a.draw=()=>view.draw(cam,ctx);
  const tools=new Map();
  for(const [tool,label] of [['body','空间锚'],['end','终点'],['digit','手指'],['face','表情'],['plane','场力']]){
   const b=document.createElement('button');b.dataset.kind=tool;b.title=label;
   b.innerHTML='<svg viewBox="0 0 24 24"><path d="'+icons[tool]+'"/></svg>'+label;
   tools.set(tool,b);$('anTools').append(b);b.onclick=()=>{a.tool=tool;$('anProps').scrollTop=0;select(null)}
  }
  const show=document.createElement('button');show.textContent='代理';show.title='显示角色碰撞胶囊';
  show.onclick=()=>{redraw=true;a.proxies=!a.proxies;show.setAttribute('aria-pressed',a.proxies)};
  $('anTools').append(show);
  function field(i,key){
   if(!fields.has(i))fields.set(i,new Map());
   const m=fields.get(i);
   if(!m.has(key))m.set(key,p.actors[i].r.surface.inspectField(key));
   return m.get(key)
  }
  function kind(t){return t.kind||(t.p?'plane':'end')}
  function channel(kind,actor,slot){
   const t=p.sheet.tracks.find(t=>t.kind===kind&&t.slot===slot&&t.actor===actor);
   if(t)return t;
   const name=kind==='actor'?'角色属性':kind==='digit'?p.cast[actor].digits[slot]:
    expressionList(p.actors[actor].model).find(e=>e.key===slot)?.label||slot;
   return {kind,actor,slot,name,keys:[]}
  }
  function readDraft(){
   const t=a.item;
   a.staged=false;
   a.space=a.key?.space||t?.keys?.findLast(k=>k.f<=p.frame)?.space||t?.space;
   a.draft=t?.kind?(t.space?p.values(t):a.key?.v.slice()||p.values(t)):null;
   a.turn=null;a.base=null;
   if(t?.kind!=='body')return;
   const r=p.actors[t.actor].r,seg=p.sample(t),last=t.keys.at(-1);
   if(a.pin&&!p.playing){
    a.space='world';a.draft=a.pin[0].v.slice();a.base=AnchorPhysics.basis(r,r.capsules[t.slot]);return
   }
   const ref=t.keys.findLast(k=>k.type==='C'&&k.f<=p.frame);
   a.turn=(a.key?AnchorPhysics.worldKey(r,t,a.key).turn:seg?.turn)||null;
   a.base=t.space?AnchorPhysics.palmAt(r,t,seg||{a:a.key||last}):
    ref?.basis||AnchorPhysics.basis(r,r.capsules[t.slot]);
   if(!p.playing&&t?.kind==='body'&&last?.f<p.frame&&(last.pending||last.auto)){
    const prior=AnchorPhysics.worldKey(r,t,last);
    a.draft=prior.v;a.turn=prior.turn||null
   }
  }
  function select(t,part=-1,more=false){
   if(t?.kind==='digit')t=a.handles.choose(t,part,more);
   else a.handles.choose(null);
   const keep=a.staged&&a.item===t&&a.at===p.frame&&!p.playing;
   if(!keep)p.endDrag();
   a.item=t;
   if(t){
    a.actor=t.actor??a.actor;
    if(t.kind!=='actor')a.tool=kind(t)
   }
   if(!keep)readDraft();render()
  }
  function register(t){
   if(!t.id){t.id=S.id(p.sheet);p.sheet.tracks.push(t)}
  }
  function remember(){
   if(!p.playing)transport.hold();
   recordAt=null;
   past.push(S.copy(p.sheet));if(past.length>80)past.shift();
   future.length=0;p.changes()
  }
  function history(stack,dest){
   if(!stack.length)return;
   dest.push(S.copy(p.sheet));p.sheet=stack.pop();
   transport.hold();p.seek(p.frame);select(null);transport.seek(p.frame,false);sync()
  }
  function update(v,auto=false){
   write(a.item,v,auto);
   if(a.item?.kind==='face'||a.item?.kind==='digit')p.previewPose(a.actor)
  }
  function togglePin(){
   const t=a.item;
   if(t?.kind!=='body')return note('请先选中一个空间锚');
   p.endDrag();transport.hold();
   const f=Math.round(p.frame),pair=a.pin;
   if(pair){
    remember();a.staged=false;S.remove(t,pair[0]);
    if(!t.keys.length&&!t.pins?.length)remove(t,false);else select(t);
    return note(t.name+' · 已取消此段钉固')
   }
   if(f>=p.sheet.end)return note('请先延长摄影表');
   const target=a.poses.render(()=>a.ik?.get(t)?.target||a.visibleDraft||a.draft);
   try{
    const copy={...t,pins:t.pins?.slice()};
    const [c,r]=S.pin(p.sheet,copy,f,target);
    remember();t.pins=copy.pins;register(t);a.staged=false;select(t);
    note(t.name+' · 已钉固 C '+c.f+' → R '+r.f+' · 拖 R 调整时长')
   }catch(err){note(err.message)}
  }
  function orient(q){
   if(a.pin)return;
   const v=a.draft.slice();
   v.splice(3,3,0,0,0);
   update(v);a.turn=q;
  }
  function stagePose(){
   a.preview=true;a.staged=true;a.at=p.frame;
   if(a.pin)return note('钉固位置 · C 和 R 同步移动');
   note(a.frozen?'已冻结 · 松开 R 试算':'IK 预览 · I 或双击确认，已有 C 的拖动松手自动记帧')
  }
  function commitPose(how='edit'){
   const t=a.item;
   if(!t||t.kind!=='body'||!a.staged)return false;
   p.endDrag();
   if(a.pin){
    S.setPin(a.pin,a.draft);a.staged=false;note('已同步修改钉固位置');return a.pin[0]
   }
   const key=a.poses.store(t,a.draft,how);
   if(!key)return false;
   register(t);a.capture();a.staged=false;
   note('已登记 '+key.type+' · '+key.f+' 帧');return key
  }
  function write(t,v){
   if(a.item===t)a.draft=v;
   if(!t?.kind)return;
   if(t.kind==='body')return stagePose();
   const k=S.record(p.sheet,t,p.frame,v);
   if(!k){note('试摆中 · 按 I 或双击摄影表登记 C');return}
   if(k.type==='R')note('已记录 R · 继续向后编辑自动延长，按 I 开始下一段');
   if(['face','digit'].includes(t.kind))a.capture()
  }
  function insert(how){
   if(!a.item?.kind)return note('请先点选角色或选择一个通道');
   if(a.pin&&a.staged&&how==='I'){remember();commitPose();render();return}
   if(a.pin)return note('拖动钉固点同步修改 C 和 R，按 F 取消此段钉固');
   const t=a.item,f=Math.round(p.frame);
   p.seek(f);remember();
   try{
    const last=t.keys.at(-1);
    const continuing=last?.f<f&&(last.pending||a.staged&&last.auto);
    const action=continuing&&how==='I'?'edit':how;
    const key=t.kind==='body'?a.poses.store(t,a.draft,action):S.record(p.sheet,t,f,a.draft,action);
    if(!key)return note('请先按 I 或双击摄影表登记 C');
    if(t.kind==='body')a.staged=false;
    register(t);a.capture();select(t);
    note(t.name+'　'+key.type+'  ·  '+key.f+' 帧'+(key.pending?' · 移动播放头再拖动目标':''))
   }catch(err){note(err.message)}
  }
  function erase(){
   if(!a.key)return;
   remember();S.remove(a.item,a.key);
   a.staged=false;
   if(!a.item.keys.length&&!a.item.pins?.length)remove(a.item,false);else select(a.item)
  }
  function remove(t,record=true){
   if(record)remember();
   const s=p.sheet;
   for(const k of ['tracks','planes','ends'])s[k]=s[k].filter(e=>e!==t);
   if(kind(t)==='end')for(const row of s.tracks)for(const b of row.binds||[])if(b.id===t.id)b.id=0;
   select(null)
  }
  function sync(){
   redraw=true;timeline.sync();panel.sync();
   for(const [id,on,label] of [['anWorld',p.world,'世界'],['anPlay',p.playing,'动画']]){
    const el=$(id),text=id==='anWorld'?'世界　'+(on?'ON':'OFF'):label+(on?'  Ⅱ 暂停':'  ▶ 播放');
    if(el.textContent!==text){el.textContent=text;el.setAttribute('aria-pressed',on)}
   }
   $('anUndo').disabled=!past.length;$('anRedo').disabled=!future.length
  }
  function render(){
   transport.update(+$('grav').value,recordAt);recordAt=null;
   for(const [key,b] of tools)b.setAttribute('aria-pressed',a.tool===key);
   a.detail.layout();timeline.draw();panel.render();sync()
  }
  function play(){
   transport.play();select(a.item)
  }
  function stop(){
   a.active=false;view.cancel();held.clear();a.detail.close();transport.close();p.dispose();
   cache.set(sim,{actors:p.actors,sheet:p.sheet});
   root.remove();document.body.classList.remove('anchoring');
   if(!prior.flightEye)endFlight();else flightEye=prior.flightEye;
   yaw=prior.yaw;pitch=prior.pitch;stage.style.cursor=prior.cursor;
   mode(prior.running);stage.focus({preventScroll:true});dirty=true;window.anchorEditor=null
  }
  function event(e){
   if(!e.type.startsWith('key')){
    if(e.type==='contextmenu'){e.preventDefault();e.stopImmediatePropagation();return}
    if(e.type!=='pointermove'||e.buttons)redraw=true;
    try{view.pointer(e,stage,cam)}catch(err){note(err.message);view.cancel();console.error(err)}
    return
   }
   e.stopImmediatePropagation();
   const k=e.code,down=e.type==='keydown',mod=e.metaKey||e.ctrlKey;
   if(k==='KeyR'&&(a.frozen||!mod&&!e.target.matches?.('input[type=search]'))&&!e.repeat){
    e.preventDefault();
    if(down){
     p.endDrag();transport.hold();a.frozen=p.frozen=true;
     note('物理冻结 · IK 预览 · 松开 R 试算')
    }else if(a.frozen){
     a.frozen=p.frozen=false;
     if(p.world&&a.item?.kind==='body'){
      p.beginDrag(a.item,a.space);p.drag.time=0;
      note('物理试算 · 松开 R 不写入摄影表')
     }else note('世界已关闭 · 仅预览 IK')
    }
    sync();return
   }
   if(!down){held.delete(k);if(k==='KeyE')view.rotate(false);return}
   if(k!=='Escape'&&e.target.matches?.('input[type=number],input[type=search],select'))return;
   if(k==='Tab'){e.preventDefault();return}
   e.preventDefault();
   if(k==='Escape')return stop();
   if(p.drag&&k!=='KeyE')p.endDrag();
   if(k.startsWith('Shift'))return;
   if(!mod&&['KeyW','KeyA','KeyS','KeyD','Space','KeyQ'].includes(k))return held.add(k);
   if(k==='KeyE')view.rotate(true);
   if(e.repeat)return;
   if(k==='Period'||k==='NumpadDecimal')a.nav.focus();
   if(k==='Home')a.nav.all();
   const face={Digit1:2,Numpad1:2,Digit3:0,Numpad3:0,Digit7:1,Numpad7:1}[k];
   if(face!==undefined)a.nav.snap(face,mod?-1:1);
   if(k==='Digit5'||k==='Numpad5')$('anOrtho').click();
   if(k==='KeyF'&&!mod&&!e.altKey)return togglePin();
   if(k==='KeyI')insert(mod?'H':'I');
   if(k==='KeyH'&&!mod)insert('H');
   if(k==='KeyK')play();
   if(k==='KeyZ'&&mod)$(e.shiftKey?'anRedo':'anUndo').click();
   if(k==='KeyS'&&mod)$('anSave').click();
   if(k==='Backspace'||k==='Delete')erase();
   if(k==='ArrowRight'||k==='ArrowLeft')$(k==='ArrowRight'?'anNext':'anPrev').click()
  }
  function tick(dt){
   const moving=held.size>0;
   if(p.drag){
    if(p.drag.time>=.65&&!redraw)return;
    redraw=false;
    try{
     Object.assign(p.drag,{v:a.draft,turn:a.turn,base:a.base,space:a.space});
     if(p.world&&p.drag.time<.65){
      const elapsed=Math.min(dt,1/30);
      p.tick(elapsed,+$('grav').value);p.drag.time+=elapsed
     }
     if(p.world)draw();else a.poses.render(draw)
    }catch(err){view.cancel();note('实时预览暂停 · '+err.message);console.error(err)}
    return
   }
   if(!transport.live&&!p.playing&&!moving&&!redraw)return;
   if(moving){
    const start=flightEye;
    if(held.has('KeyQ'))held.add('ShiftLeft');
    fly(dt);held.delete('ShiftLeft');a.nav.follow(sub(flightEye,start))
   }
   const live=p.playing;
   try{
    const changed=transport.tick(dt);
    if(live&&changed){
     if(!p.playing)select(a.item);
     else{
      readDraft();
      sync()
     }
    }
    if(changed||moving||redraw)a.poses.render(draw);
    redraw=false
   }catch(err){transport.hold();if(p.world)transport.world();note('演算暂停 · '+err.message);sync();console.error(err)}
  }
  $('anWorld').onclick=()=>{transport.world();sync()};
  $('anPlay').onclick=play;$('anBack').onclick=stop;
  $('anUndo').onclick=()=>history(past,future);$('anRedo').onclick=()=>history(future,past);
  $('anOpen').onclick=()=>$('anFile').click();
  $('anFile').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;e.target.value='';
   try{
    if(file.size>8e6)throw Error('摄影表文件过大');
    const sheet=S.validate(JSON.parse(await file.text()),p.cast);
    for(const t of sheet.tracks)if(AnchorPhysics.isPose(t)){
     const r=p.actors[t.actor].r,name=AnchorPhysics.control(r,r.capsules[t.slot]);
     if(!name||t.t!==+(name!=='骨盆'))throw Error('摄影表的身体部位与当前角色不匹配')
    }
    if(!a.active)return;
    remember();transport.reset();p.sheet=sheet;select(null);note('已打开摄影表 · '+file.name)
   }catch(err){if(a.active)note(err.message)}
  };
  $('anSave').onclick=()=>{
   const blob=new Blob([JSON.stringify(p.sheet)],{type:'application/json'});
   const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='BaseGravity.bganchor';
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)
  };
  a.blur=()=>{a.frozen=p.frozen=false;held.clear();view.cancel();sync()};
  window.anchorEditor=a;
  note('选中部位 → I 或双击摄影表登记 C → 移动播放头并拖动，自动记录 R');
  stage.style.cursor='crosshair';stage.focus({preventScroll:true});render();draw()
 }
 open.onclick=start;
 window.addEventListener('blur',()=>window.anchorEditor?.blur());
 window.addEventListener('resize',()=>window.anchorEditor?.render())
})();
