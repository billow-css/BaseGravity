const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {glb,fbx}=require('./fixtures.cjs');
global.window={};global.self=global;
require('../desktop/loaders.js');
const source=['hybrid/rig','hybrid/surface','hybrid/ball','desktop/scene']
 .map(f=>fs.readFileSync(__dirname+'/../'+f+'.js','utf8')).join('\n');
const {rig,hybridSurface,scene,sim}=new Function('let dirty=false;const gpu={upload(){},remove(){}};'+source+
 ';const sim=makeBall().sim;return {rig,hybridSurface,sim,scene:window.castScene}')();
for(const version of [0,1])test('VRM '+version+' maps human bones, weights, and jaw',async()=>{
 const {model,avatar}=await window.readAsset(new File([glb(version)],'avatar.vrm'));
 assert.ok(avatar&&model.jaw.length===2);
 assert.ok(model.bones.find(b=>b.label==='leftHand').pos[0]>0);
 const r=rig(model),s=r.surface=hybridSurface(model,r);
 s.jaw.target=1;
 for(let i=0;i<48;i++){
  r.step(1/120,9.8);s.advance(1/120,true);s.sync();s.display(true)
 }
 assert.ok(s.jaw.x>.95&&s.base.every(Number.isFinite)&&s.out.every(Number.isFinite))
});
test('GLB world transform, placement, collision, occlusion and removal',async()=>{
 const asset=await window.readAsset(new File([glb()],'floor.glb'));
 assert.equal(asset.model.data[1],1);
 const p=scene.addProp(asset);
 p.y=.5;p.z=0;p.update();
 assert.deepEqual(p.query([0,.54,0],.2),[0,.5,0]);
 assert.equal(p.surface.pick([0,2,0],[0,-1,0]).d,1.5);
 sim.top.p=sim.top.old=[0,1.8,0];scene.prepare();
 for(let i=0;i<120;i++)sim.step(1/120,9.8);
 assert.ok(Math.abs(sim.top.p[1]-1.14)<.015);
 p.x=4;p.update();assert.equal(p.query([0,.54,0],.2),null);
 scene.removeProp(p);assert.equal(scene.props.length,0);
});
test('ASCII FBX becomes a static triangle',async()=>{
 const asset=await window.readAsset(new File([fbx],'wall.fbx'));
 assert.equal(asset.avatar,false);assert.equal(asset.model.faces.length,3);
 const p=scene.addProp(asset);assert.ok(Math.abs(p.surface.base[0]+.5)<1e-5);scene.removeProp(p)
});
test('Missing VRM metadata fails explicitly',async()=>{
 await assert.rejects(window.readAsset(new File([glb()],'bad.vrm')),/人形扩展/)
});
test('compressed binary FBX',async()=>{
 const {binaryFBX}=require('./fixtures.cjs');
 const asset=await window.readAsset(new File([binaryFBX()],'mesh.fbx'));
 assert.equal(asset.model.faces.length,3);assert.ok(asset.model.data.every(Number.isFinite))
});
test('pressure changes vertex normals smoothly and rigid translation does not',()=>{
 const ball=new Function(source+';return makeBall()')();
 const s=hybridSurface(ball.model,ball.sim),bends=new Int8Array(s.out.length);
 assert.equal(s.contactBends(bends),null);
 for(let j=0;j<s.out.length;j+=4){s.out[j]=.03;s.out[j+3]=.01}
 s.contactBends(bends);
 assert.ok(bends.every((x,i)=>i%4===3||x===0));
 for(let j=0;j<s.base.length;j+=3)s.out[j/3*4]=.1*s.base[j+1];
 s.contactBends(bends);
 assert.ok(bends.some((x,i)=>i%4!==3&&Math.abs(x)>5));
 for(let i=64*20;i<64*21-1;i++){
  for(let j=0;j<3;j++)assert.ok(Math.abs(bends[i*4+j]-bends[i*4+4+j])<5)
 }
});
