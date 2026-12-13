const fs=require('node:fs');
const read=name=>fs.readFileSync(__dirname+'/../'+name+'.js','utf8');
function kernel(portable=false){
 const sources=['hybrid/math','hybrid/picker','desktop/physics-data'];
 if(!portable)sources.push('desktop/physics');
 const bindings=portable?'const createRigKernel=undefined,createSurfaceKernel=undefined,createBVHKernel=undefined;':'';
 return sources.map(read).join('\n')+'\n'+bindings+'\n'+read('desktop/solver')
}
module.exports={kernel,read};
