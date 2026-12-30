'use strict';
// Compose the BG 1.x sources in their original scopes. Assert boundaries at
// build time so upstream changes cannot silently re-enable a behaviour.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const {readSource}=require('../../tools/build/source-files.cjs');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const js=file=>readSource(path.join(root,'engine/physics/js',file+'.js'));
const local=file=>fs.readFileSync(path.join(__dirname,'src',file+'.js'),'utf8');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function offset(s,key,from=0){
 if(!key)return s.length;
 const i=s.indexOf(key,from);
 if(i<0||s.indexOf(key,i+key.length)>=0)throw Error('Missing or ambiguous BG boundary '+key);
 return i
}
function section(s,start,end){
 const i=offset(s,start);
 return s.slice(i,offset(s,end,i+start.length))
}
function cut(s,start,end,text=''){
 const i=offset(s,start);
 return s.slice(0,i)+text+s.slice(offset(s,end,i+start.length))
}
function replace(s,key,value){
 const i=offset(s,key);
 return s.slice(0,i)+value+s.slice(i+key.length)
}
function passiveStep(){
 let s=section(js('rig/step'),' function step(',' function poseFingers(');
 s=cut(s,'  extensions.sideFace=null;', '  if(pose.fixed.size)pose.hold();',
  '  for(const q of body){q.traction=.82;q.depthSum=0}\n');
 s=cut(s,'  beginFooting(', '  updateJoints(dt);');
 s=cut(s,'  if(drive.enabled){','  const support=carriedNeck', '');
 s=replace(s,'sideHand===limb.d?gesture.face:null','null');
 s=cut(s,'    const tracking=','    followGrip(grip,','    const tracking=false;\n');
 s=cut(s,'  const trial=', '  const contact=environment', '  projectTorques(extensions.torques,dt);\n  const trial=false;\n');
 // Retain depth output from the existing projection without enabling
 // the active footing model (which changes tangential damping).
 s=replace(s,'},!!drive.footing)','},true)');
 s=replace(s,'  if(drive.footing)readFooting(dt);','');
 s=cut(s,'  const grasping=','  if(!drive.enabled&&extensions.hands)');
 return s
}
function passiveRig(){
 let s=read('engine/physics/js/rig.js');
 s=cut(s,'// #include "rig/attention.js"',' function reset(height=',`
 const action={clip:null,fade:0,headKey:0,yaw:0,attention:0};
 const drive={enabled:false};
 const stance=mid(L.f.r,R.f.r);
 const soles=[L.f,R.f,L.toe,R.toe];
`);
 s=cut(s,'  extensions.sideFace=null;','  turn=turnSpeed=0;',`
  statue=false;wake();pose.thaw();
  for(const q of body)q.depthSum=0;
`);
 s=cut(s,'  stopPreview();','  hands.reset()');
 s=replace(s,'// #include "rig/arm-drive.js"','');
 s=replace(s,'traceMotion,get motionFrame(){return motionFrame},','');
 s=replace(s,'snapshot,restore,','');
 s=replace(s,'poseFingers,','');
 return s.replace(/^\/\/ #include "rig\/([\w-]+)\.js"$/gm,(_,part)=>
  part==='step'?passiveStep():js('rig/'+part))
}
function surface(){
 let s=cut(js('surface'),' const mask=alphaMasks',' const links=new',' const mask=[];\n');
 s=cut(s,'  if(live&&rig.drive?.enabled&&rig.extensions?.sideFace)','  if(live&&fur.length)');
 // Same distributed force and moment implementation as BG surface contacts.
 return replace(s,'return {nerveMorph(rows){','return {drive,nerveMorph(rows){')
}
function api(){
 const sdk=read('packages/physics-sdk/physics.mjs');
 const take=(a,b)=>section(sdk,a,b);
 // Use the original SDK stepping order, peer snapshots and disposal logic.
 let step=take(' step(ticks=1){',' advance(seconds){');
 step=replace(step,'    if(!a.r.ball)this.#engine.ensure(a);','    applyLoads(a);a.contacts=0;');
 step=replace(step,'    if(props.length&&r.drive?.enabled)env.probe=env(\'probe\');','');
 step=replace(step,'s.settings.g=this.#engine.using(r)?0:this.gravity;', 's.settings.g=this.gravity;');
 let reset=take(' reset(){\n  const a=state(this)', 'export class PhysicsWorld');
 reset=replace(reset,'if(!r.ball)a.world.ensure(a);','a.loads.length=a.torques.length=0;a.contacts=0;a.query=null;');
 return [
  take('export const fixedDelta','function setDrive('),
  take('function sampleCapsules',' get kind()'),
  local('body'),
  take(' get mesh()', ' get expressions()'),
  take(' writePositions(', ' setActive('),
  take(' push(velocity)', ' reset(){\n  const a=state(this)'),reset,
  'export class PhysicsWorld{',
  take(' #bodies=new Map()', ' #add(model,r,'),local('create'),
  take(' addStaticMesh(', ' step(ticks=1){'),step,
  replace(take(' advance(seconds){'), '  if(!a.r.ball)this.#engine.dispose(a.r);','')
 ].join('\n')
}
function source(){
 const {build,kernel,sha256}=JSON.parse(read('runtime/manifest.json'));
 const wasm=fs.readFileSync(path.join(root,'runtime/physics/physics.wasm'));
 if(hash(wasm)!==sha256['physics.wasm']||hash(read('engine/physics/physics.js'))!==sha256['physics.js'])
  throw Error('Mismatched BG batch module and host');
 const {joints,neck}=require('../../engine/animation/motion/calibration.cjs');
 const scene=js('scene');
 const code=[
  '/*! Soma · BaseGravity passive physics · Apache-2.0 */',
  'export const versionInfo=Object.freeze('+JSON.stringify({kernel,build,solver:'1.x'})+');',
  'const jointCalibration='+JSON.stringify(joints)+',neckLimits='+JSON.stringify(neck)+';',
  'const physicsBytes="'+wasm.toString('base64')+'";',
  read('engine/physics/physics.js'),read('engine/formats/pmx/pmx.js'),passiveRig(),surface(),js('ball'),
  section(scene,'function collisionMesh','function makePlinth'),
  section(scene,'function contactPlanes','function makeScene'),
  section(read('engine/physics/world/world-map.js'),' const fingerMotion=', '// Use distinct landmarks'),
  local('loads'),api(),'export {PhysicsWorld as World, PhysicsBody as Body};'
 ].join('\n');
 if(/#include|function (balance|animation|sideRest|makeCarry|createWorldKernel|getUp|readVMDBones)\(|\b(document|window)\./.test(code))
  throw Error('Unexpected application or controller dependency');
 return code
}
function build(){
 const code=source();
 const out=path.join(root,'dist/soma');
 fs.mkdirSync(out,{recursive:true});
 // The release module contains no loader, network dependency or eval.
 const result=require('esbuild').transformSync(code,{format:'esm',target:'es2022',minify:true,legalComments:'inline'});
 fs.writeFileSync(path.join(out,'soma.mjs'),result.code);
 fs.copyFileSync(path.join(__dirname,'src/soma.d.mts'),path.join(out,'soma.d.mts'));
 fs.copyFileSync(path.join(root,'LICENSE'),path.join(out,'LICENSE'));
 console.log('Soma',Buffer.byteLength(result.code),'bytes',hash(result.code))
}
if(require.main===module)build();
module.exports={source,build};
