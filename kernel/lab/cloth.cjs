'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,check,len,sub}=require('./assets.cjs');
const {network}=require('./body3.cjs');
const {fit}=require('./support.cjs');
const out=require('./output.cjs')('k662');
const peak=xs=>Math.max(...xs.map(Math.abs));
function simulate(bin,shape,mode,feedback){
 const rows=exec(bin,[mode,feedback?'coupled':'one-way'],{input:Object.values(shape).join(' '),encoding:'utf8'})
  .trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const metrics=rows.pop();
 check(rows.length===180&&rows.every(a=>a.length===163&&a.every(Number.isFinite))&&
  metrics.length===5&&metrics.every(Number.isFinite),'invalid cloth track');
 const [core,overlap,strain,floor,limit]=metrics;
 const frames=rows.map(a=>({force:a[0],body:a[1],hard:a[2],contact:a[3],hip:a.slice(4,7),chest:a.slice(7,10),
  base:a.slice(10,13),grid:Array.from({length:50},(_,i)=>a.slice(13+3*i,16+3*i).map(x=>x*1000))}));
 return {frames,metrics:{core_mm:1000*core,overlap_mm:1000*overlap,strain,floor,limit}};
}
function measure(run,control){
 const {metrics:m,frames:f}=run;
 const delta=(s,i)=>len(sub(s.chest,control.frames[i].chest))*1000;
 const plateau=f.slice(75,93),last=f.slice(-30);
 const average=fn=>plateau.reduce((a,b)=>a+fn(b),0)/plateau.length;
 return Object.assign(m,{load_N:average(s=>s.force),body_N:average(s=>s.body),
  hard_N:average(s=>s.hard),contact_N:average(s=>s.contact),
  indent_mm:average(s=>12-s.grid[12][2]),lift_mm:average(s=>s.grid[37][2]-16),
  chest_mm:peak(f.map(delta)),release_mm:peak(last.map(s=>s.grid[37][2]-16)),
  drift_mm:1000*peak(last.map(s=>len(sub(s.hip,last.at(-1).hip))))});
}
async function run(bin,file,index){
 const {model}=await load(file),r=rig(model),shape=fit(r,network(r));
 const stats={},clips={};
 for(const mode of ['press','stop','pull']){
  const run=simulate(bin,shape,mode,true),control=simulate(bin,shape,mode,false);
  const m=measure(run,control);
  stats[mode]=m;clips[mode]=[run.frames,control.frames];
  console.log(index,mode,m.indent_mm.toFixed(3),m.lift_mm.toFixed(3),m.chest_mm.toFixed(3));
  for(const test of [run,control]){
   const u=test.metrics;
   check(u.core_mm<.05&&u.overlap_mm<.05&&u.strain<.24&&u.floor<.008&&u.limit<.015,
    mode+' bounds '+JSON.stringify(u));
  }
  check(control.frames.every(s=>s.body===0)&&Math.abs(m.body_N-m.load_N)<.5&&
   m.chest_mm>.25&&m.release_mm<.25&&m.drift_mm<.5,mode+' coupling '+JSON.stringify(m));
  check(mode==='pull'?m.lift_mm>10&&m.contact_N<.1:
   mode==='press'?m.indent_mm>2&&m.indent_mm<10&&m.hard_N<.01&&m.contact_N>4:
   Math.abs(m.indent_mm-12)<.05&&m.hard_N>5&&m.contact_N>28,mode+' material '+JSON.stringify(m));
 }
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({stats,clips}),{mode:0o600});
 require('./cloth-preview.cjs')(out,index,clips);
 return {index,stats};
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-cloth-')),bin=path.join(tmp,'cloth');
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'cloth.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
