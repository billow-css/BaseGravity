import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';
import {bounded,rad} from '../control/sense.mjs';
export const vaultLayout=()=>({width:1.42,height:.82,depth:.44,z:6.45});
// Keep tiny differences in browser trigonometry out of the motor targets.
const runSin=x=>Math.round(Math.sin(x)*1e9)/1e9;
const runCos=x=>Math.round(Math.cos(x)*1e9)/1e9;
const channels=['x','y','z','yaw','roll','pitch'];
for(const side of ['left','right'])
 for(const joint of ['Side','Hip','Knee','Ankle','Bank','Arm','Elbow'])channels.push(side+joint);
channels.push('spine','lean','twist','leftSpread','rightSpread','nod','tilt','turn');
// Match the native slots. World-space palm targets follow the local DOFs.
for(const side of ['left','right'])
 for(const joint of ['Clavicle','Protract','Twist','Wrist','Deviation'])channels.push(side+joint);
channels.push('leftSwivel','rightSwivel');
export const joints=Object.freeze(channels.slice(0,40));
for(const side of ['left','right'])for(const axis of ['X','Y','Z'])channels.push(side+'Palm'+axis);
export function keyState(api){
 const a=new Float64Array(api.memory.buffer,api.r4State(),93);
 const pose={},speed={};
 channels.forEach((name,j)=>{
  if(j>=40)return;
  pose[name]=a[j]/(j<3?1:rad);
  speed[name]=a[j+40]/(j<3?1:rad)
 });
 return {pose,speed,force:a[80],moment:a[81],palmForce:a[82],support:[a[83],a[84]],
  height:a[85],back:a[86],arm:a[87],radius:a[88],shoulder:a[89],thigh:a[90],shin:a[91],both:a[92]}
}
// Positions in metres, angles in degrees. Hermite slopes are per second.
// A local extremum defaults to a zero tangent to keep support holds flat.
export function curve(name,keys,level,cap,local=false){
 const j=channels.indexOf(name);
 if(j<0||!Array.isArray(keys)||keys.length<2||keys.length>(local?128:64))throw RangeError('关键帧轨道 '+name);
 const linear=j<3||j>=40,unit=linear?1:rad;
 const rows=keys.map(([time,x,v],i)=>{
  bounded(time,0,local?120:5,'秒');
  if(i&&time-keys[i-1][0]<fixedDelta-1e-10)throw RangeError('关键帧时间须递增');
  bounded(x,-1000,1000,name);
  if(v!==undefined)bounded(v,-1500,1500,'速度');
  return {time,x:x*unit,v:v===undefined?null:v*unit}
 });
 for(let i=0;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],c=rows[i+1];
  if(b.v===null)b.v=a&&c&&(c.x-b.x)*(b.x-a.x)>0?(c.x-a.x)/(c.time-a.time):0
 }
 if(!['reference','assist','force'].includes(level))throw RangeError('关键帧驱动级别');
 if(level==='reference'&&(linear||j<6))throw RangeError('参考级仅支持关节');
 const strong=level==='force',max=j<3?3500:j>=40?950:j<6?950:460;
 const limit=level==='reference'?0:bounded(cap??max*(strong?1:.3),1,max,'驱动上限');
 const soft=(j<3?.0005:j>=40?.012:.002)*(strong?1:12);
 return {j,rows,limit,soft}
}
export function interpolate(a,b,t){
 const h=b.time-a.time,u=(t-a.time)/h,d=b.x-a.x;
 const c=3*d-h*(2*a.v+b.v),k=h*(a.v+b.v)-2*d;
 return [a.x+u*(h*a.v+u*(c+u*k)),a.v+u*(2*c+3*u*k)/h]
}
export class KeyClip{
 constructor({tracks,flight=false,fade=.09}){
  if(typeof flight!=='boolean')throw TypeError('flight 需要布尔值');
  this.age=0;this.flight=flight;this.fade=bounded(fade,.01,.5,'混合时长');
  this.curves=Object.entries(tracks).map(([name,{keys,level='assist',cap}])=>curve(name,keys,level,cap));
  if(!this.curves.length)throw RangeError('空关键帧');
  this.duration=Math.max(...this.curves.map(c=>c.rows.at(-1).time));
  if(this.flight&&!this.curves.some(c=>c.j===1&&c.limit&&c.rows[0].time===0&&
    this.duration-c.rows.at(-1).time<=this.fade))throw Error('腾空需指定高度轨道')
 }
 prepare(api){
  const t=this.age++*fixedDelta;
  if(t>=this.duration)return false;
  this.open=[0,0];
  api.r4Begin(+this.flight);
  for(const {j,rows,limit,soft} of this.curves){
   const start=rows[0].time,end=rows.at(-1).time;
   if(t<start||t>=end)continue;
   const span=Math.min(this.fade,(end-start)*.25);
   const u=Math.min(1,(t-start+fixedDelta)/span,(end-t)/span);
   const i=rows.findIndex(b=>b.time>t);
   const [x,v]=interpolate(rows[i-1],rows[i],t);
   const weight=u*u*(3-2*u);
   if(j>=40)this.open[Math.floor((j-40)/3)]=weight;
   api.r4Key(j,x,v,limit,soft,weight)
  }
  return true
 }
}

// A stride has two alternating contacts. The native swing can reach phase
// one before impact. Hold the end pose there until the loaded foot changes.
export function runTrack(rows){
 if(rows==null)return null;
 if(!Array.isArray(rows)||rows.length<3||rows.length>24)throw RangeError('跑姿需要 3–24 键');
 const limits=[[-35,85],[0,125],[-80,60],[0,135],[-5,30],[-20,20]];
 const keys=Array.from(rows,(row,i)=>{
  if(!Array.isArray(row)||row.length!==7)throw TypeError('跑姿键需要步相与六个角度');
  const phase=bounded(row[0],0,1,'跑姿步相');
  if((!i&&phase!==0)||(i&&phase-rows[i-1][0]<.02)||phase===1)throw RangeError('跑姿步相从零递增且小于一');
  return [phase,...limits.map(([a,b],j)=>rad*bounded(row[j+1],a,b,'跑姿角度'))]
 });
 if(keys.at(-1)[0]>.98)throw RangeError('跑姿末键太靠近下一周期');
 return keys
}
// Periodic Hermite slopes preserve velocity across intermediate keys,
// including the wrap. Tangents vanish at local extrema.
function strideSample(keys,t){
 let j=keys.findIndex(k=>k[0]>t);
 if(j<0)j=keys.length;
 const a=keys[j-1],b=keys[j%keys.length];
 const n=keys.length,p=keys[(j+n-2)%n],q=keys[(j+1)%n];
 const span=(x,y)=>y[0]-x[0]+(y[0]<x[0]?1:0);
 const h=span(a,b),u=(t-a[0])/h;
 const slope=(x,y,z,i)=>(y[i]-x[i])*(z[i]-y[i])>0?(z[i]-x[i])/(span(x,y)+span(y,z)):0;
 return a.slice(1).map((v,k)=>{
  const i=k+1,d=b[i]-v,m=slope(p,a,b,i)*h,l=slope(a,b,q,i)*h;
  return v+u*(m+u*(3*d-2*m-l+u*(m+l-2*d)))
 })
}
export class RunPose{
 constructor(){
  this.phase=null;this.weight=0;this.previous=new Map()
 }
 drive(api,keys,mix,brake,heading=0,cross=0,pace=2.2){
  // Phase is cyclic. Bound the shortest correction across early contacts
  // and keep the last sample while the native planner swaps feet.
  const cursor=api.r3Phase();
  if(cursor>=0){
   // Reserve the last 3% of a stride for extension at the support swap.
   const swing=cursor%2;
   const raw=(cursor>=2 ? .5 : 0)+(swing>=1 ? .5 : swing*.47);
   if(this.phase===null)this.phase=raw;
   const delta=raw-this.phase-Math.round(raw-this.phase);
   this.phase=(1+this.phase+Math.max(-.016,Math.min(.023,delta)))%1
  }
  const target=brake ? 0 : .16+.84*mix;
  this.weight+=Math.min(.055,Math.max(-.07,target-this.weight));
  if(!this.weight)return;
  api.r4Begin(0);
  const send=(id,x,gain,cap)=>{
   const last=this.previous.get(id)??x;
   const y=last+Math.max(-.18,Math.min(.18,.55*(x-last)));
   this.previous.set(id,y);
   api.r4Key(id,y,(y-last)/fixedDelta*.7,cap,.013,gain*this.weight)
  };
  const phase=this.phase??0;
  const state=new Float64Array(api.memory.buffer,api.r4State(),90);
  // Turn the forearm out slightly more for a large palm relative to
  // shoulder width. Size the clearance once on the resting skeleton.
  this.clearance??=Math.min(18,10+Math.round(3*state[88]/Math.max(.01,state[89])));
  // Same slots as keyState, with angles still in radians. Adjust the
  // foot placement for drift without applying world-space yaw torque.
  const yaw=state[3]-heading;
  const steer=Math.max(-.16,Math.min(.16,.50*runSin(yaw)+.022*state[43]+.32*cross));
  const forward=state[40]*runSin(heading)+state[42]*runCos(heading);
  this.speed=(this.speed??forward)*.94+.06*forward;
  const high=Math.max(0,Math.min(1,(state[1]-state[85]+.005)*28));
  const reach=Math.max(-.075,Math.min(.13,(this.speed-pace)*.11));
  const [hip,knee,arm,elbow,spine,twist]=strideSample(keys,phase);
  for(let side=0;side<2;side++){
   const j=7*side;
   const [h,k,a,e]=side?strideSample(keys,(phase+.5)%1):[hip,knee,arm,elbow];
   const leg=(phase+.5*side)%1;
   const swing=leg<.5;
   send(23+side,rad*19,.85,24);
   send(30+5*side,(side?-1:1)*rad*this.clearance,.78,14);
   // Keep clavicle travel small, let the elbow lead and centre the wrist.
   const shoulder=28+5*side;
   send(shoulder,0,.86,30);
   send(shoulder+1,a*.05,.90,30);
   send(shoulder+3,0,.9,6);
   send(shoulder+4,0,.9,6);
   // Reach down near touchdown only while the hips are high.
   // Leave the loaded ankle and knee compliant after contact.
   const down=high*Math.max(0,1-10*Math.abs(leg-.5));
   const ankle=swing ? -11-10*runSin(leg*2*Math.PI) : 8;
   send(j+9,rad*(ankle+(28-ankle)*down),swing ? .54 : .04+.78*down,48);
   const placement=reach*(swing?Math.max(0,leg*5-1.5):1);
   send(j+7,h+(side?1:-1)*steer+placement,swing ? .75 : .64,128);
   send(j+8,k-.14*down,swing ? .91 : .22+.32*down,78);
   send(j+11,a,.95,46);
   send(j+12,e,.95,26)
  }
  send(20,spine,.83,50);send(22,twist,.95,100);
  send(25,-spine*.58,.5,3)
 }
}
