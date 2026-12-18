'use strict';
(()=>{
 const api=window.worldKernel,scene=window.castScene;
 if(!api||!scene)return;
 const options=api.config,key='basegravity.world-kernel';
 const group=document.createElement('section');
 group.id='worldPhysics';
 group.innerHTML=`<label class="row">物理内核<select id="worldVersion">
  <option value="1">1.x · 经典</option><option value="2">2.0 · 实验</option>
 </select></label>
 <div id="worldOptions" hidden>
  <div class="row"><output id="worldPhase"></output><button id="worldRetry" type="button" hidden>重新接入</button></div>
  <label class="row">主动驱动<input id="worldDrive" type="checkbox"></label>
  <div id="worldPoses" role="group" aria-label="目标姿势"><button type="button">站立</button><button type="button">坐下</button><button type="button">跪下</button></div>
  <label class="row" for="worldIdle">待机肌力<output id="worldIdleValue"></output></label>
  <input id="worldIdle" type="range" min="15" max="100" step="5" value="50">
  <label class="row" for="worldGain">牵引力度<output id="worldGainValue"></output></label>
  <input id="worldGain" type="range" min=".25" max="3" step=".05" value="1">
  <label class="row">步行辅助<input type="checkbox" id="worldAssist" checked></label>
  <label class="row">换姿辅助<input type="checkbox" id="worldTransfer" checked></label>
  <label class="row">倒地后自动起身<input type="checkbox" id="worldRise" checked></label>
  <p>切入 2.0 会在原地重新站立。冻结、手动旋转、多点约束和 VMD 播放会让该角色回到 1.x。</p>
 </div>`;
 $('grav').closest('section').before(group);
 const select=$('worldVersion'),prefs=select.parentElement.cloneNode(true);
 const mirror=prefs.querySelector('select');mirror.id='settingsVersion';
 $('studioTheme').parentElement.after(prefs);
 for(const input of [select,mirror])input.title='全场景角色共用。切换到 2.0 时在当前位置重建站姿。';
 const poses=[...$('worldPoses').children],buttons=['站立','坐姿','跪姿'];
 function remember(){
  try{localStorage.setItem(key,JSON.stringify(options))}catch{}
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
  if(saved.version===2)options.version=2;
  for(const k of ['assist','transfer'])if(typeof saved[k]==='boolean')options[k]=saved[k];
  for(const [k,min,max] of [['idle',15,100],['gain',.25,3]])
   if(Number.isFinite(saved[k]))options[k]=clamp(saved[k],min,max)
 }catch{}
 toggle('worldAssist','assist');toggle('worldTransfer','transfer');
 slider('worldIdle','idle',n=>n+'%');slider('worldGain','gain',n=>n.toFixed(2)+'×');
 const active=$('worldDrive'),rise=$('worldRise'),retry=$('worldRetry');
 active.onchange=()=>{driveToggle.checked=active.checked;driveToggle.onchange();refresh()};
 rise.onchange=()=>{if(sim?.drive)sim.drive.autoRise=rise.checked;driveUI()};
 function change(version){
  release();detachActorView();liveGrip.reset();
  api.select(version,scene);
  debt=0;last=performance.now();dirty=true;
  remember();refresh();driveUI();updateState();
  if(!api.reason(sim))msg(version===2?'主世界 · 2.0 实验内核':'主世界 · 1.x 经典内核',1800)
 }
 for(const input of [select,mirror])input.onchange=()=>change(+input.value);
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
  const enabled=options.version===2;
  const value=String(options.version);
  if(select.value!==value)select.value=value;
  if(mirror.value!==value)mirror.value=value;
  if($('worldOptions').hidden===enabled)$('worldOptions').hidden=!enabled;
  if(!enabled)return;
  const why=api.reason(sim),info=api.status(sim),off=!sim?.drive||!!why;
  const driven=!!sim?.drive?.enabled;
  const phase=off?(why?'1.x · '+why:'等待导入人形角色'):
   !driven?'2.0 · 被动':info?.recovering?'2.0 · 起身中':info?.busy?'2.0 · 换姿中':
   info?.action===11?'2.0 · 已倒地':info?.gear?'2.0 · 迈步 '+info.steps:
   '2.0 · '+(buttons[info?.stance]||'就绪');
  if($('worldPhase').textContent!==phase)$('worldPhase').textContent=phase;
  if(retry.hidden===!!why)retry.hidden=!why;
  for(const el of [active,rise,...poses])if(el.disabled!==off)el.disabled=off;
  if(active.checked!==driven)active.checked=driven;
  const on=!!sim?.drive?.autoRise;if(rise.checked!==on)rise.checked=on;
  poses.forEach((btn,i)=>{
   const pressed=String(!off&&driven&&!info?.busy&&i===info?.stance);
   if(btn.getAttribute('aria-pressed')!==pressed)btn.setAttribute('aria-pressed',pressed)
  })
 }
 api.notice=(r,reason)=>{
  if(r===sim)msg(reason+' · 当前角色使用 1.x，可在场景面板重新接入',4200)
 };
 api.refresh=refresh;refresh()
})();
