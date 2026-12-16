"use strict";
// Index the visible triangles once, then refit the same tree to each skinned
// snapshot. The physics solver only reads these points, never the other rig.
function collisionMesh(model,surface){
 const faces=model.faces,xyz=new Float32Array(surface.base.length),order=[];
 let version=-1;
 function copy(){
  for(let i=0,j=0;i<xyz.length;i+=3,j+=4){
   xyz[i]=surface.base[i]+surface.out[j];
   xyz[i+1]=surface.base[i+1]+surface.out[j+1];
   xyz[i+2]=surface.base[i+2]+surface.out[j+2]
  }
 }
 copy();
 const keys=new Uint32Array(faces.length/3);
 function spread(n){
  n=clamp(Math.floor(n*240)+512,0,1023);
  n=(n|n<<16)&0x030000ff;n=(n|n<<8)&0x0300f00f;
  n=(n|n<<4)&0x030c30c3;return (n|n<<2)&0x09249249
 }
 for(const m of model.mats)if(!m.hidden&&!m.expressionLayer&&m.color[3]>=.12)for(let j=m.start;j<m.start+m.size;j+=3){
  const i=faces[j]*3;
  keys[j/3]=spread(xyz[i])|(spread(xyz[i+1]-1)<<1)|(spread(xyz[i+2])<<2);
  order.push(j)
 }
 order.sort((a,b)=>keys[a/3]-keys[b/3]);
 const ids=Uint32Array.from(order);
 function tree(lo,hi){
  const t={lo,hi,x:0,y:0,z:0,X:0,Y:0,Z:0};
  if(hi-lo>16){const mid=(lo+hi)>>1;t.a=tree(lo,mid);t.b=tree(mid,hi)}
  return t
 }
 const root=tree(0,ids.length);
 const native=typeof createBVHKernel==="function"&&createBVHKernel(root,ids,faces,xyz);
 function fit(t){
  if(t.a){
   const {a,b}=t;fit(a);fit(b);
   t.x=Math.min(a.x,b.x);t.y=Math.min(a.y,b.y);t.z=Math.min(a.z,b.z);
   t.X=Math.max(a.X,b.X);t.Y=Math.max(a.Y,b.Y);t.Z=Math.max(a.Z,b.Z);return
  }
  let x=Infinity,y=x,z=x,X=-x,Y=X,Z=X;
  for(let j=t.lo;j<t.hi;j++)for(let k=ids[j],end=k+3;k<end;k++){
   const i=3*faces[k];
   x=Math.min(x,xyz[i]);y=Math.min(y,xyz[i+1]);z=Math.min(z,xyz[i+2]);
   X=Math.max(X,xyz[i]);Y=Math.max(Y,xyz[i+1]);Z=Math.max(Z,xyz[i+2])
  }
  t.x=x;t.y=y;t.z=z;t.X=X;t.Y=Y;t.Z=Z
 }
 // Closest point in the seven Voronoi regions of a triangle.
 let px,py,pz,best,hit;
 function triangle(j){
  const a=3*faces[j],b=3*faces[j+1],c=3*faces[j+2];
  const x=xyz[a],y=xyz[a+1],z=xyz[a+2];
  const ux=xyz[b]-x,uy=xyz[b+1]-y,uz=xyz[b+2]-z;
  const vx=xyz[c]-x,vy=xyz[c+1]-y,vz=xyz[c+2]-z;
  const dx=px-x,dy=py-y,dz=pz-z;
  const d1=ux*dx+uy*dy+uz*dz,d2=vx*dx+vy*dy+vz*dz;
  const d3=d1-ux*ux-uy*uy-uz*uz,d6=d2-vx*vx-vy*vy-vz*vz;
  const uv=ux*vx+uy*vy+uz*vz,d4=d2-uv,d5=d1-uv;
  const va=d3*d6-d5*d4,vb=d5*d2-d1*d6,vc=d1*d4-d3*d2;
  let u=0,v=0;
  if(d1<=0&&d2<=0){}
  else if(d3>=0&&d4<=d3)u=1;
  else if(d6>=0&&d5<=d6)v=1;
  else if(vc<=0&&d1>=0&&d3<=0)u=d1/(d1-d3||1);
  else if(vb<=0&&d2>=0&&d6<=0)v=d2/(d2-d6||1);
  else if(va<=0&&d4>=d3&&d5>=d6){v=(d4-d3)/(d4-d3+d5-d6||1);u=1-v}
  else {u=vb/(va+vb+vc);v=vc/(va+vb+vc)}
  const X=x+ux*u+vx*v,Y=y+uy*u+vy*v,Z=z+uz*u+vz*v;
  const d=(px-X)**2+(py-Y)**2+(pz-Z)**2;
  if(d<best){best=d;hit=[X,Y,Z]}
 }
 function visit(t){
  const x=Math.max(t.x-px,px-t.X,0),y=Math.max(t.y-py,py-t.Y,0),z=Math.max(t.z-pz,pz-t.Z,0);
  if(x*x+y*y+z*z>=best)return;
  if(t.a){visit(t.a);visit(t.b)}
  else for(let j=t.lo;j<t.hi;j++)triangle(ids[j])
 }
 const query=(p,r)=>{
  if(version!==surface.outputVersion){if(native)native.fit(surface.base,surface.out);else{copy();fit(root)}version=surface.outputVersion}
  if(native)return native.query(p,r);
  [px,py,pz]=p;best=r*r;hit=null;visit(root);return hit
 };
 query.backend=native?"wasm":"portable";return query
}
function makePlinth(x,z){
 const low=[x-.68,0,z-.40],high=[x+.68,.52,z+.40],data=[],faces=[];
 for(let k=0;k<3;k++)for(const side of [0,1]){
  const i=data.length/16,n=[0,0,0];n[k]=side?1:-1;
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
   const p=low.slice();p[k]=side?high[k]:low[k];
   if(u)p[(k+1)%3]=high[(k+1)%3];if(v)p[(k+2)%3]=high[(k+2)%3];
   data.push(...p,...n,u,v,0,0,0,0,1,0,0,0)
  }
  faces.push(i,i+1,i+2,i,i+2,i+3)
 }
 const model={nv:24,bones:[{}],data:new Float32Array(data),faces:new Uint32Array(faces),
  mats:[{color:[.47,.58,.69,1],start:0,size:36,tex:-1}]};
 const surface={settings:{},poseVersion:0,outputVersion:0,out:new Float32Array(96),
  matrices:new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])};
 function distance(o,d){
  let near=0,far=Infinity;
  for(let i=0;i<3;i++){
   if(Math.abs(d[i])<1e-9){if(o[i]<low[i]||o[i]>high[i])return Infinity;continue}
   const a=(low[i]-o[i])/d[i],b=(high[i]-o[i])/d[i];
   near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b))
  }
  return near<=far?near:Infinity
 }
 return {P:[],model,surface,low,high,distance}
}
// Rigid scenery shares a single transform between picking, collision and WebGL.
function staticProp({model,images,fbx}){
 const {nv,data}=model,base=new Float32Array(nv*3);
 const surface={settings:{},poseVersion:0,outputVersion:0,base,out:new Float32Array(nv*4),matrices:new Float32Array(16)};
 const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
 for(let j=0;j<data.length;j+=16)for(let k=0;k<3;k++){
  lo[k]=Math.min(lo[k],data[j+k]);hi[k]=Math.max(hi[k],data[j+k])
 }
 const center=mid(lo,hi);center[1]=lo[1];
 const span=Math.max(...sub(hi,lo));
 if(!(span>1e-6))throw Error('静态网格大小无效');
 const meters=fbx&&span>25?.01:1;
 const unit=span*meters>20||span*meters<.05?2/span:meters;
 const initial={x:0,y:0,z:-1,angle:0,pitch:0,roll:0,size:1};
 const p={P:[],model,surface,...initial,update,reset(){Object.assign(p,initial);update()}};
 surface.pick=meshPicker(model,base,surface.out,[]);
 function update(){
  // Local Z roll, X pitch, then world Y yaw about the base pivot.
  const rad=Math.PI/180;
  const cy=Math.cos(p.angle*rad),sy=Math.sin(p.angle*rad);
  const cx=Math.cos(p.pitch*rad),sx=Math.sin(p.pitch*rad);
  const cz=Math.cos(p.roll*rad),sz=Math.sin(p.roll*rad);
  const m=surface.matrices,scale=unit*p.size;
  const axes=[[cy*cz+sy*sx*sz,cx*sz,cy*sx*sz-sy*cz],
   [sy*sx*cz-cy*sz,cx*cz,cy*sx*cz+sy*sz],[sy*cx,-sx,cy*cx]];
  for(let k=0;k<3;k++){
   for(let j=0;j<3;j++)m[4*j+k]=axes[j][k]*scale;
   m[12+k]=[p.x,p.y,p.z][k]-m[k]*center[0]-m[4+k]*center[1]-m[8+k]*center[2]
  }
  m[15]=1;
  for(let j=0,i=0;j<data.length;j+=16,i+=3)for(let k=0;k<3;k++){
   base[i+k]=data[j]*m[k]+data[j+1]*m[k+4]+data[j+2]*m[k+8]+m[k+12]
  }
  surface.poseVersion++;surface.outputVersion++;dirty=true
 }
 update();p.query=collisionMesh(model,surface);
 gpu.upload(model,p,images,true);return p
}
function contactPlanes(actor,platform,props,rigidBody=false){
  if(rigidBody==='probe')return (point,radius)=>{
   let result=null,distance=radius;
   function consider(q){
    if(!q)return;
    const d=len(sub(q,point));
    if(d<distance){result=q;distance=d}
   }
   if(platform)consider(point.map((x,i)=>clamp(x,platform.low[i],platform.high[i])));
   for(const prop of props)consider(prop.query(point,distance));
   return result
  };
  const list=[];
  for(const s of actor.samples){
   const {a,b,t,radius}=s,p=mix(a.p,b.p,t),old=mix(a.old,b.old,t);
   const w=actor.r.pose.fixed.has(a)?0:1-t,v=actor.r.pose.fixed.has(b)?0:t;
   const mass=w*(1-t)+v*t;if(mass<.02)continue;
   function plane(q,rigid,insideNormal){
    if(!q)return;
    let delta=sub(p,q),d=len(delta);
    if(!insideNormal&&d>=radius+.012)return;
    let n=d>1e-7?mul(delta,1/d):[0,1,0];
    if(insideNormal)n=insideNormal;
    else if(dot(sub(old,q),n)<0)n=mul(n,-1);
    list.push({a,b,t,n,w:w/mass,v:v/mass,target:dot(q,n)+radius,rigid})
   }
   if(platform){
    const {low,high}=platform;
    const q=p.map((x,i)=>clamp(x,low[i],high[i]));
    if(q.every((x,i)=>x===p[i])){
     // Resolve an embedded point toward the nearest entry face, never through the floor.
     let axis=1,sign=1,depth=high[1]-old[1];
     for(const i of [0,2])for(const side of [-1,1]){
      const gap=side>0?high[i]-old[i]:old[i]-low[i];
      if(gap<depth){axis=i;sign=side;depth=gap}
     }
     q[axis]=sign>0?high[axis]:low[axis];
     const n=[0,0,0];n[axis]=sign;plane(q,true,n)
    }
    else plane(q,true)
   }
   for(const prop of props)plane(prop.query(p,radius+.012),true);
   for(const other of actor.peers){
    if(p.some((x,i)=>x<other.lo[i]||x>other.hi[i]))continue;
    other.query??=collisionMesh(other.model,other.r.surface);
    plane(other.query(p,radius+.012),false)
   }
  }
  actor.contacts=list.length;
  if(rigidBody)return list;
  if(!list.length)return;
  return ()=>{
   for(const {a,b,t,n,w,v,target,rigid} of list){
    const p=mix(a.p,b.p,t),gap=target-dot(p,n);
    if(gap<=0)continue;
    const correction=Math.min(.012,gap*(rigid?.68:.21));
    const vel=sub(p,mix(a.old,b.old,t)),vn=dot(vel,n);
    const slip=sub(vel,mul(n,vn)),drag=Math.min(.26,correction*.5/(len(slip)||1));
    for(let i=0;i<3;i++){
     const dx=n[i]*correction-slip[i]*drag;
     a.p[i]+=w*dx;b.p[i]+=v*dx;
     // Depenetration should not launch a resting or deeply embedded limb.
     const brake=n[i]*Math.max(0,correction+Math.min(0,vn));
     a.old[i]+=w*brake;b.old[i]+=v*brake
    }
   }
  }
 }
function makeScene(){
 const pool=typeof createRigPool==="function"?createRigPool():null;
 const actors=[],props=[];
 function addProp(asset){
  const p=staticProp(asset);
  props.push(p);refresh();dirty=true;return p
 }
 function removeProp(p){
  if(!props.includes(p))return;
  pool?.clear();props.splice(props.indexOf(p),1);gpu.remove(p);
  for(const a of actors)a.r.environment=null;
  if(sim.ball)sim.environment=null;
  refresh();dirty=true
 }
 let platform=null;
 const current=()=>actors.find(a=>a.r===sim);
 function place(a){
  pool?.invalidate(a.r);
  a.r.reset(+$('height').value,a.x);
  a.r.surface.reset()
 }
 function frame(){
  if(!actors.length)return;
  const roots=actors.map(a=>a.r.origin()),xs=roots.map(p=>p[0]);
  const left=Math.min(...xs),right=Math.max(...xs);
  focus=[(left+right)/2,Math.max(.64,...roots.map(p=>p[1])),roots[0][2]];
  zoom=Math.max(1,(right-left+2)/(2.44*Math.max(.89,stage.clientWidth/stage.clientHeight)));
  pan=[0,0,0];dirty=true
 }
 function activate(a){
  if(!a||a.r===sim)return;
  pool?.invalidate(a.r);
  release();palmPins.clear();sim=a.r;
  storedModel=a.args;
  describe(...a.args);setupParameters();updateSoft();sim.tune(jointValues);updateState();dirty=true;refresh()
 }
 function register(args,append){
  if(!append){
   pool?.clear();
   for(const a of actors){a.r.environment=null;gpu.remove(a.r)}
   if(platform)gpu.remove(platform);
   actors.length=0;platform=null
  }
  const [model,r]=args;
  if(!r.ball){
   const samples=[];
   for(const {a,b,r:radius} of r.capsules){
    const count=Math.max(1,Math.ceil(len(sub(a.r,b.r))/(radius*1.65)));
    for(let j=0;j<=count;j++){
     if(a===b&&j)break;
     samples.push({a,b,t:j/count,radius})
    }
   }
   const x=append?Math.max(...actors.flatMap(a=>[a.x,a.r.origin()[0]]))+1.85:r.origin()[0];
   const a={args,r,model,x,samples};actors.push(a);
   if(append){place(a);activate(a);$('follow').checked=false;frame()}
  }
  refresh()
 }
 function trace(eye,d){
  let best=platform?.distance(eye,d)??Infinity,hit=null,owner,prop;
  for(const p of props){
   const h=p.surface.pick(eye,d);
   if(h&&h.d<best){best=h.d;prop=p}
  }
  if(sim.ball){
   const h=sim.surface.pick(eye,d);
   if(h&&h.d<best)hit=h
  }
  for(const a of actors){
   const h=a.r.surface.pick(eye,d);
   if(h&&h.d<best){best=h.d;owner=a;hit=h}
  }
  return {owner,hit,prop:hit?undefined:prop}
 }
 function pick(eye,d){
  const {owner,hit}=trace(eye,d);activate(owner);return hit
 }
 function prepare(){
  for(const {r} of actors)if(r.action&&r.drive.enabled&&typeof cam!=='undefined'&&cam)r.action.viewer=cam.eye;
  if(sim.ball){
   const a=sim.top,ball={r:sim,samples:[{a,b:a,t:0,radius:a.radius}],peers:[]};
   sim.environment=props.length?()=>planes(ball):null
  }
  if(actors.length<2&&!platform&&!props.length){if(actors.length)actors[0].r.environment=null;return}
  for(const a of actors){
   const p=a.r.body;
   a.lo=[0,1,2].map(i=>Math.min(...p.map(q=>q.p[i]))-.42);
   a.hi=[0,1,2].map(i=>Math.max(...p.map(q=>q.p[i]))+.42)
  }
  for(const a of actors){
   a.peers=actors.filter(b=>b!==a&&a.lo.every((x,i)=>x<=b.hi[i]&&b.lo[i]<=a.hi[i]));
   a.r.environment=a.peers.length||platform||props.length?rigid=>planes(a,rigid):null;
   if((platform||props.length)&&a.r.drive?.enabled)a.r.environment.probe=planes(a,'probe')
  }
 }
 function planes(actor,rigidBody=false){return contactPlanes(actor,platform,props,rigidBody)}
 function dispatch(steps,g,dt){
  if(!pool||actors.length<2||!steps)return null;
  return pool.start(actors,sim,props,platform,steps,g,dt)
 }
 function others(dt,g,batch){
  for(const {r} of actors)if(r!==sim){
   const s=r.surface;s.settings.g=g;
   if(batch?.has(r))continue;
   s.advance(dt,true);r.step(dt,g,null,null,null,null,null,r.environment)
  }
 }
 function finish(dt,batch){
  for(const {r} of actors)if(r!==sim&&!batch?.ready.has(r)){
   const s=r.surface;s.sync();s.floorContacts(dt);s.display(true)
  }
 }
 function toggle(){
  if(platform){gpu.remove(platform);platform=null}
  else{
   const [x,,z]=sim.origin();platform=makePlinth(x,z+.93);
   gpu.upload(platform.model,platform,[],true)
  }
  for(const a of actors)a.r.environment=null;
  dirty=true;refresh()
 }
 function remove(a=current()){
  if(!actors.includes(a))return;
  if(actors.length===1){showBall();return}
  if(a.r===sim){release();endFlight()}
  pool?.clear();gpu.remove(a.r);actors.splice(actors.indexOf(a),1);
  if(a.r===sim)activate(actors.at(-1));
  for(const other of actors){other.r.environment=null;other.peers=[]}
  if(!flightEye)frame();
  dirty=true;refresh()
 }
 function undo(){
  if(loading||!actors.length)return;
  if(actors.length===1)showBall();else remove(actors.at(-1))
 }
 function refresh(){window.refreshCast?.()}
 return {actors,props,addProp,removeProp,register,frame,activate,prepare,dispatch,pool,others,finish,pick,trace,toggle,remove,undo,
  get platform(){return platform},get multi(){return actors.length>1},
  reset(){for(const a of actors)place(a);frame()},
  get append(){return !!$('appendActor')?.checked&&actors.length>0}}
}
window.castScene=makeScene();
