"use strict";
function installMotionRail(transport,seek,element){
 const timeline=element('div','vmdTimeline'),marks=element('div','vmdMarks');
 const canvas=element('canvas','vmdRail'),ctx=canvas.getContext('2d');
 const labels=element('div','railLabels'),hint=element('span','railHint');
 const controls=element('div','vmdButtons','播放控制'),clock=$('vmdClock');
 const play=$('vmdPlay'),clear=$('vmdClear'),loop=$('vmdLoop');
 const paths={
  first:'M5 5v14M19 5 9 12l10 7Z',prev:'M8 5v14M17 6l-6 6 6 6',
  play:'M6 4 20 12 6 20Z',pause:'M8 5v14m8-14v14',
  next:'M16 5v14M7 6l6 6-6 6',last:'M19 5v14M5 5l10 7-10 7Z',
  loop:'M18 3l3 3-3 3M21 6H8a5 5 0 0 0-5 5v2m3 8-3-3 3-3M3 18h13a5 5 0 0 0 5-5v-2',
  load:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  eject:'M4 15 12 5l8 10ZM4 19h16'
 };
 let clip=null,alerts=null,live=null,revision=-1,width=0,dpr=1;
 function icon(b,name,key){
  if(b.title===name)return;
  b.type='button';b.title=name;b.setAttribute('aria-label',name);
  b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>'
 }
 function tool(id,name,key,action){
  const b=element('button',id);icon(b,name,key);b.onclick=action;return b
 }
 function go(time){
  if(!clip)return;
  seek.seek(time);seek.value=clip.time
 }
 const step=direction=>e=>{
  if(!clip)return;
  const rate=e.shiftKey?120:30;
  go((Math.round(clip.time*rate)+direction)/rate)
 };
 const repeat=tool('vmdRepeat','循环播放','loop',()=>loop.click());
 icon(clear,'卸载动作','eject');clear.insertAdjacentHTML('beforeend','<span>卸载</span>');
 const load=tool('vmdOpen','导入 VMD 动作','load',()=>$('vmdLoad').click());
 load.insertAdjacentHTML('beforeend','<span>导入</span>');clear.before(load);
 controls.setAttribute('role','group');
 controls.append(tool('vmdFirst','首帧','first',()=>go(0)),
  tool('vmdPrev','上一帧 · Shift 微调','prev',step(-1)),play,
  tool('vmdNext','下一帧 · Shift 微调','next',step(1)),
  tool('vmdLast','尾帧','last',()=>go(clip.duration)),repeat);
 seek.before(controls,labels,timeline);
 timeline.append(canvas,seek,marks,hint);
 marks.setAttribute('aria-hidden','true');canvas.setAttribute('aria-hidden','true');
 seek.removeAttribute('title');seek.setAttribute('aria-label','动作进度，左右方向键逐帧，Shift 加方向键逐物理步');
 labels.innerHTML='<span title="原动作">RAW</span><span title="兼容输出">OUTPUT</span><span title="2.0 实际执行 · 播放时记录">D</span>';
 const frames=element('span','vmdFrames'),seconds=element('span','vmdSeconds');
 clock.replaceChildren(frames,seconds);
 const rowHeight=14;
 function drawLive(full){
  if(!width||!clip?.duration)return;
  const scale=width/(clip.duration*120),y=2*rowHeight;
  const lo=full?0:Math.max(0,Math.floor(live.lo*scale)-2);
  const hi=full?width:Math.min(width,Math.ceil((live.hi+1)*scale)+2);
  ctx.save();ctx.beginPath();ctx.rect(lo,y,hi-lo,12);ctx.clip();
  ctx.fillStyle=live?'#424751':'#343b46';ctx.fillRect(0,y,width,12);
  if(live){
   ctx.fillStyle='#ec846f';
   const end=Math.min(live.flags.length-1,Math.ceil(hi/scale));
   for(let i=Math.max(0,Math.floor((lo-2)/scale));i<=end;i++){
    if(!live.flags[i])continue;
    const start=i;
    while(i<end&&live.flags[i+1])i++;
    ctx.fillRect(Math.min(width-2,start*scale),y,Math.max(2,(i-start+1)*scale),12)
   }
   live.lo=Infinity;live.hi=-1
  }
  revision=live?.revision??-1;ctx.restore()
 }
 function paint(){
  const duration=clip?.duration,w=timeline.clientWidth;
  if(!w)return;
  dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.max(1,Math.round((w-2)*dpr));canvas.height=Math.round(40*dpr);
  ctx.scale(dpr,dpr);width=canvas.width/dpr;marks.replaceChildren();
  if(!duration){
   ctx.fillStyle=getComputedStyle(transport).getPropertyValue('--field');
   for(let y=0;y<40;y+=rowHeight)ctx.fillRect(0,y,width,12);
   return
  }
  const raw=duration/Math.max(1,Math.floor(w/72)),base=10**Math.floor(Math.log10(raw));
  const interval=[1,2,5,10].find(m=>m*base>=raw)*base||raw;
  function mark(t){
   const tick=document.createElement('span');
   tick.textContent=+t.toFixed(2)+'s';tick.style.left=100*t/duration+'%';marks.append(tick)
  }
  for(let t=0;t<duration;t+=interval){
   if(t&&(duration-t)*w/duration<46)break;
   mark(t)
  }
  if(w>=80)mark(duration);
  for(const [i,key] of ['A','C'].entries()){
   const y=i*rowHeight,scale=width/duration;
   ctx.fillStyle=!alerts?'#343b46':i?'#365853':'#414f61';ctx.fillRect(0,y,width,12);
   for(const {start,end,mask} of alerts?.[key]||[]){
    if(!(mask&13))continue;
    ctx.fillStyle=mask&1?'#d39a54':'#a989cc';
    ctx.fillRect(Math.min(width-2,start*scale),y,Math.max(2,(end-start)*scale),12)
   }
  }
  drawLive(true)
 }
 function hover(e){
  hint.hidden=true;
  if(!clip?.duration||!width)return;
  const b=seek.getBoundingClientRect(),x=clamp(e.clientX-b.left-1,0,width);
  const row=clamp(Math.floor((e.clientY-b.top)/rowHeight),0,2);
  const scale=width/clip.duration;
  let message='';
  if(row===2&&live){
   const start=Math.max(0,Math.floor((x-2)*120/scale)),end=Math.min(live.flags.length-1,Math.ceil(x*120/scale));
   for(let i=start;i<=end;i++)if(live.flags[i]){
    message='D · '+(live.flags[i]&1?'动作偏离':'步间突变');break
   }
  }else if(row<2){
   const hit=alerts?.[row?'C':'A'].find(a=>(a.mask&13)&&Math.min(width-2,a.start*scale)<=x&&Math.max(a.start*scale+2,a.end*scale)>=x);
   if(hit)message=(row?'OUTPUT':'RAW')+' · '+(hit.mask&1?'碰撞超限':hit.mask&4?'关节超限':'骨长异常')
  }
  if(!message)return;
  hint.textContent=message+' · '+(x/scale).toFixed(3)+' s';hint.hidden=false;
  const center=clamp(e.clientX,8+hint.offsetWidth/2,innerWidth-8-hint.offsetWidth/2);
  hint.style.left=(center-b.left)+'px'
 }
 seek.addEventListener('pointermove',hover);
 seek.addEventListener('pointerleave',()=>{hint.hidden=true});
 hint.hidden=true;new ResizeObserver(paint).observe(timeline);
 return current=>{
  const empty=!current;
  if(empty&&load.disabled!==$('vmdLoad').disabled)load.disabled=$('vmdLoad').disabled;
  if(empty!==transport.classList.contains('noClip')){
   transport.classList.toggle('noClip',!current);
   for(const b of controls.children)b.disabled=!current;
   clear.hidden=!current;load.hidden=!!current;seek.disabled=!current;
   if(!current){
    if(transport.contains(document.activeElement))stage.focus({preventScroll:true});
    clip=alerts=live=null;hint.hidden=true;
    seek.value=0;seek.max=1;
    $('vmdTitle').textContent='未加载动作';frames.textContent='— / — F';seconds.textContent='— / — s';
    icon(play,'播放动作','play');repeat.setAttribute('aria-pressed','false');paint()
   }
  }
  if(!current)return;
  const {playing,time,duration,layer}=current;
  const title=layer?.waiting?(playing?'就绪后暂停':'就绪后播放'):playing?'暂停动作':'播放动作';
  icon(play,title,playing?'pause':'play');
  if(repeat.getAttribute('aria-pressed')!==String(current.loop))repeat.setAttribute('aria-pressed',String(current.loop));
  const frameText=Math.round(time*30)+' / '+Math.round(duration*30)+' F';
  if(frames.textContent!==frameText)frames.textContent=frameText;
  const timeText=time.toFixed(3)+' / '+duration.toFixed(3)+' s';
  if(seconds.textContent!==timeText)seconds.textContent=timeText;
  const data=layer?.path?.alerts,strip=layer?.live;
  const measured=strip&&window.worldKernel?.using(sim)&&strip.path===layer.path&&strip.enabled===layer.enabled?strip:null;
  if(clip!==current||alerts!==data||live!==measured||dpr!==Math.min(devicePixelRatio||1,2)){
   clip=current;alerts=data;live=measured;hint.hidden=true;paint()
  }else if(live&&revision!==live.revision)drawLive(false)
 }
}
