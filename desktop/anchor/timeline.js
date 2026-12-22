"use strict";
function anchorTimeline(a,box){
 const S=AnchorSheet,p=a.p;
 const bar=document.createElement('div'),pane=document.createElement('div');
 bar.className='anRow anTransport';pane.className='anScroll';
 bar.innerHTML='<strong>摄影表</strong><button id="anHome" title="回到物理动画首帧">↤ 首帧</button>'+
  '<button id="anPrev" title="上一帧">‹</button><input type="number" id="anFrame" min="0" aria-label="当前帧">'+
  '<button id="anNext" title="下一帧">›</button><span>/</span><input type="number" id="anEnd" min="1" max="36000" aria-label="总帧数">'+
  '<select id="anFps" aria-label="帧率"><option>24</option><option>30</option><option>60</option></select> fps'+
  '<span id="anStatus" title="自动增量演算。绿色区段已完成，青色短线记录编辑时的姿态。"></span>'+
  '<button id="anFit" title="缩放摄影表至完整片段">全览</button><i></i><button id="anI" title="I">抓取 / 释放　I</button><button id="anH" title="H、⌘I 或 Ctrl+I。在空间锚上插入移动帧，可改为保持">中间帧　H</button>'+
  '<button id="anExtend" title="也可按 Shift 向右拖动 R">延长 R</button><button id="anDelete">删除帧</button>';
 box.append(bar,pane);
 const bed=document.createElement('div'),head=document.createElement('div');
 bed.className='anBed';head.className='anHead';pane.append(bed);
 const jump=(f,record=false)=>{p.transport.seek(f,record);a.select(a.item)};
 $('anHome').onclick=()=>{p.transport.home();a.select(a.item)};
 $('anPrev').onclick=()=>jump(p.frame-1);$('anNext').onclick=()=>jump(p.frame+1);
 $('anFrame').onchange=e=>jump(+e.target.value);
 $('anEnd').onchange=e=>{
  const min=Math.max(1,...p.sheet.tracks.map(t=>Math.max((t.keys.at(-1)?.f||0)+(t.keys.at(-1)?.pending?1:0),t.binds?.at(-1)?.f||0,t.pins?.at(-1)?.[1].f||0)));
  a.remember();p.sheet.end=clamp(Math.round(+e.target.value),min,36000);
  jump(p.frame)
 };
 $('anFps').onchange=e=>{a.remember();p.sheet.fps=+e.target.value;a.render()};
 $('anI').onclick=()=>a.insert('I');$('anH').onclick=()=>a.insert('H');
 $('anDelete').onclick=()=>a.erase();
 $('anExtend').onclick=()=>{
  if(a.pin||a.key?.type!=='R')return;
  a.remember();
  try{jump(S.extend(p.sheet,a.item,a.key,a.key.f+p.sheet.fps).f)}catch(e){a.note(e.message)}
 };
 let width=1,drag,scale=1,strip;
 const fit=()=>Math.max(1,pane.clientWidth-left-18);
 $('anFit').onclick=()=>{scale=1;draw();pane.scrollLeft=0};
 function zoom(factor,px){
  const local=clamp(px-pane.getBoundingClientRect().left-left,0,fit());
  const anchor=(local+pane.scrollLeft)/width;
  scale=clamp(scale*factor,1,Math.max(2,p.sheet.end*48/fit()));
  draw();pane.scrollLeft=anchor*width-local
 }
 pane.addEventListener('wheel',e=>{
  e.preventDefault();
  if(e.ctrlKey||e.metaKey)zoom(Math.exp(-e.deltaY*.012),e.clientX);
  else if(e.deltaX||e.shiftKey||pane.scrollHeight<=pane.clientHeight)pane.scrollLeft+=e.deltaX||e.deltaY;
  else pane.scrollTop+=e.deltaY
 },{passive:false});
 let previous=1;
 for(const type of ['gesturestart','gesturechange','gestureend'])pane.addEventListener(type,e=>{
  e.preventDefault();
  if(type==='gesturechange')zoom(e.scale/previous,e.clientX);
  previous=e.scale||1
 },{passive:false});
 const left=180,x=f=>left+f*width/p.sheet.end;
 function node(parent,cls,label=''){
  const el=document.createElement('div');el.className=cls;el.textContent=label;parent.append(el);return el
 }
 function draw(){
  if(drag)return;
  const s=p.sheet,top=pane.scrollTop;
  bed.replaceChildren();width=Math.max(fit(),fit()*scale);
  bed.style.width=left+width+18+'px';
  const rows=S.lanes(s.tracks);
  const ruler=node(bed,'anLane anRuler');node(ruler,'anLabel','轨道  /  '+rows.length);
  strip=node(ruler,'anCache');strip.style.left=left+'px';strip.style.width=width+'px';
  strip.title='绿色 已烘焙　黄色 待更新　蓝色 演算中　红色 异常或受阻　灰色 未模拟　青色竖线 现场记录';
  const skip=[1,2,5,10,15,30,60,120,240,480,960,1800,3600,7200].find(n=>n*width/s.end>=50)||14400;
  for(let i=0;i<=s.end;i+=skip)node(ruler,'anTick',i).style.left=x(i)+'px';
  bed.style.setProperty('--unit',skip*width/s.end+'px');
  for(const group of rows){
   const t=group[0],lane=node(bed,'anLane'+(group.includes(a.item)?' current':''));
   lane.dataset.kind=t.kind;lane.dataset.track=t.id;
   lane.take=f=>group.length>1?S.bodyTrack(group,t.actor,t.slot,f,a.item):t;
   const label=node(lane,'anLabel',(t.actor+1)+'   '+t.name);label.title=t.name;
   label.onpointerdown=e=>{e.stopPropagation();a.select(lane.take(p.frame))};
   for(const row of group)drawTrack(row,lane)
  }
  function drawTrack(t,lane,keys=t.keys,pinned=false){
   if(!pinned&&t.pins?.length){
    if(t.keys.length)lane.classList.add('anPinned');
    for(const pair of t.pins)drawTrack(t,lane,pair,true)
   }
   for(const [i,k] of keys.entries()){
    const l=x(k.f);
    if(keys[i+1]&&k.type!=='R'){
     const bar=node(lane,'anSpan'+(pinned?' pinSpan':S.holds(k)?' hold':''));
     bar.style.left=l+'px';bar.style.width=x(keys[i+1].f)-l+'px'
    }
    const key=node(lane,'anKey'+(k===a.key?' picked':''));
    key.dataset.type=k.type;key.dataset.frame=String(k.f);
    const name={C:'抓取',H:'中间帧',R:'释放',K:'角色属性'}[k.type];
    key.style.left=l+'px';key.title=k.type+' '+name+' · '+k.f+' 帧'+(k.type==='R'?' · Shift 拖动延长':'');
    if(pinned){
     key.classList.add('pinKey');
     key.title='钉固 '+k.type+' · '+k.f+' 帧'+(k.type==='R'?' · 拖动调整时长':' · 拖动调整起始帧')
    }
    if(k.type==='H')key.title+=S.holds(k)?' · 保持到下一标记':' · 移动到下一标记';
    if(k.turn){key.classList.add('rotated');key.title+=' · 旋转'}
    key.setAttribute('aria-label',key.title);
    key.onpointerdown=e=>{
     e.stopPropagation();e.preventDefault();
     held.delete('ShiftLeft');held.delete('ShiftRight');
     drag={t,k,el:key,origin:k.f,copy:!pinned&&(e.shiftKey||e.altKey)&&k.type==='R'};
     p.transport.seek(k.f,t.kind!=='body');a.select(t);box.setPointerCapture(e.pointerId)
    }
   }
   if(pinned)return;
   for(const k of t.binds||[]){
    const mark=node(lane,'anBind',k.id?'◆':'◇');mark.style.left=x(k.f)+'px';
    mark.title=k.id?'绑定终点 '+k.id:'解绑'
   }
  }
  if(!s.tracks.length)node(bed,'anEmpty','选中部位后按 I 或双击此处登记 C。后续拖动自动记录，最后一帧为 R。');
  bed.append(head);pane.scrollTop=top;sync()
 }
 const frameAt=e=>e.target.dataset?.record!==undefined?Number(e.target.dataset.record):
  clamp(Math.round((e.clientX-bed.getBoundingClientRect().left-left)*p.sheet.end/width),0,p.sheet.end);
 let lastTap;
 bed.onpointerdown=e=>{
  if(e.clientX-pane.getBoundingClientRect().left<left)return;
  const f=frameAt(e),now=performance.now(),lane=e.target.closest('.anLane');
  const t=lane?.take?.(f)||a.item;
  if(lastTap&&now-lastTap.time<420&&lastTap.t===t&&Math.hypot(lastTap.x-e.clientX,lastTap.y-e.clientY)<5){
   lastTap=null;
   if(t?.kind){p.transport.seek(f);a.select(t);a.insert('I')}
   return
  }
  lastTap={x:e.clientX,y:e.clientY,time:now,t};
  drag={};box.setPointerCapture(e.pointerId);
  p.transport.seek(f,e.target.dataset?.record!==undefined);a.select(t)
 };
 box.onpointermove=e=>{
  if(!drag)return;
  const f=frameAt(e),{t,k,el,origin,copy}=drag;
  if(!k){if(f!==p.frame){lastTap=null;jump(f)}return}
  if(!drag.changed&&f!==origin){a.remember();drag.changed=true}
  if(copy){
   drag.to=clamp(f,origin,(t.keys[t.keys.indexOf(k)+1]?.f??p.sheet.end+1)-1);
   p.seek(drag.to)
  }else{S.move(p.sheet,t,k,f);p.seek(k.f)}
  el.style.left=x(p.frame)+'px';sync()
 };
 box.onlostpointercapture=()=>{
  if(!drag)return;
  const {t,k,origin,copy,to}=drag;drag=null;
  if(copy&&to>origin)S.extend(p.sheet,t,k,to);
  a.select(t||a.item);
  if(k?.pin&&a.pin)a.note(t.name+' · 钉固 C '+a.pin[0].f+' → R '+a.pin[1].f+' · 拖 R 调整时长')
 };
 function sync(){
  const c=p.cache,auto=p.transport,status=$('anStatus');
  const progress=a.frozen?'冻结 · IK':p.drag?'物理试算':a.staged?'IK · 未注册':auto.failed!==null?'演算暂停 · '+auto.failed+' 帧':
   !p.world?(auto.pending!==null?'仅目标 · 未缓存':'仅读取缓存'):
   auto.live?'实时模拟':auto.pending!==null?'正在计算 '+auto.pending+' 帧':
   auto.busy?'自动演算 · '+Math.floor(100*c.valid/p.sheet.end)+'%':
   c.valid>=p.sheet.end?'已缓存 · '+c.valid+' 帧':'就绪';
  if(status.textContent!==progress)status.textContent=progress;
  status.dataset.state=auto.failed!==null?'error':auto.busy?'busy':'ready';
  if(strip){
   const pct=f=>100*clamp(f,0,p.sheet.end)/p.sheet.end+'%';
   const done=pct(c.valid),dirty=pct(Math.max(c.dirty,c.valid));
   const colors=['linear-gradient(to right,#55c991 0 '+done+',#e4ae44 '+done+' '+dirty+',#596171 '+dirty+')'];
   if(auto.busy){
    const start=pct(auto.cursor),end=pct(Math.min(auto.cursor+Math.max(1,p.sheet.end*.012),auto.goal));
    colors.unshift('linear-gradient(to right,transparent '+start+',#479dff '+start+' '+end+',transparent '+end+')')
   }
   strip.style.background=colors.join(',');
   const bad=[...c.interruptions,...(auto.failed===null?[]:[auto.failed])];
   const history=[...c.records.keys()];
   const status=bad.join()+'|'+history.join();
   if(strip.dataset.marks!==status){
    strip.dataset.marks=status;strip.replaceChildren();
    for(const f of history){
     const mark=node(strip,'anRecorded');
     mark.style.left=pct(f);mark.dataset.record=f;mark.title=f+' 帧 · 点击回到现场记录'
    }
    for(const f of bad)node(strip,'anFault').style.left=pct(f)
   }
  }
  head.style.left=x(p.frame)+'px';
  if(document.activeElement!==$('anFrame'))$('anFrame').value=Math.floor(p.frame);
  if(document.activeElement!==$('anEnd'))$('anEnd').value=p.sheet.end;
  $('anFps').value=p.sheet.fps;
  const insert=$('anI'),text=a.pin&&!a.staged?'钉固中':a.staged?'确认注册　I':a.key?'更新姿态　I':a.item?.kind==='actor'?'属性帧　I':a.item?.kind&&p.sample(a.item)?'中间帧　I':
   a.item?.keys?.at(-1)?.pending&&a.item.keys.at(-1).f<p.frame?'登记 R　I':'登记 C　I';
  insert.disabled=!!a.pin&&!a.staged||!a.item?.kind;
  if(insert.textContent!==text)insert.textContent=text;
  insert.title=a.key?'在这一帧重新记录整个世界的姿态':'I';
  $('anH').disabled=!!a.pin||!a.item?.kind||a.item.kind==='actor'||!p.sample(a.item);
  $('anExtend').disabled=!!a.pin||a.key?.type!=='R';
  $('anDelete').disabled=!a.key;
  if(p.playing&&(x(p.frame)>pane.scrollLeft+pane.clientWidth-12||x(p.frame)<pane.scrollLeft+left))
   pane.scrollLeft=x(p.frame)-left-12
 }
 return {draw,sync}
}
