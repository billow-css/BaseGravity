'use strict';
const fs=require('node:fs'),path=require('node:path');
function play(clips){
 const el=id=>document.getElementById(id);
 const g=el('patch').getContext('2d'),slider=el('time');
 const line=(pts,color,width=2)=>{
  g.beginPath();for(const [x,y] of pts)g.lineTo(x,y);
  g.strokeStyle=color;g.lineWidth=width;g.stroke();
 };
 const label=(s,x,y,color='#a6b7c8')=>{
  g.fillStyle=color;g.fillText(s,x,y);
 };
 const levels=['#f0c585','#69d3ca'];
 function draw(){
  const k=+slider.value,pair=clips[el('mode').value];
  const a=pair[0][k],b=pair[1][k];
  const s=el('feedback').checked?a:b;
  const dist=Math.hypot(...s.chest.map((x,i)=>x-b.chest[i]))*1000;
  g.fillStyle='#13191f';g.fillRect(0,0,900,490);
  g.font='16px system-ui';
  label('局部剖面   /   法向放大 2 倍',36,40);
  label('外层',666,40,levels[1]);label('内衬',738,40,levels[0]);label('硬支撑',810,40);
  const x=v=>450+4.5*v,y=z=>360-9*z;
  g.fillStyle='#273239';g.fillRect(90,y(12),720,108);
  for(let i=0;i<=40;i+=10){
   line([[90,y(i)],[810,y(i)]],'#39454d',1);label(i+'',48,y(i)+5);
  }
  label('mm',42,85);
  line([[90,360],[810,360]],'#99a8b5',4);
  for(let j=0;j<2;j++){
   const pts=s.grid.slice(10+j*25,15+j*25).map(p=>[x(p[0]),y(p[2])]);
   line(pts,levels[j],3);
   for(const [u,v] of pts){
    g.fillStyle=levels[j];g.beginPath();g.arc(u,v,4,0,Math.PI*2);g.fill();
   }
  }
  const v=s.grid[37];
  label('外层中心 '+(v[2]-16).toFixed(2)+' mm',x(v[0])-78,y(v[2])-18,levels[1]);
  label('外力 '+s.force.toFixed(1)+' N',42,406);
  label('躯干收到 '+s.body.toFixed(1)+' N',244,406);
  label('触底承载 '+s.hard.toFixed(1)+' N',474,406);
  label('肩中心差 '+dist.toFixed(2)+' mm',674,406);
  label('时间   '+((k+1)/30).toFixed(2)+' s     /     6.00 s',42,457);
  label('肩中心差以单向对照为基准，力值取法向分量',488,457);
 }
 let running=true,t0=performance.now();
 function tick(t){
  if(running&&t-t0>=1000/30){
   const n=Math.floor((t-t0)*.03);
   slider.value=(+slider.value+n)%180;t0+=n*1000/30;draw();
  }
  requestAnimationFrame(tick);
 }
 el('toggle').onclick=()=>{
  running=!running;el('toggle').textContent=running?'暂停':'播放';t0=performance.now();
 };
 for(const id of ['time','mode','feedback'])el(id).oninput=draw;
 if(location.hash==='#check'){
  for(const mode of Object.keys(clips))for(const feedback of [true,false]){
   el('mode').value=mode;el('feedback').checked=feedback;
   for(const i of [0,80,179]){slider.value=i;draw()}
  }
  document.body.textContent='CLOTH_OK';return;
 }
 draw();requestAnimationFrame(tick);
}
function preview(out,index,clips){
 const html=`<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BaseGravity · K6.6.2</title><style>
body{background:#0c1116;color:#dde6ef;font:15px system-ui;margin:6vh auto;width:min(94vw,960px)}
header,footer{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
b{margin-right:auto}button,select{font:inherit;background:#23313c;color:inherit;border:1px solid #34434d;border-radius:5px;padding:7px 14px}
canvas{width:100%;margin:22px 0}input{accent-color:#69d3ca}input[type=range]{flex:1}
p{color:#9fadb8;line-height:1.6}</style>
<header><b>BaseGravity　/　K6.6.2　双层衣片</b>
<select id="mode"><option value="press">轻压 · 6 N</option><option value="stop">重压 · 36 N</option><option value="pull">斜拉 · 法向 12 N</option></select>
<label><input type="checkbox" id="feedback" checked> 传力给躯干</label></header>
<canvas id="patch" width="900" height="490"></canvas>
<footer><button id="toggle">暂停</button><input aria-label="时间" id="time" type="range" min="0" max="179" value="0"></footer>
<p>第 1 秒加载，3.2 秒开始松开。暂停后切换传力开关，比较同一帧。剖面取试验衣片中央一行，阴影为软层初始厚度。</p>
<script>(${play})(${JSON.stringify(clips)})</script></html>`;
 fs.writeFileSync(path.join(out,index+'-cloth.html'),html,{mode:0o600});
}
module.exports=preview;
