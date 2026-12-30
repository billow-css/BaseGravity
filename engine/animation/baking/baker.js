'use strict';
// A take stores 7 floats per bone, not skinning matrices or a copy of the mesh.
function createBaker(){
 let charset;
 function encode(text,size){
  if(!charset){
   const decoder=new TextDecoder('shift_jis',{fatal:true});
   charset=new Map();
   const add=bytes=>{
    try{
     const c=decoder.decode(Uint8Array.from(bytes));
     if(c.length===1&&!charset.has(c))charset.set(c,bytes)
    }catch{}
   };
   for(let a=32;a<127;a++)add([a]);
   for(let a=161;a<=223;a++)add([a]);
   for(let a=129;a<=252;a++)if(a<=159||a>=224)
    for(let b=64;b<=252;b++)if(b!==127)add([a,b])
  }
  const bytes=[];let label='',loss=false;
  for(const c of text){
   const row=charset.get(c);
   if(bytes.length+(row?.length??1)>size){loss=true;break}
   if(!row)loss=true;
   bytes.push(...(row||[63]));label+=row?c:'?'
  }
  return {bytes,label,loss}
 }
 const id=[0,0,0,1];
 const inverse=([x,y,z,w])=>[-x,-y,-z,w];
 const product=([x,y,z,w],[a,b,c,d])=>[
  w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c];
 function rotation(m,i){
  // Column-major skin matrix. Select the largest component near half turns.
  const a=m[i],b=m[i+4],c=m[i+8],d=m[i+1],e=m[i+5],f=m[i+9],g=m[i+2],h=m[i+6],k=m[i+10];
  const t=a+e+k;
  const q=t>0?[h-f,c-g,d-b,1+t]:a>e&&a>k?[1+a-e-k,b+d,c+g,h-f]:
   e>k?[b+d,1+e-a-k,f+h,c-g]:[c+g,f+h,1+k-a-e,d-b];
  const n=Math.hypot(...q);
  if(!(n>1e-7))throw Error('骨骼旋转无效');
  return q.map(x=>x/n)
 }
 function fraction(q,w){
  const n=Math.hypot(q[0],q[1],q[2]);
  if(n<1e-9)return id;
  const a=w*(Math.atan2(n,q[3])-(q[3]<0?Math.PI:0)),s=Math.sin(a)/n;
  return [s*q[0],s*q[1],s*q[2],Math.cos(a)]
 }
 // Skinning transforms bind points directly. Subtract the parent's image
 // of this same bind point before projecting into its local axes.
 function at(m,i,p,j){
  return m[i+j]*p[0]+m[i+4+j]*p[1]+m[i+8+j]*p[2]+m[i+12+j]
 }
 function sample(m,bones,scale,prev){
  if(m.length!==bones.length*16)throw Error('骨架发生变化');
  const world=bones.map((b,i)=>rotation(m,i*16));
  const local=bones.map(({parent,pos},i)=>{
   const p=16*parent,t=i*16,has=!!bones[parent];
   const v=pos.map((x,k)=>at(m,t,pos,k)-(has?at(m,p,pos,k):x));
   const shift=has?[0,4,8].map(j=>m[p+j]*v[0]+m[p+j+1]*v[1]+m[p+j+2]*v[2]):v;
   return {shift,q:product(inverse(world[parent]||id),world[i])}
  });
  const out=new Float32Array(bones.length*7);
  for(const [i,b] of bones.entries()){
   let {q,shift}=local[i];
   const src=local[b.inherit],w=b.inheritWeight;
   // PMX appends the source's local transform again on playback.
   if(src&&w&&Number.isFinite(w)){
    if(b.flags&256)q=product(q,fraction(src.q,-w));
    if(b.flags&512)shift=shift.map((x,j)=>x-src.shift[j]*w)
   }
   const t=i*7;
   if(prev&&q.reduce((sum,x,j)=>sum+x*prev[t+3+j],0)<0)q=q.map(x=>-x);
   out.set(shift.map(x=>x/scale),t);out.set(q,t+3)
  }
  if(!out.every(Number.isFinite))throw Error('骨骼轨迹含无效数值');
  return out
 }
 function tracks(bones){
  const used=new Set(),aliases=[];
  const keys=bones.map((b,i)=>{
   const original=b.label||b.english||'';
   const entry=encode(original,15);
   const key=entry.label.normalize('NFKC').trim();
   if(!key||entry.loss||used.has(key))return null;
   used.add(key);return entry
  });
  // Reserve exact spellings first so that a shortened name never steals one.
  for(let i=0;i<keys.length;i++)if(!keys[i]){
   const b=bones[i],original=b.label||b.english||'';
   let entry=encode(original,15),suffix=0;
   while(!entry.label.trim()||entry.label.includes('?')||used.has(entry.label.normalize('NFKC').trim()))
    entry=encode('BG_'+i+'_'+suffix++,15);
   keys[i]=entry;used.add(entry.label.normalize('NFKC').trim());
   aliases.push({index:i,original,track:entry.label})
  }
  return {keys,aliases}
 }
 const linear=Uint8Array.from({length:64},(_,i)=>{
  const k=(i%16)+Math.floor(i/16);
  return k>=16?0:k<8?20:107
 });
 function serialize(take){
  const {keys,frames,model,ik}=take;
  const count=keys.length*frames.length;
  if(!count||count>800000)throw Error('关键帧数量超限');
  const data=new Uint8Array(54+count*111+20+(ik.length?9+21*ik.length:0));
  const view=new DataView(data.buffer);
  data.set(new TextEncoder().encode('Vocaloid Motion Data 0002'));
  data.set(encode(model,20).bytes,30);
  view.setUint32(50,count,true);
  let p=54;
  for(const [frame,row] of frames.entries())for(let i=0;i<keys.length;i++,p+=111){
   data.set(keys[i].bytes,p);view.setUint32(p+15,frame,true);
   // Mirror Z for MMD. Quaternions are axial, so X and Y change sign.
   for(let j=0;j<7;j++){
    const v=row[i*7+j];
    view.setFloat32(p+19+j*4,j>=2&&j<=4?-v:v,true)
   }
   data.set(linear,p+47)
  }
  p+=16; // empty morph, camera, light, self-shadow tracks
  if(ik.length){
   view.setUint32(p,1,true);p+=8; // one model display key at frame zero
   data[p++]=1;view.setUint32(p,ik.length,true);p+=4;
   for(const name of ik){data.set(name,p);p+=21} // FK already contains the solved legs
  }
  return data
 }
 function begin({model,r}){
  const {bones}=model,scale=r.scale;
  if(!bones?.length||bones.length>16384||!(scale>0))throw Error('需要可用的人形骨架');
  const {keys,aliases}=tracks(bones);
  const ik=bones.flatMap((b,i)=>b.flags&32?[encode(b.label||b.english||keys[i].label,20).bytes]:[]);
  const take={keys,aliases,ik,model:model.name||'BaseGravity',frames:[],limit:Math.floor(800000/keys.length)};
  let step=0;
  function save(){
   if(take.frames.length>=take.limit)return false;
   take.frames.push(sample(r.skin(),bones,scale,take.frames.at(-1)));
   return take.frames.length<take.limit
  }
  save();
  return {take,advance(){return ++step%4!==0||save()},finish(){
   if(step%4){save();step=0}
   return take
  }}
 }
 return {begin,serialize}
}
