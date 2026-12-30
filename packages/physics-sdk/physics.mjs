// The build prepends the same solver, motion and parsing modules used by the desktop app.
export const fixedDelta=1/120;
const stateByBody=new WeakMap(),hitData=new WeakMap();
function scalar(value,label,low=-Infinity,high=Infinity){
 if(!Number.isFinite(value)||value<low||value>high)throw new RangeError('Invalid '+label);
 return value
}
function vec(v){
 if(v?.length!==3)throw new TypeError('Expected an XYZ vector');
 return [scalar(v[0],'x'),scalar(v[1],'y'),scalar(v[2],'z')]
}
function binary(input){
 if(input instanceof ArrayBuffer)return input;
 if(ArrayBuffer.isView(input))return new Uint8Array(input.buffer,input.byteOffset,input.byteLength).slice().buffer;
 throw new TypeError('Expected ArrayBuffer or a typed array')
}
function state(body){
 const a=stateByBody.get(body);
 if(!a)throw Error('Body is no longer in a world');
 return a
}
function human(body){
 const a=state(body);
 if(a.r.ball)throw new TypeError('Expected a PMX character');
 return a
}
function point(a,index){
 if(!Number.isInteger(index)||!a.r.body[index])throw new RangeError('Invalid joint index');
 return a.r.body[index]
}
function setDrive(a,active){
 if(typeof active!=='boolean')throw new TypeError('Expected an active flag');
 const r=a.r;
 if(!active)r.action.clip=null;
 r.drive.enabled=active;
 a.world.ensure(a)
}
function sampleCapsules(r){
 const samples=[];
 for(const {a,b,r:radius} of r.capsules){
  const count=a===b?1:Math.max(1,Math.ceil(len(sub(a.r,b.r))/(radius*1.65)));
  if(!Number.isFinite(count)||count>4096)throw new RangeError('Invalid capsule');
  for(let i=0;i<=count;i++){
   if(a===b&&i)break;
   samples.push({a,b,t:i/count,radius:r.ball?a.radius:radius})
  }
 }
 return samples
}
function renderMesh(m){
 const groups=[],faces=[];
 for(const mat of m.mats){
  if(mat.hidden||mat.color[3]<.12)continue;
  groups.push({start:faces.length,count:mat.size,name:mat.label,texture:m.textures[mat.tex]??null,color:mat.color.slice()});
  for(let i=mat.start;i<mat.start+mat.size;i++)faces.push(m.faces[i])
 }
 const uv=new Float32Array(m.nv*2);
 for(let i=0;i<m.nv;i++){uv[2*i]=m.data[16*i+6];uv[2*i+1]=m.data[16*i+7]}
 return {indices:new Uint32Array(faces),uv,groups}
}
const factory=Symbol();
export class PhysicsBody{
 constructor(key,a){
  if(key!==factory)throw new TypeError('Use PhysicsWorld.addBall or addPMX');
  stateByBody.set(this,a)
 }
 get kind(){return state(this).r.ball?'ball':'pmx'}
 get position(){return state(this).r.origin().slice()}
 get active(){return !!state(this).r.drive?.enabled}
 get phase(){const {r}=state(this);return r.drive?.enabled?r.drive.phase:'passive'}
 get solver(){
  const {r,world}=state(this);
  return r.ball?'ball':world.using(r)?'active':'classic'
 }
 get fallbackReason(){const a=state(this);return a.world.reason(a.r)||null}
 get joints(){return state(this).r.body.map((q,index)=>({index,label:q.label||'',position:q.p.slice()}))}
 get mesh(){const a=state(this);return a.mesh??=renderMesh(a.model)}
 get vertexCount(){return state(this).model.nv}
 get expressions(){return Array.from(state(this).model.presets?.keys()||[])}
 get motionTime(){return state(this).r.action?.clip?.time??null}
 writePositions(target=new Float32Array(this.vertexCount*3)){
  const {base,out}=state(this).r.surface;
  if(!(target instanceof Float32Array)||target.length<base.length)throw new RangeError('Expected Float32Array(vertexCount * 3)');
  for(let j=0,k=0;j<base.length;j+=3,k+=4){
   target[j]=base[j]+out[k];target[j+1]=base[j+1]+out[k+1];target[j+2]=base[j+2]+out[k+2]
  }
  return target
 }
 setActive(active){setDrive(human(this),active)}
 setExpression(key,amount=1){
  const {r}=human(this);
  if(typeof key!=='string')throw new TypeError('Expected expression name');
  return r.surface.setPreset(key,scalar(amount,'amount',0,1))
 }
 playVMD(bytes,{loop=true,weight=.8}={}){
  const a=human(this),clip=readVMDBones(binary(bytes),true);
  clip.weight=scalar(weight,'weight',0,1);clip.loop=!!loop&&clip.duration>0;
  setDrive(a,true);clip.anchor=a.r.origin().slice();a.r.action.clip=clip;
  return clip.duration
 }
 stopVMD(){human(this).r.action.clip=null}
 push(velocity){state(this).r.push(vec(velocity))}
 drag(index,target){
  const a=state(this),q=point(a,index),p=vec(target);
  if(a.drag?.a!==q)a.drag={a:q,start:q.p.slice()};
  a.drag.target=p
 }
 release(){
  const a=state(this);a.drag=null;a.r.surface.end()
 }
 freeze(index){const a=state(this);a.r.pose.freeze(point(a,index))}
 unfreeze(index){const a=state(this);a.r.pose.thaw(index===undefined?undefined:point(a,index))}
 reset(){
  const a=state(this),{r,spawn}=a;
  this.release();
  r.reset(spawn.height,spawn.x);
  for(const q of r.P){
   if(r.ball)q.p[0]=spawn.x;
   q.p[2]+=spawn.z;q.old=q.p.slice()
  }
  if(!r.ball)a.world.ensure(a);
  r.surface.reset()
 }
}

export class PhysicsWorld{
 #engine=createWorldKernel(true);
 #bodies=new Map();
 #props=new Set();
 #time=0;
 #ticks=0;
 #gravity;
 #disposed=false;
 constructor({gravity=9.8}={}){this.gravity=gravity}
 #check(){if(this.#disposed)throw Error('World disposed')}
 get gravity(){return this.#gravity}
 set gravity(value){this.#gravity=scalar(value,'gravity',0)}
 get ticks(){return this.#ticks}
 get size(){return this.#bodies.size}
 #add(model,r,{height=0,x=0,z=0,active=false,autoRise=true}){
  const spawn={height:scalar(height,'height',0),x:scalar(x,'x'),z:scalar(z,'z')};
  r.surface=hybridSurface(model,r);
  const a={r,model,world:this.#engine,spawn,samples:sampleCapsules(r),peers:[],drag:null};
  if(!r.ball){
   if(typeof active!=='boolean'||typeof autoRise!=='boolean')throw new TypeError('Expected boolean drive options');
   this.#engine.bind(a);r.drive.enabled=active;r.drive.autoRise=autoRise
  }
  const body=new PhysicsBody(factory,a);
  body.reset();this.#bodies.set(body,a);
  return body
 }
 addBall(options={}){
  this.#check();const {model,sim}=makeBall();
  return this.#add(model,sim,options)
 }
 addPMX(bytes,options={}){
  this.#check();const model=parsePMX(binary(bytes),true);
  return this.#add(model,rig(model),options)
 }
 addStaticMesh(positions,indices){
  this.#check();
  if(!positions?.length||positions.length%3||!indices?.length||indices.length%3)throw new TypeError('Expected XYZ vertices and triangle indices');
  const base=Float32Array.from(positions),nv=base.length/3;
  if(!base.every(Number.isFinite))throw new RangeError('Invalid static vertex');
  for(const i of indices)if(!Number.isInteger(i)||i<0||i>=nv)throw new RangeError('Invalid triangle index');
  const model={faces:Uint32Array.from(indices),mats:[{start:0,size:indices.length,color:[1,1,1,1]}]};
  const surface={base,out:new Float32Array(nv*4),outputVersion:0};
  const prop={query:collisionMesh(model,surface)};
  this.#props.add(prop);
  return ()=>this.#props.delete(prop)
 }
 raycast(origin,direction){
  this.#check();const eye=vec(origin),d=vec(direction);
  if(len(d)<1e-9)throw new RangeError('Expected a non-zero ray');
  const dir=unit(d);let result=null;
  for(const [body,a] of this.#bodies){
   const s=a.r.surface,h=s.pick(eye,dir);
   if(!h||h.d>=(result?.distance??Infinity))continue;
   result={body,point:h.p.slice(),normal:h.normal.slice(),distance:h.d,material:h.m.label};
   hitData.set(result,{a,h,version:s.outputVersion})
  }
  return result
 }
 #hit(hit){
  this.#check();const stored=hitData.get(hit);
  if(!stored||stored.a!==this.#bodies.get(hit.body)||stored.version!==stored.a.r.surface.outputVersion)
   throw Error('Invalid or stale hit. Raycast again.');
  return stored
 }
 press(hit){
  const {a,h}=this.#hit(hit),s=a.r.surface;
  if(s.hook)s.slide(h);else s.start(h)
 }
 nudge(hit,strength=1){
  const {a,h}=this.#hit(hit);
  return a.r.surface.nudge(h,h.dir,scalar(strength,'strength',0,5))
 }
 step(ticks=1){
  this.#check();
  if(!Number.isSafeInteger(ticks)||ticks<0)throw new RangeError('Expected whole physics ticks');
  const actors=[...this.#bodies.values()],props=[...this.#props];
  for(let i=0;i<ticks;i++){
   // Every actor reads the previous complete mesh snapshot, independent of insertion order.
   for(const a of actors){
    if(!a.r.ball)this.#engine.ensure(a);
    const p=a.r.body,margin=a.r.ball?a.r.top.radius+.42:.42;
    a.lo=axes.map((_,k)=>Math.min(...p.map(q=>q.p[k]))-margin);
    a.hi=axes.map((_,k)=>Math.max(...p.map(q=>q.p[k]))+margin)
   }
   for(const a of actors){
    const r=a.r,s=r.surface;
    a.peers=actors.filter(b=>b!==a&&a.lo.every((x,k)=>x<=b.hi[k]&&b.lo[k]<=a.hi[k]));
    const env=a.peers.length||props.length?rigid=>contactPlanes(a,null,props,rigid):null;
    if(props.length&&r.drive?.enabled)env.probe=env('probe');
    if(r.ball)r.environment=env;
    s.settings.g=this.#engine.using(r)?0:this.gravity;
    s.advance(fixedDelta,true);
    r.step(fixedDelta,this.gravity,a.drag,null,null,null,null,env)
   }
   for(const {r} of actors){
    const s=r.surface;s.sync();s.floorContacts(fixedDelta);s.display(true)
   }
   this.#ticks++
  }
 }
 advance(seconds){
  this.#check();this.#time+=scalar(seconds,'seconds',0,1)*120;
  const n=Math.floor(this.#time+1e-10);
  this.#time=Math.max(0,this.#time-n);this.step(n);return n
 }
 remove(body){
  const a=this.#bodies.get(body);
  if(!a)return false;
  if(!a.r.ball)this.#engine.dispose(a.r);
  this.#bodies.delete(body);stateByBody.delete(body);
  for(const peer of this.#bodies.values()){peer.peers=[];if(peer.r.ball)peer.r.environment=null}
  return true
 }
 dispose(){
  for(const body of this.#bodies.keys())this.remove(body);
  this.#props.clear();this.#disposed=true
 }
}
