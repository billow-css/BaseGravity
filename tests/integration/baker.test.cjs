'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read}=require('../fixtures/kernel.cjs');
const {actor,dt,modules,createWorldKernel}=require('../fixtures/world-fixture.cjs');
const {createBaker,parsePMX,rig,readVMDBones}=new Function([modules,read('engine/animation/baking/baker'),
 read('engine/formats/pmx/pmx'),read('engine/animation/motion/motion'),'return {createBaker,parsePMX,rig,readVMDBones}'].join('\n'))();
const engine=createBaker(),decoder=new TextDecoder('shift_jis',{fatal:true});
const name=(data,p,n)=>decoder.decode(data.subarray(p,p+n)).split('\0')[0];
function frame(data,i){
 const p=54+i*111,d=new DataView(data.buffer);
 return {label:name(data,p,15),at:d.getUint32(p+15,true),
  row:Array.from({length:7},(_,j)=>d.getFloat32(p+19+j*4,true))}
}
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const transform=(x,y,z,t)=>{
 const c=Math.cos(t),s=Math.sin(t);
 return [c,s,0,0,-s,c,0,0,0,0,1,0,x,y,z,1]
};
test('inverse bind, parent coordinates, original units, grants, FK switches and frame zero',()=>{
 const bones=[
  {label:'全ての親',parent:-1,pos:[0,0,0]},
  {label:'左腕',parent:0,pos:[2,0,1]},
  {label:'左腕捩',parent:0,pos:[2,0,1],flags:768,inherit:1,inheritWeight:.5},
  {label:'左足ＩＫ',parent:0,pos:[0,0,0],flags:32}];
 const m=transform(3,1,2,Math.PI/2);
 const c=engine.begin({model:{bones,name:'テスト'},r:{scale:.5,skin:()=>[...m,...transform(4,5,3,Math.PI),...transform(4,5,3,Math.PI),...m]}});
 const data=engine.serialize(c.finish()),clip=readVMDBones(data.buffer,true),s=clip.sample(0);
 assert.equal(name(data,0,30),'Vocaloid Motion Data 0002');
 assert.equal(name(data,30,20),'テスト');
 assert.deepEqual(s['全ての親'].v,[6,2,4]);near(s['全ての親'].q[2],Math.SQRT1_2);
 [4,2,2].forEach((v,j)=>near(s['左腕'].v[j],v));
 near(s['左腕'].q[2],Math.SQRT1_2);near(s['左腕捩'].q[2],Math.sin(Math.PI/8));
 s['左腕捩'].v.forEach((v,j)=>near(v,s['左腕'].v[j]*.5));
 assert.equal(s.ikEnabled['左足IK'],false);
 assert.equal(data.length,54+4*111+20+30);
});
test('unique Shift-JIS names preserve every track including long, duplicate and unsupported labels',()=>{
 const bones=['左腕','左腕','左腕捩補助ボーン長すぎ','左腕捩補助ボーン長すぎ2','✨','','BG_4_0'].map(label=>({label,parent:-1,pos:[0,0,0]}));
 const {take}=engine.begin({model:{bones},r:{scale:1,skin:()=>bones.flatMap(()=>transform(0,0,0,0))}});
 const data=engine.serialize(take),labels=bones.map((b,i)=>frame(data,i).label);
 assert.equal(new Set(labels).size,bones.length);assert.equal(take.aliases.length,5);
 assert.equal(labels[0],'左腕');assert.equal(labels[6],'BG_4_0');
 for(const a of take.aliases)assert.equal(labels[a.index],a.track)
});
test('PMX exports every simulated bone at 30 Hz with no holes during body handoff',()=>{
 const model=parsePMX(require('../fixtures/pmx-fixture.cjs')(1,1,0,2)),r=rig(model),a={model,r};
 const w=createWorldKernel(true);w.bind(a);r.reset(1.35);
 const c=engine.begin(a);r.extensions.bake=()=>c.advance();
 for(let j=0;j<120;j++){r.drive.enabled=j>=48&&j<88;r.step(dt,9.81)}
 const take=c.finish(),data=engine.serialize(take),clip=readVMDBones(data.buffer,true);
 assert.equal(take.frames.length,31);assert.equal(clip.duration,1);
 const n=model.bones.length;
 assert.equal(new DataView(data.buffer).getUint32(50,true),31*n);
 for(let f=0;f<31;f++)for(let i=0;i<n;i++){
  const {label,at,row}=frame(data,f*n+i);
  assert.equal(label,model.bones[i].label);assert.equal(at,f);
  near(Math.hypot(...row.slice(3)),1);
  if(f)assert.ok(row.slice(3).reduce((s,x,j)=>s+x*frame(data,(f-1)*n+i).row[3+j],0)>=-1e-6)
 }
 assert.notDeepEqual(frame(data,0).row,frame(data,30*n).row)
});
test('recording samples only solved worker ticks, including batches crossing a sample boundary',async t=>{
 let job;
 class Worker{
  constructor(src){
   this.self={postMessage:data=>this.onmessage({data})};
   new Function('self',src)(this.self)
  }
  postMessage(data){if(data.module)this.self.onmessage({data});else job=()=>this.self.onmessage({data})}
  terminate(){}
 }
 const create=new Function('Worker','Blob','URL',modules+'\nreturn createWorldKernel')(Worker,
  class{constructor([src]){this.src=src}},{createObjectURL:b=>b.src,revokeObjectURL(){}});
 const w=create(true),a=await actor(),{r}=a;r.drive.enabled=true;w.bind(a);t.after(()=>w.dispose(r));
 const run=n=>{assert.ok(w.schedule([a],n));for(let i=0;i<n;i++)r.step(dt,9.8)};
 run(3);const c=engine.begin(a);let samples=0;
 r.extensions.bake=()=>{samples++;c.advance()};
 job();run(3);assert.equal(samples,0);
 job();run(4);assert.equal(samples,3);
 job();run(1);assert.equal(samples,7);
 job();run(2);assert.equal(samples,8);
 delete r.extensions.bake;job();run(1);assert.equal(samples,8);
 assert.equal(c.finish().frames.length,3)
});
