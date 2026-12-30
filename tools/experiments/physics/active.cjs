'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,liverFrame,liverRegions,sub,add,len,mul,check,swing,axes,applyR}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const preview=require('./preview.cjs');
const out=require('./output.cjs')('k645');
const modes=['idle','push','step','right','off','sit','kneel','fall'];
const diff=(a,b)=>len(sub(a,b));
const mid=(a,b)=>mul(add(a,b),.5);
function trial(bin,mode,width){
 const input=exec(bin,[mode,String(width)],{encoding:'utf8'});
 const rows=input.trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const [torque,power,depth,limit]=rows.pop();
 check(rows.length===260&&rows.every(v=>v.length===75&&v.every(Number.isFinite)),mode+' invalid state');
 const track=rows.map(v=>({phase:v[0],pitch:v[1],spine:v[2],vy:v[3],load:v.slice(4,12),
  p:Array.from({length:21},(_,i)=>v.slice(12+3*i,15+3*i))}));
 const first=track[0],last=track.at(-1),tail=track.slice(-20);
 const peak=f=>Math.max(...track.map(f));
 const test=(ok,msg)=>check(ok,mode+' '+width+' '+msg);
 const metrics={torque,power,depth_mm:depth*1000,limit_rad:limit,
  drift_mm:1000*Math.max(...tail.map(s=>diff(s.p[0],last.p[0]))),height:last.p[0][1]};
 test(torque<=185.001&&power>=0&&depth<.008&&limit<.015,'bounds '+JSON.stringify(metrics));
 if(mode==='off'){
  test(last.p[0][1]<.5,'passive collapse');
 }else{
  test(tail.every(s=>s.p[0][1]>.8&&Math.abs(s.pitch)<.09&&s.load[0]>100&&s.load[1]>100),
   'failed double support '+JSON.stringify(metrics));
  test(metrics.drift_mm<3,'drift');
 }
 if(mode==='push'||mode==='idle'){
  metrics.sway_mm=1000*peak(s=>diff(s.p[1],first.p[1]));
  test(last.phase===0&&(mode==='idle'?metrics.sway_mm<5:metrics.sway_mm>8),'push response');
  test(diff(first.p[0],last.p[0])<.012,'residual');
 }
 if(mode==='step'||mode==='right'){
  const i=Number(mode==='right'),foot=11+8*i;
  metrics.advance_mm=1000*(last.p[foot][2]-first.p[foot][2]);
  metrics.lift_mm=1000*peak(s=>s.p[foot][1]);
  test(track.some(s=>s.phase===2&&s.load[i]<1&&s.load[1-i]>300&&s.p[foot][1]>.015),'no load transfer');
  test(metrics.advance_mm>45&&last.phase===3,'no forward stride');
 }
 if(['sit','kneel','fall'].includes(mode)){
  const knee=mode==='kneel';
  const low=track.filter(s=>s.phase===1&&Math.abs(s.pitch)<.43&&
   (knee?s.load[2]+s.load[3]>100&&s.p[5][1]<.084:s.load[6]>100&&s.p[0][1]<.115));
  metrics.low_samples=low.length;
  test(low.length>=10&&last.phase===3,'missing low support or rise');
  if(mode==='fall')test(track.some(s=>s.load[7]>180&&s.pitch<-1.2&&s.p[3][1]<.18),'no back contact');
  metrics.rise_s=(track.findIndex(s=>s.phase===3)+1)/20;
  metrics.rise_vy=peak(s=>s.phase===3?s.vy:0);
  test(metrics.rise_vy<1.15,'launch');
 }
 return {metrics,track};
}
// Transfer orientations to authored lengths. Contact probes remain on the
// dynamics proxy, never read the rendered vertices as extra ground forces.
function mapPose(r,g,p){
 const {nodes,arms,legs}=g;
 const {waist,chest,pelvis,upper}=r.trunk;
 const base=mid(legs[0].a.r,legs[1].a.r);
 const size=(diff(legs[0].a.r,legs[0].b.r)+diff(legs[0].b.r,legs[0].c.r))/.75;
 const ankle=legs[0].c;
 const origin=add(mul(p[0],size),[0,ankle.radius-.095*size,0]);
 const step=(a,b,n)=>mul(sub(b,a),n/Math.max(1e-9,diff(a,b)));
 const low=swing(axes,[0,1,0],sub(p[20],p[0])),high=swing(axes,[0,1,0],sub(p[1],p[20]));
 const map=new Map();
 const lower=q=>add(origin,applyR(low,sub(q.r,base)));
 map.set(waist,lower(waist));map.set(pelvis,lower(pelvis));
 for(const q of [chest,upper[3],r.top,...arms.map(l=>l.a)])
  map.set(q,add(map.get(waist),applyR(high,sub(q.r,waist.r))));
 for(const q of r.tails)map.set(q,lower(q));
 for(let i=0;i<2;i++){
  const k=4+8*i;
  const leg=legs[i],arm=arms[i];
  map.set(leg.a,lower(leg.a));
  const link=(a,b,j)=>map.set(b,add(map.get(a),step(p[j],p[j+1],diff(a.r,b.r))));
  link(leg.a,leg.b,k);link(leg.b,leg.c,k+1);link(leg.c,leg.d,k+2);
  link(arm.a,arm.b,k+4);
  for(const q of [arm.c,arm.d])link(arm.b,q,k+5);
 }
 return nodes.map(q=>map.get(q));
}
async function run(bin,file,index){
 const {model,ext}=await load(file),r=rig(model),g=network(r);
 const width=Math.min(.20,Math.max(.10,diff(g.legs[0].a.r,g.legs[1].a.r)/2));
 const stats={},tracks={};
 for(const mode of modes){
  const {metrics,track}=trial(bin,mode,width);
  stats[mode]=metrics;tracks[mode]=track;
 }
 const report={index,ext,width,stats};
 console.log(index,ext,width,stats.step.advance_mm,stats.right.advance_mm,stats.kneel.rise_s);
 if(file){
  const {byBone}=liverRegions(model);
  for(const [key,clips,label] of [
   ['64',['step','right','push'],'左脚迈步|右脚迈步|轻推恢复'],
   ['65',['sit','kneel','fall'],'坐下与起身|跪下与起身|后倒与恢复']]){
   const frames=clips.map(k=>tracks[k].map(s=>mapPose(r,g,s.p)));
   const camera=liverFrame(frames.flat(2),640,640,r.height);
   const skins=frames.map(f=>skin(r,g,f));
   const highlight=[...new Set(skins[0].ids.flatMap(i=>[...byBone[i]]))];
   preview(out,index+'-'+key,model,camera,highlight,...skins.map(x=>x.matrices),label,20);
  }
 }
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({...report,tracks}),{mode:0o600});
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-active-')),bin=path.join(tmp,'active');
 fs.mkdirSync(out,{recursive:true});
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'active.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={trial,mapPose};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
