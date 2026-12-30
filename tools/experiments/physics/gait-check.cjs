'use strict';
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {asset}=require('./sandbox-engine.cjs');

const names=['forward','fast','backward','sidePositive','sideNegative','diagonal',
 'arc','reversal','raised','circle','slow','trunk','idle'];
const columns=['index','guardTick','fallTick','landings','meanSameFootTravelM','hipXM','hipZM',
 'yawRad','peakTiltRad','maxReleaseTravelM','idleHeadPeakXM','peakGripN'];

function run(bin,model,tests,assist,muscle=50,hand=null){
 const input=model.input+'\n'+tests.join(' ')+'\n';
 const args=[hand===null?'--full':'--long',assist?'--assist':'--pure',String(muscle)];
 if(hand!==null)args.push(String(hand));
 const raw=execFileSync(bin,args,{input,encoding:'utf8',timeout:180000}).trim().split('\n');
 assert.equal(raw.length,tests.length);
 return raw.map((line,i)=>{
  const v=line.trim().split(/\s+/).map(Number);
  assert.equal(v.length,columns.length);
  assert(v.every(Number.isFinite)&&v[0]===tests[i]);
  const row=Object.fromEntries(columns.map((key,j)=>[key,v[j]]));
  assert(row.peakGripN<=(row.index===11?70:62)+.001);
  if(row.fallTick>=0&&row.fallTick<(hand===null?720:1440))row.maxReleaseTravelM=null;
  return {name:names[row.index],assist,muscle,hand,...row};
 });
}

async function main(files){
 const extended=files[0]==='--long';
 if(extended)files.shift();
 assert(files.length,'Provide at least one local model');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-gait-report-'));
 const bin=path.join(dir,'test'),out=path.resolve(__dirname,'../../../local/k64/gait');
 fs.mkdirSync(out,{recursive:true});
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',
   path.join(__dirname,'gait-check.cpp'),'-o',bin]);
  for(const [index,file] of files.entries()){
   const model=await asset(file);
   const trials=extended?[0,1].flatMap(hand=>run(bin,model,[1,0,3,4,2],true,50,hand)):
    [true,false].flatMap(assist=>run(bin,model,names.slice(0,12).map((_,i)=>i),assist));
   const idle=extended?[]:[15,50,100].flatMap(strength=>run(bin,model,[12],true,strength));
   const fileName=(extended?'long-':'')+(index+1)+'.json';
   fs.writeFileSync(path.join(out,fileName),JSON.stringify({seconds:extended?6:3,trials,idle},null,2)+'\n');
   for(const assisted of [true,false]){
    const group=trials.filter(row=>row.assist===assisted);
    if(group.length)console.log(index+1,{assisted,clips:group.length,falls:group.filter(r=>r.fallTick>=0).length});
   }
   assert(idle.every(r=>r.fallTick<0&&r.peakGripN===0),'idle instability');
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1});
