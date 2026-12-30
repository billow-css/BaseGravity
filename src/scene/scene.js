"use strict";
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
function prepareRigContacts(actors,platform,props){
 function planes(actor,rigidBody=false){return contactPlanes(actor,platform,props,rigidBody)}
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
// BaseGravity/1 used five scalars per digit before joint playback was added.
function validSceneFingers(rows,digits){
 if(!Array.isArray(rows)||digits&&rows.length!==digits.length)return false;
 return rows.every((f,i)=>{
  if(!Array.isArray(f)||(f.length!==5&&f.length!==6)||!f.slice(0,4).every(Number.isFinite))return false;
  if(f[4]!==null&&!Number.isFinite(f[4]))return false;
  if(f.length===5||f[5]===null)return true;
  const {weight,angles}=f[5]||{};
  return Number.isFinite(weight)&&weight>=0&&weight<=1&&Array.isArray(angles)&&angles.length>0&&
   angles.length<=6&&(!digits||angles.length===digits[i].parts.length)&&
   angles.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))
 })
}
function makeScene(){
 const kernel=window.worldKernel;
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
  release();if(typeof detachActorView==='function')detachActorView();
  palmPins.clear();sim=a.r;
  storedModel=a.args;
  describe(...a.args);setupParameters();updateSoft();sim.tune(jointValues);if(a.profile)window.studio?.tune(a);updateState();dirty=true;refresh()
 }
 function register(args,append){
  if(!append){
   pool?.clear();
   for(const a of actors){window.motionCompatibility?.dispose(a.r);kernel?.dispose(a.r);a.r.environment=null;gpu.remove(a.r)}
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
   const a={args,r,model,x,samples};actors.push(a);kernel?.bind(a);
   if(append){place(a);activate(a);$('follow').checked=false}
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
   if(a.r.extensions?.workHidden)continue;
   const h=a.r.surface.pick(eye,d);
   if(h&&h.d<best){best=h.d;owner=a;hit=h}
  }
  return {owner,hit,prop:hit?undefined:prop}
 }
 function pick(eye,d){
  const {owner,hit}=trace(eye,d);activate(owner);return hit
 }
 function prepare(){
  if(kernel)for(const a of actors){
   kernel.bind(a);kernel.ensure(a)
  }
  for(const {r} of actors)if(r.action&&r.drive.enabled&&typeof cam!=='undefined'&&cam)r.action.viewer=cam.eye;
  if(sim.ball){
   const a=sim.top,ball={r:sim,samples:[{a,b:a,t:0,radius:a.radius}],peers:[]};
   sim.environment=props.length?()=>contactPlanes(ball,platform,props):null
  }
  prepareRigContacts(actors,platform,props)
 }
 function dispatch(steps,g,dt){
  if(!pool||actors.length<2||!steps)return null;
  return pool.start(actors,sim,props,platform,steps,g,dt)
 }
 function others(dt,g,batch){
  for(const {r} of actors)if(r!==sim){
   const s=r.surface,gravity=r.noGravity?0:g;
   s.settings.g=kernel?.using(r)?0:gravity;
   if(batch?.has(r))continue;
   s.advance(dt,true);r.step(dt,gravity,null,null,null,null,null,r.environment)
  }
 }
 function finish(dt,batch){
  for(const {r} of actors)if(r!==sim&&!batch?.ready.has(r)){
   const s=r.surface;s.sync();s.floorContacts(dt);s.display(true)
  }
 }
 function toggle(at){
  if(platform){gpu.remove(platform);platform=null}
  else{
   const [x,,z]=sim.origin();platform=makePlinth(at?.[0]??x,at?.[1]??z+.93);
   gpu.upload(platform.model,platform,[],true)
  }
  for(const a of actors)a.r.environment=null;
  dirty=true;refresh()
 }
 function remove(a=current()){
  if(!actors.includes(a))return;
  if(typeof beginFlight==='function'&&!flightEye)beginFlight();
  if(actors.length===1){showBall();return}
  if(a.r===sim){release();if(typeof detachActorView==="function")detachActorView()}
  pool?.clear();window.motionCompatibility?.dispose(a.r);kernel?.dispose(a.r);gpu.remove(a.r);actors.splice(actors.indexOf(a),1);
  if(a.r===sim)activate(actors.at(-1));
  for(const other of actors){other.r.environment=null;other.peers=[]}

  dirty=true;refresh()
 }
 function undo(){
  if(loading||!actors.length)return;
  if(actors.length===1)showBall();else remove(actors.at(-1))
 }
 function refresh(){window.refreshCast?.()}
 return {actors,props,addProp,removeProp,register,frame,activate,prepare,dispatch,pool,others,finish,pick,trace,toggle,remove,undo,
  get platform(){return platform},get multi(){return actors.length>1},
  reset(){for(const a of actors)place(a)},
  get append(){return !!$('appendActor')?.checked&&actors.length>0}}
}
if(typeof createWorldKernel==='function')window.worldKernel=createWorldKernel(true);
window.castScene=makeScene();
