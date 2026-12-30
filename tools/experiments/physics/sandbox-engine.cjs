'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {load,rig,check}=require('./assets.cjs');
const {rigLimits}=require('../../../engine/physics/world/world-map.js')(require('./assets.cjs'));
const {network,skin}=require('./body3.cjs');
const {fit,chainInput,frame}=require('./support.cjs');
const {setup}=require('./assembly.cjs');
const panel=require('./garment-map.cjs');

const loadSize=17,plannerSize=23+16*3+13*2+1+loadSize;

async function asset(file){
 const loaded=await load(file),ext=file?loaded.ext:'demo';
 const m=file?loaded.model:require('./mannequin.cjs')(loaded.model);
 const r=rig(m),g=network(r);
 const shape=fit(r,g),tail=chainInput(r,g),patch=panel(m,r);
 // Reuse 1.x rig metadata, in solver side order, without running a second step.
 const limits=rigLimits(r,g);
 const mats=m.mats.map(({start,size,color,hidden})=>({start,size,color:Array.from(color),hidden:!!hidden}));
 const meta={plannerSize,loadSize,fallTrial:true,idleMuscle:true,ext,nv:m.nv,count:m.bones.length,mats,tail:!!tail.length,patch:!!patch,height:r.height,mobile:true,follow:true,yieldLegs:true,rapidReach:true,pursuit:true,gripGuard:true,reversal:true,adaptive:true,envelopes:true};
 const geometry=Buffer.concat([Buffer.from(m.data.buffer,m.data.byteOffset,m.data.byteLength),
  Buffer.from(Uint32Array.from(m.faces).buffer)]);
 const handles=tail.length?16:15,offset=13+3*handles;
 function pose(line,live=false,planner=false){
  const a=line.split(' ').map(Number);
  const state=live?a.splice(-8-(planner?plannerSize:0)):[];
  const size=offset+69+3*tail.length;
  check((a.length===size||a.length===size+15||a.length===size+27)&&a.every(Number.isFinite),'Invalid solver state');
  const basis=a.length===size?null:Array.from({length:(a.length-size)/3},(_,i)=>a.slice(size+3*i,size+3*i+3));
  const points=Array.from({length:23+tail.length},(_,i)=>a.slice(offset+3*i,offset+3*i+3));
  const nodes=frame(r,g,points);
  if(tail.length)nodes.splice(r.body.length,tail.length,...points.slice(23));
  const matrices=skin(r,g,[nodes],basis).matrices[0];
  const packet=new Float32Array(offset+matrices.length+state.length);
  packet.set(a.slice(0,offset));packet.set(matrices,offset);packet.set(state,offset+matrices.length);
  check(packet.every(Number.isFinite),'Non-finite pose');
  return Buffer.from(packet.buffer);
 }
 return {meta,geometry,handles,pose,input:setup(shape,tail,patch)+' '+limits.join(' ')};
}

function engine(bin,model){
 const child=spawn(bin,[],{stdio:['pipe','pipe','inherit']});
 let pending,closed=false,started=false,live=false,planning=false;
 const lines=createInterface({input:child.stdout});
 function close(){
  if(closed)return;
  closed=true;child.kill();
  if(pending)pending.reject(Error('Solver stopped'));
 }
 child.once('error',close);child.once('exit',close);child.stdin.on('error',close);
 lines.on('line',line=>{
  const p=pending;pending=null;
  if(!p)return close();
  try{p.resolve(model.pose(line,live,planning))}catch(e){p.reject(e);close()}
 });
 child.stdin.write(model.input+'\n');
 async function advance({mode,steps,id,target,gain,drive,press,mobile=true,follow=true,adaptive=false,posture=null,direct=false,brace=true,responsive=direct,predictive=false,planner=0,inspect=false,fall=0,muscle=100,transferAssist=false}){
  check(!closed&&!pending,'Session unavailable');
  check((started&&mode===null)||['idle','sit','kneel'].includes(mode),'Invalid mode');
  check(Number.isInteger(steps)&&steps>=0&&steps<=24&&Number.isInteger(id)&&id>=-1&&id<model.handles,
   'Invalid input');
  check(Array.isArray(target)&&target.length===3&&target.every(x=>Number.isFinite(x)&&Math.abs(x)<1000)&&
   Number.isFinite(gain)&&gain>=.25&&gain<=3&&typeof drive==='boolean'&&typeof press==='boolean','Invalid force');
  check(typeof mobile==='boolean'&&typeof follow==='boolean','Invalid rig');
  check(typeof adaptive==='boolean'&&typeof direct==='boolean'&&typeof brace==='boolean'&&typeof responsive==='boolean'&&typeof predictive==='boolean','Invalid controller');
  const enabled=mode?mobile&&follow&&adaptive:live;
  const pose=[null,'idle','sit','kneel'].indexOf(posture)-1;
  check(pose>=-1&&(enabled||posture===null),'Invalid posture');
  check(Number.isInteger(muscle)&&muscle>=15&&muscle<=100,'Invalid idle strength');
  check(Number.isInteger(fall)&&fall>=0&&fall<=4&&
    (!fall||(steps>0&&id===-1&&(mode?planner:planning)===2)),'Invalid fall test');
  check(typeof inspect==='boolean'&&[0,1,2].includes(planner)&&typeof transferAssist==='boolean','Invalid support plan');
  if(mode){
   check(!planner||enabled&&predictive&&direct&&responsive,'Planner requires predictive gait');
   planning=planner;
  }
  live=enabled;
  const prefix=planner===2?'coop':planner===1?'peek':predictive?'plan':'test';
  check(!predictive||direct&&responsive,'Prediction requires physical grip');
  const controller=direct||responsive||!brace?`${prefix}:${mode} ${+direct} ${+brace} ${+responsive}${planner===2?" "+(+transferAssist):""}`:'live:'+mode;
  const reset=mode?(started?'-1 ':'')+(live?controller:mobile?(follow?'lead:':'flex:')+mode:mode)+' ':'';
  started=true;
  const timer=setTimeout(close,5000);
  try{
   return await new Promise((resolve,reject)=>{
    pending={resolve,reject};
    child.stdin.write(reset+[steps,id,...target,gain,+drive,+press,...(live?[pose,muscle]:[]),...(planning?[+inspect+2*fall]:[])].join(' ')+'\n');
   });
  }finally{clearTimeout(timer)}
 }
 return {advance,close};
}
module.exports={asset,engine,plannerSize};
