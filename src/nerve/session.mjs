// Bind scene bodies to the shared Program, physics clock and controls.
import {World,access} from '../../local/nerve-native/dist/host.mjs';
import {Program} from '../../local/nerve-js/runtime.mjs';
import {HandLink} from '../../local/nerve-js/hand-link.mjs';
import {stepPrograms} from '../../local/nerve-js/step.mjs';
import {sampleItem,facingPair} from '../../local/nerve-js/manipulation.mjs';
import {deskLayout} from '../../local/nerve-js/desk.mjs';
import {vaultLayout} from '../../local/nerve-js/keys.mjs';
import {Wall} from '../../local/nerve-js/wall.mjs';
import {gesture,register,Platform,Circuit} from '../../local/nerve-js/parkour.mjs';
import {Scene,BoxGeometry} from 'three';
import high from '../../local/animation-tracking/high.wasm';
import circuit from '../../local/nerve-native/generated/circuit/world.wasm';

function pose({r},program){
 const state=program.state;
 return {
  points:r.P.map(q=>[...q.p,...q.old,q.floor||0,q.slide||0]),
  frames:r.segments.map(s=>[...s.rotation.flat(),s.twist||0]),
  fingers:r.hands.digits.map(f=>[f.curl,f.spread,f.v,f.lateral,f.relax,
   f.play?{weight:f.play.weight,angles:f.play.angles.map(x=>x.slice())}:null]),
  enabled:r.drive.enabled,phase:r.drive.phase||program.phase,
  layers:state.layers,mode:state.mode,cue:state.cue,motion:state.motion?.name,
  occupied:state.motion||program.clip||program.recital?[0,1,2,3]:program.composition.occupied,
  owner:state.owner,operation:state.operation?.kind,
  face:program.face?.active?program.face.weights:null
 }
}
function seed(body,source){
 const a=access(body),{r}=a;
 if(source.points.length!==r.P.length||source.frames.length!==r.segments.length)
  throw Error('工作区与运行时骨架不一致');
 source.points.forEach((v,i)=>{
  const q=r.P[i];q.p=v.slice(0,3);q.old=v.slice(3,6);q.floor=v[6];q.slide=v[7]
 });
 source.frames.forEach((v,i)=>{
  const s=r.segments[i];s.rotation=[v.slice(0,3),v.slice(3,6),v.slice(6,9)];s.twist=v[9]
 });
 a.stepped=true;r.surface.sync();r.surface.display(true)
}
function boxes(world,layout,items){
 const box=(x,y,z,w,h,d,solid=true)=>{
  items.push([x,y,z,w,h,d]);
  if(!solid)return;
  const mesh=new BoxGeometry(w,h,d).translate(x,y,z);
  world.addStaticMesh(mesh.attributes.position.array,mesh.index.array);mesh.dispose()
 };
 if('top' in layout){
  const {top,edge,width,depth,thickness,seat}=layout;
  box(0,top-thickness/2,edge+depth/2,width,thickness,depth);
  box(0,seat-.023,.0325,.64,.046,.405,false)
 }else box(0,layout.height/2,layout.z,layout.width,layout.height,layout.depth)
}
export function session(data,entry,emit){
 const {actors,assets=[],props=[],mode='live'}=data;
 const world=new World({gravity:data.gravity??9.81});
 const dual=mode==='hand'||mode==='partner';
 if(dual&&actors.length!==2)throw Error('双人模式需要同场两名角色');
 const bodies=actors.map((spec,i)=>{
  const body=world.addModel(spec.model,{cloth:0,height:mode==='bar'?.65:0,
   x:mode==='hand'?(i?.43:-.43):0,z:mode==='hand'?(i?0:.32):mode==='partner'&&i?.535:0});
  if(mode==='live'&&!entry.route&&entry.wall===undefined)seed(body,spec);
  return body
 });
 if(mode==='partner')facingPair(...bodies);
 const link=mode==='hand'?new HandLink(...bodies):null;
 const library=new Map([['reach.vmd',gesture()]]);
 for(const [name,bytes] of assets)register(library,name,bytes);
 for(const {positions,indices} of props)world.addStaticMesh(positions,indices);
 const objects=[],p=bodies[0],obstacle=mode==='vault'?vaultLayout():null;
 const item=['small','large'].includes(mode)?sampleItem(world,p,mode==='large'):null;
 let environment;
 if(obstacle)boxes(world,obstacle,objects);
 if(mode==='desk')boxes(world,deskLayout(p),objects);
 if(entry.wall!==undefined||mode==='wall'){
  const z=entry.wall??11.8;
  environment=new Wall(world,p,z);objects.push([0,1.5,z+.025,6,3,.05])
 }else if(entry.route){
  environment=new Circuit(p,library,entry.route,new WebAssembly.Module(circuit));
  for(const b of environment.terrain.decks)objects.push([b.x,b.y-.05,b.z,b.w,.1,b.d])
 }else if(mode==='platform'){
  const sources=['run.fbx','jump.fbx','roll.fbx'].map(k=>assets.find(a=>a[0]===k)?.[1]);
  if(!sources.every(Boolean))throw Error('高台需要 run.fbx、jump.fbx、roll.fbx');
  environment=new Platform(world,p,new Scene(),library,new WebAssembly.Module(high),sources)
 }
 const runs=[],slots=bodies.map((body,i)=>{
  const handlers=new Map();
  const run=new Program(body,()=>{},event=>{
   if(event.name==='cue')emit(['log',String(event.value).slice(0,240)])
  },item,{environment:i?null:environment,handLink:link,motions:environment?.motions??library,
   obstacle,raised:mode==='bar'});
  if(Object.keys(run.api).some(k=>!__NERVE_METHODS__.includes(k)))throw Error('控制库接口清单需要重新生成');
  runs.push(run);
  return {run,handlers,body}
 });
 let driving=false,sceneKey='';
 function sync(input){
  if(mode!=='live'||entry.route||entry.wall!==undefined||!input)return;
  if(!driving&&input.pose)seed(p,input.pose);
  access(p).scene.probes=input.probes
 }
 sync(data.input);
 function update(){
  if(!driving)return;
  const bar=runs[0].physics.bar;
  const props=objects.slice();
  if(bar)props.push([(bar.left+bar.right)/2,bar.y,bar.z,bar.right-bar.left,2*bar.radius,2*bar.radius]);
  if(mode==='platform'&&environment?.terrain){
   const t=environment.track;
   environment.terrain.levels.forEach((h,i)=>props.push([0,h/2,t.first+(i+.5)*t.width,2*t.half,h,t.width]));
   const end=t.first+t.steps*t.width,h=environment.terrain.height;
   if(t.edge>end)props.push([0,h/2,(end+t.edge)/2,2*t.half,h,t.edge-end]);
  }
  const signature=JSON.stringify(props);
  const scene=signature===sceneKey?null:props;
  sceneKey=signature;
  emit(['frame',{poses:runs.map(r=>pose(r.physics.actor,r)),scene,
   item:item?[...item.position,mode==='large'?.13:.075]:null}])
 }
 return {slots,world,sync,
  get active(){return driving||runs.some(r=>r.control)},
  engage(){driving=true},
  finish(){
   if(environment instanceof Platform&&runs[0].animation.active)environment.ready(runs[0]);
   if(runs.some(r=>r.control))driving=true;
   update()
  },
  step(n,reading){
   if(!driving)return;
   if(Number.isFinite(reading?.gravity))world.gravity=reading.gravity;
   for(let i=0;i<n;i++)stepPrograms(world,runs,link);
   update()
  },
  dispose(){link?.dispose();for(const p of runs)p.dispose();world.dispose()}
 }
}
