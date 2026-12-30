'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,check,sub,len,liverFrame}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const {fit,chainInput,frame,chatter}=require('./support.cjs');
const panel=require('./garment-map.cjs');
const {extract}=require('./outfit-map.cjs');
const {solve}=require('./outfit.cjs');
const preview=require('./preview.cjs');
const out=require('./output.cjs')('assembly');
const {setup}=require('../../../engine/physics/world/world-map.js')(require('./assets.cjs'));
function trial(bin,mode,shape,tail,patch,feedback){
 const input=setup(shape,tail,patch);
 const lines=exec(bin,[mode,feedback?'on':'off'],{input,encoding:'utf8',maxBuffer:4e6})
  .trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const metrics=lines.pop();
 check(metrics.length===14&&metrics.every(Number.isFinite)&&lines.length===144&&
  lines.every(row=>row.length===80+3*tail.length&&row.every(Number.isFinite)),'invalid assembly state');
 const [ground,limit,arm,armNs,power,rootNs,stretch,depth,below,core,overlap,strain,penetration,edge]=metrics;
 const frames=lines.map(row=>({
  reaction:row.slice(0,2),release:row[2],load:row.slice(3,11),
  p:Array.from({length:23},(_,j)=>row.slice(11+j*3,14+j*3)),
  tail:tail.map((_,j)=>row.slice(80+j*3,83+j*3))
 }));
 const end=frames.slice(-24);
 const drift_mm=1000*Math.max(...end.map(f=>len(sub(f.p[0],end.at(-1).p[0]))));
 const loaded=end.every(({load:l,release})=>release>.9&&
  (mode==='sit'?l[6]>150&&l[0]+l[1]>20:l[2]>30&&l[3]>30&&l[0]+l[1]>30));
 const avg=(j,k)=>frames.slice(k,k+8).reduce((v,f)=>v+f.reaction[j],0)/8;
 const stats={ground,limit,arm,armNs,power,rootNs,stretch,depth,below,core,overlap,strain,penetration,edge,
  drift_mm,loaded,cloth_N:avg(0,33),patch_N:avg(1,72),tail_mm:tail.length?chatter(frames.slice(-30).map(f=>f.tail)):null};
 const issues=[];
 if(!loaded||drift_mm>=3||ground>=.008||limit>=.015||arm>=.004||power>=480)issues.push('support');
 if(tail.length&&(!(rootNs>0)||stretch>=.006||depth>=.01||below>=.003||stats.tail_mm>=1))issues.push('tail');
 if(core>=.00005||overlap>=.00005||strain>=.24||penetration>=.0001||edge>.15)issues.push('material');
 if(Math.abs(stats.cloth_N+(feedback?6:0))>=.5||Math.abs(stats.patch_N-(feedback&&patch?10:0))>=.5)
  issues.push('force');
 return {frames,stats,issues};
}
async function run(bins,file,index){
 const {model:m,ext}=await load(file),r=rig(m),g=network(r);
 const shape=fit(r,g),tail=chainInput(r,g),patch=panel(m,r),map=extract(m);
 const report={index,ext,tail:tail.length,patch:patch?.nodes.length||0,outfit:!!map,stats:{},issues:[]};
 const poses=[],tracks=[],data=[],loads=[];
 for(const mode of ['sit','kneel']){
  const simulate=on=>trial(bins.assembly,mode,shape,tail,patch,on);
  const a=simulate(true),b=simulate(false);
  const delta=(lo,hi)=>1000*Math.max(...a.frames.slice(lo,hi).map((f,i)=>len(sub(f.p[1],b.frames[i+lo].p[1]))));
  const stats=report.stats[mode]={on:a.stats,off:b.stats,cloth_response_mm:delta(23,51),patch_response_mm:patch?delta(62,90):null};
  const issues=[...a.issues,...b.issues.map(s=>'control '+s)];
  loads.push(a.frames.map((v,i)=>[...v.reaction,1000*len(sub(v.p[1],b.frames[i].p[1])),
   mode==='sit'?v.load[6]:v.load[2]+v.load[3]]));
  if(stats.cloth_response_mm<.25||patch&&stats.patch_response_mm<.25)issues.push('missing body response');
  const f=a.frames.map(v=>{
   const nodes=frame(r,g,v.p);
   nodes.splice(r.body.length,tail.length,...v.tail);
   return nodes;
  });
  poses.push(f);
  const {matrices}=skin(r,g,f);
  tracks.push(matrices);
  if(map){
   const {stats:s,...clip}=solve(bins.outfit,m,map,matrices,24,24);
   stats.outfit=s;data.push(clip);
   const before=s.upper[0]+s.lower[0],after=s.upper[1]+s.lower[1];
   if(s.last_second_mm>=1||s.hold_peak_mm>=1||s.strain>=.15||s.upper[1]>s.upper[0]||
    s.lower[1]>s.lower[0]||(before>0&&after>=before))issues.push('outfit');
  }
  report.issues.push(...issues.map(s=>mode+': '+s));
  console.log(index,mode,issues,stats.cloth_response_mm,stats.patch_response_mm);
 }
 if(file){
  const camera=liverFrame(poses.flat(2),640,640,r.height),highlight=[];
  camera.assembly={loads,patch:!!patch};
  if(map){
   camera.outfit={ids:map.sources.slice(map.split),data};
   highlight.push(...map.ranges.upper.materials,...map.ranges.lower.materials);
  }
  const label=patch?'压入再斜拉':'衣片压入';
  preview(out,index+'-assembly',m,camera,highlight,...tracks,'坐姿 · '+label+'|跪姿 · '+label,24);
 }
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-assembly-'));
 fs.mkdirSync(out,{recursive:true,mode:0o700});
 try{
  const bins={},reports=[];
  for(const name of ['assembly','outfit']){
   bins[name]=path.join(tmp,name);
   exec(process.env.CXX||'clang++',['-std=c++17','-O3','-Wall','-Wextra','-Werror',path.join(__dirname,name+'.cpp'),'-o',bins[name]]);
  }
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bins,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2),{mode:0o600});
  check(reports.some(r=>r.outfit&&r.patch),'missing real garment');
  check(reports.every(r=>!r.issues.length),'assembly failed');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={setup};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
