'use strict';
(()=>{
 const engine=createBaker(),panel=document.createElement('div');
 panel.id='baker';
 panel.innerHTML='<div class="bakeTitle"><strong>Baker</strong><span>全骨骼 · 30 fps</span></div>'+
  '<div class="bakeButtons"><button id="bakeRecord">录制动作</button><button id="bakeExport">导出姿势</button></div>'+
  '<div class="bakeTitle"><output id="bakeInfo"></output><button id="bakeClear" hidden>清空</button></div>'+
  '<button id="bakeMap" hidden></button>';
 $('motionPanel').append(panel);
 const monitor=document.createElement('button');
 monitor.id='bakeMonitor';monitor.hidden=true;stage.append(monitor);
 monitor.onpointerdown=e=>e.stopPropagation();
 const record=$('bakeRecord'),save=$('bakeExport'),info=$('bakeInfo'),map=$('bakeMap'),clear=$('bakeClear');
 const current=()=>window.castScene.actors.find(a=>a.r===sim);
 let owner=null,capture=null,take=null,reason='',saved=false;
 const text=(el,s)=>{if(el.textContent!==s)el.textContent=s};
 const clock=n=>[Math.floor(n/1800),Math.floor(n/30)%60,n%30].map(x=>String(x).padStart(2,'0')).join(':');
 function refresh(){
  if(owner&&owner!==sim)stop('已切换角色');
  const a=current(),count=take?.frames.length||0;
  const label=owner?(running?'录制中':'已暂停'):reason||'已停止';
  record.disabled=!owner&&(!a||!!take&&!saved);
  record.title=owner?'停止录制，保留当前片段':record.disabled&&take?'先导出或清空当前片段':'从当前姿势开始录制，暂停世界时保留进度';
  record.setAttribute('aria-pressed',String(!!owner));
  text(record,owner?'停止录制':take?'重新录制':'录制动作');
  save.disabled=!!owner||!take&&!a;
  text(save,take&&reason!=='单帧姿势'?'导出 VMD':'导出姿势');
  save.title=take&&reason!=='单帧姿势'?'导出已录制片段':'将当前姿势导出为单帧 VMD';
  const status=take?label+' · '+clock(count-1)+' · '+count+' 帧':(a?.model.bones.length||0)+' 根骨骼 · 等待录制';
  text(info,status);
  info.title=take?take.model+' · '+take.keys.length+' 根骨骼 · 最多 '+take.limit+' 帧':'录制当前角色，切换角色后自动停止';
  text($('baker').querySelector('.bakeTitle span'),take?take.model:'全骨骼 · 30 fps');
  clear.hidden=!!owner||!take;
  map.hidden=!take?.aliases.length;
  if(!map.hidden)text(map,take.aliases.length+' 个骨名需映射 · 下载对照表');
  monitor.hidden=!owner&&(!!a||!take||saved);
  if(!monitor.hidden){
   text(monitor,owner?'■  '+label+'  '+clock(count-1):'导出录制 · VMD');
   monitor.title=owner?'停止录制':'下载上一段录制'
  }
 }
 function stop(note=''){
  if(!owner)return;
  delete owner.extensions.bake;owner=null;
  try{capture.finish()}catch(e){note=e.message}
  capture=null;reason=note;refresh()
 }
 function start(){
  const a=current();if(!a)return;
  capture=engine.begin(a);take=capture.take;owner=a.r;saved=false;reason='';
  const step=()=>{
   if(owner!==sim)return stop('已切换角色');
   try{if(!capture.advance())stop('已达容量上限')}
   catch(e){stop(e.message)}
  };
  step.stop=()=>stop('已结束');
  owner.extensions.bake=step;
  if(!running)mode(true);
  stage.focus({preventScroll:true});refresh()
 }
 function download(data,ext,type){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([data],{type}));
  link.download=(take.model||'Baker').replace(/[\\/:*?"<>|]/g,'_').slice(0,64)+'-'+take.frames.length+'f.'+ext;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }
 function attempt(fn){try{fn()}catch(e){msg('Baker · '+e.message,3200)}}
 record.onclick=()=>attempt(()=>owner?stop():start());
 save.onclick=()=>attempt(()=>{
  if(!take||reason==='单帧姿势'&&current()){take=engine.begin(current()).take;reason='单帧姿势'}
  download(engine.serialize(take),'vmd','application/octet-stream');saved=true;refresh()
 });
 map.onclick=()=>attempt(()=>download(JSON.stringify(take.aliases,null,2),'bones.json','application/json'));
 clear.onclick=()=>{
  if(!saved&&!confirm('清空尚未导出的录制？'))return;
  take=null;saved=false;reason='';refresh()
 };
 monitor.onclick=()=>{if(owner)stop();else save.click();stage.focus({preventScroll:true})};
 window.bakerPanel={refresh};refresh()
})();
