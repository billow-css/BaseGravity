const {glb}=require('./fixtures.cjs');
module.exports=async function tail(width,engine,kind='尾巴'){
 const {model}=await window.readAsset(new File([glb(1)],'tail.vrm'));
 model.data[1]=0;
 const data=[...model.data],faces=[...model.faces],start=faces.length,base=model.nv;
 for(let i=0;i<8;i++){
  const id=model.bones.length,z=-.13-.077*i;
  model.bones.push({english:'',label:kind==='尾巴'?(i?'tail'+(i+1):'tail'):'aux'+i,parent:i?id-1:0,pos:[0,.87,z]});
  for(let j=0;j<12;j++){
   const x=Math.cos(j*Math.PI/6),y=Math.sin(j*Math.PI/6);
   data.push(width*x,.87+width*y,z,x,y,0,0,0,id,0,0,0,1,0,0,0);
   const a=base+i*12+j,b=base+i*12+(j+1)%12;
   if(i)faces.push(a-12,a,b,b,b-12,a-12)
  }
 }
 const mat={label:'Tail',english:'',start,size:faces.length-start,color:[1,1,1,1],tex:-1};
 model.mats.push(mat);Object.assign(model,{data:new Float32Array(data),faces:new Uint32Array(faces),nv:data.length/16});
 if(kind!=='尾巴')model.manualParts=[{ids:Array.from({length:8},(_,i)=>model.bones.length-8+i),kind:'链条',anchor:'自动'}];
 const r=engine.rig(model),s=r.surface=engine.hybridSurface(model,r);
 return {model,r,s,mat,tip:r.chains.at(-1).nodes.at(-1)}
}
