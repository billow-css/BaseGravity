'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {asset}=require('./sandbox-engine.cjs');
const {drape}=require('./tail-playback.cjs');

// An unloaded, curved tail far from contacts must not sink or straighten.
// Rotation and skinning produce the moving references in normal playback.
function playback(){
 const nodes=[[0,1,-.2],[0,.95,-.32],[0,.96,-.45],[0,1.04,-.56]]
  .map(r=>({r,mass:.1,radius:.025}));
 const frames=Array.from({length:90},()=>nodes.map(n=>n.r.slice()));
 const track=frames.map(()=>({p:Array.from({length:21},()=>[0,1,0])}));
 const report=drape({chains:[{nodes}],tails:nodes},{nodes},frames,track);
 assert(report.tipTravel<1e-8&&report.stretch<1e-8);
}
async function main(files){
 playback();
 assert(files.length,'Provide a fitted local model with a tail');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-soft-')),bin=path.join(dir,'test');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',
   path.join(__dirname,'soft-check.cpp'),'-o',bin]);
  let tails=0;
  for(const [i,file] of files.entries()){
   const {meta,input}=await asset(file);
   const values=execFileSync(bin,{input,encoding:'utf8'}).trim().split(/\s+/).map(Number);
   assert.equal(values.length,8);
   assert(values.every(Number.isFinite));
   const [speed,sag,pull,release,stretch,below,footN,weightN]=values;
   if(meta.tail)tails++;
   console.log(i+1,{tail:meta.tail,panel:meta.patch,speed,sag,pull,release,stretch,below,footN,weightN});
  }
  assert(tails>0,'No fitted tail in test inputs');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1});
