// The lab supplies terrain, sensors and a registered composite take.
// It owns neither the controller nor a second script interpreter.
import {route} from '../../animation/tracking/route.mjs';
import {runLoop} from '../../animation/tracking/running.mjs';
import {liveTerrain} from '../../animation/tracking/terrain.mjs';
import {stairs,stage} from '../../animation/tracking/course-view.mjs';
import high from '../../animation/tracking/high.json' with {type:'json'};
import {fbxSource} from '../composition/fbx.mjs';
import * as T from 'three';

const names=['run.fbx','jump.fbx','roll.fbx'];
const files=new Map();
let solver;
async function read(path){
 const response=await fetch('./'+path);
 if(!response.ok)throw Error('未找到 '+path);
 return new Uint8Array(await response.arrayBuffer())
}
export function register(library,name,bytes){
 if(!/\.(vmd|fbx)$/i.test(name))throw Error('请选择 FBX 或 VMD 动作');
 library.set(name,/\.fbx$/i.test(name)?fbxSource(bytes,{running:name==='run.fbx'}):bytes)
}
export async function prepare(library,course){
 await Promise.all(names.map(async name=>{
  if(files.has(name))return;
  try{
   const data=await read(name);
   if(!library.has(name))register(library,name,data);
   files.set(name,data)
  }catch(error){if(course)throw error}
 }));
 if(course)solver??=await WebAssembly.compile(await read('course.wasm'))
}

export class Platform {
 constructor(world,body,scene,library,module=solver,sources=names.map(k=>files.get(k))){
  this.world=world;this.body=body;this.module=module;
  this.terrain=liveTerrain(high);this.track=this.terrain.track;
  this.group=new T.Group();scene.add(this.group);
  this.update=stairs(this.group,this.terrain);this.update();
  this.api=Object.freeze({setRise:cm=>this.change(cm)});
  this.motions=new Map(library);
  const paths=new WeakMap(),terrain=this.terrain,track=this.track;
  this.preset={
   duration:track.end/30,fullBody:true,
   sample(sec,ctx){
    if(!paths.has(ctx))paths.set(ctx,route({...ctx,binding:ctx.state.binding},sources,terrain));
    return paths.get(ctx).read(sec)
   },
   drive(clip,ctx){
    let lead;
    return (s,c,dt,reader)=>{
     lead??=runLoop({...clip},s.r.scale,5,true,track);
     return lead.drive(s,c,dt,reader)
    }
   }
  };
  this.motions.set('high-platform',this.preset)
 }
 install(p){
  this.program=p;p.physics.module=this.module;
  this.time=0;this.origin=this.body.position;
 }
 bind(api){this.terrain.bind(api)}
 ready(p){
  const active=p.animation.active;
  if(active?.handle.name==='high-platform'){
   // Settle the initial pose while the playback clock is held at zero.
   const {r}=p.physics.actor;
   r.action.clip=null;this.world.step(140);
   this.origin=r.origin().slice();
   const clip=active.clip;
   clip.anchor.splice(0,3,...this.origin);clip.playing=false;
   r.action.clip=clip;this.world.step(160);clip.playing=true;
   this.course=active;
   this.label(stage(this))
  }
 }
 change(cm){
  const p=this.program;
  if(!Number.isInteger(cm)||cm<8||cm>14)return p.emit('请发送 8 至 14');
  if(!this.terrain.setRise(cm))return p.emit('已通过楼梯，请重新装载');
  this.update();p.emit('前方阶高',cm+' cm')
 }
 label(name){
  const p=this.program;
  if(p.cue!==name){p.cue=name;p.emit(name)}
 }
 after(p){
  if(this.done)return;
  this.time=p.clock/120;
  this.terrain.guard(this.body);
  const t=this.track,body=this.body,z=body.position[2];
  if(!this.edge&&z>=t.edge-1.10&&Math.abs(body.position[0])<t.half){
   this.edge=true;p.emit('edge',t.edge-z)
  }
  if(!this.landed&&this.edge&&z>t.edge&&[14,20].some(i=>body.joints[i].position[1]<.04)){
   this.landed=true;p.emit('land',z)
  }
  if(!this.course)return;
  if(p.animation.active&&p.animation.active!==this.course){
   this.course=null;p.cue=null;return
  }
  const f=this.course.clip.time*30;
  if(p.animation.active===this.course&&!this.roll&&f>=t.roll-1e-7){
   this.roll=true;p.emit('roll',t.roll)
  }
  if(!this.cut&&!p.control){
   this.cut={time:this.time,z};p.cue='被动滑行';
   p.emit('主动已卸载',this.time.toFixed(3)+' s · Soma 1.x')
  }
  if(!this.cut&&p.animation.active!==this.course&&this.course.clip.playing){
   this.course=null;p.cue=null;return
  }
  if(!this.cut)this.label(stage(this));
  if(this.cut?this.time>=t.end/30:!this.course.clip.playing){
   this.done=true;p.cue=this.cut?'被动模拟':'路线完成';
   p.emit('演示结束',this.cut?'卸载后前移 '+(z-this.cut.z).toFixed(2)+' m':'续跑完成')
  }
 }
 get state(){
  return {platform:this.terrain.height,elapsed:this.time,cut:this.cut,
   levels:this.terrain.levels.slice(),z:this.body.position[2]-this.origin[2]}
 }
 dispose(){
  this.group.removeFromParent();
  this.group.traverse(obj=>{obj.geometry?.dispose();obj.material?.dispose()})
 }
}

export {Circuit} from './circuit.mjs';
export {drawCircuit} from './circuit-view.mjs';
let circuit;
export async function courseSolver(){
 return circuit??=await WebAssembly.compile(await read('circuit.wasm'))
}
export {gesture} from '../../animation/tracking/gesture.mjs';
