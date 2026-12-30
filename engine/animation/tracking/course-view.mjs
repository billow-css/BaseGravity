import * as T from 'three';
import {t as base} from './terrain.mjs';
export function stairs(scene,terrain){
 const t=terrain?.track??base,height=t.rise*t.steps;
 const boxes=[];
 const colors=[0x92afbf,0xb1cad5,0xd7e7ec,0xefa44a,0x298f86].map(color=>new T.MeshLambertMaterial({color}));
 function box(x,y,z,w,h,d,i){
  const obj=new T.Mesh(new T.BoxGeometry(w,h,d),colors[i]);
  obj.position.set(x,y,z);scene.add(obj);return obj
 }
 for(let k=0;k<t.steps;k++){
  const z=t.first+k*t.width,y=(k+1)*t.rise;
  const end=k===t.steps-1?t.edge:z+t.width;
  const block=box(0,(y-.016)/2,(z+end)/2,t.half*2,y-.016,end-z,k%2);
  const cap=box(0,y-.008,(z+end)/2,t.half*2+.002,.016,end-z,2);
  const trim=box(0,y+.001,z+.015,t.half*2,.003,.03,4);
  boxes.push({block,cap,trim,y})
 }
 const lip=box(0,height+.001,t.edge-.034,t.half*2,.003,.068,3);
 for(const x of [-.86,.86]){
  box(x,.002,t.edge+1,.018,.004,1.7,3);
  box(x,.002,t.edge+5.6,.018,.004,7.8,4);
  box(x,.002,t.first-3,.018,.004,6,4)
 }
 let last=-1;
 return ()=>{
  if(!terrain||last===terrain.revision)return;
  last=terrain.revision;
  boxes.forEach(({block,cap,trim,y},k)=>{
   const now=terrain.levels[k];
   block.scale.y=(now-.016)/(y-.016);block.position.y=(now-.016)*.5;
   cap.position.y=now-.008;trim.position.y=now+.001
  });
  lip.position.y=terrain.height+.001
 }
}
export function follow(sim,target){
 const t=sim.track,sec=sim.time,d=sim.duration;
 const points=sim.binding.evaluate(sim.clip.sample(Math.min(d,sec+.13))).points;
 const z=sim.origin[2]+(points[0][2]+points[2][2])/2;
 target.z=z+.09;
 const ramp=Math.min(1,Math.max(0,(z-t.first+.35)/(t.width*t.steps)));
 const apex=t.push?t.push+3:t.jump+21;
 const fall=Math.min(1,Math.max(0,(sec*30-apex)/(t.land-apex+2)));
 const drop=t.skip?fall*fall*(3-2*fall):fall;
 target.y=1.13+(sim.terrain?.height??t.steps*t.rise)*ramp*(1-drop);
 if(t.skip){
  const f=sec*30;
  const widen=Math.max(0,Math.min(1,(f-t.jump+8)/25,(t.roll+21-f)/26));
  const u=widen*widen*(3-2*widen);
  target.y+=u*(.07-.37*(1-drop));
  return 1+.34*u
 }
 return 1
}
export function stage(sim){
 const t=sim.track,f=sim.time*30;
 if(f>=t.resume)return '平地续跑';
 if(f>=t.roll)return '前滚翻';
 if(f>=t.land-1)return '落地缓冲';
 if(f>=(t.push??t.jump)-2)return '平台跃下';
 if(sim.body.position[2]>t.first+(t.steps-1)*t.width)return '平台助跑';
 if(sim.body.position[2]>t.first-.4)return '上楼梯';
 return '平地助跑'
}
