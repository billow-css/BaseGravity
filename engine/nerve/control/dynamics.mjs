import {access} from '../../../dist/nerve/native/host.mjs';
import {reactor} from '../../../dist/nerve/reactor.mjs';
import {bounded} from './sense.mjs';

const defaults={assistNm:600,assistW:10000,motorW:1380,friction:.55,restitution:0};
function hand(side){
 if(!['left','right'].includes(side))throw RangeError('需要 left 或 right');
 return side==='left'?0:1
}
export class Dynamics {
 constructor(program){
  this.program=program;this.actor=access(program.body);
  this.module=reactor;this.settings={...defaults};this.stagger=true;
 }
 install(){
  this.actor.r.extensions.lab=this
 }
 bind(api){
  if(this.program.environment?.bind)this.program.environment.bind(api);
  if(api.r3Read){this.api=api;this.limits(this.settings)}
 }
 detach(){
  if(this.actor.r.extensions.lab===this)delete this.actor.r.extensions.lab;
  this.api=null
 }
 limits(options){
  for(const k of Object.keys(options))if(!Object.hasOwn(defaults,k))throw Error('未知动力学参数 '+k);
  const next={...this.settings,...options};
  const values=Object.keys(defaults).map((k,i)=>bounded(next[k],0,[600,10000,4800,2,1][i],k));
  this.api?.r3Limits(...values);this.api?.r6Surface?.(next.restitution);this.settings=next;return true
 }
 get live(){
  return this.api&&this.actor.native?.using(this.actor.r)&&this.actor.r.drive.enabled
 }
 read(){
  if(!this.live)return null;
  const api=this.api,a=new Float64Array(api.memory.buffer,api.r3Read(),47);
  const vector=i=>[a[i],a[i+1],a[i+2]];
  const ptr=api.r6Support?.();
  const s=ptr&&new Float64Array(api.memory.buffer,ptr,13);
  const recoil=s?{feet:[Array.from(s.subarray(0,3)),Array.from(s.subarray(3,6))],
   velocity:Array.from(s.subarray(6,9)),swing:s[9],last:s[10],margin:s[11],demand:s[12]}:null;
  const grip=i=>({held:!!a[i],broken:!!a[i+1],gap:a[i+2],force:vector(i+3),palm:vector(i+6)});
  return {recoil,mass:a[0],motorNm:a[1],motorW:a[2],motorJ:a[3],assistNm:a[4],assistW:a[5],assistJ:a[6],
   normalN:a[7],frictionN:a[8],floorN:a[9],center:vector(10),left:grip(13),right:grip(22),
   feetN:[a[31],a[32]],spine:vector(33),armContactN:a[36],shoulderNm:a[37],
   phase:a[38],clearance:[a[39],a[40]],pelvisYaw:a[41],chestYaw:a[42],
   slipSpeed:a[44]>0?a[43]/a[44]:0,footImpulse:a[44],armFloorN:[a[45],a[46]]}
 }
 contact(){
  if(!this.live||!this.api.r6Impact)return;
  const ptr=this.api.r6Impact();
  const impulse=Array.from(new Float64Array(this.api.memory.buffer,ptr,3));
  if(Math.hypot(...impulse)>.001)this.program.emit('contact',impulse)
 }
 get occupied(){
  if(!this.live||!this.touching)return false;
  const s=this.read();
  return this.touching=s.left.held||s.right.held
 }
 hold(side,bar,{capacity=1100,squeeze=160,friction=.7}={}){
  const p=this.program;
  if(!this.live||p.clip||p.recital||p.gait||p.operation||p.tasks.busy||this.actor.drag||this.actor.r.pose.fixed.size||p.mode==='waking')return false;
  const {left,right,y,z,radius}=bar;
  for(const n of [left,right,y,z])bounded(n,-1000,1000,'横杠坐标');
  if(left>=right)throw RangeError('横杠长度须为正');
  const ok=!!this.api.r3Bar(hand(side),left,right,y,z,bounded(radius,.005,.09,'半径'),
   bounded(capacity,1,3000,'握持上限'),bounded(squeeze,0,1000,'握紧力'),bounded(friction,0,2,'摩擦系数'));
  if(ok){this.touching=true;this.bar={left,right,y,z,radius}}
  return ok
 }
 release(side){
  if(!this.live)return false;
  const s=this.read();
  let changed=false;
  for(const i of side===undefined?[0,1]:[hand(side)]){
   if((i?s.right:s.left).held){this.api.r3Bar(i,0,0,0,0,0,0,0,0);changed=true}
  }
  return changed
 }
}
