'use strict';
// Build an ES module without a bundler, dynamic evaluation or desktop globals.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.join(__dirname,'../..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
function between(source,start,end){
 const i=source.indexOf(start),j=end?source.indexOf(end,i+1):source.length;
 if(i<0||j<i)throw Error('SDK runtime boundary missing: '+start);
 return source.slice(i,j)
}
function source(){
 const {sha256,build,kernel,files:runtime}=JSON.parse(read('runtime/manifest.json'));
 for(const file of ['solver.wasm','physics.wasm','physics-data.js','solver.js','physics.js','world-data.js','motion-data.js']){
  const bytes=fs.readFileSync(path.join(root,runtime[file]));
  if(createHash('sha256').update(bytes).digest('hex')!==sha256[file])throw Error('Kernel manifest mismatch: '+file)
 }
 const version=require('./package.json').version;
 const parts=[
  read('engine/renderer/webgl/math.js'),read('engine/renderer/picking/picker.js'),
  read(runtime['physics-data.js']),read(runtime['physics.js']),read(runtime['solver.js']),
  read('engine/formats/pmx/pmx.js'),read(runtime['world-data.js']),
  between(read('engine/physics/world/world-map.js'),'function worldMapping',"if(typeof module!=="),
  read('engine/physics/world/world.js')
 ];
 // Include the synchronous VMD reader and frame adapter only, not the panel or planner worker.
 parts.push(between(read('engine/animation/motion/motion.js'),'function readVMDBones','function mountMotionPanel'),
  between(read(runtime['motion-data.js']),'var worldVMD='),
  'export const versionInfo=Object.freeze('+JSON.stringify({version,kernel,build})+');',
  read('packages/physics-sdk/physics.mjs'));
 return parts.join('\n;\n')
}
function build(out=path.join(__dirname,'dist')){
 const code=source();
 fs.mkdirSync(out,{recursive:true});
 fs.writeFileSync(path.join(out,'index.js'),code);
 for(const file of ['packages/physics-sdk/index.d.ts','LICENSE','licenses/world-runtime.txt'])
  fs.copyFileSync(path.join(root,file),path.join(out,path.basename(file)));
 console.log('BaseGravity SDK',require('./package.json').version,Buffer.byteLength(code),'bytes')
}
if(require.main===module)build();
module.exports={source,build};
