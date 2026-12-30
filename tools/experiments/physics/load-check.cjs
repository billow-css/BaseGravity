'use strict';
// node tools/experiments/physics/load-check.cjs [model.pmx ...]  (no window or main scene)
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {asset}=require('./sandbox-engine.cjs');
const percentile=(values,p=.95)=>values.length?values.sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]:null;
function results(text){
 const rows=text.trim().split('\n').map(x=>JSON.parse(x));
 const unknown={};
 const states={},names=['off','waiting','passive','impact','demand','friction','motion','keep','partial',
                         'separation','unknown','assisted','rate','air','torque'];
 let last=-1,step=0;
 for(const r of rows){
  if(last!==r.test){assert.equal(r.test,last+1);step=0;last=r.test}
  assert(r.step>step);step=r.step;
  assert.equal(r.assist,0);
  assert(r.state>0&&r.state<names.length);
  const key=names[r.state];states[key]=(states[key]||0)+1;
  if(r.state===10){
   const excluded=r.pads.filter(p=>p[5]).sort((a,b)=>b[6]-a[6]);
   const limiting=excluded.reduce((sum,p)=>sum+p[6],0)>.02*r.weight?
    ['heel','toe','ankle','thigh','knee','shin','hip','palm','arm','trunk'][excluded[0][2]]:'other';
   unknown[limiting]=(unknown[limiting]||0)+1;
  }
  if(r.min>=0){
   assert(r.min+1e-4>=r.externalMin&&r.min<=r.max+1e-4);
   assert(r.max<=r.weight*4);
  }
  if(r.candidate){
   assert.equal(r.candidate.length,r.motor.length);
   assert(r.request>=0&&r.request<=Math.min(r.available,2*r.weight/240)+1e-5);
   assert(r.residual<=.00501);
   assert(r.candidate.slice(0,6).every(x=>x===0));
   if(r.pulse)assert(r.pulse.clamp<1e-5);
  }
  if(r.state===9)assert(r.separation===0&&r.pulse);
  if(r.occupied&&r.reference)assert(r.released&&(!r.pulse||r.interrupted));
 }
 assert.equal(last,4);
 const held=rows.filter(r=>r.occupied),trials=rows.filter(r=>r.pulse);
 assert(held.some(r=>r.released));
 assert(rows.some(r=>r.test===4&&r.step>432&&!r.occupied));
 const err=(r,t)=>Math.abs(r.pulse[t]-(r.filtered-r.request))/r.weight;
 const worst=trials.sort((a,b)=>err(b,'first')-err(a,'first'))[0];
 const summary={
  samples:rows.length,states,unknown,solves:rows.filter(r=>r.min>=0).length,
  requests:rows.filter(r=>r.candidate).length,branches:trials.length,
  releaseBranches:held.filter(r=>r.released).length,
  firstErrorP95:percentile(trials.map(r=>err(r,'first'))),
  mean100msDeviationP95:percentile(trials.map(r=>err(r,'mean'))),
  worst:worst?[worst.test,worst.step]:null,
  solveP95ms:percentile(rows.filter(r=>r.min>=0).map(r=>r.ms)),
  peakImpulse:Math.max(0,...trials.map(r=>r.pulse.impulse)),
  extraWork:trials.reduce((n,r)=>n+r.pulse.work-r.reference.work,0)
 };
 return {summary,rows};
}
function save(dir,index,text){
 const {summary,rows}=results(text);
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,index+'.json'),JSON.stringify({
  hz:240,seconds:.1,tests:['stand-sit','sit-stand','stand-kneel','kneel-stand','grip-release'],
  protocol:'one torque pulse, then normal control. release branches share first step',summary,rows
 }));
 console.log(index,summary);
 return summary;
}
async function check(files){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-load-'));
 try{
  function build(name){
   const bin=path.join(tmp,name);
   exec(process.env.CXX||'clang++',['-std=c++17','-Wall','-Wextra','-Werror','-O3',
    path.join(__dirname,'load-'+name+'.cpp'),'-o',bin]);
   return bin;
  }
  exec(build('analytic'),[],{stdio:'inherit'});
  if(!files.length)return;
  const bin=build('replay');
  const dir=path.resolve(__dirname,'../../../local/k64/load');
  const summary=[];
  for(const [index,file] of files.entries()){
   const {input}=await asset(file);
   const output=exec(bin,[],{input:input+'\n',maxBuffer:64*1024*1024,encoding:'utf8'});
   summary.push(save(dir,index+1,output));
  }
  fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2));
  assert(summary.some(s=>s.branches>0),'No candidate could be verified on this set');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={results,save};
if(require.main===module)check(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
