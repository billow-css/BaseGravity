"use strict";
// Capture only the player camera, never the page, OS screen or microphone.
function installViewVideo(button,modifier){
 const width=1920,height=1080,fps=30,delay=5000;
 const indicator=document.createElement('button');
 indicator.type='button';indicator.id='viewRecording';stage.append(indicator);
 button.setAttribute('aria-keyshortcuts','Alt+R');
 const supported=!!window.MediaRecorder&&!!HTMLCanvasElement.prototype.captureStream;
 let state='idle',timer,start,next,session;
 function show(text){
  if(indicator.textContent!==text)indicator.textContent=text
 }
 function change(value){
  state=value;button.dataset.state=indicator.dataset.state=value;
  const label={idle:'录制视角 · 1080p · 倒计时 5 秒',countdown:'取消录像倒计时',
   recording:'停止并下载录像',saving:'正在保存录像'}[value];
  button.title=indicator.title=supported?label+' · '+modifier+'R':'此浏览器不支持视角录像';
  button.setAttribute('aria-label',button.title);
  button.setAttribute('aria-pressed',String(value==='recording'));
  button.disabled=indicator.disabled=!supported||value==='saving';
  indicator.hidden=value==='idle';
  if(value==='idle'){clearInterval(timer);session=null;dirty=true}
 }
 function save(s){
  if(session!==s)return;
  s.stream.getTracks().forEach(track=>track.stop());
  change('idle');
  if(!s.chunks.length){msg('没有可保存的视频帧',2400);return}
  try{
   const type=s.chunks[0].type||s.rec.mimeType;
   const ext=type.includes('mp4')?'mp4':'webm';
   const blob=new Blob(s.chunks,{type}),link=document.createElement('a');
   link.href=URL.createObjectURL(blob);
   link.download='BaseGravity-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+ext;
   document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(link.href),60000);
   msg((s.error?'录像中断，已导出可用片段':'录像已生成')+' · 1080p · '+ext.toUpperCase(),2600)
  }catch{msg('保存失败，请检查下载权限和可用内存',3000)}
 }
 function stop(){
  if(state==='countdown'){change('idle');return}
  if(state!=='recording')return;
  clearInterval(timer);change('saving');show('正在保存…');
  if(session.rec.state!=='inactive')session.rec.stop();
  dirty=true
 }
 function begin(){
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  let stream;
  try{
   const ctx=canvas.getContext('2d',{alpha:false});
   if(!ctx)throw Error('canvas');
   stream=canvas.captureStream(fps);
   const formats=['video/mp4;codecs=avc1.420028','video/mp4','video/webm;codecs=vp8','video/webm',''];
   for(const mimeType of formats){
    if(mimeType&&!MediaRecorder.isTypeSupported(mimeType))continue;
    try{
     const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:12000000});
     const s={rec,stream,ctx,chunks:[],last:0};
     rec.ondataavailable=e=>{if(e.data.size)s.chunks.push(e.data)};
     rec.onstop=()=>save(s);
     rec.onerror=()=>{if(session===s){s.error=true;stop()}};
     rec.start(1000);session=s;break
    }catch{}
   }
   if(!session)throw Error('encoder');
   change('recording');show('00:00');start=next=performance.now();dirty=true
  }catch{
   stream?.getTracks().forEach(track=>track.stop());
   change('idle');msg('当前浏览器无法启动 1080p 录像',3000)
  }
 }
 function clock(){
  if(document.hidden||window.studio?.editing){stop();return}
  const now=performance.now(),elapsed=now-start;
  if(state==='countdown'){
   if(elapsed>=delay)begin();
   else show('录像倒计时  '+Math.ceil((delay-elapsed)/1000));
  }else if(state==='recording'){
   const pad=x=>String(Math.floor(x)).padStart(2,'0');
   show(pad(elapsed/60000)+':'+pad(elapsed/1000%60));
   // Supply a heartbeat on a paused scene without re-running physics.
   const s=session;
   if(s.last&&now-s.last>150){
    s.ctx.drawImage(s.ctx.canvas,0,0,1,1,0,0,1,1);s.last=now
   }
  }
 }
 function toggle(){
  if(state!=='idle'){stop();return}
  if(!supported){msg('此浏览器不支持视角录像',2500);return}
  if(!cam||!stage.clientWidth||!stage.clientHeight){msg('请等待视口就绪',1800);return}
  change('countdown');start=performance.now();timer=setInterval(clock,80);clock()
 }
 function frame(grid){
  if(state!=='recording')return;
  const now=performance.now();
  if(now<next-1)return;
  next=Math.max(next+1000/fps,now);
  try{
   // Same pose and vertical FOV, independent of drawer and window aspect.
   // The temporary viewport starts at the lower left in WebGL. Copy it
   // synchronously before the player's regular draw overwrites the buffer.
   gpu.draw(camera(width,height),grid,true,width,height);
   session.ctx.drawImage(world,0,world.height-height,width,height,0,0,width,height);
   session.last=now
  }catch{session.error=true;stop()}
 }
 indicator.onpointerdown=e=>e.stopPropagation();
 indicator.onclick=()=>{stop();stage.focus({preventScroll:true})};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 world.addEventListener('webglcontextlost',stop);
 window.addEventListener('beforeunload',e=>{
  if(session){e.preventDefault();e.returnValue=''}
 });
 change('idle');
 return {width,height,toggle,frame,get recording(){return state==='recording'}}
}
