'use strict';
const {kernel,read}=require('./kernel.cjs');
const {glb,addFingers}=require('./fixtures.cjs');
global.window={};global.self=global;
require('../../runtime/loaders/loaders.js');
const modules=[
 kernel(),read('src/explore/interaction/active-grip'),read('runtime/physics/world-data'),read('engine/physics/world/world-map'),read('engine/physics/world/world')
].join('\n');
const source=modules+'\nreturn {rig,hybridSurface,createWorldKernel,activeGripResponse,contactPlanes}';
const {rig,hybridSurface,createWorldKernel,activeGripResponse,contactPlanes}=new Function(source)();
async function actor(x=0,withChains=false,withFingers=false){
 const bytes=glb(0,{jointName:key=>key});
 const {model}=await window.readAsset(new File([bytes],'sample.glb'));
 if(withChains){
  const strand=(label,parent,n,point)=>{
   const ids=[];
   for(let i=0;i<n;i++){
    const id=model.bones.length;
    model.bones.push({label:i?label+(i+1):label,english:'',parent:i?id-1:parent,pos:point(i)});
    ids.push(id)
   }
   return ids
  };
  if(withChains!=='ears')strand('tail',0,9,i=>[0,.9,-.21-.075*i]);
  if(withChains!=='tail'){
   strand('earL',4,4,i=>[.12,1.7+.06*i,0]);
   const ids=strand('custom',2,3,i=>[.08,1.25,.29+.055*i]);
   model.manualParts=[{ids,kind:'链条',anchor:'胸部'}]
  }
 }
 if(withFingers)addFingers(model);
 const r=rig(model);
 r.surface=hybridSurface(model,r,[]);r.reset(0,x);r.surface.reset();
 const legacy=r.step,a={r,model,calls:0};
 r.step=(...args)=>{a.calls++;legacy(...args)};
 return a
}
const dt=1/120;
module.exports={actor,dt,source,modules,createWorldKernel,activeGripResponse,contactPlanes};
