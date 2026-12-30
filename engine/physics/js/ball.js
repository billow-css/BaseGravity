"use strict";
// Reference experiment: one massive support with a 115 mm compressible cover.
function makeBall(){
 const data=[],faces=[],u=64,v=48,r=.64,center=[0,1,0];
 for(let y=0;y<=v;y++){
  const phi=Math.PI*y/v;
  for(let x=0;x<u;x++){
   const a=Math.PI*2*x/u,n=[Math.cos(a)*Math.sin(phi),Math.cos(phi),Math.sin(a)*Math.sin(phi)];
   data.push(...add(center,mul(n,r)),...n,x/u,y/v,0,0,0,0,1,0,0,0);
   if(y<v){
    const i=x+y*u,j=(x+1)%u+y*u;
    if(y)faces.push(i,j,i+u);
    if(y+1<v)faces.push(j,j+u,i+u)
   }
  }
 }
 const model={name:'弹性测试球',nv:data.length/16,data:new Float32Array(data),faces:new Uint32Array(faces),
  mats:[{label:'弹性层',tex:-1,color:[.27,.62,.96,1],start:0,size:faces.length}],bones:[{}],textures:[]};
 const top={r:center,p:center.slice(),w:1/2,old:center.slice(),radius:r,label:'测试球'};
 let rotation=axes,angular=[0,0,0];
 const pose=poseControls(()=>[top]);
 const begin=pose.begin;
 pose.begin=(d,view)=>{begin(d,view);d.rotation.base=rotation};
 function reset(height=0){pose.thaw();rotation=axes;angular=[0,0,0];top.p=add(center,[0,height,0]);top.old=top.p.slice()}
 function push(v){top.old=sub(top.old,mul(v,1/120))}
 function press(p,f,dt){
  top.old=sub(top.old,mul(f,dt*dt*top.w));
  angular=add(angular,mul(cross(sub(p,top.p),f),dt*top.w/(.4*r*r)))
 }
 function step(dt,g,drag){
  if(pose.fixed.size){pose.hold();angular=[0,0,0];return}
  const vel=mul(sub(top.p,top.old),.999);top.old=top.p.slice();
  top.p=add(top.p,vel);top.p[1]-=g*dt*dt;
  if(drag?.pull){
   const delta=sub(drag.target,top.old);
   const goal=mul(delta,Math.min(dt*18,dt*3/(len(delta)||1)));
   top.p=add(top.old,mix(vel,goal,1-Math.exp(-dt*50)))
  }else if(drag)top.p=mix(top.p,drag.target,.13);
  const resolve=sim.environment?.();
  if(resolve)for(let i=0;i<4;i++)resolve();
  const depth=Math.max(0,r-top.p[1]);
  if(depth){
   const s=Math.min(depth,.115),vn=vel[1]/dt;
   top.p[1]=Math.max(r-.115,top.p[1]+Math.max(0,720*s-32*vn)*dt*dt*top.w);
   if(top.p[1]===r-.115)top.old[1]=top.p[1];
   for(const j of [0,2])top.old[j]+=(top.p[j]-top.old[j])*.035
  }
  if(drag?.rotation){
   pose.prepare(drag,dt);
   const {base,frame}=drag.rotation;
   rotation=base.map(v=>applyR(frame,v));
   angular=[0,0,0];return
  }
  angular=mul(angular,.992);
  const n=unit(angular),angle=len(angular)*dt;
  rotation=rotation.map(a=>add(add(mul(a,Math.cos(angle)),mul(cross(n,a),Math.sin(angle))),mul(n,dot(n,a)*(1-Math.cos(angle)))))
 }
 function skin(){
  return new Float32Array([...rotation[0],0,...rotation[1],0,...rotation[2],0,...sub(top.p,applyR(rotation,center)),1])
 }
 const sim={ball:true,pose,press,top,reset,push,skin,step,tune(){},wake(){},height:2,origin:()=>top.p,
  P:[top],body:[top],visible:[],capsules:[{a:top,b:top,r:r-.115,group:'core'}],limits:[],chains:[]};
 return {model,sim}
}
