'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {deepStrictEqual,ok}=require('node:assert');
const files=process.argv.slice(2);
process.umask(0o077);
if(!files.length)throw Error('Supply at least one humanoid with separate body and clothing');
const base=path.resolve(__dirname,'../../../local');
fs.mkdirSync(base,{recursive:true,mode:0o700});
const dir=fs.mkdtempSync(path.join(base,'suite-'));
const env={...process.env,BG_LAB_RUN:path.basename(dir)};
const stages=[
 ['K0–K5','run','kernel-lab.json'],
 ['K6','assets','k6'],['K6.2','body3','k62'],['K6.3','drop','k63'],
 ['K6.4–5','active','k645'],['K6.4.1','walk','k641'],['K6.5.3','support','k653'],
 ['K6.6','support','k66','--tail'],['K6.6.2','cloth','k662'],['K6.6.3','garment','k663'],
 ['K6.6.4','outfit','k664'],['K6.6.5','outfit','k665','--stable'],['K6 combined','assembly','assembly']
];
const report={assets:files.length,stages:[],checks:[],passed:false};
const write=()=>fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(report,null,2),{mode:0o600});
const read=file=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
console.log(dir);
for(const [id,script,key,flag] of stages){
 const start=Date.now();
 const child=spawnSync(process.execPath,[path.join(__dirname,script+'.cjs'),...(flag?[flag]:[]),
  ...(script==='run'?[]:files)],{env,encoding:'utf8',maxBuffer:8e6});
 const file=key.endsWith('.json')?key:key+'/report.json';
 const stage={id,file,exit:child.status,seconds:(Date.now()-start)/1000,passed:child.status===0};
 report.stages.push(stage);
 if(child.stderr)process.stderr.write(child.stderr.slice(-1200));
 try{
  const result=read(file);
  if(script==='run')deepStrictEqual(result.native.map(r=>r.Hz),[60,120,240]);
  else{
   const rows=result.reports||result;
   const first=['k663','k664','k665'].includes(key)?1:0;
   deepStrictEqual(rows.map(r=>r.index),Array.from({length:files.length+1-first},(_,i)=>i+first));
   stage.skipped=rows.filter(r=>r.skip||r.skipped).map(r=>r.index);
   if(key==='k63')stage.slowAt10s=rows.flatMap(r=>Object.entries(r.stats)
    .filter(([name,s])=>name!=='ice'&&(s.slide10>=2||s.speed10>=50)).map(([name])=>[r.index,name]));
  }
 }catch(e){stage.passed=false;stage.error=e.message.slice(0,250)}
 console.log(id,stage.passed?'PASS':'FAIL',stage.seconds,stage.error||'');
 write();
}
function cross(name,test){
 try{test();report.checks.push({name,passed:true})}
 catch(e){report.checks.push({name,passed:false,error:e.message.slice(0,300)})}
}
cross('walk and outfit share the same gait and phase boundaries',()=>{
 const walk=read('k641/report.json').reports;
 for(const r of read('k665/report.json')){
  if(r.skip)continue;
  const original=read('k641/'+r.index+'.json');
  deepStrictEqual(walk[r.index].trials,r.walk.trials);
  for(const [i,side] of ['left','right'].entries()){
   const s=r.stats[side],track=original.tracks[i];
   ok(track.length===240&&s.frames.length===track.length&&s.groups.length===7);
   for(const [k,g] of s.groups.entries()){
    const part=s.frames.filter((_,j)=>track[j].k===k);
    ok(part.length===g.end-g.start+1&&track[g.start-1].k===k&&track[g.end-1].k===k);
    for(const [j,layer] of ['upper','lower'].entries())
     deepStrictEqual(g[layer],[j,j+2].map(col=>part.reduce((sum,f)=>sum+f[col],0)));
   }
  }
 }
});
cross('assembly uses fitted support, tail, garment and outfit on the same asset',()=>{
 const tail=read('k66/report.json'),patch=read('k663/report.json'),outfit=read('k665/report.json');
 for(const r of read('assembly/report.json')){
  ok(!r.issues.length);
  deepStrictEqual(!!r.tail,!!tail[r.index].stats.sit.tail);
  deepStrictEqual(r.ext,tail[r.index].ext);
  if(!r.index)continue;
  deepStrictEqual(r.patch,patch[r.index-1].vertices||0);
  deepStrictEqual(r.outfit,!outfit[r.index-1].skip);
  for(const s of Object.values(r.stats))ok(s.on.loaded&&s.off.loaded&&!!s.outfit===r.outfit);
 }
});
report.passed=[...report.stages,...report.checks].every(x=>x.passed);
write();
console.log(report.checks);
if(!report.passed)process.exitCode=1;
