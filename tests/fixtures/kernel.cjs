const fs=require('node:fs');
const read=name=>fs.readFileSync(__dirname+'/../../'+name+'.js','utf8');
function kernel(portable=false){
 const sources=['engine/renderer/webgl/math','engine/renderer/picking/picker','runtime/physics/physics-data'];
 if(!portable)sources.push('engine/physics/physics');
 const bindings=portable?'const createRigKernel=undefined,createSurfaceKernel=undefined,createBVHKernel=undefined;':'';
 return sources.map(read).join('\n')+'\n'+bindings+'\n'+read('runtime/physics/solver')
}
module.exports={kernel,read};
