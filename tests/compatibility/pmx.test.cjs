// A mixed-width morph table must leave the cursor on the next label.
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=require('../fixtures/kernel.cjs').read('engine/formats/pmx/pmx')+'\n'+require('../fixtures/kernel.cjs').kernel();
const {parsePMX,rig,hybridSurface}=new Function(src+';return {parsePMX,rig,hybridSurface}')();
const bytes=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length);
function fixture(material,morph){
 const v=[80,77,88,32,0,0,0,64,8,1,0,1,1,material,1,morph,1];
 const zeros=n=>v.push(...Array(n).fill(0));
 const int=n=>v.push(n,0,0,0);
 const str=s=>{int(s.length);v.push(...Buffer.from(s))};
 zeros(16);int(1);zeros(32+2+4);zeros(16);int(4);
 for(const [type,size] of [[0,morph+4],[8,material+113],[9,morph+4],[1,13]]){
  str(type===1?'jawOpen':'other');str('');v.push(0,type);int(1);zeros(size)
 }
 return Uint8Array.from(v).buffer
}
for(const a of [1,2,4])for(const b of [1,2,4])
 assert.equal(parsePMX(fixture(a,b),true).jaw?.length,1);
const {test}=require('node:test');
const protect=new Function(require('../fixtures/kernel.cjs').read('src/scene/objects/groups')+';return bindingProtection')();
for(const width of [1,2,4])test('PMX body and joint references, index width '+width,()=>{
 const v=[80,77,88,32,0,0,0,64,8,1,0,1,1,1,width,1,width];
 const zero=n=>v.push(...Array(n).fill(0)),int=n=>v.push(n,0,0,0);
 zero(32);int(1);zero(20);v.push(...Array(width).fill(255));zero(18);int(0);
 int(1);zero(9);int(2);v.push(0);zero(width);v.push(1,0);
 int(1);zero(8+width);v.push(2,3,0,2);zero(56);v.push(1);
 int(1);zero(9+width);v.push(...Array(width).fill(255));zero(96);
 const model=parsePMX(Uint8Array.from(v).buffer,true),source=model.pmxPhysics;
 assert.equal(source.error,undefined);assert.equal(source.bodies[0].shape,2);
 assert.equal(source.bodies[0].mask,3);assert.equal(source.joints[0].b,-1);
 const result=protect(model,new Set([0]),[]);assert.equal(result.joints.length,1);assert.match(result.reason,/PMX/);
 assert.equal(protect(model,new Set([1]),[]).reason,'');
 const truncated=parsePMX(Uint8Array.from(v.slice(0,-1)).buffer,true);
 assert.match(protect(truncated,new Set([1]),[]).reason,/完整/);
 assert.match(protect({},new Set([0]),['左臂']).reason,/关节/)
});
console.log('9 morph/material index width pairs OK');
if(process.argv.includes('--stdin')){
 const model=parsePMX(bytes(fs.readFileSync(0)),true);
 const r=rig(model),s=hybridSurface(model,r);
 r.push([.21,0,.83]);
 for(let i=0;i<480;i++){
  s.advance(1/120,true);r.step(1/120,9.8);
  if(i%2===1){s.sync();s.floorContacts(1/60);s.display(true)}
 }
 assert.ok(r.skin().every(Number.isFinite)&&s.out.every(Number.isFinite)&&s.base.every(Number.isFinite));
 console.log(model.name,model.nv,'vertices',model.bones.length,'bones',model.jaw?.length||0,'jaw vertices')
}
