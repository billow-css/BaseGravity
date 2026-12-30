const fs=require('node:fs'),path=require('node:path');
const {read}=require('../../../tests/fixtures/kernel.cjs');
function player(meta,geometry,indices,tracks){
 const decode=(s,T=Float32Array)=>new T(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer);
 const {nv,mats,count,camera,highlight,fps}=meta;
 const model={nv,mats,bones:Array(count),data:decode(geometry),faces:decode(indices,Uint32Array)};
 const clips=tracks.map(t=>decode(t));
 const total=clips[0].length/(count*16);
 const canvas=document.querySelector('canvas'),gpu=renderer(canvas);
 const surf={settings:{},poseVersion:0,outputVersion:0,out:new Float32Array(nv*4)};
 gpu.upload(model,{surface:surf,P:[]},[]);
 const {target,d}=camera;
 const view={eye:[target[0],target[1],target[2]+d],rightV:[1,0,0],upV:[0,1,0],forwardV:[0,0,-1],scaleV:[2.25,2.25]};
 const by=id=>document.getElementById(id);
 if(camera.walk)by('yaw').value=-78;
 const outfit=camera.outfit;
 if(outfit){
  for(const c of outfit.data)c.offsets=decode(c.offsets,Int16Array);
  by('fix').oninput=by('zoom').oninput=draw;
 }
 by("time").max=total-1;
 function draw(){
  const angle=+by('yaw').value*Math.PI/180,x=Math.sin(angle),z=Math.cos(angle);
  view.eye=[target[0]+d*x,target[1],target[2]+d*z];
  view.forwardV=[-x,0,-z];view.rightV=[z,0,-x];
  const k=+by('time').value,n=count*16;
  if(camera.assembly){
   const mode=+by('mode').value;
   const [cloth,patch,delta,support]=camera.assembly.loads[mode][k];
   by('forces').textContent=(mode?'双膝':'髋部')+'支撑 '+Math.round(support)+' N　双层衣片 '+cloth.toFixed(1)+' N'+
    (camera.assembly.patch?'　真实衣片 '+patch.toFixed(1)+' N':'')+'　开关反力的胸部位置差 '+delta.toFixed(2)+' mm';
  }
  if(camera.walk){
   const [steps,cm,left,right]=camera.walk[+by('mode').value][k];
   by('gait').textContent='代理 · 已落脚 '+steps+' / 6　骨盆前进 '+cm+' cm　左脚 '+left+' N　右脚 '+right+' N';
  }
  if(outfit){
   const {ids,data}=outfit,clip=data[+by('mode').value];
   const [a,b,c,e,peak]=clip.frames[k];
   by('audit').textContent='穿过身体的边（原始 → 校正）　上衣 '+a+' → '+c+'　裤子 '+b+' → '+e+'　最大校正 '+peak.toFixed(1)+' mm';
   surf.out.fill(0);
   if(by('fix').checked)for(let i=0;i<ids.length;i++){
    const j=(k*ids.length+i)*3;
    for(const id of ids[i])for(let axis=0;axis<3;axis++)surf.out[id*4+axis]=clip.offsets[j+axis]*1e-6;
   }
   surf.outputVersion++;
   view.scaleV=[1,1].map(()=>2.25*Number(by('zoom').value));
  }
  surf.matrices=clips[+by('mode').value].subarray(k*n,(k+1)*n);
  surf.poseVersion++;
  canvas.liverMode=+by('shade').value;
  canvas.liverHighlight=by('mark').checked?{selected:new Set(highlight.map(i=>mats[i]))}:null;
  gpu.draw(view,true);
  if(canvas.getContext('webgl2').getError())throw Error('WebGL');
  by('frame').textContent=(k+1)+' / '+total;
 }
 let playing=true,last=performance.now();
 if(outfit&&camera.walk)for(const key of ['upper','lower','total']){
  by(key).onclick=()=>{
   playing=false;by('play').textContent='播放';
   by('time').value=outfit.data[+by('mode').value].peaks[key].frame-1;
   draw();
  };
 }
 function tick(t){
  if(playing&&t-last>=1000/fps){
   const steps=Math.floor((t-last)*fps/1000);
   by('time').value=(+by('time').value+steps)%total;last+=steps*1000/fps;draw()
  }
  requestAnimationFrame(tick)
 }
 by('play').onclick=()=>{playing=!playing;last=performance.now();by('play').textContent=playing?'暂停':'播放'};
 for(const id of ['mode','time','shade','mark','yaw'])by(id).oninput=draw;
 if(location.hash==='#check'){
  for(const mode of clips.keys()){
   const pixels=new Uint8Array(canvas.width*canvas.height*4),gl=canvas.getContext('webgl2');
   let first;
   for(const frame of [0,42,total-1]){
    by('mode').value=mode;by('time').value=frame;draw();
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    if(!frame)first=pixels.slice();
    if(frame===42&&!pixels.some((v,i)=>v!==first[i]))throw Error('No visible movement');
    if(outfit&&frame===42){
     const raw=new Uint8Array(pixels.length);
     by('fix').checked=false;draw();
     gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,raw);
     if(clipHasShift(mode,frame)&&!pixels.some((v,i)=>v!==raw[i]))throw Error('No visible correction');
     by('fix').checked=true;
    }
   }
  }
  if(camera.walk&&outfit)for(const key of ['upper','lower','total']){
   by(key).click();
   const clip=outfit.data[+by('mode').value],frame=+by('time').value;
   const count=f=>key==='upper'?f[2]:key==='lower'?f[3]:f[2]+f[3];
   if(playing||count(clip.frames[frame])!==Math.max(...clip.frames.map(count)))throw Error('Bad peak');
  }
  by('yaw').value=90;by('mark').checked=true;by('shade').value=0;draw();
  document.body.textContent='K6_WEBGL_OK';return
 }
 draw();requestAnimationFrame(tick)
 function clipHasShift(mode,k){return outfit.data[mode].frames[k][4]>1}
}
module.exports=function(out,index,m,camera,highlight,...tracks){
 const fps=typeof tracks.at(-1)==='number'?tracks.pop():30;
 const label=typeof tracks.at(-1)==='string'?tracks.pop():'2.0 · 局部试验';
 const [title,second='1.x · 固定躯干',third]=label.split('|');
 const encode=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64');
 const mats=m.mats.map(({start,size,color,hidden})=>({start,size,color:Array.from(color),hidden:!!hidden}));
 const args=[{fps,nv:m.nv,mats,count:m.bones.length,camera,highlight},encode(m.data),encode(Uint32Array.from(m.faces)),
  tracks.map(track=>Buffer.concat(track.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))).toString('base64'))];
 const html=`<!doctype html><meta charset="utf-8"><title>BaseGravity · K6</title>
<style>body{background:#191c21;color:#ddd;font:14px system-ui;text-align:center}canvas{display:block;margin:12px auto;width:min(90vw,76vh)}button,select{background:#30353d;color:inherit;border:0;padding:6px}input{vertical-align:middle}</style>
<body data-theme="dark">BaseGravity　/　K6　 <select id="mode"><option value="0">${title}</option><option value="1">${second}</option>${third?'<option value="2">'+third+'</option>':''}</select>
<select id="shade"><option value="1">实体</option><option value="0">线框</option></select>
<label><input id="mark" type="checkbox">${camera.outfit?'标出衣物':'Liver 关联区域'}</label>
${camera.outfit?'<label><input id="fix" type="checkbox" checked>衣物校正</label>　放大<input id="zoom" type="range" min="1" max="3" value="1" step=".05"><p id="audit"></p>':''}
${camera.walk?'<p id="gait"></p>':''}
${camera.assembly?'<p id="forces"></p>':''}
${camera.walk&&camera.outfit?'跳到校正后穿面最多帧　<button id="upper">上衣</button> <button id="lower">裤子</button> <button id="total">合计</button>':''}
<canvas width="640" height="640"></canvas><button id="play">暂停</button>
<input type="range" id="time" min="0" max="89" value="0"><span id="frame"></span>　视角<input type="range" id="yaw" min="-180" max="180" value="0">
<script>window.onerror=msg=>{document.body.textContent='K6_ERROR '+msg};</script><script>${read('engine/renderer/webgl/render')}
;(${player})(...${JSON.stringify(args).replaceAll('<','\\u003c')})</script>`;
 fs.writeFileSync(path.join(out,index+'.html'),html,{mode:0o600});
};
