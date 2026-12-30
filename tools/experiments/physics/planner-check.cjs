'use strict';
const assert=require('node:assert/strict');
const {asset,engine,plannerSize}=require('./sandbox-engine.cjs');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

function runner(bin,model,planner,transferAssist=false){
 const e=engine(bin,model);
 let ticks=0;
 const send=async(data={})=>{
  const input={mode:ticks?null:'idle',steps:8,id:-1,target:[0,0,0],drive:true,press:false,
   gain:1,adaptive:true,direct:true,responsive:true,brace:false,predictive:true,planner,transferAssist,...data};
  const b=await e.advance(input);
  const a=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  ticks=(input.mode?0:ticks)+input.steps;
  assert.equal(a[0],ticks);
  const pos=i=>Array.from(a.slice(13+3*i,16+3*i));
  const state=Array.from(a.slice(-8));
  const diag=planner?Array.from(a.slice(-8-plannerSize,-8)):[];
  if(!transferAssist&&planner===2)assert.equal(state[7],0);
  return {a,pos,state,diag,ticks};
 };
 return {send,close:e.close};
}
async function observe(bin,model){
 const base=runner(bin,model,0),peek=runner(bin,model,1);
 let hand;
 try{
  for(let i=0;i<108;i++){
   const drag=i>=24&&i<74;
   const input=drag?{id:5,target:hand.map((x,j)=>x+(j===2?(i-23)*.018:0))}:{};
   const [x,y]=await Promise.all([base.send(input),peek.send(input)]);
   if(i===23)hand=x.pos(5);
   assert.deepEqual(x.a.slice(0,-8),y.a.slice(0,-8-plannerSize));
   assert.deepEqual(x.state,y.state);
   assert.equal(y.diag[2],+drag);
   assert(y.diag[12]>0&&y.diag[22]>=0&&y.diag[22]<=16);
   if(i===23)assert(y.diag[22]>=3);
  }
  return 108;
 }finally{base.close();peek.close()}
}
async function transition(bin,model,transferAssist){
 const r=runner(bin,model,2,transferAssist);
 const rows=[];
 try{
  let frame;
  for(const [from,to] of [[0,1],[1,0],[0,2],[2,0]]){
   const names=['idle','sit','kneel'];
   let seen=false,peak=0,assist=0,guard=false;
   for(let i=0;i<58;i++){
    frame=await r.send({steps:24,mode:i===0?names[from]:null,posture:i===8?names[to]:null});
    const {state:s,diag:d}=frame;
    seen||=!!s[1];
    if(i>8)peak=Math.max(peak,Math.hypot(s[2],s[3]));
    assist=Math.max(assist,s[7]);
    guard||=[7,8,9,11].includes(d[0]);
   }
   const {state:s,diag:d}=frame;
   const loaded=to===1?d[1]&64:to===2?d[1]&12:(d[1]&3)===3;
   rows.push({from,to,seen,guard,peak,assist,end:s[0],mask:d[1],
      passed:!!(seen&&loaded&&!s[1]&&s[0]===to&&Math.hypot(s[2],s[3])<.35)});
  }
  return rows;
 }finally{r.close()}
}
async function interrupt(bin,model){
 const r=runner(bin,model,2,true);
 try{
  let f;
  for(let i=0;i<8;i++)f=await r.send({steps:24});
  const target=f.pos(5);
  f=await r.send({id:5,target,posture:'sit'});
  for(let i=0;i<10;i++)f=await r.send({id:5,target});
  assert.equal(f.state[1],1,'holding a hand blocked the start');
  let max=0;
  for(let i=0;i<10;i++){
   f=await r.send({id:5,target:[target[0],target[1],target[2]+1]});
   max=Math.max(max,f.a[1]);
   assert.equal(f.diag[2],1);
   assert.notEqual(f.diag[0],7);
  }
  assert(max>48&&max<=62.001);
  assert.equal(f.state[1],0);
  f=await r.send({id:11,target:f.pos(11)});
  assert.equal(f.diag[2],2);
  assert.notEqual(f.diag[0],8);
  f=await r.send({drive:false});
  assert.equal(f.diag[0],12);
  assert.equal(f.a[1],0);assert.equal(f.state[7],0);
  for(let i=0;i<55;i++){
   f=await r.send({steps:24,mode:i===0?'idle':null,posture:i===8?'sit':i===13?'idle':null});
   if(i===12)assert.equal(f.state[1],1);
  }
  assert.equal(f.state[0],0);
  assert.equal(f.state[1],0);
  assert.equal(f.diag[1]&3,3);
  return max;
 }finally{r.close()}
}
async function queue(bin,model){
 const r=runner(bin,model,2,true);
 try{
  const confirmed=[];
  for(let i=0;i<92;i++){
   const f=await r.send({steps:24,mode:i===0?'sit':null,posture:i===8?'kneel':null});
   if(!f.state[1]&&confirmed.at(-1)!==f.state[0]){
    confirmed.push(f.state[0]);
    if(f.state[0]===0)assert.equal(f.diag[1]&3,3);
   }
  }
  assert.deepEqual(confirmed,[1,0,2]);
  return confirmed;
 }finally{r.close()}
}
// Compare the *executed* body, not the suggested step in the overlay.
// Stop the equality check only when the active planner takes a real fall.
async function walkPair(bin,model){
 const peek=runner(bin,model,1,true),coop=runner(bin,model,2,true);
 const cases=[
  ['forward',5,t=>[0,0,.57*t]],
  ['arc',11,t=>[.32*Math.sin(3.7*t),.14+.12*Math.sin(4*t),.64*t]],
  ['reverse',5,t=>[1.17*Math.sin(2*t),.10,-.23*Math.sin(2*t)]],
  ['release',11,t=>[.10*Math.sin(4*t),.32,.512*t]]
 ];
 const results=[];
 try{
  for(const [name,id,offset] of cases){
   let grip,guard=null,firstDifference=null,matched=0,after=0;
   for(let k=-60;k<300;k++){
    const held=k>=0&&k<180;
    const request={steps:4,mode:k===-60?'idle':null};
    if(held){
     request.id=id;
     request.target=offset((k+1)/60).map((d,i)=>grip[i]+d);
    }
    const [a,b]=await Promise.all([peek.send(request),coop.send(request)]);
    if(k===-1)grip=a.pos(id);
    if(k<0)continue;
    if(!held)assert.equal(b.a[1],0,'force persisted after release');
    if([7,8,9,11].includes(b.diag[0])){guard=k;break}
    const end=-(8+plannerSize);
    if(a.a.subarray(0,end).every((v,i)=>v===b.a[i])&&a.state.every((v,i)=>v===b.state[i])){
     matched++;if(!held)after++;
    }else firstDifference??=k;
   }
   results.push({name,matched,after,guard,firstDifference});
  }
  return results;
 }finally{peek.close();coop.close()}
}
async function main(files){
 const gait=files[0]==='--follow';
 if(gait)files.shift();
 const results=path.join(__dirname,'../../../local/k64/planner');
 fs.mkdirSync(results,{recursive:true});
 const failures=[];
 assert(files.length);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bg-plan-')),bin=path.join(dir,'lab');
 try{
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-Wall','-Wextra','-Werror','-O3',path.join(__dirname,'sandbox.cpp'),'-o',bin]);
  for(const [index,file] of files.entries()){
   const model=await asset(file);
   if(gait){
    const pairs=await walkPair(bin,model);
    fs.writeFileSync(path.join(results,'follow-'+(index+1)+'.json'),JSON.stringify(pairs,null,2)+'\n');
    console.log(index+1,pairs);
    if(pairs.some(p=>p.firstDifference!==null||p.matched===0)||!pairs.some(p=>p.after>0))failures.push(index+1);
    continue;
   }
   const rows=await Promise.allSettled([transition(bin,model,true),transition(bin,model,false),
    interrupt(bin,model),observe(bin,model),queue(bin,model)]);
   const [assisted,free,interruptPeak,observerFrames,confirmed]=rows.map(row=>row.value);
   const errors=rows.filter(row=>row.status==='rejected').map(row=>row.reason.stack);
   const record={assisted,free,interruptPeak,observerFrames,confirmed,errors};
   fs.writeFileSync(path.join(results,String(index+1)+'.json'),JSON.stringify(record,null,2)+'\n');
   console.log(index+1,assisted?.map(r=>r.passed),free?.map(r=>r.passed),interruptPeak,observerFrames,errors);
   if(errors.length||!assisted?.every(r=>r.passed))failures.push(index+1);
  }
  assert.deepEqual(failures,[],'see local/k64/planner');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
