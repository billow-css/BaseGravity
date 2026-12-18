'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,check,len,sub}=require('./assets.cjs');
const {network}=require('./body3.cjs');
const {fit}=require('./support.cjs');
const extract=require('./garment-map.cjs');
const out=require('./output.cjs')('k663');
function simulate(bin,shape,patch,force,mode){
 const {nodes,sign,triangles,surface}=patch;
 const input=[...Object.values(shape),sign,nodes.length,triangles.length,surface.length,
  ...nodes.flatMap(b=>[...b.p,+b.edge]),...triangles.flat(),...surface.flat(2)].join(' ');
 const rows=exec(bin,[String(force),mode],{input,encoding:'utf8',maxBuffer:4*1024*1024})
  .trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const metrics=rows.pop();
 check(rows.length===180&&rows.every(a=>a.length===6+3*nodes.length&&a.every(Number.isFinite))&&
  metrics.length===4&&metrics.every(Number.isFinite),'invalid garment track');
 const [depth,strain,floor,limit]=metrics;
 const frames=rows.map(a=>({force:a[0],body:a[1],contact:a[2],chest:a.slice(3,6),
  grid:nodes.map((_,i)=>a.slice(6+3*i,9+3*i))}));
 const plateau=frames.slice(75,93);
 const avg=fn=>plateau.reduce((a,b)=>a+fn(b),0)/plateau.length;
 const release=Math.max(...frames.slice(-30).flatMap(s=>s.grid.map((p,i)=>len(sub(p,frames[26].grid[i])))));
 return {frames,metrics:{depth_mm:1000*depth,strain,floor,limit,body_N:avg(s=>s.body),contact_N:avg(s=>s.contact),
  shift_mm:1000*sign*avg(s=>s.grid[0][2]-frames[26].grid[0][2]),release_mm:1000*release}};
}
function verify({press,free,pull,one}){
 for(const m of [press,free,pull,one]){
  check(m.floor<.008&&m.limit<.015&&m.release_mm<.5,'support or release '+JSON.stringify(m));
 }
 check(press.depth_mm<.1&&press.contact_N>1&&free.contact_N===0&&
  free.depth_mm>press.depth_mm+1&&press.shift_mm< -1,'no curved contact response');
 check(pull.shift_mm>1&&pull.chest_mm>.25&&one.body_N===0&&
  Math.abs(pull.body_N-10)<.5&&Math.abs(press.body_N+30)<.5,'no feedback response');
 check(Math.max(press.strain,pull.strain,free.strain,one.strain)<=.15,'Residual edge strain exceeds 15%');
}
async function run(bin,file,index){
 const {model}=await load(file),r=rig(model),patch=extract(model,r);
 if(!patch)return {index,skipped:'No eligible torso panel'};
 const shape=fit(r,network(r));
 const stats={},clips={};
 for(const [key,force,mode] of [['press',-30,'coupled'],['free',-30,'free'],['pull',10,'coupled'],['one',10,'one-way']]){
  const {frames,metrics}=simulate(bin,shape,patch,force,mode);
  stats[key]=metrics;clips[key]=frames;
  console.log(index,key,...Object.values(metrics).map(x=>x.toFixed(5)));
 }
 stats.pull.chest_mm=1000*Math.max(...clips.pull.map((s,i)=>len(sub(s.chest,clips.one[i].chest))));
 verify(stats);
 require('./garment-preview.cjs')(out,index,{patch,clips});
 const data={index,material:patch.material,vertices:patch.nodes.length,triangles:patch.triangles.length,stats};
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({patch,clips,stats}),{mode:0o600});
 return data;
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-garment-')),bin=path.join(tmp,'garment');
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'garment.cpp'),'-o',bin]);
  const reports=[];
  for(const file of process.argv.slice(2))reports.push(await run(bin,file,reports.length+1));
  check(reports.some(a=>!a.skipped),'Supply a model with separate body and top materials');
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={verify};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
