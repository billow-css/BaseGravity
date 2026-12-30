'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {asset,engine}=require('./sandbox-engine.cjs');
const defaultHz=60;
const cases={
 lead:[5,t=>[0,0,.57*t]],
 right:[11,t=>[0,0,.57*t]],
 chest:[1,t=>[0,0,.25*Math.min(1,t/.3)]],
 side:[5,t=>[.5*Math.min(1,t/.3),0,0]],
 mirror:[11,t=>[-.5*Math.min(1,t/.3),0,0]],
 fast:[5,t=>[0,.12,.57*t]],
 zig:[5,t=>[.48*Math.sin(2*Math.PI*t),0,.12]],
 light:[5,t=>[.07*Math.min(1,t/.3),0,.04]]
};
// Positive lateral coordinates correspond to the left arm at spawn.
const lateral={},longitudinal={};
for(const [arm,id] of [['left',5],['right',11]]){
 for(const sign of [-1,1]){
  longitudinal[arm+(sign>0?'Forward':'Back')]=[id,t=>[0,0,sign*.57*t]];
  const key=arm+(sign>0?'Plus':'Minus');
  lateral[key]=[id,t=>[sign*.57*t,0,0]];
  // Horizontal pointer travel at fixed depth in the default standing view.
  const yaw=.23;
  lateral[key+'View']=[id,t=>[sign*.57*t*Math.cos(yaw),0,-sign*.57*t*Math.sin(yaw)]];
 }
}
const fields='tx ty tz px py pz rx ry rz fx fy fz limits work braceNm braceWork motorWork stopImpulse stopWork projection slip leftN rightN hipY yaw roll pitch';
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const coordinated=process.argv.includes('--coordinated');
if(coordinated)process.argv.splice(process.argv.indexOf('--coordinated'),1);
const out=path.join(__dirname,'../../../local/k64',coordinated?'coordinated':'traction');
async function trial(bin,model,name,profile,brace,dir,hz=defaultHz){
 const side=Object.hasOwn(lateral,name);
 const step=240/hz,duration=side?4:(name==='lead'||name==='right'||Object.hasOwn(longitudinal,name))?6:2;
 const direct=profile!=='old',predictive=profile==='plan',responsive=predictive||profile==='response',[id,delta]=lateral[name]??longitudinal[name]??cases[name];
 let batch,start,stop,waist,release,steps=0,atRelease=0,peak=0,maxForce=0,bracePeak=0,low=Infinity,firstLoss=null;
 let work=0,slip=0,assistWork=0,impulse=0,limitSteps=0,prior=[0,0,0],count=0;
 let afterPeak=0,lastLanding=null,firstFall=null,referenceY,waistStart;
 const tail=[],raw=[fields];
 const e=engine(bin,{...model,pose(line,live,planning){
  const parts=line.split('|'),pose=parts.pop();
  batch=parts.map(s=>s.split(' ').map(Number));
  return model.pose(pose,live,planning);
 }});
 try{
  for(let i=0;i<=(4+duration)*hz;i++){
   const t=i/hz-1,held=t>0&&t<=duration;
   const target=held?start.map((v,j)=>v+delta(t)[j]):[0,0,0];
   // The first four steps are identical at all rates. Warm up for 244
   // physics ticks so changing input cadence cannot change the start time.
   const advance=i?step:4;
   const b=await e.advance({mode:i?null:'idle',steps:advance,adaptive:true,direct,brace,responsive,predictive,planner:coordinated&&predictive?2:0,
    id:held?id:-1,target,drive:true,press:false,gain:1});
   const v=new Float32Array(b.buffer,b.byteOffset,b.length/4);
   const p=k=>Array.from(v.slice(13+k*3,16+k*3));
   assert.equal(v[0],i*step+4);
   assert.equal(batch.length,advance);
   if(!t){start=p(id);waistStart=p(0);referenceY=batch.at(-1)[23]}
   waist=p(0);
   if(t>duration){
    afterPeak=Math.max(afterPeak,dist(waist,stop));
    if(v.at(-2)>steps)lastLanding=t-duration;
    if(t>=duration+2.5)tail.push(waist);
   }
   steps=v.at(-2);
   if(held){
    const gap=dist(target,p(id));
    peak=Math.max(peak,gap);
    if(t===duration){release=gap;stop=waist;atRelease=steps}
   }
   for(const a of batch){
    assert.equal(a.length,27);
    assert(a.every(Number.isFinite));
    raw.push(a.join(' '));
    const force=a.slice(9,12),f=Math.hypot(...force);
    if(!held)assert.equal(f,0,'force after release');
    if(!brace)assert.equal(a[14],0,'external couple disabled');
    if(direct&&held){
     const cap=id===1?70:62;
     assert(f<=cap+1e-6);
     assert(dist(prior,force)<=cap/(240*.035)+1e-6,'force slew');
     assert(!(a[12]&4));
    }
    prior=force;
    maxForce=Math.max(maxForce,f);bracePeak=Math.max(bracePeak,a[14]);
    if(a[12])limitSteps++;
    impulse+=f/240;work+=a[13];assistWork+=a[15];slip+=a[20];
    low=Math.min(low,a[23]);
    if(firstLoss===null&&(Math.abs(a[25])>.43||Math.abs(a[26])>.5))firstLoss=count/240;
    if(firstFall===null&&referenceY&&a[23]<.55*referenceY)firstFall=(count+1-244)/240;
    count++;
   }
   if(held&&direct)assert(dist(batch.at(-1).slice(0,3),target)<1e-7);
  }
  if(name==='light')assert.equal(firstLoss,null,'lost balance during small displacement');
  const after=dist(waist,stop);
  const key=name+'-'+profile+(brace?'-on':'-off')+(hz===defaultHz?'':'-'+hz);
  fs.writeFileSync(path.join(dir,key+'.txt'),raw.join('\n')+'\n');
  const finalDrift=Math.max(...tail.map(p=>dist(p,waist)));
  const minFinalLoad=Math.min(...batch.at(-1).slice(21,23));
  return {key,start,peak,release,advance:side?stop[0]-waistStart[0]:stop[2]-waistStart[2],firstFall,after,afterPeak,lastLanding,finalDrift,minFinalLoad,steps,atRelease,low,firstLoss,maxForce,bracePeak,work,assistWork,impulse,limitSteps,slip};
 }finally{e.close()}
}
async function main(){
 const verify=process.argv[2]==='--verify-stop';
 const rates=verify||process.argv[2]==='--rates',failures=[];
 const right=process.argv[2]==='--walk-right';
 const walk=right||process.argv[2]==='--walk';
 const sideways=process.argv[2]==='--lateral',foreAft=process.argv[2]==='--longitudinal';
 const files=process.argv.slice(rates||walk||sideways||foreAft?3:2);
 assert(files.length,'Supply at least one fitted model');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bg-pull-')),bin=path.join(tmp,'lab');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-Wall','-Wextra','-Werror','-O3','-DLAB_TRACE',
   path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const [index,file] of files.entries()){
   const model=await asset(file),dir=path.join(out,String(index+1)),rows=[];
   fs.mkdirSync(dir,{recursive:true});
   if(rates){
    const speeds=await Promise.allSettled([30,60,120].map(hz=>
     trial(bin,model,'fast','plan',false,dir,hz)));
    for(const r of speeds){if(r.status==='rejected')throw r.reason;rows.push(r.value)}
    for(const row of rows)assert.deepEqual(row.start,rows[0].start);
    fs.writeFileSync(path.join(dir,'rates.json'),JSON.stringify(rows,null,2)+'\n');
    console.log(index+1,'30/60/120 Hz: tilt, release, net, peak, landings, last, drift, lighter foot N',
     rows.map(r=>[r.firstLoss,r.release,r.after,r.afterPeak,r.steps-r.atRelease,r.lastLanding,r.finalDrift,r.minFinalLoad]));
    // Opt-in regression envelope for the reference set. Keep all traces
    // even on failure, and allow exploratory --rates runs on other assets.
    if(verify)for(const r of rows){
     const checks={upright:r.firstLoss===null,net:r.after<=.5,peak:r.afterPeak<=.6,
      landings:r.steps-r.atRelease<=5,timing:r.lastLanding===null||r.lastLanding<=1.2,
      quiet:r.finalDrift<=.05,loaded:r.minFinalLoad>45};
     for(const [field,ok] of Object.entries(checks))if(!ok)failures.push([index+1,r.key,field]);
    }
    continue;
   }
   if(sideways||foreAft){
    const inputs=sideways?lateral:longitudinal;
    const runs=await Promise.allSettled(Object.keys(inputs).map(name=>trial(bin,model,name,'plan',false,dir)));
    for(const run of runs){if(run.status==='rejected')throw run.reason;rows.push(run.value)}
    fs.writeFileSync(path.join(dir,sideways?'lateral.json':'longitudinal.json'),JSON.stringify(rows,null,2)+'\n');
    const count=rows.length/2;
    for(let i=0;i<rows.length;i+=count){
     for(const row of rows.slice(i+1,i+count))assert.deepEqual(rows[i].start,row.start);
    }
    for(const row of rows)console.log(index+1,row.key,'fall, displacement, gap, steps, coast',
     row.firstFall,row.advance,row.release,row.atRelease,row.after);
    continue;
   }
   if(walk){
    const runs=await Promise.allSettled(['response','plan'].flatMap(profile=>
     [false,true].map(brace=>trial(bin,model,right?'right':'lead',profile,brace,dir))));
    for(const r of runs){if(r.status==='rejected')throw r.reason;rows.push(r.value)}
    fs.writeFileSync(path.join(dir,right?'walk-right.json':'walk.json'),JSON.stringify(rows,null,2)+'\n');
    for(const row of rows){
     assert.deepEqual(row.start,rows[0].start);
     console.log(index+1,row.key,'tilt/fall, forward, gap, steps, coast',
      row.firstLoss===null?null:row.firstLoss-244/240,row.firstFall,row.advance,row.release,row.atRelease,row.after);
    }
    continue;
   }
   for(const name of Object.keys(cases).filter(n=>n!=='lead'&&n!=='right')){
    const runs=await Promise.allSettled(['old','pull','response','plan'].flatMap(p=>
     [true,false].map(b=>trial(bin,model,name,p,b,dir))));
    for(const r of runs){if(r.status==='rejected')throw r.reason;rows.push(r.value)}
    for(const row of rows.slice(-8))assert.deepEqual(row.start,rows.at(-1).start,'initial grab mismatch');
    console.log(index+1,name,'peak/release/after (cm), ! = tilt exceeded',...rows.slice(-8).map(r=>
     [r.peak,r.release,r.after].map(x=>Math.round(x*100)).join('/')+(r.firstLoss!==null?'!':'')));
   }
   assert(rows.some(r=>r.bracePeak>0)&&rows.some(r=>r.limitSteps>0));
   for(const profile of ['response','plan']){
    const free=rows.filter(row=>row.key.endsWith('-'+profile+'-off'));
    const rapid=free.find(row=>row.key.startsWith('fast-'));
    console.log(index+1,profile,'unassisted tilt',free.filter(row=>row.firstLoss!==null).length,
     '/',free.length,'fast steps held/total',rapid.atRelease,rapid.steps);
   }
   fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(rows,null,2)+'\n');
  }
  assert.deepEqual(failures,[],'fast release regression: '+JSON.stringify(failures));
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
main().catch(err=>{console.error(err);process.exitCode=1});
