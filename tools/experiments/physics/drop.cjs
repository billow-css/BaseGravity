'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync:exec}=require('node:child_process');
const {load,rig,liverFrame,liverRegions,check,sub}=require('./assets.cjs');
const {network,skin}=require('./body3.cjs');
const preview=require('./preview.cjs');
const out=require('./output.cjs')('k63');
function run(bin,r,g,pitch,roll,speed=0,mu=.65){
 const {nodes,arms,legs,rest,masses}=g;
 const id=q=>nodes.indexOf(q);
 const {pelvis,chest,waist,upper}=r.trunk;
 const links=r.links.filter(l=>l.k===1).map(({a,b})=>[id(a),id(b),.055]);
 r.tails.forEach((q,j)=>links.push([id(j?r.tails[j-1]:pelvis),id(q),.15]));
 if(r.tails.length)for(const q of [waist,...r.trunk.lower.slice(0,2)])links.push([id(q),id(r.tails[0]),.15]);
 // The massless bind point is now dynamic. Partition its parent's
 // existing mass rather than hanging the strand on a near-zero mass.
 const mass=masses.slice();
 if(r.tails.length){
  const p=id(pelvis),root=id(r.tails[0]);
  mass[root]=mass[p]*.36;mass[p]-=mass[root];
 }
 const radius=nodes.map(q=>Math.max(.008,q.radius));
 const rotated=rest.map(p=>{
  const [x,y,z]=sub(p,waist.p),h=y*Math.cos(pitch)-z*Math.sin(pitch);
  return [x*Math.cos(roll)-h*Math.sin(roll),x*Math.sin(roll)+h*Math.cos(roll),z*Math.cos(pitch)+y*Math.sin(pitch)];
 });
 const offset=.18-Math.min(...rotated.map((p,i)=>p[1]-radius[i]));
 const input=[[nodes.length,links.length,mu,id(waist),id(upper[3]),id(r.top),id(pelvis),id(chest),id(r.tails[0])],
  ...rotated.map(([x,y,z],j)=>[...rest[j],x,y+offset,z,speed,0,0,mass[j],radius[j]]),...links,
  ...[...arms,...legs].map(l=>[...[l.a,l.b,l.c,l.d].map(id),Number(l.isLeg)])].map(row=>row.join(' ')).join('\n');
 const rows=exec(bin,{input,encoding:'utf8',maxBuffer:8e6}).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
 const [first,fall,stretch,pen,hinge,cone,late,slide,support,earlySlide,earlySpeed]=rows.pop();
 check(rows.length===225&&rows.every(v=>v.length===nodes.length*3&&v.every(Number.isFinite)),'invalid fall');
 check([first,fall,stretch,pen,hinge,cone,late,slide,support,earlySlide,earlySpeed].every(Number.isFinite),'invalid metrics');
 const frames=rows.map(v=>nodes.map((_,j)=>v.slice(3*j,3*j+3)));
 const head=frames.at(-1)[id(r.top)][1];
 const metrics={first,fall,stretch:stretch*1000,pen:pen*1000,hinge,cone,late:late*1000,slide:slide*1000,
  slide10:earlySlide*1000,speed10:earlySpeed*1000,support,head};
 return {frames,metrics};
}
async function asset(bin,file,index){
 const {model,ext}=await load(file),r=rig(model),g=network(r);
 const cases={front:run(bin,r,g,.38,0),back:run(bin,r,g,-.38,0),side:run(bin,r,g,0,.5),
  skid:run(bin,r,g,1.45,0,.8),ice:run(bin,r,g,1.45,0,.8,0)};
 const stats=Object.fromEntries(Object.entries(cases).map(([k,v])=>[k,v.metrics]));
 console.log(index,ext);
 console.table(Object.fromEntries(Object.entries(stats).map(([k,s])=>[k,Object.fromEntries(
  Object.entries(s).map(([n,v])=>[n,+v.toFixed(4)]))])));
 for(const [name,s] of Object.entries(stats)){
  const context=ext+' '+index+' '+name;
  check(Math.abs(s.first-Math.sqrt(.36/9.81))<1/240&&s.fall<1e-7,context+' free fall');
  check(s.pen<.001&&Math.abs(s.support-1)<.01,context+' floor response');
  check(s.stretch<5&&s.hinge<2&&s.cone<4,context+' joint bounds');
  if(name==='ice')check([s.slide10,s.slide].every(v=>Math.abs(v-800*119/240)<.01),context+' unexpected friction');
  else {
   if(s.speed10>=50||s.slide10>=2)console.warn(context+' still moving at 10 s',s.slide10,s.speed10);
   check(s.late<50&&s.slide<2,context+' unsettled');
  }
 }
 if(file){
  const {matrices,ids}=skin(r,g,cases.front.frames),back=skin(r,g,cases.back.frames),side=skin(r,g,cases.side.frames);
  const camera=liverFrame([...cases.front.frames,...cases.back.frames,...cases.side.frames].flat(),640,640,r.height);
  const {byBone}=liverRegions(model);
  const highlight=[...new Set(ids.flatMap(i=>[...byBone[i]]))];
  preview(out,index,model,camera,highlight,matrices,back.matrices,side.matrices,'K6.3 · 前倾|K6.3 · 后倾|K6.3 · 侧倾',15);
 }
 const report={index,ext,stats};
 fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({...report,rest:g.rest,
  frames:Object.fromEntries(Object.entries(cases).map(([k,v])=>[k,v.frames]))}));
 return report;
}
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-k63-')),bin=path.join(tmp,'drop');
 fs.mkdirSync(out,{recursive:true});
 try{
  exec(process.env.CXX||'clang++',['-std=c++17','-O2','-Wall','-Wextra','-Werror',path.join(__dirname,'drop.cpp'),'-o',bin]);
  const reports=[];
  for(const file of [null,...process.argv.slice(2)])reports.push(await asset(bin,file,reports.length));
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(reports,null,2));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
