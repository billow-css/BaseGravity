import {fixedDelta} from '../../../dist/nerve/native/soma.mjs';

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

export class Face{
 constructor({model,r}){
  const table=new Map(),cache=new Map();
  for(const [key,rows] of model.presets||[])table.set(norm(key),rows);
  for(const e of model.expressionCatalog||[])if(e.primary&&e.slot&&e.key)
   table.set(norm(e.slot),model.presets.get(e.key));
  const lookup=key=>{
   const rows=table.get(norm(key));
   if(!rows)return null;
   if(!cache.has(rows))cache.set(rows,r.surface.nerveMorph(rows));
   return cache.get(rows)
  };
  this.shapes=new Map();
  for(const key of keys)for(const candidate of channels[key]){
   const shapes=[candidate].flat().map(lookup);
   if(shapes.every(Boolean)){
    this.shapes.set(key,[...new Set(shapes)]);break
   }
  }
  this.weights=Object.fromEntries(keys.map(k=>[k,0]));
  this.target={};this.active=false
 }
 set(values={},seconds=.12){
  if(!values||typeof values!=='object'||Array.isArray(values)||
    !Number.isFinite(seconds)||seconds<0||seconds>10)throw TypeError('表情需要通道权重与过渡秒数');
  for(const [key,x] of Object.entries(values)){
   if(!Object.hasOwn(channels,key)||!Number.isFinite(x)||x<0||x>1)throw RangeError('表情通道或权重无效 '+key)
  }
  this.target={...values};
  this.gain=seconds===0?1:-Math.expm1(-3*fixedDelta/seconds);
  this.active=true;
  return this.shapes.size>0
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
