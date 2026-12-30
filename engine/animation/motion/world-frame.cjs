'use strict';
// Main-thread sampling adapter for the 2.0 reactor. All pose fitting,
// torque limits, yielding and contact response stay in native code.
const {capture,record}=require('./live-strip.cjs');
const {forward,compose,sides}=require('./forward.cjs');
const {upperFrame}=require('./upper-frame.cjs');
const {landing}=require('./landing.cjs');
const {binding}=require('./pmx-motion.cjs');
const {wristReference}=require('./wrist.cjs');
const {mix,clamp}=require('./relations.cjs');
const identity=[[1,0,0],[0,1,0],[0,0,1]];
function bind(s){
 const {r,model}=s,id=q=>r.body.indexOf(q),rest=r.body.map(q=>q.r);
 const limbs=r.limits.map(l=>({ids:[l.a,l.b,l.c,l.d].map(id),isLeg:l.isLeg}));
 const lower=[...r.trunk.lower,r.trunk.waist].map(id);
 const layout={rest,lower,neck:id(r.trunk.upper[3]),top:id(r.top),
  hip:mix(s.g.legs[0].a.r,s.g.legs[1].a.r,.5),anchor:[0,0,0],
  scale:r.scale>.035&&r.scale<.22?r.scale:.09,meta:{limbs}};
 layout.pmx=binding(model.bones,layout,model.data);
 const order=[id(r.trunk.waist),layout.neck,layout.top,...limbs.flatMap(l=>l.ids)];
 const evaluate=forward(layout,model.bones);
 return {order,evaluate,layout}
}
function tracks(keys,full){
 let mask=full?64:0;
 for(const [i,side] of sides.entries()){
  const any=names=>names.some(k=>keys[side+k]);
  if(any(['肩','肩P','腕','ひじ','手首','腕捩','手捩']))mask|=1<<(2*i);
  if(any(['足','足D','ひざ','ひざD','足IK','足IK親','足首','足首D','つま先IK']))mask|=2<<(2*i)
 }
 if(full||['上半身','上半身2','上半身3','下半身','腰','センター','グルーブ','全ての親'].some(k=>keys[k]))mask|=16;
 if(keys['頭']||keys['首'])mask|=32;
 return mask
}
function sample(s,clip,dt){
 const advancing=clip.playing;
 const fresh=s.clip!==clip;
 const state=s.binding??=bind(s);
 const {layer}=clip;
 let jump=!fresh&&Math.abs(s.clock-clip.time)>1e-6;
 if(clip.playing&&clip.duration>0){
  clip.time+=dt;
  if(clip.time>=clip.duration){
   if(clip.loop){clip.time%=clip.duration;jump=!layer?.path?.compatible}
   else{clip.time=clip.duration;clip.playing=false}
  }
 }
 s.clip=clip;s.clock=clip.time;
 const keys=clip.sample(clip.time);
 let mask=tracks(keys,clip.fullBody);
 const face=compose(compose(identity,keys['首']),keys['頭']);
 const yaw=Math.atan2(face[2][0],face[2][2]);
 let fitted=null,blend=0;
 if(layer&&(layer.path||layer.reference)){
  layer.route=clamp(layer.route+(layer.enabled&&layer.path?dt:-dt)/.22);
  layer.blend=layer.route;
  blend=layer.route**2*(3-2*layer.route);
  if(blend)fitted=layer.sample(clip.time)
 }
 // A cache miss, failed planner or unchecked switch uses the same FK
 // reference as the lab, without involving the 1.x actor step.
 let pose;
 try{pose=state.evaluate(keys)}
 catch(e){
  if(!state.layout.pmx)throw e;
  state.layout.pmx=null;
  state.evaluate=forward(state.layout,s.model.bones);
  pose=state.evaluate(keys)
 }
 const raw=pose.points;
 const value=j=>blend===1?fitted[j]:blend?mix(raw[j],fitted[j],blend):raw[j];
 const hip=mix(value(state.order[7]),value(state.order[15]),.5);
 if(fresh)mask|=256;
 if(jump)mask|=128;
 // A centred, triangular window over the next two 30 Hz frames
 // anticipates one frame of motor lag. Filter marker positions together
 // to avoid independent velocity spikes around sharp IK corrections.
 const path=layer?.path;
 const lead=path&&clip.playing&&!fresh&&!jump&&blend?Math.min(1,blend*dt/.03+(s.lead||0)):0;
 s.lead=lead;
 const packet=[mask,clip.weight,yaw,...hip];
 if(lead){
  const from=Math.round(clip.time/path.dt),{points,stride,count}=path;
  const sum=s.averaged??=new Float64Array(stride);sum.fill(0);
  for(let j=0;j<9;j++){
   const start=Math.min(count-1,from+j)*stride,w=(5-Math.abs(j-4))/25;
   for(let k=0;k<stride;k++)sum[k]+=w*points[start+k]
  }
  const l=state.order[7]*3,r=state.order[15]*3;
  const shift=hip.map((x,k)=>x-.5*(sum[l+k]+sum[r+k]));
  for(const i of state.order){
   const x=value(i);
   for(let d=0;d<3;d++)packet.push(x[d]+blend*lead*clamp(sum[3*i+d]+shift[d]-x[d],-.09,.09))
  }
 }else for(const i of state.order)packet.push(...value(i));
 // Keep the reference vectors separate from the positional trajectory.
 // A hand can pronate through a large angle without moving any marker.
 packet[0]|=512;
 for(const [i,l] of s.g.arms.entries()){
  const ref=wristReference(l,i,state.layout,s.model.bones,keys,pose);
  packet.push(...ref.pole,...ref.side,ref.roll,...pose.limbs[2*i+1][2][1])
 }
 if(lead){
  const from=Math.round(clip.time/path.dt);
  landing(packet,path,state.order,s.g.legs,from,blend*lead);
  upperFrame(packet,path,state.order,from,blend*lead)
 }
 const digits=s.r.hands.digits.map(f=>s.r.hands.reference(f,keys,clip.weight));
 const live=advancing&&clip.monitor?capture(s,clip,value,hip,fresh||jump):null;
 return {packet,digits,live}
}
module.exports={sample,record};
