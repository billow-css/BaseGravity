'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,liverFrame,liverRegions,swing,axes,applyR,sub,add,len,mul,check,compare}=require('./assets.cjs');
const preview=require('./preview.cjs');
const out=require('./output.cjs')('k62');
function network(r){
 const nodes=[...r.body,...r.tails],id=q=>nodes.indexOf(q)+1;
 const edges=[],arms=r.limits.filter(l=>!l.isLeg),legs=r.limits.filter(l=>l.isLeg);
 const link=(a,b,k,c,axial=0)=>{
  check(id(a)&&(!b||id(b)),'missing endpoint');
  edges.push([id(a),id(b),k,c,axial,Number(!b)]);
 };
 const armNodes=new Set(arms.flatMap(l=>[l.b,l.c,l.d]));
 for(const {a,b,k} of r.links)if(k===1){
  const arm=armNodes.has(a)||armNodes.has(b);
  link(a,b,arm?180:680,arm?25:175,45000);
 }
 for(const leg of legs)for(const q of [leg.c,leg.d])link(q,null,18000,160);
 const {pelvis}=r.trunk;
 if(r.tails.length){
  link(r.tails[0],pelvis,15000,120);
  r.tails.slice(1).forEach((q,j)=>{
   link(q,r.tails[j],130,5,18000);
   link(q,pelvis,36*q.mass,10*q.mass);
  });
 }
 const rest=nodes.map(q=>q.p.slice());
 const masses=nodes.map(q=>r.body.includes(q)?1/q.w:Math.max(.01,q.mass));
 return {nodes,id,edges,arms,legs,rest,masses};
}
function trial(bin,r,g,grab,offset){
 const {nodes,id,edges,arms,legs,rest,masses}=g;
 const target=i=>{
  const t=Math.min(1,Math.max(0,(i-120)/120));
  return add(rest[id(grab)-1],mul(offset,t*t*(3-2*t)));
 };
 const input=[[nodes.length,edges.length,id(grab)],...rest.map((p,i)=>[...p,masses[i]]),...edges,
  ...Array.from({length:720},(_,i)=>target(i))].map(row=>row.join(' ')).join('\n');
 const lines=exec(bin,{input,encoding:'utf8',maxBuffer:8e6}).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const [error,stretch,late,force]=lines.pop();
 check(lines.length===90&&lines.every(v=>v.length===3*nodes.length&&v.every(Number.isFinite)),'invalid trajectory');
 const frames=lines.map(v=>nodes.map((_,j)=>v.slice(3*j,3*j+3)));
 const delta=(f,q)=>sub(f[id(q)-1],rest[id(q)-1]);
 const peak=q=>1000*Math.max(...frames.map(f=>len(delta(f,q))));
 const side=grab===arms[1].c?1:0;
 const stats={grab:peak(grab),depth:1000*Math.max(...frames.map(f=>Math.abs(delta(f,grab)[2]))),
  shoulder:peak(arms[side].a),other:peak(arms[1-side].c),head:peak(r.top),waist:peak(r.trunk.waist),
  pelvis:peak(r.trunk.pelvis),knee:peak(legs[side].b),feet:Math.max(...legs.map(l=>peak(l.c))),
  end:1000*Math.max(...nodes.map(q=>len(delta(frames.at(-1),q)))),
  stretch:1000*stretch,late_mm_s:late*1000,support_N:force,error_Ns:error};
 return {stats,frames,target};
}
const {rotations}=require('../../../engine/physics/world/world-map.js')(require('./assets.cjs'));
function skin(r,g,frames,basis=null){
 const {nodes,rest}=g;
 const ids=[],specs=new Set(r.active.filter(Boolean));
 const {waist,pelvis,torso,hips}=r.trunk;
 const attached=new Map();
 for(const chain of r.chains)if(!nodes.includes(chain.nodes[0]))
  for(const spec of chain.bones)attached.set(spec,chain.base);
 const resolve=s=>attached.get(s)||s;
 r.active.forEach((s,i)=>{if(s&&nodes.includes(resolve(s).a))ids.push(i)});
 const matrices=frames.map(f=>{
  nodes.forEach((q,i)=>q.p=f[i]);
  const lower=hips(),chest=torso();
  const local=basis&&rotations(r,g,basis);
  const matrix=spec=>{
   const s=resolve(spec);
   if(!s||!nodes.includes(s.a)||!nodes.includes(s.b))return null;
   const rot=s.a===waist&&s.b===pelvis?lower:local?.get(s.a)||
    (s.a===waist?chest:swing(axes,sub(s.b.r,s.a.r),sub(s.b.p,s.a.p)));
   const shift=sub(s.a.p,applyR(rot,s.a.r));
   return [...rot[0],0,...rot[1],0,...rot[2],0,...shift,1];
  };
  const fallback=matrix({a:waist,b:pelvis});
  const map=new Map([...specs].map(s=>[s,matrix(s)]));
  const m=new Float32Array(r.active.length*16);
  r.active.forEach((s,i)=>m.set(map.get(s)||fallback,16*i));
  check(m.every(Number.isFinite),'skin');
  return m;
 });
 nodes.forEach((q,i)=>q.p=rest[i].slice());
 return {ids,matrices};
}
async function run(bin,file,index){
 const {model,ext}=await load(file),r=rig(model),g=network(r);
 const wrist=g.arms[0].c;
 const cases={rest:trial(bin,r,g,wrist,[0,0,0]),front:trial(bin,r,g,wrist,[.07,.06,.21]),
  back:trial(bin,r,g,g.arms[1].c,[-.07,-.06,-.21])};
 if(r.tails.length>1){
  const pull=[.12,.06,.08];
  cases.tail=trial(bin,r,g,r.tails.at(-1),pull);
  // Replace only tail-to-pelvis rows with world anchors at the same rest offsets.
  const edges=g.edges.map(([a,b,...coeff])=>[a,a>r.body.length&&b===g.id(r.trunk.pelvis)?0:b,...coeff]);
  cases.isolated=trial(bin,r,{...g,edges},r.tails.at(-1),pull);
 }
 const stats=Object.fromEntries(Object.entries(cases).map(([k,v])=>[k,v.stats]));
 console.log(index,ext);
 console.table(Object.fromEntries(Object.entries(stats).map(([k,s])=>[k,Object.fromEntries(
  Object.entries(s).map(([n,v])=>[n,+v.toFixed(3)]))])));
 for(const [name,s] of Object.entries(stats)){
  if(name==='rest'){check(s.grab<1e-5&&s.end<1e-5,'idle drift');continue}
  if(name==='isolated'){
   check(s.grab>10&&s.pelvis<1e-5&&s.waist<1e-5&&s.support_N<1e-5,'isolated tail moved body');
   continue;
  }
  check(s.feet<3&&s.knee>.05&&s.head>.05&&s.other>.05&&s.shoulder>.05&&s.waist>.05,'body response');
  check(s.grab>10&&s.depth>1&&s.pelvis>.05&&s.support_N>.05,'missing transfer '+name);
  check(s.stretch<5&&s.end<10&&s.late_mm_s<50,'recovery '+name);
 }
 const {matrices,ids}=skin(r,g,cases.front.frames);
 const old=compare(r,{target:cases.front.target,rest:[wrist.p.slice()]});
 const camera=liverFrame(r.P.map(q=>q.p),640,640,r.height);
 const {byBone}=liverRegions(model);
 const highlight=[...new Set(ids.flatMap(i=>[...byBone[i]]))];
 if(file)preview(out,index,model,camera,highlight,matrices,old.frames,'2.0 · 三维全身');
 const report={index,ext,nodes:g.nodes.length,edges:g.edges.length,stats};
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({...report,rest:g.rest,edges:g.edges,
  frames:Object.fromEntries(Object.entries(cases).map(([k,v])=>[k,v.frames])),baseline:old.points}));
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-k62-')),bin=path.join(tmp,'body3');
 fs.mkdirSync(out,{recursive:true});
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'body3.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await run(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={network,skin};
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
