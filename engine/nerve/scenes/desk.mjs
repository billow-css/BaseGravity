import {access} from "../../../dist/nerve/native/host.mjs";
import {arms,reference,ease,distance} from '../control/arms.mjs';
import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
const clamp=(v,max=1)=>Math.min(max,Math.max(-max,v));
// Use the same fitted landmarks as the R3 chair, even before the first tick.
export function deskLayout(body){
 const {r}=access(body),legs=r.limits.filter(l=>l.isLeg),hands=arms(r);
 const avg=(ls,fn)=>(fn(ls[0])+fn(ls[1]))*.5;
 const hip=avg(legs,l=>distance(l.b.r,l.c.r)+l.c.radius)-.014;
 const shoulder=avg(hands,l=>l.a.r[1])-avg(legs,l=>l.a.r[1]);
 const elbow=shoulder-avg(hands,l=>distance(l.a.r,l.b.r));
 const radius=avg(hands,l=>.85*l.d.radius);
 const fingers=r.hands.digits.filter(f=>f.hand===hands[0].d&&!f.thumb).map(f=>f.index);
 const order=[1,2,1,3,2,4,1,2].map(i=>fingers.includes(i)?i:fingers.at(-1));
 const edge=.246;
 const forearm=avg(hands,l=>distance(l.b.r,l.c.r));
 const palm=avg(hands,l=>distance(l.c.r,l.d.r));
 const workZ=edge+.5*forearm+palm;
 const top=hip+Math.max(.159,elbow-.066);
 return {hip,top,seat:hip-.105,radius,order,edge,workZ,depth:.55,width:1.17,thickness:.026}
}
export class Recital{
 constructor(p,duration,score){
  if(typeof score!=='function'||!(Number.isFinite(duration)&&duration>0))throw TypeError('需要时长和同步姿态函数');
  const {model,r}=access(p.body),layout=deskLayout(p.body);
  const pads=makePads(model,r.hands.digits);
  // A stylized glove can extend well past the palm collision sphere.
  const padDepth=Math.max(0,...pads.filter(p=>!p.f.thumb).map(p=>p.depth));
  const thumbDepth=Math.max(0,...pads.filter(p=>p.f.thumb).map(p=>p.depth));
  this.glove=padDepth>layout.radius;
  if(this.glove)layout.radius=Math.max(layout.radius,thumbDepth-.004);
  Object.assign(this,{layout,pads,p,duration,score,start:p.clock,label:'入座'})
 }
 resolveDigits(){
  for(const pad of this.pads)pad.solve(this.layout,this.p.physics.actor.r.hands.pose)
 }
 clear(){
  const ext=this.p.physics.actor.r.extensions;
  if(this.frame&&ext.anchorMotion===this.frame)delete ext.anchorMotion
 }
 stop(){
  this.clear();this.p.face?.clear();this.p.physics.api?.r3Seat(0,0,0,0,0);this.p.recital=null
 }
 prepare(){
  const {p}=this,{actor,api}=p.physics,{r}=actor;
  if(actor.drag||r.pose.fixed.size||r.extensions.anchorMotion||r.action.clip)return p.interrupt('手动接管');
  const t=(p.clock-this.start)*fixedDelta;
  if(t>=this.duration){this.stop();p.emit('complete');return}
  const {label,left,right,lean=0,nod=0,turn=0,roll=0,yaw=0}=this.score(t,this.layout,r.top.p.slice());
  if(![left,right].every(a=>Array.isArray(a)&&a.slice(0,5).length===5&&a.slice(0,5).every(Number.isFinite)&&
    (a.length===5||(a.length===6&&Array.isArray(a[5])&&a[5].length===5&&a[5].every(Number.isFinite))))||
    ![lean,nod,turn,roll,yaw].every(Number.isFinite))throw TypeError('坐姿参数无效');
  this.label=label;
  const weight=ease(t/.6)*ease((this.duration-t)/.65);
  api?.r3Seat(weight*clamp(lean,.42),weight*clamp(nod,.48),weight*clamp(turn,.5),
   weight*clamp(roll,.15),weight*clamp(yaw,.32));
  const hands=arms(r),goals=[left,right];
  const contact=goals.map(a=>ease((a[2]-.21)/.12)*ease((this.layout.top+this.layout.radius+.29-a[1])/.16));
  this.frame=reference(r,goals.map((a,i)=>[i,a.slice(0,3),{pitch:(this.glove?-0.2:-.06)-.09*a[4],weight:contact[i]}]),0,weight);
  // Wrist plane hints use the native partial-motion packet. Turn the
  // thumb inward on a flat surface, release roll on raised gestures.
  this.frame.packet[0]|=512;
  for(const i of [0,1]){
   this.frame.packet.push(0,0,0,0,0,0,(i?-1:1)*(this.glove?0.99:1.25)*contact[i],0,0,0)
  }
  r.hands.digits.forEach((f,k)=>{
   const a=goals[Number(f.hand===hands[1].d)];
   const pad=this.pads[k],touch=a[5];
   pad.control=weight*(touch?.[0]||0);
   pad.press=f.thumb?0:touch?.[f.index]||0;
   const bend=a[3]+(f.index===1?a[4]:0);
   if(this.frame.digits[k])this.frame.digits[k].bend=weight*clamp(bend)*(f.index===0?.55:1)
  });
  r.extensions.anchorMotion=this.frame
 }
}

// Dominant skin weights include glove thickness and authored terminal helpers.
// Each pad follows its phalanges, without scanning the model every tick.
function makePads({data},digits){
 const map=new Map();
 const pads=digits.map(f=>{
  const pad=new Pad(f);
  for(const part of f.parts){
   const points=[];
   pad.groups.push({part,points});
   for(const id of [part.id,...(part.followers||[])])map.set(id,{part,points,pad})
  }
  return pad
 });
 for(let k=0;k<data.length;k+=16)for(let j=k+8;j<k+12;j++){
  if(data[j+4]<=.5)continue;
  const entry=map.get(data[j]);
  if(!entry)continue;
  const {part,points,pad}=entry;
  let depth=0;
  for(let i=0;i<3;i++){
   points.push(data[k+i]-part.a[i]);
   depth+=(data[k+i]-pad.f.hand.r[i])*pad.f.palm[i]
  }
  pad.depth=Math.max(pad.depth,depth)
 }
 return pads
}
class Pad{
 constructor(f){
  this.f=f;this.groups=[];this.depth=0
 }
 gap(top){
  let low=Infinity;
  for(const {part,points} of this.groups){
   const r=part.rot,x=r[0][1],y=r[1][1],z=r[2][1];
   for(let j=0;j<points.length;j+=3)
    low=Math.min(low,part.p[1]+x*points[j]+y*points[j+1]+z*points[j+2])
  }
  return (Number.isFinite(low)?low:this.f.parts.at(-1).q[1]-.008)-top
 }
 solve({top,edge,width,depth},pose){
  const {f,control,press}=this;
  const tip=f.parts.at(-1).q;
  this.clearance=this.gap(top);
  if(Math.abs(tip[0])>width/2||tip[2]<edge||tip[2]>edge+depth||f.play)return;
  if(this.clearance>=0&&control<.001)return;
  const raised=f.thumb?.009:.019+.002*f.index;
  const target=Math.max(.001,this.clearance*(1-control)+raised*(control-press));
  const start=f.curl;
  let gap=this.clearance;
  // Follow the first closing branch. Beyond it a closed fist curls back up.
  for(let i=0;i<5&&Math.abs(gap-target)>.00045;i++){
   const delta=Math.max(-.14,Math.min(.11,(gap-target)/Math.max(.055,f.length*1.08)));
   const prev=f.curl;
   const curl=Math.max(-.2,Math.min(.54,f.curl+delta));
   if(curl===f.curl)break;
   f.curl=curl;pose(f);
   const next=this.gap(top);
   if(delta>0&&next>=gap){f.curl=prev;pose(f);break}
   gap=next
  }
  if(f.curl!==start)f.v=0;
  this.clearance=this.gap(top)
 }
}
