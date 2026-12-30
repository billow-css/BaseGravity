'use strict';
const assert=require('node:assert/strict');
const {asset}=require('./sandbox-engine.cjs');
const {execFileSync,execFile}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

const modes=['passive','original','coordinated','leftBusy','rightBusy','bothBusy','assistedRecovery','unassistedRecovery'];
const axes=['forward','backward','left','right'];
const fields='direction mode actions palms palmPeak groundPeak headPeak headSum falls restTicks recovered standing assistNm height roll pitch handChanges entryMotion entryAssist groundMotion'.split(' ');
const input=axes.flatMap((_,d)=>modes.map((_,m)=>[d,m,2.25].join(' '))).join('\n');
async function check(bin,file,index){
 const model=await asset(file);
 execFileSync(path.join(path.dirname(bin),'interrupt'),[],{input:model.input+'\n'});
 const output=await new Promise((resolve,reject)=>{
  const proc=execFile(bin,[],(err,out,log)=>err?reject(Error(log||err.message)):resolve(out));
  proc.stdin.end(model.input+'\n'+input+'\n');
 });
 const rows=output.trim().split('\n').map((line,k)=>{
  const vals=line.split(' ').map(Number);
  assert.equal(vals.length,fields.length);
  assert(vals.every(Number.isFinite));
  const row=Object.fromEntries(fields.map((f,i)=>[f,vals[i]]));
  assert.equal(row.direction,Math.floor(k/modes.length));
  assert.equal(row.mode,k%modes.length);
  const blocked=[0,0,0,1,2,3,0,0][row.mode];
  assert.equal((row.actions>>7)&blocked,0,'occupied hand selected');
  if(row.mode!==6)assert.equal(row.assistNm,0);
  assert(row.entryAssist<.01,'sudden recovery torque request');
  return {...row,mode:modes[row.mode],direction:axes[row.direction]};
 });
 assert.equal(rows.length,modes.length*axes.length);
 const dir=path.join(__dirname,'../../../local/k64/planner');
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'fall-'+index+'.json'),JSON.stringify(rows,null,2)+'\n');
 const compare=mode=>rows.filter(r=>r.mode===mode);
 const peaks=mode=>compare(mode).map(r=>+r.headPeak.toFixed(2));
 console.log(index,'head impulse peaks (N s)',peaks('original'),peaks('coordinated'),
  'assisted stand',compare('assistedRecovery').map(r=>r.standing),
  'unassisted stand',compare('unassistedRecovery').map(r=>r.standing));
}
async function run(files){
 assert(files.length);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-protect-')),bin=path.join(dir,'probe');
 try{
  for(const [name,out] of [['protection',bin],['recovery',path.join(dir,'interrupt')]])
   execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',
    path.join(__dirname,name+'-check.cpp'),'-o',out]);
  for(let i=0;i<files.length;i+=3){
   const results=await Promise.allSettled(files.slice(i,i+3).map((file,j)=>check(bin,file,i+j+1)));
   for(const result of results)if(result.status==='rejected')throw result.reason;
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
run(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
