"use strict";
// Nerve JS local tracks. Keep the 34 joint slots in native order.
const nerveMotion=(()=>{
// Only bilateral lids, brows and mouth. Never auto-select iris or gaze morphs.
// Each candidate must be complete. The host rejects non-head and oversized keys.
const channels={
 blink:['blink','闭眼','まばたき',['eyeblinkleft','eyeblinkright'],['左眨眼','右眨眼']],
 squint:[['eyesquintleft','eyesquintright'],'じと目'],
 wide:[['eyewideleft','eyewideright'],'びっくり'],
 angry:[['browdownleft','browdownright'],'angry','生气','怒り'],
 worry:['browinnerup','困る'],
 jaw:['jawopen','vowela','あ','aa','a','W张嘴'],
 round:['mouthfunnel','vowelo','お','oh'],
 press:[['mouthpressleft','mouthpressright']],
 frown:[['mouthfrownleft','mouthfrownright'],'mouthfrown','口角下げ'],
 smile:[['mouthsmileleft','mouthsmileright'],'mouthsmile','微笑','W']
};
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[ ._-]/g,'');
const keys=Object.keys(channels);

const cacheBySurface=new WeakMap();
function shapesFor({model,r}){
  if(cacheBySurface.has(r.surface))return cacheBySurface.get(r.surface);
  const table=new Map(),cache=new Map();
  for(const [key,rows] of model.presets||[])table.set(norm(key),rows);
  for(const e of model.expressionCatalog||[])if(e.primary&&e.slot&&e.key)
   table.set(norm(e.slot),model.presets.get(e.key));
  const lookup=key=>{
   const rows=table.get(norm(key));
   if(!rows)return null;
   if(!cache.has(rows))cache.set(rows,r.surface.nerveMorph?.(rows));
   return cache.get(rows)
  };
  const shapesByKey=new Map();
  for(const key of keys)for(const candidate of channels[key]){
   const shapes=[candidate].flat().map(lookup);
   if(shapes.every(Boolean)){
    shapesByKey.set(key,[...new Set(shapes)]);break
   }
  }
  if(r.surface)cacheBySurface.set(r.surface,shapesByKey);
  return shapesByKey
}
class Face{
 constructor(a){
  this.shapes=shapesFor(a);
  this.weights=Object.fromEntries(keys.map(k=>[k,0]));
  this.target={};this.active=false
 }
 set(values={},seconds=.12){
  if(!values||typeof values!=='object'||Array.isArray(values)||
    !Number.isFinite(seconds)||seconds<0||seconds>10)throw TypeError('表情需要通道权重与过渡秒数');
  for(const [key,x] of Object.entries(values)){
   if(!Object.hasOwn(channels,key)||!Number.isFinite(x)||x<0||x>1)throw RangeError('表情通道或权重无效 '+key)
  }
  const fallback={squint:'blink',round:'jaw'};
  this.target=Object.fromEntries(Object.entries(values).filter(([k])=>
   this.shapes.has(k)||this.shapes.has(fallback[k])));
  this.gain=seconds===0?1:-Math.expm1(-3*(1/120)/seconds);
  this.active=Object.values(this.target).some(Boolean)||Object.values(this.weights).some(Boolean)
 }
 step(){
  if(!this.active)return;
  const w=this.weights;
  this.active=false;
  for(const key of keys){
   const target=this.target[key]||0;
   const gain=key==='blink'?Math.max(this.gain,.46):this.gain;
   w[key]+=(target-w[key])*gain;
   if(Math.abs(w[key]-target)<.0001)w[key]=target;
   if(w[key])this.active=true
  }
 }
 draw(){
  if(!this.active)return;
  const w=this.weights;
  const blink=Math.max(w.blink,this.shapes.has('squint')?0:.4*w.squint);
  const jaw=Math.max(w.jaw,this.shapes.has('round')?0:.55*w.round);
  const mix={...w,blink,jaw,squint:w.squint*(1-blink),wide:w.wide*(1-blink)*(1-w.squint),
   angry:w.angry*(1-w.worry),press:w.press*(1-jaw),smile:w.smile*(1-w.frown)};
  for(const [key,shapes] of this.shapes)if(mix[key]>.0001)
   for(const shape of shapes)shape.draw(mix[key])
 }
 clear(){
  this.target={};this.active=false;
  for(const key of keys)this.weights[key]=0
 }
}

const sides=['left','right'],both=names=>sides.flatMap(s=>names.split(' ').map(n=>s+n));
const axes=[...both('Side Hip Knee Ankle Bank Arm Elbow'),'spine','lean','twist',
 'leftSpread','rightSpread','nod','tilt','turn',...both('Clavicle Protract Twist Wrist Deviation'),
 'leftSwivel','rightSwivel',...both('Thumb Index Middle Ring Pinky Curl')];
function number(x,min,max,name){
 if(!Number.isFinite(x)||x<min||x>max)throw RangeError(name+' 超出范围 '+min+' … '+max);
 return x
}
function curve(name,rows){
 const j=axes.indexOf(name),digit=j>=34;
 if(j<0||!Array.isArray(rows)||rows.length<2||rows.length>128)throw Error('检查轨道 '+name+' 和关键帧数量');
 const points=rows.map((key,i)=>{
  if(!Array.isArray(key)||key.length<2||key.length>3)throw Error('关键帧为 [秒, 值, 可选速度]');
  const [t,x,v]=key;
  number(t,0,120,name);
  if(i&&t-rows[i-1][0]<1/120-1e-9)throw Error(name+' 的时间必须递增，间隔至少 1/120 秒');
  number(x,digit?0:-360,digit?1:360,name);
  if(v!==undefined)number(v,-1500,1500,'速度');
  return {t,x,v}
 });
 for(let i=0;i<points.length;i++){
  const a=points[i-1],b=points[i],c=points[i+1];
  b.v??=a&&c&&(c.x-b.x)*(b.x-a.x)>0?(c.x-a.x)/(c.t-a.t):0
 }
 return {j,points,end:points.at(-1).t}
}
// Same monotone Hermite interpolation as the authored Nerve key tracks.
function read(points,t){
 const i=points.findIndex(k=>k.t>t);
 if(i<0)return [points.at(-1).x,0];
 const a=points[i-1],b=points[i],h=b.t-a.t,u=(t-a.t)/h,d=b.x-a.x;
 const c=3*d-h*(2*a.v+b.v),k=h*(a.v+b.v)-2*d;
 return [a.x+u*(h*a.v+u*(c+u*k)),a.v+u*(2*c+3*u*k)/h]
}
function makeLayer(id,{tracks,fade=.22,loop=false,priority=0,speed=1,weight=1}){
 if(typeof id!=='string'||!id.trim()||id.length>64||typeof loop!=='boolean'||!Number.isSafeInteger(priority))
  throw Error('检查图层名称、优先级或循环选项');
 const curves=Object.entries(tracks||{}).map(([k,v])=>curve(k,v));
 if(!curves.length)throw Error('需要非空 tracks');
 number(speed,.05,4,'速度');number(fade,0,5,'过渡');number(weight,0,1,'权重');
 return {id,curves,fade,loop,priority,speed,weight,age:0,end:Math.max(...curves.map(c=>c.end))}
}
function ramp(u){return u>=1?1:u<=0?0:u*u*(3-2*u)}
function create(a,grip,emit){
 const {r}=a,limbs=nerveArms.arms(r),layers=new Map();
 const blocked=limbs.map(l=>!!grip&&l!==grip.other);
 let face,ordered=[],age=0;
 const occupied=new Set();
 const cue={kind:'script',grip,sample,command,clear,occupied,
  get label(){return ordered.map(l=>l.id).join(' + ')||'表情'},
  get age(){return age},get duration(){return layers.size||face?.active?Infinity:age},
  get layers(){return ordered.map(l=>({id:l.id,time:l.age,weight:l.weight}))}
 };
 function refresh(){
  ordered=[...layers.values()].sort((a,b)=>a.priority-b.priority);occupied.clear();
  for(const l of ordered)for(const {j} of l.curves){
   const name=axes[j];
   if(/Arm|Elbow|Spread|Clavicle|Protract|Twist|Wrist|Deviation/.test(name)||j>=34)
    occupied.add(name.startsWith('left')?0:1);
   else occupied.add(['nod','turn','tilt'].includes(name)?3:2)
  }
 }
 function clear(){
  if(face&&r.extensions.nerveFace===face)delete r.extensions.nerveFace;
  face?.clear();layers.clear();refresh()
 }
 function end(item){
  layers.delete(item.id);refresh();emit('layerEnd',item.id)
 }
 function command(op,args){
  const [id,value,seconds=.2]=args;
  if(op==='face'){
   face??=new Face(a);face.set(id,value);r.extensions.nerveFace=face;
   return [...face.shapes.keys()]
  }
  if(op==='compose'){
   if(layers.size>=16||layers.has(id))throw Error('图层已存在或数量达到 16');
   const item=makeLayer(id,value);
   if(item.curves.some(({j})=>blocked.some((busy,i)=>busy&&axes[j].startsWith(sides[i])&&
     !/Side|Hip|Knee|Ankle|Bank|Swivel/.test(axes[j]))))throw Error('手臂正被牵引');
   layers.set(id,item);refresh();emit('layerStart',id);return
  }
  const item=layers.get(id);if(!item)return;
  const removing=op==='removeLayer',span=number(removing?value??.2:seconds,0,5,'过渡');
  item.ramp={from:item.weight,to:removing?0:number(value,0,1,'权重'),age:0,span,removing};
  if(!span&&removing)end(item)
 }
 function sample(dt,held){
  if((held??null)!==(grip??null))return null;
  age+=dt;face?.step();
  if(!layers.size)return null;
  const packet=Array(103).fill(0),fingers=[];
  packet[0]=8192;
  for(const item of ordered){
   const {curves,fade,loop,end:duration,speed,ramp:blend}=item;
   item.age+=dt;
   const seconds=item.age*speed;
   if(blend){
    blend.age+=dt;
    const g=blend.span?ramp(blend.age/blend.span):1;
    item.weight=blend.from+(blend.to-blend.from)*g;
    if(g===1){if(blend.removing){end(item);continue}item.ramp=null}
   }
   if(!loop&&seconds>=duration){end(item);continue}
   const t=loop?seconds%duration:seconds;
   const w=item.weight*(fade?ramp(Math.min(item.age,loop?Infinity:(duration-t)/speed)/fade):1);
   if(!w)continue;
   for(const {j,points} of curves){
    if(t<points[0].t)continue;
    const [x,v]=read(points,t);
    if(j>=34){
     const k=j-34;
     fingers[k]=(fingers[k]||0)*(1-w)+Math.min(1,Math.max(0,x))*w;
     continue
    }
    const k=1+3*j,old=packet[k+2]*(1-w),total=old+w;
    packet[k]=(packet[k]*old+w*Math.max(-6.29,Math.min(6.29,x*Math.PI/180)))/total;
    packet[k+1]=(packet[k+1]*old+w*Math.max(-9,Math.min(9,v*speed*Math.PI/180)))/total;
    packet[k+2]=Math.min(1,total)
   }
  }
  const digits=r.hands.digits.map(f=>{
   const side=limbs[0].d===f.hand?0:1,j=6*side;
   const bend=fingers[j+f.index]??fingers[j+5];
   return blocked[side]||bend==null?null:{bend,fan:0}
  });
  return {packet,digits}
 }
 return cue
}
function state(r,cue,grip,time){
 const held=grip?.arms?.[0];
 const live=r.extensions.nerveState;
 return {time,active:!!r.drive.enabled,phase:r.drive.phase,position:r.origin().slice(),
  height:r.height,grip:!held?null:grip.pair?'both':held===nerveArms.arms(r)[0]?'left':'right',
  busy:!!(cue||live?.layers.length||live&&!['balance','waiting','passive'].includes(live.mode)),layers:live?.layers||cue?.layers||[],action:live?.label||cue?.label||cue?.kind||null}
}
return {create,state,axes,face:a=>new Face(a),faces:keys,makeLayer,available:a=>[...shapesFor(a).keys()]}
})();

// Scene, preview and Explore retain separate owners. No script receives a rig.
const nerveLastPush=new WeakMap();
function nerveControl(op,args,{a,grip=null,cue,host,install,interrupt,reading,play,log,drive}){
 const {r}=a,api=window.worldKernel;
 const skip=text=>log?.('跳过',text);
 if(!r.drive||r.statue||r.action.clip||r.pose.fixed.size||r.extensions.anchorMotion||
   r.extensions.bake||grip&&!grip.arms)return skip('外部控制中');
 if(op==='drive'||op==='pose'){
  if(grip)return skip('牵引中');
  const pose=['stand','seat','kneel'].indexOf(args[0]);
  if(op==='pose'&&pose<0)throw Error('未知姿态 '+args[0]);
  interrupt();
  if(op==='drive'&&!args[0])r.drive.enabled=false;
  else if(!api?.request(a,Math.max(0,pose)))return skip('需要主动驱动 2.0');
  drive?.(r.drive.enabled);r.wake();play?.();return
 }
 if(op==='impulse'){
  const v=args[0],time=reading().time,last=nerveLastPush.get(r);
  if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)||Math.hypot(...v)>3)
   throw Error('速度增量需要三维向量，长度不超过 3 m/s');
  if(grip||time>=last&&time-last<.15)return skip('牵引中或施力过密');
  nerveLastPush.set(r,time);r.wake();r.push(v);play?.();return
 }
 if(!api?.using(r)||!exploreCanAnswer(r,grip))return skip('请启用主动驱动 2.0 并恢复站立');
 if(cue?.kind!=='script'&&op!=='compose'&&op!=='face')return;
 const motion=cue?.kind==='script'?cue:nerveMotion.create(a,grip,(key,id)=>host.send(id,key,reading()));
 if(motion!==cue){interrupt();install(motion)}
 const result=motion.command(op,args);
 if(op==='compose')log?.('接管',args[0]);
 if(op==='face'&&!result.length&&Object.keys(args[0]||{}).length)log?.('提示','模型没有匹配的表情');
 r.wake();play?.()
}
