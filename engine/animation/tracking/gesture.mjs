// Original 30 fps VMD. The hand tracks know nothing about the scene.
import {Quaternion,Vector3} from 'three';
const axis=(x,y,z,degrees)=>new Quaternion().setFromAxisAngle(new Vector3(x,y,z),degrees*Math.PI/180);
export function gesture(){
 const rows=[];
 const z=a=>axis(0,0,1,a),x=a=>axis(1,0,0,a);
 for(const sign of [1,-1]){
  const prefix=sign===1?[141,182]:[137,69];
  const base=z(-sign*48);
  const poses=[[0,18,48,0],[15,18,48,0],[34,19,68,1],[54,61,37,2],
   [74,69,24,4],[100,69,24,4],[120,29,69,2],[141,18,48,0],[156,18,48,0],[180,18,48,0]];
  for(const [f,reach,bend,lift] of poses){
   const frame=f+(sign<0&&f>0&&f<156?10:0);
   const push=(name,q)=>rows.push({frame,name:prefix.concat(name),q});
   push([152,114],z(sign*lift).multiply(x(-reach)).multiply(base));
   push([130,208,130,182],base.clone().invert().multiply(x(-bend)).multiply(base));
   push([142,232,142,241],base.clone().invert().multiply(x(-lift*9)).multiply(base))
  }
 }
 for(const [frame,nod,yaw] of [[0,1,0],[30,7,6],[65,3,0],[98,4,-3],[135,8,-5],[162,1,0],[180,1,0]])
  rows.push({frame,name:[147,170],q:axis(0,1,0,yaw).multiply(x(nod))});
 const b=new ArrayBuffer(54+111*rows.length+20),bytes=new Uint8Array(b),v=new DataView(b);
 bytes.set(new TextEncoder().encode('Vocaloid Motion Data 0002'));
 bytes.set(new TextEncoder().encode('Contact Study'),30);
 v.setUint32(50,rows.length,true);
 rows.forEach(({frame,name,q},i)=>{
  const j=54+i*111;bytes.set(name,j);v.setUint32(j+15,frame,true);
  [-q.x,-q.y,q.z,q.w].forEach((a,k)=>v.setFloat32(j+31+4*k,a,true));
  for(let k=0;k<4;k++)bytes.set([34,34,34,34,12,12,12,12,93,93,93,93,115,115,115,115],j+47+16*k)
 });
 return b
}
