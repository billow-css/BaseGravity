'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync:exec}=require('node:child_process');
const {read,kernel}=require('../../../tests/fixtures/kernel.cjs');
const {glb}=require('../../../tests/fixtures/fixtures.cjs');
const preview=require('./preview.cjs');
const {neckLimits,rig,parsePMX,liverRegions,liverFrame,swing,axes,applyR,sub,add,len,mul}=
 new Function([kernel(),read('engine/formats/pmx/pmx'),read('src/liver/liver'),'const swing=(()=>{'+read('engine/physics/js/rig/pose')+'\nreturn swing})();',
 'return {neckLimits,rig,parsePMX,liverRegions,liverFrame,swing,axes,applyR,sub,add,len,mul}'].join('\n'))();
global.window={};global.self=global;
// Geometry-only import. Never decode textures in the node process.
global.createImageBitmap=async()=>({width:1,height:1,close(){}});
require('../../../runtime/loaders/loaders.js');
const out=require('./output.cjs')('k6');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const dist=(a,b)=>len(sub(a,b));
async function load(file){
 const fixture=!file,ext=fixture?'glb':path.extname(file).slice(1).toLowerCase();
 check(['pmx','vrm','glb'].includes(ext),'Expected PMX, VRM or GLB');
 const bytes=fixture?glb(0,{jointName:key=>key}):fs.readFileSync(file);
 if(ext==='pmx')return {model:parsePMX(Uint8Array.from(bytes).buffer,true),ext};
 const {model,avatar}=await window.readAsset(new File([bytes],'asset.'+ext));
 check(avatar,'Static mesh, no humanoid binding');
 return {model,ext};
}
function solve(bin,nodes,tail){
 const rest=nodes.map(q=>q.p.slice()),tip=rest.at(-1);
 const delta=sub(tip,rest[0]),side=Math.sign(delta[0])||1;
 const target=i=>{
  const t=Math.min(1,Math.max(0,(i-120)/120)),s=t*t*(3-2*t);
  const angle=-side*.38*s,c=Math.cos(angle),d=Math.sin(angle);
  return tail?add(tip,[.06*s,.02*s,0]):add(rest[0],
    [c*delta[0]-d*delta[1],d*delta[0]+c*delta[1],delta[2]]);
 };
 const input=[nodes.length,Number(tail),...nodes.map((q,j)=>[...rest[j].slice(0,2),
  j===0?2:tail?Math.max(.001,q.mass):j===1?.36:.24].join(' ')),
  ...Array.from({length:720},(_,i)=>target(i).slice(0,2).join(' '))].join('\n');
 const frames=exec(bin,{input,encoding:'utf8'}).trim().split('\n').map(line=>{
  const v=line.trim().split(/\s+/).map(Number);
  check(v.length===nodes.length*2&&v.every(Number.isFinite),'bad native frame');
  return rest.map((p,j)=>[v[2*j],v[2*j+1],p[2]]);
 });
 check(frames.length===90,'frame count');
 const lengths=rest.slice(1).map((p,j)=>dist(p,rest[j]));
 const peak=Math.max(...frames.map(f=>dist(f.at(-1),tip)));
 const end=dist(frames.at(-1).at(-1),tip);
 const stretch=Math.max(...frames.flatMap(f=>lengths.map((l,j)=>Math.abs(dist(f[j],f[j+1])-l))));
 check(peak>.001&&end<.01&&stretch<.015,'chain outside budget '+JSON.stringify({peak,end,stretch}));
 return {nodes,rest,frames,target,metrics:{nodes:rest.length,peak_mm:peak*1000,end_mm:end*1000,stretch_mm:stretch*1000}};
}
function matrixSet(r,chains,arm){
 const bindings=new Map();
 for(const chain of chains)chain.nodes.slice(0,-1).forEach((q,j)=>bindings.set(q,{chain,j}));
 const ids=[];
 r.active.forEach((spec,i)=>{if(bindings.has(spec?.a)||spec===arm.tip)ids.push(i)});
 check(ids.length>0,'no bound bones');
 const base=r.skin().slice();
 const frames=Array.from({length:90},(_,k)=>{
  const m=base.slice();
  for(const id of ids){
   const spec=r.active[id],hand=spec===arm.tip;
   const {chain,j}=bindings.get(hand?arm.b:spec.a);
   const p=chain.frames[k],a=chain.rest;
   const rot=swing(axes,sub(a[j+1],a[j]),sub(p[j+1],p[j]));
   const shift=sub(p[hand?j+1:j],applyR(rot,spec.a.r));
   m.set([...rot[0],0,...rot[1],0,...rot[2],0,...shift,1],16*id);
  }
  check(m.every(Number.isFinite),'invalid skin');
  return m;
 });
 return {ids,frames};
}
function compare(r,chain){
 const limb=r.limits.find(l=>!l.isLeg),frames=[],points=[];
 for(const q of r.body)if(![limb.b,limb.c,limb.d].includes(q))r.pose.fixed.set(q,q.p.slice());
 for(let i=0;i<360;i++){
  const drag=i>=60&&i<180?{a:limb.c,target:chain.target(i*2)}:null;
  r.step(1/120,9.8,drag);
  if(i%4===3){
   const m=r.skin().slice();
   check(m.every(Number.isFinite),'invalid baseline');
   frames.push(m);
   points.push([limb.a,limb.b,limb.c].map(q=>q.p.slice()));
  }
 }
 r.reset();
 check(!r.pose.fixed.size&&dist(limb.c.p,chain.rest.at(-1))<1e-6,'1.x reset');
 return {frames,points};
}
async function run(bin,file,index){
 const {model,ext}=await load(file);
 const r=rig(model),arm=r.limits.find(l=>!l.isLeg);
 const chains=[solve(bin,[arm.a,arm.b,arm.c],false)];
 if(r.tails.length>1)chains.push(solve(bin,r.tails,true));
 const {ids,frames}=matrixSet(r,chains,arm);
 const {regions,byBone}=liverRegions(model);
 const highlight=[...new Set(ids.flatMap(id=>[...byBone[id]]))];
 const camera=liverFrame(r.P.map(q=>q.p),640,640,r.height);
 check(camera&&regions.size,'Liver mapping');
 const old=compare(r,chains[0]);
 const report={index,ext,fixture:!file,bones:model.bones.length,vertices:model.nv,regions:regions.size,
  bound:ids.length,highlight,arm:chains[0].metrics,tail:chains[1]?.metrics??null};
 const data={...report,arm2:chains[0].frames,tail2:chains[1]?.frames,arm1:old.points};
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify(data));
 if(file)preview(out,index,model,camera,highlight,frames,old.frames);
 console.log(report);
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-k6-')),bin=path.join(tmp,'asset');
 fs.mkdirSync(out,{recursive:true});
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'asset.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={neckLimits,load,rig,liverFrame,liverRegions,swing,axes,applyR,sub,add,len,mul,check,compare};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
