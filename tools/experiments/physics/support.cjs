'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,liverRegions,liverFrame,check,len,sub,add,mul}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const {drape}=require('./tail-playback.cjs');
const preview=require('./preview.cjs');
const coupled=process.argv[2]==='--tail';
const out=require('./output.cjs')(coupled?'k66':'k653');
const dist=(a,b)=>len(sub(a,b));
const {fit,chainInput,frame}=require('../../../engine/physics/world/world-map.js')(require('./assets.cjs'));
function chatter(frames){
 const last=frames.slice(-30);
 return 1000*Math.max(...last.slice(2).flatMap((f,k)=>f.map((v,j)=>
  len(sub(sub(v,last[k+1][j]),sub(last[k+1][j],last[k][j]))))));
}
function simulate(bin,shape,mode,contact,chain=[],arm=true){
 const n=chain.length,args=[mode,contact?'on':'off'];
 if(n)args.push(arm?'tail':'skip-arm');
 const input=[...Object.values(shape),n,...chain.flat()].join(' ');
 const rows=exec(bin,args,{input,encoding:'utf8',maxBuffer:4*1024*1024}).trim().split('\n')
  .map(l=>l.trim().split(/\s+/).map(Number));
 const metrics=rows.pop();
 check(metrics.length===(n?11:6)&&metrics.every(Number.isFinite)&&rows.length===180&&
  rows.every(a=>a.length===82+3*n&&a.every(Number.isFinite)),mode+' bad frame');
 const [power,ground,limit,self,impulse,swing]=metrics;
 const track=rows.map(a=>({load:a.slice(0,8),p:Array.from({length:23},(_,i)=>a.slice(8+3*i,11+3*i)),
  release:a[77],pitch:a[78],spread:a[79],roll:a[80],yaw:a[81],tail:n?Array.from({length:n},(_,i)=>a.slice(82+3*i,85+3*i)):undefined}));
 const last=track.at(-1),tail=track.slice(-30);
 const drift=1000*Math.max(...tail.map(s=>dist(s.p[0],last.p[0])));
 const stats={power,ground_mm:1000*ground,limit,self_mm:1000*self,impulse,swing,drift_mm:drift};
 if(n){
  const [stretch,depth,below,root_Ns,arm_Ns]=metrics.slice(6);
  stats.tail={stretch_mm:stretch*1000,depth_mm:depth*1000,below_mm:below*1000,root_Ns,arm_Ns,
   chatter_mm:chatter(track.map(s=>s.tail))};
  check(root_Ns>0&&stretch<.006&&below<.003&&stats.tail.chatter_mm<1,
   mode+' tail bounds '+JSON.stringify(stats.tail));
  if(arm)check(depth<.01,mode+' tail overlap '+JSON.stringify(stats.tail));
 }
 if(contact){
  const test=(ok,label)=>check(ok,mode+' '+label+' '+JSON.stringify(stats));
  test(ground<.008&&self<.004&&limit<.015&&power<480,'bounds');
  if(mode==='off'){
   stats.hip_mm=last.p[0][1]*1000;
   test(tail.every(s=>s.p[0][1]<.18&&s.p[1][1]<.20&&s.load[6]>10&&Math.abs(s.pitch)>.7),'passive support');
  }
  else{
   test(drift<3&&tail.every(s=>s.release>.9&&Math.abs(s.pitch)<.22),'settle');
   test(tail.every(({load:l})=>(mode==='sit'||mode==='sweep')?l[6]>150&&l[0]+l[1]>20:
    mode==='kneel'?l[2]>30&&l[3]>30&&l[0]+l[1]>30:l[0]>120&&l[1]>120),'support');
   test(Math.max(...track.map(s=>Math.abs(s.roll)))>.0001,'lateral response');
  }
 }
 return {track,stats};
}
async function run(bin,file,index){
 const {model,ext}=await load(file),r=rig(model),g=network(r),shape=fit(r,g);
 const stats={},tracks={},chain=coupled?chainInput(r,g):[];
 for(const mode of ['idle','sit','kneel','off','press']){
  const {track,stats:m}=simulate(bin,shape,mode,true,chain);
  stats[mode]=m;tracks[mode]=track;
  if(mode==='press'){
   const control=simulate(bin,shape,mode,false,chain);
   m.free_mm=control.stats.self_mm;
   check(m.impulse>0&&m.free_mm>m.self_mm+.01,'no measurable self-contact '+JSON.stringify(m));
   tracks.free=control.track;
  }
  console.log(index,mode,...[m.self_mm,m.drift_mm,m.power,m.free_mm].map(v=>v?.toFixed(3)||''));
 }
 if(chain.length){
  const old=simulate(bin,shape,'off',true);
  const poses=old.track.map(s=>frame(r,g,s.p));
  drape(r,g,poses,old.track);
  stats.off.tail.previous_mm=chatter(poses.map(f=>f.slice(r.body.length)));
  tracks.old=old.track.map((s,i)=>({...s,tail:poses[i].slice(r.body.length)}));
  const sweep=simulate(bin,shape,'sweep',true,chain);
  const control=simulate(bin,shape,'sweep',true,chain,false);
  const m=sweep.stats.tail;
  m.handChange_mm=1000*Math.max(...sweep.track.map((s,i)=>dist(s.p[10],control.track[i].p[10])));
  console.log('sweep',m);
  check(m.arm_Ns>.01&&control.stats.tail.arm_Ns===0&&m.handChange_mm>.1,'no hand response');
  stats.sweep=sweep.stats;tracks.sweep=sweep.track;
 }
 if(file){
  const {byBone}=liverRegions(model);
  for(const [name,clips,label] of [
   ['support',['sit','kneel','idle'],'坐姿承重|跪姿承重|站立泄力'],
   ['contact',['press','free','off'],'手臂自碰撞开|手臂自碰撞关|关闭肌肉'],
   ...(chain.length?[['tail',['off','old','sweep'],'双向 · 停驱落地|旧版 · 单向跟随|尾尖牵向手掌再松开']]:[])]){
   const frames=clips.map(k=>{
    const poses=tracks[k].map(s=>frame(r,g,s.p));
    if(chain.length){
     for(const [i,f] of poses.entries())f.splice(r.body.length,chain.length,...tracks[k][i].tail);
     return poses;
    }
    const tail=drape(r,g,poses,tracks[k]);
    if(tail&&stats[k])stats[k].tail=tail;
    return poses;
   });
   const camera=liverFrame(frames.flat(2),640,640,r.height);
   const skins=frames.map(f=>skin(r,g,f));
   const highlight=[...new Set(skins[0].ids.flatMap(i=>[...byBone[i]]))];
   preview(out,index+'-'+name,model,camera,highlight,...skins.map(x=>x.matrices),label,30);
  }
 }
 const report={index,ext,shape,stats};
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({...report,tracks}),{mode:0o600});
 return report;
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-support-')),bin=path.join(tmp,'support');
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'support.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(coupled?3:2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={fit,chainInput,frame,chatter};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
