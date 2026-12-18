'use strict';
const fs=require('node:fs'),path=require('node:path');
function show({patch,clips}){
 const by=id=>document.getElementById(id),g=by('view').getContext('2d');
 const {triangles,surface,nodes,sign}=patch,center=nodes[0].p;
 const line=(points,stroke,fill)=>{
  g.beginPath();for(const [x,y] of points)g.lineTo(x,y);
  g.closePath();g.strokeStyle=stroke;
  if(fill){g.fillStyle=fill;g.fill()}
  g.stroke();
 };
 const txt=(t,x,y,c='#bfd1dc')=>{g.fillStyle=c;g.fillText(t,x,y)};
 const keep=surface.filter(t=>t.some(p=>Math.abs(p[0]-center[0])<.092&&Math.abs(p[1]-center[1])<.092));
 function draw(){
  const k=+by('time').value,press=by('mode').value==='press';
  const angle=+by('angle').value*Math.PI/180,ca=Math.cos(angle),sa=Math.sin(angle);
  g.fillStyle='#111820';g.fillRect(0,0,1000,550);
  g.font='16px system-ui';
  for(let j=0;j<2;j++){
   const mode=(press?['free','press']:['one','pull'])[j],f=clips[mode][k];
   const offset=500*j;
   const project=p=>{
    const x=(p[0]-center[0])*1900,y=(p[1]-center[1])*1900,z=(p[2]-center[2])*1900*sign;
    return [offset+250+x*ca+z*sa,260-y,z*ca-x*sa];
   };
   g.save();g.beginPath();g.rect(offset+8,56,484,400);g.clip();
   const scene=[];
   const face=(t,cloth)=>{
    const p=t.map(project);
    scene.push({p,cloth,z:p.reduce((a,q)=>a+q[2],0)/3});
   };
   for(const t of keep)face(t,false);
   for(const t of triangles)face(t.map(i=>f.grid[i]),true);
   for(const {p,cloth} of scene.sort((a,b)=>a.z-b.z))
    line(p,cloth?'#8de6d4':'#a58b75',cloth?'#28675f':'#674e3e');
   const [x,y]=project(f.grid[0]);
   g.fillStyle='#ffe68c';g.beginPath();g.arc(x,y,5,0,2*Math.PI);g.fill();
   g.restore();
   txt((press?['关闭碰撞','开启碰撞']:['单向跟随','双向传力'])[j],offset+30,35,'#fff');
   txt('接触力 '+f.contact.toFixed(2)+' N',offset+30,489);
   txt('躯干收到 '+f.body.toFixed(2)+' N',offset+255,489);
   const shift=1000*sign*(f.grid[0][2]-clips[mode][26].grid[0][2]);
   txt('中心位移 '+shift.toFixed(2)+' mm',offset+30,524);
  }
  txt(((k+1)/30).toFixed(2)+' s',902,35);
 }
 let playing=true,last=performance.now();
 function tick(t){
  if(playing&&t-last>=1000/30){
   const n=Math.floor((t-last)*.03);
   by('time').value=(+by('time').value+n)%180;last+=n*1000/30;draw();
  }
  requestAnimationFrame(tick);
 }
 by('toggle').onclick=()=>{playing=!playing;last=performance.now();by('toggle').textContent=playing?'暂停':'播放'};
 for(const id of ['time','angle','mode'])by(id).oninput=draw;
 if(location.hash==='#check'){
  for(const mode of ['press','pull'])for(const angle of [0,70,90]){
   by('mode').value=mode;by('angle').value=angle;let before;
   for(const k of [26,80,179]){
    by('time').value=k;draw();
    const a=g.getImageData(510,60,480,390).data;
    if(k===26)before=a;
    if(k===80&&!before.some((v,i)=>a[i]!==v))throw Error('no movement');
   }
  }
  document.body.textContent='GARMENT_OK';return;
 }
 draw();requestAnimationFrame(tick);
}
module.exports=(out,index,data)=>{
 const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BaseGravity · K6.6.3 衣片</title>
<style>body{background:#0b1016;color:#dae5eb;font:15px system-ui;width:min(96vw,1040px);margin:5vh auto}
header,footer{display:flex;align-items:center;gap:16px;flex-wrap:wrap}b{margin-right:auto}button,select{color:inherit;background:#1e2a35;padding:8px 14px;border:1px solid #35434f;border-radius:6px;font:inherit}
canvas{width:100%;margin:20px 0}input{accent-color:#80cbbc}#time{flex:1}p{color:#abbeca;line-height:1.7}</style>
<header><b>BaseGravity　/　K6.6.3　曲面衣片</b><select id="mode"><option value="press">按压 · 30 N</option><option value="pull">斜拉 · 轴向 10 N</option></select>
<label>视角 <input type="range" id="angle" min="-90" max="90" value="78"></label></header>
<canvas width="1000" height="550" id="view"></canvas>
<footer><button id="toggle">暂停</button><input id="time" aria-label="时间" type="range" min="0" max="179" value="0"></footer>
<p>青色为衣片，棕色为身体，黄点为施力中心。第 1 秒开始加载，3.2 秒开始松开。拖到 90° 可看侧面。视角跟随躯干，躯干受力显示前后轴分量。</p>
<script>(${show})(${JSON.stringify(data)})</script></html>`;
 fs.writeFileSync(path.join(out,index+'-garment.html'),html,{mode:0o600});
};
