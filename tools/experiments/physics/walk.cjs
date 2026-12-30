'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,liverRegions,sub,len,check}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const {mapPose}=require('./active.cjs');
const preview=require('./preview.cjs');
const out=require('./output.cjs')('k641');
const mm=v=>Math.round(1e5*v)/100;
function walk(bin,width,first){
 const raw=exec(bin,[String(width),String(first)],{encoding:'utf8',maxBuffer:6e6});
 const rows=raw.trim().split('\n').map(l=>l.split(' ').map(Number));
 const [torque,power,depth,limit]=rows.pop();
 const test=(ok,reason)=>check(ok,'walk '+width+'/'+first+': '+reason);
 test(rows.length===2400&&rows.every(r=>r.length===71&&r.every(Number.isFinite)),'invalid state');
 const track=rows.map(r=>({t:r[0],k:r[1],load:r.slice(2,4),impulse:r.slice(4,6),com:r[6],yaw:r[7],
  p:Array.from({length:21},(_,j)=>r.slice(8+3*j,11+3*j))}));
 const peak=(a,f)=>Math.max(...a.map(f));
 const start=track[0],end=track.at(-1),tail=track.slice(-240);
 const stats={advance_mm:mm(end.p[0][2]-start.p[0][2]),com_mm:mm(end.com-start.com),
  drift_mm:mm(peak(tail,r=>len(sub(r.p[0],end.p[0])))),peak_yaw:peak(track,r=>Math.abs(r.yaw)),
  torque,power,depth_mm:mm(depth),limit_rad:limit,steps:[]};
 test(stats.advance_mm>900&&stats.com_mm>900&&end.k===6,'insufficient travel');
 test(tail.every(r=>r.load[0]>100&&r.load[1]>100)&&stats.drift_mm<4,'unstable finish');
 test(torque<=185.001&&power>=0&&depth<.008&&limit<.015,'physical bounds');
 let prev=start;
 for(let k=0;k<6;k++){
  const i=first^(k%2),j=1-i,foot=r=>r.p[11+8*i],support=r=>r.p[11+8*j];
  const part=track.filter(r=>r.k===k);
  const air=part.filter(r=>r.load[i]<1&&r.load[j]>250&&foot(r)[1]>.015);
  test(air.length>=36,'missing swing '+k);
  const landing=part.at(-1),base=support(prev);
  const d=foot(landing)[2]-support(landing)[2];
  const next=track.filter(r=>r.k===k+1);
  const accepted=next.findIndex(r=>r.load[i]>(k===5?150:300));
  const slide=peak(part.filter(r=>r.load[j]>100),r=>Math.hypot(support(r)[0]-base[0],support(r)[2]-base[2]));
  // Positive fore-aft impulse of the trailing foot after the lead foot touches.
  const transfer=part.slice(part.lastIndexOf(air.at(-1))+1).filter(r=>r.load[i]>1&&r.load[j]>1);
  const push=transfer.reduce((z,r)=>z+r.impulse[j],0);
  const s={side:i?'R':'L',lift_mm:mm(peak(air,r=>foot(r)[1])),lead_mm:mm(d),
   hip_mm:mm(landing.p[0][2]-prev.p[0][2]),slip_mm:mm(slide),push_Ns:+push.toFixed(3),
   swing_s:air.length/240,accepted_s:(track.indexOf(next[0])+1)/240};
  stats.steps.push(s);
  test(accepted>=0&&foot(landing)[1]<.02&&d>.14&&s.lift_mm>25,'bad step '+JSON.stringify(s));
  test(Number.isFinite(slide)&&slide<.015&&push>.05&&s.hip_mm>60,'support '+JSON.stringify(s));
  prev=landing;
 }
 return {stats,frames:track.filter((_,n)=>n%10===9)};
}
function walkMotion(bin,r,g){
 const width=Math.min(.20,Math.max(.10,len(sub(g.legs[0].a.r,g.legs[1].a.r))/2));
 const trials=[0,1].map(i=>walk(bin,width,i));
 const poses=trials.map(t=>t.frames.map(f=>mapPose(r,g,f.p)));
 const pelvis=g.id(r.trunk.pelvis)-1;
 poses.forEach((frames,i)=>{
  const dz=frames.at(-1)[pelvis][2]-frames[0][pelvis][2];
  check(dz>r.height*.3,'insufficient retargeted travel');
  trials[i].stats.render_pelvis_mm=mm(dz);
 });
 const gait=trials.map(t=>t.frames.map(f=>[f.k,Math.round(f.p[0][2]*100),...f.load.map(Math.round)]));
 const camera={target:[0,r.height*.5,poses[0].at(-1)[pelvis][2]*.5],d:r.height*1.72,walk:gait};
 return {width,trials,camera,poses};
}
async function run(bin,file,index){
 const {model,ext}=await load(file),r=rig(model),g=network(r);
 const {width,trials,camera,poses}=walkMotion(bin,r,g);
 const report={index,ext,width,trials:trials.map(t=>t.stats)};
 if(file){
  const skins=poses.map(a=>skin(r,g,a));
  const {byBone}=liverRegions(model);
  const highlight=[...new Set(skins[0].ids.flatMap(i=>[...byBone[i]]))];
  preview(out,index+'-walk',model,camera,highlight,...skins.map(s=>s.matrices),'连续六步 · 左脚先行|连续六步 · 右脚先行',24);
 }
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({...report,tracks:trials.map(t=>t.frames)}),{mode:0o600});
 console.log(index,ext,report.trials.map(t=>t.advance_mm));
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-walk-')),bin=path.join(tmp,'walk');
 fs.mkdirSync(out,{recursive:true,mode:0o700});
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'walk.cpp'),'-o',bin]);
  const bounds=[.10,.20].flatMap(w=>[0,1].map(i=>walk(bin,w,i).stats));
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({bounds,reports},null,2),{mode:0o600});
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={walkMotion};
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,320),e.status,e.stdout?.toString().split('\n').at(-2)?.slice(0,150));process.exitCode=1});
