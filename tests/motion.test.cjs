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
