'use strict';
const assert=require('node:assert/strict');
const {start}=require('./sandbox.cjs');
async function check(files){
 const {url,close}=await start(files);
 const origin=new URL(url).origin;
 const post=(key,data,source=origin)=>fetch(url+key,{method:'POST',
  headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(data)});
 try{
  assert.equal((await post('start',{index:0},'null')).status,403);
  const models=await (await fetch(url+'models')).json();
  for(const [index,m] of models.entries()){
   const session=await (await post('start',{index})).text();
   const step=async(mode,steps,id=-1,target=[0,0,0],gain=1)=>{
    const r=await post('step',{session,mode,steps,id,target,gain,drive:true,press:false});
    assert.equal(r.status,200);
    const a=new Float32Array(await r.arrayBuffer());
    assert.equal(a.length,13+3*(m.tail?16:15)+16*m.count);
    assert(a.every(Number.isFinite));if(id===-1)assert.equal(a[1],0);
    return a;
   };
   for(const mode of ['idle','sit','kneel']){
    const rest=await step(mode,0);
    let a;
    for(let i=0;i<15;i++)a=await step(null,24);
    assert.equal(a[0],360);
    assert(mode==='idle'?a[5]+a[6]>350:mode==='sit'?a[11]>150:a[7]+a[8]>100);
    const hand=a.slice(28,31),target=Array.from(hand,(v,j)=>v+(j?.2:.15));
    for(let i=0;i<25;i++)a=await step(null,4,5,target);
    const moved=Math.hypot(...hand.map((v,j)=>v-a[28+j]));
    assert(moved>.05&&a[1]>0);
    await step(null,4);
    assert.deepEqual(await step(mode,0),rest);
    console.log(index+1,mode,'hand mm',Math.round(moved*1000));
   }
   // Live pose changes must keep the solver and its clock.
   const live={session,mode:'idle',steps:24,id:-1,target:[0,0,0],gain:1,drive:true,press:false,adaptive:true};
   const frame=async data=>{
    const r=await post('step',data);assert.equal(r.status,200);
    const a=new Float32Array(await r.arrayBuffer());
    assert.equal(a.length,13+3*(m.tail?16:15)+16*m.count+8);
    return a;
   };
   await frame(live);
   live.mode=null;
   assert.equal((await post('step',{...live,posture:'other'})).status,400);
   const moving=await frame({...live,posture:'sit'});
   assert.equal(moving[0],48);assert.equal(moving.at(-7),1);
   const passive=await frame({...live,drive:false});
   assert.equal(passive.at(-1),0);
   assert.equal((await post('step',{...live,brace:1})).status,400);
   const fresh={...live,mode:'idle',direct:true,brace:false,responsive:true};
   const initial=await frame(fresh);
   const grab={...fresh,mode:null,steps:1,id:5,target:[.8,1,1]};
   const sample=await frame(grab);
   assert(sample[1]>0&&sample[1]<=62/(240*.035)+1e-5);
   assert.equal(sample.at(-1),0);
   assert.equal((await frame({...grab,id:-1}))[1],0);
   assert.deepEqual(await frame(grab).then(a=>a[1]),sample[1]);
   assert.deepEqual(await frame(fresh),initial);
   // New controller keeps the same packet and must release its stance
   // so a queued pose can start after dropping the handle.
   const plan={...fresh,predictive:true};
   assert.deepEqual(await frame(plan),initial);
   const lead={...plan,mode:null,steps:8,id:5,target:Array.from(initial.slice(28,31),(v,i)=>v+(i===0?.07:0))};
   for(let i=0;i<12;i++){
    const held=await frame(lead);
    assert.equal(held.at(-1),0);
    assert(held[1]<=62.0001);
   }
   let changed=false;
   for(let i=0;i<50&&!changed;i++){
    const released=await frame({...plan,mode:null,posture:i?null:'sit'});
    assert.equal(released[1],0);
    changed=!!released.at(-7);
   }
   assert(changed,'support controller blocked the next pose');
   assert.equal((await post('step',{...plan,predictive:'on'})).status,400);
   // The optional planner follows the matrices, before the fixed tail.
   const coop={...plan,planner:2,transferAssist:true};
   assert.equal((await post('step',{...coop,planner:3})).status,400);
   assert.equal((await post('step',{...coop,predictive:false})).status,400);
   const extra=async data=>{
    const r=await post('step',data);
    assert.equal(r.status,200);
    const a=new Float32Array(await r.arrayBuffer());
    assert.equal(a.length,initial.length+m.plannerSize);
    assert(a.every(Number.isFinite));
    return a;
   };
   assert.equal(m.idleMuscle,true);
   for(const muscle of [14,101,50.5,'50',null])
    assert.equal((await post('step',{...coop,muscle})).status,400);
   const control=await extra(coop);
   for(const [i,muscle] of [15,50,100].entries()){
    const tuned=await extra({...coop,mode:null,muscle});
    assert.equal(tuned[0],control[0]+(i+1)*coop.steps);
   }
   assert.deepEqual(control,await extra(coop));
   const held=await extra({...coop,mode:null,id:5,target:[.8,.9,.6]});
   assert.equal(held.at(-8-m.plannerSize+2),1);
   assert(held[1]>0&&held[1]<=62.0001);
   assert.deepEqual(control,await extra(coop));
   const sameMotion=(a,b)=>{
    assert.deepEqual(a.slice(0,-8-m.loadSize),b.slice(0,-8-m.loadSize));
    assert.deepEqual(a.slice(-8),b.slice(-8));
   };
   const inputs=Array.from({length:30},(_,i)=>({
    ...coop,mode:i?null:'idle',steps:8,...(i>=10&&i<20?{id:5,target:[.8,.9,.6]}:{})
   }));
   const reference=[];
   for(const input of inputs)reference.push(await extra(input));
   let seen=false;
   for(const [i,input] of inputs.entries()){
    const a=await extra({...input,inspect:true});
    sameMotion(a,reference[i]);
    const d=a.slice(-8-m.loadSize,-8);
    if(d[0]){seen=true;assert(d[10]>0&&d[10]<=a[0]&&a[0]-d[10]<=48)}
    if(i<10||i>=20)assert.equal(d[15],0);
    if(i>=10&&i<20&&d[0])assert(d[15]>0);
   }
   assert(seen,'no background report received');
   for(const fall of [-1,5,1.5,'1'])assert.equal((await post('step',{...coop,fall})).status,400);
   const stable=await extra({...coop,steps:24});
   const nudge=await extra({...coop,steps:24,fall:1});
   assert(nudge[15]>stable[15]+.08);
   assert.deepEqual(control,await extra(coop));
   assert.equal((await post('step',{...coop,inspect:1})).status,400);
   assert.deepEqual(await frame(plan),initial);
   for(const [id,cap] of [[2,950],[5,360],...(m.tail?[[15,32]]:[])]){
    let peak=0;
    for(let i=0;i<45;i++){
     const a=await step(i?null:'idle',12,i<30?id:-1,[1.8,2,1],3);
     peak=Math.max(peak,a[1]);
    }
    assert.equal(peak,cap);
   }
   assert.equal((await post('close',{session})).status,200);
   assert.equal((await post('step',{session})).status,403);
  }
 }finally{close()}
}
check(process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
