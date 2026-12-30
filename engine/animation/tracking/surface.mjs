import pmx from '../motion/pmx-skin.cjs';

export function surfaces(sim){
 const {model,body,binding,clip,origin}=sim;
 const {data,bones,nv}=model;
 const skin=pmx.pmxSkin({...binding.layout,collars:[]},bones);
 const actual=new Float32Array(3*nv),original=actual.slice();
 const hands=handVertices(body,model);
 function positions(keys,subset){
  const m=skin.update(keys??clip.sample(clip.time),null,'A',clip.time,{theta:0,offset:origin});
  const count=subset?subset.length:nv;
  for(let n=0;n<count;n++){
   const i=subset?subset[n]-1:n*3,j=i/3*16;
   const x=data[j],y=data[j+1],z=data[j+2];
   let a=0,b=0,c=0;
   for(let k=j+8;k<j+12;k++){
    const w=data[k+4];if(!w)continue;
    const h=data[k]*16;
    a+=w*(m[h]*x+m[h+4]*y+m[h+8]*z+m[h+12]);
    b+=w*(m[h+1]*x+m[h+5]*y+m[h+9]*z+m[h+13]);
    c+=w*(m[h+2]*x+m[h+6]*y+m[h+10]*z+m[h+14])
   }
   original[i]=a;original[i+1]=b;original[i+2]=c
  }
  if(!keys)body.writePositions(actual)
 }
 function depth(p){
  return hands.map(ids=>{
   let z=-Infinity;
   for(const j of ids)if(Math.abs(p[j])<=.85&&p[j+1]>=.55&&p[j+1]<=1.6)z=Math.max(z,p[j+2]);
   return z
  })
 }
 return {positions,original,actual,hands,depth}
}

export function handVertices(body,{data,bones}){
 const hands=[[],[]];
 const used=new Set(body.mesh.indices);
 const tags=bones.map(b=>/^[左右](手首|親指|人指|中指|小指|薬指)/.test(b.label)?+(b.label[0]==='右'):-1);
 for(const i of used){
  let w=0,side=-1;
  for(let k=16*i+8;k<16*i+12;k++)if(data[k+4]>w){
   w=data[k+4];side=tags[data[k]]
  }
  if(side>=0)hands[side].push(i*3)
 }
 return hands
}
