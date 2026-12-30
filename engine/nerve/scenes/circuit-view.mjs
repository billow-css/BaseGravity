import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Batch static course parts by material. The collision layout is the
// same list of decks and rails used by the circuit reactor.
export function drawCircuit(env,scene,floor,grid){
 const track=env.terrain,group=new T.Group(),batches=new Map();
 const ink=0x263d58,side=0x37536e,top=0x9bb4c7,white=0xe8f5ff;
 const teal=0x11b6ab,yellow=0xffbd44,orange=0xfa673b;
 const previous=[floor.visible,grid.visible,scene.fog,scene.background];
 floor.visible=grid.visible=false;
 scene.background=new T.Color(0xe0f0fc);
 scene.fog=new T.FogExp2(0xe0f0fc,.04);
 scene.add(group);
 function add(g,c,x,y,z){
  if(!batches.has(c))batches.set(c,[]);
  batches.get(c).push(g.translate(x,y,z))
 }
 const box=(c,x,y,z,w,h,d)=>add(new T.BoxGeometry(w,h,d),c,x,y,z);
 const pole=(c,x,y,z,r,h,rot=0)=>add(new T.CylinderGeometry(r,r,h,14).rotateZ(rot),c,x,y,z);
 const num=i=>String(i).padStart(2,'0');
 function marks(deck){
  const {x,z,w,d}=deck;
  for(const sign of [-1,1]){
   const a=x+sign*(w/2-.14);
   box(white,a,.003,z,.045,.006,d-.04);
   for(let j=-d/2+.5;j<d/2-.2;j+=1)box(ink,a+sign*.074,.003,z+j,.05,.006,.18);
   for(let j=-d/2+1.6;j<d/2;j+=3.2)box(ink,x+sign*1.42,-1,z+j,.26,1.78,.35)
  }
  for(let j=-d/2+1;j<d/2-.5;j+=1.5)box(white,0,.003,z+j,.036,.006,.4)
 }
 for(const b of track.decks){
  const {x,z,y,w,d,type}=b;
  const pad=type==='pad',vault=type==='vault';
  const accent=pad?(x<0?teal:yellow):vault?orange:teal;
  box(ink,x,y-.22,z,w,.32,d);
  box(accent,x,y-.098,z,w+.012,.06,d+.012);
  box(vault?yellow:pad?accent:top,x,y-.035,z,w,.07,d);
  if(!vault&&!pad)marks(b);
  if(vault){
   box(side,x,y*.42,z,w-.24,y*.84,d-.1);
   for(const sign of [-1,1]){
    box(white,x+sign*.35,y+.002,z,.16,.004,d-.14);
    box(orange,sign*(w/2-.117),y*.36,z,.025,.135,d-.09)
   }
  }else if(pad){
   box(side,x,-.9,z,.43,1.45,.58);
   for(const sign of [-1,1])box(white,x+sign*.45,y+.003,z,.036,.006,d-.19)
  }else for(const sign of [-1,1])box(yellow,x,.004,z+sign*(d/2-.07),w,.008,.13)
 }
 for(const s of track.stages){
  for(const b of s.rails){
   pole(yellow,0,b.y,b.z,b.radius,2.25,Math.PI/2);
   for(const sign of [-1,1])pole(ink,sign*.99,b.y,b.z,.065,.16,Math.PI/2)
  }
  if(s.rails.length){
   const lo=s.rails[0],hi=s.rails.at(-1);
   // The far post carries a cantilever, leaving the near side unobstructed.
   for(const sign of [1]){
    const x=sign*1.1;
    box(side,x,lo.y,(lo.z+hi.z)/2,.09,.12,hi.z-lo.z+.32);
    for(const bar of new Set([lo,hi])){
     box(ink,x,(bar.y-1.65)/2,bar.z,.165,bar.y+1.65,.165);
     add(new T.BoxGeometry(.092,.77,.09).rotateZ(.78),side,x-.256,bar.y-.26,bar.z);
     box(teal,x,bar.y-.23,bar.z,.12,.19,.12)
    }
   }
  }
  const start=s.z+1.32;
  for(let j=0;j<3;j++)for(const sign of [-1,1])
    add(new T.BoxGeometry(.07,.005,.37).rotateY(-sign*.94),white,sign*.145,.005,start+j*.24);
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=164;
  const g=canvas.getContext('2d');
  g.fillStyle='#1b324c';g.fillRect(0,0,256,164);
  g.fillStyle='#26d4bf';g.fillRect(0,0,14,164);
  g.fillStyle='#fff';g.font='bold 110px system-ui';g.textAlign='center';g.fillText(num(s.index+1),130,121);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const sign=new T.Mesh(new T.PlaneGeometry(1.04,.67),new T.MeshBasicMaterial({map}));
  sign.rotation.y=-Math.PI*.5;sign.position.set(1.8,.49,start+.2);
  group.add(sign);
  box(ink,1.84,-.14,start+.2,.07,.65,.1)
 }
 // Finish stripe and a shallow pool below the open gaps.
 for(let j=0;j<18;j++)for(let i=0;i<2;i++)
  box((i+j)%2?white:ink,j*.17-1.445,.006,track.length-1.1+i*.17,.17,.01,.17);
 box(0x509ba9,0,-1.7,track.length/2,65,.1,track.length+80);
 for(const sign of [-1,1]){
  box(side,sign*5,-1.34,track.length/2,.6,.68,track.length+40);
  for(let i=-4;i<track.length/4+5;i++){
   const z=4*i,h=2.5+3.7*Math.sin(i*13+sign)**2;
   box(i%2?0x8aa8c5:0x91b5ca,sign*(16+3*Math.cos(i)),h/2-2,z,3.5,h,3.84);
   box(0x61859f,sign*(13.9+3*Math.cos(i)),h-2.38,z,.73,.15,3.84);
   for(let k=0;k<h-1;k+=.73){
    box(0x7492ad,sign*(14.2+3*Math.cos(i)),h-2.97-k,z,.06,.38,3.46);
    for(const column of [-1.12,0,1.12])
     box(0xb9d1e1,sign*(14.14+3*Math.cos(i)),h-2.97-k,z+column,.045,.32,.87)
   }
   if(i%3===1)box(0x92aec3,sign*(16+3*Math.cos(i)),h-1.74,z,1.75,.53,1.45);
   box(white,sign*4.8,-.85,z,.07,.28,.96)
  }
 }
 for(const [color,parts] of batches){
  const g=mergeGeometries(parts);group.add(new T.Mesh(g,new T.MeshLambertMaterial({color})));
  parts.forEach(v=>v.dispose())
 }
 const label=document.createElement('div');label.className='course-label';
 label.innerHTML='<div><b></b><span></span></div><i></i>';
 document.getElementById('view').append(label);
 let dir,center=new T.Vector3(),distance;
 function follow(camera,controls,reset){
  const {stage:s,body}=env;
  if(!s)return;
  const [x,y,z]=body.position;
  const k=env.time*30-s.frame-s.mid;
  const w=T.MathUtils.smoothstep(Math.abs(k),s.mid-33,s.mid-4);
  const side=s.type==='zigzag',high=s.rails.length>0;
  const aim=new T.Vector3(-1,side?.8:high?.042:.23,side?2.15:.36);
  if(s.type==='roll')aim.z=-.28;
  if(s.type==='jump')aim.z=.76;
  aim.lerp(new T.Vector3(-1,.32,.56),w).normalize();
  const span=Math.max((side?4.85:high?4.32:3.68),5.1/camera.aspect);
  const radius=span*.5/Math.tan(camera.fov*Math.PI/360);
  const focus=new T.Vector3(x*.67,(high?1.02:.86)+.43*(y-.84),z+.36);
  if(reset||!dir){dir=aim;center.copy(focus);distance=radius}
  dir.lerp(aim,.096).normalize();center.y+=(focus.y-center.y)*.18;
  center.x=focus.x;center.z=focus.z;distance+=(radius-distance)*.1;
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir,distance);camera.lookAt(center);
  const t=env.state;
  label.querySelector('b').textContent=env.done?'终点':num(s.index+1)+'   /   '+num(track.stages.length)+'　'+s.title;
  label.querySelector('span').textContent=z.toFixed(1)+' m　·　'+t.elapsed.toFixed(1)+' / '+t.duration.toFixed(1)+' s';
  label.querySelector('i').style.transform='scaleX('+Math.min(1,t.elapsed/t.duration)+')'
 }
 return {follow,dispose(){
  label.remove();group.removeFromParent();
  group.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});
  [floor.visible,grid.visible,scene.fog,scene.background]=previous
 }}
}
