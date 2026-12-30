'use strict';
const {names,read,peaks,flagged,kinds}=require('./execution-audit.cjs');
const {sub,add}=require('../../../engine/animation/motion/geometry.cjs');
const {mix}=require('../../../engine/animation/motion/relations.cjs');
const {knot}=require('../../../engine/animation/motion/path.cjs');
const colors=['#fa7969','#eab563','#cd8eef','#cd8eef','#7cadff','#7cadff','#65d4c5','#65d4c5','#eab563','#7cadff'];
const color=k=>colors[kinds.indexOf(k)]||'#858e99';
const by=id=>document.getElementById(id);
const frame=(D,t)=>Math.max(0,Math.min(D.count-1,Math.round(t/D.dt)));
function sample(D,t){
 const i=frame(D,t);
 return {points:knot(D.points,i,D.stride/3),theta:0,index:i}
}
// Apply the same rigid stage transform as the diagnostics. Use the
// recorded skin (including legs, axial roll and fingers), never FK from A.
function matrices(D,i,out){
 const {period,stride,rows,slots}=D.skin;
 const a=Math.floor(i/period),b=Math.min(a+1,rows.length/stride-1);
 const u=a===b?0:(i-a*period)/(Math.min(D.count-1,b*period)-a*period);
 const c=Math.cos(D.frame[3]),s=Math.sin(D.frame[3]);
 for(let bone=0;bone<slots.length;bone++){
  let k=a*stride+12*slots[bone],l=b*stride+12*slots[bone];
  const get=()=>rows[k++]*(1-u)+rows[l++]*u;
  for(let j=0;j<4;j++){
   const x=get(),y=get(),z=get(),at=16*bone+4*j;
   out[at]=c*x-s*z;out[at+1]=y;out[at+2]=s*x+c*z;out[at+3]=Number(j===3);
   if(j===3)for(let m=0;m<3;m++)out[at+m]+=D.offset[m]
  }
 }
}
function inspector(invalidate,jump){
 let D=null,events=[],selected=-1,previous='';
 const probe=by('probe');
 names.forEach((name,k)=>probe.add(new Option(name,String(k))));
 const pick=i=>selected<0?D.selected[i]:selected;
 function refresh(){
  selected=+probe.value;events=[];previous='';
  if(!D)return;
  events=selected<0?D.summary.events:peaks(D,selected).map(index=>({index}));
  by('summary').textContent=events.length+' 处 · 120 Hz';
  by('lastD').disabled=by('nextD').disabled=!events.length;
  invalidate()
 }
 probe.onchange=refresh;
 by('link').onchange=invalidate;
 for(const direction of [-1,1])by(direction>0?'nextD':'lastD').onclick=()=>{
  if(!events.length)return;
  jump(time=>{
   const i=frame(D,time);
   const next=direction>0?events.find(e=>e.index>i)||events[0]:
    events.findLast(e=>e.index<i)||events.at(-1);
   return next.index*D.dt
  })
 };
 function bind(data){
  D=data;probe.value='-1';by('analysis').hidden=!D;refresh()
 }
 function rail(ctx,w){
  if(!D)return;
  const dx=w/(D.count-1);
  for(let i=1;i<D.count;i++){
   const p=pick(i);
   if(!flagged(D,i,selected))continue;
   const j=(i*D.ids.length+p)*3;
   const code=D.causes[j]||D.causes[j+1]||D.causes[j+2];
   ctx.fillStyle=colors[(code>>8)-1]||'#858e99';
   ctx.fillRect(i*dx,52,Math.max(2,dx),22)
  }
  for(const hold of D.holds){
   ctx.fillStyle='#fff';ctx.fillRect(hold.index*dx,52,3,22)
  }
 }
 function details(time){
  const i=frame(D,time),p=pick(i),v=read(D,i,p);
  const title=v.node+'　'+v.errorMM.toFixed(1)+' mm';
  const key=i+'-'+p;
  if(key===previous)return title;
  previous=key;
  by('reading').textContent=title+' · 髋偏移 '+v.rootMM.toFixed(1)+' mm';
  by('change').textContent=!i||i===D.count-1?'首尾采样不计算突变':
   '步间变化　C '+v.targetChangeMM.toFixed(1)+' / D '+v.actualChangeMM.toFixed(1)+' mm';
  by('weight').textContent=(v.state?v.state+' · ':'')+'跟随 '+Math.round(100*v.weight)+'%';
  const list=by('causes');list.replaceChildren();
  const entry=(label,info,ink)=>{
   const el=document.createElement('span'),detail=document.createElement('small');
   el.style.setProperty('--ink',ink);detail.textContent=info;
   el.append(label,detail);list.append(el)
  };
  const hold=D.holds.find(h=>h.index===i);
  if(hold)entry('动作停表',hold.phase+' · '+hold.steps+' 步','#fff');
  for(const e of v.evidence){
   const via=e.indirect?'跨部位传递 · ':'';
   entry(e.kind+' · '+e.location,via+e.amount+' '+e.unit,color(e.kind))
  }
  if(!v.evidence.length)entry(!i?'初始站姿':v.state||'暂无明确归因',
   !i?'动作尚未开始':'当前步未检出明显的反向作用',color());
  return title
 }
 function markers(ctx,project,ratio,pose,target,layout){
  if(!by('link').checked)return;
  const p=pick(pose.index),id=D.ids[p],actual=pose.points[id];
  const [a,b]=layout.lower,hip=points=>mix(points[a],points[b],.5);
  const aim=add(target[id],sub(hip(pose.points),hip(target)));
  const from=project(aim),to=project(actual);
  ctx.save();ctx.lineWidth=2*ratio;ctx.strokeStyle='#16242e';ctx.fillStyle='#ff8971';
  ctx.beginPath();ctx.moveTo(...from);ctx.lineTo(...to);ctx.stroke();
  ctx.setLineDash([4*ratio,3*ratio]);ctx.strokeStyle='#f0f7fa';ctx.stroke();ctx.setLineDash([]);
  ctx.beginPath();ctx.arc(...from,7*ratio,0,Math.PI*2);ctx.strokeStyle='#7af8e0';ctx.stroke();
  ctx.beginPath();ctx.arc(...to,4*ratio,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=ratio;ctx.stroke();
  ctx.restore()
 }
 return {bind,rail,details,markers}
}
module.exports={inspector,sample,matrices,frame};
