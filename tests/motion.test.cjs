const {test}=require('node:test'),assert=require('node:assert/strict');
const {glb}=require('./fixtures.cjs');
const {kernel,read}=require('./kernel.cjs');
const readVMD=new Function(read('hybrid/motion')+';return readVMDBones')();
global.window={};global.self=global;require('../desktop/loaders.js');
function sample(){
 const buf=new ArrayBuffer(54+222),d=new DataView(buf),bytes=new Uint8Array(buf);
 bytes.set(new TextEncoder().encode('Vocaloid Motion Data 0002'));
 d.setUint32(50,2,true);
 for(const i of [0,1]){
  const pos=54+i*111;
  bytes.set([0x8d,0xb6,0x98,0x72],pos); // 左腕
  d.setUint32(pos+15,30*i,true);
  d.setFloat32(pos+39,Math.sin(i*.5),true);
  d.setFloat32(pos+43,Math.cos(i*.5),true)
 }
 return buf
}
test('VMD bone reader interpolates and rejects malformed clips',()=>{
 const buf=sample(),clip=readVMD(buf);
 assert.equal(clip.duration,1);
 assert.ok(Math.abs(clip.sample(.5)['左腕'].q[2]-Math.sin(.25))<1e-6);
 assert.throws(()=>readVMD(buf.slice(0,-1)));
 new DataView(buf).setFloat32(54+39,NaN,true);
 assert.throws(()=>readVMD(buf))
});
test('active playback yields a limb, blends back and suspends during carry',async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'test.vrm'));
 model.data[1]=0;
 const {rig,makeCarry}=new Function(kernel()+';return {rig,makeCarry}')();
 const r=rig(model),a=r.action,c=a.clip=readVMD(sample()),arm=r.limits[0];
 c.anchor=r.origin().slice();r.drive.enabled=true;a.viewer=[.8,1.5,1.2];
 const tick=(drag,carry,eye)=>r.step(1/120,9.8,drag,null,carry,eye);
 for(let i=0;i<100;i++)tick();
 assert.ok(a.yaw>0);a.touch([-.45,1.35,.5]);
 for(let i=0;i<42;i++)tick();
 assert.ok(a.yaw<0);
 const before=c.time;
 tick({a:arm.c,target:arm.c.p.slice()});assert.equal(a.weights[0],0);assert.ok(c.time>before);
 tick();assert.ok(a.weights[0]>0&&a.weights[0]<.1);
 for(let i=0;i<55;i++)tick();
 assert.equal(a.weights[0],1);
 const h=makeCarry(r,'upright');h.attach();
 const t=c.time,eye=[0,1.5,1];
 for(let i=0;i<180;i++){h.step(1/120,eye,[1,0,0],1.7);tick(null,h,eye)}
 assert.equal(c.time,t);assert.equal(a.hug,undefined);assert.equal(a.embrace,undefined);assert.ok(r.skin().every(Number.isFinite))
});

for(const portable of [false,true])test('VMD anticipation and chain release '+(portable?'portable':'native'),async()=>{
 const {model}=await window.readAsset(new File([glb(1)],'motion.vrm'));
 model.data[1]=0;
 const r=new Function('model',kernel(portable)+';return rig(model)')(model);
 const tick=()=>r.step(1/120,9.8);
 r.drive.enabled=true;
 for(let i=0;i<120;i++)tick();
 const arm=r.limits[0],a=r.action;
 // The authored arm sweeps through the trunk, then returns to rest.
 const clip=a.clip={time:0,playing:true,weight:.8,duration:3,anchor:r.origin().slice(),sample(time){
  const angle=-1.86*Math.max(0,Math.min(1,(time-.30)/.05,(.86-time)/.06));
  return {'左腕':{q:[0,0,Math.sin(angle/2),Math.cos(angle/2)]}}
 }};
 const chain=()=>a.compat.chains[0];
 let anticipated=false,peak=0,shared=false;
 for(let i=0;i<200;i++){
  const last=a.compat?chain().shift:[0,0,0];
  tick();
  const c=chain(),amount=Math.hypot(...c.shift);
  if(clip.time<.15)assert.equal(amount,0);
  if(clip.time<.30&&amount>.001)anticipated=true;
  if(c.share>.3&&amount>.03)shared=true;
  peak=Math.max(peak,amount);
  assert.ok(Math.hypot(...c.shift.map((v,j)=>v-last[j]))<=1.25/120+1e-6);
  for(const q of [arm.b,arm.c,arm.d])assert.ok(q.p.every(Number.isFinite));
 }
 assert.ok(anticipated&&shared&&peak>.04);
 assert.ok(Math.hypot(...chain().shift)<.005);
 assert.ok(Math.abs(clip.time-200/120)<1e-6);
 const before=clip.time;
 for(const q of r.P){q.p[1]+=.1;q.old[1]+=.1}
 tick();assert.equal(r.drive.phase,'air');
 assert.ok(clip.time>before&&a.fade>.9);
 a.clip=null;tick();assert.equal(a.compat,null)
});
