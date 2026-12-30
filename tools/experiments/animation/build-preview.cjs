'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const esbuild=require('esbuild');
const {read,kernel}=require('../../../tests/fixtures/kernel.cjs');
const fixture=require('../../../tests/fixtures/pmx-fixture.cjs');
const {sweep}=require('./lab.cjs');
function bundle(entry){
 return esbuild.buildSync({entryPoints:[path.join(__dirname,entry)],bundle:true,
  platform:'browser',target:'es2022',write:false,minify:true,legalComments:'none'}).outputFiles[0].text
}
function build(){
 const model=fixture(1,1,0,2);
 const sample={model:Buffer.from(model).toString('base64'),motion:Buffer.from(sweep(-.89)).toString('base64')};
 const workerCode=['(()=>{const window={};',kernel(),read('engine/animation/motion/motion'),read('engine/formats/pmx/pmx'),
  read('runtime/animation/motion-data'),read('engine/animation/motion/playback'),read('engine/physics/world/world-map'),
  read('runtime/physics/world-data'),read('engine/physics/world/world'),
  'self.poseAPI={rig,parsePMX,readVMDBones,createWorldKernel,createMotionCompatibility};})();',
  bundle('clip-worker.cjs')].join('\n');
 const version=createHash('sha256').update(workerCode).digest('hex');
 const main=['(()=>{',read('engine/renderer/webgl/render'),read('engine/animation/motion/motion'),
  'globalThis.poseLab={renderer,readVMDBones,...'+JSON.stringify({workerCode,version,sample})+'};})();',
  bundle('clip-view.cjs')].join('\n');
 return fs.readFileSync(path.join(__dirname,'clip.html'),'utf8')
  .replace('/*BOOT*/',()=>main.replace(/<\/script/gi,'<\\/script'))
}
module.exports={build};
if(require.main===module){
 const file=path.resolve(__dirname,'../../../local/BaseGravity-Motion.html');
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,build());console.log(file)
}
