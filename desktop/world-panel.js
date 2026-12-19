'use strict';
(()=>{
 const api=window.worldKernel,scene=window.castScene;
 if(!api||!scene)return;
 const options=api.config,key='basegravity.world-kernel';
 const group=document.createElement('section');
 group.id='worldPhysics';
 const lamp=document.createElement('span');
 lamp.id='worldStatus';lamp.setAttribute('role','status');
 lamp.innerHTML='<i aria-hidden="true"></i><span></span>';
 $('viewModes').after(lamp);
 group.innerHTML=`<h2>角色状态</h2>
 <div id="worldOptions">
  <div class="row"><output id="worldPhase"></output><button id="worldRetry" type="button" hidden>重新接入</button></div>
  <div id="worldPoses" role="group" aria-label="目标姿势"><button type="button">站立</button><button type="button">坐下</button><button type="button">跪下</button></div>
  <label class="row" for="worldIdle">待机肌力<output id="worldIdleValue"></output></label>
  <input id="worldIdle" type="range" min="15" max="100" step="5" value="50">
  <label class="row" for="worldGain">牵引力度<output id="worldGainValue"></output></label>
  <input id="worldGain" type="range" min=".25" max="3" step=".05" value="1">
  <label class="row">步行辅助<input type="checkbox" id="worldAssist" checked></label>
  <label class="row">换姿辅助<input type="checkbox" id="worldTransfer" checked></label>
  <label class="row">倒地后自动起身<input type="checkbox" id="worldRise" checked></label>
  <p>开启主动驱动后，角色会尝试维持姿态。选择目标姿势会自动开启主动驱动。</p>
 </div>`;
 $('grav').closest('section').before(group);
 const poses=[...$('worldPoses').children],buttons=['站立','坐姿','跪姿'];
 function remember(){
  const {assist,transfer,idle,gain}=options;
  try{localStorage.setItem(key,JSON.stringify({assist,transfer,idle,gain}))}catch{}
 }
 function toggle(id,field){
  const el=$(id);el.checked=options[field];
  el.onchange=()=>{options[field]=el.checked;remember()}
 }
 function slider(id,field,format){
  const el=$(id);
  el.value=options[field];$(id+'Value').textContent=format(+el.value);
  el.style.setProperty('--progress',100*(+el.value-el.min)/(el.max-el.min)+'%');
  el.oninput=()=>{options[field]=+el.value;$(id+'Value').textContent=format(options[field]);remember()}
 }
 try{
  const saved=JSON.parse(localStorage.getItem(key)||'{}');
  for(const k of ['assist','transfer'])if(typeof saved[k]==='boolean')options[k]=saved[k];
  for(const [k,min,max] of [['idle',15,100],['gain',.25,3]])
   if(Number.isFinite(saved[k]))options[k]=clamp(saved[k],min,max)
 }catch{}
 toggle('worldAssist','assist');toggle('worldTransfer','transfer');
 slider('worldIdle','idle',n=>n+'%');slider('worldGain','gain',n=>n.toFixed(2)+'×');
 const rise=$('worldRise'),retry=$('worldRetry');
 rise.onchange=()=>{if(sim?.drive)sim.drive.autoRise=rise.checked;driveUI()};
 retry.onclick=()=>{
  if(!sim||sim.ball)return;
  release();detachActorView();liveGrip.reset();
  const a=scene.actors.find(a=>a.r===sim);
  if(a){api.retry(a);refresh();dirty=true}
 };
 poses.forEach((btn,i)=>btn.onclick=()=>{
  const a=scene.actors.find(a=>a.r===sim);
  if(!api.request(a,i))return;
  mode(true);driveUI();refresh()
 });
 function refresh(){
  const driven=!!sim?.drive?.enabled,why=driven&&api.reason(sim)||'';
  const info=driven?api.status(sim):null,off=!sim?.drive||!!why;
  const state=!sim?.drive?'empty':why?'compat':driven?'active':'passive';
  const label={empty:'待机',compat:'兼容',active:'主动',passive:'被动'}[state];
  const phase=off?(why+(why&&api.temporary(sim)?' · 临时':'')||'等待导入人形角色'):
   !driven?'被动布娃娃':api.waitReason(sim)||(info?.settling?'收步站稳':info?.motion&&sim.action?.clip?
    'VMD '+(sim.action.clip.playing?'播放':'暂停'):info?.gear?'迈步 '+info.steps:
   buttons[info?.stance]||'准备中');
  const hint=!sim?.drive?phase:why?'兼容 · '+phase+(api.temporary(sim)?' · 解除后自动恢复':' · 可在场景中重新接入'):
   driven?'主动 · '+phase+' · 2.0 姿态维持':'被动 · 1.x 身体 · 2.0 表情与手指'+
    (sim.tails.length?(sim.extensions.tailNative===false?' · 尾链兼容':' · 2.0 尾链'):'');
  if(lamp.dataset.state!==state){lamp.dataset.state=state;lamp.lastChild.textContent=label}
  if(lamp.title!==hint){lamp.title=hint;lamp.setAttribute('aria-label',hint)}
  if($('worldPhase').textContent!==phase)$('worldPhase').textContent=phase;
  const manual=!!why&&!api.temporary(sim);
  if(retry.hidden===manual)retry.hidden=!manual;
  for(const el of [rise,...poses])if(el.disabled!==off)el.disabled=off;
  const on=!!sim?.drive?.autoRise;if(rise.checked!==on)rise.checked=on;
  poses.forEach((btn,i)=>{
   const pressed=String(!off&&driven&&!info?.busy&&i===info?.stance);
   if(btn.getAttribute('aria-pressed')!==pressed)btn.setAttribute('aria-pressed',pressed)
  })
 }
 api.notice=(r,reason)=>{
  if(r===sim&&!api.temporary(r))msg(reason+' · 当前角色进入兼容状态，可在场景面板重新接入',4200)
 };
 api.refresh=refresh;refresh()
})();
