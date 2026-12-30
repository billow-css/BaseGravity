'use strict';
const {names:jointNames}=require('../../../engine/animation/motion/joint-review.cjs');
const {poseAt,advance}=require('../../../engine/animation/motion/path.cjs');
const {skin}=require('./preview-skin.cjs');
const execution=require('./execution-view.cjs');
const {add,sub,mul,dot}=require('../../../engine/animation/motion/geometry.cjs');
const {clamp,mix}=require('../../../engine/animation/motion/relations.cjs');
const {clear}=require('../../../engine/animation/motion/clip-cache.cjs');
const {renderer,readVMDBones,workerCode,version,sample}=globalThis.poseLab;
const by=id=>document.getElementById(id);
const files={},layers=['A','C'],buttons=[...document.querySelectorAll('[data-view]')];
const panes=layers.map(id=>{
 const [canvas,hud]=by(id).querySelectorAll('canvas');
 let gpu;
 try{gpu=renderer(canvas,{antialias:false})}catch{}
 return {id,canvas,hud,gpu,ctx:hud.getContext('2d')}
});
let current=null,mesh=null,images=[],rig=null,clip,layout,dirty=true,job=null,generation=0;
let folder=[],actors=[],example=true,meshError=false,time=0,cycles=0,playing=false,last=0;
let yaw=.22,pitch=.12,zoom=1,pan=[0,0],drag=null;
let pixelCap=2,slowFrames=0,D=null,viewMode='A';
const inspector=execution.inspector(()=>{dirty=true;rail()},next=>{
 if(!showD())choose('compare');
 seek(next(time))
});
const showD=()=>viewMode==='compare'||viewMode==='D';
function resetBudget(){pixelCap=2;slowFrames=0}
const workerURL=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}));
const status=(message,warning=false)=>{by('status').textContent=message;by('status').classList.toggle('warn',warning)};
function resetCamera(){yaw=.22;pitch=.12;zoom=1;pan=[0,0];dirty=true}
function choose(view){
 viewMode=view;
 resetBudget();
 for(const button of buttons){
  const key=button.dataset.view;
  button.disabled=(key==='compare'||key==='D')?!D:key!=='A'&&!current?.C;
  button.classList.toggle('on',button.dataset.view===view)
 }
 const pair={split:['A','C'],compare:['C','D'],A:['A'],C:[null,'C'],D:[null,'D']}[view];
 for(const [i,pane] of panes.entries()){
  const key=pane.layer=pair[i],el=by(pane.id);
  el.hidden=!key;
  if(key){
   const title=el.querySelector('.tag'),b=document.createElement('b');
   b.textContent=key;b.className=key==='D'?'dtag':'';
   title.replaceChildren(b,{A:'原动作',C:'兼容轨迹',D:'物理解算 · 2.0'}[key])
  }
 }
 by('analysis').hidden=!showD();
 if(current?.audit)by('seam').textContent=showD()?'D 循环回放第一轮实测':
  current.loop.compatible?'循环接缝通过 · 累计根位移':'首尾不匹配 · 循环将回到起点';
 if(showD())cycles=0;
 dirty=true
}
function stop(){
 generation++;job?.terminate();job=null;dirty=true;
 by('cancel').disabled=true;by('progress').hidden=true;by('run').disabled=false;
}
function dispose(){
 stop();D=null;inspector.bind(null);current=mesh=rig=layout=null;playing=false;time=cycles=0;dirty=true;
 for(const pane of panes){
  if(pane.sim)pane.gpu?.remove(pane.sim);
  pane.sim=null;pane.ctx.clearRect(0,0,pane.hud.width,pane.hud.height);
  pane.canvas.hidden=true
 }
 for(const image of images)image?.close?.();
 images=[];meshError=false;choose('A');updatePanel();resetCamera()
}
function label(id,f){
 const el=by(id+'Name');el.title=el.textContent=f?.name||el.dataset.empty
}
for(const id of ['actor','motion','source','annotations','folder']){
 by(id+'Name').dataset.empty=by(id+'Name').textContent;
 by(id).onchange=e=>{
  const list=Array.from(e.target.files);if(!list.length)return;
  e.target.value='';dispose();example=false;
  if(id==='folder'){
   folder=list;actors=list.filter(f=>/\.pmx$/i.test(f.name));
   by('clips').replaceChildren(...actors.map((f,i)=>new Option(f.webkitRelativePath,String(i))));
   by('clips').hidden=actors.length<2;
   if(actors.length)files.actor=actors[0];
   label('folder',{name:list[0].webkitRelativePath.split('/')[0]})
  }else{
   files[id]=list[0];label(id,list[0]);
   if(id==='actor'){folder=[];actors=[];by('clips').hidden=true;label('folder',null)}
  }
  for(const key of ['actor','motion'])label(key,files[key]);
  status('输入已更新，点击生成兼容轨迹。')
 }
}
by('clips').onchange=e=>{dispose();files.actor=actors[+e.target.value];label('actor',files.actor);status('已切换角色')};
by('reset').onclick=()=>{
 dispose();for(const id of ['source','annotations']){delete files[id];label(id,null)}
 status('已移除源模型和标注')
};
by('purge').onclick=async()=>{
 stop();const token=generation;
 try{await clear();if(token===generation)status('已清空本机动作缓存')}
 catch{if(token===generation)status('浏览器未开启本地存储',true)}
};
async function textures(model){
 const used=new Set(model.mats.filter(m=>!m.hidden&&m.color[3]>=.01).map(m=>m.tex));
 const path=s=>s.replaceAll('\\','/').normalize('NFC').toLowerCase();
 const prefix=path(files.actor?.webkitRelativePath||'').split('/').slice(0,-1);
 const lookup=new Map(folder.map(f=>[path(f.webkitRelativePath),f]));
 const result=[];
 for(const [i,name] of model.textures.entries()){
  if(mesh!==model)break;
  if(!used.has(i)){result.push(null);continue}
  const parts=prefix.slice();
  for(const part of path(name).split('/')){
   if(part==='..')parts.pop();else if(part&&part!=='.')parts.push(part)
  }
  const f=lookup.get(parts.join('/'));
  let image=null;
  if(f)try{image=await createImageBitmap(f)}catch{}
  result.push(image)
 }
 return result
}
function upload(){
 if(!mesh||example||meshError)return;
 for(const pane of panes){
  if(!pane.gpu){meshError=true;continue}
  const sim={surface:{out:new Float32Array(mesh.nv*4),matrices:rig.matrices,poseVersion:0,outputVersion:0,settings:{}},P:[]};
  try{pane.gpu.upload(mesh,sim,images);pane.sim=sim}catch{meshError=true}
 }
 dirty=true
}
function receiveMesh(m){
 mesh=m.mesh;layout=m.layout;rig=skin(layout,mesh);
 by('shade').value=folder.length?'2':'1';
 images=mesh.textures.map(()=>null);upload();
 if(!example&&folder.length)textures(m.mesh).then(list=>{
  // Cancelling the optimizer keeps the same scene and its pending textures.
  if(mesh!==m.mesh){for(const img of list)img?.close();return}
  images=list;upload()
 })
}
function accept(track){
 const start=!current;
 current=track;
 if(start){time=example ? .68 : 0;playing=false;cycles=0}
 choose(track.C?'split':'A');updatePanel()
}
async function run(force=false){
 dispose();const token=generation;
 by('run').disabled=true;by('cancel').disabled=false;by('progress').hidden=false;by('progress').value=0;
 status('读取本机文件…');
 const fail=message=>{if(generation===token){stop();status(message,true)}};
 try{
  if(!example&&(!files.actor||!files.motion))throw Error('请选择 PMX 角色与 VMD 动作。');
  if(files.motion?.size>100*1024*1024||files.annotations?.size>1024*1024)throw Error('动作限 100 MB，标注限 1 MB');
  const data={force,version,simulate:true};
  for(const key of ['actor','motion','source','annotations']){
   const field=key==='actor'?'model':key;
   data[field]=example&&sample[field]?Uint8Array.from(atob(sample[field]),c=>c.charCodeAt(0)).buffer:
    await files[key]?.arrayBuffer();
   if(generation!==token)return
  }
  clip=readVMDBones(data.motion,true);
  job=new Worker(workerURL);
  job.onerror=e=>fail(e.message||'后台计算异常');
  job.onmessage=({data:m})=>{
   if(generation!==token)return;
   try{
    if(m.type==='error')return fail(m.message);
    if(m.type==='mesh')receiveMesh(m);
    if(m.type==='progress'){
     status(m.stage+'　'+Math.floor(m.progress*100)+'%');by('progress').value=m.progress
    }
    if(m.type==='reference')accept(m.track);
    if(m.type==='planned')accept(m.track);
    if(m.type==='ready'){
     job.terminate();job=null;by('run').disabled=false;by('cancel').disabled=true;by('progress').hidden=true;
     const state={hit:'读取缓存',saved:'已缓存',off:'仅本次有效'}[m.cache];
     if(m.failure){status('A / C 可用，D 未完成 · '+m.failure,true);return}
     D=m.D;inspector.bind(D);choose('compare');updatePanel();
     status('C '+state+' · D 完成 · '+(m.ms/1000).toFixed(2)+' s'+(D.skin?'':' · D 仅显示骨架'))
    }
   }catch(e){fail(e.message)}
  };
  // VMD sampling in this tab retains its own immutable key arrays.
  job.postMessage(data,Object.values(data).filter(x=>x instanceof ArrayBuffer))
 }catch(e){fail(e.message)}
}
by('run').onclick=e=>run(e.shiftKey);
by('run').title='按住 Shift 点击可跳过已有缓存';
by('cancel').onclick=()=>{stop();status(current?.C?'已取消 D，保留 A / C':current?'已取消，保留原动作预览':'已取消计算')};
function exampleRun(){
 example=true;folder=[];actors=[];by('clips').hidden=true;
 for(const id of ['actor','motion','source','annotations','folder']){delete files[id];label(id,null)}
 label('actor',{name:'标准骨架 · 示例'});label('motion',{name:'左臂横扫 · 示例'});run()
}
by('demo').onclick=exampleRun;
function rail(){
 const canvas=by('rail').querySelector('canvas'),w=canvas.width=by('rail').clientWidth*2,h=canvas.height=74;
 const ctx=canvas.getContext('2d');
 if(!current?.audit)return;
 for(const [i,key] of layers.entries()){
  const y=i*26;
  ctx.fillStyle=i?'#38685f':'#46576b';ctx.fillRect(0,y,w,22);
  const dx=w/current.duration;
  for(const {start,end,mask} of current.audit[key].runs){
   ctx.fillStyle=mask&1?'#c38c52':'#9379b2';ctx.fillRect(start*dx,y,Math.max(2,(end-start)*dx),22)
  }
 }
 if(D){
  ctx.fillStyle='#3d4046';ctx.fillRect(0,52,w,22);inspector.rail(ctx,w)
 }
}
function updatePanel(){
 const r=current?.audit;
 by('seek').disabled=!current;by('seek').max=current?.duration||1;
 for(const id of ['play','step','prev'])by(id).disabled=!current;
 by('save').disabled=!r;by('next').disabled=!r?.C.failed;
 by('deep').disabled=!r?.C.clearance.deep;
 by('metrics').replaceChildren();
 by('verdict').textContent=r?current.status==='verified'?'通过':'待复核':'';
 by('verdict').classList.toggle('warn',!!r?.C.failed);
 if(!r)by('seam').textContent='';
 if(r){
  const mm=v=>(v*1000).toFixed(1)+' mm';
  for(const [title,value] of [['采样点 · 60 Hz',current.count],['窗口',current.branches.length],['修正采样点',r.corrected],
   ['手臂深穿 A → C',r.A.clearance.deep+' → '+r.C.clearance.deep],
   ['C 肩部局部挤压',r.C.clearance.compressed??0],
   ['其中穿头 A → C',r.A.clearance.head+' → '+r.C.clearance.head],
   ['C 手臂穿头峰值',mm(r.C.clearance.headPeak)],
   ['碰撞超限点 A → C',r.A.over+' → '+r.C.over],['C 峰值超限',mm(r.C.peak)],['C 结构超限点',r.C.joint],['C 柔性区点',r.C.elastic],['2.0 拟合需让位',r.C.fitting],
   ['C 未确定采样点',r.C.unknown],['确认的动作任务',current.tasks.length]]){
   const el=document.createElement('b');el.textContent=value;
   by('metrics').append(document.createTextNode(title),el)
  }
 }
 rail();dirty=true
}
by('save').onclick=()=>{
 const {A,C,normals,risk,flags,jointFit,jointElastic,jointHard,pairA,pairC,...report}=current;
 if(D){
  report.execution=D.summary;
  report.audit={...report.audit,checks:{...report.audit.checks,execution:'measured'}}
 }
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
 a.download='BaseGravity-clip-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
};
function seek(t){if(current){playing=false;time=clamp(t,0,current.duration);cycles=0;dirty=true}}
by('seek').oninput=e=>seek(+e.target.value);
by('deep').onclick=()=>{
 const spans=current.audit.C.clearance.spans;
 seek((spans.find(s=>s.peak*current.dt>time+.001)??spans[0]).peak*current.dt)
};
by('next').onclick=()=>{
 const runs=current.audit.C.runs;
 seek((runs.find(r=>r.start>time+.001)??runs[0]).start)
};
function step(dir,small){seek(time+dir/(small&&D?120:30))}
by('prev').onclick=e=>step(-1,e.shiftKey);by('step').onclick=e=>step(1,e.shiftKey);
by('play').onclick=()=>{
 if(time>=current.duration-1e-8)seek(0);
 playing=!playing;last=performance.now();dirty=true
};
for(const b of buttons)b.onclick=()=>choose(b.dataset.view);
by('bones').onchange=by('shade').onchange=()=>{dirty=true};by('home').onclick=resetCamera;
window.onkeydown=e=>{
 if(e.target.matches('select,input[type=file]'))return;
 if(e.code==='ArrowRight'||e.code==='ArrowLeft'){
  e.preventDefault();step(e.code==='ArrowRight'?1:-1,e.shiftKey);return
 }
 const el={Space:by('play'),Digit1:buttons[0],Digit2:buttons[1],Digit3:buttons[2],Digit4:buttons[3],Digit5:buttons[4]}[e.code];
 if(el){e.preventDefault();el.click()}
};
const stage=by('stage');
stage.onpointerdown=e=>{stage.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey}};
stage.onpointermove=e=>{
 if(!drag)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 if(drag.pan){pan[0]+=dx/stage.clientHeight;pan[1]-=dy/stage.clientHeight}
 else{yaw-=dx*.008;pitch=clamp(pitch+dy*.007,-1.45,1.45)}
 drag.x=e.clientX;drag.y=e.clientY;dirty=true
};
stage.onlostpointercapture=()=>{drag=null};stage.oncontextmenu=e=>e.preventDefault();
stage.onwheel=e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-.001*e.deltaY),.3,7);dirty=true};
new ResizeObserver(()=>{dirty=true;rail()}).observe(stage);
function drawPane(pane,keys,center,original,t){
 const {canvas,hud,layer:id,sim,gpu,ctx}=pane;
 if(!id)return;
 const ratio=Math.min(playing?pixelCap:2,devicePixelRatio),w=Math.max(1,Math.round(hud.clientWidth*ratio)),h=Math.max(1,Math.round(hud.clientHeight*ratio));
 if(w!==hud.width||h!==hud.height){canvas.width=hud.width=w;canvas.height=hud.height=h}
 const pose=id==='A'?original:id==='D'?execution.sample(D,t):poseAt(current,id,t,showD()?0:cycles),p=pose.points;
 const x=Math.sin(yaw),z=Math.cos(yaw),s=Math.sin(pitch),c=Math.cos(pitch);
 const forwardV=[-x*c,-s,-z*c],rightV=[z,0,-x],upV=[-x*s,c,-z*s];
 const scale=Math.min(h*1.00,w*1.18)*zoom;
 const eye=sub(sub(sub(center,mul(forwardV,2.75)),mul(rightV,pan[0]*h/scale)),mul(upV,pan[1]*h/scale));
 const view={forwardV,rightV,upV,eye,scaleV:[scale*2/w,scale*2/h]};
 canvas.hidden=!sim||meshError||example||(id==='D'&&!D.skin);
 if(!canvas.hidden){
  if(id==='D')execution.matrices(D,pose.index,sim.surface.matrices);
  else rig.update(keys,current,id,t,pose,original);
  sim.surface.poseVersion++;
  canvas.liverMode=+by('shade').value;gpu.draw(view,true)
 }
 const bones=canvas.hidden||by('bones').checked,overlay=bones||id==='D';
 if(overlay||pane.painted)ctx.clearRect(0,0,w,h);
 pane.painted=overlay;
 if(!overlay)return;
 const project=v=>{
  const d=sub(v,eye),k=scale/Math.max(.03,dot(d,forwardV));
  return [w/2+k*dot(d,rightV),h/2-k*dot(d,upV)]
 };
 ctx.lineCap='round';
 const line=(a,b,width,color)=>{
  ctx.lineWidth=width;ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(...project(a));ctx.lineTo(...project(b));ctx.stroke()
 };
 if(canvas.hidden){
  for(let i=-10;i<=10;i++){
   const l=i*.25;
   line([l,0,-2.5],[l,0,2.5],1,'#414951');line([-2.5,0,l],[2.5,0,l],1,'#414951')
  }
  const order=layout.meta.capsules.slice().sort((a,b)=>dot(sub(p[b.a],p[a.a]),forwardV));
  for(const {a,b,r,group} of order){
   const depth=Math.max(.06,dot(sub(mix(p[a],p[b],.5),eye),forwardV));
   const color=/臂|掌/.test(group)?id==='C'?'#448a80':'#52749c':'#53606e';
   line(p[a],p[b],2*r*scale/depth,color)
  }
 }
 if(id==='D'){
  inspector.markers(ctx,project,ratio,pose,poseAt(current,'C',t).points,layout);
  if(!bones)return
 }
 const accent=id==='D'?'#ff947d':id==='C'?'#9bffdf':'#badaff';
 const index=current['pair'+id]?.[Math.round(t/current.dt)];
 const active=layout.meta.pairs[index];
 if(active)for(const index of active){
  const {a,b}=layout.meta.capsules[index];
  line(p[a],p[b],8*ratio,'#f1ae5a')
 }
 for(const {a,b} of layout.meta.capsules){
  line(p[a],p[b],2*ratio,accent);line(p[a],p[a],5*ratio,'#fff')
 }
}
function draw(){
 dirty=false;by('play').textContent=playing?'暂停':'播放';
 by('clock').textContent=time.toFixed(3)+' / '+(current?.duration??0).toFixed(3)+' s';
 by('seek').value=time;by('count').textContent=current?'F '+Math.round(30*time):'';
 if(!current){by('badge').textContent='等待动作';return}
 const t=showD()?execution.frame(D,time)*D.dt:time;
 const i=Math.min(current.count-1,Math.round(t/current.dt)),flags=current.flags?.[i];
 const notes=[];
 if(flags&64)notes.push('手臂深穿');
 if(flags&16)notes.push('手指接触超限');
 if(flags&1){
  const {pairs,capsules,nodes}=layout.meta;
  const names=pairs[current.pairC[i]].map(id=>{
   const {a,b}=capsules[id];
   return a===b?nodes[a]:nodes[a]+'–'+nodes[b]
  });
  notes.push(names.join(' / ')+'　超限 '+(1000*current.risk[i]).toFixed(1)+' mm')
 }
 if(flags&2)notes.push('区间未确定');
 const parts=bits=>jointNames.filter((_,k)=>bits&(1<<k)).join('、');
 if(flags&4)notes.push('结构超限 · '+parts(current.jointHard[i]));
 const soft=parts(current.jointElastic?.[i]),fit=parts(current.jointFit?.[i]);
 if(flags&8)notes.push('骨长偏差');if(flags&32)notes.push('动作关系未保留');
 if(meshError)notes.push('网格不可用 · 骨架模式');
 by('badge').textContent=notes.length?'C　'+notes.join(' · '):soft?'C　柔性区 · '+soft:(current.C?'当前采样无告警':job?'后台求解中 · 原动作':'原动作');
 if(fit)by('badge').textContent=(notes.length||soft?by('badge').textContent+'　·　':'')+'2.0 拟合需让位　'+fit;
 by('badge').classList.toggle('warn',!!notes.length);
 if(showD()){
  const label=inspector.details(t);
  const compare=viewMode==='compare'&&(notes.length||soft||fit);
  by('badge').textContent='D　'+label+(compare?'　·　'+by('badge').textContent:'');
  by('badge').classList.toggle('warn',false)
 }
 const keys=clip.sample(t),original=poseAt(current,'A',t,showD()?0:cycles),p=original.points;
 const center=mix(p[layout.lower[0]],p[layout.lower[1]],.5);
 // Follow planar travel without cancelling the dancer's vertical motion.
 if(!example)center[1]=layout.anchor[1]+.065;
 for(const pane of panes)drawPane(pane,keys,center,original,t)
}
function tick(now){
 if(playing&&current){
  const elapsed=Math.max(0,now-last);
  if(elapsed>26&&elapsed<250)slowFrames++;
  else slowFrames=Math.max(0,slowFrames-1);
  if(slowFrames>=8){
   pixelCap=Math.max(.75,Math.min(devicePixelRatio,pixelCap)*.78);
   slowFrames=0
  }
  const delta=elapsed/1000*Number(by('rate').value);
  ({time,cycles,playing}=advance(current.duration,time,cycles,delta,by('loop').checked));dirty=true
 }
 last=now;
 if(dirty)try{draw()}catch(e){playing=false;status(e.message,true)}
 requestAnimationFrame(tick)
}
exampleRun();requestAnimationFrame(tick);
