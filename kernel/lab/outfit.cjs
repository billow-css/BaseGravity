'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,check}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const {extract,motions,samples}=require('./outfit-map.cjs');
const preview=require('./preview.cjs');
const {walkMotion}=require('./walk.cjs');
const stable=process.argv[2]==='--stable';
const walking=process.argv[2]==='--walk'||stable;
const out=require('./output.cjs')(stable?'k665':walking?'k664-walk':'k664');
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function solve(bin,m,map,matrices,hold=0,fps=0){
 const {sources,split,faces,ranges}=map;
 const poses=matrices.concat(Array(hold).fill(matrices.at(-1)));
 const header=new Int32Array([sources.length,split,ranges.lower.start,faces.length,ranges.body.faces,poses.length]);
 const input=Buffer.concat([bytes(header),bytes(Int32Array.from(faces.flat())),bytes(samples(m,map,poses))]);
 const size=(sources.length-split)*6;
 const result=exec(bin,fps?['--stable',String(fps)]:[],{input,maxBuffer:(size+48)*poses.length+1024});
 check(result.length===(size+48)*poses.length,'incomplete result');
 const frames=[],offsets=[];
 for(let i=0;i<result.length;i+=size+48){
  offsets.push(result.subarray(i,i+size));
  const row=Array.from({length:6},(_,j)=>result.readDoubleLE(i+size+j*8));
  check(row.every(Number.isFinite)&&row[4]<=32.001,'invalid correction');
  if(frames.length<matrices.length)frames.push(row);
 }
 const sum=k=>frames.reduce((s,f)=>s+f[k],0);
 const peak=k=>Math.max(...frames.map(f=>f[k]));
 const stats={upper:[sum(0),sum(2)],lower:[sum(1),sum(3)],peak_mm:peak(4),strain:peak(5)};
 stats.worse=frames.filter(([a,b,c,d])=>c+d>a+b).length;
 function delta(i){
  const max={upper:0,lower:0};
  for(let k=0;k<size;k+=6){
   let d2=0;
   for(let j=k;j<k+6;j+=2)d2+=(offsets[i].readInt16LE(j)-offsets[i-1].readInt16LE(j))**2;
   const layer=k<ranges.upper.count*6?'upper':'lower';
   max[layer]=Math.max(max[layer],Math.sqrt(d2)/1000);
  }
  return max;
 }
 const end=delta(frames.length-1);
 stats.end_delta_mm=Math.max(end.upper,end.lower);
 if(hold){
  stats.end_layers_mm=end;
  stats.fixed_pose_delta_mm=Array.from({length:hold},(_,j)=>delta(frames.length+j));
  stats.worse_layers={upper:frames.filter(f=>f[2]>f[0]).length,lower:frames.filter(f=>f[3]>f[1]).length};
  if(fps){
   const last=Array.from({length:fps},(_,j)=>delta(frames.length-fps+j));
   stats.last_second_mm=Math.max(...last.flatMap(d=>[d.upper,d.lower]));
   stats.hold_peak_mm=Math.max(...stats.fixed_pose_delta_mm.flatMap(d=>[d.upper,d.lower]));
  }
 }
 return {stats,frames,offsets:Buffer.concat(offsets.slice(0,frames.length)).toString('base64')};
}
function breakdown(frames,trial){
 const groups=[...trial.stats.steps.map(s=>s.side),'settle'].map((side,k)=>({
  phase:k===6?'settle':k+1,side,upper:[0,0],lower:[0,0],worse:0,peak:null
 }));
 const peaks={upper:null,lower:null,total:null};
 frames.forEach(([a,b,c,d],i)=>{
  const {k,t}=trial.frames[i],group=groups[k];
  const point={frame:i+1,time_s:(i+1)/24,reference_s:t,phase:group.phase};
  group.start??=i+1;group.end=i+1;
  group.upper[0]+=a;group.upper[1]+=c;group.lower[0]+=b;group.lower[1]+=d;
  if(c+d>a+b)group.worse++;
  if(!group.peak||group.peak.edges<c+d)group.peak={...point,edges:c+d};
  for(const [key,edges] of Object.entries({upper:c,lower:d,total:c+d}))
   if(!peaks[key]||peaks[key].edges<edges)peaks[key]={...point,edges};
 });
 check(groups.every(g=>g.peak),'missing gait phase');
 return {groups,peaks};
}
async function run(bin,active,file,index){
 const {model:m,ext}=await load(file),map=extract(m);
 if(!map)return {index,ext,skip:'no separate body and garment materials'};
 const r=rig(m),g=network(r),motion=walking?walkMotion(active,r,g):null;
 const clips=motion?{left:motion.poses[0],right:motion.poses[1]}:motions(active,r,g);
 const {sources,split,ranges}=map;
 const report={index,ext,ranges,stats:{}},tracks=[],data=[];
 if(motion)report.walk={width:motion.width,fps:24,trials:motion.trials.map(t=>t.stats)};
 for(const [name,frames] of Object.entries(clips)){
  const {matrices}=skin(r,g,frames);
  const {stats,...clip}=solve(bin,m,map,matrices,motion?24:0,stable?24:0);
  if(motion){
   const trial=motion.trials[tracks.length];
   const {groups,peaks}=breakdown(clip.frames,trial);
   stats.groups=groups;stats.peaks=clip.peaks=peaks;
  }
  const issues=[];
  if(stats.strain>=.15)issues.push('excess added strain');
  const before=stats.upper[0]+stats.lower[0],after=stats.upper[1]+stats.lower[1];
  if(before?after>=before:after>0)issues.push('no reduction in crossings');
  if(name!=='step'&&stats.end_delta_mm>=1)issues.push('unsettled after release');
  if(stable&&(stats.last_second_mm>=1||stats.hold_peak_mm>=1))issues.push('unstable final second or hold');
  if(motion)for(const layer of ['upper','lower']){
   if(stats[layer][1]>stats[layer][0])issues.push(layer+' crossings increased');
  }
  stats.issues=issues;
  console.log(index,name,stats.upper,stats.lower,stats.end_delta_mm,issues);
  report.stats[name]={...stats,frames:clip.frames};
  tracks.push(matrices);data.push(clip);
 }
 const camera=motion?.camera||{target:[0,r.height*.5,0],d:r.height*1.34};
 camera.outfit={ids:sources.slice(split),data};
 preview(out,index+'-outfit',m,camera,[...ranges.upper.materials,...ranges.lower.materials],...tracks,
  walking?'六步 · 左脚先行|六步 · 右脚先行':'抬手|屈腿|迈步',walking?24:20);
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-outfit-'));
 fs.mkdirSync(out,{recursive:true,mode:0o700});
 try{
  const build=name=>{
   const bin=path.join(tmp,name);
   exec(process.env.CXX||'clang++',['-std=c++17',name==='walk'?'-O2':'-O3','-Wall','-Wextra','-Werror',path.join(__dirname,name+'.cpp'),'-o',bin]);
   return bin;
  };
  const bin=build('outfit'),active=build(walking?'walk':'active'),reports=[];
  for(const file of process.argv.slice(walking?3:2))reports.push(await run(bin,active,file,reports.length+1));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2),{mode:0o600});
  check(reports.some(r=>!r.skip),'no suitable outfit');
  const failures=reports.flatMap(r=>Object.entries(r.stats||{}).flatMap(([name,s])=>
   s.issues.map(reason=>r.index+' '+name+': '+reason)));
  check(!failures.length,failures.join('\n'));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={solve,breakdown};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
