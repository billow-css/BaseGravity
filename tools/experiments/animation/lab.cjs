'use strict';
const fs=require('node:fs'),{parseArgs}=require('node:util');
const {binding,fixtureCollars}=require('../../../engine/animation/motion/clavicle.cjs');
const {spineBinding,fixtureSpine}=require('../../../engine/animation/motion/torso.cjs');
const {windowReport}=require('./report.cjs');
const {observeRig,armProblem}=require('../../../engine/animation/motion/trace.cjs');
const {checkJacobian,solvePair}=require('../../../engine/animation/motion/geometry.cjs');
const {kernel,read}=require('../../../tests/fixtures/kernel.cjs');
const fixture=require('../../../tests/fixtures/pmx-fixture.cjs');
const create=new Function('Math',[kernel(),read('engine/formats/pmx/pmx'),read('engine/animation/motion/motion'),
 'return {parsePMX,rig,readVMDBones}'].join('\n'));
const dt=1/120;
function sweep(angle=-2.12){
 const keys=[[0,0],[5,0],[18,angle],[23,angle],[36,0],[42,0]];
 const data=new ArrayBuffer(54+222*keys.length),v=new DataView(data),bytes=new Uint8Array(data);
 bytes.set(new TextEncoder().encode('Vocaloid Motion Data 0002'));
 v.setUint32(50,keys.length*2,true);
 keys.forEach(([frame,angle],i)=>{
  const p=54+111*i;
  bytes.set([0x8d,0xb6,0x98,0x72],p); // 左腕
  v.setUint32(p+15,frame,true);
  v.setFloat32(p+39,Math.sin(angle/2),true);
  v.setFloat32(p+43,Math.cos(angle/2),true);
  // A small authored elbow flexion leaves room to extend but never
  // requires the hinge to hyperextend to escape a deep crossing.
  const q=p+111*keys.length,bend=-.12*angle,axis=Math.hypot(.14,.26);
  bytes.set([0x8d,0xb6,0x82,0xd0,0x82,0xb6],q); // 左ひじ
  v.setUint32(q+15,frame,true);
  v.setFloat32(q+31,.14/axis*Math.sin(bend/2),true);
  v.setFloat32(q+35,.26/axis*Math.sin(bend/2),true);
  v.setFloat32(q+43,Math.cos(bend/2),true)
 });
 return data
}
function prepare({model,motion,length=1,radius,girdle=false,arm=0,torso=false}={}){
 girdle||=torso;
 const math=Object.create(Math);
 let seed=123;
 math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
 const {parsePMX,rig,readVMDBones}=create(math);
 const m=parsePMX(model??fixture(1,1,0,2));
 if(!model)for(const side of ['左','右']){
  const base=m.bones.find(b=>b.label===side+'腕').pos;
  for(const key of ['ひじ','手首']){
   const i=m.bones.findIndex(b=>b.label===side+key),p=m.bones[i].pos;
   const offset=p.map((v,k)=>(v-base[k])*(length-1));
   m.bones[i].pos=p.map((v,k)=>v+offset[k]);
   for(let j=0;j<m.nv;j++)if(m.data[16*j+8]===i)
    for(let k=0;k<3;k++)m.data[16*j+k]+=offset[k]
  }
 }
 if(girdle&&!model)fixtureCollars(m);
 if(torso&&!model)fixtureSpine(m);
 const r=rig(m,false,{chestRadius:radius});
 r.reset(0);r.drive.enabled=true;
 for(let i=0;i<120;i++)r.step(dt,9.8);
 const c=readVMDBones(motion??sweep());
 c.anchor=r.origin().slice();c.loop=false;r.action.clip=c;
 return {r,model:m,spine:torso?spineBinding(r,m):undefined,bind:girdle?binding(r,m,arm):undefined}
}
function setup(options){return prepare(options).r}
function analyze(problem){
 if(!problem)return null;
 const {pair,dofs,bend,limit,violation}=problem;
 const check=checkJacobian(problem),result=solvePair(problem);
 const {initial,gap,residual,angles,status,contributions,history}=result;
 return {pair,bend,limit,violation,names:dofs.map(d=>d.name),J:check?.J??null,
  error:check?.error??null,zero:check?.J.flatMap((v,i)=>Math.abs(v)<1e-12?[i]:[])??[],
  initial,gap,residual,angles,status,contributions,first:history[0]?.plan??null,steps:history.length}
}
function run(options={},write=()=>{}){
 const {r,bind,spine}=prepare(options),observer=observeRig(r),{meta}=observer;
 const {length,radius,arm=0}=options;
 const continuous=options.window||options.girdle||options.torso;
 const count=Math.ceil((options.seconds??Math.min(continuous?3:5,r.action.clip.duration||dt))/dt);
 if(continuous&&count>360)throw Error('短窗最多 3 秒');
 const window=continuous?windowReport(meta,arm,dt,bind,spine):null;
 const summary={length,radius,arm,frames:count,observed:0,measured:0,first:null,
  minGap:null,maxError:null,peakResidual:0,status:{}};
 write({type:'meta',length,radius,arm,dt,meta});
 for(let tick=1;tick<=count;tick++){
  r.step(dt,9.8);
  const frame=observer.sample();
  if(frame.A)summary.observed++;
  const solve=(relative,target)=>analyze(armProblem(meta,frame,{arm,relative,target}));
  const fixed=solve(false,'chest'),relative=solve(true,'chest'),lower=solve(true,'pelvis');
  window?.observe(tick,frame,fixed);
  write({type:'frame',tick,...frame,fixed,relative,lower});
  for(const report of [fixed,relative,lower])if(report?.error!=null)
   summary.maxError=Math.max(summary.maxError??0,report.error);
  if(!fixed)continue;
  summary.measured++;
  summary.minGap=Math.min(summary.minGap??Infinity,fixed.initial);
  if(fixed.initial<-.004)summary.first??=frame.time;
  summary.peakResidual=Math.max(summary.peakResidual,fixed.residual);
  summary.status[fixed.status]=(summary.status[fixed.status]||0)+1
 }
 observer.stop();
 if(window)summary.continuous=window.finish(write);
 return summary
}
function main(){
 const str={type:'string'};
 const {values:o}=parseArgs({options:{model:str,vmd:str,seconds:str,arm:str,out:str,window:{type:'boolean'},girdle:{type:'boolean'},torso:{type:'boolean'}}});
 if((o.model===undefined)!==(o.vmd===undefined))throw Error('同时指定 --model 和 --vmd');
 const seconds=o.seconds===undefined?undefined:Number(o.seconds);
 if(seconds!==undefined&&!(seconds>0&&seconds<=300))throw Error('时长范围为 (0, 300] 秒');
 if((o.window||o.girdle||o.torso)&&seconds>3)throw Error('短窗最多 3 秒');
 const arm=o.arm??'left';
 if(!['left','right'].includes(arm))throw Error('--arm left 或 right');
 const buffer=name=>Uint8Array.from(fs.readFileSync(name)).buffer;
 const cases=o.model!==undefined?[{model:buffer(o.model),motion:buffer(o.vmd)}]:
  [.80,1.10].flatMap(length=>[.12,.16,.20].map(radius=>({length,radius})));
 const fd=o.out===undefined?null:fs.openSync(o.out,'wx',0o600);
 try{
  const write=row=>{if(fd!==null)fs.writeSync(fd,JSON.stringify(row)+'\n')};
  for(const input of cases){
   const summary=run({...input,seconds,window:o.window,girdle:o.girdle,torso:o.torso,arm:arm==='left'?0:1},write);
   console.log(JSON.stringify(summary));write({type:'summary',...summary})
  }
 }finally{if(fd!==null)fs.closeSync(fd)}
}
module.exports={setup,prepare,run,analyze,dt,sweep};
if(require.main===module)main();
