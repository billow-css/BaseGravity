'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const version=JSON.parse(read('runtime/manifest.json'));
function asset(name){
 const bytes=read(version.files[name]);
 if(hash(bytes)!==version.sha256[name])throw Error('BG manifest mismatch: '+name);
 return bytes
}
function at(s,key){
 const i=s.indexOf(key);
 if(i<0||s.lastIndexOf(key)!==i)throw Error('Missing or ambiguous BG boundary: '+key);
 return i
}
function change(s,key,v){at(s,key);return s.replace(key,()=>v)}
function cut(s,from,to,v=''){
 const i=at(s,from),j=at(s,to);
 if(j<=i)throw Error('Invalid BG boundary order');
 return s.slice(0,i)+v+s.slice(j)
}
// Generate an opt-in host from the accepted Soma sources. Do not modify the
// standalone passive package or share any state with an application world.
function host(){
 let s=require('../../soma/build.cjs').source();
 // Scale the existing test sphere without changing the default 2 kg ball.
 s=change(s,'function makeBall(){','function makeBall(radius=.64,mass=2){');
 s=change(s,'v=48,r=.64,center=', 'v=48,r=radius,cover=Math.min(.115,r*.2),center=');
 s=change(s,'w:1/2,old:center.slice()', 'w:1/mass,old:center.slice()');
 s=change(s,'r:r-.115,group:', 'r:r-cover,group:');
 s=change(s,'s=Math.min(depth,.115)', 's=Math.min(depth,cover)');
 s=change(s,'Math.max(r-.115,top.p[1]', 'Math.max(r-cover,top.p[1]');
 s=change(s,'top.p[1]===r-.115','top.p[1]===r-cover');
 s=change(s,'const {model,sim}=makeBall();',`const {model,sim}=makeBall(
   scalar(options?.radius??.64,'radius',.04,.64),scalar(options?.mass??2,'mass',.12,5));`);
 // The spring takes ownership of the grip patch. Keep contacts with the
 // other body segments, but don't project the held ball out of the fingers.
 s=change(s,'function contactPlanes(actor,platform,props,rigidBody=false){',
  'function contactPlanes(actor,platform,props,rigidBody=false){let partnerSamples,sampledPeer;');
 s=change(s,'    other.query??=collisionMesh(other.model,other.r.surface);',`
    if(other.coupling?.owner===actor&&other.coupling.hands.has(b))continue;
    // A close partner can opt into body capsules instead of visual hair,
    // coat and tail triangles. Keep the normal world contact solver.
    const partner=actor.partner===other&&other.partner===actor;
    if(partner||actor.coupling?.owner===other){
     // Build this step's peer snapshot once. Allocate vectors only on hits.
     if(sampledPeer!==other){sampledPeer=other;partnerSamples=null}
     partnerSamples??=other.samples.filter(u=>partner||!actor.coupling.hands.has(u.b))
      .map(u=>({center:mix(u.a.p,u.b.p,u.t),radius:u.radius,part:u.b}));
     for(const sample of partnerSamples){
      // For this pair of palms only, use the fitted combined thickness.
      // Keep the normal unilateral collision, including after release.
      const grip=partner&&actor.palmPatch;
      const pad=grip&&grip.self===b&&grip.other===sample.part?grip.span-radius:sample.radius;
      const center=sample.center,limit=pad+radius+.012;
      const dz=p[2]-center[2];if(Math.abs(dz)>=limit)continue;
      const dx=p[0]-center[0],dy=p[1]-center[1],sq=dx*dx+dy*dy+dz*dz;
      if(sq>=limit*limit||sq<=1e-14)continue;
      const n=mul([dx,dy,dz],1/Math.sqrt(sq));
      plane(add(center,mul(n,pad)),false,n)
     }
     continue
    }
    other.query??=collisionMesh(other.model,other.r.surface);`);
 // Sensors read this world's live collections, including objects outside contact range.
 s=change(s,'const body=new PhysicsBody(factory,a);','a.scene={bodies:this.#bodies,props:this.#props};const body=new PhysicsBody(factory,a);');
 const attention=read('engine/physics/js/rig/attention.js'),rig=read('engine/physics/js/rig.js');
 s=cut(s,' const action={clip:null,fade:0,headKey:0',' const stance=mid(L.f.r',
  attention.slice(0,at(attention,' // Head gestures'))+rig.slice(at(rig,' const drive={enabled:false'),at(rig,' const stance=mid(')));
 s=change(s,"get solver(){return state(this).r.ball?'ball':'classic'}",`get solver(){
  const {r,native}=state(this);
  return r.ball?'ball':native?.using(r)?'active':'classic'
 }`);
 s=change(s,'  const a=human(this),joint=',`  if(this.solver==='active')throw Error('Direct joint torques require a passive body');
  const a=human(this),joint=`);
 s=change(s,'    applyLoads(a);a.contacts=0;',`    a.native?.ensure(a);
    applyLoads(a);a.contacts=0;a.stepped=true;`);
 s=change(s,'s.settings.g=this.gravity;',`s.settings.g=a.native?.using(r)?0:this.gravity;`);
 s=change(s,'a.contacts=0;a.query=null;',`a.contacts=0;a.query=null;a.stepped=false;
  if(a.native){
   a.grip=null;r.action.attention=0;r.action.focus=null;
   if(r.action.clip)Object.assign(r.action.clip,{time:0,rebase:false,anchor:r.origin().slice()});
   a.native.ensure(a)
  }`);
 s=change(s,'this.#bodies.delete(body);','a.control?.detach();a.native?.dispose(a.r);this.#bodies.delete(body);');
 return require('./round3.cjs').host(s,change)+'\nexport {human as access,binary,scalar,vec};'
}
// Keep the BG synchronous path. Batching, preview UI and workers are not
// part of a controller. Defer VMD code to the optional motion entry.
function engine(){
 let w=read('engine/physics/world/world.js');
 w=cut(w,' // One in-flight frame',' function fit(actor)');
 w=change(w,' let module;','');
 w=change(w,'module??=new WebAssembly.Module','compiledWorld??=new WebAssembly.Module');
 w=change(w,'return instantiate(module)','return instantiate(compiledWorld)');
 w=change(w,'  if(s.worker)return submit(s,cmd,contact,dt,fingers,drag,active,frame);','');
 w=cut(w,'  r.restore=data=>','  r.push=velocity=>');
 w=cut(w,'  if(st.session?.worker){','  if(r.trunk)r.trunk.waist.chestAxis=null;');
 w=change(w,'config,bind,ensure,schedule,','config,bind,ensure,');
 w=cut(w,'  preview(r,grip,controller,assist){','  retry(a){');
 w=cut(w,'  select(version,scene){','  request(a,pose){');
 w=change(w,'state.set(r,st);resetState(r);','state.set(r,st);resetState(r,a.spawn.height);st.live=!!a.stepped;');
 // Separate script navigation from user grips. BG accepts the leading
 // reference at waist handle 0 with zero force, damping and slew.
 w=change(w,'const cmd=[2,id,...target,config.gain,',`const course=active&&!drag&&r.extensions.course;
  r.extensions.course=null;
  const cmd=[2,course?0:id,...(course||target),course?0:config.gain,`);
 w=change(w,'worldVMD.sample','r.extensions.vmd.sample');
 w=change(w,'worldVMD.record','r.extensions.vmd.record');
 w=require('./round3.cjs').engine(w,change);
 let m=read('engine/physics/world/world-map.js').split("if(typeof module!==")[0];
 m=cut(m,'function material(m,re)',' const fingerMotion=');
 m=change(m,'packet,setup,rigLimits,extract,controls','packet,rigLimits,controls');
 // Only close the fingers whose palm is actually carrying a grip.
 m=change(m,'  if(!r.hands.digits.length)return;',`  if(!r.hands.digits.length)return;
  const grip=active&&r.extensions.lab?.touching?r.extensions.lab.read():null;`);
 m=change(m,'    const wave=.018*',`    if(grip&&(i?grip.right:grip.left).held)f.bend=f.index===0?.50:.84;
    const program=active&&r.extensions.lab?.program;
    const curl=program?.composition?.digits[i]?.[f.index];
    if(curl&&curl.weight>0){
     f.bend+=(curl.bend-f.bend)*curl.weight;
     f.track=null
    }
    const run=program?.gait?.keyWeight;
    if(run&&!grip&&!f.play&&!f.track){
     f.bend=run*[.36,.56,.62,.66,.68][f.index];
     f.splay=-.03*run;
    }
    const open=program?.clip?.open?.[i];
    if(open&&!f.play){
     f.bend=f.bend*(1-open)-.09*open;
     f.splay=.14*open;
    }
    const wave=.018*`);
 const {neck}=require('../../animation/motion/calibration.cjs');
 return [asset('world-data.js'),read('engine/physics/js/rig/math.js'),
  'let compiledWorld; const neckLimits='+JSON.stringify(neck)+';',m,w,
  'export {createWorldKernel};'].join('\n')
}
function motion(){
 const js=read('engine/animation/motion/motion.js'),vm=asset('motion-data.js');
 return js.slice(at(js,'function readVMDBones'),at(js,'function mountMotionPanel'))+
  vm.slice(at(vm,'var worldVMD='))+'\nexport {worldVMD,readVMDBones};'
}
module.exports={read,hash,host,version,engine,motion};
