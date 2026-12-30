'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {source}=require('../../packages/physics-sdk/build.cjs');
const fixture=require('../fixtures/pmx-fixture.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sdk-test-'));
let sdk;
before(async()=>{
 const file=path.join(dir,'sdk.mjs');
 fs.writeFileSync(file,source());
 sdk=await import(pathToFileURL(file))
});
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
test('SDK runs headless, converts frame deltas and exposes reusable deformed vertex buffers',()=>{
 const w=new sdk.PhysicsWorld(),b=w.addBall({height:1,x:2,z:-1});
 assert.equal(sdk.versionInfo.build,require('../../runtime/manifest.json').build);
 assert.deepEqual(b.position,[2,2,-1]);
 assert.equal(w.advance(sdk.fixedDelta/2),0);assert.equal(w.advance(sdk.fixedDelta/2),1);
 const out=b.writePositions(),before=out[1];
 w.step(119);
 assert.equal(w.ticks,120);assert.equal(b.writePositions(out),out);
 assert.ok(out[1]<before&&b.position[1]>.5&&b.position[1]<.8);
 assert.ok(b.mesh.indices.every(i=>i<b.vertexCount));
 assert.equal(b.mesh.uv.length,b.vertexCount*2);
 b.reset();assert.deepEqual(b.position,[2,2,-1]);
 w.dispose();assert.throws(()=>w.step());assert.throws(()=>b.position);
});
test('PMX accepts a sliced Buffer and isolates both instances and expressions',()=>{
 const bytes=Buffer.from(fixture(1,1,0,2)),w=new sdk.PhysicsWorld();
 const input=Buffer.concat([Buffer.alloc(13),bytes,Buffer.alloc(17)]).subarray(13,13+bytes.length);
 const a=w.addPMX(input,{active:true,x:2,z:1}),b=w.addPMX(input,{x:-2});
 assert.equal(a.solver,'active');assert.equal(b.solver,'classic');
 assert.equal(a.fallbackReason,null);assert.deepEqual(input,bytes);
 const old=b.writePositions();assert.ok(a.setExpression(a.expressions[0]));
 assert.equal(a.setExpression('missing'),false);assert.deepEqual(old,b.writePositions());
 w.step(30);
 assert.ok(Math.abs(a.position[2]-1)<.05);
 assert.ok(a.writePositions().every(Number.isFinite));
 a.setActive(false);b.setActive(true);w.step(6);
 assert.equal(a.solver,'classic');assert.equal(b.solver,'active');
 assert.ok(w.remove(a));assert.equal(w.remove(a),false);assert.equal(w.size,1);
 w.step();w.dispose()
});
test('VMD bone block drives a PMX body and stops independently of the solver',()=>{
 const w=new sdk.PhysicsWorld(),a=w.addPMX(fixture(1,1,0,2));
 const bytes=new Uint8Array(276),d=new DataView(bytes.buffer);
 bytes.set(new TextEncoder().encode('Vocaloid Motion Data 0002'));d.setUint32(50,2,true);
 for(let i=0;i<2;i++){
  const j=54+111*i;bytes.set([0x8d,0xb6,0x98,0x72],j);d.setUint32(j+15,30*i,true);
  d.setFloat32(j+39,Math.sin(i*.3),true);d.setFloat32(j+43,Math.cos(i*.3),true)
 }
 assert.equal(a.playVMD(bytes,{loop:false}),1);w.step(18);
 assert.ok(a.motionTime>0&&a.motionTime<1);assert.equal(a.solver,'active');
 assert.ok(a.writePositions().every(Number.isFinite));a.stopVMD();assert.equal(a.motionTime,null);
 w.dispose()
});
test('pressed hits expire, a nudge transmits force and a frozen joint releases',()=>{
 const w=new sdk.PhysicsWorld({gravity:0}),b=w.addBall();
 const ray=()=>w.raycast([0,1,3],[0,0,-3]);
 const h=ray();assert.equal(h.body,b);assert.ok(Math.abs(h.distance-2.36)<.001);
 assert.throws(()=>new sdk.PhysicsWorld().press(h));
 w.press(h);w.step(4);b.release();assert.throws(()=>w.press(h),/stale/);
 const z=b.position[2];assert.ok(w.nudge(ray()));w.step(10);assert.ok(b.position[2]<z);
 b.freeze(0);const fixed=b.position;b.push([2,0,0]);w.step(10);assert.deepEqual(b.position,fixed);
 b.unfreeze();b.drag(0,[1,1,0]);w.step(20);b.release();assert.ok(b.position[0]>.6);
 w.dispose()
});
test('static triangle mesh supports the ball until removed',()=>{
 const w=new sdk.PhysicsWorld(),b=w.addBall({height:1});
 const remove=w.addStaticMesh([-2,.5,2, 2,.5,2, -2,.5,-2, 2,.5,-2],[0,1,2,1,3,2]);
 w.step(130);assert.ok(b.position[1]>1.1&&b.position[1]<1.2);
 assert.ok(remove());assert.equal(remove(),false);
 w.step(130);assert.ok(b.position[1]<.75);w.dispose()
});
test('invalid input does not create ghost actors or advance time',()=>{
 const w=new sdk.PhysicsWorld();
 assert.throws(()=>w.addPMX(new Uint8Array(10)));assert.throws(()=>w.addBall({x:NaN}));
 assert.throws(()=>w.step(.1));assert.throws(()=>w.advance(-1));assert.equal(w.ticks,0);
 assert.throws(()=>w.addStaticMesh([0,0,0],[0,1,0]));assert.throws(()=>w.raycast([0,1,0],[0,0,0]));
 assert.equal(w.size,0);w.dispose()
});
