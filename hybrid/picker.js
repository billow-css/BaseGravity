"use strict";
function meshPicker({nv,mats,faces,data},base,out,mask){
 const sides=new Uint8Array(nv);
 function pick(eye,dir){
  // Two planes through the ray reject triangles wholly on one side.
  const major=Math.abs(dir[0])>Math.abs(dir[1])?0:1;
  const k=Math.abs(dir[major])>Math.abs(dir[2])?major:2,u=(k+1)%3,v=(k+2)%3;
  for(let i=0;i<nv;i++){
   const j=3*i,h=4*i,z=base[j+k]+out[h+k]-eye[k];
   const x=(base[j+u]+out[h+u]-eye[u])*dir[k]-z*dir[u];
   const y=(base[j+v]+out[h+v]-eye[v])*dir[k]-z*dir[v];
   sides[i]=(x>1e-7?1:x< -1e-7?2:0)|(y>1e-7?4:y< -1e-7?8:0)
  }
  let best=Infinity,hit=null;
  for(const m of mats){
   if(m.hidden||m.color[3]<.12)continue;
   for(let j=m.start;j<m.start+m.size;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(sides[a]&sides[b]&sides[c])continue;
    const x=base[a*3]+out[a*4],y=base[a*3+1]+out[a*4+1],z=base[a*3+2]+out[a*4+2];
    const ux=base[b*3]+out[b*4]-x,uy=base[b*3+1]+out[b*4+1]-y,uz=base[b*3+2]+out[b*4+2]-z;
    const vx=base[c*3]+out[c*4]-x,vy=base[c*3+1]+out[c*4+1]-y,vz=base[c*3+2]+out[c*4+2]-z;
    const px=dir[1]*vz-dir[2]*vy,py=dir[2]*vx-dir[0]*vz,pz=dir[0]*vy-dir[1]*vx;
    const det=ux*px+uy*py+uz*pz;if(Math.abs(det)<1e-10)continue;
    const dx=eye[0]-x,dy=eye[1]-y,dz=eye[2]-z;
    const u=(dx*px+dy*py+dz*pz)/det;if(u<0||u>1)continue;
    const qx=dy*uz-dz*uy,qy=dz*ux-dx*uz,qz=dx*uy-dy*ux;
    const v=(dir[0]*qx+dir[1]*qy+dir[2]*qz)/det;
    if(v<0||v+u>1)continue;
    const d=(vx*qx+vy*qy+vz*qz)/det;
    if(d<.025||d>=best)continue;
    if(mask[m.tex]){
     const uv=k=>Math.floor(512*((1-u-v)*data[a*16+k]+u*data[b*16+k]+v*data[c*16+k]))&511;
     if(mask[m.tex][4*(uv(6)+512*uv(7))+3]*m.color[3]<31)continue
    }
    best=d;
    const n=unit(cross([ux,uy,uz],[vx,vy,vz]));
    hit={ids:[a,b,c],w:[1-u-v,u,v],p:add(eye,mul(dir,d)),normal:dot(n,dir)>0?mul(n,-1):n,dir,m,d}
   }
  }
  return hit
 }
 return pick
}
