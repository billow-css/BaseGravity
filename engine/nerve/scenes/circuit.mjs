import {access} from '../../../dist/nerve/native/host.mjs';
import {handVertices} from '../../animation/tracking/surface.mjs';
import {mixPose} from '../composition/motion.mjs';
import {runLoop} from '../../animation/tracking/running.mjs';
import {guide} from './circuit-drive.mjs';

const catalog={vault:['跳马过障',144],jump:['飞跃断沟',144],zigzag:['V 形跳台',240],
 ladder:['云梯换手',240],bar:['单杠过沟',168],roll:['前滚翻',144]};
const unit=a=>Math.max(0,Math.min(1,a));
const smooth=t=>unit(t)**2*(3-2*unit(t));
const speed=.0825;
export function distance(type,k){
 const span=type==='ladder'?58:type==='bar'?12:0;
 const pace=type==='ladder'?.035:.052;
 const roll=type==='roll'?.052:0;
 return speed*k-(speed-pace)*Math.max(-span,Math.min(span,k))+roll*Math.max(-17,Math.min(17,k))
}
export function plan(order){
 if(!Array.isArray(order)||!order.length||order.length>16)throw Error('请编排 1–16 段动作');
 const stages=[],decks=[],rails=[];
 let z=0,frame=0,last=-5;
 function deck(x,a,b,w,y,type){decks.push({x,z:(a+b)/2,w,d:b-a,y,type})}
 for(const [index,type] of order.entries()){
  if(!Object.hasOwn(catalog,type))throw Error('未知动作 '+type);
  const [title,frames]=catalog[type],mid=frames/2,half=distance(type,mid);
  const center=z+half,name=type+'-'+(index+1);
  const s={index,type,name,title,frames,frame,mid,z,center,rails:[],pads:[]};
  const gap={jump:.72,bar:1.05,ladder:2.24,zigzag:4.9}[type];
  if(gap){
   deck(0,last,center-gap,3.4,0,'lane');last=center+gap;s.gap=gap
  }
  if(type==='vault'){
   s.top=.92;
   deck(0,center-.29,center+.29,1.52,s.top,'vault')
  }
  if(type==='zigzag'){
   for(let i=0;i<6;i++){
    const x=(i%2?-1:1)*.62,c=center+(i-2.5)*1.5;
    deck(x,c-.59,c+.59,1.12,0,'pad');s.pads.push({x,z:c})
   }
  }
  if(type==='ladder'||type==='bar'){
   const ladder=type==='ladder';
   for(let i=0;i<(ladder?7:1);i++){
    const bar={i,z:center+(ladder?.286+(i-3)*.49:.24),y:ladder?2.07:2.065,radius:.041};
    rails.push(bar);s.rails.push(bar)
   }
  }
  stages.push(s);z+=half*2;frame+=frames
 }
 deck(0,last,z+7,3.4,0,'lane');
 // Tops take precedence over the lane underneath a vault.
 decks.sort((a,b)=>a.y-b.y);
 function floor(z,x=0){
  for(let i=decks.length-1;i>=0;i--){
   const b=decks[i];
   if(Math.abs(z-b.z)<=b.d/2&&Math.abs(x-b.x)<=b.w/2)return b.y
  }
  return -1.65
 }
 return {stages,decks,rails,frames:frame,length:z,floor}
}

function take(s,library){
 const run=library.get('run.fbx'),jump=library.get('jump.fbx'),roll=library.get('roll.fbx');
 if(!run||!jump||!roll)throw Error('跑酷需要前跑、跳跃和翻滚原始 FBX');
 return {
  fullBody:true,duration:s.frames/30,
  sample(sec,ctx){
   const f=sec*30,k=f-s.mid;
   // Time-warp the support beat to each separate landing island.
   let phase=f;
   if(s.type==='zigzag'){
    const beat=(k+45.45)/18.18;
    const w=smooth((70-Math.abs(k))/18);
    phase=f-(k>0?24:0);phase+=(78+12*beat-phase)*w
   }
   let keys=run.sample((phase%24+24)%24/30,ctx);
   if(s.type==='jump'||s.type==='bar'||s.type==='ladder'||s.type==='vault'){
    const span={ladder:64,bar:18,jump:0,vault:0}[s.type];
    const a=k<-span?k+span:k>span?k-span:0;
    const w=smooth((22-Math.abs(a))/7);
    if(w)keys=mixPose(keys,jump.sample(unit((a+21)/42)*jump.duration,ctx),w)
   }
   if(s.type==='roll'&&Math.abs(k)<21){
    keys=mixPose(keys,roll.sample(unit((k+19)/38)*roll.duration,ctx),smooth((21-Math.abs(k))/6))
   }
   const center=keys.センター,v=center.v.slice();
   v[2]=(s.center-s.z+distance(s.type,k))/ctx.state.binding.layout.scale;
   return {...keys,センター:{...center,v}}
  },
  drive(clip,ctx){
   let drive;
   return (state,c,dt,reader)=>{
    drive??=runLoop({...clip},state.r.scale,5,false,null);
    const k=c.time*30-s.mid;
    const span={vault:24,bar:39,ladder:81,roll:21,jump:21,zigzag:0}[s.type];
    const weight=smooth((Math.abs(k)-span)/6);
    drive.lead=5*weight;drive.armLead=4*weight;drive.rootLead=3.75*weight;
    drive.upLead=10*weight;drive.lift=.030*weight;
    const frame=drive.drive(state,c,dt,reader);
    guide(frame,state,s,c.time*30-s.mid);
    return frame
   }
  }
 }
}

export class Circuit {
 constructor(body,library,order,module){
  this.body=body;this.module=module;this.terrain=plan(order);
  this.gloves=handVertices(body,access(body).model);
  this.mesh=body.writePositions();
  this.motions=new Map(library);
  this.api=Object.freeze({stages:Object.freeze(this.terrain.stages.map(s=>Object.freeze({name:s.name,title:s.title})))});
  for(const s of this.terrain.stages)this.motions.set(s.name,take(s,library));
  this.time=0;this.stage=this.terrain.stages[0];this.grips=[null,null];
  this.results=this.terrain.stages.map(()=>({hands:[0,0],bars:new Set(),pads:new Set(),feet:0,minY:10}));
 }
 install(p){p.physics.module=this.module}
 bind(api){
  this.native=api;
  for(const b of this.terrain.decks)if(!api.deck(b.x,b.z,b.w,b.d,b.y))throw Error('赛道容量不足')
 }
 ready(p){this.p=p}
 after(p){
  if(this.done)return;
  this.time=p.clock/120;
  if(!p.control||!p.animation.active){this.done=true;this.release();return}
  const s=this.stage=this.terrain.stages.find(s=>s.name===p.animation.active.handle.name);
  if(!s)return;
  const k=p.animation.active.clip.time*30-s.mid,d=p.physics.read(),r=this.results[s.index];
  r.minY=Math.min(r.minY,this.body.position[1]);
  if(d.left.held||d.right.held)this.body.writePositions(this.mesh);
  for(const i of [0,1]){
   const hand=i?d.right:d.left;
   if(s.type==='vault'&&Math.abs(k)<14)r.hands[i]=Math.max(r.hands[i],d.armFloorN[i]);
   if(hand.held&&this.grips[i]){
    this.align(i,this.grips[i]);
    const n=hand.force[1];r.hands[i]=Math.max(r.hands[i],n);
    if(n>20)r.bars.add(this.grips[i].i)
   }
   const bar=s.rails.find(b=>s.type==='bar'?k>-6&&k<12:
    b.i%2===i&&k>=(b.i-3)*14-8&&k<=(b.i-3)*14+8);
   if(this.grips[i]&&this.grips[i]!==bar){
    this.native.catchRail(i,0,0,0);this.grips[i]=null
   }
   if(bar&&!this.grips[i]&&this.native.catchRail(i,bar.y,bar.z,bar.radius)){
    this.grips[i]=bar;p.emit('抓杠',(i?'右':'左')+'手 · '+(bar.i+1))
   }
   if(d.feetN[i]>5){
    r.feet++;
    if(s.pads.length){
     const [x,,z]=this.body.joints[i?20:14].position;
     const j=s.pads.findIndex(p=>Math.abs(z-p.z)<.7&&Math.abs(x-p.x)<.64);
     if(j>=0)r.pads.add(j)
    }
   }
  }
 }
 align(i,bar){
  let d2=Infinity,dy=0,dz=0;
  for(const j of this.gloves[i]){
   const y=bar.y-this.mesh[j+1],z=bar.z-this.mesh[j+2],sq=y*y+z*z;
   if(sq<d2){dy=y;dz=z;d2=sq}
  }
  const radius=Math.sqrt(d2);
  if(radius<.001||radius>.18)return;
  const ratio=(radius-bar.radius+.003)/radius;
  this.native.trimRail(i,bar.y,bar.z,dy*ratio,dz*ratio)
 }
 release(){for(let i=0;i<2;i++)this.native?.catchRail(i,0,0,0)}
 get state(){
  const s=this.stage,r=this.results[s.index];
  return {course:true,index:s.index+1,count:this.results.length,z:this.body.position[2],
   elapsed:this.time,duration:this.terrain.frames/30,meters:this.terrain.length,
   hands:r.hands,bars:r.bars.size,pads:r.pads.size,type:s.type}
 }
 dispose(){this.visual?.dispose()}
}
