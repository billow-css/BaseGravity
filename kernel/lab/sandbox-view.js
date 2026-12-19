(()=>{
'use strict';
const by=id=>document.getElementById(id),hud=by('hud'),canvas=by('world'),ctx=hud.getContext('2d');
const labels=['腰','胸','头',...['左','右'].flatMap(side=>['肩','肘','手','髋','膝','踝'].map(p=>side+p)),'尾尖'];
const sum=(a,b,k=1)=>a.map((v,i)=>v+k*b[i]),dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const modes=[...document.querySelectorAll('[data-mode]')];
let models,gpu,surface,session,mode='idle',epoch=0,busy=false,paused=false,press=false;
let points=[],drag,hover=-1,view,center,yaw,pitch,distance,w,h,scale,dirty=true,meta;
const adaptive=()=>models?.[0].adaptive&&by('adaptive').checked&&by('mobile').checked&&by('follow').checked;
let nextPose=null,fall=0;
let last=0,debt=0,since=0,elapsed=0,count=0,packet;
function home(){
 const height=meta.height;
 const hip=points[0]||[0,0,0];
 center=[hip[0],height*(mode==='idle'?.47:.30),hip[2]+(mode==='sit'?.22:0)];
 distance=height*(mode==='idle'?1.43:1.12);
 yaw=mode==='idle'?.23:.62;pitch=.14;dirty=true;
}
function camera(){
 const x=Math.sin(yaw),z=Math.cos(yaw),s=Math.sin(pitch),c=Math.cos(pitch);
 const forwardV=[-x*c,-s,-z*c],rightV=[z,0,-x],upV=[-x*s,c,-z*s];
 scale=Math.min(h*1.125,w*1.25);
 view={forwardV,rightV,upV,eye:sum(center,forwardV,-distance),scaleV:[scale*2/w,scale*2/h]};
}
function project(p){
 const d=sum(p,view.eye,-1),z=dot(d,view.forwardV);
 return [w/2+dot(d,view.rightV)*scale/z,h/2-dot(d,view.upV)*scale/z,z];
}
function target(){
 if(!drag||drag.id<0)return [0,0,0];
 const {x,y,depth}=drag;
 return sum(sum(sum(view.eye,view.forwardV,depth),view.rightV,(x-w/2)*depth/scale),
  view.upV,(h/2-y)*depth/scale);
}
const planning=()=>models?.[0].plannerSize&&adaptive()&&by('control').value==='plan'?+by('planning').value:0;
let diag=null;
const names=['保持','左脚补步','右脚补步','转身迈步','屈膝缓冲','落座','落膝','左手撑地','右手撑地','护身','起身','落地等待','被动'];
function drawPlan(){
 loadPanel();
 const info=by('support');
 if(!diag||!by('diagnostics').checked||!packet[0]){info.textContent='';return}
 const d=diag,id=d[0],foot=id>=1&&id<=3,hand=id===7||id===8;
 const pixel=i=>project(Array.from(d.slice(i,i+3)));
 const polygon=Array.from({length:d[22]},(_,i)=>pixel(23+3*i));
 ctx.save();
 if(polygon.length&&polygon.every(p=>p[2]>.04)){
  ctx.beginPath();
  for(const [x,y] of polygon)ctx.lineTo(x,y);
  ctx.closePath();ctx.strokeStyle='#88e8bc';ctx.lineWidth=2;
  ctx.fillStyle='#66e1bb35';ctx.fill();ctx.stroke();
  if(polygon.length===1){const [x,y]=polygon[0];ctx.fillRect(x-3,y-3,6,6)}
 }
 function mark(index,color,label){
  const [x,y,z]=pixel(index);
  if(z<=.04)return;
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
  ctx.font='12px system-ui';ctx.fillText(label,x+8,y-4);
 }
 mark(13,'#9cd4ff','质心');mark(16,'#ffcb75','预测');
 if(foot||hand)mark(19,'#dcbaff',hand?'拟撑点':'拟落点');
 ctx.restore();
 const lines=[(planning()===1?'只读 · ':'协同 · ')+names[id]+'　占手 '+['无','左','右','双手'][d[2]],
  (d[22]?'支撑边距 '+Math.round(d[3]*1000)+' mm':'无承重')+'　预计失衡 '+(d[4]>=2?'≥2':d[4].toFixed(2))+' s',
  '掌压 L '+Math.round(d[8])+' / R '+Math.round(d[9])+' N　力量余量 '+Math.round(d[5]*100)+'%',
  '正功率 '+Math.round(d[6])+' W　滑速 '+d[7].toFixed(2)+' m/s'];
 if(foot||hand)lines.push('可达余量 '+Math.round(d[10]*1000)+' mm　时间余量 '+d[11].toFixed(2)+' s');
 const reasons=['缺支撑','已占用','够不到','来不及','余力不足'];
 for(const i of [1,2,3,5,6,7,8,10]){
  const reject=d[71+2*i];
  if(i===id||reject===32)continue;
  if(reject&31)lines.push(names[i]+' · '+reasons.filter((_,k)=>reject&(1<<k)).join(' / '));
 }
 info.textContent=lines.join('\n');
}
function draw(){
 dirty=false;w=hud.clientWidth;h=hud.clientHeight;
 if(!w||!h)return;
 const dpr=Math.min(2,devicePixelRatio);
 for(const c of [hud,canvas]){
  // Retain a sharp overlay while bounding multisampled 3D fill cost on Retina.
  const pixelRatio=c===hud?dpr:Math.min(dpr,Math.max(1,Math.sqrt(2600000/(w*h))));
  const width=Math.round(w*pixelRatio),height=Math.round(h*pixelRatio);
  if(c.width!==width||c.height!==height){c.width=width;c.height=height}
 }
 camera();canvas.liverMode=by('wire').checked?0:1;
 gpu.draw(view,true);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);drawPlan();
 points.forEach((p,i)=>{
  const [x,y,z]=project(p),held=drag?.id===i,lit=held||i===hover;
  if(z<=.04||!lit&&!by('dots').checked)return;
  if(held){
   ctx.strokeStyle='#ffd59b';ctx.lineWidth=1.5;
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(drag.x,drag.y);ctx.stroke();
   ctx.beginPath();ctx.arc(drag.x,drag.y,7,0,Math.PI*2);ctx.stroke();
  }
  ctx.fillStyle=lit?'#ffd59b':'#a7efdecb';ctx.strokeStyle='#142b2bb3';ctx.lineWidth=1.5;
  ctx.beginPath();ctx.arc(x,y,lit?6:4,0,Math.PI*2);ctx.fill();ctx.stroke();
 });
 const id=drag?.id??hover;
 by('grab').textContent=id>=0?labels[id]+'　'+(drag?packet[1].toFixed(1)+' N　偏差 '+(100*Math.hypot(...sum(target(),points[id],-1))).toFixed(1)+' cm':'拖动施力'):'';
 hud.style.cursor=drag?'grabbing':hover>=0?'grab':'default';
}
function pick(e){
 let best=-1,score=e.pointerType==='touch'?32:21;
 points.forEach((p,i)=>{
  const [x,y,z]=project(p),d=Math.hypot(x-e.offsetX,y-e.offsetY)+z*.1;
  if(z>.04&&d<score){best=i;score=d}
 });
 return best;
}
function release(){
 drag=null;hover=-1;press=false;dirty=true;by('push').ariaPressed='false';
}
hud.oncontextmenu=e=>e.preventDefault();
hud.onpointerdown=e=>{
 if(!points.length||drag)return;
 const id=e.button===0?pick(e):-1,x=e.offsetX,y=e.offsetY;
 const [u,v,depth]=id<0?[x,y,0]:project(points[id]);
 drag={pointer:e.pointerId,id,x:u,y:v,depth,dx:u-x,dy:v-y,pan:e.button!==0};
 hud.setPointerCapture(e.pointerId);hover=id;dirty=true;
};
hud.onpointermove=e=>{
 if(!points.length)return;
 if(!drag){hover=pick(e);dirty=true;return}
 if(e.pointerId!==drag.pointer)return;
 const x=e.offsetX+drag.dx,y=e.offsetY+drag.dy;
 if(drag.id<0){
  const dx=x-drag.x,dy=y-drag.y;
  if(drag.pan)center=sum(sum(center,view.rightV,-dx*distance/scale),view.upV,dy*distance/scale);
  else{yaw-=dx*.008;pitch=Math.max(-.25,Math.min(1.48,pitch+dy*.008))}
 }
 drag.x=x;drag.y=y;dirty=true;
};
hud.onpointerleave=()=>{hover=-1;dirty=true};
hud.onpointerup=hud.onlostpointercapture=hud.onpointercancel=e=>{if(e.pointerId===drag?.pointer)release()};
hud.onwheel=e=>{
 e.preventDefault();
 const factor=Math.exp(Math.max(-.35,Math.min(.35,e.deltaY*(e.deltaMode?.025:.0015))));
 if(drag?.id>=0)drag.depth=Math.max(.18,Math.min(20,drag.depth*factor));
 else distance=Math.max(.25,Math.min(24,distance*factor));
 dirty=true;
};
by('push').onpointerdown=e=>{
 by('push').setPointerCapture(e.pointerId);press=true;by('push').ariaPressed='true';
};
by('push').onlostpointercapture=by('push').onpointercancel=by('push').onpointerup=release;
window.onblur=release;
window.onresize=()=>{dirty=true};
document.onvisibilitychange=()=>{release();last=0;debt=0};
async function request(path,data){
 const r=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
  keepalive:path==='close',signal:AbortSignal.timeout(10000)}:{});
 if(!r.ok)throw Error('连接失效，请重置');
 return r;
}
function loadPanel(){
 const box=by('capacity');
 if(!diag||!by('loads').checked||!meta.loadSize){box.textContent='';return}
 const [state,from,to,measured,received,simple,lo,hi,available,request,tick,feet,knee,hip,palm,released,releaseMin]=diag.slice(-meta.loadSize);
 const groups=['双脚','膝胫','髋','手掌','其他','左脚','右脚'];
 const reason=['等待采样','等待承重稳定','肌肉驱动已关','接触冲击中','需调整支撑或运动目标','摩擦或滑动受限',
  '接触速度或关节限位受限','保留支撑','只能部分转移','分离候选可行，仍需验证','条件不全，暂不判断',
  '外力辅助中，暂停判定','当前变化率下无法交接','无地面支撑','力矩变化或功率受限'];
 const n=Math.round;
 const lines=['承重分析 · 只读　'+reason[state]];
 if(state){
  lines.push('脚 '+n(feet)+'　膝 '+n(knee)+'　髋 '+n(hip)+'　掌 '+n(palm)+' N');
  lines.push(groups[from]+' '+n(measured)+' → '+groups[to]+' '+n(received)+' N　#'+tick);
  if(lo>=0)lines.push(groups[from]+'需承重 '+n(lo)+'–'+n(hi)+' N');
  else if(simple>=0)lines.push('仅按外力，最低 '+n(simple)+' N');
  if(released)lines.push('若松手 · '+(releaseMin>=0?groups[from]+'最低 '+n(releaseMin)+' N':reason[released]));
  if(available>=0)lines.push('可转移 '+n(available)+' N　下一步 '+request.toFixed(1)+' N');
 }
 box.textContent=lines.join('\n');
}
function close(id){
 if(id)request('close',{session:id}).catch(()=>{});
}
window.onpagehide=()=>{close(session);session=null};
window.onpageshow=e=>{if(e.persisted)select()};
function fail(error){
 close(session);session=null;release();busy=false;
 by('state').textContent=error.message+' · 重新选择姿势可重试';console.error(error);
}
async function advance(steps,reset=null){
 const version=epoch;
 busy=true;
 try{
  const live=adaptive(),planner=planning(),posture=live?nextPose:null;
  nextPose=null;
  const impulse=steps&&!drag&&planner===2?fall:0;
  if(steps)fall=0;
  const resp=await request('step',{session,steps,adaptive:live,posture,mode:reset,id:drag?.id??-1,target:target(),
   direct:by('control').value!=='legacy',responsive:['plan','response'].includes(by('control').value),
   planner,fall:impulse,inspect:!!(planner&&meta.loadSize&&by('loads').checked),transferAssist:by('transfer').checked,predictive:by('control').value==='plan',brace:by('brace').checked,
   muscle:+by('muscle').value,gain:+by('gain').value,drive:by('drive').checked,mobile:by('mobile').checked,follow:by('follow').checked,press});
  const a=new Float32Array(await resp.arrayBuffer());
  if(version!==epoch)return;
  packet=a;
  points=Array.from({length:meta.tail?16:15},(_,i)=>Array.from(a.subarray(13+i*3,16+i*3)));
  diag=planner?a.subarray(-8-meta.plannerSize,-8):null;
  surface.matrices=a.subarray(13+3*points.length,live?a.length-8-(diag?.length||0):a.length);surface.poseVersion++;
  if(live){
   const [current,busy,,,,gear,steps,assist]=a.slice(-8);
   const stance=['站立','坐姿','跪姿'][current],gait=['','走','快走','跑'][gear];
   const route=planner===2&&meta.fallTrial?diag[97]:0;
   const transition=route===1?'侧撑起身':route===2?'前撑起身':planner===2&&diag[0]===10?'起身':'姿势过渡';
   by('gait').textContent=by('drive').checked?
    (busy?transition:planner===2&&[7,8,9,11].includes(diag[0])?names[diag[0]]:gait||stance)+'　'+steps+' 次落脚'+(assist>.01?(busy?' · 换姿辅助中':' · 步行辅助中'):''):'被动';
  }
  by('time').textContent=(a[0]/240).toFixed(3)+' s　·　'+a[0]+' 步';
  by('load').textContent='支撑 N　足 '+Math.round(a[5]+a[6])+'　膝 '+Math.round(a[7]+a[8])+'　髋 '+Math.round(a[11]);
  by('cloth').textContent='衣片反力 N　双层 '+Math.abs(a[3]).toFixed(1)+(meta.patch?'　局部 '+Math.abs(a[4]).toFixed(1):'');
  by('state').textContent='';dirty=true;
  if(!paused){elapsed+=steps;count++}
 }catch(e){if(version===epoch)fail(e)}
 finally{if(version===epoch)busy=false}
}
async function select(next=mode){
 const version=++epoch;
 release();close(session);session=null;points=[];busy=true;
 mode=next;nextPose=null;fall=0;
 by('fall').disabled=planning()!==2||!models[0].fallTrial;by('gait').textContent='';
 by('planning').disabled=!models[0].plannerSize||!adaptive()||by('control').value!=='plan';
 by('transfer').disabled=planning()!==2;
 if(by('transfer').disabled)by('transfer').checked=true;
 by('diagnostics').disabled=!planning();
 by('muscle').disabled=!adaptive()||!models[0].idleMuscle;
 by('loads').disabled=!planning()||!models[0].loadSize;
 by('capacity').textContent='';
 by('support').textContent='';diag=null;
 by('control').disabled=by('brace').disabled=!adaptive();
 by('adaptive').disabled=!by('mobile').checked||!by('follow').checked;
 by('follow').disabled=(!models[0].yieldLegs&&mode!=='idle')||!by('mobile').checked;
 for(const button of modes)button.ariaPressed=String(button.dataset.mode===mode);
 const index=+by('model').value,m=models[index];
 by('state').textContent='初始化…';
 try{
  if(meta!==m){
   const raw=await (await request('mesh/'+index)).arrayBuffer();
   if(version!==epoch)return;
   const model={...m,bones:Array(m.count),data:new Float32Array(raw,0,16*m.nv),faces:new Uint32Array(raw,64*m.nv)};
   surface={settings:{},poseVersion:0,outputVersion:0,out:new Float32Array(m.nv*4)};
   gpu.upload(model,{surface,P:[]},[]);meta=m;
  }
  const id=await (await request('start',{index})).text();
  if(version!==epoch)return close(id);
  session=id;home();last=debt=count=elapsed=0;since=performance.now();
  await advance(0,mode);
 }catch(e){if(version===epoch)fail(e)}
}
function pause(){
 paused=!paused;last=debt=count=elapsed=0;since=performance.now();
 by('play').textContent=paused?'继续':'暂停';by('step').disabled=!paused;
 by('rate').textContent=paused?'已暂停':'';
}
function tick(t){
 if(session&&!document.hidden){
  if(!paused){
   if(last)debt=Math.min(24,debt+Math.max(0,t-last)*.24);
   last=t;
   if(!busy&&debt>=1){const steps=Math.floor(debt);debt-=steps;advance(steps)}
   if(t-since>=1000){
    by('rate').textContent=(1000*count/(t-since)).toFixed(0)+' 帧/秒　'+(1000*elapsed/240/(t-since)).toFixed(2)+'×';
    count=elapsed=0;since=t;
   }
  }
  if(points.length&&dirty)draw();
 }
 requestAnimationFrame(tick);
}
async function init(){
 gpu=renderer(canvas);
 models=await (await request('models')).json();
 if(!models[0].plannerSize){
  by('planning').value='0';
  document.querySelector('small').textContent='K6.4　/　旧会话';
 }
 if(!models[0].envelopes){
  document.title='BaseGravity · K6.19 实时沙盒';
  document.querySelector('small').textContent='K6.19　/　实时沙盒';
 }
 if(!models[0].adaptive){
  by('adaptiveLabel').hidden=true;
  document.title='BaseGravity · K6.14 实时沙盒';
  document.querySelector('small').textContent='K6.14　/　实时沙盒';
 }
 if(!models[0].reversal){
  document.title='BaseGravity · K6.13 实时沙盒';
  document.querySelector('small').textContent='K6.13　/　实时沙盒';
 }
 if(!models[0].gripGuard){
  document.title='BaseGravity · K6.12 实时沙盒';
  document.querySelector('small').textContent='K6.12　/　实时沙盒';
 }
 if(!models[0].pursuit){
  document.title='BaseGravity · K6.11 实时沙盒';
  document.querySelector('small').textContent='K6.11　/　实时沙盒';
 }
 if(!models[0].rapidReach){
  document.title='BaseGravity · K6.10 实时沙盒';
  document.querySelector('small').textContent='K6.10　/　实时沙盒';
 }
 if(!models[0].yieldLegs){
  const label=by('follow').parentElement;
  label.lastChild.textContent='连续跟步';
  label.title='仅站立下生效';
  document.title='BaseGravity · K6.9 实时沙盒';
  document.querySelector('small').textContent='K6.9　/　实时沙盒';
 }
 if(!models[0].follow){
  by('follow').parentElement.style.display='none';
  document.title='BaseGravity · K6.8 实时沙盒';
  document.querySelector('small').textContent='K6.8　/　实时沙盒';
 }
 if(!models[0].mobile){
  by('mobile').parentElement.style.display='none';
  document.title='BaseGravity · K6.7 实时沙盒';
  document.querySelector('small').textContent='K6.7　/　实时沙盒';
 }
 models.forEach((m,i)=>by('model').add(new Option('角色 '+(i+1)+' · '+m.ext.toUpperCase(),i)));
 by('planning').onchange=by('transfer').onchange=by('control').onchange=by('brace').onchange=by('adaptive').onchange=by('model').onchange=by('mobile').onchange=by('follow').onchange=by('reset').onclick=()=>select();
 for(const button of modes)button.onclick=()=>{
  if(!session||!adaptive()||!by('drive').checked)return select(button.dataset.mode);
  if(planning()!==2)release();
  mode=nextPose=button.dataset.mode;
  for(const b of modes)b.ariaPressed=String(b===button);
 };
 by('fall').onchange=()=>{
  const dir=+by('fall').value;
  by('fall').value='0';
  if(dir&&session&&planning()===2){release();fall=dir}
 };
 by('muscle').oninput=()=>{by('muscleValue').textContent=by('muscle').value+'%'};
 by('gain').oninput=()=>by('strength').textContent=(+by('gain').value).toFixed(2)+'×';
 by('loads').onchange=by('diagnostics').onchange=by('wire').onchange=by('dots').onchange=()=>{dirty=true};
 by('home').onclick=()=>{if(meta)home()};
 by('play').onclick=pause;
 by('step').onclick=()=>{if(session&&paused&&!busy)advance(1)};
 window.onkeydown=e=>{
  if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||(!drag&&e.target.matches('select,input')))return;
  if(/^Digit[123]$/.test(e.code)&&session&&adaptive()&&by('drive').checked)modes[+e.code.slice(-1)-1].click();
  if(e.code==='Space'){e.preventDefault();pause()}
  if(e.code==='KeyR')select();
  if(e.code==='Escape')release();
 };
 setInterval(()=>{if(session&&!busy)request('ping',{session}).catch(()=>{})},45000);
 await select();requestAnimationFrame(tick);
}
init().catch(fail);
})();
